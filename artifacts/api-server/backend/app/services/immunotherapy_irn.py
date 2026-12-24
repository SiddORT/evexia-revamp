"""Narrow, version-bound IRN corrections; no ordinary order or fulfillment writes."""
import uuid
from datetime import datetime
from pydantic import ValidationError
from sqlalchemy import select, text
from sqlalchemy.orm import object_session
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.schemas.order_irn import ImmOrderIRN, ImmIRNCorrectionReceipt, OrderIRNInput
from app.services import immunotherapy
from app.services.immunotherapy import ImmError
from app.services.order_irn import eligible, permitted

# Audit resource types under which each family's shipments are retained.
SHIPPED_RESOURCES = {
    "immunotherapy": ("it_order", "immunotherapy_order"),
    "kits": ("kit_order", "kits_order"),
    "spt": ("spt_order",),
    "lupin": ("lupin_order",),
}


def can_correct(row, saved, kind="immunotherapy"):
    """Positive modern approval evidence; never infer never-shipped from status."""
    if (not eligible(row, saved) or row.status != "In process"
            or saved.get("status") != "In process" or saved.get("reviewDecision") != "Approved"
            or any(key in saved for key in ("shipment", "shipmentHistory", "finishedPreparation", "finishedReturn"))):
        # Even null/malformed retained shipment fields require manual review.
        return False
    if kind != "immunotherapy":
        # Also veto shipment dates or statuses retained anywhere in the snapshot.
        from app.services.order_cancellation import shipped as retained_shipment
        if retained_shipment(saved):
            return False
    try:
        irn = ImmOrderIRN.model_validate(saved["irn"])
        if (OrderIRNInput.plain_number(irn.number) != irn.number or len(irn.number) > 256
                or type(saved["irn"]["recordVersion"]) is not int
                or not 1 <= irn.recordVersion <= row.version
                or datetime.fromisoformat(irn.recordedAt.replace("Z", "+00:00")).tzinfo is None):
            return False
        corrections = saved["irn"].get("corrections", [])
        if not isinstance(corrections, list):
            return False
        version = irn.recordVersion
        for index, entry in enumerate(corrections):
            correction = ImmIRNCorrectionReceipt.model_validate(entry)
            OrderIRNInput.plain_number(entry["previousNumber"])
            OrderIRNInput.plain_number(correction.number)
            if (not version < correction.correctionVersion <= row.version
                    or entry["previousVersion"] != correction.correctionVersion - 1
                    or correction.number == entry["previousNumber"]
                    or datetime.fromisoformat(correction.correctedAt.replace("Z", "+00:00")).tzinfo is None
                    or (index and entry["previousNumber"] != corrections[index - 1]["number"])):
                return False
            version = correction.correctionVersion
        if corrections:
            last_correction = corrections[-1]
            if (last_correction["number"] != irn.number
                    or any(saved["irn"].get(key) != last_correction[key]
                           for key in ("correctedAt", "correctedBy", "correctionVersion"))):
                return False
        elif any(saved["irn"].get(key) is not None for key in ("correctedAt", "correctedBy", "correctionVersion")):
            return False
        history = saved["reviewHistory"]
        if not isinstance(history, list) or not history:
            return False
        prior_version = 0
        for entry in history:
            if (entry["decision"] not in {"approve", "reject", "resubmit"}
                    or type(entry["version"]) is not int or not prior_version < entry["version"] <= row.version):
                return False
            uuid.UUID(entry["actor"])
            if datetime.fromisoformat(entry["at"].replace("Z", "+00:00")).tzinfo is None:
                return False
            prior_version = entry["version"]
        last = history[-1]
        approval = saved["approval"]
        if (last["decision"] != "approve" or last["actor"] != approval["approvedBy"]
                or last["at"] != approval["approvedAt"] or last["version"] > irn.recordVersion):
            return False
        uuid.UUID(last["actor"])
        if datetime.fromisoformat(last["at"].replace("Z", "+00:00")).tzinfo is None:
            return False
    except (KeyError, TypeError, ValueError, AttributeError, ValidationError):
        return False
    db = object_session(row)
    if db is None:
        return False
    # Retained server audit evidence independently vetoes correction, even if an
    # inconsistent historical snapshot has lost its shipment fields.
    shipped = db.scalar(select(AuditEvent.id).where(
        AuditEvent.resource_id == row.id,
        AuditEvent.resource_type.in_(SHIPPED_RESOURCES[kind]),
        AuditEvent.action.in_(("shipment_ship", "shipment_delivery", "shipment_delivered", "shipment_return")),
        AuditEvent.outcome == "success").limit(1))
    return shipped is None


def _replay_or_write(db, source, current, keys, key, payload, write):
    """Same retry contract as Immunotherapy, for the other families' journals."""
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key.int % (2**63 - 1)})
    prior = db.get(source.Retry, key)
    if prior:
        saved = source.unseal(keys, "requests", key, prior.response_ciphertext) \
            if prior.actor_id == current.user.id else None
        if saved is None or immunotherapy.encode(saved["request"]) != immunotherapy.encode(payload):
            raise ImmError("Retry identity belongs to a different request. Retry the original unchanged submission.",
                           409, "order_irn_retry")
        if saved.get("failure"):
            return immunotherapy.RejectedMutation(saved["failure"])
        original = saved["result"]
        latest = source.project(keys, source.find(db, uuid.UUID(original["id"])))
        return {**latest, "irnCorrection": original["irnCorrection"]}
    try:
        # Roll back attempted changes, but commit the rejection tombstone.
        with db.begin_nested():
            result, record = write(), {"request": payload}
        record["result"] = result
    except ImmError as error:
        if not 400 <= error.status < 500:
            raise
        failure = dict(message=error.message, status=error.status, code=error.code)
        result, record = immunotherapy.RejectedMutation(failure), {"request": payload, "failure": failure}
    db.add(source.Retry(key=key, actor_id=current.user.id,
                        response_ciphertext=source.seal(keys, "requests", key, record)))
    return result


def correct(db, actor, identity, body, kind="immunotherapy"):
    from app.schemas.immunotherapy import ImmIRNCorrectionRecord
    from app.services import kits, spt, lupin
    source = {"immunotherapy": immunotherapy, "kits": kits, "spt": spt, "lupin": lupin}[kind]

    def work(current, keys):
        if not permitted(current, kind):
            raise ImmError("Order approval access is required.", 403, "access_denied")

        def write():
            row = source.find(db, identity)  # Same order lock as shipments.
            saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            if row.version != body.expected_version:
                raise ImmError("The saved order changed. Refresh before correcting its IRN.",
                               409, "order_irn_stale")
            if not can_correct(row, saved, kind):
                raise ImmError("Only an approved order with verified never-shipped history accepts an IRN correction.",
                               409, "order_irn_ineligible")
            previous = saved["irn"]
            if previous["number"] == body.number:
                raise ImmError("The IRN is unchanged. Cancel or enter a corrected value.",
                               409, "order_irn_unchanged")
            now = utcnow()
            receipt = dict(operationId=str(body.idempotencyKey), number=body.number,
                           correctedBy=str(current.user.id), correctedAt=now.isoformat(),
                           correctionVersion=row.version + 1)
            # Entire preceding authority, including earlier corrections, remains
            # encrypted. Do not put old/new text in ordinary audit metadata.
            saved["irn"] = {
                **previous, "number": body.number,
                **{key: receipt[key] for key in ("correctedBy", "correctedAt", "correctionVersion")},
                "corrections": [*previous.get("corrections", []), {
                    **receipt, "previousNumber": previous["number"],
                    "previousVersion": row.version,
                }],
            }
            row.version += 1
            row.updated_by, row.updated_at = current.user.id, now
            row.snapshot_ciphertext = source.seal(keys, "orders", row.id, saved)
            db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                action=f"{kind}_irn_corrected", resource_type=f"{kind}_order",
                resource_id=row.id, outcome="success",
                request_id=db.info.get("request_id"), created_at=now))
            db.flush()
            from app.services.order_notifications import emit
            emit(db, keys, kind, row, "order_irn_saved", f"irn:{row.version}")
            return {**source.project(keys, row), "irnCorrection": receipt}

        # Recover the ORIGINAL correction receipt with the CURRENT saved order.
        # Later corrections/shipping cannot trap an exact retry as ambiguous or
        # make it overwrite subsequent work. Rejections commit a retry tombstone.
        payload = dict(operation="correct_irn", id=str(identity), body=body.model_dump(mode="json"))
        if kind == "immunotherapy":
            return source.idempotent(db, current, keys, body.idempotencyKey, payload,
                write, terminal_rejections=True,
                replay=lambda original, latest: {**latest, "irnCorrection": original["irnCorrection"]})
        return _replay_or_write(db, source, current, keys, body.idempotencyKey, payload, write)

    if kind == "immunotherapy":
        return source.transaction(db, actor, work, action="edit", response_model=ImmIRNCorrectionRecord)
    result = source.transaction(db, actor, work, action="edit" if kind == "spt" else None)
    # These transactions commit the tombstone and return it for raising here.
    if isinstance(result, immunotherapy.RejectedMutation):
        raise result.error
    return result
