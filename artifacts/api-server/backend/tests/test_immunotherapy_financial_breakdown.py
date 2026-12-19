"""Unit tests for IT financial breakdown reconciliation, date-aware GST reference, and payable reads."""
import uuid
from datetime import date, datetime, timezone
from decimal import Decimal
from types import SimpleNamespace

import pytest

from app.schemas.immunotherapy import ImmFinancialInput
from app.services import doctor_overview, gst_settings, immunotherapy_financials, order_capabilities, settlements, shipments
from app.services.immunotherapy import ImmError


ACTOR_ID = uuid.UUID("11111111-1111-4111-8111-111111111111")
ORDER_ID = uuid.UUID("22222222-2222-4222-8222-222222222222")


def _body(breakdown=None, *, supplied=False):
    fields = {"financialBreakdown"} if supplied else set()
    return SimpleNamespace(financialBreakdown=breakdown, model_fields_set=fields)


def _saved_evidence(
    *,
    taxable="1000.00",
    pre_discount="1000.00",
    gst="50.00",
    discount="0.00",
    final="1050.00",
):
    return {
        "version": 1,
        "taxableAmount": taxable,
        "preDiscountAmount": pre_discount,
        "gstAmount": gst,
        "discountAmount": discount,
        "finalPayable": final,
        "source": "admin_manual_v1",
        "recordedBy": str(ACTOR_ID),
        "recordedAt": datetime(2026, 12, 19, 10, 0, tzinfo=timezone.utc).isoformat(),
    }


def test_gst_reference_resolves_order_date_and_defaults_to_business_date(monkeypatch):
    periods = [
        {"applicable_from": "0001-01-01", "rate": "12.00"},
        {"applicable_from": "2025-09-22", "rate": "5.00"},
    ]
    monkeypatch.setattr(gst_settings, "lock", lambda db: None)
    monkeypatch.setattr(gst_settings, "state", lambda db: (1, {}, periods, False))
    monkeypatch.setattr(gst_settings, "today", lambda: date(2026, 12, 19))
    monkeypatch.setattr(
        "app.services.capability_policy.authorize_options",
        lambda db, actor, options, error: actor,
    )

    class DummyDB:
        def commit(self):
            pass

        def rollback(self):
            pass

    before = gst_settings.reference(DummyDB(), object(), order_date=date(2025, 9, 21))
    assert before["current"] == {"applicable_from": "0001-01-01", "rate": "12.00"}
    assert before["business_date"] == "2026-12-19"

    on_cutoff = gst_settings.reference(DummyDB(), object(), order_date=date(2025, 9, 22))
    assert on_cutoff["current"] == {"applicable_from": "2025-09-22", "rate": "5.00"}

    default_today = gst_settings.reference(DummyDB(), object())
    assert default_today["current"] == {"applicable_from": "2025-09-22", "rate": "5.00"}


def test_financial_breakdown_allows_gst_on_top_of_sub_mrp_and_records_history():
    breakdown = ImmFinancialInput(
        version=1,
        taxableAmount="1000.00",
        preDiscountAmount="1000.00",
        gstAmount="50.00",
        discountAmount="0.00",
        finalPayable="1050.00",
    )
    data = {"totalMinor": 100000}
    immunotherapy_financials.retain(data, _body(breakdown, supplied=True), None)
    immunotherapy_financials.record(data, None, ACTOR_ID)

    saved = data["financialBreakdown"]
    assert saved["finalPayable"] == "1050.00"
    assert saved["gstAmount"] == "50.00"
    assert saved["source"] == "admin_manual_v1"
    assert saved["recordedBy"] == str(ACTOR_ID)
    assert len(data["financialBreakdownHistory"]) == 1

    taxable, gross, achieved = immunotherapy_financials.bases(data)
    assert taxable == Decimal("1000.00")
    assert gross == Decimal("1050.00")
    assert achieved == Decimal("1050.00")


def test_financial_breakdown_rejects_unreconciled_or_unpriced_or_mr_write():
    with pytest.raises(ValueError):
        ImmFinancialInput(
            version=1,
            taxableAmount="1000.00",
            preDiscountAmount="1000.00",
            gstAmount="50.00",
            discountAmount="10.00",
            finalPayable="1050.00",
        )

    valid = ImmFinancialInput(
        version=1,
        taxableAmount="1000.00",
        preDiscountAmount="1000.00",
        gstAmount="50.00",
        discountAmount="0.00",
        finalPayable="1050.00",
    )
    with pytest.raises(ImmError) as unpriced:
        immunotherapy_financials.retain({"totalMinor": None}, _body(valid, supplied=True), None)
    assert unpriced.value.status == 422
    assert unpriced.value.code == "imm_financial_reconcile"

    with pytest.raises(ImmError) as mr_denied:
        immunotherapy_financials.retain({"totalMinor": 100000}, _body(valid, supplied=True), None, mr=True)
    assert mr_denied.value.status == 403
    assert mr_denied.value.code == "imm_financial_access"


def test_retain_preserves_saved_breakdown_on_non_mrp_edit_and_blocks_stale_mrp_change():
    previous = {"totalMinor": 100000, "financialBreakdown": _saved_evidence()}

    same_mrp = {"totalMinor": 100000}
    immunotherapy_financials.retain(same_mrp, _body(supplied=False), previous)
    assert same_mrp["financialBreakdown"] == previous["financialBreakdown"]

    changed_mrp = {"totalMinor": 120000}
    with pytest.raises(ImmError) as stale:
        immunotherapy_financials.retain(changed_mrp, _body(supplied=False), previous)
    assert stale.value.status == 409
    assert stale.value.code == "imm_financial_reconcile"


def test_downstream_payables_use_final_payable_when_recorded_and_fallback_to_total_minor():
    with_breakdown = {"totalMinor": 100000, "financialBreakdown": _saved_evidence(final="1050.00")}
    without_breakdown = {"totalMinor": 100000}
    unpriced = {"totalMinor": None}

    # Settlements
    assert settlements.saved_total("IT", with_breakdown) == Decimal("1050.00")
    assert settlements.saved_total("IT", without_breakdown) == Decimal("1000.00")
    assert settlements.saved_total("IT", unpriced) is None

    # Doctor overview
    assert doctor_overview.minor_value("immunotherapy", with_breakdown) == 105000
    assert doctor_overview.minor_value("immunotherapy", without_breakdown) == 100000
    assert doctor_overview.minor_value("immunotherapy", unpriced) is None

    # Shipments
    row = SimpleNamespace(id=ORDER_ID, number="IT-0001", date=date(2026, 12, 19), version=2, status="In process")
    base_snapshot = {
        "doctor": {"name": "Dr. A"},
        "mr": {"name": "MR A"},
        "patient": {"name": "Patient A"},
        "recipient": {"name": "Patient A"},
    }
    ship_with = shipments.projection("IT", row, {**base_snapshot, **with_breakdown})
    ship_without = shipments.projection("IT", row, {**base_snapshot, **without_breakdown})
    ship_unpriced = shipments.projection("IT", row, {**base_snapshot, **unpriced})
    assert ship_with["value"] == "1050.00"
    assert ship_without["value"] == "1000.00"
    assert ship_unpriced["value"] is None


def test_mr_order_projection_redacts_financial_breakdown_and_total_minor():
    mr_actor = SimpleNamespace(role="mr", staff=None, user=SimpleNamespace(is_protected_system_admin=False))
    order = {
        "id": str(ORDER_ID),
        "totalMinor": 100000,
        "financialBreakdown": _saved_evidence(),
        "groups": [{"id": "SUB-001", "mrp": "1000.00", "items": [{"allergenId": "a1", "extract": "1.00"}]}],
    }
    redacted = order_capabilities.public_result(mr_actor, "immunotherapy", order)
    assert "financialBreakdown" not in redacted
    assert redacted["totalMinor"] is None
    assert "mrp" not in redacted["groups"][0]
