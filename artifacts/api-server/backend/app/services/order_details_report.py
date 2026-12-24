"""Read-only Super Admin Order Details report over saved order facts.

Money follows the existing reporting/settlement rules. Nothing here writes to
orders, payments or credits; an unreadable or missing component stays
"Unavailable" and poisons only the totals that depend on it.
"""
import uuid
from time import monotonic
from sqlalchemy import func, select
from sqlalchemy.exc import SQLAlchemyError

from app.db.doctor_models import DoctorDirectory
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.mr_models import MRDirectory
from app.db.patient_models import PatientDirectory
from app.db.settlement_models import SettlementBatch as Batch, SettlementEntry as Entry
from app.db.zone_models import Zone
from app.services import credit_notes, mr_orders, mr_sales, settlements
from app.services.allergen_concentration_text import display_concentration
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_eligibility import ACTIVE
from app.services.order_lifecycle import effective_status
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit", "SPT", "Lupin")
TYPE_LABELS = {"IT": "Immunotherapy", "Kit": "KIT", "SPT": "SPT", "Lupin": "Lupin"}
UNAVAILABLE = "Unavailable"
ZERO = settlements.ZERO
SCAN_LIMIT = settlements.SCAN_LIMIT
BUDGET_SECONDS = 45


def fail(message, status=422, code="order_details"):
    raise ImmError(message, status, code)


def read(db, actor, work):
    """Authorize (which also serializes against financial writers), read, release."""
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
        fail("Order details could not be read. Retry.", 503, "order_details_unavailable")
    except Exception:
        db.rollback()
        raise


def _budget():
    deadline = monotonic() + BUDGET_SECONDS

    def check():
        if monotonic() > deadline:
            fail("The report exceeded its read time. Narrow the filters and retry.",
                 503, "order_details_budget")
    return check


# --- reading ---------------------------------------------------------------

def _clauses(model, filters):
    result = [model.status.notin_(("Draft", "Cancelled"))]
    if filters.get("date_from"):
        result.append(model.date >= filters["date_from"])
    if filters.get("date_to"):
        result.append(model.date <= filters["date_to"])
    if filters.get("mr_id"):
        result.append(model.mr_id == filters["mr_id"])
    if filters.get("doctor_id"):
        result.append(model.doctor_id == filters["doctor_id"])
    if filters.get("doctor_ids") is not None:  # Doctors Report: already-matched doctors.
        result.append(model.doctor_id.in_(filters["doctor_ids"]))
    # Geography is the order Doctor's current Doctor Master location.
    location = [column == filters[key] for key, column in (
        ("zone_id", DoctorDirectory.zoneId), ("hq_id", DoctorDirectory.hqId),
        ("area_id", DoctorDirectory.areaId)) if filters.get(key)]
    if location:
        result.append(model.doctor_id.in_(select(DoctorDirectory.id).where(*location)))
    return result


def _batched(db, keys, ids, reader):
    """Read a history for all orders; isolate unreadable evidence per order."""
    def attempt(subset):
        with db.begin_nested():
            return reader(db, keys, subset)

    try:
        history = attempt(ids)
        return {identity: history[identity] for identity in ids}
    except (*EVIDENCE_ERRORS, SQLAlchemyError) as error:
        if getattr(error, "code", None) == "settlement_history_limit":
            raise
    result = {}
    for identity in ids:
        try:
            result[identity] = attempt([identity])[identity]
        except (*EVIDENCE_ERRORS, SQLAlchemyError):
            result[identity] = None
    return result


def _histories(db, keys, kind, model, ids, budget):
    if not ids:
        return {}, {}

    def read_credits(db, keys, subset):
        budget()
        found = credit_notes.history(db, keys, {kind: subset})
        return {identity: found[(kind, identity)] for identity in subset}

    def read_receipts(db, keys, subset):
        budget()
        found = settlements.history(db, keys, {kind: subset}, require_complete=True)
        return {identity: found[(kind, identity)] for identity in subset}

    credits = _batched(db, keys, ids, read_credits)
    receipts = _batched(db, keys, ids, read_receipts)
    # A receipt recorded by another MR than the order's saved owner is conflicting.
    for identity in db.scalars(select(Entry.order_id).join(Batch, Batch.id == Entry.batch_id)
                               .join(model, model.id == Entry.order_id)
                               .where(Entry.kind == kind, Entry.order_id.in_(ids),
                                      Batch.mr_id != model.mr_id)):
        receipts[identity] = None
    return credits, receipts


def _money(kind, status, saved, notes, receipts):
    """Return (amount text, revenue, paid, due).

    Contributions: Decimal, None for unavailable, or False for not applicable.
    """
    from app.services.free_kits import is_free
    if saved is None:
        unknown = None
        return (UNAVAILABLE, unknown, unknown, False if kind == "Lupin" else unknown)
    try:
        if kind == "Kit" and is_free(saved):
            return "Free", False, False, False
        total = settlements.saved_total(kind, saved)
    except EVIDENCE_ERRORS:
        total, broken = None, True
    else:
        broken = False
    amount = UNAVAILABLE if total is None else settlements.fmt(total)
    if status == "Rejected":
        return amount, False, False, False
    if status not in ACTIVE:
        return amount, None, None, False if kind == "Lupin" else None
    credit = verified = None
    try:
        if notes is not None:
            credit = credit_notes.active_total(notes)
            if total is not None and credit > total:
                credit = None
    except EVIDENCE_ERRORS:
        credit = None
    try:
        if receipts is not None and credit is not None and not broken:
            paid = sum((settlements.exact(r["amount"]) for r in receipts), ZERO)
            settlements.payment_position(total, paid, credit)
            if any(r["verification"] not in ("Verified", "Not verified") for r in receipts):
                raise ValueError("Invalid receipt verification")
            verified = sum((settlements.exact(r["amount"]) for r in receipts
                            if r["verification"] == "Verified"), ZERO)
    except EVIDENCE_ERRORS:
        verified = None
    revenue = False
    if status in mr_sales.APPROVED:  # Returned never adds revenue.
        revenue = None if total is None or credit is None else total - credit
    due = False
    if kind != "Lupin":
        due = None if total is None or verified is None or credit is None else total - verified - credit
    return amount, revenue, verified, due


def _identity(value):
    if not isinstance(value, dict):
        return None
    return dict(id=str(value.get("id") or ""), name=str(value.get("name") or ""),
                code=str(value.get("code") or value.get("doctorNumber") or value.get("employeeCode") or ""))


def _fill_codes(db, orders):
    """Some saved identities omit the business ID; read it from the directory."""
    for key, model, column in (("patients", PatientDirectory, PatientDirectory.code),
                               ("doctor", DoctorDirectory, DoctorDirectory.doctorNumber),
                               ("mr", MRDirectory, MRDirectory.employeeCode)):
        missing = []
        for order in orders:
            values = order[key] if key == "patients" else [order[key]]
            for value in values or []:
                if value and not value["code"] and value["id"]:
                    try:
                        missing.append((uuid.UUID(value["id"]), value))
                    except ValueError:
                        pass
        if missing:
            codes = {}
            identities = list({identity for identity, _ in missing})
            for start in range(0, len(identities), 1000):
                codes.update(db.execute(select(model.id, column).where(
                    model.id.in_(identities[start:start + 1000]))).all())
            for identity, value in missing:
                value["code"] = codes.get(identity) or ""


def collect(db, keys, filters, annotate=None, kinds=KINDS):
    """Every matching order, newest first. Never truncates.

    `annotate(kind, status, saved, notes, receipts, paid)` may add further facts
    for another report without changing how orders are matched or totalled.
    """
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "order_details_dates")
    budget, scanned, orders, unreadable = _budget(), 0, [], False
    for kind in kinds:
        if filters.get("order_type") and filters["order_type"] != kind:
            continue
        source = SOURCES[kind]
        model = source.Order
        clauses = _clauses(model, filters)
        scanned += db.scalar(select(func.count()).select_from(model).where(*clauses))
        if scanned > SCAN_LIMIT:
            fail("The report exceeds 20,000 orders. Narrow the order dates or other filters.",
                 422, "order_details_limit")
        rows = db.execute(select(model.id, model.number, model.mr_id, model.date, model.status,
                                 model.snapshot_ciphertext, model.doctor_id)
                          .where(*clauses).limit(SCAN_LIMIT + 1)).all()
        if len(rows) > SCAN_LIMIT:
            fail("The report exceeds 20,000 orders. Narrow the filters.", 422, "order_details_limit")
        credits, receipts = _histories(db, keys, kind, model, [row.id for row in rows], budget)
        for row in rows:
            budget()
            saved = None
            try:
                saved = source.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
                if saved.get("mrId") != str(row.mr_id) or saved.get("status") != row.status:
                    saved = None
            except EVIDENCE_ERRORS:
                saved = None
            try:
                status = effective_status(row.status, saved)
            except EVIDENCE_ERRORS:
                status = row.status
            amount, revenue, paid, due = _money(kind, status, saved, credits.get(row.id), receipts.get(row.id))
            patients = doctor = mr = None
            if saved is not None:
                raw = [saved.get("patient")] + list(saved.get("patients") or [])
                patients = [p for p in map(_identity, raw) if p]
                doctor, mr = _identity(saved.get("doctor")), _identity(saved.get("mr"))
            else:
                unreadable = True
            orders.append(dict(
                key=f"{kind}:{row.id}", kind=kind, mr_id=row.mr_id, doctor_id=row.doctor_id, number=str(row.number), date=row.date.isoformat(),
                status="In process" if status == "Approved" else status,
                patients=patients, doctor=doctor, mr=mr, amount=amount,
                revenue=revenue, paid=paid, due=due, saved=saved,
                **(annotate(kind, status, saved, credits.get(row.id), receipts.get(row.id), paid)
                   if annotate else {})))
    _fill_codes(db, orders)
    # An unreadable order cannot be matched by name, so a search result over it
    # cannot be claimed complete.
    partial = False
    term = (filters.get("search") or "").strip().casefold()
    if term:
        partial = unreadable
        orders = [o for o in orders if _matches(o, term)]
    orders.sort(key=lambda o: (o["date"], o["number"], o["key"]), reverse=True)
    return orders, partial


def _matches(order, term):
    values = [order["number"]]
    for person in [*(order["patients"] or []), order["mr"], order["doctor"]]:
        if person:
            values.extend((person["name"], person["code"]))
    return any(term in value.casefold() for value in values)


# --- presentation ------------------------------------------------------------

def summary(orders, partial, order_type):
    if partial:
        return dict(orderCount=None, revenue=UNAVAILABLE, paid=UNAVAILABLE,
                    due=None if order_type == "Lupin" else UNAVAILABLE)
    result = dict(orderCount=len(orders))
    for field in ("revenue", "paid", "due"):
        values = [o[field] for o in orders if o[field] is not False]
        result[field] = (UNAVAILABLE if any(v is None for v in values)
                         else settlements.fmt(sum(values, ZERO)))
    if order_type == "Lupin" or (orders and all(o["kind"] == "Lupin" for o in orders)):
        result["due"] = None
    return result


def _cell(value):
    """None is a dash; an unknown value stays explicitly unavailable."""
    if value is False:
        return None
    return UNAVAILABLE if value is None else settlements.fmt(value)


def present(order, *, with_details=True):
    result = {key: order[key] for key in ("key", "kind", "number", "date", "status", "patients", "doctor", "mr", "amount")}
    result.update(type=TYPE_LABELS[order["kind"]], paid=_cell(order["paid"]), due=_cell(order["due"]))
    for key in ("doctor", "mr"):
        if result[key]:
            result[key] = {"name": result[key]["name"], "code": result[key]["code"]}
    if result["patients"] is not None:
        result["patients"] = [{"name": p["name"], "code": p["code"]} for p in result["patients"]]
    if with_details:
        try:
            result["details"] = details(order)
        except EVIDENCE_ERRORS:
            result["details"] = None
    return result


def _text(value):
    return "—" if value is None or value == "" else str(value)


def _priced(value):
    return UNAVAILABLE if value is None or value == "" else str(value)


def _section(title, fields=(), columns=(), rows=()):
    return dict(title=title, fields=[[label, value] for label, value in fields],
                columns=list(columns), rows=[list(row) for row in rows])


def _optional(saved, pairs):
    return [(label, str(saved[key])) for label, key in pairs if saved.get(key) not in (None, "")]


def _immunotherapy(saved):
    fields = [("Dosage", _text(saved.get("dosage"))), ("Histamine", _text(saved.get("histamine"))),
              ("Saline", _text(saved.get("saline")))]
    fields += _optional(saved, (("Shipping", "shipping"), ("PO number", "poNumber"), ("Remarks", "remarks")))
    batch = (saved.get("orderBatch") or {}).get("number")
    if batch:
        fields.append(("Batch number", str(batch)))
    fields += _optional(saved.get("financialBreakdown") or {}, (
        ("Taxable amount", "taxableAmount"), ("Amount before discount", "preDiscountAmount"),
        ("GST", "gstAmount"), ("Discount", "discountAmount"), ("Final payable", "finalPayable"),
        ("Round off", "roundOffAmount"), ("Last amount", "lastAmount")))
    sections = [_section("Order", fields)]
    for group in saved["groups"]:
        items = group["items"]
        suborders = list(dict.fromkeys(str(i["suborderId"]) for i in items if i.get("suborderId")))
        rows = []
        for item in items:
            allergen = item.get("allergen") or {}
            rows.append([_text(allergen.get("name")),
                         _text(display_concentration(allergen.get("concentration"))),
                         _text(item.get("result")), _text(item.get("rate")),
                         _text(item.get("extract")), _text(item.get("dilution"))])
        sections.append(_section(
            "Suborder " + (", ".join(suborders) or str(group.get("id") or "")),
            [("Dosage", _text(saved.get("dosage"))), ("MRP", _priced(group.get("mrp")))],
            ("Allergen", "Concentration", "Result", "Rate", "Extract", "Dilution"), rows))
    return sections


def _kit(saved):
    from app.services.free_kits import is_free
    free = is_free(saved)
    pricing = saved.get("pricing") or {}
    kit = saved.get("kit") or {}
    lines = pricing.get("lineAmounts") or {}
    rows = []
    for key, label in (("kit", "Kit"), ("lancets", "Lancets"), ("applicators", "Applicators"), ("tray", "Tray")):
        quantity = kit.get("quantity") if key == "kit" else saved.get(key)
        if not quantity:
            continue
        if key == "kit":
            product = kit.get("custom") if kit.get("product") == "Customized" else kit.get("product")
            label = f"Kit {product} · {kit.get('volume')}"
        rows.append([label, str(quantity), "—" if free else _priced(pricing.get(f"{key}Rate")),
                     "—" if free else _priced(lines.get(key))])
    fields = [("Order for", "MR" if saved.get("orderFor") == "mr" else "Doctor")]
    fields += _optional(saved, (("Shipping", "shipping"), ("PO number", "poNumber"), ("Remarks", "remarks")))
    sections = [_section("Order", fields, ("Item", "Quantity", "Rate", "Amount"), rows)]
    if free:
        sections.append(_section("Pricing", [("Total", "Free")]))
    else:
        money = [("Gross", _priced(pricing.get("gross"))),
                 ("Forwarding charges", _priced(pricing.get("forwardingCharges"))),
                 ("Discount", (f"{pricing['discountValue']}%" if pricing.get("discountType") == "percent"
                               else _priced(pricing.get("discountValue")))),
                 ("Discount amount", _priced(pricing.get("discountAmount"))),
                 ("Taxable", _priced(pricing.get("taxable"))),
                 ("GST %", _priced(pricing.get("taxPercentage"))),
                 ("GST", _priced(pricing.get("gst"))), ("Total", _priced(pricing.get("total")))]
        money += _optional(saved, (("Business Parking", "businessParking"),))
        sections.append(_section("Pricing", money))
    return sections


def _patients(order):
    saved = order["saved"]
    resolved = {p["id"]: p["code"] for p in order["patients"] or []}
    for patient in saved.get("patients") or []:
        yield patient, resolved.get(str(patient.get("id") or ""), "")


def _spt(order):
    saved = order["saved"]
    rows = [[_text(p.get("name")), _text(code), _text(p.get("gender")), _text(p.get("age")),
             _priced(p.get("amount"))] for p, code in _patients(order)]
    fields = [("Patients", str(len(rows))), ("Total", _priced(saved.get("total")))]
    fields += _optional(saved, (("Remarks", "remarks"),))
    return [_section("Order", fields, ("Patient", "Patient ID", "Gender", "Age", "Amount"), rows)]


def _lupin(order):
    saved = order["saved"]
    rows = [[_text(p.get("name")), _text(code)] for p, code in _patients(order)]
    fields = [("Patient count", _text(saved.get("patientCount"))), ("Price", _priced(saved.get("price"))),
              ("Total", _priced(saved.get("total")))]
    fields += _optional(saved, (("Remarks", "remarks"),))
    return [_section("Order", fields, ("Patient", "Patient ID") if rows else (), rows)]


def details(order):
    """One saved-fact representation shared by the screen and all exports."""
    saved = order["saved"]
    if saved is None:
        return None
    if order["kind"] == "IT":
        return _immunotherapy(saved)
    if order["kind"] == "Kit":
        return _kit(saved)
    return _spt(order) if order["kind"] == "SPT" else _lupin(order)


# --- operations --------------------------------------------------------------

def listing(db, actor, filters, *, offset, limit):
    def work(keys):
        orders, partial = collect(db, keys, filters)
        return dict(items=[present(o) for o in orders[offset:offset + limit]], total=len(orders),
                    offset=offset, limit=limit, summary=summary(orders, partial, filters.get("order_type")))
    return read(db, actor, work)


def options(db, actor):
    def work(keys):
        identities = set()
        for kind in KINDS:
            model = SOURCES[kind].Order
            identities.update(db.scalars(select(model.mr_id).where(
                model.status.notin_(("Draft", "Cancelled")), model.mr_id.is_not(None)).distinct()))
        mrs = []
        for row in db.scalars(select(MRDirectory).where(MRDirectory.id.in_(identities))) if identities else []:
            try:
                name = row.name
            except EVIDENCE_ERRORS:
                name = UNAVAILABLE
            mrs.append(dict(id=str(row.id), name=f"{name} ({row.employeeCode})"))
        mrs.sort(key=lambda m: m["name"].casefold())
        zones = db.execute(select(Zone.id, Zone.name).where(Zone.deleted_at.is_(None))
                           .order_by(Zone.name, Zone.id)).all()
        headquarters = db.execute(select(Headquarter.id, Headquarter.name, Headquarter.zone_id)
                                  .where(Headquarter.deleted_at.is_(None))
                                  .order_by(Headquarter.name, Headquarter.id)).all()
        areas = db.execute(select(HeadquarterArea.id, HeadquarterArea.name, HeadquarterArea.headquarter_id)
                           .where(HeadquarterArea.deleted_at.is_(None))
                           .order_by(HeadquarterArea.name, HeadquarterArea.id)).all()
        return dict(
            mrs=mrs,
            zones=[dict(id=str(i), name=n) for i, n in zones],
            headquarters=[dict(id=str(i), name=n, zoneId=str(z) if z else None) for i, n, z in headquarters],
            areas=[dict(id=str(i), name=n, hqId=str(h)) for i, n, h in areas])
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
                     409, "order_details_selection")
        elif partial:
            fail("An unreadable order prevents a complete search result. No file was created.",
                 503, "order_details_unavailable")
        if not orders:
            fail("No orders to export.", 422, "order_details_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer orders.",
                 422, "order_details_export_limit")
        return [present(o) for o in orders]
    return read(db, actor, work)
