"""The fixed, read-only lookups Talk to Data may run.

The AI only picks a lookup and its arguments; it never writes a query. Every
lookup calls the existing report service, which revalidates the asker and their
permission itself, and returns only whitelisted figures: no Patient or Doctor
identity and nobody's contact details.
"""
import uuid
from datetime import date, datetime, timedelta
from decimal import Decimal
from time import monotonic
from zoneinfo import ZoneInfo

from sqlalchemy import func, select

from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.services import admin_dashboard, inventory, inventory_expiry, low_stock, mr_mini_dashboard, mr_sales
from app.services.capability_policy import is_super_admin, readable
from app.services.directory_runtime import crypto_scope, read_name
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard import begin_snapshot

SUPER_ADMIN = "super_admin"  # requirement marker for Super Admin only reports
PERIODS = ("today", "this_month", "last_month", "this_quarter", "last_quarter",
           "this_financial_year", "last_financial_year", "custom")
KINDS = ("IT", "Kit", "SPT", "Lupin")
KIND_LABELS = {"IT": "Immunotherapy", "Kit": "KIT", "SPT": "SPT", "Lupin": "Lupin"}
STATUSES = ("Pending", "In process", "Shipped", "Delivered", "Rejected", "Returned")
MAX_DAYS = 5 * 366
MAX_ROWS = 25


class LookupInvalid(Exception):
    """A safe explanation the AI may use to correct its arguments."""


def today():
    return datetime.now(ZoneInfo("Asia/Kolkata")).date()


def allowed(identity, requirement):
    return is_super_admin(identity) if requirement == SUPER_ADMIN else readable(identity, requirement)


# --- arguments ---------------------------------------------------------------

def _month_end(value):
    return (value.replace(day=28) + timedelta(days=4)).replace(day=1) - timedelta(days=1)


def period_bounds(args):
    """(from, to) computed here, never by the AI. Financial years start 1 April."""
    name = args.get("period") or "this_financial_year"
    now = today()
    if name == "today":
        return now, now
    if name == "this_month":
        return now.replace(day=1), now
    if name == "last_month":
        end = now.replace(day=1) - timedelta(days=1)
        return end.replace(day=1), end
    if name in ("this_quarter", "last_quarter"):
        start = date(now.year, (now.month - 1) // 3 * 3 + 1, 1)
        if name == "this_quarter":
            return start, now
        end = start - timedelta(days=1)
        return date(end.year, end.month - 2, 1), end
    year = now.year if now.month >= 4 else now.year - 1
    if name == "this_financial_year":
        return date(year, 4, 1), date(year + 1, 3, 31)
    if name == "last_financial_year":
        return date(year - 1, 4, 1), date(year, 3, 31)
    if name == "custom":
        try:
            start = date.fromisoformat(str(args.get("date_from")))
            end = date.fromisoformat(str(args.get("date_to")))
        except ValueError:
            raise LookupInvalid("A custom period needs date_from and date_to as YYYY-MM-DD.") from None
        if start > end or (end - start).days > MAX_DAYS or not 2000 <= start.year <= end.year <= 2100:
            raise LookupInvalid("Choose a date range of at most five years, with date_from on or before date_to.")
        return start, end
    raise LookupInvalid("Unknown period.")


def _choice(args, key, options):
    value = args.get(key)
    if value in (None, ""):
        return None
    if value not in options:
        raise LookupInvalid(f"{key} must be one of: {', '.join(options)}.")
    return value


def _text(args, key):
    value = args.get(key)
    if value in (None, ""):
        return ""
    if not isinstance(value, str) or len(value) > 100:
        raise LookupInvalid(f"{key} must be short text.")
    return value.strip()


def _limit(args, default=10):
    value = args.get("limit", default)
    if not isinstance(value, int) or isinstance(value, bool):
        return default
    return max(1, min(value, MAX_ROWS))


def _one(db, model, name_of, wanted, label):
    """Resolve a typed MR or Zone name to exactly one saved record."""
    term = wanted.casefold()
    found = []
    with crypto_scope(db):
        for row in db.scalars(select(model).where(model.deleted_at.is_(None)).order_by(model.id).limit(5000)):
            name = name_of(row)
            code = str(getattr(row, "employeeCode", "") or "")
            if term in (name.casefold(), code.casefold()):
                return row.id, name
            if term in name.casefold():
                found.append((row.id, name, code))
    if len(found) == 1:
        return found[0][0], found[0][1]
    if not found:
        raise LookupInvalid(f"No {label} matches '{wanted}'.")
    names = "; ".join(f"{name} ({code})" if code else name for _, name, code in found[:8])
    raise LookupInvalid(f"Several {label}s match '{wanted}': {names}. Ask the user which one.")


def _mr_name(row):
    return read_name(row, "mr_directory")


def _scope(db, args):
    """Dashboard filters plus their readable labels. Caller has authorized."""
    start, end = period_bounds(args)
    kind = _choice(args, "order_type", KINDS)
    status = _choice(args, "status", STATUSES)
    filters = dict(startYear=start.year if start.month >= 4 else start.year - 1,
                   mrId=None, zoneId=None, kind=kind, status=status)
    labels = []
    if _text(args, "mr_name"):
        identity, name = _one(db, MRDirectory, _mr_name, _text(args, "mr_name"), "MR")
        filters["mrId"] = str(identity)
        labels.append(["MR", name])
    if _text(args, "zone_name"):
        identity, name = _one(db, Zone, lambda row: row.name, _text(args, "zone_name"), "Zone")
        filters["zoneId"] = str(identity)
        labels.append(["Zone", name])
    if kind:
        labels.append(["Order type", KIND_LABELS[kind]])
    if status:
        labels.append(["Status", status])
    return start, end, filters, labels


def _dashboard_link(start, end, filters):
    """The Dashboard filters by financial year; carry them only when they match."""
    if (start, end) != mr_sales.bounds(filters["startYear"], "all"):
        return dict(label="Open Dashboard", path="/admin")
    from urllib.parse import urlencode
    query = urlencode(dict(fy=filters["startYear"], mr=filters["mrId"] or "", zone=filters["zoneId"] or "",
                           type=filters["kind"] or "", status=filters["status"] or ""))
    return dict(label="Open Dashboard", path=f"/admin?{query}")


def _result(data, links, filters, start=None, end=None):
    period = {"from": start.isoformat(), "to": end.isoformat()} if start else {"asOf": today().isoformat()}
    return dict(data=data, period=period, filters=filters, links=links)


def _dashboard(db, actor, work):
    begin_snapshot(db)
    return admin_dashboard.transaction(db, actor, work)


def _budget():
    deadline = monotonic() + 15

    def check():
        if monotonic() > deadline:
            raise ImmError("Reporting exceeded its read budget. Narrow the period.", 503, "talk_budget")
    return check


# --- sales, orders, collections and dues --------------------------------------

def sales_summary(db, actor, args):
    def work():
        from app.services.admin_dashboard_financials import financials
        start, end, filters, labels = _scope(db, args)
        counts, statuses = admin_dashboard.order_counts(db, filters, start, end)
        money = financials(db, filters, start, end, "", 0, _limit(args), _budget())
        for row in money["byType"]:
            row["orders"] = counts[row["kind"]]
        due = money["mrDue"]
        data = dict(
            totals=money["totals"], achieved=money["achieved"], monthly=money["monthly"],
            byType=[dict(type=KIND_LABELS[r["kind"]], orders=r["orders"], totals=r["totals"],
                         achieved=r["achieved"]) for r in money["byType"]
                    if not filters["kind"] or r["kind"] == filters["kind"]],
            ordersTotal=sum(counts.values()),
            ordersByStatus={label: sum(by_kind.values()) for label, by_kind in statuses.items()},
            mrsWithDue=dict(total=due["total"], largest=[
                dict(mr=r["name"], due=r["due"]) for r in due["items"]]),
            warnings=money["warnings"], definitions=admin_dashboard.SCOPE, currency="INR")
        return _result(data, [_dashboard_link(start, end, filters)], labels, start, end)
    return _dashboard(db, actor, work)


def mr_performance(db, actor, args):
    def work():
        from app.services.order_reporting import project
        from app.services.admin_dashboard_scope import clauses
        from app.services.shipments import SOURCES
        start, end, filters, labels = _scope(db, args)
        rank = _choice(args, "rank_by", ("sales", "due", "orders")) or "sales"
        orders = {}
        for kind in KINDS:
            if filters["kind"] and kind != filters["kind"]:
                continue
            model = SOURCES[kind].Order
            for owner, total in db.execute(select(model.mr_id, func.count()).where(
                    *clauses(model, filters, start, end)).group_by(model.mr_id)):
                orders[owner] = orders.get(owner, 0) + total
        projection = project(db, start, end, filters=filters, budget=_budget())
        selected = [k for k in KINDS if not filters["kind"] or k == filters["kind"]]
        complete = not any(projection[k]["failed"] for k in selected)
        sales, due = {}, {}
        for kind in selected:
            for owner, value in projection[kind]["owner_sales"].items():
                entry = sales.setdefault(owner, [Decimal("0.00"), True])
                if value["complete"]:
                    entry[0] += Decimal(value["amount"])
                else:
                    entry[1] = False
            for owner, value in projection[kind]["owner_due"].items():
                entry = due.setdefault(owner, [Decimal("0.00"), True])
                entry[0] += value["amount"]
                entry[1] &= value["complete"]

        def money(table, owner):
            amount, known = table.get(owner, (Decimal("0.00"), True))
            return f"{amount:.2f}" if known and complete else None

        rows = [dict(owner=owner, sales=money(sales, owner), due=money(due, owner), orders=orders.get(owner, 0))
                for owner in set(orders) | set(sales) | set(due)]
        unranked = sum(row[rank] is None for row in rows)
        # An unavailable amount has no rank, at either end.
        ranked = sorted((r for r in rows if r[rank] is not None),
                        key=lambda r: (Decimal(r[rank]) * (1 if args.get("lowest_first") is True else -1),
                                       str(r["owner"])))
        shown = ranked[:_limit(args)]
        others = sorted((r for r in rows if r[rank] is None), key=lambda r: str(r["owner"]))[:_limit(args)]
        names = {}
        with crypto_scope(db):
            for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_([r["owner"] for r in shown + others]))):
                names[row.id] = _mr_name(row)
        def view(found):
            return [dict(mr=names.get(r["owner"], "Unavailable"), totalSales=r["sales"],
                         due=r["due"], orders=r["orders"]) for r in found]

        data = dict(rankedBy=rank, mrsWithActivity=len(rows), unavailableForRanking=unranked,
                    lowestFirst=args.get("lowest_first") is True,
                    items=view(shown), notRanked=view(others),
                    note="A null amount is unavailable, never zero. MRs in notRanked have no known amount, so "
                         "they are neither highest nor lowest. Only MRs with orders or financial activity in "
                         "the period are listed.",
                    definitions=admin_dashboard.SCOPE, currency="INR")
        links = [_dashboard_link(start, end, filters)]
        current = db.info.get("order_actor")
        if current is not None and is_super_admin(current):
            links.append(dict(label="Open MR Report", path="/admin/reports/mr-report"))
        return _result(data, links, labels, start, end)
    return _dashboard(db, actor, work)


def mr_targets(db, actor, args):
    """Quarterly Sales Target against achievement, as on the MR Mini Dashboard."""
    year = args.get("financial_year")
    if year is not None and (not isinstance(year, int) or not 2000 <= year <= 2100):
        raise LookupInvalid("financial_year is the starting year, for example 2026 for FY 2026-27.")
    year = mr_sales.current_year() if year is None else year
    filters, labels = dict(year=year), []
    if _text(args, "mr_name"):
        current = mr_mini_dashboard.options(db, actor)  # authorizes before any name is resolved
        term = _text(args, "mr_name").casefold()
        found = ([m for m in current["mrs"] if m["name"].casefold() == term]
                 or [m for m in current["mrs"] if term in m["name"].casefold()])
        if len(found) != 1:
            raise LookupInvalid(f"{'No' if not found else 'More than one'} MR matches that name."
                                + (" Ask the user which one: " + "; ".join(m["name"] for m in found[:8])
                                   if found else ""))
        filters["mr_id"] = uuid.UUID(found[0]["id"])
        labels.append(["MR", found[0]["name"]])
    report = mr_mini_dashboard.report(db, actor, filters)
    data = dict(
        financialYear=f"{year}-{str(year + 1)[-2:]}", cards=report["cards"], annual=report["annual"],
        quarters=report["quarters"], currency="INR")
    return _result(data, [dict(label="Open MR Mini Dashboard", path="/admin/reports/mr-mini-dashboard")],
                   labels, date.fromisoformat(report["dateFrom"]), date.fromisoformat(report["dateTo"]))


# --- inventory and expiry -----------------------------------------------------

def stock_levels(db, actor, args):
    status = _choice(args, "stock_status", ("in_stock", "out_of_stock", "stock_alert"))
    query = _text(args, "search")
    result = inventory.stock(db, actor, dict(query=query, category_id=None, product_ids="", snapshot=False,
                                             stock_status=status or "all", offset=0, limit=_limit(args, 25)))
    complete = bool(result["coverage"]["complete"])
    data = dict(
        complete=complete, matching=result["filtered"] if complete else None,
        items=[dict(name=r["name"], type=r["itemKind"], category=r["category"], concentration=r["concentration"],
                    usableQuantity=r["quantity"], physicalQuantity=r["physicalQuantity"], unit=r["unit"],
                    thresholdLimit=r["thresholdLimit"]) for r in result["items"]],
        note="Only the listed items are included; 'matching' is the full count." if complete else
             "Stock coverage is incomplete, so no quantities are available.")
    filters = ([["Search", query]] if query else []) + (
        [["Stock status", status.replace("_", " ")]] if status else [])
    return _result(data, [dict(label="Open Stock Status", path="/admin/inventory/stock-status")], filters)


def low_stock_alerts(db, actor, args):
    query = _text(args, "search")
    result = low_stock.listing(db, actor, query, "all", "", 0, _limit(args, 25))
    data = dict(totalAlerts=result["total"], matching=result["filtered"],
                items=[dict(name=r["name"], category=r["category"], quantity=r["quantity"], unit=r["unit"],
                            thresholdLimit=r["thresholdLimit"], reason=r["reason"]) for r in result["items"]])
    return _result(data, [dict(label="Open Low Stock Alerts", path="/admin/inventory/low-stock-alerts")],
                   [["Search", query]] if query else [])


def expiry_stock(db, actor, args):
    window = _choice(args, "window", ("expired", "next_15_days", "next_six_months")) or "expired"
    query = _text(args, "search")
    view, group = {"expired": ("expired", "all"), "next_15_days": ("soon", "all"),
                   "next_six_months": ("soon", "six_months")}[window]
    result = inventory_expiry.listing(db, actor, view, group, query, 0, _limit(args, 25))
    data = dict(window=window, matching=result["filtered"],
                items=[dict(name=r["productName"], category=r["category"], batch=r["batchNo"],
                            location=r["locationName"], expiryDate=r["expiryDate"], quantity=r["quantity"],
                            unit=r["unit"], actualCostValue=r["expiredValue"]) for r in result["items"]],
                note="A null actualCostValue means the cost is not recorded, never zero.", currency="INR")
    if window == "expired":
        data["summary"] = {k: result["summary"][k] for k in (
            "pendingValue", "disposedValue", "uncostedBatches", "disposedUncostedBatches",
            "unknownExpiryBatches")}
    path, label = (("/admin/inventory/expired", "Open Expired Stock") if window == "expired"
                   else ("/admin/inventory/expiring", "Open Expiring Stock"))
    filters = [["Expiry", window.replace("_", " ")]] + ([["Search", query]] if query else [])
    return _result(data, [dict(label=label, path=path)], filters)


# --- catalogue ----------------------------------------------------------------

def _schema(**properties):
    return dict(type="object", properties=properties, additionalProperties=False)


def _string(description, enum=None):
    return dict(type="string", description=description, **({"enum": list(enum)} if enum else {}))


_PERIOD = dict(
    period=_string("Date range; dates are computed by the system. Default this_financial_year.", PERIODS),
    date_from=_string("YYYY-MM-DD, only with period=custom."),
    date_to=_string("YYYY-MM-DD, only with period=custom."))
_ORDER = dict(
    order_type=_string("IT means Immunotherapy.", KINDS),
    zone_name=_string("Limit to one Zone by name."))
_ROWS = dict(type="integer", minimum=1, maximum=MAX_ROWS)

LOOKUPS = {
    "sales_summary": dict(
        label="Sales, orders, collections and dues", requires="dashboard", run=sales_summary,
        description="Admin Dashboard figures for saved orders: total, gross and actual (collected) sales, "
                    "due amounts, achievement, order counts by type and status, monthly sales and the MRs "
                    "with the largest dues.",
        parameters=_schema(**_PERIOD, **_ORDER, status=_string("Order status.", STATUSES),
                           mr_name=_string("Limit to one MR by name or employee code."), limit=_ROWS)),
    "mr_performance": dict(
        label="MR performance", requires="dashboard", run=mr_performance,
        description="Rank MRs by total sales, due amount or order count for a period.",
        parameters=_schema(**_PERIOD, **_ORDER, rank_by=_string("Default sales.", ("sales", "due", "orders")),
                           lowest_first=dict(type="boolean"), limit=_ROWS)),
    "mr_targets": dict(
        label="Sales targets", requires=SUPER_ADMIN, run=mr_targets,
        description="Quarterly and annual Sales Target against achievement for a financial year, "
                    "for all MRs or one MR.",
        parameters=_schema(financial_year=dict(type="integer", description="Starting year of the financial year."),
                           mr_name=_string("Limit to one MR by name."))),
    "stock_levels": dict(
        label="Stock levels", requires="stock_status", run=stock_levels,
        description="Current stock quantities from Stock Status.",
        parameters=_schema(search=_string("Part of an item or category name."),
                           stock_status=_string("Optional.", ("in_stock", "out_of_stock", "stock_alert")),
                           limit=_ROWS)),
    "low_stock_alerts": dict(
        label="Low stock alerts", requires="low_stock", run=low_stock_alerts,
        description="Items currently at zero usable stock or at or below their threshold.",
        parameters=_schema(search=_string("Part of an item or category name."), limit=_ROWS)),
    "expiry_stock": dict(
        label="Stock expiry", requires="disposal", run=expiry_stock,
        description="Expired stock awaiting disposal, or stock expiring in the next 15 days or six months.",
        parameters=_schema(window=_string("Default expired.", ("expired", "next_15_days", "next_six_months")),
                           search=_string("Part of an item, category, batch or location name."), limit=_ROWS)),
}


def available(identity):
    return [name for name, spec in LOOKUPS.items() if allowed(identity, spec["requires"])]
