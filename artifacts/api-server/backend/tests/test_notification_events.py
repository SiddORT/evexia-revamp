"""Narrow checks for the added notification events, with a fake transport.

Run only against a private disposable PostgreSQL cluster (same guard and
fixtures as the order eligibility checks): export
EVEXIA_ELIGIBILITY_DISPOSABLE=approved-private-fixture and pass this file to
scripts/test-api-foundation.sh. No provider is ever contacted.
"""
import os
import uuid
from datetime import datetime, timedelta
from decimal import Decimal
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import utcnow
from app.db.models import MRProfile
from app.db.mr_models import MRDirectory
from app.db.order_notification_models import (
    OrderEvent as Event, OrderDelivery as Delivery, OrderEventTemplate as Template)
from app.services import (
    order_notification_transport as transport, order_notification_worker as worker,
    notification_reminders as reminders, notification_events, recovery_mail, auth,
    settlements, kits, order_eligibility)
from app.services.directory_runtime import crypto_scope
from app.services.notification_events import IST
from order_eligibility_support import TODAY, financial_seed, financial_store  # noqa: F401

pytestmark = pytest.mark.skipif(
    os.environ.get("EVEXIA_ELIGIBILITY_DISPOSABLE") != "approved-private-fixture",
    reason="needs the private disposable PostgreSQL fixture")


def rows(db, event, **where):
    query = select(Delivery, Event).join(Event, Event.id == Delivery.event_id).where(Event.event == event)
    for key, value in where.items():
        query = query.where(getattr(Delivery, key) == value)
    return db.execute(query).all()


def outcomes(db, event):
    return sorted((d.recipient_type, d.channel, d.status, d.category) for d, _ in rows(db, event))


@pytest.fixture
def sent(monkeypatch):
    """A configured Email sender whose handoffs are only recorded."""
    messages = []
    config = SimpleNamespace(id=uuid.uuid4(), version=1)
    real = transport.configuration

    def configuration(db, settings, channel):
        if channel == "email":
            return config, SimpleNamespace(sender_name="EVEXIA")
        return real(db, settings, channel)
    monkeypatch.setattr(transport, "configuration", configuration)
    monkeypatch.setattr(recovery_mail, "send_smtp",
                        lambda _t, recipient, rendered, **_k: messages.append((recipient, rendered)))
    return messages


def enable(db, key, channel="email", value=True):
    row = db.scalar(select(Template).where(Template.event_key == key, Template.channel == channel))
    row.enabled, row.version = value, row.version + 1
    db.commit()


def give_mailboxes(store):
    """Fixture contacts are phone-only; add synthetic mailboxes."""
    from app.db.models import User
    from app.db.patient_models import PatientDirectory
    with Session(store.engine) as db, crypto_scope(db):
        # The MR directory mirrors its login mailbox.
        db.get(User, store.actor.user.id).email = "mr.notify@example.com"
        db.get(MRDirectory, store.actor.mr.id).email = "mr.notify@example.com"
        db.get(PatientDirectory, store.patients[0]).email = "patient.notify@example.com"
        db.commit()


def drain():
    for _ in range(200):
        worker.process_one()


def test_seeded_messages_start_off_and_existing_stay_on(financial_store):
    with Session(financial_store.engine) as db:
        added = db.scalars(select(Template).where(Template.event_key.like("%.%"))).all()
        assert len(added) == 106 and not any(row.enabled for row in added)
        assert all(row.enabled for row in db.scalars(select(Template).where(
            Template.event_key.like("order\\_%"), Template.event_key.not_like("%.%"))))
        from app.services import order_event_templates
        from app.schemas.order_notifications import (
            OrderNotificationTemplatePage, OrderNotificationTemplateInput)
        original = order_event_templates.authorize
        order_event_templates.authorize = lambda *a, **k: None
        try:
            page = order_event_templates.listing(db, None, get_settings())
        finally:
            order_event_templates.authorize = original
        OrderNotificationTemplatePage.model_validate(page)
        by_key = {(r["eventKey"], r["channel"]): r for r in page["items"]}
        assert by_key[("po_placed.vendor", "sms")]["blockers"] == [
            "template_disabled", "dlt_template_required", "sms_provider_required"]
        assert by_key[("po_placed.vendor", "waba")]["blockers"] == [
            "template_disabled", "template_approval_metadata_required", "configuration_required"]
        # Every seeded message passes the same validation an edit would.
        for row in added:
            OrderNotificationTemplateInput.model_validate(dict(
                channel=row.channel, eventKey=row.event_key, name=row.name, enabled=False,
                subject=row.subject, html=row.html, text=row.text, parameters=row.parameters))


def test_staff_entered_order_reaches_mr_once_and_blocked_rows_never_send(financial_store, sent):
    store = financial_store
    give_mailboxes(store)
    first = store.place("kits", actor=store.admin)
    with Session(store.engine) as db:
        placed = [r for r in outcomes(db, "order_placed") if r[1] == "email"]
        assert {r[0] for r in placed} == {"admin", "mr"}
    drain()
    before = len(sent)
    with Session(store.engine) as db:
        enable(db, "order_cancelled.mr")
        row = db.get(kits.Order, uuid.UUID(str(first["id"])))
        with crypto_scope(db) as keys:
            from app.services.order_notifications import emit
            emit(db, keys, "kits", row, "order_cancelled", "cancelled:test")
            emit(db, keys, "kits", row, "order_cancelled", "cancelled:test")
        db.commit()
        assert db.scalar(select(func.count()).select_from(Event).where(
            Event.event == "order_cancelled", Event.order_id == row.id)) == 1
        results = outcomes(db, "order_cancelled")
        assert ("admin", "email", "blocked", "template_disabled") in results
        assert ("mr", "sms", "blocked", "template_disabled") in results
        pending = [r for r in results if r[2] == "pending"]
        assert pending == [("mr", "email", "pending", None)], results
        # Activating later never revives the blocked Super Admin copy.
        enable(db, "order_cancelled.admin")
    drain()
    cancelled = [m for m in sent[before:] if "cancelled" in m[1].text]
    assert len(cancelled) == 1 and "Kits & Consumables order" in cancelled[0][1].text


def test_shipped_parties_get_courier_without_amounts(financial_store, sent):
    store = financial_store
    give_mailboxes(store)
    order = store.place("kits")
    with Session(store.engine) as db:
        enable(db, "order_shipped.doctor")
        enable(db, "order_shipped.patient")
    store.rewrite("kits", order["id"], shipment=dict(courierName="Blue Courier", trackingId="TRK-9"))
    with Session(store.engine) as db:
        row = db.get(kits.Order, uuid.UUID(str(order["id"])))
        with crypto_scope(db) as keys:
            from app.services.order_notifications import emit
            emit(db, keys, "kits", row, "order_shipped", "ship:test")
        db.commit()
        assert {d.recipient_type for d, _ in rows(db, "order_shipped", channel="email")} == {
            "admin", "mr", "doctor", "patient"}
    before = len(sent)
    drain()
    parties = [m for m in sent[before:] if "Blue Courier" in m[1].text]
    assert len(parties) == 2
    for _, rendered in parties:
        assert "TRK-9" in rendered.text and "INR" not in rendered.text and "Kits" not in rendered.text


def test_payment_verified_credit_and_parking_hooks(financial_store):
    store = financial_store
    order = store.place("kits")
    with Session(store.engine) as db:
        row = db.get(kits.Order, uuid.UUID(str(order["id"])))
        row.status = "In process"
        db.commit()
    store.rewrite("kits", order["id"], status="In process")
    store.payment("kits", dict(id=order["id"], version=order["version"]), "10.00")
    from app.db.settlement_models import SettlementEntry
    with Session(store.engine) as db:
        entry = db.scalar(select(SettlementEntry.id))
    for _ in range(2):
        with Session(store.engine) as db:
            settlements.verify(db, store.admin, entry)
    with Session(store.engine) as db:
        assert {d.recipient_type for d, _ in rows(db, "payment_verified")} == {"mr"}
        assert len(rows(db, "payment_verified")) == 3


def test_reminders_once_on_their_own_day(financial_store):
    store = financial_store
    booster = store.place("immunotherapy")
    with Session(store.engine) as db:  # The MR placement rule is unchanged.
        assert {(d.recipient_type, d.channel) for d, e in rows(db, "order_placed")
                if e.kind == "immunotherapy"} == {("admin", "email")}
    store.settings(limit="0.00", days=10)
    order = store.place("spt", store.body("spt", order_date=TODAY - timedelta(days=30)))
    store.settings(limit="0.00", days=10)
    with Session(store.engine) as db:
        row = db.get(order_eligibility_source("spt").Order, uuid.UUID(str(order["id"])))
        row.status, row.date = "In process", TODAY - timedelta(days=10)
        db.commit()
    store.rewrite("spt", order["id"], status="In process")
    for today in (TODAY + timedelta(days=1), TODAY, TODAY):
        with Session(store.engine) as db, crypto_scope(db):
            reminders.payments(db, today)
    with Session(store.engine) as db:
        overdue = rows(db, "payment_overdue")
        assert sorted(d.channel for d, _ in overdue) == ["email", "sms", "waba"]
        assert {d.status for d, _ in overdue} == {"blocked"}
        with crypto_scope(db) as keys:
            assert reminders.no_longer_due(db, keys, overdue[0][1]) is None

    from app.services import immunotherapy
    from app.services.upcoming_dosage import add_calendar_months
    wanted = TODAY + timedelta(days=7)
    delivered = add_calendar_months(wanted, -6)
    store.rewrite("immunotherapy", booster["id"], status="Delivered", dosage="PD",
                  shipment=dict(actualDeliveryDate=delivered.isoformat()))
    for today in (TODAY - timedelta(days=1), TODAY, TODAY):
        with Session(store.engine) as db, crypto_scope(db):
            assert reminders.boosters(db, today)
    with Session(store.engine) as db:
        found = rows(db, "booster_due")
        assert {d.recipient_type for d, _ in found} == {"mr", "doctor", "patient"}
        assert len(found) == 9 and len({e.id for _, e in found}) == 1


def order_eligibility_source(kind):
    from order_eligibility_support import SERVICES
    return SERVICES[kind]


def test_appointment_reminder_and_cancellation_of_it(financial_store, sent):
    from app.db.allergy_schedule_models import AllergyAppointment
    from app.services.allergy_schedule_contract import AppointmentCrypto
    store = financial_store
    with Session(store.engine) as db:
        for key in ("doctor", "mr", "patient"):
            enable(db, f"allergy_test_reminder.{key}")
        mr_user = store.actor.user.id
        row = AllergyAppointment(
            id=uuid.uuid4(), request_id=uuid.uuid4(), doctor_id=store.doctor,
            patient_id=store.patients[0], mr_id=store.actor.mr.id, doctor_user_id=store.admin.user.id,
            mr_user_id=mr_user, scheduled_at=utcnow() + timedelta(hours=20), status="confirmed",
            version=2, created_by=store.admin.user.id, created_at=utcnow(), confirmed_by=mr_user,
            confirmed_at=utcnow())
        row.payload_ciphertext = AppointmentCrypto(get_settings()).seal(row.id, dict(
            patient_name="Patient", doctor_name="Doctor", mr_name="MR", venue="Clinic",
            doctor_email="", mr_email="", request_doctor=str(store.doctor)))
        db.add(row)
        db.commit()
    for _ in range(2):
        with Session(store.engine) as db, crypto_scope(db):
            db.commit()
            reminders.appointments(db)
    with Session(store.engine) as db:
        found = rows(db, "allergy_test_reminder")
        assert len(found) == 9 and len({e.id for _, e in found}) == 1
        assert [d for d, _ in found if d.status == "pending"]
    before = len(sent)
    drain()
    assert len(sent) > before
    assert all("allergy test" in m[1].text for m in sent[before:])


def test_account_events_commit_with_the_action_and_skip_on_rollback(financial_store):
    from test_api import PASSWORD, create_user
    store = financial_store
    with Session(store.engine) as db:
        user, _ = create_user(db, "notify.mr@example.com")
        for _ in range(2):
            identity, _token = auth.login(db, "notify.mr", PASSWORD, get_settings(), False, "r", "ip")
        assert {d.user_id for d, _ in rows(db, "session_replaced")} == {user.id}
        assert len(rows(db, "session_replaced")) == 3
        auth.change_password(db, identity, PASSWORD, PASSWORD + " changed", "r")
        assert len(rows(db, "password_changed")) == 3
        notification_events.account(db, user.id, "account_disabled", "disabled:rolled-back")
        db.scalar(select(func.count()).select_from(Event))
        db.rollback()
        db.commit()
        assert not rows(db, "account_disabled")


def test_a_recording_failure_never_stops_the_business_action(financial_store, monkeypatch):
    store = financial_store

    def broken(*_a, **_k):
        raise RuntimeError("synthetic")
    monkeypatch.setattr(transport, "readiness", broken)
    order = store.place("kits")
    with Session(store.engine) as db:
        assert db.get(kits.Order, uuid.UUID(str(order["id"])))
        assert not db.scalar(select(Event.id).where(Event.order_id == uuid.UUID(str(order["id"]))))


def test_contact_recipients(financial_store):
    """Patient assignment came from real enrolment in the shared fixture."""
    store = financial_store
    with Session(store.engine) as db:
        assert {(d.recipient_type, d.status) for d, _ in rows(db, "patient_assigned")} == {
            ("doctor", "blocked")}
        from app.db.doctor_models import DoctorDirectory
        with crypto_scope(db):
            notification_events.doctor_moved(db, store.doctor, store.actor.mr.id, store.other.mr.id,
                                             uuid.uuid4())
        db.commit()
        assert {d.recipient_type for d, _ in rows(db, "doctor_moved")} == {
            "new_mr", "previous_mr", "doctor"}
        event = rows(db, "patient_assigned")[0][1]
        with crypto_scope(db):
            doctor = db.get(DoctorDirectory, store.doctor)
            if doctor.phone:
                number = transport.contact(db, get_settings(), event, "doctor", doctor.id, None, "sms")
                assert number.startswith("+91")
            with pytest.raises(transport.Blocked):
                transport.contact(db, get_settings(), event, "vendor", uuid.uuid4(), None, "email")


@pytest.fixture
def recording_must_succeed(caplog):
    """Recording is fail-open by design, so a broken hook would otherwise be silent."""
    yield
    assert "could not be recorded" not in caplog.text
    assert not [r for r in caplog.get_records("call") if "could not be recorded" in r.getMessage()]


def test_order_action_hooks(financial_store, monkeypatch, recording_must_succeed):
    from app.db.settlement_models import SettlementEntry  # noqa: F401
    from app.schemas.kits import KitsParkingUpdate
    from app.schemas.order_cancellation import CancellationReviewInput, CancellationInput
    from app.schemas.order_irn import OrderIRNInput
    from app.services import order_cancellation, order_irn, credit_notes
    store = financial_store
    order = store.place("kits")
    identity = uuid.UUID(str(order["id"]))

    def saved():
        with Session(store.engine) as db:
            return db.get(kits.Order, identity).version

    def happened(name):
        with Session(store.engine) as db:
            return {d.recipient_type for d, _ in rows(db, name)}

    store.place("kits", identity=identity, expected=saved())
    assert happened("order_edited") == {"admin", "mr"}
    with Session(store.engine) as db:
        kits.update_parking(db, store.admin, identity, KitsParkingUpdate(
            idempotencyKey=uuid.uuid4(), expected_version=saved(), businessParking="5"))
    assert happened("parking_saved") == {"admin", "mr"}

    with Session(store.engine) as db:
        db.get(kits.Order, identity).status = "In process"
        db.commit()
    store.rewrite("kits", identity, status="In process", approval=dict(
        approvedBy=str(store.admin.user.id), approvedAt=utcnow().isoformat()))
    with Session(store.engine) as db:
        order_irn.record(db, store.admin, identity, OrderIRNInput(
            expected_version=saved(), idempotencyKey=uuid.uuid4(), number="IRN-1"), "kits")
    assert happened("order_irn_saved") == {"admin", "mr"}

    from app.schemas.credit_notes import CreditInput
    monkeypatch.setattr(credit_notes, "saved_invoice", lambda *_: "25-26/1")
    with Session(store.engine) as db:
        note = credit_notes.create(db, store.admin, CreditInput(
            idempotency_key=uuid.uuid4(), kind="Kit", id=identity, expected_version=saved(),
            expected_paid="0.00", expected_credited="0.00", amount="1.00", invoice_reference="25-26/1"))
    assert happened("credit_issued") == {"mr"}
    from app.schemas.credit_notes import CreditRevertInput
    with Session(store.engine) as db:
        credit_notes.revert(db, store.admin, uuid.UUID(str(note["id"])),
                            CreditRevertInput(idempotency_key=uuid.uuid4()))
    assert happened("credit_reversed") == {"mr"}

    other = store.place("kits")
    with Session(store.engine) as db:
        monkeypatch.setattr(order_cancellation, "protect", lambda *_: None)
        review = order_cancellation.review(db, store.admin, "kits", uuid.UUID(str(other["id"])),
                                           CancellationReviewInput(expected_version=other["version"]))
    with Session(store.engine) as db:
        outcome = order_cancellation.mutate(db, store.admin, "kits", uuid.UUID(str(other["id"])),
            CancellationInput(expected_version=other["version"], idempotencyKey=uuid.uuid4(),
                              reviewToken=review["token"]))
    assert outcome["state"] == "committed", outcome
    assert happened("order_cancelled") == {"admin", "mr"}


def test_master_and_account_hooks(financial_store, recording_must_succeed):
    from fastapi.testclient import TestClient
    from app.db.session import get_db
    from app.main import app
    from app.db.doctor_models import DoctorDirectory
    from test_staff import admin_headers, BASE as STAFF, BODY
    from test_vendors import FIELDS
    from test_purchase_orders import save
    store = financial_store
    with Session(store.engine, expire_on_commit=False) as db:
        app.dependency_overrides[get_db] = lambda: db
        try:
            with TestClient(app, base_url="http://testserver") as api:
                headers, _ = admin_headers(api, db)

                def call(path, body, status=200):
                    response = api.post(f"/api/v1/admin/{path}", headers=headers, json=body)
                    assert response.status_code == status, response.text
                    return response.json()

                def happened(name):
                    return {d.recipient_type for d, _ in rows(db, name)}

                vendor = call("vendors", FIELDS, 201)
                location = call("storage-locations", dict(
                    name="Notify Location", address="Main Street", status="active"), 201)
                save(api, headers, dict(poDate="2026-10-15", expectedDate="2026-10-16",
                     vendorId=vendor["id"], locationId=location["id"], placeOfSupplyCode="27",
                     lines=[dict(productId=str(store.allergen), quantity="1", unitPrice="1.00", gst="18.00")],
                     documentContext=dict(templateId="classic", presentation=dict(
                         dateFormat="dd-mmm-yyyy", clock="24", timeZone="Asia/Kolkata",
                         resolvedTimeZone="Asia/Kolkata"))))
                assert happened("po_placed") == {"vendor"}

                staff = call("staff", {**BODY, "employeeCode": ""}, 201)["record"]
                call(f"staff/{staff['id']}/status",
                     dict(expected_version=staff["version"], status="inactive"))
                assert happened("account_disabled") == {"owner"}

                from test_mrs import fields as mr_fields
                from app.db.models import MRProfile as Profile
                first = db.get(MRDirectory, store.actor.mr.id)
                body = mr_fields(None, str(first.zoneId), coverageScope="zone", name="Second MR",
                                 code="MR-77", username="second.mr")
                body.update(phone="9000000077", designation_id=str(first.designation_id),
                            initialPassword="Synthetic-pass-12345")
                second = call("mrs", body, 201)["record"]
                doctor = db.get(DoctorDirectory, store.doctor2)
                call("doctors/bulk", dict(operation="shift", mrId=second["id"],
                     reason="Synthetic territory change",
                     selected=[dict(id=str(store.doctor2), expected_version=doctor.version)]))
                assert happened("doctor_moved") >= {"new_mr", "previous_mr", "doctor"}

                before = len(rows(db, "password_changed"))
                mr = api.get(f"/api/v1/admin/mrs/{second['id']}", headers=headers)
                assert mr.status_code == 200, mr.text
                call(f"mrs/{second['id']}/reset", dict(expected_version=mr.json()["version"]))
                assert len(rows(db, "password_changed")) > before
                current = api.get(f"/api/v1/admin/mrs/{second['id']}", headers=headers)
                assert current.status_code == 200, current.text
                before = len(rows(db, "account_disabled"))
                call(f"mrs/{second['id']}/status",
                     dict(expected_version=current.json()["version"], status="inactive"))
                assert len(rows(db, "account_disabled")) > before
        finally:
            app.dependency_overrides.clear()


def test_appointment_hooks(financial_store, monkeypatch, recording_must_succeed):
    from app.db.doctor_models import DoctorDirectory
    from app.db.models import User
    from app.schemas.allergy_schedules import Booking, Confirmation
    from app.services import allergy_schedules as schedules
    store = financial_store
    actors = {}

    def authorize(db, actor, **_):
        return actors[actor]
    monkeypatch.setattr(schedules, "authorize", authorize)
    with Session(store.engine) as db, crypto_scope(db):
        doctor_user = db.get(User, store.admin.user.id)
        doctor = SimpleNamespace(id=store.doctor)
        actors["doctor"] = SimpleNamespace(role="doctor", doctor=doctor, session_id=None,
                                           user=SimpleNamespace(id=doctor_user.id, email="d@example.com"))
        actors["mr"] = SimpleNamespace(role="mr", mr=store.actor.mr, session_id=None,
                                       user=SimpleNamespace(id=store.actor.user.id))
    for decide, event in ((schedules.confirm, "allergy_test_confirmed"),
                          (schedules.reject, "allergy_test_rejected")):
        with Session(store.engine) as db, crypto_scope(db):
            booking, _ = schedules.create(db, "doctor", Booking(
                request_id=uuid.uuid4(), patient_id=store.patients[0], mr_id=store.actor.mr.id,
                scheduled_at=(datetime.now(IST) + timedelta(days=3)).replace(second=0, microsecond=0)))
        with Session(store.engine) as db, crypto_scope(db):
            decide(db, "mr", booking["id"], Confirmation(expected_version=1))
        with Session(store.engine) as db:
            assert {d.recipient_type for d, _ in rows(db, event)} == {"doctor"}
            channels = {d.channel for d, _ in rows(db, event)}
            assert channels == ({"sms", "waba"} if event.endswith("confirmed") else {"email", "sms", "waba"})
    with Session(store.engine) as db:
        assert {(d.recipient_type, d.channel) for d, _ in rows(db, "allergy_test_scheduled")} == {
            ("mr", "sms"), ("mr", "waba")}
