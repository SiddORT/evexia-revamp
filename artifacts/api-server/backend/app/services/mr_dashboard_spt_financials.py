"""SPT-only dashboard evidence; sales use payment dates, Due uses order dates."""
from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import mr_sales, settlements
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS, FIELDS, metric
from app.services.order_eligibility import ACTIVE, EXCLUDED
from app.services.shipments import SOURCES


def payment_manifest(db, keys, mr_id, start, end, budget):
    """Do not let missing entries/linked orders turn committed batches into zero."""
    from app.services.settlement_crypto import unseal
    model = SOURCES["SPT"].Order
    period = (Batch.mr_id == mr_id, Batch.date >= start, Batch.date <= end)
    expected = db.scalar(select(func.count()).select_from(Batch).where(*period))
    budget()
    if expected > settlements.HISTORY_LIMIT:
        raise ImmError("SPT payment batch evidence exceeds its read limit.",
                       422, "mr_dashboard_financial_limit")
    # Include batches even when every entry has disappeared. Entry joins alone
    # cannot detect that failure. Foreign-type allocations are not interpreted.
    batches = list(db.scalars(select(Batch).where(*period).order_by(Batch.id)
                              .limit(settlements.HISTORY_LIMIT + 1)))
    if len(batches) != expected or len(batches) > settlements.HISTORY_LIMIT:
        raise ValueError("Incomplete payment batch scan")
    conditions = (Entry.kind == "SPT", *period)
    count = db.scalar(select(func.count()).select_from(Entry)
                      .join(Batch, Batch.id == Entry.batch_id).where(*conditions))
    budget()
    if count > settlements.HISTORY_LIMIT:
        raise ValueError("SPT payment entry limit")
    entries = list(db.execute(select(Entry.batch_id, Entry.order_id, model.mr_id)
        .join(Batch, Batch.id == Entry.batch_id)
        .outerjoin(model, model.id == Entry.order_id).where(*conditions)
        .order_by(Entry.id).limit(settlements.HISTORY_LIMIT + 1)))
    if len(entries) != count or len(entries) > settlements.HISTORY_LIMIT:
        raise ValueError("Incomplete payment entry scan")
    actual = {}
    for row in entries:
        budget()
        if row.mr_id != mr_id:
            raise ValueError("Missing or unauthorized linked SPT order")
        identities = actual.setdefault(row.batch_id, set())
        if str(row.order_id) in identities:
            raise ValueError("Duplicate SPT allocation")
        identities.add(str(row.order_id))
    for batch in batches:
        budget()
        result = unseal(keys, "batches", batch.id, batch.payload_ciphertext)["result"]
        if result["id"] != str(batch.id) or result["date"] != batch.date.isoformat():
            raise ValueError("Conflicting committed payment batch")
        identities = [item["id"] for item in result["entries"] if item["kind"] == "SPT"]
        if len(identities) != len(set(identities)) or set(identities) != actual.get(batch.id, set()):
            raise ValueError("Missing or inconsistent committed SPT allocation")


def orders(db, mr_id, start, end, *, sales, budget):
    """Complete bounded source rows, never current Doctor or patient joins."""
    model = SOURCES["SPT"].Order
    clauses = [model.mr_id == mr_id, model.status != "Draft"]
    if sales:
        # No order-date restriction. Missing batch joins must not manufacture
        # empty history: select them too so the strict history read fails closed.
        clauses.append(select(Entry.id).outerjoin(Batch, Batch.id == Entry.batch_id).where(
            Entry.kind == "SPT", Entry.order_id == model.id,
            or_(Batch.id.is_(None), Batch.date.between(start, end))).exists())
    else:
        clauses.extend((model.date >= start, model.date <= end))
    expected = db.scalar(select(func.count()).select_from(model).where(*clauses))
    budget()
    if expected > settlements.SCAN_LIMIT:
        raise ImmError("SPT financial evidence exceeds the safe reporting size.",
                       422, "mr_dashboard_financial_limit")
    rows = list(db.execute(select(model.id, model.status, model.snapshot_ciphertext)
        .where(*clauses).order_by(model.id).limit(settlements.SCAN_LIMIT + 1)))
    if len(rows) != expected or len(rows) > settlements.SCAN_LIMIT:
        raise ImmError("SPT financial scan is incomplete.", 503, "mr_dashboard_financial_limit")
    selected = []
    for row in rows:
        budget()
        if row.status not in ACTIVE and row.status not in EXCLUDED:
            raise ImmError("Unknown SPT financial lifecycle.", 503, "mr_dashboard_financial_status")
        if row.status in EXCLUDED or (sales and row.status not in mr_sales.APPROVED):
            continue
        selected.append(row)
    return selected


def amount(db, keys, mr_id, start, end, *, sales, budget):
    budget()
    if sales:
        # Batch MR is a consistency check, never a substitute for linked-order
        # ownership. Also select order-owned entries below to catch wrong owners.
        payment_manifest(db, keys, mr_id, start, end, budget)
    rows = orders(db, mr_id, start, end, sales=sales, budget=budget)
    # Read every allocation/active credit for these orders, not just the sales
    # date window: otherwise overpayment or corrupt history could be concealed.
    history = settlements.history(db, keys, {"SPT": [row.id for row in rows]},
                                  require_complete=True, expected_mr_id=mr_id)
    budget()
    total_amount = settlements.ZERO
    for row in rows:
        budget()
        saved = SOURCES["SPT"].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if saved["mrId"] != str(mr_id) or saved["status"] != row.status:
            raise ImmError("SPT saved ownership or lifecycle evidence conflicts.",
                           503, "mr_dashboard_financial_owner")
        total = settlements.saved_total("SPT", saved)
        receipts = history[("SPT", row.id)]
        paid = sum((settlements.exact(r["amount"]) for r in receipts), settlements.ZERO)
        credit = settlements.credited(history, "SPT", row.id)
        settlements.payment_position(total, paid, credit)
        if any(r["verification"] not in ("Verified", "Not verified") for r in receipts):
            raise ValueError("Unreadable verification")
        verified = sum((settlements.exact(r["amount"]) for r in receipts
                        if r["verification"] == "Verified"
                        and (not sales or start.isoformat() <= r["date"] <= end.isoformat())),
                       settlements.ZERO)
        if sales:
            total_amount += verified
        else:
            if total is None:
                # Pending pricing is unavailable even with readable empty history.
                raise ValueError("Missing SPT payable total")
            # unpaid + unverified, exactly once; credits never count as cash.
            total_amount += total - verified - credit
    return total_amount


def spt_contribution(db, mr_id, start, end, budget):
    totals = {field: metric() for field in FIELDS}
    # Separate savepoints and candidate/history scans preserve valid sales when
    # order-period Due is unreadable, and vice versa (including disjoint periods).
    for sales in (True, False):
        try:
            with db.begin_nested(), crypto_scope(db) as keys:
                value = amount(db, keys, mr_id, start, end, sales=sales, budget=budget)
            for field in (FIELDS[:3] if sales else ("dueAmount",)):
                totals[field] = metric(value)
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            pass  # Explicit unavailable metric(s); never a partial sum or zero.
    return totals
