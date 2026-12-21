"""Focused checks for dashboard-only order financial bases."""
from decimal import Decimal

from app.services.order_reporting import saved_bases


def test_lupin_saved_final_total_establishes_total_gross_and_achievement():
    assert saved_bases("Lupin", {"total": "2700.00"}) == (
        Decimal("2700.00"), Decimal("2700.00"), Decimal("2700.00"))


def test_lupin_without_saved_order_or_total_is_not_assumed_to_be_zero():
    assert saved_bases("Lupin", None) == (None, None, None)
    assert saved_bases("Lupin", {"total": None}) == (None, None, None)
