"""Dashboard-only policy over immutable saved facts. Never changes the ledger.

Money components are deliberately independent. IT needs manually confirmed saved
breakdown evidence; Lupin Total Sales uses its saved final total.
"""
from datetime import date
from decimal import Decimal
from time import monotonic
from sqlalchemy import func, or_, select
from sqlalchemy.exc import SQLAlchemyError
from app.db.credit_note_models import CreditNote
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.services import mr_sales, settlements
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS, FIELDS, metric
from app.services.order_eligibility import ACTIVE, EXCLUDED
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit", "SPT", "Lupin")
ZERO = settlements.ZERO


def read_budget():
    deadline = monotonic() + 15
    def check():
        if monotonic() > deadline:
            raise ImmError("Financial reporting exceeded its read budget. Retry.",
                           503, "order_reporting_budget")
    return check


def period_candidates(model, kind, start, end):
    order_period = model.date.between(start, end)
    if kind != "SPT":
        return order_period
    # Credit-only periods and payments on old orders must remain discoverable.
    payment = select(Entry.id).outerjoin(Batch, Batch.id == Entry.batch_id).where(
        Entry.kind == kind, Entry.order_id == model.id,
        or_(Batch.id.is_(None), Batch.date.between(start, end))).exists()
    credit = select(CreditNote.id).where(CreditNote.kind == kind,
        CreditNote.order_id == model.id, CreditNote.date.between(start, end)).exists()
    return or_(order_period, payment, credit)


def saved_bases(kind, saved):
    """Return independently established Total, Gross, achievement BEFORE credit.

    No current catalogue/rate lookup and no inferred zero GST/discount. In
    particular totalMinor cannot establish (base + GST) - 2 * discount.
    """
    if saved is None:
        return None, None, None
    if kind == "Kit":
        return mr_sales.achievement_amount(kind, saved), settlements.saved_total(kind, saved), mr_sales.achievement_amount(kind, saved)
    if kind == "Lupin":
        total = settlements.saved_total(kind, saved)
        return total, total, total
    if kind == "IT":
        from app.services.immunotherapy_financials import bases
        return bases(saved)
    return ZERO, ZERO, ZERO  # SPT comes solely from history, never its invoice.


def project(db, start, end, *, mr_ids=None, filters=None, budget=None, kinds=None,
            manifest_filters=None, reuse=None):
    """One bounded batched projection for self, direct reports and Admin.

    Caller owns authorization, financial lock and (for dashboards) snapshot.
    Only minimal numbers/identifiers survive decryption. `kinds` limits the
    families read; `manifest_filters` checks many owners' SPT payment batches
    at once instead of one manifest query set per `mr_ids` owner.

    `reuse` is a caller-local dict, never kept beyond one request: a first call
    fills it, and a second call with the same owners for a period inside the
    first one reads from it instead of decrypting the same orders again.
    """
    from app.services.admin_dashboard_scope import clauses as admin_clauses, normalized, selected
    budget = budget or read_budget()
    months = []
    cursor = start.replace(day=1)
    while cursor <= end:
        months.append(cursor.isoformat()[:7])
        cursor = date(cursor.year + (cursor.month == 12), cursor.month % 12 + 1, 1)
    result = {}
    scanned = 0
    for kind in KINDS:
        values = dict.fromkeys(FIELDS, ZERO)
        complete = dict.fromkeys(FIELDS, True)
        monthly = {m: ZERO for m in months}
        month_ok = dict.fromkeys(months, True)
        items, events, owner_due, owner_sales = [], [], {}, {}
        owner_collected = {}
        gaps = {}  # order id -> (why a saved figure is missing, affects sales)
        failed = False
        achievement_ok = True
        manifest_ok = True
        if (filters and not selected(kind, filters)) or (kinds and kind not in kinds):
            result[kind] = dict(totals={f: metric(ZERO) for f in FIELDS},
                achieved=metric(ZERO), monthly={m: metric(ZERO) for m in months},
                items=[], events=[], owner_due={}, owner_sales={}, owner_collected={}, failed=False,
                gaps={})
            continue
        try:
            with db.begin_nested(), crypto_scope(db) as keys:
                model = SOURCES[kind].Order
                scope = (admin_clauses(model, filters) if filters else
                         [model.mr_id.in_(mr_ids), model.status.notin_(("Draft", "Cancelled"))])
                scope.append(period_candidates(model, kind, start, end))
                if kind == "Kit":
                    from app.services.free_kits import chargeable_clause
                    scope.append(chargeable_clause(model))
                held = reuse.get(kind) if reuse is not None else None
                if held:
                    evidence, credits, history = held[:3]
                    if kind == "SPT":
                        # Payment or credit dates can place an older order here.
                        inside = set(db.scalars(select(model.id).where(*scope)))
                        evidence = [r for r in evidence if r[0] in inside]
                    else:
                        evidence = [r for r in evidence if start <= r[3] <= end]
                else:
                    credits, history = None, None
                    expected = db.scalar(select(func.count()).select_from(model).where(*scope))
                    scanned += expected
                    if scanned > mr_sales.SCAN_LIMIT:
                        raise ImmError("Financial reporting exceeds 20,000 orders. Narrow the period.",
                                       422, "order_reporting_limit")
                    rows = db.execute(select(model.id, model.number, model.mr_id, model.date,
                        model.status, model.snapshot_ciphertext).where(*scope).order_by(model.id)
                        .limit(mr_sales.SCAN_LIMIT + 1).execution_options(yield_per=200))
                    evidence = []
                    count = 0
                    try:
                        for row in rows:
                            budget()
                            count += 1
                            if count > expected:
                                raise ValueError("Incomplete order scan")
                            if row.status in EXCLUDED:
                                continue
                            normalized(row.status)
                            if row.status not in ACTIVE:
                                raise ValueError("Unknown obligation status")
                            saved = None
                            try:
                                saved = SOURCES[kind].unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                                if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
                                    raise ValueError("Saved owner/lifecycle mismatch")
                            except EVIDENCE_ERRORS:
                                saved = None
                            from app.services.free_kits import is_free
                            if kind == "Kit" and saved is not None and is_free(saved):
                                continue
                            # Resolve each field separately; Parking must survive a
                            # corrupt invoice and vice versa.
                            bases = [None, None, None]
                            if kind == "Kit":
                                for pos in range(3):
                                    try:
                                        bases[pos] = (mr_sales.achievement_amount(kind, saved) if pos != 1
                                                      else settlements.saved_total(kind, saved))
                                    except EVIDENCE_ERRORS:
                                        pass
                            else:
                                # One saved breakdown yields all three together.
                                try:
                                    bases = list(saved_bases(kind, saved))
                                except EVIDENCE_ERRORS:
                                    pass
                            try:
                                payable = settlements.saved_total(kind, saved)
                            except EVIDENCE_ERRORS:
                                payable = None
                            evidence.append((row.id, row.number, row.mr_id, row.date,
                                             row.status, bases, payable, saved is not None))
                    finally:
                        rows.close()
                    if count != expected:
                        raise ValueError("Incomplete order scan")
                # Separate credit and receipt reads: corrupt cash cannot erase
                # independently valid Parking, invoices or credit deductions.
                from app.services import credit_notes
                # A read that failed for the wider period is repeated for
                # this one: evidence outside it must not blank its figures.
                if credits is None:
                    try:
                        with db.begin_nested():
                            credits = credit_notes.history(db, keys, {kind: [r[0] for r in evidence]})
                    except (*EVIDENCE_ERRORS, SQLAlchemyError):
                        pass
                if history is None:
                    try:
                        with db.begin_nested():
                            history = settlements.history(db, keys, {kind: [r[0] for r in evidence]},
                                                          require_complete=True)
                            ids = [r[0] for r in evidence]
                            if ids and db.scalar(select(Entry.id).join(Batch).join(
                                model, model.id == Entry.order_id).where(Entry.kind == kind,
                                Entry.order_id.in_(ids), Batch.mr_id != model.mr_id).limit(1)):
                                raise ValueError("Conflicting receipt owner")
                    except (*EVIDENCE_ERRORS, SQLAlchemyError):
                        history = None
                if kind == "SPT" and not (held and held[3]):
                    try:
                        with db.begin_nested():
                            if filters or manifest_filters:
                                from app.services.admin_dashboard_financials import spt_manifest
                                spt_manifest(db, keys, filters or manifest_filters, start, end, budget)
                            else:
                                from app.services.mr_dashboard_spt_financials import payment_manifest
                                for owner in mr_ids:
                                    payment_manifest(db, keys, owner, start, end, budget)
                    except (*EVIDENCE_ERRORS, SQLAlchemyError):
                        manifest_ok = False
                    if not manifest_ok:
                        for field in FIELDS[:3]:
                            complete[field] = False
                        achievement_ok = False
                        month_ok = dict.fromkeys(months, False)
                if reuse is not None and held is None:
                    reuse[kind] = (evidence, credits, history, manifest_ok)
                for identity, number, owner, order_date, status, bases, payable, readable in evidence:
                    budget()
                    approved = status in mr_sales.APPROVED  # Returned never sells.
                    order_period = start <= order_date <= end
                    notes = credits[(kind, identity)] if credits is not None else None
                    credit = credit_notes.active_total(notes) if notes is not None else None
                    if credit is not None and payable is not None and credit > payable:
                        credit = None  # Conflicting credit evidence, not a valid negative sale.
                    verified, receipt_rows = None, None
                    try:
                        if history is None or not readable:
                            raise ValueError("Unavailable receipt history")
                        receipt_rows = history[(kind, identity)]
                        paid = sum((settlements.exact(r["amount"]) for r in receipt_rows), ZERO)
                        if credit is None:
                            raise ValueError("Unavailable credit history")
                        settlements.payment_position(payable, paid, credit)
                        if any(r["verification"] not in ("Verified", "Not verified") for r in receipt_rows):
                            raise ValueError("Invalid receipt verification")
                        verified = sum((settlements.exact(r["amount"]) for r in receipt_rows
                                        if r["verification"] == "Verified"), ZERO)
                    except EVIDENCE_ERRORS:
                        receipt_rows, verified = None, None
                    if order_period:
                        # Saved payments on this order, whatever its credit or total.
                        target = owner_collected.setdefault(owner, dict(verified=ZERO, unverified=ZERO, complete=True))
                        try:
                            if history is None:
                                raise ValueError("Unavailable receipt history")
                            for receipt in history[(kind, identity)]:
                                field = {"Verified": "verified", "Not verified": "unverified"}[receipt["verification"]]
                                target[field] += settlements.exact(receipt["amount"])
                        except EVIDENCE_ERRORS:
                            target["complete"] = False
                    if kind != "Lupin" and order_period:
                        due = None if payable is None or verified is None or credit is None else payable - verified - credit
                        if due is None:
                            gaps[identity] = ("price" if readable and payable is None else "records", False)
                        target = owner_due.setdefault(owner, dict(amount=ZERO, complete=True))
                        if due is None:
                            complete["dueAmount"] = target["complete"] = False
                        else:
                            values["dueAmount"] += due
                            target["amount"] += due
                    if not approved:
                        continue
                    owner_sale = owner_sales.setdefault(owner, dict(amount=ZERO, complete=True))
                    contributions = []
                    unpriced = readable and (payable is None
                                             or (kind != "SPT" and any(base is None for base in bases)))
                    if kind == "SPT":
                        missing = not manifest_ok or receipt_rows is None or notes is None
                    else:
                        used = (bases[0], bases[1], bases[2], bases[1] if kind == "Lupin" else verified)
                        missing = order_period and (credit is None or any(value is None for value in used))
                    if missing:
                        gaps[identity] = ("price" if unpriced else "records", True)
                    if kind == "SPT":
                        if not manifest_ok or receipt_rows is None or notes is None:
                            for f in FIELDS[:3]:
                                complete[f] = False
                            achievement_ok = False
                            owner_sale["complete"] = False
                            month_ok = dict.fromkeys(months, False)
                            # Unreadable payment history cannot be assigned to
                            # an invented month. Every covered month is unknown.
                            contributions = [(max(start.isoformat(), m + "-01"), None) for m in months]
                        else:
                            contributions = [(r["date"], settlements.exact(r["amount"]))
                                for r in receipt_rows if r["verification"] == "Verified"
                                and start.isoformat() <= r["date"] <= end.isoformat()]
                            contributions += [(n["date"], -settlements.exact(n["amount"]))
                                for n in notes if n["status"] == "Active"
                                and start.isoformat() <= n["date"] <= end.isoformat()]
                            for day, value in contributions:
                                for f in FIELDS[:3]:
                                    values[f] += value
                                monthly[day[:7]] += value
                                owner_sale["amount"] += value
                    elif order_period:
                        sales = [bases[0], bases[1], bases[1] if kind == "Lupin" else verified]
                        for f, base in zip(FIELDS[:3], sales):
                            net = None if base is None or credit is None else base - credit
                            if net is None:
                                complete[f] = False
                                if f == "totalSales":
                                    month_ok[order_date.isoformat()[:7]] = False
                                    owner_sale["complete"] = False
                            else:
                                values[f] += net
                                if f == "totalSales":
                                    monthly[order_date.isoformat()[:7]] += net
                                    owner_sale["amount"] += net
                        contributions = [(order_date.isoformat(),
                            None if bases[2] is None or credit is None else bases[2] - credit)]
                    if contributions:
                        amount = (None if any(v is None for _, v in contributions) else
                                  sum((v for _, v in contributions), ZERO))
                        achievement_ok &= amount is not None
                        items.append(dict(key=f"{kind}:{identity}", number=number, kind=kind,
                            classification=None, date=max(d for d, _ in contributions),
                            status="In process" if status == "Approved" else status,
                            amount=settlements.fmt(amount) if amount is not None else None,
                            owner=owner))
                        events.extend(dict(date=d, amount=v, owner=owner, key=f"{kind}:{identity}")
                                      for d, v in contributions)
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            # Never publish a fabricated complete or truncated family subtotal.
            complete = dict.fromkeys(FIELDS, False)
            month_ok = dict.fromkeys(months, False)
            achievement_ok = False
            failed = True
            items, events, owner_due, owner_collected, gaps = [], [], {}, {}, {}
            owner_sales = {owner: dict(amount=ZERO, complete=False) for owner in (mr_ids or [])}
        if kind == "Lupin":
            # No Lupin obligation exists in this reporting policy, even when
            # its independent sales evidence cannot be read.
            values["dueAmount"], complete["dueAmount"] = ZERO, True
        result[kind] = dict(totals={f: metric(values[f]) if complete[f] else metric() for f in FIELDS},
            achieved=metric(sum((e["amount"] for e in events), ZERO)) if achievement_ok else metric(),
            monthly={m: metric(monthly[m]) if month_ok[m] else metric() for m in months},
            items=items, events=events, owner_due=owner_due, failed=failed, manifest=manifest_ok,
            credits_read=failed or credits is not None,
            owner_collected=owner_collected, gaps=gaps,
            owner_sales={owner: metric(v["amount"]) if v["complete"] else metric()
                         for owner, v in owner_sales.items()})
    return result


def achievement_rows(projection, start, end, owner=None):
    """Order-level paging with payment/credit-period dates for SPT."""
    rows = [r for p in projection.values() for r in p["items"]
            if owner is None or r["owner"] == owner]
    if any(p["failed"] or (not p["achieved"]["complete"] and not p["items"])
           for p in projection.values()):
        raise ImmError("Complete achievement evidence is unavailable. Narrow the period or retry.",
                       503, "order_reporting_unavailable")
    known = sum((Decimal(r["amount"]) for r in rows if r["amount"] is not None), ZERO)
    unavailable = sum(r["amount"] is None for r in rows)
    # Scan/manifest failures may not have a trustworthy order row. Callers must
    # not manufacture complete zero achievement just because the list is empty.
    rows.sort(key=lambda r: (r["date"], r["key"]), reverse=True)
    return rows, known, unavailable
