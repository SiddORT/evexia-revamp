"""IRN correction is allowed only while an order has verifiably never shipped.

Run through scripts/test-order-irn.sh (private disposable PostgreSQL only).
Orders, IRN recording/correction, shipment, delivery, return, encryption, retry
journals and audit rows are real. See order_eligibility_support for the narrow
identity and catalogue seams; approval is written with the server's own
record_decision helper rather than the full review/inventory flow.
"""
import uuid
from datetime import timedelta
from types import SimpleNamespace

import pytest
from sqlalchemy import func, select, text
from sqlalchemy.orm import Session

from app.db.courier_models import CourierPartner
from app.db.models import AuditEvent
from app.schemas.order_irn import ImmIRNCorrectionInput, OrderIRNInput
from app.schemas.shipments import ShipmentDelivery, ShipmentDispatch, ShipmentCommand
from app.services import immunotherapy_irn, order_approval, order_irn, shipments
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from order_eligibility_support import SERVICES

# Shipment type, shipment audit resource type.
FAMILIES = dict(immunotherapy=("IT", "it_order"), kits=("Kit", "kit_order"),
                spt=("SPT", "spt_order"), lupin=("Lupin", "lupin_order"))
ORIGINAL, CORRECTED = "IRN-ORIGINAL-001", "IRN-CORRECTED-002"


@pytest.fixture(params=FAMILIES)
def order(request, financial_store, monkeypatch):
    """An approved, never-shipped order of one family with a recorded IRN."""
    store, kind = financial_store, request.param
    monkeypatch.setattr(shipments, "revalidate_identity", lambda db, actor, lock: actor)
    body = store.body(kind)
    # Lets the Immunotherapy correction pass its real response serializer.
    body.financial_snapshot["recipient"] = body.financial_snapshot["doctor"]
    saved = store.place(kind, body)
    order = Order(store, kind, uuid.UUID(saved["id"]))

    def approve(row, snapshot):
        order_approval.record_decision(snapshot, store.admin, "approve", row.version + 1)
        snapshot["status"] = row.status = "In process"
        row.version += 1

    order.edit(approve)
    with Session(store.engine) as db:
        order_irn.record(db, store.admin, order.id, OrderIRNInput(
            expected_version=order.version(), idempotencyKey=uuid.uuid4(), number=ORIGINAL), kind)
    return order


class Order:
    def __init__(self, store, kind, identity):
        self.store, self.kind, self.id = store, kind, identity
        self.service = SERVICES[kind]
        self.shipment_type, self.resource_type = FAMILIES[kind]

    def read(self):
        with Session(self.store.engine) as db, crypto_scope(db) as keys:
            row = db.get(self.service.Order, self.id)
            return SimpleNamespace(
                version=row.version, status=row.status, ciphertext=row.snapshot_ciphertext,
                snapshot=self.service.unseal(keys, "orders", row.id, row.snapshot_ciphertext))

    def version(self):
        return self.read().version

    def edit(self, change):
        """Fixture-only rewrite, including inconsistent historical shapes."""
        with Session(self.store.engine) as db, crypto_scope(db) as keys:
            row = db.get(self.service.Order, self.id)
            snapshot = self.service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            change(row, snapshot)
            row.snapshot_ciphertext = self.service.seal(keys, "orders", row.id, snapshot)
            db.commit()

    def body(self, number=CORRECTED, *, version=None, key=None):
        return ImmIRNCorrectionInput(expected_version=version or self.version(),
                                     idempotencyKey=key or uuid.uuid4(), number=number)

    def correct(self, body=None, *, actor=None):
        with Session(self.store.engine) as db:
            return immunotherapy_irn.correct(db, actor or self.store.admin, self.id,
                                             body or self.body(), self.kind)

    def can_correct(self):
        with Session(self.store.engine) as db, crypto_scope(db) as keys:
            row = db.get(self.service.Order, self.id)
            snapshot = self.service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
            return immunotherapy_irn.can_correct(row, snapshot, self.kind)

    def audits(self, action):
        with Session(self.store.engine) as db:
            return db.scalar(select(func.count()).select_from(AuditEvent).where(
                AuditEvent.resource_id == self.id, AuditEvent.action == action))

    def assert_refused(self, code, body=None, *, actor=None):
        """A refused request leaves the order and its success audit untouched."""
        body = body or self.body()
        before, events = self.read(), self.audits(f"{self.kind}_irn_corrected")
        with pytest.raises(ImmError) as caught:
            self.correct(body, actor=actor)
        assert caught.value.code == code, caught.value.message
        after = self.read()
        assert (after.version, after.status, after.ciphertext) == (
            before.version, before.status, before.ciphertext)
        assert self.audits(f"{self.kind}_irn_corrected") == events

    def fulfil(self, operation):
        """The real shipment service, which writes the retained audit evidence."""
        command = dict(idempotency_key=uuid.uuid4(), expected_version=self.version())
        today = shipments.utcnow().astimezone(shipments.ZoneInfo("Asia/Kolkata")).date()
        with Session(self.store.engine) as db:
            if operation == "ship":
                courier = CourierPartner(name=f"IRN Courier {uuid.uuid4()}", status="active",
                    created_by=self.store.admin.user.id, updated_by=self.store.admin.user.id)
                db.add(courier)
                db.commit()
                body = ShipmentDispatch(**command, courier_id=courier.id, tracking_id="TRACK-1",
                                        expected_delivery_date=today + timedelta(days=2))
            elif operation == "delivery":
                body = ShipmentDelivery(**command, actual_delivery_date=today)
            else:
                body = ShipmentCommand(**command)
            shipments.mutate(db, self.store.admin, self.shipment_type, self.id, body, operation)


def test_correction_before_shipment_keeps_original_attribution_and_history(order):
    assert order.can_correct()
    before = order.read()
    body = order.body()
    result = order.correct(body)
    after = order.read()
    irn, original = after.snapshot["irn"], before.snapshot["irn"]
    assert after.version == before.version + 1 and after.status == "In process"
    assert irn["number"] == CORRECTED
    assert all(irn[key] == original[key] for key in ("recordedAt", "recordedBy", "recordVersion"))
    assert [(c["previousNumber"], c["number"], c["previousVersion"]) for c in irn["corrections"]] == [
        (ORIGINAL, CORRECTED, before.version)]
    assert result["irnCorrection"]["operationId"] == str(body.idempotencyKey)
    assert {k: v for k, v in after.snapshot.items() if k != "irn"} == {
        k: v for k, v in before.snapshot.items() if k != "irn"}
    assert order.audits(f"{order.kind}_irn_corrected") == 1
    # A further correction before shipment remains possible and chains history.
    order.correct(order.body("IRN-CORRECTED-003"))
    assert len(order.read().snapshot["irn"]["corrections"]) == 2


def test_exact_retry_returns_original_receipt_without_writing_again(order):
    body = order.body()
    first = order.correct(body)
    saved = order.read()
    retried = order.correct(body)
    assert retried["irnCorrection"] == first["irnCorrection"]
    assert order.read().ciphertext == saved.ciphertext
    assert order.audits(f"{order.kind}_irn_corrected") == 1

    # A late retry cannot undo a newer correction or a subsequent shipment.
    order.correct(order.body("IRN-CORRECTED-003"))
    order.fulfil("ship")
    shipped = order.read()
    late = order.correct(body)
    assert late["irnCorrection"] == first["irnCorrection"]
    assert late["version"] == shipped.version
    assert order.read().ciphertext == shipped.ciphertext
    assert order.audits(f"{order.kind}_irn_corrected") == 2


def test_retry_key_cannot_be_reused_for_a_different_number(order):
    body = order.body()
    order.correct(body)
    code = "imm_retry" if order.kind == "immunotherapy" else "order_irn_retry"
    order.assert_refused(code, order.body("IRN-OTHER", version=body.expected_version,
                                          key=body.idempotencyKey))


def test_stale_version_is_refused_and_stays_refused_on_retry(order):
    stale = order.body(version=order.version() - 1)
    order.assert_refused("order_irn_stale", stale)
    order.assert_refused("order_irn_stale", stale)
    ahead = order.body(version=order.version() + 1)
    order.assert_refused("order_irn_stale", ahead)
    # The delayed request remains cancelled even once its version would match.
    order.correct()
    assert order.version() == ahead.expected_version
    order.assert_refused("order_irn_stale", ahead)


def test_unchanged_value_is_refused(order):
    order.assert_refused("order_irn_unchanged", order.body(ORIGINAL))
    # Surrounding whitespace is not a change either.
    order.assert_refused("order_irn_unchanged", order.body(f"  {ORIGINAL}\n"))


def staff(*permissions):
    identity = uuid.uuid4()
    return SimpleNamespace(
        user=SimpleNamespace(id=identity, is_active=True, is_protected_system_admin=False),
        mr=None, staff=SimpleNamespace(id=identity, is_active=True), role="staff",
        session_id=None, permissions=["admin.access", *permissions],
        is_protected_system_admin=False)


def test_unauthorized_actors_cannot_correct_or_recover_a_receipt(order):
    actors = [order.store.actor, order.store.other, staff(), staff(f"{order.kind}.view")]
    if order.kind in {"kits", "lupin"}:
        # These two families stay protected Super Admin only.
        actors.append(staff(f"{order.kind}.view", f"{order.kind}.edit"))
    body = order.body()
    for actor in actors:
        order.assert_refused("access_denied", body, actor=actor)
    order.correct(body)
    # Knowing the successful request identity grants nothing.
    for actor in actors:
        order.assert_refused("access_denied", body, actor=actor)


@pytest.mark.parametrize("stages", [
    ("ship",), ("ship", "delivery"), ("ship", "return"), ("ship", "delivery", "return"),
], ids=["shipped", "delivered", "returned", "delivered-returned"])
def test_shipped_and_returned_orders_are_refused(order, stages):
    for operation in stages:
        order.fulfil(operation)
        assert not order.can_correct()
        order.assert_refused("order_irn_ineligible")
    assert order.read().snapshot["irn"]["number"] == ORIGINAL


@pytest.mark.parametrize("retained", ["snapshot-and-audit", "audit-only", "snapshot-only"])
@pytest.mark.parametrize("returned", [False, True], ids=["shipped", "returned"])
def test_reprocessed_order_never_regains_correction(order, retained, returned):
    """An order put back to In process still counts as having shipped."""
    order.fulfil("ship")
    if returned:
        order.fulfil("return")

    def reprocess(row, snapshot):
        snapshot["status"] = row.status = "In process"
        row.version += 1
        if retained == "audit-only":
            for key in ("shipment", "shipmentHistory", "finishedPreparation", "finishedReturn"):
                snapshot.pop(key, None)

    order.edit(reprocess)
    if retained == "snapshot-only":
        # Lose the append-only audit evidence so only the snapshot can veto.
        with Session(order.store.engine) as db:
            db.execute(text("SET LOCAL session_replication_role = 'replica'"))
            db.execute(AuditEvent.__table__.delete().where(
                AuditEvent.resource_id == order.id, AuditEvent.action.like("shipment_%")))
            db.commit()
    assert not order.can_correct()
    order.assert_refused("order_irn_ineligible")


@pytest.mark.parametrize("action", ["shipment_ship", "shipment_delivery", "shipment_delivered", "shipment_return"])
def test_each_successful_shipment_audit_alone_vetoes_correction(order, action):
    """Missing snapshot evidence cannot erase the server's own history."""
    def add(outcome):
        with Session(order.store.engine) as db:
            db.add(AuditEvent(actor_id=order.store.admin.user.id, action=action,
                              resource_type=order.resource_type, resource_id=order.id,
                              outcome=outcome, created_at=shipments.utcnow()))
            db.commit()

    # A refused shipment attempt is not evidence of shipment.
    add("failure")
    assert order.can_correct()
    add("success")
    assert not order.can_correct()
    order.assert_refused("order_irn_ineligible")


def top(**values):
    return lambda row, snapshot: snapshot.update(values)


def row_status(value, *, both=False):
    def change(row, snapshot):
        row.status = value
        if both:
            snapshot["status"] = value
    return change


def drop(key):
    return lambda row, snapshot: snapshot.pop(key)


CONTRADICTIONS = {
    # Even empty or malformed retained fields require manual review.
    **{f"{key}-{label}": top(**{key: value})
       for key in ("shipment", "shipmentHistory", "finishedPreparation", "finishedReturn")
       for label, value in (("null", None), ("empty", {}), ("malformed", "unknown"))},
    **{f"{state.lower()}-without-shipment-record": row_status(state, both=True)
       for state in ("Shipped", "Delivered", "Returned")},
    "row-shipped-snapshot-not": row_status("Shipped"),
    "snapshot-shipped-row-not": top(status="Shipped"),
    "snapshot-status-missing": drop("status"),
    "review-history-missing": drop("reviewHistory"),
    "review-history-empty": top(reviewHistory=[]),
    "approval-missing": drop("approval"),
}


@pytest.mark.parametrize("case", CONTRADICTIONS)
def test_missing_or_contradictory_evidence_is_refused(order, case):
    assert order.can_correct()
    order.edit(CONTRADICTIONS[case])
    assert not order.can_correct()
    order.assert_refused("order_irn_ineligible")


@pytest.mark.parametrize("evidence", [
    {"shippedAt": "2026-10-01T00:00:00+00:00"}, {"deliveredAt": "2026-10-02T00:00:00+00:00"},
    {"actualDeliveryDate": "2026-10-02"}, {"returnedAt": "2026-10-03T00:00:00+00:00"},
    {"status": "Shipped"}, {"status": "Delivered"}, {"status": "Returned"},
], ids=lambda value: "-".join(map(str, value.values())))
def test_nested_retained_shipment_evidence_is_refused(order, evidence):
    if order.kind == "immunotherapy":
        # Immunotherapy snapshots may carry another order's returned-bottle
        # dates, so this veto intentionally applies to the other three only.
        pytest.skip("Nested shipment veto does not apply to Immunotherapy")
    order.edit(top(businessRevisions=[{"saved": evidence}]))
    order.assert_refused("order_irn_ineligible")
