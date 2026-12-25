"""Explicit saved-source test sends. Never calls account or token workflows."""
from html import escape
from types import SimpleNamespace
from fastapi import HTTPException
from app.db.email_template_models import EmailTemplate
from app.db.expiry_models import ExpiryTemplate
from app.db.models import AuditEvent
from app.db.order_notification_models import OrderEventTemplate
from app.schemas.email_templates import EmailTemplateInput
from app.services import auth, email_delivery, password_recovery, template_test_mail
from app.services.capability_policy import allowed
from app.services.email_presentation import delivery_presentation
from app.services.email_rendering import render_test, RenderedEmail
from app.services.email_templates import EXPIRY_DIGEST_ID, EXPIRY_DIGEST_KEY
from app.services.order_event_contract import render as render_order


SAMPLES = dict(
    recipient_name="Fictional Recipient", event_name="Fictional event", company_name="EVEXIA",
    order_number="SAMPLE-00417", order_type="Immunotherapy", status="Sample status",
    mr_name="Fictional MR Member", timestamp="2025-03-14T10:42:00+00:00",
    transaction_amount="18450.00", courier_name="Fictional Courier", tracking_number="TRK-000417",
    rejection_reason="Fictional reason", credit_note_number="CN-SAMPLE-012",
    patient_name="Fictional Patient", doctor_name="Fictional Doctor", appointment_date="18/03/2025",
    appointment_time="11:30 IST", venue="Fictional Clinic", due_date="25/03/2025",
    outstanding_amount="4200.00", new_mr_name="Fictional MR Arjun",
    previous_mr_name="Fictional MR Kavya", po_number="PO-SAMPLE-0042", po_date="14/03/2025",
    expected_date="21/03/2025")
NOTE = "TEST EMAIL — fictional samples; nothing happened in the portal."


def _labelled(result):
    return RenderedEmail("[TEST — EVEXIA] " + result.subject, NOTE + "\n\n" + result.text,
                         "<p>" + NOTE + "</p>" + result.html)


def _saved_source(db, template_id):
    """The saved message behind one Email card: (source, renderer, version)."""
    row = db.get(EmailTemplate, template_id, populate_existing=True, with_for_update=True)
    if row is not None:
        source = EmailTemplateInput(**{k: getattr(row, k) for k in EmailTemplateInput.model_fields})
        return source, render_test, row.version
    if template_id == EXPIRY_DIGEST_ID:
        row = db.get(ExpiryTemplate, EXPIRY_DIGEST_KEY, populate_existing=True, with_for_update=True)
        if row is not None:
            source = SimpleNamespace(event_key=None, subject=row.subject, introduction=row.introduction)
            return source, lambda t: _labelled(RenderedEmail(t.subject, t.introduction,
                delivery_presentation("<p>" + escape(t.introduction).replace("\n", "<br>") + "</p>",
                                      title="Allergen expiry digest"))), row.version
    row = db.get(OrderEventTemplate, template_id, populate_existing=True, with_for_update=True)
    if row is not None and row.channel == "email":
        source = SimpleNamespace(event_key=row.event_key, subject=row.subject, html=row.html, text=row.text)
        return source, lambda t: _labelled(render_order(t, SAMPLES)), row.version
    raise HTTPException(404, "Template no longer exists. Load latest.")


def send_test(db, actor, settings, template_id, body):
    current = auth.revalidate_identity(db, actor, lock=True)
    if not allowed(current, "setting_templates", "test_send"):
        raise HTTPException(403, "Send test message permission is required.")
    # Actor-scoped quota cannot be evaded by changing template or recipient.
    if not password_recovery.rate_limit(db, settings, "template-test", [str(current.user.id)], 10):
        raise HTTPException(429, "Test-email limit reached. Retry after 15 minutes.")
    current = auth.revalidate_identity(db, actor, lock=True)
    if not allowed(current, "setting_templates", "test_send"):
        raise HTTPException(403, "Send test message permission is required.")
    source, render, version = _saved_source(db, template_id)
    if version != body.version:
        raise HTTPException(409, "Saved version changed. Load latest before sending a test.")
    snapshot = (source, template_id, version)
    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                      action="email_template_test", resource_type="email_template", resource_id=template_id,
                      outcome="success", request_id=db.info.get("request_id")))
    attempt_id = email_delivery.record(db, settings, "template_test",
        "doctor" if source.event_key == "doctor_invitation" else "mr" if source.event_key == "mr_invitation" else "admin", actor_id=current.user.id,
        recipient=str(body.recipient), template_id=template_id, template_version=version)
    try:
        email_delivery.dispatch(db, settings, attempt_id, str(body.recipient), render, snapshot=snapshot)
    except Exception:
        email_delivery.preparation_interrupted(db, attempt_id)
    from app.db.email_delivery_models import EmailAttempt
    attempt = db.get(EmailAttempt, attempt_id, populate_existing=True)
    messages = {
        "smtp_accepted": "Test email accepted by SMTP. This does not confirm inbox delivery.",
        "failed": "Test email was not sent. Check Communication Logs and the default Email SMTP configuration in Settings → Communication before a new explicit submission.",
        "unknown": "Test submission outcome is uncertain. Do not automatically resend. Check Communication Logs.",
    }
    guidance = (template_test_mail.CONFIGURATION_GUIDANCE.get(attempt.failure_category)
                if attempt.status == "failed" else None)
    return dict(id=attempt_id, status=attempt.status,
                message=guidance or messages.get(attempt.status, "Test attempt recorded. Check Communication Logs; do not resubmit while pending."))
