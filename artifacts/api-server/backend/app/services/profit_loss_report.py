"""Read-only Super Admin Profit & Loss report for Immunotherapy orders.

Order matching, limits and unreadable records are the Order Details report's own.
Sale comes only from the order's saved amounts and Purchase only from the actual
recorded cost of the stock it used. An unknown component stays "Unavailable" and
keeps the whole order out of the Sale, Purchase and Profit totals.
"""
import uuid
from decimal import Decimal, ROUND_HALF_UP

from sqlalchemy import select
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.db.doctor_models import DoctorDirectory
from app.db.finished_models import FinishedUnit
from app.db.mr_models import MRDirectory
from app.db.zone_models import Zone
from app.services import credit_notes, immunotherapy_financials as financials, inventory, mr_orders, settlements
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto, crypto_scope
from app.services.immunotherapy import ImmError
from app.services.inventory_expiry import cost_basis
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_consumption_evidence import amount, attributed
from app.services.purchase_received_crypto import PRError
from app.services.shipments import SOURCES
from app.services.upcoming_dosage import contact, dosages

UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
STATUSES = ("In process", "Shipped", "Delivered")  # "In process" includes Approved.
PAYMENT = {"Paid": "Paid", "Part paid": "Partially Paid", "Unpaid": "Due"}
READ_ERRORS = (*EVIDENCE_ERRORS, PRError)


def fail(message, status=422, code="profit_loss_report"):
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
    except PRError as error:
        db.rollback()
        fail(error.message, error.status, error.code)
    except SQLAlchemyError:
        db.rollback()
        fail("The Profit & Loss Report could not be read. Retry.", 503, "profit_loss_report_unavailable")
    except Exception:
        db.rollback()
        raise


# --- saved facts -----------------------------------------------------------

def _payment(kind, status, saved, notes, receipts, paid):
    """Order value and payment status from saved amounts and recorded payments."""
    value, position = None, UNAVAILABLE
    try:
        if saved is not None:
            value = settlements.saved_total(kind, saved)
            if value is not None and notes is not None and receipts is not None:
                received = sum((settlements.exact(r["amount"]) for r in receipts), ZERO)
                position = PAYMENT.get(settlements.payment_position(
                    value, received, credit_notes.active_total(notes)), UNAVAILABLE)
    except EVIDENCE_ERRORS:
        position = UNAVAILABLE
    return dict(order_value=value, payment=position)


def _sale(saved):
    """Saved order value excluding GST, or None when the saved amounts do not give it."""
    evidence = saved.get("financialBreakdown")
    if not evidence:
        return None  # A total alone never establishes how much of it is GST.
    stamped = any(key in evidence for key in ("source", "recordedBy", "recordedAt"))
    money = financials.checked(evidence, saved.get("totalMinor"), saved=stamped, require_total_minor=False)
    subtotal = Decimal(money.preDiscountAmount)
    if Decimal(money.taxableAmount) != subtotal:
        return None
    # The order value includes GST. Remove it in the order's own saved
    # subtotal-to-GST proportion (confirmed rule, discounted or not). Round off
    # is not part of the value, and no GST rate is assumed.
    with_gst = subtotal + Decimal(money.gstAmount)
    if not with_gst:
        return ZERO
    return (Decimal(money.finalPayable) * subtotal / with_gst).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)


class _Costs:
    """Actual recorded costs only; catalogue prices are never read."""

    def __init__(self, db):
        self.db = db
        self.crypto = inventory.InventoryCrypto(get_settings(), db)
        self.lots = {}

    def _rate(self, lot_id):
        """A batch cost recorded after approval, when approval had none."""
        if lot_id not in self.lots:
            lot = self.db.get(inventory.Lot, lot_id)
            evidence = None
            if lot is not None:
                meta = self.crypto.open(lot.id, "lot", lot.payload_ciphertext)
                evidence = cost_basis(self.db, self.crypto, "lot", lot.id, meta)
            self.lots[lot_id] = evidence
        return self.lots[lot_id]

    def _portions(self, portions):
        total = Decimal(0)
        for portion in portions:
            actual = portion.get("actualCost") or self._rate(uuid.UUID(portion["lotId"]))
            if actual is None:
                return None
            total += amount(portion["quantityMl"]) * amount(actual["unitCost"])
        return total

    def _bottle(self, identity):
        """The actual supplying cost kept with a reused finished bottle."""
        payload = self.db.scalar(select(FinishedUnit.payload_ciphertext).where(FinishedUnit.id == identity))
        if payload is None:
            return None
        original = self.crypto.open(identity, "finished_original", payload)
        if original["actualValue"] is not None:
            return amount(original["actualValue"])
        return self._portions(original["sources"]) if original["sources"] else None

    def purchase(self, order_id, saved):
        consumption = saved.get("materialConsumption")
        if (not consumption or consumption.get("status") != "consumed"
                or consumption.get("orderId") != str(order_id)):
            return None  # No deduction evidence is not zero cost.
        attributed(saved, consumption)  # Deductions and reuse must cover the saved requirements.
        allocations, uses = consumption["allocations"], consumption.get("finishedUses") or []
        if not allocations and not uses:
            return None
        parts = [self._portions(allocations),
                 *[self._bottle(uuid.UUID(use["unitId"])) for use in uses]]
        if any(part is None for part in parts):
            return None
        return sum(parts, Decimal(0)).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)


def _boxes(saved):
    """One box per saved suborder, as on the box labels."""
    groups = saved.get("groups") or []
    if saved.get("pricingBasis") == "suborder_mrp_v1":
        return len(groups)
    return len({item.get("suborderId") for group in groups for item in group.get("items", [])})


def _text(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


def _row(order, costs):
    saved = order["saved"]
    sale = purchase = None
    doctor = mr = patient = None
    dosage, boxes = UNAVAILABLE, None
    if saved is not None:
        try:
            doctor, mr, patient = (contact(saved.get(key)) for key in ("doctor", "mr", "patient"))
            dosage = ", ".join(str(v) for v in dosages(saved) if v) or "—"
            boxes = _boxes(saved)
        except READ_ERRORS:
            pass
        try:
            sale = _sale(saved)
        except READ_ERRORS:
            sale = None
        try:
            purchase = costs.purchase(order["key"].split(":", 1)[1], saved)
        except READ_ERRORS:
            purchase = None
    known = sale is not None and purchase is not None
    return dict(
        figures=(sale, purchase) if known else None,
        record=dict(
            key=order["key"], number=order["number"], date=order["date"], status=order["status"],
            orderValue=_text(order["order_value"]), doctor=doctor, mr=mr, patient=patient,
            dosage=dosage, boxes=boxes, paymentStatus=order["payment"],
            sale=_text(sale), purchase=_text(purchase),
            profit=_text(sale - purchase if known else None)))


# --- matching and totals -----------------------------------------------------

def _doctor_states(db, identities):
    result, identities = {}, list(identities)
    for start in range(0, len(identities), 1000):
        for identity, value in db.execute(select(DoctorDirectory.id, DoctorDirectory.state_ciphertext).where(
                DoctorDirectory.id.in_(identities[start:start + 1000]))):
            try:
                result[identity] = crypto().decrypt("doctor_directory", identity, "state", value)
            except EVIDENCE_ERRORS:
                result[identity] = None
    return result


def _collect(db, keys, filters):
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "profit_loss_report_dates")
    matched = {key: filters.get(key) for key in ("mr_id", "zone_id", "date_from", "date_to", "search")}
    orders, partial = base.collect(db, keys, dict(matched, order_type="IT"), annotate=_payment)
    orders = [o for o in orders if o["status"] in STATUSES]
    if filters.get("state"):
        states = _doctor_states(db, {o["doctor_id"] for o in orders})
        if any(value is None for value in states.values()):
            fail("An unreadable Doctor state prevents a complete filtered result.",
                 503, "profit_loss_report_unavailable")
        orders = [o for o in orders if states.get(o["doctor_id"]) == filters["state"]]
    return orders, partial


def _rows(db, orders):
    if not orders:
        return []
    budget = base._budget()
    costs = _Costs(db)
    result = []
    for order in orders:
        budget()
        result.append(_row(order, costs))
    budget()
    return result


def summary(rows, partial):
    """Totals cover only orders where both Sale and Purchase are known."""
    if partial:
        return dict(orderCount=None, excluded=None, sale=UNAVAILABLE, purchase=UNAVAILABLE, profit=UNAVAILABLE)
    known = [row["figures"] for row in rows if row["figures"]]
    result = dict(orderCount=len(rows), excluded=len(rows) - len(known))
    if rows and not known:  # Nothing known is not a zero total.
        return dict(result, sale=UNAVAILABLE, purchase=UNAVAILABLE, profit=UNAVAILABLE)
    sale = sum((s for s, _ in known), ZERO)
    purchase = sum((p for _, p in known), ZERO)
    return dict(result, sale=settlements.fmt(sale), purchase=settlements.fmt(purchase),
                profit=settlements.fmt(sale - purchase))


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        orders, partial = _collect(db, keys, filters)
        rows = _rows(db, orders)
        return dict(items=[row["record"] for row in rows[offset:offset + limit]], total=len(rows),
                    offset=offset, limit=limit, summary=summary(rows, partial))
    return read(db, actor, work)


def options(db, actor):
    def work(_):
        model = SOURCES["IT"].Order
        eligible = model.status.notin_(("Draft", "Cancelled"))
        mr_ids = set(db.scalars(select(model.mr_id).where(eligible, model.mr_id.is_not(None)).distinct()))
        mrs = []
        for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_(mr_ids))) if mr_ids else []:
            try:
                name = row.name
            except EVIDENCE_ERRORS:
                name = UNAVAILABLE
            mrs.append(dict(id=str(row.id), name=f"{name} ({row.employeeCode})"))
        mrs.sort(key=lambda m: m["name"].casefold())
        zones = db.execute(select(Zone.id, Zone.name).where(Zone.deleted_at.is_(None))
                           .order_by(Zone.name, Zone.id)).all()
        doctors = db.scalars(select(model.doctor_id).where(eligible, model.doctor_id.is_not(None)).distinct())
        states = sorted({value for value in _doctor_states(db, doctors).values() if value}, key=str.casefold)
        return dict(mrs=mrs, zones=[dict(id=str(i), name=n) for i, n in zones], states=states)
    return read(db, actor, work)


def export_orders(db, actor, filters, *, scope, keys_selected, limit):
    """(records, totals) for a complete file, or a clear failure."""
    def work(keys):
        orders, partial = _collect(db, keys, {} if scope == "all" else filters)
        if scope == "selected":
            wanted = set(keys_selected)
            orders = [o for o in orders if o["key"] in wanted]
            if len(orders) != len(wanted):
                fail("Some selected orders no longer match. No file was created. Select the orders again.",
                     409, "profit_loss_report_selection")
            partial = False
        elif partial:
            fail("An unreadable order prevents a complete search result. No file was created.",
                 503, "profit_loss_report_unavailable")
        if not orders:
            fail("No orders to export.", 422, "profit_loss_report_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer orders.",
                 422, "profit_loss_report_export_limit")
        rows = _rows(db, orders)
        return [row["record"] for row in rows], summary(rows, partial)
    return read(db, actor, work)
