"""Transactional intent, then a single post-commit submission; no sweeper/replay."""
import logging
import uuid
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.allergy_schedule_models import AllergyAppointment, AllergyAppointmentEvent
from app.db.email_delivery_models import EmailAttempt
from app.db.session import session_factory
from app.services import email_delivery, email_templates
from app.services.allergy_schedule_contract import AppointmentCrypto, EVENTS, render, values

logger = logging.getLogger(__name__)


def intent(db, actor, appointment, payload, event):
    """Caller owns the transaction. Never call email_delivery.record here."""
    _, _, portal = EVENTS[event]
    scheduled = event == "allergy_test_scheduled"
    recipient = payload["mr_email" if scheduled else "doctor_email"]
    attempt = EmailAttempt(id=uuid.uuid4(), purpose="allergy_schedule", portal=portal,
                           status="pending", actor_id=actor.user.id,
                           user_id=appointment.mr_user_id if scheduled else appointment.doctor_user_id)
    if recipient:
        crypto = email_delivery.MailCrypto(get_settings())
        attempt.recipient_ciphertext = crypto.encrypt(attempt.id, "email", recipient)
        attempt.recipient_index = crypto.lookup_index(recipient)
    else:
        attempt.status, attempt.failure_category = "failed", "recipient_unavailable"
    # Missing/invalid configuration must not undo a booking. No catch-all hides
    # database failures: an intent that cannot be durably written fails closed.
    try:
        _, template_id, version = email_templates.resolve_event(db, event)
        attempt.template_id, attempt.template_version = template_id, version
        if not email_templates.is_enabled(db, event):
            # Terminal now, so switching the template on later sends nothing.
            attempt.status, attempt.failure_category = "failed", "template_disabled"
    except ValueError:
        attempt.status, attempt.failure_category = "failed", "template"
    db.add(attempt)
    db.flush()
    record = AllergyAppointmentEvent(id=uuid.uuid4(), appointment_id=appointment.id, event=event,
                                    actor_id=actor.user.id, recorded_at=utcnow(), attempt_id=attempt.id)
    db.add(record)
    return record.id


def dispatch_committed(event_id):
    """Only an internal post-commit task receives this event identity.

    No endpoint, polling worker or configuration save queues old events.
    A process interruption leaves a visible pending/sending -> unknown log,
    never a new SMTP submission.
    """
    try:
        with session_factory()() as db:
            event = db.get(AllergyAppointmentEvent, event_id)
            if event is None or event.event not in EVENTS:
                return
            row = db.get(AllergyAppointment, event.appointment_id)
            attempt = db.get(EmailAttempt, event.attempt_id)
            if row is None or attempt is None or attempt.status != "pending":
                return
            payload = AppointmentCrypto(get_settings()).open(row)
            scheduled = event.event == "allergy_test_scheduled"
            expected_user = row.mr_user_id if scheduled else row.doctor_user_id
            recipient = payload["mr_email" if scheduled else "doctor_email"]
            if (attempt.purpose != "allergy_schedule" or attempt.user_id != expected_user
                    or attempt.portal != EVENTS[event.event][2]):
                raise ValueError("Appointment mail ownership mismatch")
            original = email_delivery.MailCrypto(get_settings()).decrypt(
                attempt.id, "email", attempt.recipient_ciphertext)
            if not recipient or recipient != original:
                raise ValueError("Appointment mail recipient mismatch")
            samples = values(row, payload, event.event)
            email_delivery.dispatch(db, get_settings(), attempt.id, recipient,
                                    lambda template: render(template, samples), event=event.event)
    except Exception:
        # The appointment has already committed; never turn a background mail
        # failure into a failed booking response, and never log personal values.
        logger.warning("Appointment email interrupted correlation=%s; no automatic replay", event_id)
