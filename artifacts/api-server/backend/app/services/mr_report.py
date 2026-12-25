"""Read-only Super Admin MR Report over the Order Details report's saved facts.

Matching, Count, Revenue, Paid and Due are the Order Details report's own.
Gross Total and Actual are the Admin Dashboard's Gross Sales and Actual Sales
definitions (see order_reporting.project) applied to one order.
"""
from datetime import date, datetime
from zoneinfo import ZoneInfo

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.services import credit_notes, mr_orders, mr_sales, settlements
from app.services import order_details_report as base
from app.services.admin_dashboard_financials import spt_manifest
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_eligibility import ACTIVE
from app.services.order_reporting import saved_bases
from app.services.shipments import SOURCES, address_text, delivery_facts, is_future_date

UNAVAILABLE = base.UNAVAILABLE


def fail(message, status=422, code="mr_report"):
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
        fail("The MR Report could not be read. Retry.", 503, "mr_report_unavailable")
    except Exception:
        db.rollback()
        raise


# --- per-order facts ---------------------------------------------------------
# Money: Decimal, None for unavailable, or False where the order has no value.

def _sales(kind, status, saved, notes, verified):
    """(Gross Total, Actual) for one order."""
    from app.services.free_kits import is_free
    if saved is None:
        return None, None
    try:
        if kind == "Kit" and is_free(saved):
            return False, False
    except EVIDENCE_ERRORS:
        return None, None
    if status == "Rejected":
        return False, False
    if status not in ACTIVE:
        return None, None
    if status not in mr_sales.APPROVED:  # Returned never sells.
        return False, False
    try:
        credit = None if notes is None else credit_notes.active_total(notes)
    except EVIDENCE_ERRORS:
        credit = None
    try:
        payable = settlements.saved_total(kind, saved)
    except EVIDENCE_ERRORS:
        payable = None
    if credit is None or (payable is not None and credit > payable):
        return None, None
    if kind == "SPT":  # Verified payments net of credits; never its invoice.
        value = None if verified is None else verified - credit
        return value, value
    try:
        gross = saved_bases(kind, saved)[1]
    except EVIDENCE_ERRORS:
        gross = None
    received = gross if kind == "Lupin" else verified
    return (None if gross is None else gross - credit,
            None if received is None else received - credit)


def _shipped_date(value):
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(str(value))
        if moment.tzinfo is None:
            return UNAVAILABLE
        return moment.astimezone(ZoneInfo("Asia/Kolkata")).date().isoformat()
    except ValueError:
        return UNAVAILABLE


def _shipping(status, saved):
    """Saved shipment facts only. Orders record no shipping charge."""
    if saved is None:
        return None
    shipment = saved.get("shipment")
    if not shipment:
        return False
    if not isinstance(shipment, dict):
        return None
    facts = delivery_facts(saved)
    if is_future_date(facts["actualDeliveryDate"]):
        facts["actualDeliveryDate"] = None
    state = ("Returned" if shipment.get("returnedAt") else
             "Delivered" if facts["actualDeliveryDate"] else
             "Shipped" if facts["shippedAt"] else status)
    text = lambda value: None if value in (None, "") else str(value)
    return dict(status=state, courier=text(shipment.get("courierName")),
                trackingId=text(shipment.get("trackingId")),
                shippedDate=_shipped_date(facts["shippedAt"]),
                expectedDeliveryDate=text(shipment.get("expectedDeliveryDate")),
                deliveryDate=text(facts["actualDeliveryDate"]))


def _transactions(receipts):
    if receipts is None:
        return None
    try:
        return [dict(date=r["date"], amount=settlements.fmt(settlements.exact(r["amount"])),
                     mode=str(r["mode"] or ""), reference=str(r.get("reference") or ""),
                     verification=r["verification"]) for r in receipts]
    except EVIDENCE_ERRORS:
        return None


def _credits(notes):
    if notes is None:
        return None, None
    try:
        rows = [dict(number=n["number"], date=n["date"], status=n["status"],
                     amount=settlements.fmt(settlements.exact(n["amount"]))) for n in notes]
        return rows, credit_notes.active_total(notes)
    except EVIDENCE_ERRORS:
        return None, None


def _annotate(kind, status, saved, notes, receipts, paid):
    gross, actual = _sales(kind, status, saved, notes, None if paid is False else paid)
    try:
        shipping = _shipping(status, saved)
    except EVIDENCE_ERRORS:
        shipping = None
    credits, credit_total = _credits(notes)
    return dict(gross=gross, actual=actual, shipping=shipping,
                transactions=_transactions(receipts), credits=credits, creditTotal=credit_total)


def collect(db, keys, filters):
    orders, partial = base.collect(db, keys, filters, annotate=_annotate)
    spt = [o for o in orders if o["kind"] == "SPT" and o["gross"] is not False]
    if spt:
        # Same committed-payment completeness check the dashboard applies.
        try:
            with db.begin_nested():
                spt_manifest(db, keys, dict(mrId=filters.get("mr_id"), zoneId=None),
                             date.min, date.max, base._budget())
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            for order in spt:
                order["gross"] = order["actual"] = None
    return orders, partial


# --- presentation ------------------------------------------------------------

def _person_section(title, saved, code):
    if not isinstance(saved, dict):
        return None
    phone = str(saved.get("phone") or "")
    dial = str(saved.get("dialCountry") or "")
    if phone and dial.startswith("+") and not phone.startswith("+"):
        phone = f"{dial} {phone}"
    values = (("Name", saved.get("name")), ("ID", code), ("Qualification", saved.get("qualification")),
              ("Gender", saved.get("gender")), ("Age", saved.get("age")), ("Phone", phone),
              ("Email", saved.get("email")), ("Address", address_text(saved.get("address"))))
    return base._section(title, [(label, str(value)) for label, value in values
                                 if value not in (None, "")])


def _details(order):
    """Saved MR, Doctor, Patient and item facts, shared by the screen and exports."""
    saved = order["saved"]
    if saved is None:
        return None
    sections = []
    for title, key in (("MR", "mr"), ("Doctor", "doctor")):
        section = _person_section(title, saved.get(key), (order[key] or {}).get("code"))
        sections.append(section or base._section(title, [("Name", "—")]))
    raw = [p for p in [saved.get("patient")] + list(saved.get("patients") or []) if isinstance(p, dict)]
    for number, (patient, resolved) in enumerate(zip(raw, order["patients"] or []), 1):
        sections.append(_person_section(f"Patient {number}" if len(raw) > 1 else "Patient",
                                        patient, resolved["code"]))
    try:
        sections += base.details(order)
    except EVIDENCE_ERRORS:
        sections.append(base._section("Items", [("Details", UNAVAILABLE)]))
    return sections


def present(order):
    result = base.present(order, with_details=False)
    result.pop("amount")
    try:
        result["details"] = _details(order)
    except EVIDENCE_ERRORS:
        result["details"] = None
    total = order["creditTotal"]
    result.update(
        gross=base._cell(order["gross"]), actual=base._cell(order["actual"]),
        shipping=UNAVAILABLE if order["shipping"] is None else order["shipping"] or None,
        creditTotal=UNAVAILABLE if total is None else settlements.fmt(total),
        transactions=order["transactions"], credits=order["credits"])
    return result


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        orders, partial = collect(db, keys, filters)
        return dict(items=[present(o) for o in orders[offset:offset + limit]], total=len(orders),
                    offset=offset, limit=limit,
                    summary=base.summary(orders, partial, filters.get("order_type")))
    return read(db, actor, work)


def options(db, actor):
    result = base.options(db, actor)

    def work(keys):
        identities = set()
        for kind in base.KINDS:
            model = SOURCES[kind].Order
            identities.update(db.scalars(select(model.doctor_id).where(
                model.status.notin_(("Draft", "Cancelled")), model.doctor_id.is_not(None)).distinct()))
        identities, doctors = list(identities), []
        for start in range(0, len(identities), 1000):
            for row in db.scalars(select(DoctorDirectory).where(
                    DoctorDirectory.id.in_(identities[start:start + 1000]))):
                try:
                    name = row.name
                except EVIDENCE_ERRORS:
                    name = UNAVAILABLE
                doctors.append(dict(id=str(row.id), name=f"{name} ({row.doctorNumber})"))
        doctors.sort(key=lambda d: (d["name"].casefold(), d["id"]))
        return dict(result, doctors=doctors)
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
                     409, "mr_report_selection")
        elif partial:
            fail("An unreadable order prevents a complete search result. No file was created.",
                 503, "mr_report_unavailable")
        if not orders:
            fail("No orders to export.", 422, "mr_report_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer orders.",
                 422, "mr_report_export_limit")
        return [present(o) for o in orders]
    return read(db, actor, work)
