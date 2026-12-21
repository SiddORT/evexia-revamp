"""Canonical inputs and transactional lifecycle for the one approved box template."""
import hashlib
import uuid
from sqlalchemy import select, text
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.immunotherapy_document_models import ImmDocumentScope
from app.services.immunotherapy_document_compat import document_models, supports_kind, BoxLabelState
from app.services.immunotherapy_document_scope import historical_document_order, requested_box_order
from app.services.immunotherapy import ImmError, encode, seal, unseal

RENDERER = "evexia-box-suborder-a4-v1"
MAX_PDF_BYTES = 20 * 1024 * 1024
LABEL_LOCK = 5310057
COMPANY_FIELDS = ("company_name", "address", "customer_care", "email")
DOSES = {"PD": "Primary Dose", "DD": "Double Dilution Dose",
         **{f"B{i}": f"B{i}" for i in range(1, 9)}}


def lock(db):
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": LABEL_LOCK})


def ready(db):
    db.execute(text("SELECT order_id,revision,fingerprint,input_ciphertext,state,error,attempts,"
                    "lease_token,lease_until,next_attempt,active_object FROM imm_label_states LIMIT 0"))
    db.execute(text("SELECT id,order_id,key,state,checksum,size,retry_after FROM imm_document_objects LIMIT 0"))
    db.execute(text("SELECT id,creator_id,patient_id,created_at FROM imm_document_scopes LIMIT 0"))
    db.execute(text("SELECT imm_order_id,imm_staging_id,imm_source_id,imm_finalized FROM files LIMIT 0"))
    if db.scalar(text("""
        SELECT count(*) = 2 FROM pg_trigger
        WHERE tgname IN ('imm_prescription_binding','imm_attachment_order_owner')
          AND tgrelid IN ('files'::regclass,'immunotherapy_attachments'::regclass)
          AND NOT tgisinternal AND tgenabled = 'O'
    """)) is not True:
        raise ImmError("Order document ownership guards are unavailable.", 503, "imm_document_schema")


def bottle_labels_ready(db):
    """The bottle-label successor adds kinds; retain the base document probes."""
    ready(db)
    db.execute(text("SELECT kind FROM imm_label_states LIMIT 0"))
    db.execute(text("SELECT kind FROM imm_document_objects LIMIT 0"))


def shipping_address_ready(db):
    """Additive capability only; predecessor labels keep their existing probes."""
    bottle_labels_ready(db)
    from app.services.immunotherapy_document_schema import verified_kinds
    if not verified_kinds(db.connection(), shipping=True):
        raise ImmError("Shipping-address schema capability is unavailable. Activate it separately; existing labels remain independent.",
                       503, "imm_document_schema")


def abroad_letter_ready(db):
    """The successor retains shipping, ownership and kind-isolation probes."""
    shipping_address_ready(db)
    from app.services.immunotherapy_document_schema import verified_kinds
    if not verified_kinds(db.connection(), abroad=True):
        raise ImmError("Abroad-letter schema capability is unavailable. Activate it separately; existing documents remain independent.",
                       503, "imm_document_schema")


def company(db):
    from app.services.invoice_settings import latest, opened
    from app.services.purchase_received_crypto import ReceiptCrypto, PRError
    row = latest(db)
    try:
        data = opened(ReceiptCrypto(get_settings()), row).get("details", {}) if row else {}
    except PRError:
        return {**{key: "" for key in COMPANY_FIELDS},
                "_error": "Saved Invoice Details could not be decrypted; restore their configured encryption keys before retrying labels."}
    return {key: data.get(key, "") for key in COMPANY_FIELDS}


def inputs(row, saved, details):
    """Never regroup historical groups or consult mutable catalogue data."""
    cards = []
    historical = {}
    canonical = saved.get("pricingBasis") == "suborder_mrp_v1"
    for group in saved.get("groups", []):
        if canonical:
            cards.append({"id": group.get("id"), "dosage": group.get("dosage", saved.get("dosage")),
                          "allergens": [{"id": item.get("allergenId"), "name": (item.get("allergen") or {}).get("name")}
                                        for item in group.get("items", [])]})
        else:
            # Membership comes only from the saved occurrence's SUB identity.
            # Multiple historical rows with the same explicit identity remain
            # one card; this is not today's catalogue/category regrouping.
            for item in group.get("items", []):
                identity = item.get("suborderId")
                dosage = item.get("dosage", saved.get("dosage"))
                if identity not in historical:
                    historical[identity] = {"id": identity, "dosage": dosage, "allergens": []}
                    cards.append(historical[identity])
                card = historical[identity]
                if card["dosage"] != dosage:
                    card["dosageConflict"] = True
                card["allergens"].append({"id": item.get("allergenId"), "name": (item.get("allergen") or {}).get("name")})
    return {"renderer": RENDERER, "orderId": str(row.id), "number": row.number,
            "date": row.date.isoformat(), "patient": (saved.get("patient") or {}).get("name"),
            "doctor": (saved.get("doctor") or {}).get("name"), "cards": cards, "company": details}


def preparation_error(data):
    if data["company"].get("_error"):
        return data["company"]["_error"]
    for key, label in (("patient", "patient name"), ("doctor", "Doctor name"), ("number", "order number"), ("date", "order date")):
        if not isinstance(data.get(key), str) or not data[key].strip():
            return f"Saved {label} is missing."
    for key in COMPANY_FIELDS:
        if not data["company"].get(key, "").strip():
            return f"Invoice Details setting '{key.replace('_', ' ')}' is missing."
    cards = data["cards"]
    if not cards:
        return "No saved suborders are available."
    ids = [card["id"] for card in cards]
    if any(not identity for identity in ids) or len(set(ids)) != len(ids):
        return "Saved suborder identities are missing or duplicated."
    for card in cards:
        if card.get("dosageConflict"):
            return "A saved suborder has conflicting dosage evidence."
        if card["dosage"] not in DOSES:
            return "A saved suborder dosage has no supported authoritative meaning."
        if not card["allergens"] or any(not item["id"] or not item["name"] for item in card["allergens"]):
            return "A saved suborder has missing allergen identity or name evidence."
    return None


def fingerprint(data):
    return hashlib.sha256(encode(data).encode()).hexdigest()


def approved(row, saved):
    return bool(saved.get("approval")) and row.status in ("In process", "Shipped", "Delivered", "Returned")


def allowed_scope(db, row, kind="box-labels"):
    if kind == "box-labels":
        # Saved identity plus current prerequisites, not a display-number
        # allowlist, determines box eligibility. Historical source copying
        # remains a separate, protected, narrowly reviewed operation.
        return True
    # Exact reviewed UUID AND number, never suffix/padding equivalence.
    if requested_box_order(row):
        return kind in ("bottle-labels", "shipping-address", "abroad-letter")
    return row.number == "IT-0003" or db.get(ImmDocumentScope, row.id) is not None


def historical_copies_ready(db, row, saved):
    if not historical_document_order(row):
        return True
    from app.db.file_models import FileRecord
    attachments = saved.get("attachments", [])
    if not attachments:
        return False
    copies = list(db.scalars(select(FileRecord).where(
        FileRecord.imm_order_id == row.id,
        FileRecord.imm_finalized.is_(True), FileRecord.state == "verified", FileRecord.scanner_status == "clean")))
    secured = {str(file.id) for file in copies} | {str(file.imm_source_id) for file in copies if file.imm_source_id}
    return all(attachment["id"] in secured for attachment in attachments)


def box_prescription_error(db, row, saved, *, allow_reviewed_sources=False):
    """Current saved attachment evidence, never a patient-library substitute."""
    from app.db.file_models import FileRecord
    from app.db.immunotherapy_models import ImmunotherapyAttachment
    attachments = saved.get("attachments", [])
    if not attachments:
        return "This saved order has no verified prescription. Box labels cannot be generated."
    for attachment in attachments:
        try:
            identity = uuid.UUID(attachment["id"])
        except (ValueError, TypeError, KeyError, AttributeError):
            return "A saved prescription identity is unreadable."
        if not db.get(ImmunotherapyAttachment, (row.id, identity)):
            return "A saved prescription is no longer attached to this order."
        file = db.get(FileRecord, identity)
        if historical_document_order(row):
            copy = db.scalar(select(FileRecord).where(
                FileRecord.imm_order_id == row.id, FileRecord.imm_source_id == identity))
            if copy and copy.imm_finalized:
                file = copy
        if (not file or file.patient_id != row.patient_id or file.category != "documents"
                or file.state != "verified" or file.scanner_status != "clean"
                or not file.checksum or not file.size):
            return "A saved prescription is unavailable or not clean and verified. Box labels require verified prescription evidence."
        if not (file.imm_order_id == row.id and file.imm_finalized):
            if not (allow_reviewed_sources and historical_document_order(row) and file.imm_order_id is None):
                return ("Verified order-owned prescription copies are not ready. "
                        "This order is not authorized to copy unrelated historical patient documents.")
    return None


def supersede(db, state):
    if state.active_object:
        _, ImmDocumentObject = document_models(db)
        stored = db.get(ImmDocumentObject, state.active_object)
        if stored:
            if stored.order_id != state.order_id or stored.kind != state.kind:
                raise ImmError("Retained document ownership conflicts with its active pointer. Restore this document kind before retrying.",
                               409, "imm_document_scope")
            stored.state, stored.retry_after = "delete", utcnow()
    # No old key remains retrievable through this state, even if deletion fails.
    state.active_object, state.lease_token, state.lease_until = None, None, None


def replace(db, keys, state, data):
    supersede(db, state)
    state.revision = uuid.uuid4()
    state.fingerprint = fingerprint(data)
    state.input_ciphertext = seal(keys, input_domain(state.kind), state.revision, data)
    state.error = definition(state.kind).preparation_error(data)
    state.state = "blocked" if state.error else "pending"
    state.attempts, state.next_attempt = 0, utcnow()


def definition(kind):
    if kind == "abroad-letter":
        from app.services import immunotherapy_abroad_letter
        return immunotherapy_abroad_letter
    if kind == "shipping-address":
        from app.services import immunotherapy_shipping_address
        return immunotherapy_shipping_address
    if kind == "bottle-labels":
        from app.services import immunotherapy_bottle_labels
        return immunotherapy_bottle_labels
    if kind == "box-labels":
        import sys
        return sys.modules[__name__]
    raise ValueError("Unsupported document kind")


def input_domain(kind):
    definition(kind)
    return {"box-labels": "box_label_inputs", "bottle-labels": "bottle_label_inputs",
            "shipping-address": "shipping_address_inputs", "abroad-letter": "abroad_letter_inputs"}[kind]


def synchronize_all(db, keys, row, saved, *, queue_shipping=False, queue_abroad=False, approval_replay=False):
    """One transaction, one queue, independent current revisions."""
    for kind in ("box-labels", "bottle-labels", "shipping-address", "abroad-letter"):
        if kind == "abroad-letter" and approval_replay:
            continue  # A replay is not a new letter-generation operation.
        if kind in ("shipping-address", "abroad-letter"):
            if not supports_kind(db, kind):
                continue
            State, _ = document_models(db)
            first_approval = queue_shipping if kind == "shipping-address" else queue_abroad
            if not first_approval and not db.scalar(select(State.order_id).where(
                    State.order_id == row.id, State.kind == kind)):
                # An old approval replay or unrelated saved-order edit must not
                # retrospectively generate shipping/letter PDFs. Update existing work
                # only; first automatic work belongs to a new explicit approval.
                continue
        synchronize(db, keys, row, saved, kind=kind)


def synchronize(db, keys, row, saved, *, retry=False, kind="box-labels", enqueue=True):
    # Historic orders outside the explicit scope are not queued or relocated.
    if not allowed_scope(db, row, kind) or not supports_kind(db, kind):
        return None
    ImmLabelState, _ = document_models(db)
    lock(db)
    state = db.scalar(select(ImmLabelState).where(
        ImmLabelState.order_id == row.id, ImmLabelState.kind == kind).with_for_update())
    if row.status == "Cancelled":
        # Cancellation retains historical documents. Do not treat a terminal
        # status read/retry as a new revision, deletion or preparation request.
        return state
    if not approved(row, saved):
        if state:
            supersede(db, state)
            state.state, state.error = "blocked", "Explicit saved approval into In process is required."
        return state
    if not historical_copies_ready(db, row, saved):
        if state:
            supersede(db, state)
            state.state, state.error = "blocked", f"{row.number}'s verified order-owned prescription copies are not ready."
        # The explicit preparation operation, never a status read, creates the
        # approved historical copies. No ready PDF can bypass that prerequisite.
        return None
    error = box_prescription_error(db, row, saved)
    if error:
        if state:
            supersede(db, state)
            state.state, state.error = "blocked", error[:200]
        return state
    spec = definition(kind)
    data = spec.inputs(row, saved, company(db) if kind in ("box-labels", "shipping-address", "abroad-letter") else None)
    if not enqueue:
        # Retrieval/status never create jobs. An unexpected old renderer/input
        # cannot remain downloadable; explicit retry or revision maintenance queues it.
        if state and state.fingerprint != fingerprint(data):
            supersede(db, state)
            state.state, state.error = "blocked", "Saved label inputs or renderer changed. Retry preparation explicitly."
        return state
    if not state:
        state = ImmLabelState(order_id=row.id, kind=kind, revision=uuid.uuid4(), fingerprint="",
                              input_ciphertext="", state="pending", attempts=0, next_attempt=utcnow())
        db.add(state)
    exhausted_explicit_attempt = (retry and state.attempts >= 5
                                 and state.next_attempt <= utcnow()
                                 and (state.state == "pending" or (
                                     state.state == "leased" and state.lease_until
                                     and state.lease_until <= utcnow())))
    if (state.fingerprint != fingerprint(data) or (retry and state.state in ("failed", "blocked"))
            or exhausted_explicit_attempt
            or (retry == "rebuild" and state.state == "ready")):
        replace(db, keys, state, data)
    return state


def company_changed(db, details):
    """Called inside the Invoice Details commit; no order business data changes."""
    lock(db)
    ImmLabelState, _ = document_models(db)
    from app.services.directory_runtime import crypto_scope
    with crypto_scope(db) as keys:
        for state in db.scalars(select(ImmLabelState).where(
                ImmLabelState.kind.in_(("box-labels", "shipping-address", "abroad-letter"))
                ).order_by(ImmLabelState.order_id, ImmLabelState.kind).with_for_update()):
            if state.kind in ("shipping-address", "abroad-letter"):
                from app.db.immunotherapy_models import ImmunotherapyOrder
                order = db.get(ImmunotherapyOrder, state.order_id)
                if not order or order.status == "Cancelled":
                    continue
            data = unseal(keys, input_domain(state.kind), state.revision, state.input_ciphertext)
            fields = definition(state.kind).COMPANY_FIELDS
            selected = {key: details.get(key, "") for key in fields}
            if state.kind == "shipping-address":
                selected["_error"] = ""
            if data["company"] != selected:
                data["company"] = selected
                replace(db, keys, state, data)


def status_view(state, kind="box-labels", *, can_recover=False, explicit_only=False):
    if state is None:
        return {"state": "unavailable", "message": "No saved labels have been prepared for this order and document kind.",
                "revision": None, "preparationAction": None}
    label = {"box-labels": "Box labels", "bottle-labels": "Bottle labels",
             "shipping-address": "Shipping address PDF", "abroad-letter": "Abroad letter PDF"}[kind]
    ready_message = f"{label} is ready." if kind in ("shipping-address", "abroad-letter") else f"{label} are ready."
    result = {"state": "pending" if state.state == "leased" else state.state,
              "message": state.error or (ready_message if state.state == "ready" else
                                         f"{label} preparation needs attention."),
              "revision": str(state.revision),
              "preparationAction": "retry" if state.state in ("failed", "blocked") else None}
    explicit_only = explicit_only or isinstance(state, BoxLabelState)
    now = utcnow()
    if state.state in ("pending", "leased"):
        live_lease = state.state == "leased" and state.lease_until and state.lease_until > now
        if live_lease:
            result["message"] = f"{label} have an active preparation lease. Refresh status after the attempt finishes."
        elif state.next_attempt and state.next_attempt > now:
            result["message"] = (f"{label} are waiting until {state.next_attempt.isoformat()} before another attempt is allowed."
                                  + (" This path requires an explicit attempt; refresh after that time."
                                    if explicit_only else ""))
        elif kind == "box-labels":
            result["message"] = (f"{label} are queued; no active preparation lease is recorded. "
                                 + ("Choose Generate box labels to run one bounded attempt for this order."
                                    if can_recover else "Ask an authorized administrator to prepare this approved order."))
            result["preparationAction"] = "retry" if can_recover else None
        elif explicit_only:
            result["message"] = (f"{label} are queued; no active preparation lease is recorded. "
                                  + ("Choose Generate labels to run one bounded attempt for this order."
                                     if can_recover else "Ask an authorized administrator to prepare this approved order."))
            result["preparationAction"] = "retry" if can_recover else None
        else:
            # A queued row is not evidence that any worker is currently running.
            result["message"] = f"{label} are queued; no active preparation lease is recorded. Refresh status to check progress."
        if state.error:
            result["message"] = state.error + " " + result["message"]
    if explicit_only and not can_recover:
        result["preparationAction"] = None
    return result


def recover_box_once(db, row, kind):
    """Only an explicit authorized operation may execute predecessor work.

    No sweep, schema activation or rendering inside a status GET. Explicit
    bottle attempts first reconcile this order/kind's abandoned write intents.
    Shipping/letter compatibility is limited to the same explicitly reviewed order;
    it does not activate a predecessor-wide queue sweep.
    The normal claim contract retains live leases, backoff and attempt limits.
    """
    state_model, _ = document_models(db)
    from app.services.immunotherapy_document_scope import requested_box_order
    if kind in ("bottle-labels", "shipping-address", "abroad-letter"):
        if state_model is BoxLabelState or not requested_box_order(row):
            return False
    elif kind != "box-labels" or state_model is not BoxLabelState:
        return False
    order_id = row.id
    db.commit()  # Release request locks before bounded rendering/private I/O.
    from app.services.immunotherapy_box_worker import process_one
    process_one(order_id, kind=kind)
    return True


def box_status(db, actor, current, row, *, retry=False):
    """Read eligibility without enqueueing; explicit POST alone prepares work."""
    from app.services.directory_runtime import crypto_scope
    from app.services.capability_policy import is_super_admin
    from app.services.immunotherapy_document_namespace import saved_number, prescription_namespace_ready

    historical = historical_document_order(row)
    can_prepare = not historical or current.role == "mr" or is_super_admin(current)
    if retry and historical:
        authorize_labels(db, actor, historical=True)
    result = {"state": "blocked", "message": "", "revision": None, "preparationAction": None}
    with crypto_scope(db) as keys:
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if row.status == "Cancelled":
            state = synchronize(db, keys, row, saved, enqueue=False)
            result = status_view(state)
            result["preparationAction"] = None
            if state is None:
                result["message"] = "This cancelled order has no retained labels. New preparation is not available."
        elif not approved(row, saved):
            result["message"] = ("Qualifying saved approval is missing. Labels require an explicitly approved order; "
                                 "label preparation does not approve or edit it.")
        else:
            error = box_prescription_error(db, row, saved, allow_reviewed_sources=historical)
            error = error or preparation_error(inputs(row, saved, company(db)))
            copies_missing = historical and not historical_copies_ready(db, row, saved)
            try:
                saved_number(db, row)
                if copies_missing:
                    prescription_namespace_ready(db)
            except ImmError as exc:
                error = error or exc.message
            if error:
                result["message"] = error
            elif copies_missing:
                result.update(state="unavailable", message=(
                    "Saved approval is present. Choose Generate box labels to retain verified order-owned prescription copies and prepare the PDF."
                    if can_prepare else "Ask a protected administrator to prepare this historical record."),
                    preparationAction="prepare" if can_prepare else None)
            else:
                state = synchronize(db, keys, row, saved, retry="rebuild" if retry is True else bool(retry),
                                    enqueue=bool(retry))
                result = status_view(state, can_recover=can_prepare)
                if state is None:
                    result.update(message=("Saved approval and verified prescriptions are present. Choose Generate box labels."
                                           if can_prepare else "Ask a protected administrator to prepare this historical record."),
                                  preparationAction="prepare" if can_prepare else None)
                elif not can_prepare:
                    result["preparationAction"] = None
    db.commit()
    if retry and result["state"] == "pending" and recover_box_once(db, row, "box-labels"):
        return status(db, actor, row.id)
    return result


def status(db, actor, order_id, *, retry=False, kind="box-labels"):
    from app.services.immunotherapy import find
    from app.services.directory_runtime import crypto_scope
    from app.services.capability_policy import is_super_admin
    from sqlalchemy.exc import SQLAlchemyError
    current = authorize_labels(db, actor)
    row = find(db, order_id)
    # Report document prerequisites without starting migrations or guessing a
    # historical identity from a display-number suffix.
    try:
        ready(db)
        supported = supports_kind(db, kind)
    except (SQLAlchemyError, ImmError):
        db.rollback()
        return {"state": "blocked", "message": "The required order-document schema or ownership guards could not be read. Ask an administrator to restore the document prerequisites; do not reapprove the order.",
                "revision": None, "preparationAction": None}
    if not supported:
        db.rollback()
        return {"state": "blocked", "message": "This document requires its separately activated schema. No schema change or order reapproval was performed.",
                "revision": None, "preparationAction": None}
    if kind == "box-labels":
        return box_status(db, actor, current, row, retry=retry)
    with crypto_scope(db) as keys:
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        historical = historical_document_order(row)
        can_prepare = not historical or current.role == "mr" or is_super_admin(current)
        if retry and historical:
            authorize_labels(db, actor, historical=True)
        if not allowed_scope(db, row, kind):
            result = {"state": "unavailable", "message": "This historical order is not enabled for this document kind.",
                      "revision": None, "preparationAction": None}
        elif row.status != "Cancelled" and not approved(row, saved):
            result = {"state": "blocked", "message": "Qualifying saved approval is missing. Labels require an explicitly approved order; label preparation does not approve or edit it.",
                      "revision": None, "preparationAction": None}
        elif (kind in ("shipping-address", "abroad-letter") and row.status != "Cancelled"
              and historical and not historical_copies_ready(db, row, saved)):
            result = {"state": "blocked", "message": (
                "Verified order-owned prescriptions must already be ready before document preparation. "
                "Arrange separately approved prescription recovery; this action never copies historical files."),
                "revision": None, "preparationAction": None}
        elif row.status != "Cancelled" and historical and not historical_copies_ready(db, row, saved):
            result = {"state": "unavailable",
                      "message": ("Saved approval is present. Historical preparation must retain verified order-owned prescription copies before labels can be prepared. "
                                  + ("Choose Generate bottle labels." if can_prepare else "Ask a protected administrator to prepare this historical record.")),
                      "revision": None, "preparationAction": "prepare" if can_prepare else None}
        else:
            state = synchronize(db, keys, row, saved, retry="rebuild" if retry else False,
                                kind=kind, enqueue=bool(retry))
            result = status_view(state, kind, can_recover=can_prepare,
                                 explicit_only=kind in ("bottle-labels", "abroad-letter")
                                 and requested_box_order(row))
            if not can_prepare:
                result["preparationAction"] = None
            if row.status == "Cancelled":
                result["preparationAction"] = None
                if state is None:
                    result["message"] = "This cancelled order has no retained labels. New preparation is not available."
            elif state is None:
                # E.g. the separate bottle-label path on a supported schema:
                # reads do not enqueue it, but an explicit operation can.
                result["preparationAction"] = "prepare" if can_prepare else "retry" if not historical else None
                result["message"] = ("Saved approval is present; these labels have not been prepared. "
                                     + ("Choose Generate bottle labels." if can_prepare else
                                        "Ask a protected administrator to prepare this historical record." if historical else
                                        "Choose Generate bottle labels."))
        if row.status != "Cancelled" and result["preparationAction"] is not None:
            # Offering an action is authoritative for the modal. Do not offer
            # preparation/retry when current prescription or bottle inputs
            # already prove it cannot proceed. This read never queues work.
            prerequisite_error = box_prescription_error(
                db, row, saved, allow_reviewed_sources=historical and kind != "abroad-letter")
            spec = definition(kind)
            prerequisite_error = prerequisite_error or spec.preparation_error(
                spec.inputs(row, saved, company(db) if kind in ("shipping-address", "abroad-letter") else None))
            if prerequisite_error:
                result.update(state="blocked", message=prerequisite_error, preparationAction=None)
        if kind in ("shipping-address", "abroad-letter"):
            # Same protected historical preparation as existing labels, but no
            # source copying or misleading label action in this status path.
            name = "shipping address" if kind == "shipping-address" else "abroad letter"
            result["message"] = result["message"].replace("Generate labels", f"Generate {name}")
            result["message"] = result["message"].replace("Generate bottle labels", f"Generate {name}")
            result["message"] = result["message"].replace("these labels", f"this {name} PDF").replace("Labels require", "Documents require")
            if result["preparationAction"] == "prepare" and not historical and not (
                    current.role == "mr" or is_super_admin(current)):
                # Print-granted staff retry current scoped work without a new
                # grant to the protected historical preparation operation.
                result["preparationAction"] = "retry"
            if row.status != "Cancelled" and allowed_scope(db, row, kind):
                from app.services.immunotherapy_document_namespace import saved_number
                try:
                    saved_number(db, row)
                except ImmError as exc:
                    result.update(state="blocked", message=exc.message, preparationAction=None)
    db.commit()
    if retry and result["state"] == "pending" and row.status != "Cancelled" and recover_box_once(db, row, kind):
        # Reauthorize and reread after I/O; never return a stale ready promise.
        return status(db, actor, order_id, kind=kind)
    return result


def authorize_labels(db, actor, *, historical=False):
    from app.services.immunotherapy import authorize
    from app.services.capability_policy import is_super_admin, allowed
    current = authorize(db, actor)
    if current.role != "mr":
        if not allowed(current, "immunotherapy", "print"):
            raise ImmError("Immunotherapy Print / PDF access is required.", 403, "access_denied")
        if historical and not is_super_admin(current):
            raise ImmError("Historical prescription preparation retains its protected actor rules. "
                           "Ask a protected administrator to prepare the approved historical record.",
                           403, "access_denied")
    return current


def prepare_it0003(db, actor, order_id, *, kind="box-labels"):
    """Legacy API service name; current boxes use the same authorized lifecycle."""
    from app.services.immunotherapy import find
    authorize_labels(db, actor)
    row = find(db, order_id)
    if kind in ("shipping-address", "abroad-letter"):
        # Shipping never initiates historical prescription copies. They must
        # already have been separately authorized and completed.
        authorize_labels(db, actor, historical=True)
        from app.services.directory_runtime import crypto_scope
        with crypto_scope(db) as keys:
            saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            error = box_prescription_error(db, row, saved)
            if not allowed_scope(db, row, kind) or not historical_copies_ready(db, row, saved) or error:
                raise ImmError(error or "Document preparation requires its existing approved scope and verified order-owned prescriptions; no historical copying was performed.",
                               409, "imm_document_scope")
        return status(db, actor, order_id, retry="generate", kind=kind)
    if kind == "bottle-labels" and requested_box_order(row):
        authorize_labels(db, actor, historical=True)
        from app.services.directory_runtime import crypto_scope
        with crypto_scope(db) as keys:
            saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            copies_ready = historical_copies_ready(db, row, saved)
        if copies_ready:
            return status(db, actor, order_id, retry="generate", kind=kind)
    if kind == "box-labels":
        from sqlalchemy.exc import SQLAlchemyError
        try:
            ready(db)
        except (SQLAlchemyError, ImmError):
            db.rollback()
            return status(db, actor, order_id, kind=kind)
        historical = historical_document_order(row)
        if historical:
            authorize_labels(db, actor, historical=True)
        from app.services.directory_runtime import crypto_scope
        with crypto_scope(db) as keys:
            saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            copies_ready = historical_copies_ready(db, row, saved)
        if not historical or copies_ready:
            # Already-owned verified files need no new historical copy or DDL.
            # Keep protected authorization above for reviewed historical jobs.
            return status(db, actor, order_id, retry="generate", kind=kind)
    def access():
        authorize_labels(db, actor, historical=True)
        return find(db, order_id)
    result = prepare_requested(db, access, actor=actor, kind=kind)
    row = access()
    if recover_box_once(db, row, kind):
        return status(db, actor, order_id, kind=kind)
    return result


def prepare_requested(db, access, *, actor=None, kind="box-labels"):
    """Shared API/operator product operation; no business snapshots are modified."""
    from app.services.directory_runtime import crypto_scope
    from app.services.immunotherapy_prescriptions import reserve_historical_copy, finalize
    row = access()
    if kind in ("shipping-address", "abroad-letter"):
        raise ImmError("This document never copies historical prescriptions. Use its protected preparation endpoint after prerequisites are restored.",
                       409, "imm_document_scope")
    # Product prerequisites, before committing any prescription-copy intent.
    ready(db)
    with crypto_scope(db) as keys:
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if not historical_document_order(row) or not allowed_scope(db, row, kind):
            raise ImmError("This order is not approved for historical preparation of this document.",
                           403, "imm_document_scope")
        if not supports_kind(db, kind):
            raise ImmError("This document requires its separately activated schema.", 409, "imm_document_schema")
        if not approved(row, saved):
            raise ImmError(f"{row.number} is {row.status}; explicit saved approval into In process is required. No approval or state change was made.",
                           409, "imm_label_approval")
        spec = definition(kind)
        data = spec.inputs(row, saved, company(db) if kind in ("box-labels", "shipping-address") else None)
        error = spec.preparation_error(data)
        if error:
            raise ImmError(error, 409, "imm_label_inputs")
        error = box_prescription_error(db, row, saved, allow_reviewed_sources=True)
        if error:
            raise ImmError(error, 409, "imm_prescription_copy")
        if kind == "box-labels" or not historical_copies_ready(db, row, saved):
            from app.services.immunotherapy_document_namespace import saved_number, prescription_namespace_ready
            saved_number(db, row)
            if not historical_copies_ready(db, row, saved):
                prescription_namespace_ready(db)
        copy_ids = reserve_historical_copy(db, row, saved)
    db.commit()  # Durable copy intent before private storage I/O.
    row = access()
    with crypto_scope(db) as keys:
        saved = unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if not approved(row, saved):
            raise ImmError(f"{row.number} no longer has qualifying saved approval.", 409, "imm_label_approval")
        finalize(db, row, copy_ids)
        state = synchronize(db, keys, row, saved, retry=True, kind=kind)
        result = status_view(state, kind)
        from app.db.models import AuditEvent
        db.add(AuditEvent(actor_id=actor.user.id if actor else None,
            session_id=getattr(actor, "session_id", None) if actor else None,
            action="immunotherapy_order_documents_prepared", resource_type="immunotherapy",
            resource_id=row.id, outcome="success",
            reason="host_preparation" if actor is None else "requested_preparation"))
    db.commit()
    return result
