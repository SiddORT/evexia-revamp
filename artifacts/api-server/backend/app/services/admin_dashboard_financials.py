"""Bounded batched financial projection, using approved shared evidence helpers.

No per-MR/per-month report requests. All accumulators live in the caller's
authorized repeatable-read transaction and are discarded on incomplete scans.
"""
from decimal import Decimal
from types import SimpleNamespace
from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from app.db.mr_models import MRDirectory
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import mr_sales, settlements
from app.services.admin_dashboard_scope import clauses, owner_clauses, selected, normalized
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard import KINDS
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS, FIELDS, metric
from app.services.order_eligibility import ACTIVE, EXCLUDED
from app.services.shipments import SOURCES

ZERO = Decimal("0.00")


def saved_orders(db, keys, kind, model, scope, budget):
    """Stream protected documents; retain only small relational evidence."""
    rows = db.execute(select(model.id, model.mr_id, model.date, model.status,
        model.snapshot_ciphertext).where(*scope).order_by(model.id)
        .limit(mr_sales.SCAN_LIMIT + 1).execution_options(yield_per=200))
    scanned = 0
    try:
        for row in rows:
            budget()
            scanned += 1
            if scanned > mr_sales.SCAN_LIMIT:
                raise ValueError("Incomplete financial scan")
            normalized(row.status)
            try:
                saved = SOURCES[kind].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
                    raise ValueError("Saved ownership/lifecycle conflict")
            except EVIDENCE_ERRORS:
                saved = None
            yield SimpleNamespace(id=row.id, mr_id=row.mr_id, date=row.date, status=row.status), saved
    finally:
        rows.close()


def add(values):
    return metric(sum((Decimal(v["amount"]) for v in values), ZERO)) if values and all(
        v["complete"] for v in values) else metric()


def spt_manifest(db, keys, filters, start, end, budget):
    """Check complete committed batches, even if all SPT entries disappeared."""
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
    months = [f"{start.year + (i >= 9):04d}-{(i + 3) % 12 + 1:02d}" for i in range(12)]
    amounts = {kind: {f: metric() for f in FIELDS} for kind in KINDS}
    achievements = {kind: metric() for kind in KINDS}
    monthly = {kind: {m: metric() for m in months} for kind in ("Kit", "SPT")}
    owner_due, warnings = {}, []
    due_complete = True
    try:
        with db.begin_nested(), crypto_scope(db) as keys:
            sources, scanned = [], 0
            for kind in KINDS:
                if not selected(kind, filters):
                    achievements[kind] = metric(ZERO)
                    continue
                model = SOURCES[kind].Order
                scope = clauses(model, filters)
                date_scope = model.date.between(start, end)
                if kind == "SPT":
                    payment = select(Entry.id).outerjoin(Batch, Batch.id == Entry.batch_id).where(
                        Entry.kind == kind, Entry.order_id == model.id,
                        or_(Batch.id.is_(None), Batch.date.between(start, end))).exists()
                    scope.append(or_(date_scope, payment))
                else:
                    scope.append(date_scope)
                if kind not in ("Kit", "SPT"):
                    scope.append(model.status.in_(mr_sales.APPROVED))
                if kind == "Kit":
                    from app.services.free_kits import chargeable_clause
                    scope.append(chargeable_clause(model))
                scanned += db.scalar(select(func.count()).select_from(model).where(*scope))
                if scanned > mr_sales.SCAN_LIMIT:
                    raise ImmError("Financial evidence exceeds 20,000 orders; narrow filters.",
                                   422, "admin_dashboard_financial_limit")
                sources.append((kind, model, scope))
            for kind, model, scope in sources:
                budget()
                values = dict.fromkeys(FIELDS, ZERO)
                complete = dict.fromkeys(FIELDS, True)
                achievement, achievement_ok = ZERO, True
                month_values = dict.fromkeys(months, ZERO)
                month_ok = dict.fromkeys(months, True)
                obligations = {}
                for row, saved in saved_orders(db, keys, kind, model, scope, budget):
                    budget()
                    order_period = start <= row.date <= end
                    approved = row.status in mr_sales.APPROVED
                    from app.services.free_kits import is_free
                    if kind == "Kit" and saved is not None and is_free(saved):
                        continue
                    if approved and order_period:
                        try:
                            achieved = mr_sales.achievement_amount(kind, saved)
                        except EVIDENCE_ERRORS:
                            achieved = None
                        if achieved is None:
                            achievement_ok = False
                        else:
                            achievement += achieved
                        if kind == "Kit":
                            month = row.date.isoformat()[:7]
                            if achieved is None:
                                complete["totalSales"] = month_ok[month] = False
                            else:
                                values["totalSales"] += achieved
                                month_values[month] += achieved
                    if kind not in ("Kit", "SPT") or row.status in EXCLUDED:
                        continue
                    if row.status not in ACTIVE:
                        raise ValueError("Unsupported obligation status")
                    try:
                        invoice = settlements.saved_total(kind, saved)
                    except EVIDENCE_ERRORS:
                        invoice = None
                    obligations[row.id] = (row, invoice, saved is not None)
                    if kind == "Kit" and approved:
                        if invoice is None:
                            complete["grossSales"] = False
                        else:
                            values["grossSales"] += invoice
                achievements[kind] = metric(achievement) if achievement_ok else metric()
                if kind not in ("Kit", "SPT"):
                    continue
                # History failures do not erase independent Parking/invoices or
                # achievement. Nested savepoint keeps counts/snapshot usable.
                local_due = {}
                try:
                    with db.begin_nested():
                        history = settlements.history(db, keys, {kind: list(obligations)}, require_complete=True)
                        # Validate batch ownership for every allocation in one
                        # bounded SQL read, not one query/report per owner.
                        ids = list(obligations)
                        if ids:
                            mismatched = db.scalar(select(Entry.id).join(Batch).join(
                                model, model.id == Entry.order_id).where(
                                    Entry.kind == kind, Entry.order_id.in_(ids),
                                    Batch.mr_id != model.mr_id).limit(1))
                            if mismatched is not None:
                                raise ValueError("Conflicting payment owner")
                        manifest_ok = True
                        if kind == "SPT":
                            try:
                                with db.begin_nested():
                                    spt_manifest(db, keys, filters, start, end, budget)
                            except (*EVIDENCE_ERRORS, SQLAlchemyError):
                                manifest_ok = False
                        if not manifest_ok:
                            for f in FIELDS[:3]:
                                complete[f] = False
                            month_ok = dict.fromkeys(months, False)
                        for identity, (row, invoice, readable) in obligations.items():
                            budget()
                            order_period = start <= row.date <= end
                            approved = row.status in mr_sales.APPROVED
                            owner = str(row.mr_id)
                            due_value = local_due.setdefault(owner, dict(amount=ZERO, complete=True))
                            try:
                                receipts = history[(kind, identity)]
                                paid = sum((settlements.exact(r["amount"]) for r in receipts), ZERO)
                                credit = settlements.credited(history, kind, identity)
                                settlements.payment_position(invoice, paid, credit)
                                if not readable or any(r["verification"] not in ("Verified", "Not verified") for r in receipts):
                                    raise ValueError("Unreadable protected evidence")
                                verified = sum((settlements.exact(r["amount"]) for r in receipts if r["verification"] == "Verified"), ZERO)
                                if approved:
                                    if kind == "Kit":
                                        values["actualSales"] += verified
                                    else:
                                        for r in receipts:
                                            if r["verification"] == "Verified" and start.isoformat() <= r["date"] <= end.isoformat():
                                                amount = settlements.exact(r["amount"])
                                                for f in FIELDS[:3]:
                                                    values[f] += amount
                                                month_values[r["date"][:7]] += amount
                                if order_period:
                                    if invoice is None:
                                        # Missing pricing alone does not erase
                                        # independently confirmed cash (including
                                        # empty complete receipt history).
                                        complete["dueAmount"] = due_value["complete"] = False
                                    else:
                                        due = invoice - verified - credit
                                        values["dueAmount"] += due
                                        due_value["amount"] += due
                            except EVIDENCE_ERRORS:
                                if order_period:
                                    complete["dueAmount"] = due_value["complete"] = False
                                if approved:
                                    for f in (("actualSales",) if kind == "Kit" else FIELDS[:3]):
                                        complete[f] = False
                                    if kind == "SPT":
                                        month_ok = dict.fromkeys(months, False)
                except (*EVIDENCE_ERRORS, SQLAlchemyError):
                    complete["actualSales"] = complete["dueAmount"] = False
                    if kind == "SPT":
                        for f in FIELDS[:3]:
                            complete[f] = False
                        month_ok = dict.fromkeys(months, False)
                due_complete = due_complete and complete["dueAmount"]
                for owner, value in local_due.items():
                    target = owner_due.setdefault(owner, dict(amount=ZERO, complete=True))
                    target["amount"] += value["amount"]
                    target["complete"] &= value["complete"]
                amounts[kind] = {f: metric(values[f]) if complete[f] else metric() for f in FIELDS}
                monthly[kind] = {m: metric(month_values[m]) if month_ok[m] else metric() for m in months}
    except (*EVIDENCE_ERRORS, SQLAlchemyError) as exc:
        if isinstance(exc, ImmError) and exc.code == "mr_dashboard_status":
            raise  # Unknown lifecycle is an explicit report error, never dropped.
        warnings.append("Financial/achievement evidence exceeded its safety limit, read budget or could not be confirmed. Narrow filters or retry; no partial totals are shown.")
        amounts = {k: {f: metric() for f in FIELDS} for k in KINDS}
        achievements = {k: metric() for k in KINDS}
        monthly = {k: {m: metric() for m in months} for k in ("Kit", "SPT")}
        due_complete = False
        owner_due = {}
    configured = [k for k in ("Kit", "SPT") if selected(k, filters)]
    totals = {f: add([amounts[k][f] for k in configured]) for f in FIELDS}
    due_complete &= bool(configured)
    due_rows = []
    if due_complete:
        try:
            with db.begin_nested(), crypto_scope(db):
                owners = list(owner_due)
                import uuid
                labels = {}
                for pos in range(0, len(owners), 500):
                    budget()
                    for row in db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext).where(
                            MRDirectory.id.in_([uuid.UUID(v) for v in owners[pos:pos + 500]]))):
                        labels[str(row.id)] = read_name(row, "mr_directory")
                for owner, value in owner_due.items():
                    if not value["complete"] or owner not in labels:
                        raise ValueError("Unavailable owner label or amount")
                    if value["amount"] > ZERO:
                        due_rows.append(dict(id=owner, name=labels[owner], due=metric(value["amount"])))
                due_rows.sort(key=lambda r: (-Decimal(r["due"]["amount"]), r["name"].casefold(), r["id"]))
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            due_complete = False
            due_rows = []
    filtered = [r for r in due_rows if search.strip().casefold() in r["name"].casefold()]
    if any(not amounts[k][f]["complete"] for k in configured for f in FIELDS):
        warnings.append("Some configured monetary fields are unavailable. Missing or inconsistent protected evidence is never treated as zero.")
    return dict(totals=totals, achieved=add([achievements[k] for k in KINDS if selected(k, filters)]),
        byType=[dict(kind=k, orders=0, state="configured" if k in ("Kit", "SPT") else "unconfigured",
                     totals=amounts[k] if k in ("Kit", "SPT") else None, achieved=achievements[k]) for k in KINDS],
        monthly=[dict(month=m, sales=add([monthly[k][m] for k in configured])) for m in months],
        mrDue=dict(items=filtered[offset:offset + limit] if due_complete else [],
                   total=len(filtered) if due_complete else None, offset=offset, limit=limit,
                   search=search, complete=due_complete, aggregate=totals["dueAmount"]),
        warnings=warnings)
