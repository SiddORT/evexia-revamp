"""Read-only MR achievement over saved ownership, date and exact monetary facts."""
from datetime import date, datetime
from decimal import Decimal, ROUND_HALF_UP, localcontext
from zoneinfo import ZoneInfo
from sqlalchemy import case, extract, literal, select, union
from sqlalchemy.exc import SQLAlchemyError
from app.db.sales_target_models import SalesTarget
from app.services import mr_orders
from app.services.directory_runtime import crypto_scope
from app.services.directory_inventory import DirectoryCryptoError
from app.services.immunotherapy import ImmError
from app.services.order_lifecycle import status
from app.services.settlements import saved_total, fmt
from app.services.shipments import SOURCES
from app.services import achievement_history
from app.db.sales_target_models import SalesAchievementHistory

SCAN_LIMIT = 20000
APPROVED = ("Approved", "In process", "Shipped", "Delivered")
ZERO = Decimal("0.00")


def current_year():
    today = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    return today.year if today.month >= 4 else today.year - 1


def bounds(year, period):
    if period == "all":
        return date(year, 4, 1), date(year + 1, 3, 31)
    quarter = int(period[1])
    month = {1: 4, 2: 7, 3: 10, 4: 1}[quarter]
    start = date(year + (quarter == 4), month, 1)
    end = date(year + 1, 3, 31) if quarter == 4 else date(year, month + 2, 31 if quarter == 3 else 30)
    return start, end


def percentage(amount, target):
    if target is None or target <= 0:
        return None
    return format((amount * 100 / target).quantize(Decimal(".01"), rounding=ROUND_HALF_UP), ".2f")


def target_for_year(db, mr_id, year):
    # Live rows precede retained deletions. Shared by Dashboard and Targets.
    row = db.scalar(select(SalesTarget).where(
        SalesTarget.mrId == mr_id, SalesTarget.startYear == year
    ).order_by(SalesTarget.deleted_at.asc().nulls_first(), SalesTarget.updated_at.desc(),
               SalesTarget.id).limit(1))
    state = "missing" if row is None else "deleted" if row.deleted_at else row.status
    return row, state


def achievement_amount(kind, saved):
    """KIT alone uses independent saved Parking, never invoice/contribution facts."""
    if kind == "Kit":
        from app.services.free_kits import is_free
        if is_free(saved):
            return ZERO  # Achievement exclusion, not an invoice or pricing snapshot.
        from app.services.settlements import exact
        parking = saved.get("businessParking")
        return None if parking is None else exact(parking)
    if kind == "IT":
        from app.services.immunotherapy_financials import bases
        return bases(saved)[2]
    if kind == "SPT":
        return None  # Requires verified payment-date and issue-date credit history.
    return saved_total(kind, saved)


def achievement_summary(year, period, target_row, target_state, history, known, unavailable, total, rollup=None):
    """Internal aggregate projection, independent of actor/record access."""
    if target_state == "active":
        own_target = target_row.annual_target if period == "all" else getattr(target_row, period.lower())
        direct_report_count = rollup["count"] if rollup else 0
        direct_report_target = (rollup["annual"] if period == "all" else rollup[period.lower()]) if rollup else ZERO
        target = own_target + direct_report_target
    else:
        own_target = None
        direct_report_count = 0
        direct_report_target = None
        target = None
    start, end = bounds(year, period)
    components = achievement_history.components(history, period, known)
    combined = Decimal(components["knownSales"])
    return dict(period=period, dateFrom=start.isoformat(), dateTo=end.isoformat(),
                targetState=target_state, target=fmt(target) if target is not None else None,
                ownTarget=fmt(own_target) if own_target is not None else None,
                directReportTarget=fmt(direct_report_target) if direct_report_target is not None else None,
                directReportCount=direct_report_count,
                **components, complete=unavailable == 0, unavailableOrders=unavailable, total=total,
                remaining=fmt(max(ZERO, target - combined))
                if unavailable == 0 and target is not None else None,
                percentage=percentage(combined, target) if unavailable == 0 else None)


def transaction(db, actor, work):
    try:
        # Reuse order identity/graph checks and the shared financial/lifecycle lock.
        # No admin fallback and no caller-supplied MR selector.
        current = mr_orders.authorize(db, actor)
        if current.role != "mr":
            raise ImmError("Only authenticated MRs may read their sales achievement.", 403, "access_denied")
        with localcontext() as ctx:
            ctx.prec = 50
            result = work(current)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        raise ImmError("Sales achievement is unavailable. Refresh or retry.", 503, "mr_sales_unavailable") from None
    except Exception:
        db.rollback()
        raise


def years(db, actor, offset=0, limit=50):
    def work(current):
        selections = [select(literal(current_year()).label("year")),
                      select(SalesTarget.startYear.label("year")).where(SalesTarget.mrId == current.mr.id),
                      select(SalesAchievementHistory.start_year.label("year")).where(
                          SalesAchievementHistory.mr_id == current.mr.id)]
        for source in SOURCES.values():
            model = source.Order
            year = extract("year", model.date) - case((extract("month", model.date) < 4, 1), else_=0)
            selections.append(select(year.label("year")).where(model.mr_id == current.mr.id))
        from app.db.settlement_models import SettlementBatch
        from app.db.credit_note_models import CreditNote
        for model in (SettlementBatch, CreditNote):
            year = extract("year", model.date) - case((extract("month", model.date) < 4, 1), else_=0)
            # Linked-order ownership, not credit issue-time ownership, controls exposure.
            if model is CreditNote:
                spt = SOURCES["SPT"].Order
                selections.append(select(year.label("year")).join(spt, spt.id == model.order_id)
                    .where(model.kind == "SPT", spt.mr_id == current.mr.id))
            else:
                selections.append(select(year.label("year")).where(model.mr_id == current.mr.id))
        # At most 9,998 possible financial years, grouped in SQL; no order
        # documents or other MRs' historical periods are downloaded.
        choices = union(*selections).subquery()
        from sqlalchemy import func
        valid = select(choices.c.year).where(choices.c.year.between(1, 9998))
        total = db.scalar(select(func.count()).select_from(valid.subquery()))
        items = [int(y) for y in db.scalars(valid.order_by(choices.c.year.desc()).offset(offset).limit(limit))]
        return dict(items=items, total=total, offset=offset, limit=limit, currentYear=current_year())
    return transaction(db, actor, work)


def reporting(db, actor, start_year=None, period="all", offset=0, limit=25, search=""):
    def work(current):
        year = start_year if start_year is not None else current_year()
        start, end = bounds(year, period)
        # Active/inactive live records take precedence over retained deletions.
        target_row, target_state = target_for_year(db, current.mr.id, year)
        own_target = None
        direct_report_target = None
        direct_report_count = 0
        target = None
        if target_state == "active":
            from app.services.sales_targets import direct_report_rollups
            rollup = direct_report_rollups(db, [(current.mr.id, year)])[(current.mr.id, year)]
            own_target = target_row.annual_target if period == "all" else getattr(target_row, period.lower())
            direct_report_target = rollup["annual"] if period == "all" else rollup[period.lower()]
            direct_report_count = rollup["count"]
            target = own_target + direct_report_target
        from app.services.order_reporting import project, achievement_rows
        projection = project(db, start, end, mr_ids=[current.mr.id])
        items, known, unavailable = achievement_rows(projection, start, end)
        items = [{k: v for k, v in item.items() if k != "owner"} | dict(
            contribution=percentage(Decimal(item["amount"]), target) if item["amount"] is not None else None)
            for item in items]
        complete = unavailable == 0
        history = achievement_history.latest(db, current.mr.id, year)
        components = achievement_history.components(history, period, known)
        combined = Decimal(components["knownSales"])
        query = search.strip()
        type_labels = {"IT": "Immunotherapy", "Kit": "Kits & Consumables", "SPT": "SPT", "Lupin": "Lupin"}
        filtered_items = [item for item in items if not query or any(
            query.casefold() in value.casefold()
            for value in (
                item["number"], item["kind"], type_labels[item["kind"]],
                item["classification"] or "", item["date"], item["status"],
            )
        )]
        return dict(mrId=str(current.mr.id), startYear=year, currentYear=current_year(), period=period,
                    dateFrom=start.isoformat(), dateTo=end.isoformat(), targetState=target_state,
                    target=fmt(target) if target is not None else None,
                    ownTarget=fmt(own_target) if own_target is not None else None,
                    directReportTarget=fmt(direct_report_target) if direct_report_target is not None else None,
                    directReportCount=direct_report_count, **components,
                    complete=complete, unavailableOrders=unavailable,
                    remaining=fmt(max(ZERO, target - combined)) if complete and target is not None else None,
                    percentage=percentage(combined, target) if complete else None,
                    search=query, filteredTotal=len(filtered_items), total=len(items),
                    items=filtered_items[offset:offset + limit], offset=offset, limit=limit)
    return transaction(db, actor, work)
