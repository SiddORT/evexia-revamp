"""Version-bound corrections, never physical reversal or a second approval.

Call only after fresh family authorization and while holding the order lock.
The ordinary-edit policy remains separate from MR editability and decisions.
"""
from copy import deepcopy

from app.core.security import utcnow
from app.services.capability_policy import allowed
from app.services.immunotherapy import ImmError

LATE_STAGES = frozenset({"Approved", "In process", "Shipped", "Delivered"})


def can_edit(actor, kind, previous, *, parking=False):
    from app.services.order_approval import editable
    from app.services.free_kits import is_free
    if previous is None:
        return False
    if previous.get("status") in {"Returned", "Cancelled"} or previous.get("cancellation") or (kind == "kits" and is_free(previous)):
        return False
    if actor.role == "mr":
        return not parking and editable(kind, previous)
    if parking:
        if kind != "kits" or not allowed(actor, "custom", "kits_parking"):
            return False
    elif not allowed(actor, kind, "edit"):
        return False
    if previous.get("status") in LATE_STAGES:
        return allowed(actor, "custom", "approved_order_edit")
    return editable(kind, previous)


def require_edit(actor, kind, previous, *, parking=False):
    if previous and not can_edit(actor, kind, previous, parking=parking):
        raise ImmError(
            "This saved order cannot be edited with your current access and status. "
            "Approved corrections require family Edit and Edit Orders After Approval; "
            "Business Parking requires its own permission. Returned and Free KIT orders remain locked. "
            "Your draft is preserved.", 403, "order_correction_access")


def retry_access(actor, kind, previous):
    """A durable retry is not a way to retain a revoked late-edit grant."""
    require_edit(actor, kind, previous)


def require_write(actor, kind, previous):
    """Keep existing pending Import authority; late imports additionally need Edit."""
    if previous.get("status") in LATE_STAGES:
        require_edit(actor, kind, previous)
        return
    from app.services.order_approval import editable
    if not editable(kind, previous):
        raise ImmError("This order is not editable. Returned and Free KIT orders remain locked. "
                       "Your draft is preserved.", 403, "order_correction_access")


def retain_physical(data, saved):
    for key in ("materialConsumption", "finishedPreparation", "finishedReturn", "finishedReuse",
                "finishedFormulationBasis", "shipment", "shipmentHistory", "orderBatch"):
        if key in saved:
            data[key] = deepcopy(saved[key])


def preserve_evidence(actor, kind, data, previous, saved):
    """Keep immutable originals in the existing encrypted order envelope."""
    if not previous or previous.get("status") not in LATE_STAGES:
        return
    # This is intentionally repeated here: import writers must not bypass the
    # direct writer by carrying a broader Import grant.
    require_edit(actor, kind, previous)
    if data.get("status") != previous.get("status"):
        raise ImmError("Use the separate fulfillment action; corrections cannot change status.",
                       422, "order_correction_status")
    if data.get("paymentStatus") != previous.get("paymentStatus"):
        raise ImmError("Corrections cannot change payment decisions.", 422, "order_correction_payment")
    from app.services.order_approval import saved_pricing
    try:
        saved_pricing(kind, data)
    except (ValueError, KeyError, TypeError, ArithmeticError, ImmError):
        raise ImmError(
            "An approved correction must retain complete, consistent saved pricing and required documents. "
            "Historical evidence cannot be reconstructed from current defaults. Keep this draft and "
            "request a reconciliation of the original order.", 409, "order_correction_evidence") from None
    if kind == "immunotherapy":
        # Actual allocation, preparation and reuse are immutable. A new clinical
        # formulation needs an independently approved adjustment policy, not an
        # inferred reversal or a replay of approval.
        def physical(value):
            return {
                "patientId": value.get("patientId"),
                "dosage": value.get("dosage"),
                "histamine": value.get("histamine"),
                "saline": value.get("saline"),
                "groups": [
                    {"id": group.get("id"), "items": [
                        {key: item.get(key) for key in ("allergenId", "result", "extract", "dilution", "suborderId")}
                        for item in group.get("items", [])
                    ]}
                    for group in value.get("groups", [])
                ],
                "finishedSelections": value.get("finishedSelections", []),
            }
        if physical(data) != physical(previous):
            raise ImmError(
                "This correction changes the approved prescription/formulation or prepared-bottle basis. "
                "Ingredients and returned bottles cannot be reversed by editing. Keep this draft and "
                "request a separately reviewed physical adjustment; no change was saved.",
                409, "order_physical_correction_unsupported")
    # Snapshot-only revision: do not nest previous revision arrays recursively.
    history = list(saved.get("businessRevisions", []))
    if len(history) >= 100:
        raise ImmError("This order has reached the safe correction-history limit. "
                       "Keep your draft and request an archival review.", 409, "order_revision_limit")
    original = {key: deepcopy(value) for key, value in saved.items() if key != "businessRevisions"}
    history.append({
        "version": previous["version"], "revisedBy": str(actor.user.id),
        "revisedAt": utcnow().isoformat(), "snapshot": original,
    })
    data["businessRevisions"] = history
    retain_physical(data, saved)
