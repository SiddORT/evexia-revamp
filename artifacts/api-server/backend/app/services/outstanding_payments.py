"""Read-only Super Admin Outstanding Payments report.

Order matching, statuses, geography and Due are the Order Details report's own.
Due is only split here: Unpaid has no recorded payment or credit against it,
Unverified is recorded money still awaiting verification. Nothing is written.
"""
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.db.mr_models import MRDirectory
from app.services import mr_orders, mr_report, settlements
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS

KINDS = ("IT", "Kit", "SPT")  # Lupin is never due.
UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
NONE = "none"  # Key of the "No MR" and "No doctor" groups.


def fail(message, status=422, code="outstanding_payments"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    try:
        current = mr_orders.authorize(db, actor, "settlement")
        if not is_super_admin(current):
            fail("Access denied", 403, "access_denied")
        with crypto_scope(db) as keys:
            result = work(keys)
        db.commit()
        return result
    except SQLAlchemyError:
        db.rollback()
        fail("Outstanding Payments could not be read. Retry.", 503, "outstanding_payments_unavailable")
    except Exception:
        db.rollback()
        raise


# --- per-order facts ---------------------------------------------------------

def collect(db, keys, filters):
    """Orders that are due, or whose due cannot be established. Newest first."""
    term = (filters.get("search") or "").strip().casefold()
    orders, _ = base.collect(
        db, keys, {**filters, "search": ""}, kinds=KINDS,
        annotate=lambda kind, status, saved, notes, receipts, paid: dict(receipts=receipts))
    result = []
    for order in orders:
        due = order["due"]
        # An unreadable order cannot be ruled out by a search, so it stays
        # listed as Unavailable and no total over it looks complete.
        if due is False or (term and order["saved"] is not None and not base._matches(order, term)):
            continue
        if due is None:
            order.update(unpaid=None, unverified=None)
        elif due > ZERO:
            # A known due means the receipts were already read and validated.
            unverified = sum((settlements.exact(r["amount"]) for r in order["receipts"]
                              if r["verification"] == "Not verified"), ZERO)
            order.update(unpaid=due - unverified, unverified=unverified)
        else:
            continue
        result.append(order)
    return result


# --- grouping ----------------------------------------------------------------

def _total(values):
    """An unknown component makes the whole total unknown, never partial."""
    values = list(values)
    return None if any(v is None for v in values) else sum(values, ZERO)


def _text(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


def _amounts(orders):
    return dict(
        types={kind: _text(_total(o["due"] for o in orders if o["kind"] == kind)) for kind in KINDS},
        unpaid=_text(_total(o["unpaid"] for o in orders)),
        unverified=_text(_total(o["unverified"] for o in orders)),
        total=_text(_total(o["due"] for o in orders)))


def _people(db, model, code, identities):
    identities = [i for i in identities if i]
    result = {}
    for start in range(0, len(identities), 1000):
        for row in db.scalars(select(model).where(model.id.in_(identities[start:start + 1000]))):
            try:
                name = str(row.name)
            except EVIDENCE_ERRORS:
                name = UNAVAILABLE
            result[row.id] = (name, str(getattr(row, code) or ""))
    return result


def _split(orders, field):
    groups = {}
    for order in orders:
        groups.setdefault(order[field], []).append(order)
    return groups


def _named(groups, people, empty):
    """(key, name, code, orders) by name, with the unassigned group last."""
    result = []
    for identity, orders in groups.items():
        name, code = (empty, "") if identity is None else people.get(identity, (UNAVAILABLE, ""))
        result.append((NONE if identity is None else str(identity), name, code, orders))
    result.sort(key=lambda g: (g[0] == NONE, g[1].casefold(), g[0]))
    return result


def group(db, orders, *, doctors=False):
    by_mr = _split(orders, "mr_id")
    mrs = _named(by_mr, _people(db, MRDirectory, "employeeCode", list(by_mr)), "No MR")
    names = (_people(db, DoctorDirectory, "doctorNumber", list({o["doctor_id"] for o in orders}))
             if doctors else {})
    result = []
    for key, name, code, mine in mrs:
        row = dict(key=key, name=name, code=code, **_amounts(mine))
        if doctors:
            row["doctors"] = [
                dict(key=doctor_key, name=doctor_name, code=doctor_code, **_amounts(theirs),
                     orders=[dict(key=o["key"], number=o["number"], date=o["date"], kind=o["kind"],
                                  type=base.TYPE_LABELS[o["kind"]], unpaid=_text(o["unpaid"]),
                                  unverified=_text(o["unverified"]), total=_text(o["due"]))
                             for o in theirs])
                for doctor_key, doctor_name, doctor_code, theirs
                in _named(_split(mine, "doctor_id"), names, "No doctor")]
        result.append(row)
    return result


def summary(orders):
    """Cards for the whole filtered result, not a page or a selection."""
    with_due = {o["mr_id"] for o in orders if o["due"] is not None}
    unknown = {o["mr_id"] for o in orders if o["due"] is None}
    return dict(
        # An MR with a known due counts whatever else is unreadable.
        mrCount=None if unknown - with_due else len(with_due | unknown),
        orderCount=None if unknown else len(orders),
        unpaid=_text(_total(o["unpaid"] for o in orders)),
        unverified=_text(_total(o["unverified"] for o in orders)),
        total=_text(_total(o["due"] for o in orders)))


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
            fail("This MR no longer has an amount due for these filters. Refresh the report.",
                 404, "outstanding_payments_not_found")
        return group(db, orders, doctors=True)[0]
    return read(db, actor, work)


def options(db, actor):
    # Same MR, geography and doctor choices as the MR Report.
    try:
        return mr_report.options(db, actor)
    except ImmError as error:
        if error.code != "mr_report_unavailable":
            raise
        fail("Outstanding Payments filters could not be read. Retry.", 503,
             "outstanding_payments_unavailable")


def export_groups(db, actor, filters, *, scope, keys_selected, limit):
    """MR groups with their doctor and order split, complete or a clear failure."""
    def work(keys):
        orders = collect(db, keys, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            orders = [o for o in orders if str(o["mr_id"] or NONE) in wanted]
            if len({str(o["mr_id"] or NONE) for o in orders}) != len(wanted):
                fail("Some selected MRs no longer have a matching due. No file was created. "
                     "Select the MRs again.", 409, "outstanding_payments_selection")
        if not orders:
            fail("No outstanding payments to export.", 422, "outstanding_payments_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer MRs.",
                 422, "outstanding_payments_export_limit")
        return group(db, orders, doctors=True)
    return read(db, actor, work)
