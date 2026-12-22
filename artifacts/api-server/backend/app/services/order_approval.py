"""Server-owned approval evidence inside existing encrypted order snapshots.

Historical decisions are never synthesized from status alone.
All callers run within the service transaction and hold the order row lock.
"""
from app.core.security import utcnow
from app.services.immunotherapy import ImmError


def editable(kind, previous):
    if not previous:
        return previous is None
    if previous.get("status") == "Cancelled" or previous.get("cancellation"):
        return False
    from app.services.free_kits import is_free
    if kind == "kits" and is_free(previous):
        return False
    if previous.get("approval"):
        return False
    if previous["status"] == "Rejected":
        return True
    pending = {"Draft", "Saved"} if kind == "spt" else {"Confirmed"}
    return previous["status"] in pending and not previous.get("rejection") and not previous.get("reviewDecision")


def pending(kind, previous):
    from app.services.free_kits import is_free
    if kind == "kits" and is_free(previous):
        return (previous["status"] == "Confirmed" and not previous.get("approval")
                and not previous.get("rejection") and not previous.get("reviewDecision"))
    return bool(previous and editable(kind, previous) and previous["status"] == ("Saved" if kind == "spt" else "Confirmed"))


def protect(db, kind, body, previous):
    from app.services.mr_orders import scope_identity
    if not scope_identity(db):
        return
    if previous and not editable(kind, previous):
        raise ImmError("This order is approved or closed and can no longer be edited. Your draft is preserved.", 409, "order_edit_closed")
    if previous and str(body.mrId) != previous.get("mrId"):
        raise ImmError("Order ownership cannot be changed.", 403, "mr_order_assignment")
    if kind != "spt":
        if body.status != (previous["status"] if previous else "Confirmed"):
            raise ImmError("Only Admin can change order decisions.", 403, "order_decision")
        if hasattr(body, "paymentStatus") and body.paymentStatus != (previous["paymentStatus"] if previous else "Unpaid"):
            raise ImmError("Only Admin can change payment decisions.", 403, "order_decision")
    elif previous and body.status != previous["status"] and previous["status"] in {"Saved", "Rejected"}:
        raise ImmError("Submitted orders cannot return to Draft.", 409, "order_edit_closed")
    if kind == "lupin" and previous:
        retained = {f["id"] for f in previous["attachments"]}
        if not retained.issubset(set(map(str, body.attachmentIds))):
            raise ImmError("Saved attachments must be retained.", 403, "mr_order_attachment")


def evidence(actor):
    return {"approvedBy": str(actor.user.id), "approvedAt": utcnow().isoformat()}


def preserve(actor, kind, data, previous, *, saved=None):
    from app.services.order_invoice_references import preserve as preserve_invoice
    preserve_invoice(data, saved)
    # IRNs cannot be supplied through normal edits/imports. Preserve the raw
    # encrypted authority, not a redacted or transport-shaped prior projection.
    data.pop("irn", None)
    if saved is not None and "irn" in saved:
        data["irn"] = saved["irn"]
    # Fulfillment is server-owned. Ordinary edits retain, but cannot submit or
    # clear, the encrypted shipping evidence (including older detail revisions).
    for key in ("shipment", "shipmentHistory"):
        if previous and key in previous:
            data[key] = previous[key]
    data["approval"] = previous.get("approval") if previous else None
    data["rejection"] = previous.get("rejection") if previous else None
    data["reviewHistory"] = list(previous.get("reviewHistory", [])) if previous else []
    data["reviewDecision"] = previous.get("reviewDecision") if previous else None
    data["correctionSaved"] = bool(previous and previous["status"] == "Rejected" and actor.role == "mr")
    if actor.role == "mr" and previous:
        fields = {"kits": ("kit", "lancets", "applicators", "tray"),
                  "lupin": ("patientCount", "patientIds"),
                  "spt": ("patients",), "immunotherapy": ("groups", "dosage", "histamine", "saline")}
        data["pricingNeedsReview"] = previous.get("pricingNeedsReview", False) or any(
            data.get(key) != previous.get(key) for key in fields[kind])
    else:
        data["pricingNeedsReview"] = False
    if saved is not None:
        # Retain prior revisions even on subsequent non-late saves.
        if "businessRevisions" in saved:
            data["businessRevisions"] = saved["businessRevisions"]
        from app.services.order_corrections import preserve_evidence
        preserve_evidence(actor, kind, data, previous, saved)


def record_decision(snapshot, actor, decision, version, reason=None):
    entry = {"decision": decision, "version": version, "actor": str(actor.user.id), "at": utcnow().isoformat()}
    if reason:
        entry["reason"] = reason
    if decision == "reject":
        entry["reason"] = reason
        snapshot["rejection"] = {"rejectedBy": entry["actor"], "rejectedAt": entry["at"], "reason": reason}
        snapshot["approval"] = None
    else:
        snapshot["approval"] = {"approvedBy": entry["actor"], "approvedAt": entry["at"], **({"reason": reason} if reason else {})}
        snapshot["rejection"] = None
    snapshot["reviewDecision"] = "Approved" if decision == "approve" else "Rejected"
    snapshot["reviewHistory"] = [*snapshot.get("reviewHistory", []), entry]
    snapshot["correctionSaved"] = False


def export_safe(value):
    """Reasons/history are private detail data, never implicit transfer fields."""
    result = {k: v for k, v in value.items() if k not in {
        "rejection", "reviewHistory", "correctionSaved", "pricingNeedsReview",
        "irn", "irnCanRecord", "irnCanCorrect", "irnCorrection"}}
    if isinstance(result.get("approval"), dict):
        result["approval"] = {key: item for key, item in result["approval"].items() if key != "reason"}
    return result


def imm_values(previous):
    from app.schemas.immunotherapy import ImmInput, ImmBottle, ImmItem
    values = {k: previous[k] for k in ImmInput.model_fields if k in previous}
    values["attachmentIds"] = [f["id"] for f in previous["attachments"]]
    values["groups"] = [{k: v for k, v in g.items() if k in ImmBottle.model_fields and k != "items"}
        | {"items": [{k: v for k, v in i.items() if k in ImmItem.model_fields} for i in g["items"]]}
        for g in previous["groups"]]
    return values


def saved_pricing(kind, previous):
    """Validate persisted amounts against the persisted basis; zero is not missing."""
    from decimal import Decimal
    if previous.get("pricingNeedsReview"):
        raise ValueError("Changed pricing basis requires Admin review")
    if kind == "immunotherapy":
        if previous.get("pricingPolicy") in ("configured_material_ml_v1", "category_count_total_mrp_v1", "configured_combination_mrp_v1"):
            from app.services.immunotherapy_material_pricing import validate_saved
            validate_saved(previous)
        from app.schemas.immunotherapy import ImmInput
        from app.services.immunotherapy_pricing import SUBORDER_BASIS
        if previous.get("pricingBasis") != SUBORDER_BASIS or any(
            g.get("mrp") is None or any(i.get("extract") is None or i.get("dilution") is None for i in g["items"])
            for g in previous["groups"]
        ):
            raise ValueError("Save one MRP per SUB and extract/dilution for every child")
        ImmInput.model_validate(imm_values(previous), context={"historical_business_text": True})
        if not previous["attachments"]:
            raise ValueError("Missing prescription")
        from app.services.immunotherapy_pricing import prepare_suborders
        prepare_suborders(imm_values(previous)["groups"], previous, ImmError)
        total = sum((Decimal(g["mrp"]) for g in previous["groups"]), Decimal(0))
        if total * 100 != previous.get("totalMinor") or total > Decimal("100000000"):
            raise ValueError("Stale saved total")
        return
    if kind == "spt":
        if not previous["patients"] or any(p.get("amount") in ("", None) for p in previous["patients"]):
            raise ValueError("Missing patient pricing")
        from app.schemas.spt import SptInput
        SptInput.model_validate({key: previous[key] for key in ("doctorId", "mrId", "remarks", "status")}
            | {"patients": [{k: p[k] for k in ("id", "source", "amount")} for p in previous["patients"]]},
            context={"historical_business_text": True})
        if Decimal(previous["total"]) != sum((Decimal(p["amount"]) for p in previous["patients"]), Decimal(0)):
            raise ValueError("Stale patient total")
        return
    from app.schemas.kits import KitsInput
    from app.schemas.lupin import LupinInput
    contract = KitsInput if kind == "kits" else LupinInput
    values = {key: previous[key] for key in contract.model_fields
        if key in previous and key not in {"pricing", "businessParking", "poNumber"}}
    values["attachmentIds"] = [f["id"] for f in previous["attachments"]]
    body = contract.model_validate(values, context={"historical_business_text": True})
    if kind == "kits":
        from app.schemas.kits_pricing import KitsPricingInput, calculate
        raw = previous.get("pricing")
        if not raw:
            raise ValueError("No saved pricing")
        price = KitsPricingInput.model_validate({k: raw[k] for k in KitsPricingInput.model_fields if k in raw})
        if calculate(body, price, raw["taxPercentage"], raw.get("gstPolicy")) != {k: v for k, v in raw.items() if k != "gstPolicy" or v is not None}:
            raise ValueError("Stale supply pricing")
    else:
        if body.price is None:
            raise ValueError("Missing test pricing")
        if Decimal(previous["total"]) != Decimal(body.patientCount) * Decimal(body.price):
            raise ValueError("Stale count pricing")
        if not values["attachmentIds"]:
            raise ValueError("Missing verified attachment")


def eligibility(kind, previous):
    reviewable = pending(kind, previous)
    reason = ""
    if reviewable:
        try:
            from app.services.free_kits import is_free
            if not (kind == "kits" and is_free(previous)):
                saved_pricing(kind, previous)
        except (ValueError, KeyError, TypeError, ArithmeticError, ImmError):
            reason = ("Save suborder-MRP pricing, valid composition, extract and dilution for every allergen, and a verified patient prescription before approving. Reopen Edit order."
                      if kind == "immunotherapy" else
                      "Save complete, valid pricing for the current saved items/patients before approving. Reopen Edit order to review pricing.")
        if kind == "lupin" and not previous.get("attachments"):
            reason = "Attach a verified Lupin document and save the order before approving. Reopen Edit order."
    else:
        reason = "Submit this draft before review." if previous["status"] == "Draft" else "This order has already been decided or is closed."
    return {"canApprove": reviewable and not reason, "canReject": reviewable, "approvalUnavailable": reason}


def approve(db, actor, identity, body, kind, *, decision="approve"):
    from app.services import kits, spt, lupin, immunotherapy
    from app.services.capability_policy import is_super_admin
    from app.db.models import AuditEvent
    service = {"kits": kits, "spt": spt, "lupin": lupin, "immunotherapy": immunotherapy}[kind]
    def work(current, keys):
        if current.role == "mr" or (kind in {"kits", "lupin"} and not is_super_admin(current)):
            raise ImmError("Admin approval access is required.", 403, "access_denied")
        def write():
            row = service.find(db, identity)
            previous = service.project(keys, row)
            if row.version != body.expected_version:
                raise ImmError("Order changed. Your entries are preserved. Reopen the saved order separately before deciding.", 409, "order_stale")
            available = eligibility(kind, previous)
            if not available["canReject"]:
                raise ImmError(available["approvalUnavailable"], 409, "order_approval")
            if decision == "approve" and not available["canApprove"]:
                raise ImmError(available["approvalUnavailable"], 422, "order_pricing")
            if kind in {"kits", "spt", "lupin"}:
                from app.schemas.order_approval import OrderApprovalNote, OrderRejection
                contract = OrderRejection if decision == "reject" else OrderApprovalNote
                try:
                    decision_reason = contract.model_validate(body.model_dump()).reason
                except ValueError:
                    message = ("Enter a plain-text decision reason of 1–2000 characters." if decision == "reject"
                               else "Enter a plain-text approval note of up to 2000 characters, or leave it blank.")
                    raise ImmError(message, 422, "order_decision_reason") from None
                from app.services.free_kits import is_free
                if decision == "approve" and row.mr_id and not (kind == "kits" and is_free(previous)):
                    from app.services.order_financial_review import review
                    financial = review(db, keys, kind, row, previous, previous)
                    if body.financialReviewToken != financial["token"]:
                        raise ImmError("Financial evidence changed or was not reviewed. Refresh financial review before approving this saved version.",
                                       409, "order_financial_review_stale")
            # Validate the complete saved submission, not Admin-supplied replacements.
            if decision == "approve" and kind == "immunotherapy":
                # Inventory writers take this lock before material/location rows.
                from app.services import inventory
                inventory.lock(db)
                from app.schemas.immunotherapy import ImmInput
                values = imm_values(previous)
                db.info["imm_actor"] = current.user.id
                service.resolved(db, ImmInput.model_validate(values, context={"historical_business_text": True}), previous)
            elif decision == "approve" and kind == "spt":
                from app.schemas.spt import SptInput
                SptInput.model_validate({key: previous[key] for key in ("doctorId", "mrId", "patients", "remarks", "status")}
                    | {"patients": [{k: p[k] for k in ("id", "source", "amount")} for p in previous["patients"]]},
                    context={"historical_business_text": True})
            elif decision == "approve":
                from app.schemas.kits import KitsInput
                from app.schemas.lupin import LupinInput
                contract = KitsInput if kind == "kits" else LupinInput
                values = {key: previous[key] for key in contract.model_fields
                    if key in previous and key not in {"pricing", "businessParking", "poNumber"}}
                values["attachmentIds"] = [f["id"] for f in previous["attachments"]]
                if kind == "lupin" and not values["attachmentIds"]:
                    raise ImmError("A verified attachment is required before approval.", 422, "order_approval")
                # Retained historical identities remain valid, but revoked or
                # unverified file records cannot become new approval evidence.
                service.resolved(db, current, keys, contract.model_validate(values, context={"historical_business_text": True}), previous,
                                 **({"approval_validation": True} if kind == "kits" else {}))
            snapshot = service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            if decision == "approve" and kind == "immunotherapy":
                from app.services.immunotherapy_consumption import consume
                consume(db, current, row, snapshot, body.batchReviewToken)
            if decision == "reject":
                from app.schemas.order_approval import OrderRejection
                body_reason = OrderRejection.model_validate(body.model_dump()).reason
            else:
                body_reason = decision_reason if kind in {"kits", "spt", "lupin"} else None
            record_decision(snapshot, current, decision, row.version + 1, body_reason)
            if decision == "approve":
                from app.services.order_invoice_references import KINDS, assign
                assign(KINDS[kind], row, snapshot, recorded_at=snapshot["approval"]["approvedAt"])
            snapshot["status"] = row.status = "In process" if decision == "approve" else "Rejected"
            row.version += 1
            row.updated_by, row.updated_at = current.user.id, utcnow()
            row.snapshot_ciphertext = service.seal(keys, "orders", row.id, snapshot)
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                action=f"{kind}_{'approved' if decision == 'approve' else 'rejected'}", resource_type=f"{kind}_order", resource_id=row.id,
                outcome="success", request_id=db.info.get("request_id"), created_at=row.updated_at))
            db.flush()
            if kind == "immunotherapy":
                from app.services.immunotherapy_box_labels import synchronize_all
                synchronize_all(db, keys, row, snapshot,
                                queue_shipping=decision == "approve" and row.status == "In process",
                                queue_abroad=decision == "approve" and row.status == "In process")
            from app.services.order_notifications import emit
            emit(db, keys, kind, row, "order_confirmed" if decision == "approve" else "order_rejected",
                 f"decision:{row.version}")
            return service.project(keys, row)
        def recover_labels(original, result):
            if kind == "immunotherapy":
                row = service.find(db, identity)
                from app.services.immunotherapy_box_labels import synchronize_all
                synchronize_all(db, keys, row, service.unseal(keys, "orders", row.id, row.snapshot_ciphertext),
                                approval_replay=True)
            return result
        return service.idempotent(db, current, keys, body.idempotencyKey,
            {"operation": decision, "id": str(identity), "body": body.model_dump(mode="json", exclude_unset=True)}, write,
            # A committed actor-bound rejection closes a stale IT plan even if
            # an earlier reply was lost. Delayed retries cannot later consume it.
            **({"terminal_rejections": True, "replay": recover_labels} if kind == "immunotherapy" and decision == "approve" else {}))
    # Lupin has no assignable Edit action. Its transaction still locks policy,
    # financial eligibility and identity; work requires the revalidated protected
    # Super Admin before reading an order or recovering a prior decision.
    return service.transaction(db, actor, work, action=None if kind == "lupin" else "edit")


def resubmit(db, actor, identity, body, kind):
    from app.services import kits, spt, lupin, immunotherapy
    from app.services.mr_orders import scope_identity
    from app.db.models import AuditEvent
    service = {"kits": kits, "spt": spt, "lupin": lupin, "immunotherapy": immunotherapy}[kind]

    def work(current, keys):
        if current.role != "mr" or not scope_identity(db):
            raise ImmError("Only the owning MR can resubmit a rejected order.", 403, "access_denied")

        def write():
            row = service.find(db, identity)
            previous = service.project(keys, row)
            if row.version != body.expected_version:
                raise ImmError("Order changed. Your draft is preserved.", 409, "order_stale")
            if previous["status"] != "Rejected" or not editable(kind, previous) or not previous.get("correctionSaved"):
                raise ImmError("Save corrections to this rejected order before explicitly resubmitting.", 409, "order_resubmit")
            from app.schemas.immunotherapy import ImmInput
            from app.schemas.spt import SptInput
            from app.schemas.lupin import LupinInput
            from app.schemas.kits import KitsInput
            contract = {"immunotherapy": ImmInput, "spt": SptInput, "lupin": LupinInput, "kits": KitsInput}[kind]
            target = "Saved" if kind == "spt" else "Confirmed"
            values = {k: previous[k] for k in contract.model_fields if k in previous
                      and k not in {"pricing", "businessParking", "poNumber"}}
            values["status"] = target
            if kind == "spt":
                values["patients"] = [{k: p[k] for k in ("id", "source", "amount")} for p in previous["patients"]]
            else:
                values["attachmentIds"] = [f["id"] for f in previous["attachments"]]
            if kind == "immunotherapy":
                values = imm_values(previous)
                values["status"] = target
                values["poNumber"] = None
                values["groups"] = imm_values(previous)["groups"]
                if previous.get("pricingBasis") != "suborder_mrp_v1":
                    values["groups"] = [{**g, "mrp": None, "items": [
                        {**i, "rate": None} for i in g["items"]]} for g in values["groups"]]
            submission = contract.model_validate(values, context={"historical_business_text": True})
            # Validate with the normal ownership, reference and verified-file rules,
            # using a pending validation snapshot only; no ordinary status bypass.
            validation_previous = {**previous, "status": target, "approval": None, "rejection": None, "reviewDecision": None}
            if kind == "immunotherapy":
                db.info["imm_actor"] = current.user.id
                service.resolved(db, submission, validation_previous)
            elif kind == "spt":
                service.resolve(db, keys, submission, validation_previous, row.date)
            else:
                service.resolved(db, current, keys, submission, validation_previous)
            if kind == "lupin" and not previous["attachments"]:
                raise ImmError("A verified attachment is required.", 422, "order_resubmit")
            snapshot = service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            history = list(snapshot.get("reviewHistory", []))
            if not history and snapshot.get("rejection"):
                history.append({"decision": "reject", "legacy": True, **snapshot["rejection"]})
            history.append({"decision": "resubmit", "actor": str(current.user.id), "at": utcnow().isoformat(), "version": row.version + 1})
            snapshot.update(status=target, approval=None, rejection=None, reviewDecision=None,
                            correctionSaved=False, reviewHistory=history)
            from app.services.order_eligibility import enforce
            enforce(db, keys, kind, snapshot, row=row, previous=previous)
            row.status = target
            row.version += 1
            row.updated_by, row.updated_at = current.user.id, utcnow()
            row.snapshot_ciphertext = service.seal(keys, "orders", row.id, snapshot)
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id, action=f"{kind}_resubmitted",
                resource_type=f"{kind}_order", resource_id=row.id, outcome="success",
                request_id=db.info.get("request_id"), created_at=row.updated_at))
            if kind == "immunotherapy":
                from app.services.upcoming_dosage import end_stops_for_patient
                end_stops_for_patient(db, current, row.patient_id, row.updated_at)
            db.flush()
            from app.services.order_notifications import emit
            emit(db, keys, kind, row, "order_resubmitted", f"resubmit:{row.version}")
            return service.project(keys, row)
        return service.idempotent(db, current, keys, body.idempotencyKey,
            {"operation": "resubmit", "id": str(identity), "body": body.model_dump(mode="json", exclude_unset=True)}, write)
    return service.transaction(db, actor, work, action="edit")
