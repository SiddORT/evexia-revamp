"""Read-only Super Admin Sales Target Report: one row per current MR.

No formulas of its own. Achieved is the MR Targets page's calculation
(order_reporting.project over the MR's own orders plus quarterly history), Total
sales is the Admin Dashboard's "Total Sales" projection split by owner, and
Target set is the MR's own saved active target, never direct reports'.
"""
from datetime import date
from decimal import Decimal, localcontext

from sqlalchemy import case, extract, func, select, union
from sqlalchemy.exc import SQLAlchemyError

from app.services import report_access
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.mr_models import MRDirectory, MRZoneAssignment
from app.db.sales_target_models import SalesAchievementHistory as History, SalesTarget
from app.db.zone_models import Zone
from app.services import mr_orders, mr_sales, settlements
from app.services import order_details_report as base
from app.services.achievement_history import aggregate
from app.services.directory_runtime import crypto_scope
from app.services.free_kits import chargeable_clause
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_reporting import KINDS, project
from app.services.shipments import SOURCES

UNAVAILABLE = "Unavailable"
ZERO = settlements.ZERO
QUARTERS = ("q1", "q2", "q3", "q4")
MAX_RANGE_YEARS = 10
NOTE_ORDER_TYPE = ("Quarterly history is left out of Achieved because it has no order type.")
NOTE_PARTIAL = ("Quarterly history is left out of Achieved for quarters that the date range "
                "covers only partly.")


def fail(message, status=422, code="sales_target_report"):
    raise ImmError(message, status, code)


def read(db, actor, work, *, export=False):
    """Authorize (which also serializes against financial writers), read, release."""
    try:
        report_access.authorize(db, actor, "report_sales_target", export=export)
        with crypto_scope(db) as keys, localcontext() as context:
            context.prec = 50
            result = work(keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("The Sales Target Report could not be read. Retry.", 503, "sales_target_report_unavailable")
    except Exception:
        db.rollback()
        raise


# --- period ------------------------------------------------------------------

def resolve_period(filters):
    """The dates to total, and each (financial year, quarter, fully covered) touched."""
    start, end = filters.get("date_from"), filters.get("date_to")
    if start or end:
        if not (start and end):
            fail("Choose both From and To dates.", 422, "sales_target_report_dates")
        if start > end:
            fail("From date must be on or before To date.", 422, "sales_target_report_dates")
        if start.year < 1900 or end.year > 9000 or end.year - start.year > MAX_RANGE_YEARS:
            fail(f"Choose a date range of at most {MAX_RANGE_YEARS} years.", 422, "sales_target_report_dates")
        quarters = []
        for year in range(start.year - 1, end.year + 1):
            for quarter in QUARTERS:
                first, last = mr_sales.bounds(year, quarter)
                if first <= end and last >= start:
                    quarters.append((year, quarter, start <= first and last <= end))
        return dict(mode="range", year=None, period=None, start=start, end=end, quarters=quarters)
    year = filters.get("year") or mr_sales.current_year()
    period = filters.get("period") or "all"
    start, end = mr_sales.bounds(year, period)
    selected = QUARTERS if period == "all" else (period.lower(),)
    return dict(mode="quarter", year=year, period=period, start=start, end=end,
                quarters=[(year, quarter, True) for quarter in selected])


# --- MRs and their saved territory -------------------------------------------

def _name(row):
    try:
        return row.name
    except EVIDENCE_ERRORS:
        return UNAVAILABLE


def _labels(db, model, ids):
    ids = list(ids)
    result = {}
    for start in range(0, len(ids), 1000):
        result.update(db.execute(select(model.id, model.name).where(
            model.id.in_(ids[start:start + 1000]))).all())
    return result


def assigned_mrs(db, filters, *, include_deleted=False):
    """`matching_mrs` without territory or personal names, for id-only callers."""
    query = select(MRDirectory)
    if not include_deleted:  # Historical order reports keep deleted MRs' orders.
        query = query.where(MRDirectory.deleted_at.is_(None))
    if filters.get("mr_id"):
        query = query.where(MRDirectory.id == filters["mr_id"])
    rows = list(db.scalars(query))
    assignments = {}
    for member, zone in db.execute(select(MRZoneAssignment.mr_id, MRZoneAssignment.zone_id)
                                   .order_by(MRZoneAssignment.mr_id, MRZoneAssignment.position)):
        assignments.setdefault(member, []).append(zone)
    result = []
    for row in rows:
        zones = assignments.get(row.id) or ([row.zoneId] if row.zoneId else [])
        headquarters = list(row.hqIds or []) or ([row.hq] if row.hq else [])
        areas = list(row.areaIds or [])
        if all(not filters.get(key) or filters[key] in values for key, values in (
                ("zone_id", zones), ("hq_id", headquarters), ("area_id", areas))):
            result.append(dict(row=row, zones=zones, headquarters=headquarters, areas=areas,
                               assigned=dict(zoneIds=[str(v) for v in zones], hqIds=[str(v) for v in headquarters],
                                             areaIds=[str(v) for v in areas])))
    return result


def matching_mrs(db, filters, *, include_deleted=False):
    """Non-deleted MRs whose current saved assignments match every filter."""
    result = assigned_mrs(db, filters, include_deleted=include_deleted)
    for key, model in (("zones", Zone), ("headquarters", Headquarter), ("areas", HeadquarterArea)):
        labels = _labels(db, model, {identity for entry in result for identity in entry[key]})
        for entry in result:
            entry[key] = [labels.get(identity) or UNAVAILABLE for identity in entry[key]]
    for entry in result:
        entry["name"] = _name(entry["row"])
    result.sort(key=lambda e: (e["name"].casefold(), str(e["row"].id)))
    return result


# --- figures -----------------------------------------------------------------

def _target_rows(db, ids, period):
    years = sorted({year for year, _, _ in period["quarters"]})
    return {(r.mrId, r.startYear): r for r in db.scalars(select(SalesTarget).where(
        SalesTarget.mrId.in_(ids), SalesTarget.startYear.in_(years),
        SalesTarget.deleted_at.is_(None), SalesTarget.status == "active"))}


def _targets(db, ids, period, rows=None):
    """Own active target per MR; None unless every touched year has one."""
    years = sorted({year for year, _, _ in period["quarters"]})
    if rows is None:
        rows = _target_rows(db, ids, period)
    return {identity: None if any((identity, year) not in rows for year in years) else
            sum((getattr(rows[(identity, year)], quarter) for year, quarter, _ in period["quarters"]), ZERO)
            for identity in ids}


def _history_rows(db, ids, period):
    """The latest saved history per MR and financial year."""
    years = sorted({year for year, _, _ in period["quarters"]})
    latest = db.scalars(select(History).where(History.mr_id.in_(ids), History.start_year.in_(years))
                        .distinct(History.mr_id, History.start_year)
                        .order_by(History.mr_id, History.start_year, History.version.desc()))
    return {(r.mr_id, r.start_year): r for r in latest}


def _history(db, ids, period, order_type, rows=None):
    """History net per MR, and the note to show when saved history is left out."""
    if rows is None:
        rows = _history_rows(db, ids, period)
    net, omitted = dict.fromkeys(ids, ZERO), False
    for identity in ids:
        for year, quarter, whole in period["quarters"]:
            row = rows.get((identity, year))
            if row is None or getattr(row, f"{quarter}_sales") is None:
                continue
            if order_type or not whole:
                omitted = True
                continue
            sales, returns = aggregate(row, quarter)
            net[identity] += sales - returns
    note = None
    if omitted:
        note = NOTE_ORDER_TYPE if order_type else NOTE_PARTIAL
    return net, note


def _achieved(db, ids, period, kinds, single, budget):
    """Order achievement per MR; None where the saved evidence is incomplete."""
    projection = project(db, period["start"], period["end"], mr_ids=ids, kinds=kinds, budget=budget,
                         manifest_filters=dict(mrId=single, zoneId=None, kind=None, status=None))
    result = dict.fromkeys(ids, ZERO)
    for kind in kinds:
        family = projection[kind]
        unattributed = (family["failed"] or not family["manifest"] or (
            not family["achieved"]["complete"]
            and all(item["amount"] is not None for item in family["items"])))
        if unattributed:
            return dict.fromkeys(ids)
        for item in family["items"]:
            owner = item["owner"]
            if item["amount"] is None:
                result[owner] = None
            elif result[owner] is not None:
                result[owner] += Decimal(item["amount"])
    return result


def _total_sales(db, ids, period, kinds, order_type, single, budget):
    """The Dashboard's Total Sales for each owner, with its deleted-record exclusions."""
    projection = project(db, period["start"], period["end"], budget=budget,
                         filters=dict(mrId=single, zoneId=None, kind=order_type, status=None))
    result = dict.fromkeys(ids, ZERO)
    for kind in kinds:
        family = projection[kind]
        sales = family["owner_sales"]
        if family["failed"] or not family["manifest"] or (
                not family["totals"]["totalSales"]["complete"]
                and all(value["complete"] for value in sales.values())):
            return dict.fromkeys(ids)
        for identity in ids:
            value = sales.get(identity)
            if value is None:
                continue
            if not value["complete"]:
                result[identity] = None
            elif result[identity] is not None:
                result[identity] += Decimal(value["amount"])
    return result


def _order_count(db, ids, period, kinds):
    total = 0
    for kind in kinds:
        model = SOURCES[kind].Order
        clauses = [model.mr_id.in_(ids), model.status.in_(mr_sales.APPROVED),
                   model.date >= period["start"], model.date <= period["end"]]
        if kind == "Kit":
            clauses.append(chargeable_clause(model))
        total += db.scalar(select(func.count()).select_from(model).where(*clauses))
    return total


def _money(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


def collect(db, filters):
    """Every matching MR row plus totals over all of them."""
    period = resolve_period(filters)
    order_type = filters.get("order_type")
    kinds = (order_type,) if order_type else KINDS
    entries = matching_mrs(db, filters)
    ids = [entry["row"].id for entry in entries]
    targets, achieved, sales, note, orders = {}, {}, {}, None, 0
    if ids:
        budget = base._budget()
        single = str(ids[0]) if len(ids) == 1 else None
        targets = _targets(db, ids, period)
        history, note = _history(db, ids, period, order_type)
        achieved = _achieved(db, ids, period, kinds, single, budget)
        achieved = {i: None if v is None else v + history[i] for i, v in achieved.items()}
        sales = _total_sales(db, ids, period, kinds, order_type, single, budget)
        orders = _order_count(db, ids, period, kinds)
    rows = [dict(key=str(identity), mr=dict(name=entry["name"], code=entry["row"].employeeCode or ""),
                 zones=entry["zones"], headquarters=entry["headquarters"], areas=entry["areas"],
                 target=None if targets[identity] is None else settlements.fmt(targets[identity]),
                 achieved=_money(achieved[identity]), totalSales=_money(sales[identity]))
            for identity, entry in zip(ids, entries)]
    saved_targets = [v for v in targets.values() if v is not None]
    summary = dict(
        mrCount=len(ids),
        target=settlements.fmt(sum(saved_targets, ZERO)) if saved_targets else None,
        achieved=_money(None if any(v is None for v in achieved.values())
                        else sum(achieved.values(), ZERO)),
        orderCount=orders)
    shown = dict(mode=period["mode"], year=period["year"], period=period["period"],
                 dateFrom=period["start"].isoformat(), dateTo=period["end"].isoformat(),
                 orderType=order_type)
    return rows, summary, shown, note


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        rows, summary, period, note = collect(db, filters)
        return dict(items=rows[offset:offset + limit], total=len(rows), offset=offset, limit=limit,
                    summary=summary, period=period, historyNote=note)
    return read(db, actor, work)


def option_lists(db):
    """MRs, territory and financial years; the caller authorizes."""
    mrs = [dict(id=str(row.id), name=f"{_name(row)} ({row.employeeCode})")
           for row in db.scalars(select(MRDirectory).where(MRDirectory.deleted_at.is_(None)))]
    mrs.sort(key=lambda m: (m["name"].casefold(), m["id"]))
    zones = db.execute(select(Zone.id, Zone.name).where(Zone.deleted_at.is_(None))
                       .order_by(Zone.name, Zone.id)).all()
    headquarters = db.execute(select(Headquarter.id, Headquarter.name, Headquarter.zone_id)
                              .where(Headquarter.deleted_at.is_(None))
                              .order_by(Headquarter.name, Headquarter.id)).all()
    areas = db.execute(select(HeadquarterArea.id, HeadquarterArea.name, HeadquarterArea.headquarter_id)
                       .where(HeadquarterArea.deleted_at.is_(None))
                       .order_by(HeadquarterArea.name, HeadquarterArea.id)).all()
    selections = [select(SalesTarget.startYear.label("year")).where(SalesTarget.deleted_at.is_(None)),
                  select(History.start_year.label("year"))]
    for source in SOURCES.values():
        day = source.Order.date
        year = extract("year", day) - case((extract("month", day) < 4, 1), else_=0)
        selections.append(select(year.label("year")))
    current = mr_sales.current_year()
    years = {int(y) for y in db.scalars(select(union(*selections).subquery().c.year))
             if y is not None and 1900 <= y <= 9000}
    return dict(
        mrs=mrs, currentYear=current, years=sorted(years | {current}, reverse=True),
        zones=[dict(id=str(i), name=n) for i, n in zones],
        headquarters=[dict(id=str(i), name=n, zoneId=str(z) if z else None) for i, n, z in headquarters],
        areas=[dict(id=str(i), name=n, hqId=str(h)) for i, n, h in areas])


def options(db, actor):
    return read(db, actor, lambda keys: option_lists(db))


def export_rows(db, actor, filters, *, scope, keys_selected, limit):
    """Rows and period for a complete file, or a clear failure."""
    def work(keys):
        rows, _, period, note = collect(db, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            rows = [row for row in rows if row["key"] in wanted]
            if len(rows) != len(wanted):
                fail("Some selected MRs no longer match. No file was created. Select the MRs again.",
                     409, "sales_target_report_selection")
        if not rows:
            fail("No MRs to export.", 422, "sales_target_report_empty")
        if len(rows) > limit:
            fail(f"An export holds at most {limit:,} MRs. Narrow the filters or select fewer MRs.",
                 422, "sales_target_report_export_limit")
        return rows, period, note
    return read(db, actor, work, export=True)
