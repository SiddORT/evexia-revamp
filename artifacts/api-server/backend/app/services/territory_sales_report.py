"""Read-only Super Admin Territory Sales Summary.

No formulas of its own. Order counts, sales, due, eligibility and exclusions are
the Admin Dashboard's; collected is the saved payments on the included orders.
Territory is the order MR's CURRENT saved assignments, never the Doctor's or the
order's saved names. None means "Unavailable", never zero.
"""
from datetime import date
from decimal import Decimal, localcontext

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.services import mr_orders, mr_sales, settlements
from app.services import order_details_report as base
from app.services import sales_target_report as targets
from app.services.admin_dashboard_scope import clauses, normalized
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.order_reporting import KINDS, project
from app.services.shipments import SOURCES

ZERO = settlements.ZERO
UNAVAILABLE = "Unavailable"
LEVELS = ("zone", "hq", "area")
MONEY = ("sales", "verified", "unverified", "due")
FIGURES = ("orders", *MONEY)
FIGURE_LABELS = {"orders": "Order count", "sales": "Sales", "verified": "Collected (verified)",
                 "unverified": "Collected (unverified)", "due": "Due"}
TYPE_LABELS = {"IT": "Immunotherapy", "Kit": "KIT", "SPT": "SPT", "Lupin": "Lupin"}
# Group keys that are not a saved territory, and how each is named per level.
SPECIAL = {
    "zone": {"multiple": "Multiple Zones", "unassigned": "Unassigned"},
    "hq": {"multiple": "Multiple HQs", "zone-wide": "Zone-wide", "unassigned": "Unassigned"},
    "area": {"multiple": "Multiple Areas", "hq-wide": "HQ-wide", "zone-wide": "Zone-wide",
             "unassigned": "Unassigned"},
}
RANK = {"multiple": 1, "hq-wide": 2, "zone-wide": 3, "unassigned": 4}
UNASSIGNED = ("unassigned",) * 3
MAX_RANGE_YEARS = 10


def fail(message, status=422, code="territory_sales_report"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    """Authorize (which also serializes against financial writers), read, release."""
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db), localcontext() as context:
            context.prec = 50
            result = work()
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("The Territory Sales Summary could not be read. Retry.", 503,
             "territory_sales_report_unavailable")
    except Exception:
        db.rollback()
        raise


def resolve_period(filters):
    """Order dates; both omitted means the current April-March financial year."""
    start, end = filters.get("date_from"), filters.get("date_to")
    if not start and not end:
        return mr_sales.bounds(mr_sales.current_year(), "all")
    if not (start and end):
        fail("Choose both From and To dates.", 422, "territory_sales_report_dates")
    if start > end:
        fail("From date must be on or before To date.", 422, "territory_sales_report_dates")
    if start.year < 1900 or end.year > 9000 or end.year - start.year > MAX_RANGE_YEARS:
        fail(f"Choose a date range of at most {MAX_RANGE_YEARS} years.", 422,
             "territory_sales_report_dates")
    return start, end


# --- territory ---------------------------------------------------------------

def territory_path(zones, headquarters, areas):
    """(Zone, HQ, Area) group keys. Several assignments are never split or picked from."""
    zones, headquarters, areas = (list(dict.fromkeys(v)) for v in (zones, headquarters, areas))
    if not zones:
        return UNASSIGNED
    zone = "multiple" if len(zones) > 1 else zones[0]
    hq = "multiple" if len(headquarters) > 1 else headquarters[0] if headquarters else "zone-wide"
    area = ("multiple" if len(areas) > 1 else areas[0] if areas
            else "hq-wide" if headquarters else "zone-wide")
    return zone, hq, area


def _paths(db):
    """Group path per current MR, and the names of the saved territories in them."""
    paths = {}
    for entry in targets.matching_mrs(db, {}):
        assigned = entry["assigned"]
        paths[entry["row"].id] = territory_path(assigned["zoneIds"], assigned["hqIds"], assigned["areaIds"])
    names = []
    for position, (level, model) in enumerate(zip(LEVELS, (Zone, Headquarter, HeadquarterArea))):
        ids = list({path[position] for path in paths.values() if path[position] not in SPECIAL[level]})
        found = {}
        for start in range(0, len(ids), 1000):
            found.update({str(identity): name for identity, name in db.execute(
                select(model.id, model.name).where(model.id.in_(ids[start:start + 1000])))})
        names.append(found)
    return paths, names


# --- figures -----------------------------------------------------------------

def _add(left, right):
    return None if left is None or right is None else left + right


def _order_counts(db, query, kinds, start, end):
    """The Dashboard's order count per owner; a kind is None if any status is unknown."""
    result = {}
    for kind in kinds:
        model = SOURCES[kind].Order
        counts = {}
        for owner, status, count in db.execute(select(model.mr_id, model.status, func.count()).where(
                *clauses(model, query, start, end)).group_by(model.mr_id, model.status)):
            try:
                normalized(status)
            except ImmError:
                counts = None
                break
            counts[owner] = counts.get(owner, 0) + count
        result[kind] = counts
    return result


def _owner_figures(db, query, kinds, start, end):
    """({owner: {kind: {figure: value}}}, figures lost for every owner)."""
    projection = project(db, start, end, filters=query, budget=base._budget())
    counts = _order_counts(db, query, kinds, start, end)
    lost, owners = set(), set()
    for kind in kinds:
        family = projection[kind]
        totals = family["totals"]
        # An incomplete total that no owner explains cannot be attributed to anyone.
        if family["failed"] or not family["manifest"] or (
                not totals["totalSales"]["complete"]
                and all(v["complete"] for v in family["owner_sales"].values())):
            lost.add((kind, "sales"))
        if kind != "Lupin" and (family["failed"] or (
                not totals["dueAmount"]["complete"]
                and all(v["complete"] for v in family["owner_due"].values()))):
            lost.add((kind, "due"))
        if family["failed"] or (kind == "SPT" and not family["manifest"]):
            lost.update(((kind, "verified"), (kind, "unverified")))
        if counts[kind] is None:
            lost.add((kind, "orders"))
        owners.update(family["owner_sales"], family["owner_due"], family["owner_collected"],
                      counts[kind] or ())

    def money(kind, figure, values, owner, key="amount"):
        if (kind, figure) in lost:
            return None
        value = values.get(owner)
        if value is None:
            return ZERO
        return Decimal(value[key]) if value["complete"] else None

    result = {}
    for owner in owners:
        result[owner] = {kind: dict(
            orders=None if counts[kind] is None else counts[kind].get(owner, 0),
            sales=money(kind, "sales", projection[kind]["owner_sales"], owner),
            verified=money(kind, "verified", projection[kind]["owner_collected"], owner, "verified"),
            unverified=money(kind, "unverified", projection[kind]["owner_collected"], owner, "unverified"),
            due=ZERO if kind == "Lupin" else money(kind, "due", projection[kind]["owner_due"], owner))
            for kind in kinds}
    return result, lost


def _empty(kinds):
    return {kind: dict(orders=0, **dict.fromkeys(MONEY, ZERO)) for kind in kinds}


def _merge(target, source):
    for kind, values in source.items():
        for figure in FIGURES:
            target[kind][figure] = _add(target[kind][figure], values[figure])


def _total(by_kind, figure):
    # Lupin never carries a Due, so a Lupin-only view has none to show.
    values = [v[figure] for kind, v in by_kind.items() if not (figure == "due" and kind == "Lupin")]
    if not values:
        return False
    return None if any(v is None for v in values) else sum(values, 0 if figure == "orders" else ZERO)


def _shown(figure, value):
    """False is not applicable (a dash); None is unknown."""
    if value is False:
        return None
    if value is None:
        return UNAVAILABLE
    return value if figure == "orders" else settlements.fmt(value)


def _present(by_kind):
    result = {}
    for figure in FIGURES:
        shown = {kind: _shown(figure, False if figure == "due" and kind == "Lupin" else values[figure])
                 for kind, values in by_kind.items()}
        result[figure] = dict(total=_shown(figure, _total(by_kind, figure)), byType=shown)
    return result


def _sorted(rows, sort, direction):
    """Unknown figures stay last in both directions; names break ties."""
    rows.sort(key=lambda row: row["order"])
    if sort == "territory":
        if direction == "desc":
            rows.reverse()
        return rows
    known, unknown = [], []
    for row in rows:
        value = _total(row["by_kind"], sort)
        (unknown if value is None or value is False else known).append(row)
    known.sort(key=lambda row: _total(row["by_kind"], sort), reverse=direction == "desc")
    return known + unknown


def collect(db, filters):
    """Every matching territory row plus totals over all of them."""
    start, end = resolve_period(filters)
    view = filters.get("view") or "zone"
    depth = LEVELS.index(view) + 1
    order_type = filters.get("order_type")
    kinds = (order_type,) if order_type else KINDS
    paths, names = _paths(db)
    wanted = [(position, filters[f"{level}_id"]) for position, level in enumerate(LEVELS)
              if filters.get(f"{level}_id")]

    def matches(path):
        return all(path[position] == value for position, value in wanted)

    # Unassigned includes orders with no directory MR, which no owner list can name.
    owners = ([identity for identity, path in paths.items() if matches(path)]
              if wanted and "unassigned" not in (value for _, value in wanted) else None)
    mr_id = filters.get("mr_id")
    query = dict(mrId=str(mr_id) if mr_id else None, zoneId=None, kind=order_type, status=None,
                 mrIds=owners)
    figures, lost = _owner_figures(db, query, kinds, start, end)

    def label(position, key):
        return SPECIAL[LEVELS[position]].get(key) or names[position].get(key) or UNAVAILABLE

    groups = {}
    for owner, values in figures.items():
        path = paths.get(owner, UNASSIGNED)
        if not matches(path) or all(v[f] == 0 and v[f] is not None for v in values.values() for f in FIGURES):
            continue
        _merge(groups.setdefault(path[:depth], _empty(kinds)), values)
    term = (filters.get("search") or "").strip().casefold()
    rows, totals = [], _empty(kinds)
    for path, by_kind in groups.items():
        labels = [label(position, key) for position, key in enumerate(path)]
        if term and not any(term in value.casefold() for value in labels):
            continue
        _merge(totals, by_kind)
        rows.append(dict(
            path=path, labels=labels, by_kind=by_kind,
            order=tuple((RANK.get(key, 0), value.casefold(), key) for key, value in zip(path, labels))))
    for kind, figure in lost:
        totals[kind][figure] = None
    rows = _sorted(rows, filters.get("sort") or "territory", filters.get("direction") or "asc")
    return rows, totals, (start, end), view


def present_row(row):
    territory = {level: dict(key=key, name=name)
                 for level, key, name in zip(LEVELS, row["path"], row["labels"])}
    return dict(key="/".join(row["path"]), **territory, **_present(row["by_kind"]))


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work():
        rows, totals, (start, end), view = collect(db, filters)
        return dict(items=[present_row(row) for row in rows[offset:offset + limit]], total=len(rows),
                    offset=offset, limit=limit, summary=_present(totals), view=view,
                    dateFrom=start.isoformat(), dateTo=end.isoformat())
    return read(db, actor, work)


def options(db, actor):
    def work():
        lists = targets.option_lists(db)
        return {key: lists[key] for key in ("mrs", "zones", "headquarters", "areas")}
    return read(db, actor, work)


def _applied(db, filters, start, end):
    """The applied filters as (label, value) pairs for the files."""
    def territory(level, model):
        key = filters.get(f"{level}_id")
        if not key:
            return "All"
        return SPECIAL[level].get(key) or db.scalar(select(model.name).where(model.id == key)) or UNAVAILABLE

    mr = "All"
    if filters.get("mr_id"):
        row = db.get(MRDirectory, filters["mr_id"])
        mr = f"{targets._name(row)} ({row.employeeCode})" if row else UNAVAILABLE
    sort = filters.get("sort") or "territory"
    direction = "Descending" if filters.get("direction") == "desc" else "Ascending"
    return dict(
        start=start.isoformat(), end=end.isoformat(),
        lines=[("View", {"zone": "Zone", "hq": "HQ", "area": "Area"}[filters.get("view") or "zone"]),
               ("Order type", TYPE_LABELS.get(filters.get("order_type"), "All")),
               ("Zone", territory("zone", Zone)), ("HQ", territory("hq", Headquarter)),
               ("Area", territory("area", HeadquarterArea)), ("MR", mr),
               ("Search", (filters.get("search") or "").strip() or "—"),
               ("Sort", f"{FIGURE_LABELS.get(sort, 'Territory')}, {direction}")])


def export_data(db, actor, filters):
    """Every filtered row, the totals and the applied filters, or a clear failure."""
    def work():
        rows, totals, (start, end), view = collect(db, filters)
        if not rows:
            fail("No territories to export.", 422, "territory_sales_report_empty")
        return ([present_row(row) for row in rows], _present(totals),
                _applied(db, filters, start, end), view)
    return read(db, actor, work)
