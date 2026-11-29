"""SPT committed payment manifest shared by four-family reporting."""
from sqlalchemy import func, select
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import settlements
from app.services.immunotherapy import ImmError
from app.services.shipments import SOURCES


def payment_manifest(db, keys, mr_id, start, end, budget):
    """Missing entries/linked orders must not turn committed batches into zero."""
    from app.services.settlement_crypto import unseal
    model = SOURCES["SPT"].Order
    period = (Batch.mr_id == mr_id, Batch.date >= start, Batch.date <= end)
    expected = db.scalar(select(func.count()).select_from(Batch).where(*period))
    budget()
    if expected > settlements.HISTORY_LIMIT:
        raise ImmError("SPT payment batch evidence exceeds its read limit.",
                       422, "mr_dashboard_financial_limit")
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
