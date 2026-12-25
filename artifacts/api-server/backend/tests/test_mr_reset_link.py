"""Focused verification for Super Admin sending an MR password reset link."""
import re
import smtplib
import uuid

import pytest
from sqlalchemy import select

from app.core.config import get_settings
from app.db.email_delivery_models import EmailAttempt
from app.db.models import AuditEvent, AuthSession, MRProfile
from app.main import app
from app.services import recovery_mail, template_test_mail
from test_api import client, create_user, login
from test_mrs import add, fields, mr_login, seed_designation
from test_staff import admin_headers

ORIGIN = {"Origin": "http://testserver"}
NEW_PASSWORD = "synthetic mr reset password 2026"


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


def _create_mr(api, db, headers, actor, *, email="mr.reset@example.com", status="active"):
    seed_designation(db, actor.id)
    suffix = uuid.uuid4().hex[:6]
    zone = api.post("/api/v1/admin/zones", headers=headers,
                    json={"name": f"Reset Zone {suffix}", "status": "active"}).json()["id"]
    hq = api.post("/api/v1/admin/headquarters", headers=headers,
                  json={"name": f"Reset HQ {suffix}", "zone_id": zone, "status": "active"}).json()["id"]
    created = add(api, headers, {
        **fields(hq, zone, code=f"MR-{suffix}", username=f"mr.{suffix}"),
        "email": email,
        "status": status,
        "coverageScope": "zone",
        "zoneIds": [zone],
        "hqIds": [],
        "areaIds": [],
        "hq": None,
    })
    return created["record"], created["credentials"]["password"]


def _send_reset_link(api, headers, row, *, version=None):
    return api.post(
        f"/api/v1/admin/mrs/{row['id']}/reset-link",
        headers={**headers, **ORIGIN},
        json={"expected_version": row["version"] if version is None else version},
    )


def test_super_admin_send_mr_reset_link_end_to_end(configured):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)
    row, initial_password = _create_mr(api, db, headers, actor)

    # MR has an active session before reset link is sent.
    mr_session = mr_login(api, row["userId"], initial_password)
    assert mr_session.status_code == 200
    mr_token = mr_session.json()["access_token"]
    mr_headers = {"Authorization": f"Bearer {mr_token}"}
    assert api.get("/api/v1/auth/me", headers=mr_headers).status_code == 200

    res = _send_reset_link(api, headers, row)
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["status"] == "smtp_accepted"
    assert "15 minutes" in body["message"]
    assert len(outbox) == 1
    recipient, rendered = outbox[-1]
    assert recipient == "mr.reset@example.com"

    # Link includes ?portal=mr before #token=...
    matches = re.findall(r"https://portal\.example\.com/reset-password\?portal=mr#token=([A-Za-z0-9_.-]+)", rendered.text)
    assert matches and matches[0] in rendered.html
    token_value = matches[0]

    # Existing MR session remains active until MR completes the reset.
    assert api.get("/api/v1/auth/me", headers=mr_headers).status_code == 200

    # EmailAttempt and AuditEvent are recorded.
    attempt = db.get(EmailAttempt, uuid.UUID(body["id"]))
    assert attempt is not None
    assert attempt.purpose == "password_recovery"
    assert attempt.portal == "mr"
    assert attempt.status == "smtp_accepted"
    assert attempt.actor_id == actor.id

    audit = db.scalar(select(AuditEvent).where(
        AuditEvent.action == "mr_password_reset_link",
        AuditEvent.resource_type == "mr",
        AuditEvent.resource_id == uuid.UUID(row["id"]),
    ))
    assert audit is not None and audit.actor_id == actor.id

    # MR completes reset on /api/v1/auth/reset-password; sessions are revoked and token is single-use.
    reset_res = api.post("/api/v1/auth/reset-password", headers=ORIGIN,
                         json={"token": token_value, "new_password": NEW_PASSWORD})
    assert reset_res.status_code == 200, reset_res.text
    assert reset_res.json()["identity_kind"] == "mr"
    assert api.get("/api/v1/auth/me", headers=mr_headers).status_code == 401
    assert api.post("/api/v1/auth/reset-password", headers=ORIGIN,
                    json={"token": token_value, "new_password": "another password 2026"}).status_code == 400
    assert mr_login(api, row["userId"], NEW_PASSWORD).status_code == 200


def test_mr_reset_link_eligibility_version_auth_and_rate_limit(configured):
    api, db, _, outbox = configured
    headers, actor = admin_headers(api, db)

    # Inactive MR -> 409
    inactive_row, _ = _create_mr(api, db, headers, actor, email="inactive.mr@example.com", status="inactive")
    res_inactive = _send_reset_link(api, headers, inactive_row)
    assert res_inactive.status_code == 409

    # Missing email -> 409
    no_email_row, _ = _create_mr(api, db, headers, actor, email="", status="active")
    res_no_email = _send_reset_link(api, headers, no_email_row)
    assert res_no_email.status_code == 409

    # Stale expected_version -> 409
    active_row, mr_pw = _create_mr(api, db, headers, actor, email="active.mr@example.com", status="active")
    res_stale = _send_reset_link(api, headers, active_row, version=active_row["version"] + 1)
    assert res_stale.status_code == 409

    # Non-Super Admin (MR) -> 403
    mr_token = mr_login(api, active_row["userId"], mr_pw).json()["access_token"]
    res_forbidden = _send_reset_link(api, {"Authorization": f"Bearer {mr_token}"}, active_row)
    assert res_forbidden.status_code == 403

    # Rate limit: 5 sends allowed in 15 minutes, 6th returns 429
    for _ in range(5):
        assert _send_reset_link(api, headers, active_row).status_code == 200
    assert _send_reset_link(api, headers, active_row).status_code == 429


def test_mr_reset_link_delivery_outcomes(configured, monkeypatch):
    api, db, _, _ = configured
    headers, actor = admin_headers(api, db)
    row, _ = _create_mr(api, db, headers, actor, email="outcomes.mr@example.com")

    # Definitive SMTP refusal -> failed
    def refuse(*_args, **_kwargs):
        raise smtplib.SMTPRecipientsRefused({"outcomes.mr@example.com": (550, b"Rejected")})
    monkeypatch.setattr(recovery_mail, "send_smtp", refuse)
    failed = _send_reset_link(api, headers, row)
    assert failed.status_code == 200
    assert failed.json()["status"] == "failed"
    assert "Communication Logs" in failed.json()["message"]

    # Uncertain transport failure -> unknown
    def uncertain(*_args, **_kwargs):
        raise TimeoutError("SMTP connection dropped after DATA")
    monkeypatch.setattr(recovery_mail, "send_smtp", uncertain)
    unknown = _send_reset_link(api, headers, row)
    assert unknown.status_code == 200
    assert unknown.json()["status"] == "unknown"
    assert "Communication Logs" in unknown.json()["message"]
