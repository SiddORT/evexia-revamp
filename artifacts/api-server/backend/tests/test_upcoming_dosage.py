"""Focused synthetic API checks for booster visibility, Stop, conversion, and scope."""
import uuid
from datetime import date, datetime, timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import select

from app.db.immunotherapy_models import ImmunotherapyOrder
from app.db.models import AuditEvent, MRProfile, User
from app.services import immunotherapy, upcoming_dosage
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.core.security import utcnow
from test_doctors import add as add_doctor, fields as doctor_fields
from test_mrs import add as add_mr, fields as mr_fields, mr_login, setup as setup_mrs
from test_patients import add as add_patient, fields as patient_fields, seed_patient_language
from test_sessions import PASSWORD, client


def test_booster_calendar_and_dosage_rules():
    assert upcoming_dosage.due_date(date(2026, 8, 31)) == date(2027, 2, 28)
    assert upcoming_dosage.successor("PD") == "B1"
    assert upcoming_dosage.successor("DD") == "B1"
    assert upcoming_dosage.successor("B7") == "B8"
    assert upcoming_dosage.successor("B8") is None
    assert upcoming_dosage.next_dose(["B1", "B1"]) == (True, "B2")
    assert upcoming_dosage.next_dose(["B1", "B2"]) == (True, None)
    assert upcoming_dosage.next_dose(["B8"]) == (False, None)


def _actor(db, mr_id):
    profile = db.get(MRProfile, mr_id)
    user = db.get(User, profile.user_id)
    return SimpleNamespace(
        user=SimpleNamespace(id=user.id, is_active=True, is_protected_system_admin=False),
        mr=SimpleNamespace(id=profile.id, is_active=True), staff=None, role="mr",
        session_id=None, permissions=[], is_protected_system_admin=False,
    )


def _order(db, *, patient, doctor, mr, actor_id, person, physician, mr_name,
           order_date, dosage, delivered=None):
    identity = uuid.uuid4()
    now = utcnow()
    snapshot = {
        "status": "Confirmed", "dosage": dosage, "total": "1.00",
        "paymentStatus": "Unpaid", "patient": person, "doctor": physician,
        "mr": {"name": mr_name, "phone": "9000000099", "dialCountry": "IN"},
        "groups": [{"dosage": dosage, "items": [{"dosage": dosage}]}],
        "shipment": {"actualDeliveryDate": delivered.isoformat() if delivered else None,
                     "shippedAt": None},
    }
    with crypto_scope(db) as keys:
        row = ImmunotherapyOrder(
            id=identity, number=f"IT-TEST-{identity.hex[:12]}", date=order_date,
            patient_id=patient, doctor_id=doctor, mr_id=mr, status="Confirmed",
            version=1, snapshot_ciphertext=immunotherapy.seal(keys, "orders", identity, snapshot),
            created_by=actor_id, updated_by=actor_id, created_at=now, updated_at=now,
        )
        db.add(row)
        db.flush()
    return row


def test_booster_list_stop_reengagement_conversion_and_team_scope(client, monkeypatch):
    api, db, _settings = client
    admin_headers_value, admin, hq, zone = setup_mrs(api, db)

    manager = add_mr(api, admin_headers_value, mr_fields(
        hq, zone, code="BOOST-MGR", username="booster.manager",
        coverageScope="zone"))["record"]
    direct_fields = mr_fields(hq, zone, code="BOOST-DIRECT", username="booster.direct",
                               coverageScope="zone")
    direct_fields["reportingManagerId"] = manager["id"]
    direct = add_mr(api, admin_headers_value, direct_fields)["record"]
    manager_doctor = add_doctor(api, admin_headers_value,
                                doctor_fields(manager, zoneId=zone, registrationNumber="BOOST-MGR-REG"))
    direct_doctor = add_doctor(api, admin_headers_value,
                               doctor_fields(direct, zoneId=zone, registrationNumber="BOOST-DIRECT-REG"))
    seed_patient_language(db, admin.id)
    manager_patient = add_patient(api, admin_headers_value, patient_fields(
        manager_doctor, name="Booster Manager Patient", phone="9000000011"))
    direct_patient = add_patient(api, admin_headers_value, patient_fields(
        direct_doctor, name="Booster Direct Patient", phone="9000000012"))
    manager_profile = db.get(MRProfile, uuid.UUID(manager["id"]))
    direct_profile = db.get(MRProfile, uuid.UUID(direct["id"]))
    manager_actor = _actor(db, manager_profile.id)
    direct_actor = _actor(db, direct_profile.id)
    today = date.today()
    due_soon = date(today.year, today.month, 15)
    if due_soon <= today:
        due_soon = upcoming_dosage.add_calendar_months(due_soon, 1)
    due_overdue = date(2026, 9, 15)
    manager_source = _order(db, patient=uuid.UUID(manager_patient["id"]),
        doctor=uuid.UUID(manager_doctor["id"]), mr=manager_profile.id, actor_id=admin.id,
        person={"name": manager_patient["name"], "phone": manager_patient["phone"],
                "dialCountry": manager_patient["dialCountry"]},
        physician={"name": manager_doctor["name"], "phone": manager_doctor["phone"],
                   "dialCountry": manager_doctor["dialCountry"]},
        mr_name=manager["name"], order_date=due_soon - timedelta(days=200), dosage="PD",
        delivered=upcoming_dosage.add_calendar_months(due_soon, -6))
    direct_source = _order(db, patient=uuid.UUID(direct_patient["id"]),
        doctor=uuid.UUID(direct_doctor["id"]), mr=direct_profile.id, actor_id=admin.id,
        person={"name": direct_patient["name"], "phone": direct_patient["phone"],
                "dialCountry": direct_patient["dialCountry"]},
        physician={"name": direct_doctor["name"], "phone": direct_doctor["phone"],
                   "dialCountry": direct_doctor["dialCountry"]},
        mr_name=direct["name"], order_date=due_overdue - timedelta(days=200), dosage="DD",
        delivered=upcoming_dosage.add_calendar_months(due_overdue, -6))
    db.commit()

    manager_login = mr_login(api, manager["userId"], PASSWORD)
    direct_login = mr_login(api, direct["userId"], PASSWORD)
    assert manager_login.status_code == direct_login.status_code == 200
    manager_headers = {"Authorization": f"Bearer {manager_login.json()['access_token']}"}
    direct_headers = {"Authorization": f"Bearer {direct_login.json()['access_token']}"}

    listed = api.get("/api/v1/mr/booster-notifications", headers=manager_headers)
    assert listed.status_code == 200, listed.text
    rows = {row["patientId"]: row for row in listed.json()["items"]}
    assert listed.json()["total"] == 2
    assert rows[str(manager_source.patient_id)]["canStop"] is True
    assert rows[str(manager_source.patient_id)]["nextDosage"] == "B1"
    assert rows[str(direct_source.patient_id)]["canStop"] is False
    assert rows[str(direct_source.patient_id)]["patient"]["phone"] == ""
    assert rows[str(direct_source.patient_id)]["doctor"]["phone"] == ""
    assert rows[str(direct_source.patient_id)]["dueDate"] == due_overdue.isoformat()
    filtered_initial = api.get("/api/v1/admin/reports/upcoming-dosage",
        headers=admin_headers_value, params=[("mr_id", manager["id"]), ("mr_id", direct["id"])])
    assert filtered_initial.status_code == 200, filtered_initial.text
    assert filtered_initial.json()["total"] == 2

    outside = api.get("/api/v1/mr/booster-notifications",
                      headers=manager_headers, params={"mr_id": str(uuid.uuid4())})
    assert outside.status_code == 403
    nonmanager = api.get("/api/v1/mr/booster-notifications/conversions", headers=direct_headers)
    assert nonmanager.status_code == 403
    manager_conversion = api.get("/api/v1/mr/booster-notifications/conversions", headers=manager_headers)
    assert manager_conversion.status_code == 200, manager_conversion.text
    team_report = api.get("/api/v1/mr/booster-notifications/conversions/drilldown",
        headers=manager_headers, params={"month": due_overdue.strftime("%Y-%m"),
            "mr_id": direct["id"], "metric": "due"})
    assert team_report.status_code == 200, team_report.text

    unauthorized_stop = api.post(
        f"/api/v1/mr/booster-notifications/{direct_patient['id']}/stop",
        headers=manager_headers, json={"source_order_id": str(direct_source.id)})
    assert unauthorized_stop.status_code == 404
    stopped = api.post(
        f"/api/v1/mr/booster-notifications/{manager_patient['id']}/stop",
        headers=manager_headers, json={"source_order_id": str(manager_source.id)})
    assert stopped.status_code == 200, stopped.text
    assert api.get("/api/v1/mr/booster-notifications", headers=manager_headers).json()["total"] == 1

    stop_event = db.scalar(select(AuditEvent).where(
        AuditEvent.action == upcoming_dosage.STOP_ACTION,
        AuditEvent.resource_id == manager_source.id,
    ).order_by(AuditEvent.created_at.desc(), AuditEvent.id.desc()))
    stopped_at = stop_event.created_at

    class FutureDateTime(datetime):
        @classmethod
        def now(cls, tz=None):
            future = upcoming_dosage.add_calendar_months(stopped_at, 3) + timedelta(seconds=1)
            return future.astimezone(tz) if tz else future.replace(tzinfo=None)

    with monkeypatch.context() as patch:
        patch.setattr(upcoming_dosage, "datetime", FutureDateTime)
        reengagement = api.get("/api/v1/mr/booster-notifications",
            headers=manager_headers, params={"category": "reengagement"})
        assert reengagement.status_code == 200, reengagement.text
        reengagement_rows = reengagement.json()["items"]
        assert any(row["patientId"] == str(manager_source.patient_id)
                   and row["state"] == "reengagement_due" for row in reengagement_rows)
        active = api.get("/api/v1/mr/booster-notifications", headers=manager_headers)
        assert all(row["patientId"] != str(manager_source.patient_id) for row in active.json()["items"])

    # A submitted later booster order ends Stop history. It is converted before
    # the due month ends; if that order becomes Rejected, the old booster returns.
    manager_conversion = _order(db, patient=uuid.UUID(manager_patient["id"]),
        doctor=uuid.UUID(manager_doctor["id"]), mr=manager_profile.id, actor_id=admin.id,
        person={"name": manager_patient["name"], "phone": manager_patient["phone"],
                "dialCountry": manager_patient["dialCountry"]},
        physician={"name": manager_doctor["name"], "phone": manager_doctor["phone"],
                   "dialCountry": manager_doctor["dialCountry"]},
        mr_name=manager["name"], order_date=date(2026, 10, 30), dosage="B1")
    direct_conversion = _order(db, patient=uuid.UUID(direct_patient["id"]),
        doctor=uuid.UUID(direct_doctor["id"]), mr=direct_profile.id, actor_id=admin.id,
        person={"name": direct_patient["name"], "phone": direct_patient["phone"],
                "dialCountry": direct_patient["dialCountry"]},
        physician={"name": direct_doctor["name"], "phone": direct_doctor["phone"],
                   "dialCountry": direct_doctor["dialCountry"]},
        mr_name=direct["name"], order_date=date(2026, 10, 30), dosage="B1")
    upcoming_dosage.end_stops_for_patient(db, manager_actor, manager_source.patient_id, manager_conversion.updated_at)
    db.commit()
    admin_report = api.get("/api/v1/admin/reports/booster-conversions", headers=admin_headers_value)
    assert admin_report.status_code == 200, admin_report.text
    conversion_rows = {row["mrId"]: row for row in admin_report.json()["items"]}
    converted_manager = conversion_rows[str(manager_profile.id)]
    converted_direct = conversion_rows[str(direct_profile.id)]
    assert converted_manager["mrCode"] == manager["employeeCode"]
    assert converted_direct["mrCode"] == direct["employeeCode"]
    assert converted_manager["due"] == 1 and converted_manager["convertedDueMonth"] == 1
    assert converted_manager["convertedLater"] == 0 and converted_manager["stopped"] == 1
    assert converted_direct["due"] == 1 and converted_direct["convertedLater"] == 1
    assert converted_direct["convertedDueMonth"] == 0

    drill = api.get("/api/v1/admin/reports/booster-conversions/drilldown",
        headers=admin_headers_value, params={"month": due_soon.strftime("%Y-%m"),
            "mr_id": str(manager_profile.id), "metric": "convertedDueMonth"})
    assert drill.status_code == 200, drill.text
    assert drill.json()["items"][0]["conversionOrder"]["id"] == str(manager_conversion.id)
    overall_drill = api.get("/api/v1/admin/reports/booster-conversions/drilldown",
        headers=admin_headers_value, params={"month": due_soon.strftime("%Y-%m"),
            "mr_id": str(manager_profile.id), "metric": "converted"})
    assert overall_drill.status_code == 200 and overall_drill.json()["total"] == 1

    with crypto_scope(db) as keys:
        manager_conversion.status = "Rejected"
        saved = immunotherapy.unseal(keys, "orders", manager_conversion.id,
                                     manager_conversion.snapshot_ciphertext)
        saved["status"] = "Rejected"
        manager_conversion.snapshot_ciphertext = immunotherapy.seal(
            keys, "orders", manager_conversion.id, saved)
        db.add(AuditEvent(actor_id=admin.id, action="immunotherapy_rejected",
            resource_type="immunotherapy_order", resource_id=manager_conversion.id, outcome="success"))
    db.commit()
    returned = api.get("/api/v1/mr/booster-notifications",
                       headers=manager_headers, params={"mr_id": manager["id"]})
    assert returned.status_code == 200, returned.text
    assert any(row["patientId"] == str(manager_source.patient_id) and row["state"] == "open"
               for row in returned.json()["items"])

    # Multi-select Admin filters and export endpoints stay aligned with scope.
    filtered_admin = api.get("/api/v1/admin/reports/upcoming-dosage",
        headers=admin_headers_value, params=[("mr_id", manager["id"]), ("mr_id", direct["id"])])
    assert filtered_admin.status_code == 200, filtered_admin.text
    assert filtered_admin.json()["total"] == 1
    workbook = api.get("/api/v1/admin/reports/booster-conversions/export",
        headers={**admin_headers_value, "X-Download-Initiation": str(uuid.uuid4())},
        params={"format": "xlsx"})
    assert workbook.status_code == 200 and workbook.content[:2] == b"PK"
    pdf = api.get("/api/v1/admin/reports/booster-conversions/export",
        headers={**admin_headers_value, "X-Download-Initiation": str(uuid.uuid4())},
        params={"format": "pdf"})
    assert pdf.status_code == 200 and pdf.content.startswith(b"%PDF")
    manager_workbook = api.get("/api/v1/mr/booster-notifications/conversions/export",
        headers={**manager_headers, "X-Download-Initiation": str(uuid.uuid4())},
        params={"format": "xlsx"})
    assert manager_workbook.status_code == 200 and manager_workbook.content[:2] == b"PK"
    upcoming_export = api.get("/api/v1/admin/reports/upcoming-dosage/export",
        headers={**admin_headers_value, "X-Download-Initiation": str(uuid.uuid4())},
        params=[("mr_id", manager["id"]), ("mr_id", direct["id"]), ("format", "xlsx")])
    assert upcoming_export.status_code == 200 and upcoming_export.content[:2] == b"PK"

    with monkeypatch.context() as patch:
        patch.setattr(upcoming_dosage, "SCAN_LIMIT", 1)
        oversized = api.get("/api/v1/admin/reports/upcoming-dosage",
            headers=admin_headers_value)
        assert oversized.status_code == 422
        assert oversized.json()["error"]["code"] == "dosage_report_scan_limit"

    def unreadable_snapshot(*_args, **_kwargs):
        raise ImmError("Saved order evidence is unavailable.", 503, "dosage_report_evidence")

    with monkeypatch.context() as patch:
        patch.setattr(upcoming_dosage.immunotherapy, "unseal", unreadable_snapshot)
        unavailable = api.get("/api/v1/admin/reports/upcoming-dosage",
            headers=admin_headers_value)
        assert unavailable.status_code == 503
        assert unavailable.json()["error"]["code"] == "dosage_report_evidence"
