"""Admin approval of doctor-entered symptoms (disposable PostgreSQL only).

Run: sh scripts/test-api-foundation.sh tests/test_custom_symptom_review.py
"""
import uuid

from sqlalchemy import select, text

from app.db.episode_models import CustomSymptomDecision, Symptom
from app.db.models import AuditEvent
from test_api import client  # noqa: F401
from test_doctor_reset_link import (INITIAL_PASSWORD, _complete_doctor_invitation,  # noqa: F401
                                    _create_mr_and_doctor, _doctor_login, configured)
from test_doctors import add as add_doctor, fields as doctor_fields
from test_patients import add as add_patient, fields as patient_fields, seed_patient_language
from test_staff import admin_headers

MASTER = "/api/v1/admin/symptoms"
WAITING = MASTER + "/waiting"
DOCTOR = "/api/v1/doctor/episodes"


def test_doctor_symptoms_wait_for_admin_decision(configured):
    api, db, _settings, outbox = configured
    admin, actor = admin_headers(api, db)
    mr, _password, first = _create_mr_and_doctor(api, db, admin, actor, email="first.doctor@example.com")
    seed_patient_language(db, actor.id)
    second = add_doctor(api, admin, doctor_fields(
        mr, name="Dr Second", email="second.doctor@example.com", phone="9000000002",
        contactRequirement="required", registrationNumber="REG-SECOND",
        zoneId=first["zoneId"], hqId=first["hqId"], areaId=first["areaId"]))

    def sign_in(doctor, number):
        _complete_doctor_invitation(api, admin, doctor, outbox)
        response = _doctor_login(api, doctor["email"], INITIAL_PASSWORD)
        assert response.status_code == 200, response.text
        headers = {"Authorization": "Bearer " + response.json()["access_token"]}
        patient = add_patient(api, admin, patient_fields(doctor, name=f"Patient {number}", phone=f"900000001{number}"))
        return headers, patient

    one, patient_one = sign_in(first, 1)
    two, patient_two = sign_in(second, 2)

    def episode(headers, patient, *names):
        response = api.post(DOCTOR, headers=headers, json=dict(
            requestId=str(uuid.uuid4()), patientId=patient["id"], date="2026-01-05", severity="Mild",
            symptoms=[dict(masterId=None, name=name) for name in names]))
        assert response.status_code in (200, 201), response.text
        return response.json()

    def choices(headers):
        response = api.get(DOCTOR + "/symptoms", headers=headers, params=dict(limit=25))
        assert response.status_code == 200, response.text
        return {(item["name"], item["isCustom"]) for item in response.json()["items"]}

    def waiting():
        response = api.get(WAITING, headers=admin)
        assert response.status_code == 200, response.text
        assert all(set(item) == {"id", "name"} for item in response.json()["items"])
        return {item["name"]: item["id"] for item in response.json()["items"]}

    def review(name_id, action):
        return api.post(f"{WAITING}/{name_id}/{action}", headers=admin, json={})

    saved = episode(one, patient_one, "Night Cough", "Metallic taste", "Ear popping")
    episode(two, patient_two, "night   cough")
    # Saved rows have no decision: the same as names entered before this change.
    assert db.scalar(select(CustomSymptomDecision.normalized_name).limit(1)) is None
    listed = waiting()
    assert set(listed) == {"Night Cough", "Metallic taste", "Ear popping"}
    assert ("Metallic taste", True) not in choices(two)

    # Approve once for every doctor; repeating it changes nothing.
    for _ in range(2):
        response = review(listed["Night Cough"], "approve")
        assert response.status_code == 200, response.text
    rows = db.scalars(select(Symptom).where(Symptom.normalized_name == "night cough")).all()
    assert [row.status for row in rows] == ["Active"]
    assert ("Night Cough", False) in choices(one) and ("Night Cough", False) in choices(two)
    assert ("night cough", True) not in choices(two)
    assert review(listed["Night Cough"], "decline").status_code == 409

    # Decline keeps it private to its doctor and it does not come back.
    assert review(listed["Metallic taste"], "decline").status_code == 200
    episode(two, patient_two, "METALLIC TASTE")
    assert set(waiting()) == {"Ear popping"}
    assert ("Metallic taste", True) in choices(one)
    assert db.scalar(select(Symptom).where(Symptom.normalized_name == "metallic taste")) is None

    # An Inactive master entry blocks approval and the name stays waiting.
    response = api.post(MASTER, headers=admin, json=dict(
        requestId=str(uuid.uuid4()), name="Ear popping", status="Inactive"))
    assert response.status_code == 201, response.text
    record = response.json()
    response = review(listed["Ear popping"], "approve")
    assert response.status_code == 409 and response.json()["error"]["code"] == "symptom_review_inactive", response.text
    assert set(waiting()) == {"Ear popping"}
    response = api.post(f"{MASTER}/{record['id']}/edit", headers=admin, json=dict(
        name="Ear popping", status="Active", expectedVersion=record["version"]))
    assert response.status_code == 200, response.text
    assert waiting() == {}

    # Doctors cannot review, and saved episodes are unchanged.
    assert api.get(WAITING, headers=one).status_code in (401, 403)
    history = api.get(f"{DOCTOR}/patients/{patient_one['id']}", headers=one).json()["items"]
    assert history[0]["symptoms"] == saved["symptoms"]
    actions = sorted(db.scalars(select(AuditEvent.action).where(AuditEvent.action.like("symptom_custom_%"))))
    assert actions == ["symptom_custom_approve", "symptom_custom_decline"]
    assert db.scalar(text("SELECT count(*) FROM doctor_custom_symptoms")) == 5
