"""Focused verification for Super Admin sending a Doctor password reset link."""
import re
import smtplib
import uuid

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.db.email_delivery_models import EmailAttempt
from app.db.models import AuditEvent
from app.main import app
from app.services import recovery_mail, template_test_mail
from test_api import client
from test_doctors import add as add_doctor, edit as edit_doctor, fields as doctor_fields
from test_mrs import add as add_mr, fields as mr_fields, mr_login, seed_designation
from test_staff import admin_headers

ORIGIN = {"Origin": "http://testserver"}
INITIAL_PASSWORD = "synthetic doctor initial password 2026"
NEW_PASSWORD = "synthetic doctor reset password 2026"


class _FakeSavedTransport:
    sender_name = "EVEXIA Support"


@pytest.fixture
def configured(client, monkeypatch):
    api, db, original = client
    settings = original.model_copy(update={
        "password_recovery_url": "https://portal.example.com/reset-password",
        "smtp_host": "smtp.example.com",
        "smtp_from": "support@example.com",
    })
    app.dependency_overrides[get_settings] = lambda: settings
    outbox = []
    monkeypatch.setattr(template_test_mail, "resolve", lambda _db, _s: _FakeSavedTransport())
    monkeypatch.setattr(recovery_mail, "send_smtp",
                        lambda _t, recipient, rendered, **_kw: outbox.append((recipient, rendered)))
    yield api, db, settings, outbox


def _doctor_login(api, email, password):
    return api.post(
        "/api/v1/auth/login",
        headers=ORIGIN,
        json={"identifier": email, "password": password, "remember_me": False, "identity_kind": "doctor"},
    )


def _create_mr_and_doctor(api, db, headers, actor, *, email="doctor.reset@example.com", status="active"):
    seed_designation(db, actor.id)
    suffix = uuid.uuid4().hex[:6]
    zone = api.post("/api/v1/admin/zones", headers=headers,
                    json={"name": f"Doc Reset Zone {suffix}", "status": "active"}).json()["id"]
    hq_res = api.post("/api/v1/admin/headquarters", headers=headers, json={
        "name": f"Doc Reset HQ {suffix}",
        "zone_id": zone,
        "status": "active",
        "areas": [{"name": f"Doc Reset Area {suffix}", "code": f"DRA{suffix[:4].upper()}"}],
    })
    assert hq_res.status_code == 201, hq_res.text
    hq_data = hq_res.json()
    hq = hq_data["id"]
    area = hq_data["areas"][0]["id"]
    mr_created = add_mr(api, headers, {
        **mr_fields(hq, zone, code=f"MR-{suffix}", username=f"mr.{suffix}"),
        "email": f"mr.{suffix}@example.com",
        "status": "active",
        "coverageScope": "zone",
        "zoneIds": [zone],
        "hqIds": [],
        "areaIds": [],
        "hq": None,
    })
    mr = mr_created["record"]
    doctor = add_doctor(api, headers, doctor_fields(
        mr,
        name=f"Dr Reset {suffix}",
        email=email,
        phone="9000000001",
        contactRequirement="required",
        registrationNumber=f"REG-{suffix}",
        status=status,
        zoneId=zone,
        hqId=hq,
        areaId=area,
    ))
    return mr, mr_created["credentials"]["password"], doctor


def _invite_doctor(api, headers, doctor):
    return api.post(
        f"/api/v1/admin/reporting/invitations/doctor/{doctor['id']}",
        headers={**headers, **ORIGIN},
        json={"expected_version": doctor["version"]},
    )


def _complete_doctor_invitation(api, headers, doctor, outbox, password=INITIAL_PASSWORD):
    res = _invite_doctor(api, headers, doctor)
    assert res.status_code == 200 and res.json()["status"] == "smtp_accepted", res.text
    rendered = outbox[-1][1]
    matches = re.findall(r"#token=([A-Za-z0-9_.-]+)", rendered.text)
    assert matches
    setup_res = api.post(
        "/api/v1/auth/set-password",
        headers=ORIGIN,
        json={"token": matches[0], "new_password": password},
    )
    assert setup_res.status_code == 200, setup_res.text
    assert setup_res.json()["identity_kind"] == "doctor"
    outbox.clear()


def _send_reset_link(api, headers, doctor, *, version=None):
    return api.post(
        f"/api/v1/admin/doctors/{doctor['id']}/reset-link",
        headers={**headers, **ORIGIN},
        json={"expected_version": doctor["version"] if version is None else version},
    )


def test_super_admin_send_doctor_reset_link_end_to_end(configured):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)
    _, _, doctor = _create_mr_and_doctor(api, db, headers, actor)
    _complete_doctor_invitation(api, headers, doctor, outbox)

    # Doctor has an active session before reset link is sent.
    doc_session = _doctor_login(api, doctor["email"], INITIAL_PASSWORD)
    assert doc_session.status_code == 200, doc_session.text
    doc_token = doc_session.json()["access_token"]
    doc_headers = {"Authorization": f"Bearer {doc_token}"}
    assert api.get("/api/v1/auth/me", headers=doc_headers).status_code == 200

    res = _send_reset_link(api, headers, doctor)
    assert res.status_code == 200, res.text
    assert res.headers.get("cache-control") == "no-store"
    body = res.json()
    assert body["status"] == "smtp_accepted"
    assert "15 minutes" in body["message"]
    assert len(outbox) == 1
    recipient, rendered = outbox[-1]
    assert recipient == doctor["email"]

    # Link includes ?portal=doctor before #token=...
    matches = re.findall(r"https://portal\.example\.com/reset-password\?portal=doctor#token=([A-Za-z0-9_.-]+)", rendered.text)
    assert matches and matches[0] in rendered.html
    token_value = matches[0]

    # Existing Doctor session remains active until Doctor completes the reset.
    assert api.get("/api/v1/auth/me", headers=doc_headers).status_code == 200

    # EmailAttempt and AuditEvent are recorded.
    attempt = db.get(EmailAttempt, uuid.UUID(body["id"]))
    assert attempt is not None
    assert attempt.purpose == "password_recovery"
    assert attempt.portal == "doctor"
    assert attempt.status == "smtp_accepted"
    assert attempt.actor_id == actor.id

    audit = db.scalar(select(AuditEvent).where(
        AuditEvent.action == "doctor_password_reset_link",
        AuditEvent.resource_type == "doctor",
        AuditEvent.resource_id == uuid.UUID(doctor["id"]),
    ))
    assert audit is not None and audit.actor_id == actor.id

    # Doctor completes reset on /api/v1/auth/reset-password; sessions are revoked and token is single-use.
    reset_res = api.post("/api/v1/auth/reset-password", headers=ORIGIN,
                         json={"token": token_value, "new_password": NEW_PASSWORD})
    assert reset_res.status_code == 200, reset_res.text
    assert reset_res.json()["identity_kind"] == "doctor"
    assert api.get("/api/v1/auth/me", headers=doc_headers).status_code == 401
    assert api.post("/api/v1/auth/reset-password", headers=ORIGIN,
                    json={"token": token_value, "new_password": "another doctor password 2026"}).status_code == 400
    assert _doctor_login(api, doctor["email"], NEW_PASSWORD).status_code == 200


def test_doctor_reset_link_requires_completed_invitation_and_matching_email(configured):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)
    mr, _, doctor = _create_mr_and_doctor(api, db, headers, actor, email="uninvited.doc@example.com")

    # 1. Never invited -> 409 directing to Invite to portal
    res_uninvited = _send_reset_link(api, headers, doctor)
    assert res_uninvited.status_code == 409
    assert "Invite to portal" in res_uninvited.json()["error"]["message"]
    assert len(outbox) == 0

    # 2. Invited but has not completed first-time password setup -> 409 directing to Invite to portal
    inv = _invite_doctor(api, headers, doctor)
    assert inv.status_code == 200 and inv.json()["status"] == "smtp_accepted"
    outbox.clear()
    res_pending_setup = _send_reset_link(api, headers, doctor)
    assert res_pending_setup.status_code == 409
    assert "Invite to portal" in res_pending_setup.json()["error"]["message"]
    assert len(outbox) == 0

    # 3. Complete invitation, then change saved Doctor email -> 409 directing to Invite to portal
    _complete_doctor_invitation(api, headers, doctor, outbox)
    updated = edit_doctor(api, headers, doctor, doctor_fields(
        mr,
        name=doctor["name"],
        email="changed.doc@example.com",
        registrationNumber=doctor["registrationNumber"],
        zoneId=doctor["zoneId"],
        hqId=doctor["hqId"],
        areaId=doctor["areaId"],
    ))
    assert updated.status_code == 200, updated.text
    updated_doctor = updated.json()
    res_changed_email = _send_reset_link(api, headers, updated_doctor)
    assert res_changed_email.status_code == 409
    assert "Invite to portal" in res_changed_email.json()["error"]["message"]
    assert len(outbox) == 0


def test_doctor_reset_link_eligibility_version_auth_and_rate_limit(configured):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)

    # Inactive Doctor -> 409
    _, _, inactive_doc = _create_mr_and_doctor(api, db, headers, actor, email="inactive.doc@example.com", status="inactive")
    assert _send_reset_link(api, headers, inactive_doc).status_code == 409

    # Missing email -> 409
    _, _, no_email_doc = _create_mr_and_doctor(api, db, headers, actor, email="", status="active")
    assert _send_reset_link(api, headers, no_email_doc).status_code == 409

    # Active, invited and set-up Doctor
    mr, mr_pw, active_doc = _create_mr_and_doctor(api, db, headers, actor, email="active.doc@example.com", status="active")
    _complete_doctor_invitation(api, headers, active_doc, outbox)

    # Stale expected_version -> 409
    assert _send_reset_link(api, headers, active_doc, version=active_doc["version"] + 1).status_code == 409

    # Non-Super Admin (MR) -> 403
    mr_token = mr_login(api, mr["userId"], mr_pw).json()["access_token"]
    assert _send_reset_link(api, {"Authorization": f"Bearer {mr_token}"}, active_doc).status_code == 403

    # Non-Super Admin (Doctor) -> 403
    doc_token = _doctor_login(api, active_doc["email"], INITIAL_PASSWORD).json()["access_token"]
    assert _send_reset_link(api, {"Authorization": f"Bearer {doc_token}"}, active_doc).status_code == 403

    # Rate limit: 5 sends allowed in 15 minutes, 6th returns 429
    for _ in range(5):
        assert _send_reset_link(api, headers, active_doc).status_code == 200
    assert _send_reset_link(api, headers, active_doc).status_code == 429


def test_doctor_reset_link_delivery_outcomes(configured, monkeypatch):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)
    _, _, doctor = _create_mr_and_doctor(api, db, headers, actor, email="outcomes.doc@example.com")
    _complete_doctor_invitation(api, headers, doctor, outbox)

    # Definitive SMTP refusal -> failed
    def refuse(*_args, **_kwargs):
        raise smtplib.SMTPRecipientsRefused({"outcomes.doc@example.com": (550, b"Rejected")})
    monkeypatch.setattr(recovery_mail, "send_smtp", refuse)
    failed = _send_reset_link(api, headers, doctor)
    assert failed.status_code == 200
    assert failed.json()["status"] == "failed"
    assert "Communication Logs" in failed.json()["message"]

    # Uncertain transport failure -> unknown
    def uncertain(*_args, **_kwargs):
        raise TimeoutError("SMTP connection dropped after DATA")
    monkeypatch.setattr(recovery_mail, "send_smtp", uncertain)
    unknown = _send_reset_link(api, headers, doctor)
    assert unknown.status_code == 200
    assert unknown.json()["status"] == "unknown"
    assert "Communication Logs" in unknown.json()["message"]
