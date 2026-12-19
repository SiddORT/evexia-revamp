"""MR financial policy against real committed PostgreSQL facts.

Run only through scripts/test-order-eligibility.sh after separate approval.
See order_eligibility_support for the deliberately narrow fixture seams.
"""
import copy
import uuid
from contextlib import contextmanager
from datetime import timedelta
from decimal import Decimal

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.db.settlement_models import SettlementBatch, SettlementEntry
from app.schemas.order_approval import OrderApproval
from app.services import mr_orders, order_approval, order_eligibility, settlements
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from order_eligibility_support import SERVICES, TODAY

CASH_SERVICES = ("immunotherapy", "kits", "spt")
DEFERRED_SERVICES = ("kits", "spt", "lupin")
APPROVED_STAGES = ("In process", "Shipped", "Delivered", "Returned", "Approved")


@contextmanager
def denied(code):
    with pytest.raises(ImmError) as caught:
        yield caught
    assert caught.value.code == code
    assert caught.value.status in (403, 404, 409, 422)


def test_exact_amount_boundary_and_failed_write_leaves_no_order(financial_store):
    store = financial_store
    first = store.place("immunotherapy", store.body("immunotherapy", "60.00"))
    # Unapproved Confirmed order does not inflate existing MR exposure.
    unapproved = store.evaluate("immunotherapy", store.body("immunotherapy", "100.00"))
    assert unapproved["eligible"] and unapproved["outstanding"] == "0.00"
    # Once Admin approves the order (In process), it counts toward MR Payment Limit.
    store.rewrite("immunotherapy", first["id"], status="In process")
    result = store.evaluate("immunotherapy", store.body("immunotherapy", "40.00"))
    assert result["eligible"] and result["outstanding"] == "60.00"
    body = store.body("immunotherapy", "40.01")
    before = store.counts()
    with denied("mr_payment_limit"):
        store.place("immunotherapy", body)
    assert store.counts() == before
    store.place("immunotherapy", store.body("immunotherapy", "40.00"))
    assert sum(store.counts().values()) == 2


@pytest.mark.parametrize("kind", CASH_SERVICES)
def test_replacement_subtracts_old_order_and_committed_receipts_once(financial_store, kind):
    store = financial_store
    body = store.body(kind, "80.00")
    saved = store.place(kind, body)
    identity = uuid.UUID(saved["id"])
    # Commit a real receipt, then retain it as historical evidence when the
    # saved order becomes editable again. No legacy Paid flag becomes money.
    store.rewrite(kind, identity, status="In process")
    store.payment(kind, saved, "30.00")
    store.rewrite(kind, identity, status=body.status)
    replacement = copy.deepcopy(body)
    replacement.financial_snapshot.update(total="100.00", totalMinor=10000)
    if kind == "kits":
        priced = store.body(kind, "100.00")
        replacement.financial_snapshot["pricing"] = priced.financial_snapshot["pricing"]
    if kind == "immunotherapy":
        # Keep the protected clinical basis unchanged; its total is the exact
        # resolved total at this test seam, not a legacy composition correction.
        replacement.financial_snapshot["pricingBasis"] = "allergen_rates"
        result = store.evaluate(kind, replacement, identity=identity)
        assert result["eligible"] and result["outstanding"] == "0.00"
    changed = store.place(kind, replacement, identity=identity, expected=saved["version"])
    assert changed["id"] == saved["id"] and changed["version"] == saved["version"] + 1
    assert store.counts()[kind] == 1
    # Replacement below already committed payment must fail, not create credit.
    below = store.body(kind, "20.00")
    if kind == "immunotherapy":
        below.financial_snapshot["pricingBasis"] = "allergen_rates"
    with denied("settlement_inconsistent_balance"):
        store.place(kind, below, identity=identity, expected=changed["version"])
    assert store.counts()[kind] == 1


@pytest.mark.parametrize("kind", SERVICES)
def test_committed_replay_precedes_changed_credit_days_and_missing_totals(financial_store, kind):
    store = financial_store
    body, key = store.body(kind, "50.00"), uuid.uuid4()
    saved = store.place(kind, body, key=key)
    store.settings("1.00", 1)
    # New unrelated unpriced Admin-approved history and tighter settings must
    # not turn an already committed request into a rejected attempt or duplicate its write.
    store.place("spt", store.body("spt", "0.00", status="Draft"))
    with Session(store.engine) as db:
        draft_id = db.scalar(select(SERVICES["spt"].Order.id).where(
            SERVICES["spt"].Order.status == "Draft"))
    store.rewrite("spt", draft_id, status="In process", total=None, date=TODAY - timedelta(days=30))
    before = store.counts()
    replay = store.place(kind, body, key=key)
    assert replay["id"] == saved["id"] and replay["version"] == saved["version"]
    assert store.counts() == before
    with denied("mr_eligibility_unavailable"):
        store.place(kind, body)  # A new key does have to recheck eligibility.
    assert store.counts() == before


def test_rejected_correction_resubmission_rechecks_credit_and_replays(financial_store):
    store = financial_store
    body = store.body("immunotherapy", "50.00")
    saved = store.place("immunotherapy", body)
    identity = uuid.UUID(saved["id"])
    store.rewrite("immunotherapy", identity, status="Rejected", correctionSaved=True)
    store.settings("40.00")
    command = OrderApproval(expected_version=saved["version"], idempotencyKey=uuid.uuid4())
    with Session(store.engine) as db, denied("mr_payment_limit"):
        order_approval.resubmit(db, store.actor, identity, command, "immunotherapy")
    with Session(store.engine) as db:
        row = db.get(SERVICES["immunotherapy"].Order, identity)
        assert row.status == "Rejected" and row.version == saved["version"]
        assert db.get(SERVICES["immunotherapy"].Retry, command.idempotencyKey) is None
    # Rejected history does not count as live exposure; adding it back once at
    # equality is permitted, not rejected as old + resubmitted.
    store.settings("50.00")
    with Session(store.engine) as db:
        committed = order_approval.resubmit(db, store.actor, identity, command, "immunotherapy")
    assert committed["status"] == "Confirmed"
    assert committed["version"] == saved["version"] + 1
    store.settings("1.00", 1)
    with Session(store.engine) as db:
        replay = order_approval.resubmit(db, store.actor, identity, command, "immunotherapy")
    assert replay["id"] == committed["id"] and replay["version"] == committed["version"]
    assert store.counts()["immunotherapy"] == 1


@pytest.mark.parametrize("kind", CASH_SERVICES)
@pytest.mark.parametrize("age,paid,eligible", [
    (9, "0.00", True), (10, "0.00", False), (11, "0.00", False),
    (11, "49.99", False), (11, "50.00", True),
])
def test_saved_order_date_not_transaction_date_controls_doctor_aging(
        financial_store, kind, age, paid, eligible):
    store = financial_store
    saved = store.place(kind, store.body(kind, "50.00"))
    store.rewrite(kind, saved["id"], date=TODAY - timedelta(days=age), status="In process")
    if paid != "0.00":
        store.payment(kind, saved, paid)  # Payment date is TODAY, not the order date.
    store.settings("0.00", 10)
    for target in ("immunotherapy", "spt"):
        result = store.evaluate(target, store.body(target, "1.00"))
        assert result["eligible"] is eligible
        assert [r["code"] for r in result["reasons"]] == ([] if eligible else ["mr_doctor_days_limit"])
        if not eligible:
            assert result["reasons"][0]["ageDays"] == age
        other_doctor = store.evaluate(target, store.body(target, "1.00", doctor=store.doctor2))
        assert other_doctor["eligible"]


def test_backdated_proposal_and_saved_replacement_keep_their_own_date(financial_store):
    store = financial_store
    store.settings("0.00", 10)
    body = store.body("immunotherapy", "50.00", order_date=TODAY - timedelta(days=10))
    with denied("mr_doctor_days_limit"):
        store.place("immunotherapy", body)
    body.orderDate = TODAY - timedelta(days=9)
    saved = store.place("immunotherapy", body)
    store.rewrite("immunotherapy", saved["id"], date=TODAY - timedelta(days=10))
    body.orderDate = None
    with denied("mr_doctor_days_limit"):
        store.place("immunotherapy", body, identity=uuid.UUID(saved["id"]), expected=saved["version"])


@pytest.mark.parametrize("limit,days,eligible,reason", [
    ("0.00", 0, True, None),
    ("0.00", 10, False, "mr_doctor_days_limit"),
    ("100.00", 0, False, "mr_payment_limit"),
])
def test_zero_settings_are_independent_and_doctor_master_is_not_a_fallback(
        financial_store, limit, days, eligible, reason):
    store = financial_store
    saved = store.place("spt", store.body("spt", "90.00"))
    store.rewrite("spt", saved["id"], status="In process", date=TODAY - timedelta(days=11))
    store.settings(limit, days)
    from app.db.doctor_models import DoctorDirectory
    with Session(store.engine) as db:
        doctor = db.get(DoctorDirectory, store.doctor)
        doctor.daysLimit, doctor.paymentLimit = 1, Decimal("1.00")
        db.commit()
    # Restrictive Doctor Master values are NOT extra limits or fallback values.
    # Only MR settings apply, including when both MR controls are zero.
    result = store.evaluate("immunotherapy", store.body("immunotherapy", "20.00"))
    assert result["eligible"] is eligible
    assert [r["code"] for r in result["reasons"]] == ([reason] if reason else [])


@pytest.mark.parametrize("kind", SERVICES)
@pytest.mark.parametrize("limit,days", [("100.00", 0), ("0.00", 10)])
def test_unknown_proposed_and_saved_totals_fail_closed_for_either_rule(
        financial_store, kind, limit, days):
    store = financial_store
    store.settings(limit, days)
    if kind == "immunotherapy":
        unknown = store.body(kind, None)
        with denied("mr_eligibility_unavailable"):
            store.place(kind, unknown)
        assert sum(store.counts().values()) == 0
    saved = store.place(kind, store.body(kind, "50.00"))
    changes = {"totalMinor": None} if kind == "immunotherapy" else (
        {"pricing": None} if kind == "kits" else {"total": None})
    # While unapproved (Confirmed/Saved), missing total must NOT block IT or deferred submissions.
    store.rewrite(kind, saved["id"], **changes)
    assert store.evaluate("immunotherapy", store.body("immunotherapy", "1.00"))["eligible"]
    assert store.evaluate("spt", store.body("spt", "1.00"))["eligible"]
    # Once Admin-approved (In process), missing total MUST fail closed rather than guess zero.
    store.rewrite(kind, saved["id"], status="In process", **changes)
    with denied("mr_eligibility_unavailable"):
        store.place("immunotherapy", store.body("immunotherapy", "1.00"))
    if days:
        with denied("mr_eligibility_unavailable"):
            store.place("spt", store.body("spt", "1.00"))
    # Days-only evaluation can ignore a different Doctor's unpriced history;
    # amount-only evaluation must examine the MR's complete exposure.
    if not Decimal(limit):
        assert store.evaluate("immunotherapy", store.body("immunotherapy", "1.00", doctor=store.doctor2))["eligible"]
        assert store.evaluate("spt", store.body("spt", "1.00", doctor=store.doctor2))["eligible"]


@pytest.mark.parametrize("kind", SERVICES)
def test_unknown_totals_are_not_required_when_both_rules_disabled(financial_store, kind):
    store = financial_store
    store.settings("0.00", 0)
    assert store.evaluate(kind, store.body(kind, None))["eligible"]
    assert store.place(kind, store.body(kind, None))["id"]


def test_multiple_patients_do_not_multiply_order_or_receipt_balance(financial_store):
    store = financial_store
    saved = store.place("spt", store.body("spt", "80.00"))
    with Session(store.engine) as db:
        assert db.scalar(select(func.count()).select_from(SERVICES["spt"].Membership)) == 2
    store.rewrite("spt", saved["id"], status="In process")
    key = uuid.uuid4()
    first = store.payment("spt", saved, "30.00", key=key)
    assert store.payment("spt", saved, "30.00", key=key) == first
    result = store.evaluate("immunotherapy", store.body("immunotherapy", "50.00"))
    assert result["eligible"] and result["outstanding"] == "50.00"
    assert not store.evaluate("immunotherapy", store.body("immunotherapy", "50.01"))["eligible"]
    with Session(store.engine) as db:
        assert db.scalar(select(func.count()).select_from(SettlementBatch)) == 1
        assert db.scalar(select(func.count()).select_from(SettlementEntry)) == 1


@pytest.mark.parametrize("kind", SERVICES)
def test_admin_writes_are_not_mr_credit_restricted_but_cannot_post_payments(financial_store, kind):
    store = financial_store
    store.settings("1.00", 1)
    body = store.body(kind, "500.00", order_date=TODAY - timedelta(days=30))
    saved = store.place(kind, body, actor=store.admin)
    assert store.evaluate(kind, body, actor=store.admin)["eligible"]
    store.rewrite(kind, saved["id"], status="In process")
    with denied("access_denied"):
        store.payment(kind, saved, "1.00", actor=store.admin)
    with Session(store.engine) as db:
        assert db.scalar(select(func.count()).select_from(SettlementEntry)) == 0


@pytest.mark.parametrize("kind", CASH_SERVICES)
def test_other_mr_history_and_retry_results_remain_private(financial_store, kind):
    store = financial_store
    key = uuid.uuid4()
    body = store.body(kind, "80.00")
    saved = store.place(kind, body, key=key)
    store.rewrite(kind, saved["id"], status="In process")
    payment_key = uuid.uuid4()
    store.payment(kind, saved, "10.00", key=payment_key)
    # Another MR's history cannot reduce this MR's available limit or be
    # exposed through a direct order ID, order retry or receipt retry.
    own = store.evaluate("immunotherapy", store.body("immunotherapy", "100.00", actor=store.other), actor=store.other)
    assert own["eligible"] and own["outstanding"] == "0.00"
    with Session(store.engine) as db, pytest.raises(ImmError) as missing:
        SERVICES[kind].detail(db, store.other, uuid.UUID(saved["id"]))
    assert missing.value.status == 404
    assert "Saved Doctor" not in missing.value.message and "80.00" not in missing.value.message
    with pytest.raises(ImmError) as retry:
        store.place(kind, body, actor=store.other, key=key)
    assert retry.value.status == 409
    with denied("settlement_not_found"):
        store.payment(kind, saved, "1.00", actor=store.other)
    with Session(store.engine) as db, denied("access_denied"):
        settlements.reconcile(db, store.other, payment_key)
    with denied("access_denied"):
        store.payment(kind, saved, "10.00", key=payment_key, actor=store.other)
    # Unknown foreign evidence must also remain outside eligibility's scan.
    store.rewrite(kind, saved["id"], total=None, totalMinor=None, pricing=None)
    assert store.evaluate("immunotherapy", store.body("immunotherapy", "100.00", actor=store.other),
                          actor=store.other)["eligible"]


def test_eligibility_never_silently_defaults_to_admin_before_authorization(financial_store):
    store = financial_store
    with Session(store.engine) as db, crypto_scope(db) as keys, denied("access_denied"):
        order_eligibility.evaluate(db, keys, "spt", store.body("spt").financial_snapshot)
    with Session(store.engine) as db, denied("mr_order_assignment"):
        mr_orders.authorize(db, store.actor)
        mr_orders.require_assignment(db, store.other.mr.id)


def test_rejected_resubmission_retains_receipts_and_saved_date(financial_store):
    store = financial_store
    saved = store.place("immunotherapy", store.body("immunotherapy", "50.00"))
    identity = uuid.UUID(saved["id"])
    store.rewrite("immunotherapy", identity, status="In process", date=TODAY - timedelta(days=11))
    store.payment("immunotherapy", saved, "30.00")
    store.rewrite("immunotherapy", identity, status="Rejected", correctionSaved=True)
    store.settings("30.00", 10)
    command = OrderApproval(expected_version=saved["version"], idempotencyKey=uuid.uuid4())
    with Session(store.engine) as db, denied("mr_doctor_days_limit"):
        order_approval.resubmit(db, store.actor, identity, command, "immunotherapy")
    # Full payment removes the aged obligation, even when resubmitting an old
    # rejected order. Keep both committed receipts, never count them twice.
    store.rewrite("immunotherapy", identity, status="In process")
    store.payment("immunotherapy", saved, "20.00", paid="30.00")
    store.rewrite("immunotherapy", identity, status="Rejected", correctionSaved=True)
    with Session(store.engine) as db:
        committed = order_approval.resubmit(db, store.actor, identity, command, "immunotherapy")
    assert committed["version"] == saved["version"] + 1
    with Session(store.engine) as db:
        assert db.scalar(select(func.count()).select_from(SettlementEntry)) == 2
    probe = store.evaluate("immunotherapy", store.body("immunotherapy", "30.00"))
    assert probe["eligible"] and probe["outstanding"] == "0.00"


# --- Task 2537 regressions: Admin-approved eligibility scope ---


def test_unapproved_priced_and_unpriced_orders_do_not_block_it_review_or_dashboard(financial_store):
    store = financial_store
    store.settings("100.00", 10)
    old = TODAY - timedelta(days=25)
    # Seed unapproved Confirmed/Saved orders across all four families, including
    # both unpriced pending-pricing orders and aged priced orders over the limit.
    unpriced_kit = store.place("kits", store.body("kits", None))
    store.rewrite("kits", unpriced_kit["id"], date=old)
    unpriced_spt = store.place("spt", store.body("spt", None))
    store.rewrite("spt", unpriced_spt["id"], date=old, pricingState="Pending pricing",
                  patients=[dict(id=str(store.patients[0]), source="master", amount="", name="P0")])
    unpriced_lupin = store.place("lupin", store.body("lupin", None))
    store.rewrite("lupin", unpriced_lupin["id"], date=old, pricingState="Pending pricing", price=None)
    priced_kit = store.place("kits", store.body("kits", "200.00"))
    store.rewrite("kits", priced_kit["id"], date=old)
    priced_spt = store.place("spt", store.body("spt", "200.00"))
    store.rewrite("spt", priced_spt["id"], date=old)
    priced_it = store.place("immunotherapy", store.body("immunotherapy", "90.00"))
    store.rewrite("immunotherapy", priced_it["id"], date=old)

    # Immunotherapy placement and edit remain unblocked with zero existing approved exposure.
    preview = store.evaluate("immunotherapy", store.body("immunotherapy", "80.00"))
    assert preview["eligible"]
    assert preview["outstanding"] == "0.00"
    assert preview["doctorPendingBalance"] == "0.00"
    placed = store.place("immunotherapy", store.body("immunotherapy", "80.00"))
    edit = store.body("immunotherapy", "95.00")
    edit.financial_snapshot["pricingBasis"] = "allergen_rates"
    edited = store.place("immunotherapy", edit, identity=uuid.UUID(placed["id"]), expected=placed["version"])
    assert edited["version"] == placed["version"] + 1

    # Deferred-pricing MR submissions are not blocked by unapproved aged orders.
    for kind in DEFERRED_SERVICES:
        sub = store.evaluate(kind, store.body(kind, None))
        assert sub["eligible"] and sub["doctorPendingBalance"] == "0.00"

    # Admin financial review counts zero existing approved outstanding.
    review = store.review("kits", priced_kit["id"])
    assert review["outstanding"] == "0.00"
    assert review["pendingPricingOrders"] == []

    # MR blocked-doctors dashboard does not block the doctor for unapproved orders.
    dash = store.dashboard()
    assert dash["items"] == [] and dash["total"] == 0 and dash["pendingPricingOrders"] == []


@pytest.mark.parametrize("stage", APPROVED_STAGES)
def test_approved_fulfillment_stages_enforce_payment_limit_days_review_and_dashboard(financial_store, stage):
    store = financial_store
    store.settings("100.00", 10)
    saved = store.place("spt", store.body("spt", "70.00"))
    store.rewrite("spt", saved["id"], status=stage, date=TODAY - timedelta(days=12))

    # Immunotherapy sees 70.00 approved exposure and blocks both amount and doctor days.
    it_over = store.evaluate("immunotherapy", store.body("immunotherapy", "35.00"))
    assert not it_over["eligible"]
    assert it_over["outstanding"] == "70.00"
    assert set(r["code"] for r in it_over["reasons"]) == {"mr_payment_limit", "mr_doctor_days_limit"}
    with denied("mr_payment_limit"):
        store.place("immunotherapy", store.body("immunotherapy", "35.00"))

    # Deferred submission blocks on Doctor Days Limit.
    for kind in DEFERRED_SERVICES:
        sub = store.evaluate(kind, store.body(kind, None))
        assert not sub["eligible"]
        assert [r["code"] for r in sub["reasons"]] == ["mr_doctor_days_limit"]
        assert sub["doctorPendingBalance"] == "70.00"

    # Admin financial review includes the 70.00 approved order in outstanding.
    kit = store.place("kits", store.body("kits", "40.00"), actor=store.admin)
    review = store.review("kits", kit["id"])
    assert review["outstanding"] == "70.00"
    assert review["resultingExposure"] == "110.00"
    assert review["amountLimitState"] == "Exceeded"

    # MR blocked-doctors dashboard lists the doctor as blocked.
    dash = store.dashboard()
    assert dash["total"] == 1
    assert dash["items"][0]["doctorId"] == str(store.doctor)
    assert dash["items"][0]["doctorPendingBalance"] == "70.00"
    assert dash["items"][0]["oldestDoctorUnpaidAgeDays"] == 12


@pytest.mark.parametrize("kind,legacy_status", [("immunotherapy", "Confirmed"), ("spt", "Saved")])
def test_legacy_approved_confirmed_or_saved_snapshots_count_in_eligibility(financial_store, kind, legacy_status):
    store = financial_store
    store.settings("100.00", 10)
    saved = store.place(kind, store.body(kind, "80.00"))
    store.rewrite(kind, saved["id"], status=legacy_status,
                  approval={"by": str(store.admin.user.id), "at": "2026-10-01T00:00:00Z"},
                  date=TODAY - timedelta(days=15))

    preview = store.evaluate("immunotherapy", store.body("immunotherapy", "25.00"))
    assert not preview["eligible"]
    assert preview["outstanding"] == "80.00"
    assert set(r["code"] for r in preview["reasons"]) == {"mr_payment_limit", "mr_doctor_days_limit"}

    sub = store.evaluate("kits", store.body("kits", None))
    assert not sub["eligible"] and [r["code"] for r in sub["reasons"]] == ["mr_doctor_days_limit"]

    kit = store.place("kits", store.body("kits", "10.00"), actor=store.admin)
    assert store.review("kits", kit["id"])["outstanding"] == "80.00"
    assert store.dashboard()["total"] == 1


@pytest.mark.parametrize("stage", APPROVED_STAGES)
def test_approved_order_missing_total_fails_closed_across_all_eligibility_surfaces(financial_store, stage):
    store = financial_store
    store.settings("100.00", 10)
    saved = store.place("spt", store.body("spt", "50.00"))
    store.rewrite("spt", saved["id"], status=stage, total=None, date=TODAY - timedelta(days=12))

    with denied("mr_eligibility_unavailable"):
        store.place("immunotherapy", store.body("immunotherapy", "10.00"))
    with denied("mr_eligibility_unavailable"):
        store.evaluate("kits", store.body("kits", None))
    kit = store.place("kits", store.body("kits", "10.00"), actor=store.admin)
    with denied("mr_eligibility_unavailable"):
        store.review("kits", kit["id"])
    with denied("mr_eligibility_unavailable"):
        store.dashboard()


@pytest.mark.parametrize("excluded_status", ("Draft", "Rejected", "Cancelled"))
def test_excluded_statuses_and_free_kits_remain_excluded_even_with_approval_metadata(
        financial_store, excluded_status):
    store = financial_store
    store.settings("100.00", 10)
    saved = store.place("spt", store.body("spt", "90.00"))
    store.rewrite("spt", saved["id"], status=excluded_status,
                  approval={"by": str(store.admin.user.id)},
                  date=TODAY - timedelta(days=20))
    # Approved Free KIT must also remain excluded.
    free_kit = store.place("kits", store.body("kits", "90.00"), actor=store.admin)
    window = {"cap": 1, "period": "month", "dateFrom": "2026-10-01", "dateTo": "2026-10-31",
              "timezone": "Asia/Kolkata", "used": 1, "remaining": 0}
    store.rewrite("kits", free_kit["id"], status="In process", date=TODAY - timedelta(days=20),
                  freeKit={"classification": "Free kit", "actorId": str(store.admin.user.id),
                           "markedAt": "2026-10-01T00:00:00Z", "orderVersion": 1, "policyVersion": 1,
                           "mrId": str(store.actor.mr.id), "doctorId": str(store.doctor),
                           "orderDate": (TODAY - timedelta(days=20)).isoformat(),
                           "mr": window, "doctor": window})

    preview = store.evaluate("immunotherapy", store.body("immunotherapy", "80.00"))
    assert preview["eligible"] and preview["outstanding"] == "0.00"
    assert store.evaluate("kits", store.body("kits", None))["eligible"]
    assert store.dashboard()["total"] == 0
