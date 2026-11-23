"""Quarterly actuals: disposable PostgreSQL, synthetic identities and exact money."""
import uuid
from datetime import date
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.exc import IntegrityError, DBAPIError
from app.api.v1.mr_sales import dashboard_database
from app.db.session import get_db
from app.db.sales_target_models import SalesAchievementHistory as History, SalesTarget
from app.db.kits_models import KitsOrder
from app.main import app
from app.services import achievement_history, kits, mr_dashboard
from app.services.directory_runtime import crypto_scope
from test_sessions import client, PASSWORD, create_user, login
from test_sales_targets import setup, add, fields, BASE, review, commit, HEADER
from test_mrs import mr_login, add as add_mr, fields as mr_fields
from test_doctors import add as add_doctor, fields as doctor_fields


def body(mr, year=2025, version=0, **quarters):
    return dict(mrId=mr["id"], startYear=year, expected_version=version,
                request_id=str(uuid.uuid4()), quarters={
                    q: quarters.get(q, dict(sales=None, returns=None)) for q in ("q1", "q2", "q3", "q4")})


def save(api, headers, target, values):
    return api.post(f"{BASE}/{target['id']}/history", headers=headers, json=values)


def mr_headers(api, db, mr):
    from app.db.models import User, MRProfile
    user = db.scalar(select(User).join(MRProfile, MRProfile.user_id == User.id)
                     .where(MRProfile.id == uuid.UUID(mr["id"])))
    result = mr_login(api, user.username, PASSWORD)
    assert result.status_code == 200, result.text
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def dashboard(api, db, headers, year=2025, period="all"):
    # The test fixture holds one outer transaction. Production's dependency is
    # covered by the real-browser private listener; don't change its isolation
    # midway through this test-owned SAVEPOINT transaction.
    def snapshot():
        db.info["mr_dashboard_snapshot"] = True
        return db
    app.dependency_overrides[dashboard_database] = snapshot
    try:
        result = api.get("/api/v1/mr/sales-achievement/dashboard", headers=headers,
                         params=dict(start_year=year, period=period))
        assert result.status_code == 200, result.text
        return result.json()
    finally:
        app.dependency_overrides.pop(dashboard_database, None)


def report(api, headers, year=2025, period="all", **extra):
    result = api.get("/api/v1/mr/sales-achievement", headers=headers,
                     params=dict(start_year=year, period=period, **extra))
    assert result.status_code == 200, result.text
    return result.json()


def portal_order(api, db, headers, actor, mr, when, amount="1000", unreadable=False):
    from app.core.security import utcnow
    from app.db.headquarter_models import HeadquarterArea
    area = db.scalar(select(HeadquarterArea).where(HeadquarterArea.headquarter_id == uuid.UUID(mr["hq"])))
    if area is None:
        area = HeadquarterArea(headquarter_id=uuid.UUID(mr["hq"]), name="History area", code="HISTORY",
                               position=0, created_by=actor.id, updated_by=actor.id,
                               created_at=utcnow(), updated_at=utcnow())
        db.add(area)
        db.commit()
    doctor = add_doctor(api, headers, {**doctor_fields(mr, registrationNumber=uuid.uuid4().hex),
                                      "zoneId": mr["zoneId"], "hqId": mr["hq"], "areaId": str(area.id)})
    identity = uuid.uuid4()
    with crypto_scope(db) as keys:
        sealed = kits.seal(keys, "orders", identity, dict(businessParking=None if unreadable else amount))
    row = KitsOrder(id=identity, number="HISTORY-" + identity.hex, date=when,
                    doctor_id=uuid.UUID(doctor["id"]), mr_id=uuid.UUID(mr["id"]),
                    patient_id=None, order_for="doctor", status="In process",
                    payment_status="Unpaid", version=1,
                    snapshot_ciphertext=sealed,
                    created_by=actor.id, updated_by=actor.id)
    db.add(row)
    db.commit()
    return row


def test_history_replacement_retry_conflict_audit_and_lifecycle(client):
    api, db, _ = client
    headers, actor, mr, hq, zone = setup(api, db)
    target = add(api, headers, mr)
    url = f"{BASE}/{target['id']}/history"
    assert api.get(url, headers=headers).json()["version"] == 0
    values = body(mr, q1=dict(sales="500", returns="100"), q4=dict(sales="0", returns="200.01"))
    saved = save(api, headers, target, values)
    assert saved.status_code == 200, saved.text
    assert saved.json()["version"] == 1
    assert saved.json()["updatedBy"] == "Super Admin" and saved.json()["updatedAt"]
    for _ in range(2):  # Includes an identical retry after a lost successful response.
        assert save(api, headers, target, values).json() == saved.json()
    assert db.scalar(select(func.count()).select_from(History)) == 1
    assert api.get(BASE, headers=headers).json()["items"][0]["hasHistory"]
    wrong_retry = {**values, "quarters": body(mr)["quarters"]}
    assert save(api, headers, target, wrong_retry).status_code == 409
    stale = save(api, headers, target, body(mr, q1=dict(sales="999", returns="0")))
    assert stale.status_code == 409 and stale.json()["error"]["code"] == "sales_target_history_stale"
    updated = save(api, headers, target, body(mr, version=1, q1=dict(sales="1.01", returns="2.02")))
    assert updated.json()["version"] == 2
    assert api.get(url, headers=headers).json()["quarters"]["q1"] == dict(sales="1.01", returns="2.02")
    assert db.scalar(select(func.count()).select_from(History)) == 2
    for changes in (dict(startYear=2026, endYear=2027), dict(mrId=str(uuid.uuid4()))):
        response = api.post(f"{BASE}/{target['id']}/edit", headers=headers,
                            json={**fields(mr), **changes, "expected_version": 1})
        # An invalid new MR can fail the existing reference guard first.
        assert response.status_code == 409
    assert api.post(f"{BASE}/{target['id']}/status", headers=headers,
                    json=dict(status="inactive", expected_version=1)).status_code == 200
    assert api.get(url, headers=headers).json()["version"] == 2
    assert api.post(f"{BASE}/{target['id']}/delete", headers=headers,
                    json=dict(expected_version=2)).status_code == 200
    recreated = add(api, headers, mr)
    assert recreated["hasHistory"]
    assert api.get(f"{BASE}/{recreated['id']}/history", headers=headers).json()["version"] == 2
    # Import is insert-only. Recreating after deletion cannot erase or move actuals.
    assert api.post(f"{BASE}/{recreated['id']}/delete", headers=headers, json=dict(expected_version=1)).status_code == 200
    data = (HEADER + f"{mr['employeeCode']},2025,2026,1,2,3,4,active").encode()
    reviewed = review(api, headers, data).json()
    assert reviewed["valid"]
    assert commit(api, headers, data, reviewed["digest"]).status_code == 200
    recreated = api.get(BASE, headers=headers).json()["items"][0]
    assert recreated["hasHistory"]
    assert api.get(f"{BASE}/{recreated['id']}/history", headers=headers).json()["version"] == 2


@pytest.mark.parametrize("amount", ["-1", "NaN", "Infinity", "1e2", "1.001", "1000000000000", "", " 1 ", 1, True])
def test_history_rejects_invalid_money_without_rounding(client, amount):
    api, db, _ = client
    headers, _, mr, _, _ = setup(api, db)
    target = add(api, headers, mr)
    response = save(api, headers, target, body(mr, q1=dict(sales=amount, returns="0")))
    assert response.status_code == 422, response.text
    assert db.scalar(select(func.count()).select_from(History)) == 0


def test_history_exact_maximum_blanks_zero_pairs_and_ownership(client):
    api, db, _ = client
    headers, _, mr, _, _ = setup(api, db)
    target = add(api, headers, mr)
    assert save(api, headers, target, body(mr, q1=dict(sales=None, returns="0"))).status_code == 422
    wrong_year = body(mr, year=2026, q1=dict(sales="1", returns="0"))
    assert save(api, headers, target, wrong_year).status_code == 409
    response = save(api, headers, target, body(mr, q1=dict(sales="999999999999.99", returns="0"),
                                              q2=dict(sales="0", returns="0")))
    assert response.status_code == 200, response.text
    assert response.json()["quarters"]["q1"]["sales"] == "999999999999.99"
    assert response.json()["quarters"]["q2"]["sales"] == "0.00"
    assert response.json()["quarters"]["q3"]["sales"] is None


def test_history_allows_budget_corrections_but_not_valid_mr_reassignment(client):
    api, db, _ = client
    headers, _, mr, hq, zone = setup(api, db)
    second = add_mr(api, headers, {**mr_fields(hq, zone, name="Second history MR", code="HISTORY-SECOND", username="history.second"),
                                  "coverageScope": "hq", "hqIds": [hq], "areaIds": [], "zoneIds": [zone]})["record"]
    target = add(api, headers, mr)
    assert save(api, headers, target, body(mr, q1=dict(sales="500", returns="100"))).status_code == 200
    changed = api.post(f"{BASE}/{target['id']}/edit", headers=headers,
                       json={**fields(mr, q1="999.99"), "expected_version": 1})
    assert changed.status_code == 200, changed.text
    assert changed.json()["hasHistory"]
    response = api.post(f"{BASE}/{target['id']}/edit", headers=headers,
                        json={**fields(second), "expected_version": 2})
    assert response.status_code == 409 and response.json()["error"]["code"] == "sales_target_history_owner"
    assert api.get(f"{BASE}/{target['id']}/history", headers=headers).json()["quarters"]["q1"] == dict(
        sales="500.00", returns="100.00")


def test_history_reporting_signed_formula_quarters_years_and_financial_boundary(client):
    api, db, _ = client
    headers, actor, mr, _, _ = setup(api, db)
    target = add(api, headers, mr, q1="1000", q2="1000", q3="1000", q4="1000")
    portal_order(api, db, headers, actor, mr, date(2025, 4, 1), "1000")
    portal_order(api, db, headers, actor, mr, date(2026, 1, 1), "10.01")
    portal_order(api, db, headers, actor, mr, date(2026, 3, 31), "20.02")
    portal_order(api, db, headers, actor, mr, date(2026, 4, 1), "999")  # Next FY only.
    own = mr_headers(api, db, mr)
    baseline = dashboard(api, db, own)
    assert report(api, own, period="Q1")["knownSales"] == "1000.00"
    response = save(api, headers, target, body(mr, q1=dict(sales="500", returns="100"),
                                             q4=dict(sales="0", returns="100.04")))
    assert response.status_code == 200, response.text
    q1 = report(api, own, period="Q1")
    assert (q1["portalSales"], q1["historicalSales"], q1["historicalReturns"], q1["knownSales"]) == (
        "1000.00", "500.00", "100.00", "1400.00")
    assert q1["percentage"] == "140.00" and q1["total"] == 1
    q4 = report(api, own, period="Q4")
    assert q4["portalSales"] == "30.03" and q4["knownSales"] == "-70.01"
    assert q4["percentage"] == "-7.00" and q4["remaining"] == "1070.01"
    annual = report(api, own)
    assert annual["knownSales"] == "1329.99" and annual["total"] == 3
    assert report(api, own, year=2026)["knownSales"] == "999.00"
    after = dashboard(api, db, own)
    assert after["financial"] == baseline["financial"]
    assert after["monthly"] == baseline["monthly"]
    assert after["annual"]["knownSales"] == annual["knownSales"]
    for q in after["quarters"]:
        r = report(api, own, period=q["period"])
        for field in ("knownSales", "portalSales", "historicalSales", "historicalReturns", "percentage", "remaining", "total"):
            assert q[field] == r[field], (q["period"], field)


def test_history_only_incomplete_and_target_availability(client):
    api, db, _ = client
    headers, actor, mr, _, _ = setup(api, db)
    target = add(api, headers, mr, q1="0", q2="100")
    assert save(api, headers, target, body(mr, q1=dict(sales="0", returns="1"),
                                          q2=dict(sales="500", returns="100"))).status_code == 200
    own = mr_headers(api, db, mr)
    q1 = report(api, own, period="Q1")
    assert q1["knownSales"] == "-1.00" and q1["percentage"] is None and q1["total"] == 0
    assert report(api, own, period="Q2")["percentage"] == "400.00"
    portal_order(api, db, headers, actor, mr, date(2025, 7, 1), unreadable=True)
    incomplete = report(api, own, period="Q2")
    assert incomplete["historicalNet"] == "400.00" and not incomplete["complete"]
    assert incomplete["percentage"] is None and incomplete["remaining"] is None
    d = dashboard(api, db, own)
    assert not d["annual"]["complete"] and d["annual"]["percentage"] is None
    assert api.post(f"{BASE}/{target['id']}/status", headers=headers,
                    json=dict(status="inactive", expected_version=1)).status_code == 200
    assert report(api, own)["targetState"] == "inactive"
    assert api.post(f"{BASE}/{target['id']}/delete", headers=headers, json=dict(expected_version=2)).status_code == 200
    deleted = report(api, own)
    assert deleted["targetState"] == "deleted" and deleted["target"] is None
    assert deleted["historicalNet"] == "399.00" and deleted["percentage"] is None
    # Physical loss of a budget is not physical loss of MR/FY-owned history.
    db.execute(text("DELETE FROM sales_targets WHERE id=:id"), dict(id=target["id"]))
    db.commit()
    missing = report(api, own)
    assert missing["targetState"] == "missing" and missing["historicalNet"] == "399.00"
    assert 2025 in api.get("/api/v1/mr/sales-achievement/years", headers=own).json()["items"]


def test_history_permission_and_mr_self_scope(client):
    api, db, _ = client
    headers, _, mr, hq, zone = setup(api, db)
    target = add(api, headers, mr)
    assert save(api, headers, target, body(mr, q1=dict(sales="500", returns="100"))).status_code == 200
    second = add_mr(api, headers, {**mr_fields(hq, zone, name="Other MR", code="OTHER", username="other.mr"),
                                  "coverageScope": "hq", "hqIds": [hq], "areaIds": [], "zoneIds": [zone]})["record"]
    other = mr_headers(api, db, second)
    for actor_headers in ({}, other):
        assert api.get(f"{BASE}/{target['id']}/history", headers=actor_headers).status_code in (401, 403)
        assert save(api, actor_headers, target, body(mr)).status_code in (401, 403)
    assert report(api, other)["historicalNet"] == "0.00"
    # The report offers no caller-selected MR; an injected parameter cannot widen scope.
    assert report(api, other, mrId=mr["id"])["mrId"] == second["id"]
    assert api.get("/api/v1/mr/sales-achievement", headers=headers).status_code == 403


def test_history_database_guards_and_successor_readiness(client):
    from app.api.v1.system import readiness
    from fastapi import HTTPException
    api, db, _ = client
    headers, _, mr, _, _ = setup(api, db)
    target = add(api, headers, mr)
    values = body(mr, q1=dict(sales="1", returns="0"))
    assert save(api, headers, target, values).status_code == 200
    for sql in ("UPDATE sales_achievement_history SET q1_sales=2",
                "DELETE FROM sales_achievement_history",
                "TRUNCATE sales_achievement_history",
                'UPDATE sales_targets SET "startYear"=2026,"endYear"=2027'):
        with pytest.raises(DBAPIError):
            with db.begin_nested():
                db.execute(text(sql))
    for amount in ("1.001", "-1", "'NaN'", "'Infinity'", "1000000000000"):
        with pytest.raises(IntegrityError):
            with db.begin_nested():
                db.execute(text(f"""INSERT INTO sales_achievement_history
                    (mr_id,start_year,version,request_id,q1_sales,q1_returns,actor_id,recorded_at)
                    SELECT mr_id,start_year,version+1,:request,{amount},0,actor_id,now()
                    FROM sales_achievement_history LIMIT 1"""), dict(request=str(uuid.uuid4())))
    readiness(db)
    for statement in ("ALTER TABLE sales_achievement_history RENAME COLUMN q1_sales TO unavailable",
                      "ALTER TABLE free_kit_use RENAME TO unavailable",
                      "ALTER TABLE settlement_credit_notes RENAME TO unavailable"):
        with db.begin_nested() as nested:
            db.execute(text(statement))
            with pytest.raises(HTTPException) as error:
                readiness(db)
            assert error.value.status_code == 503
            nested.rollback()


@pytest.mark.parametrize("grants,can_read,can_edit", [
    ([], False, False), (["sales_target.view"], True, False),
    (["sales_target.edit"], True, True),
])
def test_history_existing_staff_permissions(client, grants, can_read, can_edit):
    from test_zone_permissions import staff_login, bearer
    from test_staff import BODY, seed_designation
    api, db, _ = client
    headers, actor, mr, _, _ = setup(api, db)
    target = add(api, headers, mr)
    designation = seed_designation(db, actor.id)
    role = api.post("/api/v1/admin/roles", headers=headers, json={"name": "History reader", "description": ""}).json()
    if grants:
        updated = api.post(f"/api/v1/admin/roles/{role['id']}/permissions", headers=headers,
                           json=dict(permissions=grants, expected_version=role["version"]))
        assert updated.status_code == 200, updated.text
    # Seed a synthetic existing staff identity. Staff creation/renumbering is a
    # separate workflow; this test exercises real login + history authorization.
    from app.db.models import User
    from app.db.staff_models import StaffProfile
    from app.core.config import get_settings
    from app.core.security import hash_password, utcnow
    from app.schemas.staff import StaffFields
    from app.services.staff import assign, assign_role
    from app.services.staff_crypto import StaffCrypto
    from app.services.staff_account_numbers import allocate
    from app.services.staff_identifiers import save_identifiers
    user = User(id=uuid.uuid4(), username=allocate(db), password_hash=hash_password(PASSWORD), system_role=None)
    db.add(user)
    db.flush()
    staff = StaffProfile(id=uuid.uuid4(), user_id=user.id, version=1,
                         created_by=actor.id, updated_by=actor.id, created_at=utcnow(), updated_at=utcnow(),
                         workspace_login_enabled=True)
    crypto = StaffCrypto(get_settings())
    values = StaffFields(**{**BODY, "designation_id": designation, "custom_role_id": role["id"]})
    assign_role(db, staff, uuid.UUID(role["id"]))
    assign(staff, values, crypto)
    db.add(staff)
    with db.no_autoflush:
        save_identifiers(db, staff, str(values.email), values.employeeCode, crypto)
    db.commit()
    restricted = bearer(staff_login(api, {"email": BODY["email"]}, PASSWORD))
    assert api.get(f"{BASE}/{target['id']}/history", headers=restricted).status_code == (200 if can_read else 403)
    response = save(api, restricted, target, body(mr, q1=dict(sales="0", returns="1.01")))
    assert response.status_code == (200 if can_edit else 403), response.text
    if can_edit:
        assert response.json()["updatedBy"]
        assert db.scalar(select(History)).actor_id == user.id
        from app.db.models import AuthSession
        from app.services.auth import identity_from_token
        identity = identity_from_token(db, restricted["Authorization"][7:], get_settings())
        session = db.get(AuthSession, identity.session_id)
        session.status, session.revoked_at = "REVOKED", utcnow()
        db.commit()
        assert save(api, restricted, target, body(mr, version=1)).status_code == 401
        assert db.scalar(select(func.count()).select_from(History)) == 1
