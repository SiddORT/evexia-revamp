"""Read-only Super Admin MR Discount Report over saved IT and KIT discounts.

The discount is the amount saved on the order itself; nothing is recalculated
from current rates, settings or the Doctor Master percentage. Approved orders
are those the Order Details report counts as Revenue. Territory is the MR's
current saved assignment, as in the Sales Target Report.
"""
from decimal import localcontext

from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.services import mr_orders, mr_report, mr_sales, settlements
from app.services import order_details_report as base
from app.services import outstanding_payments as grouping
from app.services import sales_target_report as territory
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.free_kits import chargeable_clause, is_free
from app.services.immunotherapy import ImmError
from app.services.immunotherapy_financials import checked
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_lifecycle import effective_status
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit")  # SPT and Lupin have no order discount.
UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
NONE = grouping.NONE  # Key of the "No MR" and "No doctor" groups.
# Confirmed/Saved orders carrying approval evidence are approved ("In process").
STATUSES = ("Confirmed", "Saved", *mr_sales.APPROVED)
# What "before" and "after" mean, since GST is applied differently.
BASIS = {"IT": ("Pre-discount, before GST", "Final payable, incl. GST"),
         "Kit": ("Gross, before GST", "After discount, before GST")}


def fail(message, status=422, code="mr_discount_report"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db) as keys, localcontext() as context:
            context.prec = 50
            result = work(keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("The MR Discount Report could not be read. Retry.", 503, "mr_discount_report_unavailable")
    except Exception:
        db.rollback()
        raise


# --- per-order facts ---------------------------------------------------------

def _saved_amount(source, field):
    try:
        return settlements.exact(source[field])
    except EVIDENCE_ERRORS:
        return None


def discount_facts(kind, saved):
    """The order's saved discount, or None where it has no discount to list.

    A None amount inside the result means the saved evidence is unreadable.
    """
    unknown = dict(discount=None, before=None, after=None, applied=UNAVAILABLE)
    if saved is None:
        return unknown
    try:
        if kind == "IT":
            evidence = saved.get("financialBreakdown")
            if evidence is None:
                return None
            record = isinstance(evidence, dict) and any(
                k in evidence for k in ("source", "recordedBy", "recordedAt"))
            model = checked(evidence, saved.get("totalMinor"), saved=record, require_total_minor=False)
            values = model.model_dump()
            discount = settlements.exact(values["discountAmount"])
            before, after = (_saved_amount(values, f) for f in ("preDiscountAmount", "finalPayable"))
            percent, fixed = values["discountType"] == "percent", values["discountType"] == "flat"
        else:
            if is_free(saved):
                return None
            pricing = saved.get("pricing")
            if pricing is None:
                return None
            discount = settlements.exact(pricing["discountAmount"])
            before, after = (_saved_amount(pricing, f) for f in ("gross", "taxable"))
            percent, fixed = pricing.get("discountType") == "percent", pricing.get("discountType") == "inr"
            values = pricing
        if discount == ZERO:
            return None
        applied = f"{values['discountValue']}%" if percent else "Fixed value" if fixed else None
    except EVIDENCE_ERRORS:
        return unknown
    return dict(discount=discount, before=before, after=after, applied=applied)


def _saved(source, keys, row):
    try:
        saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        # KIT orders without an MR save an empty MR reference.
        owner = str(row.mr_id) if row.mr_id else None
        if saved.get("mrId") != owner or saved.get("status") != row.status:
            return None
        return saved
    except EVIDENCE_ERRORS:
        return None


def collect(db, keys, filters):
    """Discounted orders, and approved orders whose discount cannot be read."""
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "mr_discount_report_dates")
    owners = None
    if any(filters.get(key) for key in ("zone_id", "hq_id", "area_id")):
        owners = [e["row"].id for e in territory.matching_mrs(db, filters, include_deleted=True)]
    budget, scanned, orders = base._budget(), 0, []
    for kind in KINDS:
        if filters.get("order_type") and filters["order_type"] != kind:
            continue
        source = SOURCES[kind]
        model = source.Order
        clauses = [model.status.in_(STATUSES)]
        if kind == "Kit":
            clauses.append(chargeable_clause(model))
        if filters.get("date_from"):
            clauses.append(model.date >= filters["date_from"])
        if filters.get("date_to"):
            clauses.append(model.date <= filters["date_to"])
        if filters.get("mr_id"):
            clauses.append(model.mr_id == filters["mr_id"])
        if filters.get("doctor_id"):
            clauses.append(model.doctor_id == filters["doctor_id"])
        if owners is not None:
            clauses.append(model.mr_id.in_(owners))
        scanned += db.scalar(select(func.count()).select_from(model).where(*clauses))
        if scanned > settlements.SCAN_LIMIT:
            fail("The report exceeds 20,000 orders. Narrow the order dates or other filters.",
                 422, "mr_discount_report_limit")
        rows = db.execute(select(model.id, model.number, model.mr_id, model.doctor_id, model.date,
                                 model.status, model.snapshot_ciphertext).where(*clauses)).yield_per(500)
        for row in rows:
            budget()
            saved = _saved(source, keys, row)
            try:
                status = effective_status(row.status, saved)
            except EVIDENCE_ERRORS:
                status, saved = row.status, None
            if saved is not None and status not in mr_sales.APPROVED:
                continue
            facts = discount_facts(kind, saved)
            if facts is None:
                continue
            patients = doctor = mr = None
            if saved is not None:
                try:
                    raw = [saved.get("patient")] + list(saved.get("patients") or [])
                    patients = [p for p in map(base._identity, raw) if p]
                    doctor, mr = base._identity(saved.get("doctor")), base._identity(saved.get("mr"))
                except EVIDENCE_ERRORS:
                    patients = doctor = mr = None
            orders.append(dict(
                key=f"{kind}:{row.id}", kind=kind, mr_id=row.mr_id, doctor_id=row.doctor_id,
                number=str(row.number), date=row.date.isoformat(),
                status="In process" if status == "Approved" else status,
                patients=patients, doctor=doctor, mr=mr, readable=saved is not None, **facts))
    term = (filters.get("search") or "").strip().casefold()
    if term:
        base._fill_codes(db, orders)
        # An unreadable order cannot be ruled out by a search, so it stays
        # listed as Unavailable and no total over it looks complete.
        orders = [o for o in orders if not o["readable"] or base._matches(o, term)]
    orders.sort(key=lambda o: (o["date"], o["number"], o["key"]), reverse=True)
    return orders


# --- grouping ----------------------------------------------------------------

def _text(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


def _amounts(orders):
    total = lambda mine: _text(grouping._total(o["discount"] for o in mine))
    return dict(it=total([o for o in orders if o["kind"] == "IT"]),
                kit=total([o for o in orders if o["kind"] == "Kit"]), total=total(orders))


def _order(order):
    before, after = BASIS[order["kind"]]
    return dict(key=order["key"], number=order["number"], date=order["date"], kind=order["kind"],
                type=base.TYPE_LABELS[order["kind"]], status=order["status"],
                before=_text(order["before"]), discount=_text(order["discount"]),
                applied=order["applied"], after=_text(order["after"]),
                beforeBasis=before, afterBasis=after)


def group(db, orders, *, doctors=False):
    """One row per MR by name, "No MR" last."""
    by_mr = grouping._split(orders, "mr_id")
    known = {e["row"].id: e for e in territory.matching_mrs(db, {}, include_deleted=True)}
    people = {identity: (e["name"], e["row"].employeeCode or "") for identity, e in known.items()}
    names = (grouping._people(db, DoctorDirectory, "doctorNumber", list({o["doctor_id"] for o in orders}))
             if doctors else {})
    result = []
    for key, name, code, mine in grouping._named(by_mr, people, "No MR"):
        entry = known.get(mine[0]["mr_id"], {})
        row = dict(key=key, name=name, code=code, zones=entry.get("zones", []),
                   headquarters=entry.get("headquarters", []), areas=entry.get("areas", []),
                   **_amounts(mine))
        if doctors:
            row["doctors"] = [
                dict(key=doctor_key, name=doctor_name, code=doctor_code, **_amounts(theirs),
                     orders=[_order(o) for o in theirs])
                for doctor_key, doctor_name, doctor_code, theirs
                in grouping._named(grouping._split(mine, "doctor_id"), names, "No doctor")]
        result.append(row)
    return result


def summary(orders):
    """Cards for the whole filtered result, not a page or a selection."""
    unknown = [o for o in orders if o["discount"] is None]

    def people(field):
        found = {o[field] for o in orders if o["discount"] is not None and o[field]}
        # Someone with only unreadable discounts may or may not belong.
        return None if {o[field] for o in unknown if o[field]} - found else len(found)

    return dict(mrCount=people("mr_id"), doctorCount=people("doctor_id"),
                orderCount=None if unknown else len(orders), **_amounts(orders))


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        orders = collect(db, keys, filters)
        rows = group(db, orders)
        return dict(items=rows[offset:offset + limit], total=len(rows), offset=offset, limit=limit,
                    summary=summary(orders))
    return read(db, actor, work)


def drilldown(db, actor, key, filters):
    def work(keys):
        orders = [o for o in collect(db, keys, filters) if str(o["mr_id"] or NONE) == key]
        if not orders:
            fail("This MR no longer has a discount for these filters. Refresh the report.",
                 404, "mr_discount_report_not_found")
        return group(db, orders, doctors=True)[0]
    return read(db, actor, work)


def options(db, actor):
    # Same MR, geography and doctor choices as the MR Report.
    try:
        return mr_report.options(db, actor)
    except ImmError as error:
        if error.code != "mr_report_unavailable":
            raise
        fail("MR Discount Report filters could not be read. Retry.", 503,
             "mr_discount_report_unavailable")


def export_groups(db, actor, filters, *, scope, keys_selected, limit):
    """MR groups with their doctor and order details, complete or a clear failure."""
    def work(keys):
        orders = collect(db, keys, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            orders = [o for o in orders if str(o["mr_id"] or NONE) in wanted]
            if len({str(o["mr_id"] or NONE) for o in orders}) != len(wanted):
                fail("Some selected MRs no longer have a matching discount. No file was created. "
                     "Select the MRs again.", 409, "mr_discount_report_selection")
        if not orders:
            fail("No discounts to export.", 422, "mr_discount_report_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer MRs.",
                 422, "mr_discount_report_export_limit")
        return group(db, orders, doctors=True)
    return read(db, actor, work)
