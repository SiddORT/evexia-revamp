"""Appointment, booster and payment reminders: once per occurrence, India time.

Date reminders fire only on their own day, so enabling a message or restarting
after an outage never sends a backlog. The development preview does not run this.
"""
import asyncio
import logging
from datetime import date, datetime, timedelta
from sqlalchemy import func, select
from app.core.security import utcnow
from app.db.session import session_factory
from app.db.models import Patient
from app.db.patient_models import PatientDirectory
from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.db.allergy_schedule_models import AllergyAppointment as Appointment
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.db.order_notification_models import OrderEvent as Event
from app.services.directory_runtime import crypto_scope
from app.services.notification_events import (
    IST, safely, raise_event, appointment_event, mr_recipient, doctor_recipient, patient_recipient)

logger = logging.getLogger(__name__)
NOTICE_DAYS = 7
SEND_FROM_HOUR = 9  # IST; date reminders are not sent in the middle of the night.
KIND_LABELS = {"IT": "immunotherapy", "Kit": "kits", "SPT": "spt", "Lupin": "lupin"}


def _stopped(db, row):
    from app.services import upcoming_dosage as dosage
    events = dosage._stop_events(db, [row.id]).get(row.id, [])
    return dosage._active_stop(events, row, datetime.now(IST)) is not None


def _balance(db, keys, label, row):
    """Unpaid amount of an approved, chargeable order; otherwise None."""
    from app.services import settlements
    from app.services.shipments import SOURCES
    from app.services.order_lifecycle import is_approved
    from app.services.free_kits import is_free
    saved = SOURCES[label].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
    if not is_approved(row.status, saved) or (label == "Kit" and is_free(saved)):
        return None
    total = settlements.saved_total(label, saved)
    if total is None:
        return None
    receipts = settlements.history(db, keys, {label: [row.id]})
    paid = sum((settlements.exact(item["amount"]) for item in receipts[(label, row.id)]), settlements.ZERO)
    return total - paid - settlements.credited(receipts, label, row.id)


def no_longer_due(db, keys, event):
    """Recheck a queued reminder immediately before the handoff."""
    if event.event == "allergy_test_reminder":
        row = db.get(Appointment, event.order_id)
        if not row or row.status != "confirmed" or row.scheduled_at <= utcnow():
            return "appointment_changed"
    elif event.event == "booster_due":
        from app.services.upcoming_dosage import IGNORED
        row = db.get(ImmunotherapyOrder, event.order_id)
        if not row or row.status in IGNORED:
            return "order_cancelled"
        if _stopped(db, row):
            return "booster_stopped"
    elif event.event in ("payment_due_soon", "payment_overdue"):
        from app.services.shipments import SOURCES
        label = next(key for key, kind in KIND_LABELS.items() if kind == event.kind)
        row = db.get(SOURCES[label].Order, event.order_id)
        balance = _balance(db, keys, label, row) if row else None
        if balance is None or balance <= 0:
            return "balance_settled"
    return None


def _recorded(db, kind, subject_id, source_key):
    return db.scalar(select(Event.id).where(
        Event.kind == kind, Event.order_id == subject_id, Event.source_key == source_key))


def appointments(db):
    now = utcnow()
    identities = list(db.scalars(select(Appointment.id).where(
        Appointment.status == "confirmed", Appointment.scheduled_at > now,
        Appointment.scheduled_at <= now + timedelta(hours=24),
        ~select(Event.id).where(Event.kind == "allergy", Event.order_id == Appointment.id,
                                Event.source_key == "allergy_test_reminder").exists(),
    ).order_by(Appointment.scheduled_at).limit(500)))
    complete = True
    for identity in identities:
        complete &= safely(db, lambda keys: appointment_event(
            db, keys, db.get(Appointment, identity), "allergy_test_reminder"))
        db.commit()
    return complete


def boosters(db, today):
    from app.services import immunotherapy
    from app.services.upcoming_dosage import IGNORED, candidate
    Order = ImmunotherapyOrder
    ranked = select(Order.id, func.row_number().over(
        partition_by=Order.patient_id,
        order_by=(Order.date.desc(), Order.created_at.desc().nulls_last(), Order.id.desc()),
    ).label("position")).where(Order.status.notin_(IGNORED)).subquery()
    identities = list(db.scalars(select(Order.id).join(
        Patient, Patient.id == Order.patient_id).join(
        PatientDirectory, PatientDirectory.id == Order.patient_id).where(
        Order.id.in_(select(ranked.c.id).where(ranked.c.position == 1)),
        Patient.is_active.is_(True), PatientDirectory.status == "active",
        PatientDirectory.deleted_at.is_(None))))
    db.commit()
    wanted, complete = today + timedelta(days=NOTICE_DAYS), True
    for identity in identities:
        def work(keys, identity=identity):
            row = db.get(Order, identity)
            record = candidate(row, immunotherapy.unseal(
                keys, "orders", row.id, row.snapshot_ciphertext))
            if not record or date.fromisoformat(record["dueDate"]) != wanted or _stopped(db, row):
                return
            owner, patient = db.get(Patient, row.patient_id), db.get(PatientDirectory, row.patient_id)
            raise_event(db, keys, kind="immunotherapy", subject_id=row.id, event="booster_due",
                        source_key=f"booster:{wanted.isoformat()}", reference=row.number,
                        facts=dict(patient_name=patient.name, order_number=row.number,
                                   due_date=wanted.strftime("%d/%m/%Y")),
                        recipients=[mr_recipient(db, owner.assigned_mr_id),
                                    doctor_recipient(db, patient.doctorId),
                                    patient_recipient(db, patient.id)])
        complete &= safely(db, work)
        db.commit()
    return complete


def payments(db, today):
    """Due date is the saved order date plus the MR's Doctor Days Limit."""
    from app.services.shipments import SOURCES
    from app.services.order_eligibility import EXCLUDED
    from app.services.order_event_contract import KINDS
    doctors = {}
    for doctor_id, days in db.execute(select(DoctorDirectory.id, MRDirectory.doctorDaysLimit).join(
            MRDirectory, MRDirectory.id == DoctorDirectory.mrId).where(
            MRDirectory.doctorDaysLimit > 0, MRDirectory.deleted_at.is_(None),
            DoctorDirectory.deleted_at.is_(None))):
        doctors.setdefault(days, []).append(doctor_id)
    complete = True
    for days, identities in doctors.items():
        ordered = [today - timedelta(days=days)]
        if days >= NOTICE_DAYS:
            ordered.append(today + timedelta(days=NOTICE_DAYS - days))
        for label, source in SOURCES.items():
            due = list(db.execute(select(source.Order.id, source.Order.date).where(
                source.Order.doctor_id.in_(identities), source.Order.date.in_(ordered),
                source.Order.mr_id.is_not(None), source.Order.status.notin_(EXCLUDED))))
            db.commit()
            for identity, saved_date in due:
                due_on = saved_date + timedelta(days=days)
                event = "payment_overdue" if due_on == today else "payment_due_soon"
                kind = KIND_LABELS[label]
                if _recorded(db, kind, identity, event):
                    continue

                def work(keys, identity=identity, due_on=due_on, event=event, kind=kind):
                    row = db.get(source.Order, identity)
                    balance = _balance(db, keys, label, row)
                    if balance is None or balance <= 0:
                        return
                    raise_event(db, keys, kind=kind, subject_id=row.id, event=event,
                                source_key=event, reference=row.number,
                                facts=dict(order_number=row.number, order_type=KINDS[kind],
                                           due_date=due_on.strftime("%d/%m/%Y"),
                                           outstanding_amount=f"{balance:.2f}"),
                                recipients=[mr_recipient(db, row.mr_id)])
                complete &= safely(db, work)
                db.commit()
    db.commit()
    return complete


def process(done_day):
    """One pass; returns the last day whose date reminders were fully checked."""
    with session_factory()() as db:
        with crypto_scope(db):
            db.commit()
        appointments(db)
        local = datetime.now(IST)
        if local.hour < SEND_FROM_HOUR or done_day == local.date():
            return done_day
        complete = boosters(db, local.date())
        complete &= payments(db, local.date())
        db.commit()
        return local.date() if complete else done_day


async def run(stop):
    done_day = None
    while not stop.is_set():
        try:
            done_day = await asyncio.to_thread(process, done_day)
        except Exception:
            logger.warning("Notification reminders unavailable; no business records are affected.")
        try:
            await asyncio.wait_for(stop.wait(), timeout=300)
        except asyncio.TimeoutError:
            pass
