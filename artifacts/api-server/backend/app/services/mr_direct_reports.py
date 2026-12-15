"""Direct saved reporting links authorize minimal aggregates, never order access."""
from decimal import Decimal
from time import monotonic
from sqlalchemy import func, select
from app.db.mr_models import MRDirectory
from app.db.sales_target_models import SalesTarget, SalesAchievementHistory
from app.services import mr_sales, mrs
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import metric

PAGE_LIMIT = 5
TEAM_LIMIT = 20000


def links(manager_id):
    return (MRDirectory.reportingManagerId == manager_id,
            MRDirectory.reportingStaffId.is_(None), MRDirectory.deleted_at.is_(None),
            MRDirectory.id != manager_id)


def transaction(db, actor, work):
    if db.info.pop("mr_dashboard_snapshot", False) is not True:
        raise ImmError("Reporting MR snapshot is unavailable. Retry.", 503, "mr_reports_unavailable")
    return mr_sales.transaction(db, actor, work)


def availability(db, actor):
    def work(current):
        exists = db.scalar(select(MRDirectory.id).where(*links(current.mr.id)).limit(1))
        return dict(mrId=str(current.mr.id), available=exists is not None)
    return transaction(db, actor, work)


def aggregates(db, ids, year, period, budget):
    """One bounded page projection; never a report request per MR or month."""
    from app.services.order_reporting import project, achievement_rows
    from app.services.sales_targets import direct_report_rollups
    start, end = mr_sales.bounds(year, period)
    targets = {row.mrId: row for row in db.scalars(select(SalesTarget).where(
        SalesTarget.mrId.in_(ids), SalesTarget.startYear == year)
        .distinct(SalesTarget.mrId).order_by(SalesTarget.mrId,
            SalesTarget.deleted_at.asc().nulls_first(), SalesTarget.updated_at.desc(), SalesTarget.id))}
    rollups = direct_report_rollups(db, [(identity, year) for identity in ids])
    histories = {row.mr_id: row for row in db.scalars(select(SalesAchievementHistory).where(
        SalesAchievementHistory.mr_id.in_(ids), SalesAchievementHistory.start_year == year)
        .distinct(SalesAchievementHistory.mr_id).order_by(
            SalesAchievementHistory.mr_id, SalesAchievementHistory.version.desc()))}
    projection = project(db, start, end, mr_ids=ids, budget=budget)
    result = {}
    for identity in ids:
        budget()
        rows, known, unavailable = achievement_rows(projection, start, end, owner=identity)
        row = targets.get(identity)
        state = "missing" if row is None else "deleted" if row.deleted_at else row.status
        achievement = mr_sales.achievement_summary(year, period, row, state, histories.get(identity),
            known, unavailable, len(rows), rollup=rollups[(identity, year)])
        # Sales uses Total Sales (including its independently unavailable base),
        # not achievement or receipts. Owner-local values are retained by the
        # projector so an unreadable colleague never becomes another MR's zero.
        parts = [p["owner_sales"].get(identity, metric(mr_sales.ZERO)) for p in projection.values()]
        sales = (metric(sum((Decimal(p["amount"]) for p in parts), mr_sales.ZERO))
                 if all(p["complete"] for p in parts) else metric())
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
                    items.append(dict(mrId=str(row.id), name=read_name(row, "mr_directory"),
                        accountId=accounts[row.id], status=row.status, **performance[row.id]))
        return dict(mrId=str(current.mr.id), startYear=year, period=period,
                    dateFrom=start.isoformat(), dateTo=end.isoformat(), total=total,
                    offset=offset, limit=limit, items=items)
    return transaction(db, actor, work)
