"""Direct saved reporting links authorize summaries and a minimal order list only."""
from decimal import Decimal
from time import monotonic
from sqlalchemy import case, false, func, literal, select, union, union_all
from app.db.free_kit_models import FreeKitUse
from app.db.mr_models import MRDirectory
from app.db.sales_target_models import SalesTarget, SalesAchievementHistory
from app.db.settlement_models import SettlementBatch
from app.services import achievement_history, mr_sales, mrs
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard import KINDS, presented_status
from app.services.mr_dashboard_financials import FIELDS, combined, combined_totals, metric
from app.services.settlements import fmt
from app.services.shipments import SOURCES

PAGE_LIMIT = 5
ORDER_LIMIT = 10
TEAM_LIMIT = 20000
# Same inclusion rule as the MR's own dashboard order counts.
UNCOUNTED = ("Draft", "Cancelled")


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


def order_counts(db, ids, start, end):
    """Counted orders per (MR, type), in one grouped read per type."""
    counts = {}
    for kind in KINDS:
        model = SOURCES[kind].Order
        for owner, total in db.execute(select(model.mr_id, func.count()).where(
                model.mr_id.in_(ids), model.date.between(start, end),
                model.status.notin_(UNCOUNTED)).group_by(model.mr_id)):
            counts[(owner, kind)] = total
    return counts


def active_reports(db, ids, start, end):
    """MRs that can have figures. Others are true zeros and need no projection."""
    selections = []
    for kind in KINDS:
        model = SOURCES[kind].Order
        clauses = [model.mr_id.in_(ids), model.status.notin_(UNCOUNTED)]
        if kind != "SPT":  # SPT payments and credits can belong to older orders.
            clauses.append(model.date.between(start, end))
        selections.append(select(model.mr_id).where(*clauses))
    selections.append(select(SettlementBatch.mr_id).where(
        SettlementBatch.mr_id.in_(ids), SettlementBatch.date.between(start, end)))
    return set(db.scalars(union(*selections)))


def type_rows(identity, projection, counts):
    rows = []
    for kind in KINDS:
        family = projection[kind] if projection else None
        totals = family["totals"] if family else {f: metric(mr_sales.ZERO) for f in FIELDS}
        gaps = list(family["gaps"].values()) if family else []
        awaiting = sum(reason == "price" for reason, _ in gaps)
        incomplete = not all(value["complete"] for value in totals.values())
        rows.append(dict(kind=kind, orders=counts.get((identity, kind), 0), totals=totals,
            awaitingPrice=awaiting if incomplete else 0,
            needsReview=incomplete and (awaiting == 0 or any(r != "price" for r, _ in gaps))))
    return rows


def sales_gaps(projection):
    """(orders awaiting price, other record problem) behind Sales or achievement."""
    if not projection:
        return 0, False
    reasons = [reason for family in projection.values()
               for reason, affects_sales in family["gaps"].values() if affects_sales]
    review = any(reason != "price" for reason in reasons) or any(
        family["failed"] or not family.get("manifest", True) for family in projection.values())
    return sum(reason == "price" for reason in reasons), review


def quarter_figures(projection, year, quarter):
    start, end = mr_sales.bounds(year, quarter)
    events = [e for family in (projection or {}).values() for e in family["events"]
              if start.isoformat() <= e["date"] <= end.isoformat()]
    known = sum((e["amount"] for e in events if e["amount"] is not None), mr_sales.ZERO)
    return (known, len({e["key"] for e in events if e["amount"] is None}),
            len({e["key"] for e in events}))


def aggregates(db, ids, page_ids, year, period, budget):
    """Page cards plus team totals. Each MR uses the MR dashboard's own projection,
    so one MR's unreadable record never changes another MR's figures."""
    from app.services.order_reporting import project, achievement_rows
    from app.services.sales_targets import direct_report_rollups
    start, end = mr_sales.bounds(year, period)
    full_start, full_end = mr_sales.bounds(year, "all")
    targets = {row.mrId: row for row in db.scalars(select(SalesTarget).where(
        SalesTarget.mrId.in_(ids), SalesTarget.startYear == year)
        .distinct(SalesTarget.mrId).order_by(SalesTarget.mrId,
            SalesTarget.deleted_at.asc().nulls_first(), SalesTarget.updated_at.desc(), SalesTarget.id))}
    rollups = direct_report_rollups(db, [(identity, year) for identity in page_ids])
    histories = {row.mr_id: row for row in db.scalars(select(SalesAchievementHistory).where(
        SalesAchievementHistory.mr_id.in_(ids), SalesAchievementHistory.start_year == year)
        .distinct(SalesAchievementHistory.mr_id).order_by(
            SalesAchievementHistory.mr_id, SalesAchievementHistory.version.desc()))}
    counts = order_counts(db, page_ids, start, end)
    active = active_reports(db, ids, full_start, full_end)
    on_page = set(page_ids)

    def read(identity, date_from, date_to):
        budget()
        projection = project(db, date_from, date_to, mr_ids=[identity], budget=budget)
        budget()  # The projector reports its own failures as unavailable families.
        return projection

    cards = {}
    team_sales, team_achieved, team_targets = [], [], []
    team = dict(unavailableOrders=0, awaitingPrice=0, needsReview=False, missingTargets=0,
                achievementComplete=True)
    for identity in ids:
        budget()
        projection = read(identity, start, end) if identity in active else None
        totals = (combined_totals(family["totals"] for family in projection.values())
                  if projection else {f: metric(mr_sales.ZERO) for f in FIELDS})
        history = histories.get(identity)
        row = targets.get(identity)
        state = "missing" if row is None else "deleted" if row.deleted_at else row.status
        rows, known, unavailable = [], mr_sales.ZERO, 0
        try:
            if projection:
                rows, known, unavailable = achievement_rows(projection, start, end, owner=identity)
        except ImmError:
            if identity in on_page:
                raise
            known = None
        awaiting, review = sales_gaps(projection)
        team_sales.append(totals["totalSales"])
        team["awaitingPrice"] += awaiting
        team["needsReview"] |= review or known is None
        if known is None:
            team_achieved.append(None)
            team["achievementComplete"] = False
        else:
            team_achieved.append(Decimal(
                achievement_history.components(history, period, known)["knownSales"]))
            team["unavailableOrders"] += unavailable
            team["achievementComplete"] &= unavailable == 0
        # Own target only: a report's own reporting MRs are not part of this team.
        if state == "active":
            team_targets.append(row.annual_target if period == "all" else getattr(row, period.lower()))
        else:
            team["missingTargets"] += 1
        if identity not in on_page:
            continue
        rollup = rollups[(identity, year)]
        summary = mr_sales.achievement_summary(year, period, row, state, history,
            known, unavailable, len(rows), rollup=rollup)
        full = projection
        if period != "all" and identity in active:
            full = read(identity, full_start, full_end)
            achievement_rows(full, full_start, full_end, owner=identity)
        quarters = []
        for quarter in ("Q1", "Q2", "Q3", "Q4"):
            q_known, q_unavailable, q_total = quarter_figures(full, year, quarter)
            quarters.append(mr_sales.achievement_summary(year, quarter, row, state, history,
                q_known, q_unavailable, q_total, rollup=rollup))
        cards[identity] = dict(types=type_rows(identity, projection, counts), totals=totals,
            achievement=summary, quarters=quarters, awaitingPrice=awaiting, needsReview=review)

    team.update(
        sales=combined(team_sales),
        achievement=None if any(v is None for v in team_achieved)
        else fmt(sum(team_achieved, mr_sales.ZERO)),
        # No saved target at all is unavailable, never a zero target.
        target=fmt(sum(team_targets, mr_sales.ZERO)) if team_targets else None)
    return cards, team


def read_deadline():
    deadline = monotonic() + 15

    def budget():
        if monotonic() > deadline:
            raise ImmError("Reporting MR read budget exceeded. Retry; no partial page is shown.",
                           503, "mr_reports_budget")
    return budget


def report(db, actor, start_year=None, period="all", offset=0, limit=PAGE_LIMIT):
    def work(current):
        year = mr_sales.current_year() if start_year is None else start_year
        start, end = mr_sales.bounds(year, period)
        clauses = links(current.mr.id)
        total = db.scalar(select(func.count()).select_from(MRDirectory).where(*clauses))
        if total > TEAM_LIMIT:
            raise ImmError("Reporting relationships exceed the safe read limit.", 422, "mr_reports_limit")
        ids = list(db.scalars(select(MRDirectory.id).where(*clauses).order_by(MRDirectory.id)))
        rows = list(db.execute(select(MRDirectory.id, MRDirectory.name_ciphertext, MRDirectory.status)
                               .where(*clauses).order_by(MRDirectory.id).offset(offset).limit(limit)))
        budget = read_deadline()
        page_ids = [row.id for row in rows]
        accounts = mrs.account_labels(db, page_ids)
        cards, team = aggregates(db, ids, page_ids, year, period, budget)
        items = []
        if rows:
            with crypto_scope(db):
                for row in rows:
                    budget()
                    items.append(dict(mrId=str(row.id), name=read_name(row, "mr_directory"),
                        accountId=accounts[row.id], status=row.status, **cards[row.id]))
        return dict(mrId=str(current.mr.id), startYear=year, period=period,
                    dateFrom=start.isoformat(), dateTo=end.isoformat(), total=total,
                    offset=offset, limit=limit, team=team, items=items)
    return transaction(db, actor, work)


def orders(db, actor, report_mr_id, start_year=None, period="all", offset=0, limit=ORDER_LIMIT):
    """Read-only list for a currently saved direct link. No IDs, amounts or people."""
    def work(current):
        linked = db.scalar(select(MRDirectory.id).where(
            *links(current.mr.id), MRDirectory.id == report_mr_id))
        if linked is None:
            raise ImmError("This MR does not report to you. Refresh the page.",
                           404, "mr_report_not_found")
        year = mr_sales.current_year() if start_year is None else start_year
        start, end = mr_sales.bounds(year, period)
        selections = []
        for kind in KINDS:
            model = SOURCES[kind].Order
            free = model.id.in_(select(FreeKitUse.order_id)) if kind == "Kit" else false()
            selections.append(select(literal(kind).label("kind"), model.id.label("id"),
                model.number.label("number"), model.date.label("date"),
                model.status.label("status"), free.label("free")).where(
                    model.mr_id == linked, model.date.between(start, end),
                    model.status.notin_(UNCOUNTED)))
        listed = union_all(*selections).subquery()
        total = db.scalar(select(func.count()).select_from(listed))
        if total > mr_sales.SCAN_LIMIT:
            raise ImmError("Too many orders. Choose a shorter period.", 422, "mr_reports_limit")
        # Portal listing order: oldest first, fulfilment statuses last.
        fulfilled = case((listed.c.status.in_(mr_sales.APPROVED), 1), else_=0)
        rows = db.execute(select(listed).order_by(fulfilled, listed.c.date, listed.c.number,
                                                  listed.c.id).offset(offset).limit(limit))
        return dict(mrId=str(current.mr.id), reportMrId=str(linked), startYear=year, period=period,
                    total=total, offset=offset, limit=limit, items=[dict(
                        number=row.number, kind=row.kind, date=row.date.isoformat(),
                        status=presented_status(row.status), freeKit=bool(row.free)) for row in rows])
    return transaction(db, actor, work)
