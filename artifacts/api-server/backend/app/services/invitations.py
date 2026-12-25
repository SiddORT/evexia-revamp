"""Explicit invitations never change roles, identity types or access enablement."""
from datetime import timedelta
from fastapi import HTTPException
from pydantic import EmailStr, TypeAdapter
from sqlalchemy import select, func
from app.core.security import utcnow
from app.db.doctor_models import DoctorAccount, DoctorDirectory
from app.db.models import User, MRProfile, AuditEvent
from app.db.staff_models import StaffProfile
from app.db.mr_models import MRDirectory
from app.db.email_delivery_models import EmailAttempt
from app.repositories.sessions import lock_user
from app.services import auth, password_recovery, email_delivery, template_test_mail


def _guidance(category):
    if category == "template_disabled":
        return "No email was sent: this email template is switched off in Settings → Email & SMS Templates."
    return template_test_mail.CONFIGURATION_GUIDANCE.get(category)


def invite(db, actor, settings, kind, record_id, version, confirmation=None):
    # Match Staff/directory writers: policy -> actor -> graph -> target User.
    from app.services.zone_policy import lock_policy
    lock_policy(db)
    current = auth.revalidate_identity(db, actor, lock=True)
    if current.role != "super_admin" or "admin.access" not in current.permissions:
        raise HTTPException(403, "Invitations are restricted to Super Admin.")
    if kind == "doctor":
        from app.services.doctor_accounts import provision
        saved, user = provision(db, settings, record_id, version, current, confirmation)
    else:
        if confirmation is not None:
            raise HTTPException(422, "Email release is available only for a saved Doctor.")
        model = StaffProfile if kind == "staff" else MRDirectory
        saved = db.get(model, record_id)
        if not saved or saved.deleted_at:
            raise HTTPException(404, "Record is missing or deleted. Refresh the directory.")
        owner_id = saved.user_id if kind == "staff" else db.get(MRProfile, record_id).user_id
        user = lock_user(db, owner_id)
        saved = db.get(model, record_id, populate_existing=True, with_for_update=True)
    if saved.version != version:
        raise HTTPException(409, "Record changed. Refresh before inviting.")
    if saved.deleted_at or saved.status != "active" or not user or not user.is_active:
        raise HTTPException(409, "Activate the saved account before inviting.")
    if kind == "staff" and (not saved.workspace_login_enabled or saved.custom_role_id is None):
        raise HTTPException(409, "Set up staff workspace access and choose a custom role first. Inviting does not grant access.")
    try:
        identity = auth._load_identity(db, user, lock=True, allow_password_setup=True)
        if (not password_recovery._eligible(identity, purpose="account_invitation")
                or ((identity.staff is not None) != (kind == "staff"))
                or ((identity.doctor is not None) != (kind == "doctor"))):
            raise auth.AuthError()
        recipient = password_recovery._recipient(identity, settings)
    except auth.AuthError:
        raise HTTPException(409, "This account is not invitation-eligible. Check its email, status and access setup.") from None
    recent = list(db.scalars(select(EmailAttempt).where(
        EmailAttempt.user_id == user.id, EmailAttempt.purpose == "account_invitation",
        EmailAttempt.created_at > utcnow() - timedelta(minutes=15))))
    if any(row.status in ("pending", "sending") and row.updated_at > utcnow() - timedelta(minutes=2) for row in recent):
        raise HTTPException(409, "An invitation is pending. Check Communication Logs before sending again.")
    if len(recent) >= 5:
        raise HTTPException(429, "Invitation limit reached. Retry after 15 minutes.")
    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
        action="account_invitation", resource_type=kind, resource_id=record_id,
        outcome="success", request_id=db.info.get("request_id")))
    attempt_id = email_delivery.record(db, settings, "account_invitation",
        password_recovery._kind(identity), user_id=user.id, actor_id=current.user.id, recipient=recipient)
    try:
        password_recovery.send_identity(db, settings, identity, recipient, "account_invitation", attempt_id)
    except Exception:
        # Could include a failure recording the SMTP result. Never call that a
        # definite pre-send failure or erase already committed acceptance.
        email_delivery.preparation_interrupted(db, attempt_id)
    row = db.get(EmailAttempt, attempt_id)
    messages = {
        "smtp_accepted": "Invitation sent. The link expires in 15 minutes.",
        "failed": "Invitation was not sent. Check Communication Logs, the default Email SMTP configuration in Settings → Communication, and invitation template/link configuration before explicitly sending again.",
        "unknown": "Submission outcome is uncertain. Do not automatically send again. Check Communication Logs and request a new link only when needed.",
    }
    guidance = (_guidance(row.failure_category)
                if row.status == "failed" else None)
    message = (guidance + " Check Communication Logs before explicitly sending again."
               if guidance else messages.get(row.status, "Invitation recorded. Check Communication Logs."))
    if confirmation is not None:
        message = "Email ownership release was saved; the former Staff account remains disabled. " + message
    return dict(id=attempt_id, status=row.status, message=message)


def send_mr_reset_link(db, actor, settings, mr_id, version):
    # Match Staff/directory writers: policy -> actor -> graph -> target User.
    from app.services.zone_policy import lock_policy
    lock_policy(db)
    current = auth.revalidate_identity(db, actor, lock=True)
    if current.role != "super_admin" or "admin.access" not in current.permissions:
        raise HTTPException(403, "Password reset links are restricted to Super Admin.")
    saved = db.get(MRDirectory, mr_id)
    if not saved or saved.deleted_at:
        raise HTTPException(404, "Record is missing or deleted. Refresh the directory.")
    profile = db.get(MRProfile, mr_id)
    if not profile:
        raise HTTPException(404, "Record is missing or deleted. Refresh the directory.")
    user = lock_user(db, profile.user_id)
    saved = db.get(MRDirectory, mr_id, populate_existing=True, with_for_update=True)
    if saved.version != version:
        raise HTTPException(409, "Record changed. Refresh before sending a reset password link.")
    if saved.deleted_at or saved.status != "active" or not user or not user.is_active:
        raise HTTPException(409, "Activate the saved MR account before sending a reset password link.")
    try:
        identity = auth._load_identity(db, user, lock=True, allow_password_setup=True)
        if (not password_recovery._eligible(identity, purpose="password_recovery")
                or identity.mr is None
                or identity.mr.id != mr_id):
            raise auth.AuthError()
        recipient = password_recovery._recipient(identity, settings)
    except auth.AuthError:
        raise HTTPException(409, "This MR account is not eligible for a password reset link. Check its saved email and active status.") from None
    recent = list(db.scalars(select(EmailAttempt).where(
        EmailAttempt.user_id == user.id, EmailAttempt.purpose == "password_recovery",
        EmailAttempt.created_at > utcnow() - timedelta(minutes=15))))
    if any(row.status in ("pending", "sending") and row.updated_at > utcnow() - timedelta(minutes=2) for row in recent):
        raise HTTPException(409, "A password reset link is pending. Check Communication Logs before sending again.")
    if len(recent) >= 5:
        raise HTTPException(429, "Password reset link limit reached. Retry after 15 minutes.")
    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
        action="mr_password_reset_link", resource_type="mr", resource_id=mr_id,
        outcome="success", request_id=db.info.get("request_id")))
    attempt_id = email_delivery.record(db, settings, "password_recovery",
        "mr", user_id=user.id, actor_id=current.user.id, recipient=recipient)
    try:
        password_recovery.send_identity(db, settings, identity, recipient, "password_recovery", attempt_id)
    except Exception:
        # Could include a failure recording the SMTP result. Never call that a
        # definite pre-send failure or erase already committed acceptance.
        email_delivery.preparation_interrupted(db, attempt_id)
    row = db.get(EmailAttempt, attempt_id)
    messages = {
        "smtp_accepted": "Reset password link sent. The link expires in 15 minutes.",
        "failed": "Reset password link was not sent. Check Communication Logs, the default Email SMTP configuration in Settings → Communication, and password recovery template/link configuration before explicitly sending again.",
        "unknown": "Submission outcome is uncertain. Do not automatically send again. Check Communication Logs and request a new link only when needed.",
    }
    guidance = (_guidance(row.failure_category)
                if row.status == "failed" else None)
    message = (guidance + " Check Communication Logs before explicitly sending again."
               if guidance else messages.get(row.status, "Reset password link recorded. Check Communication Logs."))
    return dict(id=attempt_id, status=row.status, message=message)


def send_doctor_reset_link(db, actor, settings, doctor_id, version):
    # Match Staff/directory writers: policy -> actor -> graph -> target User -> DoctorDirectory.
    from app.services.zone_policy import lock_policy
    from app.services import directory_runtime, mrs
    lock_policy(db)
    current = auth.revalidate_identity(db, actor, lock=True)
    if current.role != "super_admin" or "admin.access" not in current.permissions:
        raise HTTPException(403, "Password reset links are restricted to Super Admin.")
    mrs.graph_lock(db)
    directory_runtime.ready(db)
    link = db.get(DoctorAccount, doctor_id)
    user = lock_user(db, link.user_id) if link else None
    saved = db.get(DoctorDirectory, doctor_id, populate_existing=True, with_for_update=True)
    if not saved or saved.deleted_at is not None:
        raise HTTPException(404, "Doctor is missing or deleted. Refresh Doctor Master.")
    if saved.version != version:
        raise HTTPException(409, "Doctor changed. Refresh before sending a reset password link.")
    if saved.status != "active":
        raise HTTPException(409, "Activate the saved Doctor before sending a reset password link.")
    try:
        saved_email = str(TypeAdapter(EmailStr).validate_python(saved.email)).lower()
    except ValueError:
        raise HTTPException(409, "Save a valid Doctor email address before sending a reset password link.") from None
    if not link or not user:
        raise HTTPException(409, "This Doctor has not been invited to the portal yet. Use Invite to portal to send a first-time set-password invitation instead.")
    if (user.system_role != "doctor" or user.is_protected_system_admin
            or not user.is_active or user.username is not None):
        raise HTTPException(409, "This Doctor account is not eligible for a password reset link. Check its saved email, active status and portal setup.")
    if user.password_setup_required:
        raise HTTPException(409, "This Doctor has not completed first-time invitation password setup yet. Use Invite to portal to send a set-password invitation instead.")
    if not user.email or user.email.strip().lower() != saved_email:
        raise HTTPException(409, "This Doctor's saved email changed since invitation. Use Invite to portal to send a set-password invitation to the updated email instead.")
    try:
        identity = auth._load_identity(db, user, lock=True, allow_password_setup=False)
        if (not password_recovery._eligible(identity, purpose="password_recovery")
                or identity.doctor is None
                or identity.doctor.id != doctor_id):
            raise auth.AuthError()
        recipient = password_recovery._recipient(identity, settings)
    except auth.AuthError:
        raise HTTPException(409, "This Doctor account is not eligible for a password reset link. Check its saved email, active status and portal setup.") from None
    recent = list(db.scalars(select(EmailAttempt).where(
        EmailAttempt.user_id == user.id, EmailAttempt.purpose == "password_recovery",
        EmailAttempt.created_at > utcnow() - timedelta(minutes=15))))
    if any(row.status in ("pending", "sending") and row.updated_at > utcnow() - timedelta(minutes=2) for row in recent):
        raise HTTPException(409, "A password reset link is pending. Check Communication Logs before sending again.")
    if len(recent) >= 5:
        raise HTTPException(429, "Password reset link limit reached. Retry after 15 minutes.")
    db.add(AuditEvent(actor_id=current.user.id, session_id=current.session_id,
        action="doctor_password_reset_link", resource_type="doctor", resource_id=doctor_id,
        outcome="success", request_id=db.info.get("request_id")))
    attempt_id = email_delivery.record(db, settings, "password_recovery",
        "doctor", user_id=user.id, actor_id=current.user.id, recipient=recipient)
    try:
        password_recovery.send_identity(db, settings, identity, recipient, "password_recovery", attempt_id)
    except Exception:
        # Could include a failure recording the SMTP result. Never call that a
        # definite pre-send failure or erase already committed acceptance.
        email_delivery.preparation_interrupted(db, attempt_id)
    row = db.get(EmailAttempt, attempt_id)
    messages = {
        "smtp_accepted": "Reset password link sent. The link expires in 15 minutes.",
        "failed": "Reset password link was not sent. Check Communication Logs, the default Email SMTP configuration in Settings → Communication, and password recovery template/link configuration before explicitly sending again.",
        "unknown": "Submission outcome is uncertain. Do not automatically send again. Check Communication Logs and request a new link only when needed.",
    }
    guidance = (_guidance(row.failure_category)
                if row.status == "failed" else None)
    message = (guidance + " Check Communication Logs before explicitly sending again."
               if guidance else messages.get(row.status, "Reset password link recorded. Check Communication Logs."))
    return dict(id=attempt_id, status=row.status, message=message)
