"""Direct saved MR reporting links authorize aggregates, not record access.

No public MR selector, recursive traversal, actor impersonation or modification
of order_mr_id. All subordinate reads are private to this authorized operation.
"""
from time import monotonic
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError
from app.db.mr_models import MRDirectory
from app.db.sales_target_models import SalesTarget, SalesAchievementHistory
from app.services import mr_sales, mrs
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS, metric
from app.services.order_eligibility import ACTIVE, EXCLUDED
from app.services.shipments import SOURCES

PAGE_LIMIT = 5
TEAM_LIMIT = 20000


def links(manager_id):
    # Inactive saved reports remain visible. No staff link, designation,
    # territory, browser relationship or indirect descendant grants access.
    return (MRDirectory.reportingManagerId == manager_id,
            MRDirectory.reportingStaffId.is_(None), MRDirectory.deleted_at.is_(None),
            MRDirectory.id != manager_id)


def transaction(db, actor, work):
    if db.info.pop("mr_dashboard_snapshot", False) is not True:
        raise ImmError("Reporting MR snapshot is unavailable. Retry.", 503, "mr_reports_unavailable")
    # Existing self authorization revalidates the actor and holds policy,
    # financial and graph locks. Relationship writers use the same graph lock.
    return mr_sales.transaction(db, actor, work)


def availability(db, actor):
    def work(current):
        exists = db.scalar(select(MRDirectory.id).where(*links(current.mr.id)).limit(1))
        return dict(mrId=str(current.mr.id), available=exists is not None)
    return transaction(db, actor, work)


def aggregates(db, ids, year, period, budget):
    """Batch the page's portal, target and history evidence; retain no documents."""
    start, end = mr_sales.bounds(year, period)
    values = {identity: dict(known=mr_sales.ZERO, unavailable=0, total=0,
                            kit=mr_sales.ZERO, kit_complete=True) for identity in ids}
    targets = {row.mrId: row for row in db.scalars(select(SalesTarget).where(
        SalesTarget.mrId.in_(ids), SalesTarget.startYear == year)
        .distinct(SalesTarget.mrId).order_by(SalesTarget.mrId,
            SalesTarget.deleted_at.asc().nulls_first(), SalesTarget.updated_at.desc(), SalesTarget.id))}
    histories = {row.mr_id: row for row in db.scalars(select(SalesAchievementHistory).where(
        SalesAchievementHistory.mr_id.in_(ids), SalesAchievementHistory.start_year == year)
        .distinct(SalesAchievementHistory.mr_id).order_by(
            SalesAchievementHistory.mr_id, SalesAchievementHistory.version.desc()))}
    sources, scanned = [], 0
    for kind, source in SOURCES.items():
        model = source.Order
        # KIT Total Sales also validates saved lifecycle on nonapproved rows.
        clauses = (model.mr_id.in_(ids), model.date.between(start, end),
                   model.status != "Draft" if kind == "Kit" else model.status.in_(mr_sales.APPROVED))
        if kind == "Kit":
            from app.services.free_kits import chargeable_clause
            clauses += (chargeable_clause(model),)
        scanned += db.scalar(select(func.count()).select_from(model).where(*clauses))
        budget()
        if scanned > mr_sales.SCAN_LIMIT:
            raise ImmError("This page exceeds the safe reporting size. Select a quarter; no partial totals are shown.",
                           422, "mr_reports_limit")
        sources.append((kind, source, clauses))
    with crypto_scope(db) as keys:
        for kind, source, clauses in sources:
            model = source.Order
            rows = db.execute(select(model.id, model.mr_id, model.status, model.snapshot_ciphertext)
                .where(*clauses).order_by(model.id).limit(mr_sales.SCAN_LIMIT + 1)
                .execution_options(yield_per=200))
            try:
                for row in rows:
                    budget()
                    value = values[row.mr_id]
                    if kind == "Kit" and row.status not in ACTIVE and row.status not in EXCLUDED:
                        value["kit_complete"] = False
                    if row.status not in mr_sales.APPROVED:
                        continue
                    try:
                        saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                        amount = mr_sales.achievement_amount(kind, saved)
                    except EVIDENCE_ERRORS:
                        amount = None
                    value["total"] += 1
                    if amount is None:
                        value["unavailable"] += 1
                    else:
                        value["known"] += amount
                    if kind == "Kit":
                        if amount is None:
                            value["kit_complete"] = False
                        else:
                            value["kit"] += amount
            finally:
                rows.close()
    result = {}
    from app.services.mr_dashboard_spt_financials import amount as spt_amount
    for identity in ids:
        budget()
        value = values[identity]
        row = targets.get(identity)
        state = "missing" if row is None else "deleted" if row.deleted_at else row.status
        achievement = mr_sales.achievement_summary(year, period, row, state, histories.get(identity),
            value["known"], value["unavailable"], value["total"])
        # Reuse the exact self-dashboard SPT manifest/history/ownership checks.
        # Independent of order-date achievement and target/history availability.
        sales = metric()
        try:
            with db.begin_nested(), crypto_scope(db) as keys:
                spt = spt_amount(db, keys, identity, start, end, sales=True, budget=budget)
            if value["kit_complete"]:
                sales = metric(value["kit"] + spt)
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            pass  # Unavailable is not a complete partial subtotal or zero.
        result[identity] = dict(sales=sales, achievement=achievement)
    return result


def report(db, actor, start_year=None, period="all", offset=0, limit=PAGE_LIMIT):
    def work(current):
        year = mr_sales.current_year() if start_year is None else start_year
        start, end = mr_sales.bounds(year, period)
        clauses = links(current.mr.id)
        total = db.scalar(select(func.count()).select_from(MRDirectory).where(*clauses))
        if total > TEAM_LIMIT:
            raise ImmError("Reporting relationships exceed the safe read limit.", 422, "mr_reports_limit")
        rows = list(db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status)
                               .where(*clauses).order_by(MRDirectory.id).offset(offset).limit(limit)))
        deadline = monotonic() + 15

        def budget():
            if monotonic() > deadline:
                raise ImmError("Reporting MR read budget exceeded. Retry; no partial page is shown.",
                               503, "mr_reports_budget")

        ids = [row.id for row in rows]
        accounts = mrs.account_labels(db, ids)
        performance = aggregates(db, ids, year, period, budget) if ids else {}
        items = []
        if rows:
            with crypto_scope(db):
                for row in rows:
                    budget()
                    # Only name/account are read, not private directory fields.
                    items.append(dict(mrId=str(row.id), name=read_name(row, "mr_directory"),
                        accountId=accounts[row.id], status=row.status, **performance[row.id]))
        return dict(mrId=str(current.mr.id), startYear=year, period=period,
                    dateFrom=start.isoformat(), dateTo=end.isoformat(), total=total,
                    offset=offset, limit=limit, items=items)
    return transaction(db, actor, work)
