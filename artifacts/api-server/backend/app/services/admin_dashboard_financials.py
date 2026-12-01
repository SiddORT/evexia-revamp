"""Protected batched Admin projection; no changes to financial evidence."""
from decimal import Decimal
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from app.db.mr_models import MRDirectory
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import settlements
from app.services.admin_dashboard_scope import owner_clauses, selected
from app.services.directory_runtime import crypto_scope, read_name
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS, FIELDS, metric
from app.services.shipments import SOURCES

ZERO = Decimal("0.00")
KINDS = ("IT", "Kit", "SPT", "Lupin")


def add(values):
    return metric(sum((Decimal(v["amount"]) for v in values), ZERO)) if values and all(
        v["complete"] for v in values) else metric()


def spt_manifest(db, keys, filters, start, end, budget):
    """Check committed batches even when all linked SPT entries disappeared."""
    from app.services.settlement_crypto import unseal
    period = [*owner_clauses(Batch, filters), Batch.date.between(start, end)]
    expected = db.scalar(select(func.count()).select_from(Batch).where(*period))
    if expected > settlements.HISTORY_LIMIT:
        raise ValueError("Payment manifest limit")
    model = SOURCES["SPT"].Order
    conditions = [*period, Entry.kind == "SPT"]
    count = db.scalar(select(func.count()).select_from(Entry).join(Batch).where(*conditions))
    if count > settlements.HISTORY_LIMIT:
        raise ValueError("Payment entries limit")
    entries = list(db.execute(select(Entry.batch_id, Entry.order_id, model.mr_id, Batch.mr_id.label("owner"))
        .join(Batch, Batch.id == Entry.batch_id).outerjoin(model, model.id == Entry.order_id)
        .where(*conditions).limit(settlements.HISTORY_LIMIT + 1)))
    if len(entries) != count:
        raise ValueError("Incomplete payment entries")
    actual = {}
    for row in entries:
        budget()
        if row.mr_id is None or row.mr_id != row.owner:
            raise ValueError("Missing or conflicting SPT owner")
        identities = actual.setdefault(row.batch_id, set())
        if str(row.order_id) in identities:
            raise ValueError("Duplicate allocation")
        identities.add(str(row.order_id))
    batches = db.execute(select(Batch.id, Batch.date, Batch.payload_ciphertext).where(*period)
        .order_by(Batch.id).limit(settlements.HISTORY_LIMIT + 1).execution_options(yield_per=200))
    scanned = 0
    try:
        for batch in batches:
            budget()
            scanned += 1
            if scanned > settlements.HISTORY_LIMIT:
                raise ValueError("Payment manifest limit")
            result = unseal(keys, "batches", batch.id, batch.payload_ciphertext)["result"]
            identities = [r["id"] for r in result["entries"] if r["kind"] == "SPT"]
            if (result["id"] != str(batch.id) or result["date"] != batch.date.isoformat()
                    or len(set(identities)) != len(identities)
                    or set(identities) != actual.get(batch.id, set())):
                raise ValueError("Incomplete committed allocation manifest")
    finally:
        batches.close()
    if scanned != expected:
        raise ValueError("Incomplete payment manifest")


def financials(db, filters, start, end, search, offset, limit, budget):
    from app.services.order_reporting import project
    projection = project(db, start, end, filters=filters, budget=budget)
    configured = [k for k in KINDS if selected(k, filters)]
    totals = {f: add([projection[k]["totals"][f] for k in configured]) for f in FIELDS}
    months = list(projection["Kit"]["monthly"])
    due_complete = totals["dueAmount"]["complete"]
    owner_due = {}
    for kind in configured:
        for owner, value in projection[kind]["owner_due"].items():
            target = owner_due.setdefault(owner, dict(amount=ZERO, complete=True))
            target["amount"] += value["amount"]
            target["complete"] &= value["complete"]
    due_rows = []
    if due_complete:
        try:
            with db.begin_nested(), crypto_scope(db):
                owners, labels = list(owner_due), {}
                for pos in range(0, len(owners), 500):
                    budget()
                    for row in db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                            MRDirectory.id.in_(owners[pos:pos + 500]))):
                        labels[row.id] = read_name(row, "mr_directory")
                for owner, value in owner_due.items():
                    if not value["complete"] or owner not in labels:
                        raise ValueError("Unavailable owner label or amount")
                    if value["amount"] > ZERO:
                        due_rows.append(dict(id=str(owner), name=labels[owner], due=metric(value["amount"])))
                due_rows.sort(key=lambda r: (-Decimal(r["due"]["amount"]), r["name"].casefold(), r["id"]))
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            due_complete, due_rows = False, []
    filtered = [r for r in due_rows if search.strip().casefold() in r["name"].casefold()]
    warnings = []
    if any(not projection[k]["totals"][f]["complete"] for k in configured for f in FIELDS):
        warnings.append("Some financial fields are unavailable, not zero. Missing or inconsistent saved history is never estimated.")
    if "IT" in configured and any(not projection["IT"]["totals"][f]["complete"] for f in FIELDS[:2]):
        warnings.append("IT sales evidence is incomplete: one or more selected orders lack a complete, reconciled Admin-confirmed financial breakdown or consistent credit history.")
    if "Lupin" in configured and not projection["Lupin"]["totals"]["totalSales"]["complete"]:
        warnings.append("Lupin Total Sales is unavailable: its separately saved taxable base is missing. Completing IT evidence cannot resolve this limitation.")
    if any(not projection[k]["achieved"]["complete"] for k in configured):
        warnings.append("Achievement is incomplete where saved financial components or history are missing. IT requires a reconciled Admin-confirmed breakdown; MRP alone never establishes GST or discount.")
    return dict(totals=totals, achieved=add([projection[k]["achieved"] for k in configured]),
        byType=[dict(kind=k, orders=0, state="configured", totals=projection[k]["totals"],
                     achieved=projection[k]["achieved"]) for k in KINDS],
        monthly=[dict(month=m, sales=add([projection[k]["monthly"][m] for k in configured])) for m in months],
        mrDue=dict(items=filtered[offset:offset + limit] if due_complete else [],
                   total=len(filtered) if due_complete else None, offset=offset, limit=limit,
                   search=search, complete=due_complete, aggregate=totals["dueAmount"]),
        warnings=warnings)
