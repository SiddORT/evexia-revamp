"""Protected Admin orders; bounded decrypt/search and atomic historical snapshots."""
import base64
import json
import secrets
import time
import uuid
from datetime import datetime
from decimal import Decimal
from zoneinfo import ZoneInfo
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from sqlalchemy import select, delete, func, text
from sqlalchemy.exc import SQLAlchemyError
from app.db.immunotherapy_models import ImmunotherapyOrder as Order, ImmunotherapyItem as Item, ImmunotherapyAttachment as Attachment, ImmunotherapyRequest as Retry
from app.db.patient_models import PatientDirectory
from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.db.allergen_models import AllergenProduct
from app.db.file_models import FileRecord
from app.db.models import AuditEvent, Patient
from app.services.mr_orders import authorize as authorize_order, scope, reference_scope, assignment as mr_assignment
from app.services.directory_runtime import crypto_scope
from app.services.directory_inventory import DirectoryCryptoError
from app.core.security import utcnow
from app.services.order_audit import metadata as audit_metadata, present as present_audit

MODELS = {"patients": PatientDirectory, "doctors": DoctorDirectory, "mrs": MRDirectory, "allergens": AllergenProduct}
MAX_SCAN = 10000


class ImmError(Exception):
    def __init__(self, message="Orders unavailable. Your draft is preserved; retry.", status=503, code="imm_unavailable"):
        self.message, self.status, self.code = message, status, code


class RejectedMutation:
    """A terminal rejection stored under the original serialized request key."""
    def __init__(self, failure):
        self.error = ImmError(failure["message"], failure["status"], failure["code"])
        self.error.terminal = True


def encode(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False, default=str)


def seal(keys, table, record_id, value):
    nonce = secrets.token_bytes(12)
    aad = f"evexia:immunotherapy:v1:{table}:{record_id}".encode()
    data = AESGCM(keys.keys[keys.active]).encrypt(nonce, encode(value).encode(), aad)
    return f"v1:{keys.active}:{base64.b64encode(nonce + data).decode()}"


def unseal(keys, table, record_id, value):
    try:
        version, key, encoded = value.split(":")
        if version != "v1":
            raise ValueError()
        data = base64.b64decode(encoded, validate=True)
        raw = AESGCM(keys.keys[key]).decrypt(data[:12], data[12:], f"evexia:immunotherapy:v1:{table}:{record_id}".encode())
        return json.loads(raw)
    except Exception:
        raise DirectoryCryptoError() from None


def authorize(db, actor, action=None):
    return authorize_order(db, actor, "immunotherapy", action)


def transaction(db, actor, work, *, action=None, resource="immunotherapy", response_model=None, before_commit=None):
    try:
        current = authorize_order(db, actor, resource, action)
        db.info["business_order_kind"] = resource
        with crypto_scope(db) as keys:
            result = work(current, keys)
        if not isinstance(result, RejectedMutation):
            from app.services.order_capabilities import public_result
            from app.services.order_lifecycle import read_result
            from app.services.order_irn import expose
            result = expose(current, resource, read_result(result))
            result = present_audit(db, current, result)
            result = public_result(current, resource, result)
            from app.services.person_contacts import order_result
            result = order_result(current, result)
            if response_model:
                # Validate AND serialize the actual authorized projection before
                # commit, not only in FastAPI after a write has already committed.
                result = response_model.model_validate(result).model_dump(mode="json")
        if before_commit and not isinstance(result, RejectedMutation):
            before_commit(result)
        db.commit()
    except SQLAlchemyError:
        db.rollback()
        raise ImmError() from None
    except Exception:
        db.rollback()
        raise
    if isinstance(result, RejectedMutation):
        raise result.error
    return result


def find(db, record_id):
    row = db.scalar(select(Order).where(Order.id == record_id, *scope(db, Order)).with_for_update())
    if not row:
        raise ImmError("Order not found.", 404, "imm_not_found")
    return row


def project(keys, row):
    from app.services.order_lifecycle import status
    from app.services.order_approval import editable, eligibility
    from app.services.order_invoice_references import public_snapshot
    saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
    value = {**public_snapshot(saved), "status": status(row.status)}
    from app.services.order_irn import projection
    # Check the original saved state before lifecycle read compatibility.
    value.update(projection(row, saved, kind="immunotherapy"))
    return {**value, "mrEditable": editable("immunotherapy", value), "decisionEligibility": eligibility("immunotherapy", value),
            "orderBatchNo": (value.get("orderBatch") or {}).get("number"),
            "audit": audit_metadata(row),
            "id": str(row.id), "number": row.number, "date": row.date.isoformat(), "version": row.version}


def review_policy(db, body, previous):
    """One boundary for direct writes and import review/commit, before resolution."""
    from app.services.mr_orders import scope_identity
    from app.services.immunotherapy_pricing import basis, financials, RATE_BASIS, LEGACY_BASIS, SUBORDER_BASIS
    if scope_identity(db) and "financialBreakdown" in body.model_fields_set:
        raise ImmError("MR cannot create or overwrite Admin financial evidence.", 403, "imm_financial_access")
    if previous:
        from app.services.order_corrections import require_write
        require_write(db.info["order_actor"], "immunotherapy", previous)
    decision = getattr(body, "decision", None)
    if decision:
        raise ImmError("Save changes first, then use the version-bound Approve or Reject action.", 422, "imm_admin_review")
    if scope_identity(db):
        saved_basis = previous.get("pricingBasis", LEGACY_BASIS) if previous else SUBORDER_BASIS
        if body.pricingBasis is not None and body.pricingBasis != saved_basis and not (
            not previous and body.pricingBasis == RATE_BASIS
        ):
            raise ImmError("MR cannot change an order's financial basis.", 403, "imm_admin_review")
        if body.status != (previous["status"] if previous else "Confirmed") or body.poNumber is not None or any(
            any(i.rate is not None for i in g.items) for g in body.groups
        ):
            raise ImmError("MR saves must retain the current review status and omit historical rates and PO number.", 403, "imm_admin_review")
        if any(g.mrp is not None or any(i.extract is not None or i.dilution is not None for i in g.items) for g in body.groups):
            raise ImmError("MR cannot set or override MRP, Extract, or Dilution. Admin manages pricing and clinical quantities.", 403, "imm_admin_review")
        from app.services.order_approval import protect
        protect(db, "immunotherapy", body, previous)
        return
    # Existing edit/import capability grants the Admin-side operation. MRs never
    # reach this branch; imports do not gain a separate review authority.
    if body.status != (previous["status"] if previous else "Confirmed"):
        raise ImmError("Use the explicit Admin decision action; ordinary status edits/imports cannot decide or advance orders.", 422, "imm_admin_review")
    if body.status == "Confirmed" and previous and previous["status"] != "Confirmed":
        raise ImmError("A reviewed order cannot be reset to awaiting review.", 422, "imm_admin_review")
    proceeding = body.status in {"In process", "Shipped", "Delivered", "Returned"}
    # Unchanged historical fulfillment snapshots can retain missing legacy rates
    # and PO numbers. PO-only edits do not force historical financial conversion.
    legacy_unchanged = not decision and previous and body.status == previous["status"] and (
        basis(body, previous) == previous.get("pricingBasis", LEGACY_BASIS) and
        financials(body.model_dump(mode="json")["groups"]) == financials(previous["groups"])
    )
    if not decision and body.status in {"In process", "Shipped", "Delivered", "Returned"} and (
        not previous or previous["status"] in {"Confirmed", "Rejected"}
    ):
        raise ImmError("Approve this order explicitly before moving it to fulfillment.", 422, "imm_admin_review")
    late_correction = bool(previous and previous["status"] in {"In process", "Shipped", "Delivered"})
    if proceeding and not legacy_unchanged and not late_correction:
        if any(
            any(i.rate is None for i in g.items) for g in body.groups
        ):
            raise ImmError("Approval/fulfillment requires a rate for every suborder. PO number is optional.", 422, "imm_pricing")
    if proceeding and not legacy_unchanged and not late_correction and basis(body, previous) != RATE_BASIS:
        raise ImmError("Explicitly select allergen-rate pricing before approving or repricing this historical order.", 422, "imm_pricing_basis")


def eligible(db, kind, record_id):
    row = db.scalar(select(MODELS[kind]).where(
        MODELS[kind].id == record_id, *reference_scope(db, kind)).with_for_update())
    if not row or row.deleted_at or row.status != "active":
        raise ImmError(f"Selected {kind} reference is inactive, deleted or unavailable. Choose a current reference.", 409, "imm_reference")
    if kind == "allergens":
        from app.services.immunotherapy_material_pricing import clinical_only
        clinical_only(db, record_id)
    if kind == "patients":
        owner = db.scalar(select(Patient).where(Patient.id == row.id).with_for_update())
        if not owner or not owner.is_active:
            raise ImmError("Patient is unavailable.", 409, "imm_reference")
    return row


def person(row, kind):
    value = {key: getattr(row, key, "") for key in ("name", "phone", "dialCountry", "email")}
    value["id"] = str(row.id)
    value["address"] = {key: getattr(row, attr, "") for key, attr in (
        ("line1", "addressLine1"), ("line2", "addressLine2"), ("landmark", "landmark"),
        ("pincode", "pincode"), ("city", "city"), ("state", "state"), ("country", "country"))}
    if kind == "patients":
        dob = row.dateOfBirth
        today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
        value.update(code=row.code, dateOfBirth=dob.isoformat(), gender=row.gender,
            age=today.year - dob.year - ((today.month, today.day) < (dob.month, dob.day)),
            doctorId=str(row.doctorId) if row.doctorId else None)
    elif kind == "doctors":
        value.update(doctorNumber=row.doctorNumber, registrationNumber=row.registrationNumber, mrId=str(row.mrId))
    else:
        value["employeeCode"] = row.employeeCode
    return value


def resolved(db, body, previous=None, *, matching=False):
    """Retain historical identities unless the corresponding relationship changes."""
    review_policy(db, body, previous)
    mr_assignment(db, body, previous)
    # This is shared by direct writes and both import review and commit.
    # Read projections deliberately remain compatible with historic fileless orders.
    if not body.attachmentIds and not matching:
        raise ImmError("Attach at least one verified prescription for the selected patient before saving or importing this order.",
                       422, "imm_prescription_required")
    value = body.model_dump(mode="json", exclude={"idempotencyKey", "expected_version"})
    value.pop("quoteToken", None)
    value.pop("refreshQuote", None)
    # Internal immutable business metadata is never accepted from a write body.
    # Import review must retain it too, without allocating or changing history.
    if previous and previous.get("orderBatch") is not None:
        value["orderBatch"] = previous["orderBatch"]
    value.pop("attachmentIds")
    value.pop("orderDate", None)
    from app.services.immunotherapy_pricing import prepare, retain_provenance, RATE_BASIS, SUBORDER_BASIS
    from app.services.mr_orders import scope_identity
    from app.services.immunotherapy_grouping import governed, placement, regroup_mr_edit, retain_basis
    new_mr = bool(scope_identity(db)) and not previous
    mr_suborder_edit = bool(scope_identity(db)) and bool(previous) and previous.get("pricingBasis") == SUBORDER_BASIS
    if not previous:
        if any(i.rate is not None or i.suborderId is not None for g in body.groups for i in g.items):
            raise ImmError("New SUB children cannot supply historical rates or server-issued identities.",
                           422, "imm_suborder")
        value["pricingBasis"] = SUBORDER_BASIS
    else:
        value["pricingBasis"], value["groups"] = prepare(body, previous, ImmError, mr=bool(scope_identity(db)))
    retain_provenance(value, previous)
    if scope_identity(db) and previous:
        value["poNumber"] = previous.get("poNumber")
    changed = {}
    for kind, field, key in (("patients", "patientId", "patient"), ("doctors", "doctorId", "doctor"), ("mrs", "mrId", "mr")):
        changed[key] = not previous or previous[field] != str(getattr(body, field))
        value[key] = person(eligible(db, kind, getattr(body, field)), kind) if changed[key] else previous[key]
    if any(changed.values()):
        # New combinations must be current real assignments; retained relationships
        # remain historical even after a master is changed or deactivated.
        p = eligible(db, "patients", body.patientId)
        d = eligible(db, "doctors", body.doctorId)
        eligible(db, "mrs", body.mrId)
        from app.services.patients import assignment
        assignment(db, body.doctorId)
        owner = db.get(Patient, p.id)
        if p.doctorId != d.id or d.mrId != body.mrId or owner.assigned_mr_id != body.mrId:
            raise ImmError("Patient, Doctor and MR must match current master assignments.", 422, "imm_relationship")
    recipient_key = value["shipping"]
    if previous and previous["shipping"] == body.shipping and not changed[recipient_key]:
        value["recipient"] = previous["recipient"]
    elif previous and previous["shipping"] != body.shipping:
        recipient_kind, recipient_id = (("patients", body.patientId) if body.shipping == "patient" else ("doctors", body.doctorId))
        value["recipient"] = person(eligible(db, recipient_kind, recipient_id), recipient_kind)
    else:
        value["recipient"] = value[recipient_key]
    # Follow the existing person-then-allergen lock order. Resolve masters in
    # deterministic UUID order before planning new or changed membership.
    # Saved children use their immutable basis, never today's master flags.
    grouped_edit = governed(previous)
    if mr_suborder_edit:
        saved_basis_counts = {}
        for g in previous["groups"]:
            for i in g["items"]:
                saved_basis = i.get("groupingBasis")
                if isinstance(saved_basis, dict) and saved_basis.get("categoryId") and type(saved_basis.get("mix")) is bool:
                    saved_basis_counts[i["allergenId"]] = saved_basis_counts.get(i["allergenId"], 0) + 1
        submitted_counts = {}
        for g in body.groups:
            for i in g.items:
                submitted_counts[i.allergenId] = submitted_counts.get(i.allergenId, 0) + 1
        needed = {aid for aid, count in submitted_counts.items()
                  if count > saved_basis_counts.get(str(aid), 0)}
    else:
        old_members = {(g["id"], i["allergenId"]) for g in previous["groups"] for i in g["items"]} if grouped_edit else set()
        needed = {i.allergenId for g in body.groups for i in g.items
                  if new_mr or (grouped_edit and (g.id, str(i.allergenId)) not in old_members)}
    grouping_masters = {str(aid): eligible(db, "allergens", aid) for aid in sorted(needed)}
    if new_mr:
        value["groups"] = placement(value["groups"], grouping_masters, ImmError)
    elif mr_suborder_edit:
        value["groups"] = regroup_mr_edit(value["groups"], previous, grouping_masters, ImmError)
    else:
        retain_basis(value["groups"], previous, grouping_masters, ImmError)
    # Retain each occurrence's actual saved snapshot. The same allergen in two
    # SUBs may legitimately have different historical master descriptions.
    retained = {}
    retained_by_id = {}
    if previous:
        for group in previous["groups"]:
            for item in group["items"]:
                retained[(group["id"], item["allergenId"])] = item["allergen"]
                retained_by_id.setdefault(item["allergenId"], item["allergen"])
                if item.get("suborderId"):
                    retained[(item["suborderId"], item["allergenId"])] = item["allergen"]
    current = {}
    for aid in sorted({item.allergenId for g in body.groups for item in g.items}):
        if str(aid) not in retained_by_id:
            a = eligible(db, "allergens", aid)
            current[str(aid)] = dict(id=str(a.id), name=a.name, concentration=a.concentration)
    total = 0
    priced = True
    for group in value["groups"]:
        if group["mrp"] is not None:
            group["mrp"] = format(Decimal(group["mrp"]), ".2f")
            if value["pricingBasis"] == SUBORDER_BASIS:
                total += int(Decimal(group["mrp"]) * 100)
        elif value["pricingBasis"] == SUBORDER_BASIS:
            priced = False
        for item in group["items"]:
            if item.get("rate") is not None:
                item["rate"] = format(Decimal(item["rate"]), ".2f")
                if value["pricingBasis"] == RATE_BASIS:
                    total += int(Decimal(item["rate"]) * 100)
            elif value["pricingBasis"] == RATE_BASIS:
                priced = False
            item["allergen"] = retained.get((group["id"], item["allergenId"])) or retained_by_id.get(item["allergenId"]) or current[item["allergenId"]]
    if total > 10000000000:
        raise ImmError("Order value exceeds ₹10 crore.", 422, "imm_total")
    value["totalMinor"] = (total if priced else None) if value["pricingBasis"] in {RATE_BASIS, SUBORDER_BASIS} else previous["totalMinor"]
    if previous:
        value["nextSuborderNumber"] = previous.get("nextSuborderNumber", 1)
    value.pop("decision", None)
    value["reviewDecision"] = (("Approved" if body.decision == "approve" else "Rejected") if getattr(body, "decision", None)
                               else previous.get("reviewDecision") if previous else None)
    value["attachments"] = []
    previous_files = {a["id"] for a in previous["attachments"]} if previous else set()
    for file_id in sorted(body.attachmentIds):
        f = db.scalar(select(FileRecord).where(FileRecord.id == file_id).with_for_update())
        if (not f or f.patient_id != body.patientId or f.category != "documents"
            or f.state != "verified" or f.scanner_status != "clean"
            or not f.size or f.size > 10 * 1024 * 1024
            or (str(f.id) not in previous_files and f.uploader_id != db.info["imm_actor"])):
            raise ImmError("Prescription is not a verified private upload owned by this patient and uploader. Quarantined or incomplete files cannot be attached.", 409, "imm_attachment")
        value["attachments"].append(dict(id=str(f.id), name=f.display_name, size=f.size, type=f.content_type, state=f.state))
    if not body.refreshQuote:
        from app.services.immunotherapy_material_pricing import retain
        retain(value, previous, correction_actor=db.info.get("imm_actor"))
    elif not previous or previous.get("pricingPolicy") not in ("configured_material_ml_v1", "category_count_total_mrp_v1", "configured_combination_mrp_v1"):
        raise ImmError("Quote refresh is only available for supported configured-price orders. Historical and unrestricted Admin orders retain their saved pricing path.",
                       422, "imm_quote_refresh")
    from app.services.immunotherapy_financials import retain as retain_financials
    retain_financials(value, body, previous, mr=bool(scope_identity(db)))
    return value


def apply(db, actor, keys, body, record_id=None, expected=None, *, reviewed_quote_token=None):
    from app.services.order_drafts import protect_attachments
    protect_attachments(db, body.attachmentIds)
    row = find(db, record_id) if record_id else None
    if row and expected != row.version:
        raise ImmError("This order changed. Your draft is preserved. Reopen the saved order in another tab and reconcile before retrying.", 409, "imm_stale")
    previous = project(keys, row) if row else None
    if body.finishedSelections:
        from app.services.inventory import lock as inventory_lock
        inventory_lock(db)  # Order -> inventory -> people/material rows.
    from app.services.order_capabilities import attachment_changes
    attachment_changes(actor, "immunotherapy", body.attachmentIds, previous)
    from app.services.immunotherapy_prescriptions import reserve_binding
    document_order_id = reserve_binding(db, actor, body.attachmentIds, body.patientId, record_id)
    if row and body.orderDate is not None and body.orderDate != row.date:
        raise ImmError("Saved order date is immutable.", 422, "imm_date")
    db.info["imm_actor"] = actor.user.id
    data = resolved(db, body, previous)
    if previous and previous["status"] in {"In process", "Shipped", "Delivered"} and body.refreshQuote:
        raise ImmError("Approved corrections cannot apply current tariff or clinical defaults. "
                       "Keep the saved basis and enter supported corrections explicitly.", 409, "order_correction_evidence")
    from app.services.order_approval import preserve
    preserve(actor, "immunotherapy", data, previous,
             saved=unseal(keys, "orders", row.id, row.snapshot_ciphertext) if row else None)
    from app.services.immunotherapy_material_pricing import prepare_quote, require_confirmation
    effective_date = row.date if row else body.orderDate or datetime.now(ZoneInfo("Asia/Kolkata")).date()
    quoted = prepare_quote(db, keys, data, body, effective_date, previous)
    from app.services.finished_inventory import validate_choices
    if not previous or previous["status"] not in {"In process", "Shipped", "Delivered"}:
        validate_choices(db, data)
    from app.services.order_eligibility import enforce
    financial = enforce(db, keys, "immunotherapy", data, row=row, order_date=effective_date, previous=previous)
    if quoted:
        require_confirmation(data, effective_date, actor.user.id, financial,
                             reviewed_quote_token or getattr(body, "quoteToken", None))
    if previous and previous["status"] in {"In process", "Shipped", "Delivered"}:
        from app.services.order_corrections import retain_physical
        retain_physical(data, unseal(keys, "orders", row.id, row.snapshot_ciphertext))
    from app.services.immunotherapy_pricing import issue
    now = utcnow()
    if not row:
        sequence = db.scalar(text("SELECT nextval('immunotherapy_order_number_seq')"))
        from app.services.business_numbers import format_number
        row = Order(id=document_order_id, number=format_number("immunotherapy", sequence),
            date=body.orderDate or datetime.now(ZoneInfo("Asia/Kolkata")).date(), version=1, created_by=actor.user.id, created_at=now)
        db.add(row)
    else:
        row.version += 1
    issue(data, previous, row.number)
    from app.services.immunotherapy_order_values import record as record_order_values
    record_order_values(data, previous, actor.user.id)
    from app.services.immunotherapy_financials import record as record_financials
    record_financials(data, previous, actor.user.id)
    from app.services.immunotherapy_batches import issue as issue_batch
    issue_batch(db, data, previous, order_date=row.date)
    row.patient_id, row.doctor_id, row.mr_id = body.patientId, body.doctorId, body.mrId
    row.status, row.updated_by = body.status, actor.user.id
    row.updated_at = now
    row.snapshot_ciphertext = seal(keys, "orders", row.id, data)
    db.flush()
    from app.services.immunotherapy_prescriptions import finalize
    finalize(db, row, body.attachmentIds)
    db.execute(delete(Item).where(Item.order_id == row.id))
    db.execute(delete(Attachment).where(Attachment.order_id == row.id))
    for pos, group in enumerate(data["groups"]):
        for item in group["items"]:
            db.add(Item(order_id=row.id, bottle=pos, allergen_id=uuid.UUID(item["allergenId"])))
    for file_id in body.attachmentIds:
        db.add(Attachment(order_id=row.id, file_id=file_id))
    db.add(AuditEvent(actor_id=actor.user.id, session_id=actor.session_id,
        action="immunotherapy_updated" if previous else "immunotherapy_created",
        resource_type="immunotherapy_order", resource_id=row.id, outcome="success",
        request_id=db.info.get("request_id"), created_at=row.updated_at))
    if previous is None and row.status not in ("Rejected", "Returned", "Cancelled"):
        from app.services.upcoming_dosage import end_stops_for_patient
        end_stops_for_patient(db, actor, row.patient_id, row.updated_at)
    db.flush()
    from app.services.order_notifications import placed
    placed(db, keys, "immunotherapy", row, previous, snapshot=data)
    from app.services.immunotherapy_box_labels import synchronize_all
    synchronize_all(db, keys, row, data)
    return project(keys, row)


def idempotent(db, actor, keys, key, payload, work, *, terminal_rejections=False, replay=None):
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key.int % (2**63 - 1)})
    prior = db.get(Retry, key)
    if prior:
        if prior.actor_id != actor.user.id:
            raise ImmError("Retry identity belongs to a different request. Retry the original unchanged submission.", 409, "imm_retry")
        saved = unseal(keys, "requests", key, prior.response_ciphertext)
        from app.services.immunotherapy_pricing import retry_payload
        if encode(retry_payload(saved["request"])) != encode(retry_payload(payload)):
            raise ImmError("Retry identity belongs to a different request. Retry the original unchanged submission.", 409, "imm_retry")
        if saved.get("failure"):
            return RejectedMutation(saved["failure"])
        result = saved["result"]
        original = result
        # Recover the same mutation without replaying it or returning a stale
        # Confirmed snapshot after an administrator has reviewed the order.
        current = [project(keys, find(db, uuid.UUID(order["id"])))
                   for order in result.get("orders", [result])]
        if "orders" in result:
            result = {**result, "orders": current}
        else:
            result = current[0]
        if replay:
            result = replay(original, result)
        return result
    if terminal_rejections:
        try:
            # The advisory lock predates this savepoint. Roll back attempted
            # changes, but retain the lock until the rejection tombstone commits.
            with db.begin_nested():
                result = work()
        except ImmError as error:
            if not 400 <= error.status < 500:
                raise
            failure = dict(message=error.message, status=error.status, code=error.code)
            db.add(Retry(key=key, actor_id=actor.user.id, response_ciphertext=seal(
                keys, "requests", key, {"request": payload, "failure": failure})))
            return RejectedMutation(failure)
    else:
        result = work()
    db.add(Retry(key=key, actor_id=actor.user.id, response_ciphertext=seal(keys, "requests", key, {"request": payload, "result": result})))
    return result


def save(db, actor, body, record_id=None, *, before_commit=None):
    from app.schemas.immunotherapy import ImmRecord
    def work(a, keys):
        if record_id:
            from app.services.order_corrections import retry_access
            retry_access(a, "immunotherapy", project(keys, find(db, record_id)))
        return idempotent(db, a, keys, body.idempotencyKey,
            [str(record_id), body.model_dump(mode="json", exclude=(
                {"financialBreakdown"} if "financialBreakdown" not in body.model_fields_set else set()))],
            lambda: apply(db, a, keys, body, record_id, body.expected_version), terminal_rejections=True)
    return transaction(db, actor, work,
        action="edit" if record_id else "add", response_model=ImmRecord, before_commit=before_commit)


def detail(db, actor, record_id):
    return transaction(db, actor, lambda a, k: project(k, find(db, record_id)))


def next_dosage(db, actor, patient_id):
    from typing import get_args
    from app.schemas.immunotherapy import Dosage, ImmNextDosage
    from app.services.order_lifecycle import status

    def work(a, keys):
        # Check the current patient reference before looking for any orders.
        # MR ownership is independently enforced on the history query: a patient
        # reassignment must not disclose the former MR's orders, even existence.
        eligible(db, "patients", patient_id)
        # Only placed orders live in this table (no soft-delete state). Private
        # incomplete drafts are separate; removed records cannot be candidates.
        row = db.scalar(select(Order).where(Order.patient_id == patient_id, *scope(db, Order))
            .order_by(Order.date.desc(), Order.created_at.desc().nulls_last(), Order.id.desc()).limit(1))
        if row is None:
            return dict(patientId=patient_id, state="no_history", source=None, suggestedDosage=None)
        # Decrypt exactly one visible snapshot; a crypto failure must fail the
        # lookup, never skip to an older order or masquerade as absent history.
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if not isinstance(saved, dict):
            raise ImmError("Previous order could not be read. Choose a dosage manually or retry.", code="imm_dosage_unavailable")
        dose = saved.get("dosage")
        known = isinstance(dose, str) and dose in get_args(Dosage)
        successor = "B1" if dose in ("PD", "DD") else (
            f"B{int(dose[1:]) + 1}" if known and dose.startswith("B") and dose != "B8" else None)
        # Do not return arbitrary malformed encrypted values as source metadata.
        return dict(patientId=patient_id,
            state="suggested" if successor else "end_of_series" if dose == "B8" else "unsupported_dosage",
            source=dict(date=row.date, dosage=dose if known else None,
                        status="In process" if saved.get("approval") and row.status == "Confirmed" else status(row.status)),
            suggestedDosage=successor)

    return transaction(db, actor, work, response_model=ImmNextDosage)


def listing(db, actor, *, search="", status="", from_date=None, to_date=None, cursor=None, limit=25, complete=False):
    def work(a, keys):
        started = time.monotonic()
        if from_date and to_date and from_date > to_date:
            raise ImmError("From date must not be after To date.", 422, "imm_dates")
        clauses = scope(db, Order)
        if status:
            from app.services.order_lifecycle import filter_status
            clauses.append(filter_status(Order.status, status))
        if from_date:
            clauses.append(Order.date >= from_date)
        if to_date:
            clauses.append(Order.date <= to_date)
        from app.services.order_listing_order import ordered_listing
        query = ordered_listing(select(Order).where(*clauses), Order, cursor if not complete else None)
        cap = MAX_SCAN if complete else 500
        # Stream finite candidates so a large historical directory never requires
        # materializing thousands of encrypted documents before applying limits.
        rows = db.scalars(query.limit(cap + 1).execution_options(yield_per=25))
        found, last, examined, size, more = [], None, 0, 0, False
        try:
            for row in rows:
                if examined == cap:
                    if complete:
                        raise ImmError("Export exceeds 10,000 candidates. Narrow filters; no partial file produced.", 409, "imm_export_limit")
                    more = True
                    break
                examined += 1
                if time.monotonic() - started > (30 if complete else 5):
                    raise ImmError("Secure search/export budget exceeded. Narrow filters and retry; no partial export produced.", 409, "imm_scan_limit")
                data = project(keys, row)
                last = row.id
                if not search.strip() or search.strip().lower() in " ".join(str(s) for s in (
                    data["number"], data["patient"]["name"], data["patient"]["phone"], data["doctor"]["name"], data["mr"]["name"])).lower():
                    size += len(encode(data).encode("utf-8"))
                    if complete and size > 8_000_000:
                        raise ImmError("Export exceeds 8 MB of saved order data. Narrow filters; no partial file produced.", 409, "imm_export_limit")
                    from app.services.order_approval import export_safe
                    found.append(export_safe(data) if complete else data)
                if not complete and len(found) == limit:
                    more = next(rows, None) is not None
                    break
        finally:
            rows.close()
        counts = dict(db.execute(select(Order.status, func.count()).where(*scope(db, Order)).group_by(Order.status)).all())
        from app.services.order_lifecycle import counts as compatible_counts
        counts = compatible_counts(counts)
        return dict(items=found, total=sum(counts.values()), counts=counts,
            filtered=len(found) if complete else (None if search else db.scalar(select(func.count()).select_from(Order).where(*clauses))),
            nextCursor=str(last) if more and not complete else None)
    return transaction(db, actor, work, action="export" if complete else None)


def references(db, actor, kind, search="", cursor=None, limit=25, selected=None, *, resource="immunotherapy"):
    if kind not in MODELS:
        raise ImmError("Unknown reference kind.", 404, "imm_reference")
    def work(a, keys):
        started = time.monotonic()
        model = MODELS[kind]
        query = select(model).where(model.deleted_at.is_(None), model.status == "active",
                                    *reference_scope(db, kind)).order_by(model.id)
        if cursor:
            query = query.where(model.id > cursor)
        rows = list(db.scalars(query.limit(501)))
        items, last = [], None
        def choice(row):
            if kind == "allergens":
                from app.services.immunotherapy_material_pricing import dilution_id
                if row.id == dilution_id(db):
                    return None
                return dict(id=str(row.id), name=row.name, concentration=row.concentration,
                            categoryId=str(row.category_id), mix=row.mix)
            data = person(row, kind)
            if kind == "doctors":
                from app.services.order_financial_review import effective_days
                _, data["doctorDaysLimit"] = effective_days(db, row.id)
            if kind == "patients":
                owner = db.get(Patient, row.id)
                if not owner or not owner.is_active:
                    return None
                doctor = db.get(DoctorDirectory, row.doctorId)
                data["mrId"] = str(doctor.mrId) if doctor else ""
            return data
        for row in rows[:500]:
            if time.monotonic() - started > 5:
                raise ImmError("Reference search budget exceeded. Narrow the search and retry.", 409, "imm_scan_limit")
            last = row.id
            data = choice(row)
            if data is None:
                continue
            if not search.strip() or search.lower().strip() in encode(data).lower():
                items.append(data)
            if len(items) == limit:
                break
        more = bool(last and (len(rows) > 500 or last != rows[-1].id))
        # Hydrate one selected eligible UUID, never traverse the directory.
        if selected and not any(i["id"] == str(selected) for i in items):
            chosen = db.scalar(select(model).where(model.id == selected, *reference_scope(db, kind)))
            if chosen and not chosen.deleted_at and chosen.status == "active":
                data = choice(chosen)
                if data:
                    items.append(data)
        if a.role == "mr" and kind in {"doctors", "patients"}:
            from app.services.person_contacts import person as masked_person
            items = [masked_person(item) for item in items]
        return dict(items=items, nextCursor=str(last) if more else None, limit=limit)
    return transaction(db, actor, work, resource=resource)


def batch(db, actor, body, commit=False):
    def work(a, keys):
        # Deterministic order of locks prevents batches deadlocking each other.
        ids = [entry.id for entry in body.entries if entry.id]
        if len(ids) != len(set(ids)):
            raise ImmError("Duplicate matching order in import.", 422, "imm_import")
        for record_id in sorted(ids):
            find(db, record_id)
        db.info["imm_actor"] = a.user.id
        def prepare():
            resolved_values, entries = [], []
            for index, entry in enumerate(body.entries):
                previous = project(keys, find(db, entry.id)) if entry.id else None
                if previous and previous["version"] != entry.expected_version:
                    raise ImmError("Import contains a stale matching order. Export/review current data again.", 409, "imm_stale")
                if previous and entry.values.orderDate and previous["date"] != entry.values.orderDate.isoformat():
                    raise ImmError("Saved order date is immutable.", 422, "imm_date")
                values = resolved(db, entry.values, previous)
                from app.services.immunotherapy_material_pricing import prepare_quote, token as quote_token
                from app.services.order_approval import preserve
                from app.services.order_eligibility import enforce
                row = find(db, entry.id) if entry.id else None
                effective_date = row.date if row else entry.values.orderDate or datetime.now(ZoneInfo("Asia/Kolkata")).date()
                preserve(a, "immunotherapy", values, previous)
                quoted = prepare_quote(db, keys, values, entry.values, effective_date, previous)
                financial = enforce(db, keys, "immunotherapy", values, row=row,
                                    order_date=effective_date, previous=previous)
                confirmation = quote_token(values, effective_date, a.user.id, financial) if quoted else None
                resolved_values.append(values)
                changes = [key for key in values if previous and values[key] != previous.get(key)]
                # An explicit import commit may issue missing historical IDs too;
                # review must flag that write rather than skip it as unchanged.
                if values["pricingBasis"] != "suborder_mrp_v1" and previous and "groups" not in changes and any(
                    not item.get("suborderId") for group in values["groups"] for item in group["items"]
                ):
                    changes.append("groups")
                entries.append(dict(line=index + 2, action=("update" if changes else "unchanged") if previous else "add",
                    order={**values, "number": previous["number"] if previous else "Assigned on save"},
                    previous=previous, errors=[], changed=changes, patients=[],
                    effectiveQuoteToken=confirmation, financial=financial))
            token = keys._index("immunotherapy:review", [str(a.user.id), body.model_dump(mode="json", exclude={"reviewToken", "confirmUpdates", "idempotencyKey"}), resolved_values,
                [entry["financial"] for entry in entries]])
            return token, entries
        def write():
            token, reviewed = prepare()
            if token != body.reviewToken or (any(e["action"] == "update" for e in reviewed) and not body.confirmUpdates):
                raise ImmError("Import review changed or matching updates were not confirmed. Review again.", 409, "imm_import_review")
            orders = [apply(db, a, keys, e.values, e.id, e.expected_version,
                            reviewed_quote_token=r["effectiveQuoteToken"]) if r["action"] != "unchanged"
                      else project(keys, find(db, e.id)) for e, r in zip(body.entries, reviewed)]
            return dict(imported=len(orders), orders=orders)
        if commit:
            return idempotent(db, a, keys, body.idempotencyKey, body.model_dump(mode="json"), write)
        token, entries = prepare()
        return dict(valid=True, entries=entries, reviewToken=token, additions=sum(e["action"] == "add" for e in entries),
            updates=sum(e["action"] == "update" for e in entries), unchanged=sum(e["action"] == "unchanged" for e in entries), rejected=0, patientAdditions=0)
    return transaction(db, actor, work, action="import")
