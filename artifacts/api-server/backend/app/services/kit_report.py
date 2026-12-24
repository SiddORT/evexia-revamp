"""Read-only Super Admin KIT Report over saved KIT order facts.

Matching, Count, Revenue, Paid, Due, Free KIT and date meaning are the Order
Details report's own. Payment Status is the Accounts ledger status. State and
City are the order Doctor's current Doctor Master location. Nothing is written,
and anything unreadable is "Unavailable", never zero.
"""
from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.services import credit_notes, mr_orders, mr_report, settlements
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_financial_review import pending_pricing
from app.services.shipments import SOURCES

UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
STATUSES = ("Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned")
CHUNK = 1000


def fail(message, status=422, code="kit_report"):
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
        fail("The KIT Report could not be read. Retry.", 503, "kit_report_unavailable")
    except Exception:
        db.rollback()
        raise


# --- Doctor Master -----------------------------------------------------------

def _ordering_doctors(db, filters):
    """Current Doctor Master rows of the Doctors on matching KIT orders."""
    model = SOURCES["Kit"].Order
    identities = list(db.scalars(select(model.doctor_id).where(
        *base._clauses(model, filters), model.doctor_id.is_not(None)).distinct()))
    return _doctors(db, identities)


def _doctors(db, identities):
    rows = []
    for start in range(0, len(identities), CHUNK):
        rows.extend(db.scalars(select(DoctorDirectory).where(
            DoctorDirectory.id.in_(identities[start:start + CHUNK]))))
    return rows


def _field(row, name):
    try:
        return str(getattr(row, name) or "").strip()
    except EVIDENCE_ERRORS:
        return UNAVAILABLE


def _located(db, filters):
    """Doctor IDs at the chosen current State/City."""
    wanted = [(name, filters[name].strip().casefold()) for name in ("state", "city") if filters.get(name)]
    period = {key: filters.get(key) for key in ("date_from", "date_to", "doctor_id")}
    found = []
    for row in _ordering_doctors(db, period):
        matched = True
        for name, value in wanted:
            current = _field(row, name)
            if current == UNAVAILABLE:
                fail("An unreadable Doctor location prevents a complete result. Clear State and City.",
                     503, "kit_report_unavailable")
            matched = matched and current.casefold() == value
        if matched:
            found.append(row.id)
    return found


# --- per-order facts ---------------------------------------------------------

def _ledger(status, saved, notes, receipts):
    """(Payment Status, active credit). Credit is False where not applicable."""
    from app.services.free_kits import is_free
    if saved is None:
        return UNAVAILABLE, None
    try:
        if is_free(saved):
            # Conflicting or unreadable history is not presented as a clean free order.
            return ("Free kit", False) if notes == [] and receipts == [] else (UNAVAILABLE, False)
    except EVIDENCE_ERRORS:
        return UNAVAILABLE, None
    credit = None
    try:
        if notes is not None:
            credit = credit_notes.active_total(notes)
        if credit is None or receipts is None:
            return UNAVAILABLE, credit
        paid = sum((settlements.exact(r["amount"]) for r in receipts), ZERO)
        total = settlements.saved_total("Kit", saved)
        if total is None and not paid and not credit and pending_pricing("Kit", saved, status):
            return "Pending pricing", credit
        return settlements.payment_position(total, paid, credit), credit
    except EVIDENCE_ERRORS:
        return UNAVAILABLE, credit


def _annotate(kind, status, saved, notes, receipts, paid):
    payment_status, credit = _ledger(status, saved, notes, receipts)
    return dict(payment_status=payment_status, credited=credit,
                payments=mr_report._transactions(receipts))


def _kit_facts(saved):
    keys = ("orderFor", "product", "volume", "quantity", "lancets", "applicators", "tray")
    if saved is None:
        return dict.fromkeys(keys, UNAVAILABLE)
    kit = saved.get("kit") or {}
    product = kit.get("custom") if kit.get("product") == "Customized" else kit.get("product")
    values = (product, kit.get("volume"), kit.get("quantity"),
              saved.get("lancets"), saved.get("applicators"), saved.get("tray"))
    return dict(zip(keys, ["MR" if saved.get("orderFor") == "mr" else "Doctor",
                           *[None if v in (None, "") else str(v) for v in values]]))


def collect(db, keys, filters):
    """Every matching KIT order, newest first. Never truncates."""
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "kit_report_dates")
    query = dict(order_type="Kit", date_from=filters.get("date_from"), date_to=filters.get("date_to"),
                 doctor_id=filters.get("doctor_id"))
    if filters.get("state") or filters.get("city"):
        query["doctor_ids"] = _located(db, filters)
    orders, _ = base.collect(db, keys, query, annotate=_annotate)
    if filters.get("status"):
        orders = [o for o in orders if o["status"] in filters["status"]]
    partial = False
    term = (filters.get("search") or "").strip().casefold()
    if term:
        # An unreadable order cannot be matched by name, so totals over a
        # search that includes one cannot be claimed complete.
        partial = any(o["saved"] is None for o in orders)
        orders = [o for o in orders if base._matches(dict(o, patients=None), term)]
    return orders, partial


# --- presentation ------------------------------------------------------------

def present_all(db, orders):
    """One representation shared by the screen and all exports."""
    locations = {}
    for row in _doctors(db, list({o["doctor_id"] for o in orders if o["doctor_id"]})):
        locations[row.id] = (_field(row, "city"), _field(row, "state"))
    result = []
    for order in orders:
        person = lambda value: {"name": value["name"], "code": value["code"]} if value else None
        city, state = locations.get(order["doctor_id"], (UNAVAILABLE, UNAVAILABLE))
        credited = order["credited"]
        result.append(dict(
            key=order["key"], number=order["number"], date=order["date"], status=order["status"],
            **_kit_facts(order["saved"]), amount=order["amount"],
            mr=person(order["mr"]), doctor=person(order["doctor"]), city=city, state=state,
            paymentStatus=order["payment_status"], paid=base._cell(order["paid"]),
            credited=base._cell(credited), balance=base._cell(order["due"]),
            payments=order["payments"]))
    return result


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        orders, partial = collect(db, keys, filters)
        totals = base.summary(orders, partial, "Kit")
        return dict(items=present_all(db, orders[offset:offset + limit]), total=len(orders),
                    offset=offset, limit=limit, summary=totals)
    return read(db, actor, work)


def options(db, actor):
    def work(keys):
        doctors, places, states = [], {}, {}
        for row in _ordering_doctors(db, {}):
            name = _field(row, "name")
            doctors.append(dict(id=str(row.id), name=f"{name} ({row.doctorNumber})"))
            state, city = _field(row, "state"), _field(row, "city")
            state = "" if state == UNAVAILABLE else state
            if state:
                states.setdefault(state.casefold(), state)
            if city and city != UNAVAILABLE:
                places.setdefault((state.casefold(), city.casefold()), dict(state=state, city=city))
        doctors.sort(key=lambda d: (d["name"].casefold(), d["id"]))
        return dict(
            doctors=doctors,
            states=sorted(states.values(), key=str.casefold),
            cities=sorted(places.values(), key=lambda p: (p["city"].casefold(), p["state"].casefold())))
    return read(db, actor, work)


def export_orders(db, actor, filters, *, scope, keys_selected, limit):
    """Presented orders for a complete file, or a clear failure."""
    def work(keys):
        orders, partial = collect(db, keys, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            orders = [o for o in orders if o["key"] in wanted]
            if len(orders) != len(wanted):
                fail("Some selected orders no longer match. No file was created. Select the orders again.",
                     409, "kit_report_selection")
        elif partial:
            fail("An unreadable order prevents a complete search result. No file was created.",
                 503, "kit_report_unavailable")
        if not orders:
            fail("No orders to export.", 422, "kit_report_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer orders.",
                 422, "kit_report_export_limit")
        return present_all(db, orders)
    return read(db, actor, work)
