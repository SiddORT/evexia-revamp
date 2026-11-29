"""Shared four-family dashboard contract; this does not change ledger policy."""
from decimal import Decimal
from app.services import settlements
from app.services.directory_inventory import DirectoryCryptoError
from app.services.immunotherapy import ImmError

FIELDS = ("totalSales", "grossSales", "actualSales", "dueAmount")
EVIDENCE_ERRORS = (DirectoryCryptoError, ImmError, ValueError, KeyError,
                   TypeError, AttributeError, ArithmeticError)


def metric(amount=None):
    return dict(amount=settlements.fmt(amount) if amount is not None else None,
                complete=amount is not None)


def financial_cards(db, mr_id, start, end):
    from app.services.order_reporting import project
    configured = {k: p["totals"] for k, p in
                  project(db, start, end, mr_ids=[mr_id]).items()}
    totals = {}
    for field in FIELDS:
        values = [amounts[field] for amounts in configured.values()]
        totals[field] = (metric(sum((Decimal(value["amount"])
                                     for value in values), settlements.ZERO))
                         if all(value["complete"] for value in values) else metric())
    return dict(scope="configured-subtotal", totals=totals, contributions=[
        dict(kind=kind, state="configured", totals=configured[kind])
        for kind in ("IT", "Kit", "SPT", "Lupin")])
