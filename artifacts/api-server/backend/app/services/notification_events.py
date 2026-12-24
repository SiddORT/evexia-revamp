"""Raise message-only events without ever failing the business action.

Every channel decision is made when the event happens. A blocked row is terminal:
later configuration or template changes never send it.
"""
import logging
import uuid
from types import SimpleNamespace
from zoneinfo import ZoneInfo
from sqlalchemy import select, text, event as sa_event
from sqlalchemy.orm import Session
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import User, MRProfile
from app.db.mr_models import MRDirectory
from app.db.doctor_models import DoctorDirectory
from app.db.patient_models import PatientDirectory
from app.db.vendor_models import Vendor
from app.db.order_notification_models import (
    OrderEvent as Event, OrderDelivery as Delivery, OrderEventTemplate as Template)
from app.services.notification_catalog import CATALOG, template_key
from app.services.order_notification_crypto import seal
from app.services.directory_runtime import crypto_scope

logger = logging.getLogger(__name__)
IST = ZoneInfo("Asia/Kolkata")
PENDING = "notification_events_pending"


def ready(db):
    """Schema capability of the contact-recipient successor."""
    db.execute(text("SELECT recipient_type,recipient_id FROM order_notification_deliveries LIMIT 0"))


def safely(db, work):
    """Run notification writes in a savepoint of the caller's transaction.

    Returns False when nothing could be recorded.
    """
    # Business rows flush outside the guard: their own errors must still surface.
    db.flush()
    try:
        with db.begin_nested():
            with crypto_scope(db) as keys:
                work(keys)
                db.flush()
        return True
    except Exception:
        # Fixed text only: driver and provider exceptions can contain PII.
        logger.warning("Notification event could not be recorded; the business action is unaffected.")
        return False


def later(db, work):
    """Record just before the caller's commit, after all of its own changes."""
    db.info.setdefault(PENDING, []).append(work)


@sa_event.listens_for(Session, "before_commit")
def _record_pending(db):
    if db.in_nested_transaction():
        return
    for work in db.info.pop(PENDING, []):
        safely(db, lambda keys, work=work: work(db, keys))


@sa_event.listens_for(Session, "after_soft_rollback")
def _discard_pending(db, previous):
    if not previous.nested and previous.parent is None:
        db.info.pop(PENDING, None)


def recipient(kind, identity=None, user_id=None, name=""):
    return SimpleNamespace(type=kind, id=identity, user_id=user_id, name=name or "")


def admin_recipient(db):
    identity = db.scalar(select(User.id).where(User.is_protected_system_admin.is_(True),
        User.system_role == "super_admin", User.is_active.is_(True)).limit(1))
    return recipient("admin", identity, identity, "Admin") if identity else None


def mr_recipient(db, mr_id, kind="mr"):
    row = db.get(MRDirectory, mr_id) if mr_id else None
    if not row:
        return None
    profile = db.get(MRProfile, mr_id)
    return recipient(kind, mr_id, profile.user_id if profile else None, row.name)


def doctor_recipient(db, doctor_id):
    row = db.get(DoctorDirectory, doctor_id) if doctor_id else None
    return recipient("doctor", row.id, None, row.name) if row else None


def patient_recipient(db, patient_id):
    row = db.get(PatientDirectory, patient_id) if patient_id else None
    return recipient("patient", row.id, None, row.name) if row else None


def deliveries(db, row_event, recipients, *, special=None):
    """Add one terminal or pending row per recipient and channel.

    `special` is the MR Immunotherapy placement override; it keeps that rule's
    single Super Admin email.
    """
    from app.services.order_notification_transport import readiness, contact, Blocked
    settings = get_settings()
    now, seen = utcnow(), set()
    channels = CATALOG[row_event.event][2]
    for target in recipients:
        for channel in channels:
            if special and (channel != "email" or target.type != "admin"):
                continue
            template = (special["template"] if special else db.scalar(select(Template).where(
                Template.channel == channel,
                Template.event_key == template_key(row_event.event, target.type))))
            category, config = readiness(db, settings, channel, template)
            if special and special["category"]:
                category = special["category"]
            if not category:
                try:
                    address = contact(db, settings, row_event, target.type, target.id,
                                      target.user_id, channel)
                    key = (channel, address.casefold() if channel == "email" else address)
                    if key in seen:
                        category = "duplicate_destination"
                    seen.add(key)
                except Blocked as error:
                    category = error.category
            db.add(Delivery(id=uuid.uuid4(), event_id=row_event.id, user_id=target.user_id,
                recipient_type=target.type, recipient_id=target.id, channel=channel,
                status="blocked" if category else "pending", category=category,
                configuration_id=config.id if config else None,
                configuration_version=config.version if config else None,
                template_id=template.id if template else None,
                template_version=template.version if template else None,
                created_at=now, updated_at=now))


def raise_event(db, keys, *, kind, subject_id, event, source_key, reference, recipients,
                facts=None, status=""):
    """Idempotent on (kind, subject, source_key)."""
    recipients = [target for target in recipients if target]
    if not recipients or db.scalar(select(Event.id).where(
            Event.kind == kind, Event.order_id == subject_id, Event.source_key == source_key)):
        return
    identity = uuid.uuid4()
    row = Event(id=identity, kind=kind, order_id=subject_id, source_key=source_key,
                event=event, created_at=utcnow())
    row.payload_ciphertext = seal(keys, identity, dict(
        number=reference, status=status, mrName="", facts=facts or {},
        names={target.type: target.name for target in recipients}))
    db.add(row)
    db.flush()
    deliveries(db, row, recipients)


def account(db, user_id, event, source_key):
    """Password, disable and replaced-session notices to the account itself."""
    def work(db, keys):
        raise_event(db, keys, kind="account", subject_id=user_id, event=event,
                    source_key=source_key, reference="Account",
                    recipients=[recipient("owner", user_id, user_id)])
    later(db, work)


def appointment_facts(row):
    from app.services.allergy_schedule_contract import AppointmentCrypto
    payload = AppointmentCrypto(get_settings()).open(row)
    local = row.scheduled_at.astimezone(IST)
    return dict(patient_name=payload["patient_name"], doctor_name=payload["doctor_name"],
                mr_name=payload["mr_name"], venue=payload["venue"],
                appointment_date=local.strftime("%d/%m/%Y"),
                appointment_time=local.strftime("%H:%M") + " IST")


def appointment_event(db, keys, row, event):
    facts = appointment_facts(row)
    recipients = []
    for kind in CATALOG[event][1]:
        recipients.append(mr_recipient(db, row.mr_id) if kind == "mr"
                          else doctor_recipient(db, row.doctor_id) if kind == "doctor"
                          else patient_recipient(db, row.patient_id))
    raise_event(db, keys, kind="allergy", subject_id=row.id, event=event, source_key=event,
                reference="Allergy test " + facts["appointment_date"], facts=facts,
                status=row.status, recipients=recipients)


def appointment(db, row, event):
    later(db, lambda db, keys: appointment_event(db, keys, row, event))


def patient_assigned(db, patient_id, doctor_id, occurrence):
    def work(db, keys):
        patient = db.get(PatientDirectory, patient_id)
        raise_event(db, keys, kind="patient", subject_id=patient_id, event="patient_assigned",
                    source_key=f"assigned:{occurrence}", reference=patient.code,
                    facts=dict(patient_name=patient.name),
                    recipients=[doctor_recipient(db, doctor_id)])
    later(db, work)


def doctor_moved(db, doctor_id, previous_mr, new_mr, occurrence):
    def work(db, keys):
        doctor = db.get(DoctorDirectory, doctor_id)
        new, old = mr_recipient(db, new_mr, "new_mr"), mr_recipient(db, previous_mr, "previous_mr")
        raise_event(db, keys, kind="doctor", subject_id=doctor_id, event="doctor_moved",
                    source_key=f"moved:{occurrence}", reference=doctor.doctorNumber,
                    facts=dict(doctor_name=doctor.name, new_mr_name=new.name if new else "",
                               previous_mr_name=old.name if old else ""),
                    recipients=[new, old, doctor_recipient(db, doctor_id)])
    later(db, work)


def purchase_order_placed(db, order_id, vendor_id, number, po_date, expected_date):
    def work(db, keys):
        vendor = db.get(Vendor, vendor_id)
        raise_event(db, keys, kind="purchase_order", subject_id=order_id, event="po_placed",
                    source_key="placed", reference=number,
                    facts=dict(po_number=number, po_date=po_date.strftime("%d/%m/%Y"),
                               expected_date=expected_date.strftime("%d/%m/%Y") if expected_date else ""),
                    recipients=[recipient("vendor", vendor.id, None,
                                          vendor.contactPersonName or vendor.vendorName)] if vendor else [])
    later(db, work)
