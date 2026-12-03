"""Role-scoped session policy; only disposable, synthetic PostgreSQL fixtures."""
from concurrent.futures import ThreadPoolExecutor
from datetime import timedelta
from threading import Barrier
import uuid

import pytest
from alembic import command
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import hash_password, utcnow
from app.db.models import AuditEvent, AuthSession, User
from app.db.doctor_models import DoctorAccount
from app.db.staff_models import StaffProfile
from app.db.session import get_db
from app.main import app
from app.services import auth
from staff_number_fixture import numbers_db  # noqa: F401 - private schema fixture
from test_sessions import client, create_user, login, PASSWORD  # noqa: F401
from test_staff import admin_headers, BODY

ORIGIN = {"Origin": "http://testserver"}


def setup(api, db, grants):
    """Use current Staff creation rules, not historical editable Employee Codes."""
    admin, owner = admin_headers(api, db)
    response = api.post("/api/v1/admin/roles", headers=admin, json={
        "name": "Synthetic concurrent role", "description": "Session policy test"})
    assert response.status_code == 201, response.text
    role = response.json()
    response = api.post(f"/api/v1/admin/roles/{role['id']}/permissions", headers=admin,
                        json={"permissions": grants, "expected_version": role["version"]})
    assert response.status_code == 200, response.text
    role = response.json()
    response = api.post("/api/v1/admin/staff", headers=admin, json={
        **BODY, "employeeCode": None, "custom_role_id": role["id"], "initialPassword": PASSWORD})
    assert response.status_code == 201, response.text
    record = response.json()["record"]
    response = api.post(f"/api/v1/admin/staff/{record['id']}/access", headers=admin, json={
        "custom_role_id": role["id"], "workspace_login_enabled": True,
        "expected_version": record["version"]})
    assert response.status_code == 200, response.text
    return admin, owner, role, response.json(), PASSWORD


def account(api, db, kind):
    admin, owner, role, record, password = setup(api, db, ["zone.view"])
    if kind == "super_admin":
        return owner, owner.email, PASSWORD, admin, record
    profile = db.get(StaffProfile, uuid.UUID(record["id"]))
    return db.get(User, profile.user_id), record["email"], password, admin, record


def sign_in(api, identifier, password, remember=False, portal="admin"):
    response = api.post("/api/v1/auth/login", headers=ORIGIN, json={
        "identifier": identifier, "password": password, "remember_me": remember,
        "identity_kind": portal,
    })
    assert response.status_code == 200, response.text
    return response.json()["access_token"], api.cookies.get("evexia_refresh")


def use_cookie(api, raw):
    api.cookies.clear()
    api.cookies.set("evexia_refresh", raw, domain="testserver.local", path="/api/v1/auth")


def sid(api, token):
    response = api.get("/api/v1/auth/session", headers={"Authorization": f"Bearer {token}"})
    assert response.status_code == 200, response.text
    return response.json()["id"]


def accessible(api, token):
    headers = {"Authorization": f"Bearer {token}"}
    assert api.get("/api/v1/auth/me", headers=headers).status_code == 200
    assert api.get("/api/v1/admin/zones", headers=headers).status_code == 200


@pytest.mark.parametrize("kind", ["super_admin", "staff"])
def test_independent_logins_refresh_logout_reporting_and_remember_me(client, kind):
    api, db, settings = client
    user, identifier, password, admin, _ = account(api, db, kind)
    foreign = create_user(db, "unrelated-concurrent@example.com")
    foreign_token = login(api, foreign.email).json()["access_token"]
    first, cookie = sign_in(api, identifier, password)
    first_id = sid(api, first)
    second, second_cookie = sign_in(api, identifier, password, remember=True)
    second_id = sid(api, second)
    assert first_id != second_id
    for token in (first, second):
        accessible(api, token)
    for session_id, persistent, lifetime in (
        (first_id, False, timedelta(hours=settings.session_refresh_hours)),
        (second_id, True, timedelta(days=settings.refresh_token_days)),
    ):
        row = db.get(AuthSession, session_id)
        assert row.persistent is persistent and row.expires_at - row.created_at == lifetime
    # Both sessions are reported independently, not collapsed to one user.
    rows = api.get(f"/api/v1/admin/reporting/sessions?user_id={user.id}", headers=admin).json()["items"]
    assert {first_id, second_id} <= {r["id"] for r in rows if r["state"] == "ACTIVE"}
    for token, own_id in ((first, first_id), (second, second_id)):
        rows = api.get("/api/v1/auth/sessions", headers={"Authorization": f"Bearer {token}"}).json()["items"]
        assert {first_id, second_id} <= {r["id"] for r in rows if r["status"] == "ACTIVE"}
    if kind == "super_admin":
        for token, own_id in ((first, first_id), (second, second_id)):
            rows = api.get("/api/v1/admin/reporting/sessions", headers={"Authorization": f"Bearer {token}"}).json()["items"]
            assert [r["id"] for r in rows if r["is_current"]] == [own_id]
    renewed = []
    for raw, own_id in ((cookie, first_id), (second_cookie, second_id)):
        expiry = db.get(AuthSession, own_id).expires_at
        use_cookie(api, raw)
        response = api.post("/api/v1/auth/refresh", headers=ORIGIN)
        assert response.status_code == 200, response.text
        token = response.json()["access_token"]
        assert sid(api, token) == own_id
        accessible(api, token)
        assert db.get(AuthSession, own_id).expires_at == expiry
        renewed.append((token, api.cookies.get("evexia_refresh")))
    use_cookie(api, renewed[0][1])
    assert api.post("/api/v1/auth/logout", headers=ORIGIN).status_code == 204
    assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {first}"}).status_code == 401
    accessible(api, renewed[1][0])
    use_cookie(api, renewed[1][1])
    assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 200
    assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {foreign_token}"}).status_code == 200
    sign_in(api, identifier, password)
    assert db.get(AuthSession, first_id).status == "REVOKED"


@pytest.mark.parametrize(("kind", "cause"), [
    (kind, cause) for kind in ("super_admin", "staff")
    for cause in ("expiry", "replay", "password", "token_version", "identity", "disabled", "account_disabled", "staff_status")
    if kind == "staff" or cause in ("expiry", "replay", "password", "token_version")
])
def test_security_lifecycle_with_multiple_sessions(client, kind, cause):
    api, db, _ = client
    user, identifier, password, admin, record = account(api, db, kind)
    foreign = create_user(db, "security-unrelated@example.com")
    foreign_token = login(api, foreign.email).json()["access_token"]
    first, old_cookie = sign_in(api, identifier, password)
    first_id = sid(api, first)
    second, cookie = sign_in(api, identifier, password)
    second_id = sid(api, second)
    if cause == "expiry":
        row = db.get(AuthSession, first_id)
        row.created_at = utcnow() - timedelta(hours=2)
        row.expires_at = utcnow() - timedelta(hours=1)
        db.commit()
        sign_in(api, identifier, password)
        assert db.get(AuthSession, first_id).status == "EXPIRED"
    elif cause == "replay":
        use_cookie(api, old_cookie)
        assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 200
        use_cookie(api, old_cookie)
        assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 401
        assert db.get(AuthSession, first_id).status == "REVOKED"
    elif cause == "password":
        response = api.post("/api/v1/auth/change-password",
                            headers={**ORIGIN, "Authorization": f"Bearer {first}"},
                            json={"current_password": password, "new_password": "Changed synthetic password 91!"})
        assert response.status_code == 204, response.text
    elif cause == "identity":
        user.identity_version += 1
        db.commit()
    elif cause == "token_version":
        user.token_version += 1
        db.commit()
    elif cause == "account_disabled":
        user.is_active = False
        db.commit()
    elif cause == "staff_status":
        response = api.post(f"/api/v1/admin/staff/{record['id']}/status", headers=admin,
                            json={"expected_version": record["version"], "status": "inactive"})
        assert response.status_code == 200, response.text
    else:
        response = api.post(f"/api/v1/admin/staff/{record['id']}/access", headers=admin, json={
            "expected_version": record["version"], "custom_role_id": record["custom_role_id"],
            "workspace_login_enabled": False,
        })
        assert response.status_code == 200, response.text
    assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {first}"}).status_code == 401
    use_cookie(api, old_cookie)
    assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 401
    if cause in ("expiry", "replay"):
        accessible(api, second)
        assert db.get(AuthSession, second_id).status == "ACTIVE"
        use_cookie(api, cookie)
        assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 200
    else:
        assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {second}"}).status_code == 401
        use_cookie(api, cookie)
        assert api.post("/api/v1/auth/refresh", headers=ORIGIN).status_code == 401
    assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {foreign_token}"}).status_code == 200


def test_staff_login_cleans_version_invalid_sessions_without_restoring_history(client):
    api, db, _ = client
    user, identifier, password, _, _ = account(api, db, "staff")
    first, _ = sign_in(api, identifier, password)
    old_id = sid(api, first)
    user.token_version += 1
    db.commit()
    second, _ = sign_in(api, identifier, password, portal=None)
    assert db.get(AuthSession, old_id).status == "REVOKED"
    assert db.scalar(select(AuditEvent.id).where(
        AuditEvent.session_id == old_id, AuditEvent.reason == "identity_invalid"))
    accessible(api, second)


def test_doctor_still_replaces_sessions_with_owner_bound_evidence(client):
    from test_doctors import add, fields
    from test_mrs import setup as mr_setup, add as add_mr, fields as mr_fields
    from app.services.doctor_accounts import provision
    api, db, settings = client
    headers, _, hq_id, zone_id = mr_setup(api, db)
    hq = api.get(f"/api/v1/admin/headquarters/{hq_id}", headers=headers).json()
    response = api.post(f"/api/v1/admin/headquarters/{hq_id}/edit", headers=headers, json={
        "name": hq["name"], "zone_id": zone_id, "status": "active",
        "areas": [{"name": "Synthetic session area"}], "expected_version": hq["version"]})
    assert response.status_code == 200, response.text
    area = response.json()["areas"][0]["id"]
    mr = add_mr(api, headers, mr_fields(None, zone_id, coverageScope="zone", zoneIds=[zone_id]))["record"]
    doctor = add(api, headers, fields(mr, zoneId=zone_id, hqId=hq_id, areaId=area))
    admin_token = headers["Authorization"].split()[1]
    actor = auth.identity_from_token(db, admin_token, settings)
    _, user = provision(db, settings, uuid.UUID(doctor["id"]), doctor["version"], actor)
    user.password_hash, user.password_setup_required = hash_password(PASSWORD), False
    db.commit()
    assert db.get(DoctorAccount, uuid.UUID(doctor["id"])).user_id == user.id
    first, cookie = sign_in(api, user.email, PASSWORD, portal="doctor")
    old_id = sid(api, first)
    # Requesting Admin cannot change a Doctor's session policy or end its session.
    denied = api.post("/api/v1/auth/login", headers=ORIGIN, json={
        "identifier": user.email, "password": PASSWORD, "identity_kind": "admin"})
    assert denied.status_code == 401
    assert db.get(AuthSession, old_id).status == "ACTIVE"
    second, _ = sign_in(api, user.email, PASSWORD, portal="doctor")
    assert api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {second}"}).status_code == 200
    rejection = api.get("/api/v1/auth/me", headers={"Authorization": f"Bearer {first}"})
    assert rejection.status_code == 401 and rejection.headers["x-session-reason"] == "replaced"
    use_cookie(api, cookie)
    rejection = api.post("/api/v1/auth/refresh", headers=ORIGIN)
    assert rejection.status_code == 401 and rejection.headers["x-session-reason"] == "replaced"
    assert db.get(AuthSession, old_id).status == "REVOKED"


def test_simultaneous_admin_and_staff_logins_keep_both_sessions(numbers_db):
    """Independent committed connections, isolated schema, actual User row locks."""
    engine, config = numbers_db
    command.upgrade(config, "head")
    settings = get_settings()

    def override_db():
        with Session(engine) as db:
            yield db

    app.dependency_overrides[get_db] = override_db
    try:
        with TestClient(app, base_url="http://testserver") as api, Session(engine) as db:
            admin, owner, _, record, password = setup(api, db, ["zone.view"])
            for identifier, secret in ((owner.email, PASSWORD), (record["email"], password)):
                gate = Barrier(2)

                def attempt(index):
                    with Session(engine) as connection:
                        gate.wait(timeout=10)
                        identity, raw = auth.login(connection, identifier, secret, settings, False,
                                                   f"independent-{index}", f"192.0.2.{index + 1}", portal="admin")
                        return auth.token_response(identity, settings).access_token, raw, identity.session_id

                with ThreadPoolExecutor(max_workers=2) as pool:
                    results = list(pool.map(attempt, range(2)))
                assert len({row[2] for row in results}) == 2
                for token, raw, session_id in results:
                    with Session(engine) as connection:
                        assert auth.identity_from_token(connection, token, settings).session_id == session_id
                    accessible(api, token)
                renewal_gate = Barrier(2)

                def renew(result):
                    _, raw, session_id = result
                    with Session(engine) as connection:
                        renewal_gate.wait(timeout=10)
                        identity, _ = auth.rotate_refresh(connection, raw, settings, "parallel-renewal")
                        assert identity.session_id == session_id
                        return auth.token_response(identity, settings).access_token

                with ThreadPoolExecutor(max_workers=2) as pool:
                    for token in pool.map(renew, results):
                        accessible(api, token)
                with Session(engine) as connection:
                    ids = [row[2] for row in results]
                    assert all(connection.get(AuthSession, key).status == "ACTIVE" for key in ids)
                    assert not list(connection.scalars(select(AuditEvent.id).where(
                        AuditEvent.session_id.in_(ids), AuditEvent.reason == "new_login")))
    finally:
        app.dependency_overrides.clear()
