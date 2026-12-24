"""Ordinary never-shipped cancellation. No deletion, refunds or Settings reversal.

Lock order: policy -> shared financial -> config/identity -> request -> order ->
notification deliveries -> inventory. Existing lifecycle/financial writers use
the same policy/financial boundary. All effects and exact outcomes commit once.
"""
import hashlib
import uuid
from sqlalchemy import select, text
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.order_cancellation_models import CancellationRequest as Request
from app.services import immunotherapy as common
from app.services.immunotherapy import ImmError, encode
from app.services.capability_policy import allowed

LABELS = {"immunotherapy": "IT", "kits": "Kit", "spt": "SPT", "lupin": "Lupin"}
NOTICE = ("Cancellation is permanent. Saved identifiers, prices, attachments and audit history remain. "
          "No refund, payment removal, Free KIT allowance refund or external-document recall is performed.")


def ready(db):
    """Exact forward-head probes; declaration only, never an activation helper."""
    db.execute(text("SELECT key,actor_id,kind,order_id,created_at,payload_ciphertext "
                    "FROM order_cancellation_requests LIMIT 0"))
    db.execute(text("SELECT returned_at,registered_at,source_kind FROM inventory_finished_units LIMIT 0"))
    for table, trigger, function in [
        ("order_cancellation_requests", "order_cancellation_outcomes_immutable", "guard_order_cancellation_outcome"),
        *((table, table + "_cancelled_terminal", "guard_cancelled_order")
          for table in ("immunotherapy_orders", "kits_orders", "spt_orders", "lupin_orders")),
    ]:
        if not db.scalar(text("""
            SELECT EXISTS (SELECT 1 FROM pg_trigger t JOIN pg_proc p ON p.oid=t.tgfoid
            WHERE t.tgrelid=to_regclass(:table) AND t.tgname=:trigger AND t.tgenabled='O'
              AND t.tgtype=27 AND p.proname=:function)
        """), dict(table=table, trigger=trigger, function=function)):
            raise RuntimeError("Cancellation immutability guards are required")


def service_for(kind):
    from app.services import kits, spt, lupin
    return {"immunotherapy": common, "kits": kits, "spt": spt, "lupin": lupin}[kind]


def protect(actor, kind):
    from app.core.master_catalogue import RESOURCE_ACTIONS
    read = any(allowed(actor, kind, action) for action in RESOURCE_ACTIONS[kind] if action != "cancel")
    if actor.role in {"mr", "doctor"} or not allowed(actor, kind, "cancel") or not read:
        raise ImmError("Family order access and explicit Cancel order permission are required.", 403, "access_denied")


def shipped(value):
    """Retained nested revision evidence counts even after a status correction."""
    if isinstance(value, list):
        return any(shipped(child) for child in value)
    if isinstance(value, dict):
        if value.get("status") in {"Shipped", "Delivered", "Returned"}:
            return True
        if any(value.get(key) for key in ("shippedAt", "deliveredAt", "actualDeliveryDate", "returnedAt")):
            return True
        if value.get("shipment") or value.get("shipmentHistory") or value.get("finishedReturn"):
            return True
        return any(shipped(child) for child in value.values())
    return False


def deliveries(db, kind, identity):
    from app.db.order_notification_models import OrderEvent, OrderDelivery
    return list(db.scalars(select(OrderDelivery).join(OrderEvent, OrderEvent.id == OrderDelivery.event_id)
        .where(OrderEvent.kind == kind, OrderEvent.order_id == identity).order_by(OrderDelivery.id).with_for_update()))


def impact(db, actor, keys, kind, row, saved, body):
    reasons, effects, prepared = [], [], []
    financial_evidence = None
    if row.version != body.expected_version:
        reasons.append("The saved order changed. Reopen its saved version and review cancellation again.")
    if row.status not in {"Confirmed", "Saved", "Approved", "In process", "Rejected"} or saved.get("cancellation"):
        reasons.append("Only a saved, never-shipped, not-yet-cancelled order can be cancelled.")
    if row.status in {"Shipped", "Delivered", "Returned"} or shipped(saved):
        reasons.append("Retained shipment/return history proves this order has already shipped; ordinary cancellation is unavailable.")
    # Immutable lifecycle evidence survives ordinary snapshot edits.
    if db.scalar(select(AuditEvent.id).where(AuditEvent.resource_id == row.id,
            AuditEvent.action.in_(["shipment_ship", "shipment_delivery", "shipment_delivered", "shipment_return"]),
            AuditEvent.outcome == "success").limit(1)):
        reasons.append("The audit history records shipment or later fulfilment. This order cannot be cancelled.")
    from app.db.settlement_models import SettlementEntry
    label = LABELS[kind]
    if db.scalar(select(SettlementEntry.id).where(
            SettlementEntry.kind == label, SettlementEntry.order_id == row.id).limit(1)):
        reasons.append("A payment allocation is still recorded against this order (verified or unverified). "
                       "Handle it through an existing authorized process first; cancellation cannot remove or refund it.")
    try:
        from app.services import settlements
        # Completeness validation, not a net-zero inference or legacy Paid flag.
        receipts = settlements.history(db, keys, {label: [row.id]}, require_complete=True)
        notes = receipts.credits[(label, row.id)]
        financial_evidence = dict(payments=receipts[(label, row.id)], credits=notes)
        if any(note["status"] == "Active" for note in notes):
            reasons.append("An active credit note remains. Resolve it through the existing authorized credit process first.")
    except (ImmError, common.DirectoryCryptoError):
        reasons.append("Financial dependencies cannot be established completely. Reconcile the recorded financial evidence first.")
    pending = deliveries(db, kind, row.id)
    if any(delivery.status == "sending" for delivery in pending):
        reasons.append("An external notification handoff is in progress. Resolve its in-flight outcome before cancellation; messages already handed off are not recalled.")
    if kind == "immunotherapy":
        if body.disposition is None:
            reasons.append("Explicitly choose Restore inventory (not physically prepared) or Add to Finished Floor (physically prepared).")
        elif not reasons:
            from app.services.order_cancellation_inventory import plan
            try:
                effects, prepared = plan(db, row, saved, body.disposition)
            except (ImmError, common.DirectoryCryptoError) as error:
                reasons.append(getattr(error, "message", "Inventory evidence is unreadable; reconcile it before cancelling."))
    elif body.disposition is not None:
        reasons.append("Inventory disposition is only applicable to Immunotherapy orders.")
    else:
        effects = [dict(kind="none", message="This order family has no recorded stock-consumption workflow. No inventory restoration.")]
    view = dict(orderId=str(row.id), number=row.number, version=row.version, status=row.status,
        disposition=body.disposition, eligible=not reasons, reasons=reasons, effects=effects, notice=NOTICE)
    # Bind even non-displayed evidence and delivery leases to the reviewed plan.
    token = hashlib.sha256(encode(dict(actor=str(actor.user.id), kind=kind, snapshot=saved, view=view,
        financial=financial_evidence,
        deliveries=[(str(d.id), d.status, str(d.lease_token)) for d in pending])).encode()).hexdigest()
    return dict(**view, token=token), prepared, pending


def transaction(db, actor, kind, work):
    def authorized(current, keys):
        protect(current, kind)  # Fresh revalidation precedes reads AND replays.
        return work(current, keys)
    return common.transaction(db, actor, authorized, resource=kind, action="cancel")


def review(db, actor, kind, identity, body):
    def work(current, keys):
        service = service_for(kind)
        row = service.find(db, identity)
        if row.version != body.expected_version:
            raise ImmError("The saved order changed. Refresh the saved order before reviewing cancellation again.",
                           409, "cancellation_review_stale")
        saved = service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        view, _, _ = impact(db, current, keys, kind, row, saved, body)
        return view
    return transaction(db, actor, kind, work)


def request_lock(db, key):
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": key.int % (2**63 - 1)})


def mutate(db, actor, kind, identity, body, *, reconcile=False):
    def work(current, keys):
        request_lock(db, body.idempotencyKey)
        payload = dict(kind=kind, orderId=str(identity), body=body.model_dump(mode="json"))
        prior = db.get(Request, body.idempotencyKey)
        if prior:
            if prior.actor_id != current.user.id or prior.kind != kind or prior.order_id != identity:
                raise ImmError("This request belongs to another actor or order.", 403, "access_denied")
            previous = common.unseal(keys, "cancellation_requests", prior.key, prior.payload_ciphertext)
            if previous["request"] != payload:
                raise ImmError("A cancellation key cannot be reused with another disposition or request.", 409, "cancellation_key_conflict")
            return previous["result"]
        result = None
        # A serialized absent outcome closes the key durably. A delayed original
        # can only replay this outcome, never commit after a new review starts.
        if reconcile:
            result = dict(state="absent", error="The frozen request was not committed and is now closed. Review again before a new request.")
        else:
            try:
                with db.begin_nested():
                    service = service_for(kind)
                    row = service.find(db, identity)
                    saved = service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                    view, prepared, pending = impact(db, current, keys, kind, row, saved, body)
                    if not view["eligible"]:
                        raise ImmError(" ".join(view["reasons"]), 409, "cancellation_blocked")
                    if view["token"] != body.reviewToken:
                        raise ImmError("The reviewed impact changed. Review this saved version again.", 409, "cancellation_review_stale")
                    if kind == "immunotherapy":
                        from app.services.order_cancellation_inventory import apply
                        apply(db, current, row, saved, body.disposition, view["effects"], prepared)
                    now = utcnow()
                    cancellation = dict(actorId=str(current.user.id), at=now.isoformat(),
                        disposition=body.disposition, version=row.version + 1, effects=view["effects"],
                        inventoryChanged=any(effect["kind"] != "none" for effect in view["effects"]),
                        financialClearance="No recorded allocations; no active or unresolved credit dependencies",
                        reviewToken=body.reviewToken)
                    saved["cancellation"], saved["status"] = cancellation, "Cancelled"
                    row.status, row.version = "Cancelled", row.version + 1
                    row.updated_by, row.updated_at = current.user.id, now
                    row.snapshot_ciphertext = service.seal(keys, "orders", row.id, saved)
                    for delivery in pending:
                        if delivery.status in {"pending", "leased"}:
                            delivery.status, delivery.category = "blocked", "order_cancelled"
                            delivery.lease_token, delivery.lease_until = None, None
                            delivery.updated_at = now
                    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                        action=f"{kind}_cancelled", resource_type=f"{kind}_order", resource_id=row.id,
                        outcome="success", request_id=db.info.get("request_id"), created_at=now))
                    db.flush()
                    from app.services.order_notifications import emit
                    emit(db, keys, kind, row, "order_cancelled", f"cancelled:{row.version}")
                    result = dict(state="committed", orderId=str(row.id), version=row.version, cancellation=cancellation)
            except ImmError as error:
                if error.status >= 500:
                    raise
                result = dict(state="rejected", error=error.message)
        db.add(Request(key=body.idempotencyKey, actor_id=current.user.id, kind=kind, order_id=identity,
            created_at=utcnow(), payload_ciphertext=common.seal(keys, "cancellation_requests", body.idempotencyKey,
                dict(request=payload, result=result))))
        db.flush()
        return result
    return transaction(db, actor, kind, work)
