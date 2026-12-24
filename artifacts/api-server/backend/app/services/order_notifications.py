"""Transactional intent only. No transport, manager lookups or historical scans."""
import uuid
from datetime import timedelta
from sqlalchemy import select, func
from fastapi import HTTPException
from app.core.security import utcnow
from app.core.config import get_settings
from app.db.models import User, MRProfile
from app.db.mr_models import MRDirectory
from app.db.order_notification_models import OrderEvent as Event, OrderAlert as Alert, OrderDelivery as Delivery, OrderEventTemplate as Template
from app.db.order_notification_models import OrderNotificationOrigin as Origin
from app.services.order_notification_crypto import seal, unseal
from app.services.order_event_contract import EVENTS
from app.services.notification_catalog import CATALOG, RECIPIENTS, event_label
from app.services.notification_events import (
    safely, deliveries, admin_recipient, mr_recipient, doctor_recipient, patient_recipient)
from app.db.spt_models import SptMembership as SptPatient
from app.db.lupin_models import LupinPatient
from app.services.auth import revalidate_identity
from app.services.capability_policy import is_super_admin

RETENTION_DAYS = 180


def placing_identity(db, keys, kind, row):
    # Retain creation-time identity across edits/reassignment. Never interpret
    # today's assigned MR or latest editor as the person who placed the order.
    prior = db.scalar(select(Origin).where(Origin.kind == kind, Origin.order_id == row.id))
    if prior:
        return prior
    user_id, mr_id = None, None
    profile = db.scalar(select(MRProfile).where(MRProfile.user_id == row.created_by))
    if profile and profile.id == row.mr_id:
        user = db.get(User, profile.user_id)
        if user and user.system_role == "mr":
            user_id, mr_id = user.id, profile.id
    mr = db.get(MRDirectory, mr_id) if mr_id else None
    identity = uuid.uuid4()
    prior = Origin(id=identity, kind=kind, order_id=row.id, user_id=user_id, mr_id=mr_id,
        payload_ciphertext=seal(keys, identity, {"mrName": mr.name if mr else "Not placed by an MR"}))
    db.add(prior)
    db.flush()
    return prior


def emit(db, keys, kind, row, event, source_key, *, amount=None, snapshot=None, facts=None):
    """Call under the existing business row lock, before its commit.

    Natural source keys + SQL uniqueness protect competing/replayed intent.
    Configuration is inspected NOW; blocked records are terminal, not a backlog.
    A recording failure never undoes the order action.
    """
    if event not in CATALOG:
        raise ValueError("Unknown order event")
    safely(db, lambda _: _emit(db, keys, kind, row, event, source_key, amount, snapshot, facts))


def _order_patients(db, kind, row):
    if kind in ("immunotherapy", "kits"):
        return [row.patient_id] if row.patient_id else []
    if kind == "lupin":
        return list(db.scalars(select(LupinPatient.patient_id).where(
            LupinPatient.order_id == row.id).order_by(LupinPatient.patient_id)))
    # SPT-only registrations hold no contact details; only Patient Master ones do.
    return list(db.scalars(select(SptPatient.master_patient_id).where(
        SptPatient.order_id == row.id, SptPatient.master_patient_id.is_not(None))
        .order_by(SptPatient.master_patient_id)))


def _saved(db, keys, kind, row):
    try:
        from app.services.order_cancellation import service_for
        return service_for(kind).unseal(keys, "orders", row.id, row.snapshot_ciphertext)
    except Exception:
        return {}  # The message is still sent; missing facts read "Not applicable".


def _emit(db, keys, kind, row, event, source_key, amount, snapshot, facts):
    if db.scalar(select(Event.id).where(Event.kind == kind, Event.order_id == row.id,
                                        Event.source_key == source_key)):
        return
    settings = get_settings()
    origin = placing_identity(db, keys, kind, row)
    placer_user, placer_mr = origin.user_id, origin.mr_id
    # The first eight events follow the placing MR; an order entered for an MR by
    # Admin or staff, and every later addition, follows the order's own MR.
    mr_id = (placer_mr if event in EVENTS else None) or row.mr_id
    mr = db.get(MRDirectory, mr_id) if mr_id else None
    name = (unseal(keys, origin.id, origin.payload_ciphertext)["mrName"] if placer_mr and mr_id == placer_mr
            else mr.name if mr else "Not placed by an MR")
    state = {"order_placed": "Awaiting review", "order_confirmed": "Confirmed",
             "order_rejected": "Rejected", "order_resubmitted": "Awaiting review",
             "order_shipped": "Shipped", "order_delivered": "Delivered",
             "order_returned": "Returned", "order_transaction": "Transaction recorded",
             "order_cancelled": "Cancelled", "payment_verified": "Payment verified",
             "credit_issued": "Credit note issued", "credit_reversed": "Credit note reversed"}.get(event, row.status)
    now, identity = utcnow(), uuid.uuid4()
    from app.services.immunotherapy_placement_notification import scoped, facts as placement_facts, ASSIGNMENT
    row_event = Event(id=identity, kind=kind, order_id=row.id, source_key=source_key,
                      event=event, placer_user_id=placer_user, placer_mr_id=placer_mr,
                      created_at=now)
    shipment = _saved(db, keys, kind, row) if event in ("order_shipped", "order_delivered",
                                                        "order_rejected") else {}
    rejection = shipment.get("rejection") or {}
    shipment = shipment.get("shipment") or {}
    extra = dict(courier_name=shipment.get("courierName"), tracking_number=shipment.get("trackingId"),
                 rejection_reason=rejection.get("reason") if event == "order_rejected" else None,
                 **(facts or {}))
    recipients = []
    for role in CATALOG[event][1]:
        if role == "admin":
            recipients.append(admin_recipient(db))
        elif role == "mr":
            recipients.append(mr_recipient(db, mr_id))
        elif role == "doctor":
            recipients.append(doctor_recipient(db, row.doctor_id))
        else:
            recipients.extend(patient_recipient(db, patient) for patient in _order_patients(db, kind, row))
    recipients = [target for target in recipients if target]
    payload = dict(number=row.number, status=state, mrName=name, amount=amount,
                   facts={key: value for key, value in extra.items() if value},
                   names={target.type: target.name for target in recipients if target.type != "patient"},
                   patientNames={str(target.id): target.name for target in recipients
                                 if target.type == "patient"})
    special = scoped(row_event)
    if special and snapshot is not None:
        payload.update(placement_facts(snapshot, now))
    link_category = None
    if special:
        from app.services.immunotherapy_placement_notification import order_url
        try:
            payload["orderDetailsUrl"] = order_url(db, settings, row.id)
        except (ValueError, PermissionError):
            link_category = "trusted_portal_origin_required"
    row_event.payload_ciphertext = seal(keys, identity, payload)
    db.add(row_event)
    db.flush()
    # The bell stays as it was: the original order events, Super Admin and MR only.
    for target in recipients:
        if event not in EVENTS or target.type not in ("admin", "mr") or not target.user_id:
            continue
        if target.type == "mr":
            user, profile = db.get(User, target.user_id), db.get(MRProfile, target.id)
            directory = db.get(MRDirectory, target.id)
            if not (user and user.is_active and profile and profile.is_active and directory
                    and not directory.deleted_at and directory.status == "active"):
                continue
        db.add(Alert(id=uuid.uuid4(), event_id=identity, user_id=target.user_id,
                     read=False, created_at=now))
    override = None
    if special:
        # Preserve MR bell behavior without creating prohibited handoffs.
        from app.db.email_template_models import EmailTemplate, IMMUNOTHERAPY_TEMPLATE_ID
        template = db.get(EmailTemplate, IMMUNOTHERAPY_TEMPLATE_ID)
        if template and template.event_key != ASSIGNMENT:
            template = None
        override = dict(template=template, category=link_category)
    deliveries(db, row_event, recipients, special=override)
    db.flush()


def placed(db, keys, kind, row, previous=None, *, snapshot=None):
    # SPT's unsubmitted Draft is not placement. Draft→Saved is the first event,
    # even when a correction or an Admin submitted the creator's original draft.
    if not previous:
        placing_identity(db, keys, kind, row)
    if row.status == "Draft":
        return
    if not previous or previous.get("status") == "Draft":
        emit(db, keys, kind, row, "order_placed", "placed", snapshot=snapshot)
    elif previous.get("status") != "Rejected" and row.status != "Rejected":
        # Corrections to a rejected order are announced by its resubmission.
        emit(db, keys, kind, row, "order_edited", f"edit:{row.version}")


def authorize(db, actor):
    current = revalidate_identity(db, actor)
    if not is_super_admin(current) and not (
            current.role == "mr" and current.mr and current.mr.is_active):
        raise HTTPException(403, "Order notifications are restricted to Super Admin and the placing MR.")
    return current


def alert_row(db, current, identity):
    row = db.scalar(select(Alert).where(Alert.id == identity, Alert.user_id == current.user.id,
        Alert.created_at >= utcnow() - timedelta(days=RETENTION_DAYS)))
    if not row:
        raise HTTPException(404, "Notification unavailable.")
    return row


def feed(db, actor):
    current = authorize(db, actor)
    since = utcnow() - timedelta(days=RETENTION_DAYS)
    clauses = (Alert.user_id == current.user.id, Alert.created_at >= since)
    rows = db.execute(select(Alert, Event).join(Event, Event.id == Alert.event_id)
                      .where(*clauses).order_by(Alert.created_at.desc(), Alert.id.desc()).limit(25))
    from app.services.directory_runtime import crypto_scope
    with crypto_scope(db) as keys:
        items = []
        for alert, event in rows:
            payload = unseal(keys, event.id, event.payload_ciphertext)
            from app.services.immunotherapy_placement_notification import scoped, message
            admin_message = message(payload) if is_super_admin(current) and scoped(event) else None
            # Patient facts are restricted to this Super Admin projection.
            payload = {k: payload[k] for k in ("number", "status", "mrName", "amount") if k in payload}
            payload = financial_payload(db, event, current.user.id, payload)
            items.append(dict(id=alert.id, event=event.event, kind=event.kind,
                **payload, message=admin_message, createdAt=event.created_at, read=alert.read))
    count = db.scalar(select(func.count()).select_from(Alert).where(*clauses, Alert.read.is_(False)))
    db.commit()
    return dict(items=items, unreadCount=count)


def financial_payload(db, event, user_id, payload):
    """A historical bell does not restore current order financial authority."""
    if not payload.get("amount") or not user_id:
        return payload
    if user_id == event.placer_user_id:
        owner = event.placer_mr_id
    else:
        owner = db.scalar(select(MRProfile.id).join(User, User.id == MRProfile.user_id).where(
            User.id == user_id, User.system_role == "mr"))
        if not owner:
            return payload
    from app.services import immunotherapy, kits, lupin, spt
    source = {"immunotherapy": immunotherapy, "kits": kits, "lupin": lupin, "spt": spt}[event.kind]
    row = db.get(source.Order, event.order_id)
    if not row or row.mr_id != owner:
        return {**payload, "amount": None}
    return payload


def mark_read(db, actor, identity, value):
    current = authorize(db, actor)
    row = alert_row(db, current, identity)
    row.read = value
    db.commit()
    return dict(id=row.id, read=row.read)


def target(db, actor, identity):
    current = authorize(db, actor)
    alert = alert_row(db, current, identity)
    event = db.get(Event, alert.event_id)
    kind, order_id = event.kind, event.order_id
    from app.services import immunotherapy, kits, lupin, spt
    from app.services.immunotherapy import ImmError
    source = {"immunotherapy": immunotherapy, "kits": kits, "lupin": lupin, "spt": spt}[kind]
    try:
        # Reuse the actual saved-order permission/ownership and availability
        # boundary. A bell record is never a capability or a document grant.
        source.detail(db, current, order_id)
    except ImmError as error:
        if error.status in (403, 404):
            raise HTTPException(404, "This saved order is no longer available in your authorized workspace.") from None
        raise
    return dict(kind=kind, orderId=order_id)


def _recipient_label(row, event):
    placer = row.user_id is not None and row.user_id == event.placer_user_id
    if row.recipient_type in (None, "mr") and placer:
        return "Placing MR"
    return RECIPIENTS.get(row.recipient_type, "Super Admin")


def delivery_report(db, actor, *, offset=0, limit=25):
    from app.services.capability_policy import authorize as require
    current = require(db, actor, "setting_templates", "history")
    rows = list(db.execute(select(Delivery, Event).join(Event, Event.id == Delivery.event_id).where(
        Delivery.created_at >= utcnow() - timedelta(days=RETENTION_DAYS))
        .order_by(Delivery.created_at.desc(), Delivery.id.desc()).offset(offset).limit(limit + 1)))
    now = utcnow()
    items = []
    from app.services.directory_runtime import crypto_scope
    with crypto_scope(db) as keys:
        for row, event in rows[:limit]:
            payload = unseal(keys, event.id, event.payload_ciphertext)
            stale = row.status == "sending" and row.lease_until and row.lease_until < now
            items.append(dict(id=row.id, eventId=row.event_id, channel=row.channel, event=event.event,
                eventLabel=event_label(event.event), kind=event.kind, number=payload["number"],
                recipient=_recipient_label(row, event),
                status="unknown" if stale else ("pending" if row.status == "leased" else row.status),
                category="transport_interrupted" if stale else row.category,
                createdAt=row.created_at, updatedAt=row.updated_at))
    db.commit()
    return dict(items=items, offset=offset, limit=limit, hasMore=len(rows) > limit)
