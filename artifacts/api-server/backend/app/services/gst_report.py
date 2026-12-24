"""Read-only Super Admin GST Report: saved sales GST and saved purchase-order GST.

Every amount comes from the saved order or purchase order. Nothing is derived from
current GST settings, rates or master data, and nothing is written. A missing or
unreadable fact stays "Unavailable"; it is never zero.
"""
from decimal import Decimal
from time import monotonic

from sqlalchemy import func, or_, select, text
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import get_settings
from app.db.doctor_models import DoctorDirectory
from app.db.headquarter_models import Headquarter, HeadquarterArea
from app.db.mr_models import MRDirectory
from app.db.purchase_order_models import PurchaseOrder as PO, PurchaseOrderLine as Line
from app.db.purchase_received_models import PurchaseReceipt as PR
from app.db.zone_models import Zone
from app.services import immunotherapy_financials as financials, mr_orders, mr_report, purchase_orders, settlements
from app.services import gst_report_export as documents
from app.services import order_details_report as base
from app.services.capability_policy import is_super_admin
from app.services.directory_runtime import crypto_scope
from app.services.free_kits import chargeable_clause, is_free
from app.services.immunotherapy import ImmError
from app.services.mr_dashboard_financials import EVIDENCE_ERRORS
from app.services.order_invoice_references import saved_reference
from app.services.order_lifecycle import effective_status
from app.services.purchase_order_tax import COMPONENTS
from app.services.purchase_received import fulfillment
from app.services.purchase_received_crypto import PRError, ReceiptCrypto
from app.services.shipments import SOURCES

KINDS = ("IT", "Kit")  # SPT and Lupin save no GST.
APPROVED = ("In process", "Shipped", "Delivered")
# "Confirmed"/"Saved" rows count only when the saved order carries its approval.
CANDIDATES = ("Approved", *APPROVED, "Confirmed", "Saved")
UNAVAILABLE = base.UNAVAILABLE
ZERO = settlements.ZERO
SCAN_LIMIT = settlements.SCAN_LIMIT
BUDGET_SECONDS = 45
SALES_AMOUNTS = ("taxable", "gst", "total")
PURCHASE_AMOUNTS = ("taxable", *COMPONENTS, "gst", "total")


def fail(message, status=422, code="gst_report"):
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
        fail("The GST Report could not be read. Retry.", 503, "gst_report_unavailable")
    except Exception:
        db.rollback()
        raise


def _budget():
    deadline = monotonic() + BUDGET_SECONDS

    def check():
        if monotonic() > deadline:
            fail("The report exceeded its read time. Narrow the filters and retry.", 503, "gst_report_budget")
    return check


def _dates(filters):
    if filters.get("date_from") and filters.get("date_to") and filters["date_from"] > filters["date_to"]:
        fail("From date must be on or before To date.", 422, "gst_report_dates")


def _text(value):
    return UNAVAILABLE if value is None else settlements.fmt(value)


def _sum(values, any_rows):
    """Total of the known values. Rows with nothing known are not a zero total."""
    known = [value for value in values if value is not None]
    return UNAVAILABLE if any_rows and not known else settlements.fmt(sum(known, ZERO))


def _months(orders):
    groups = {}
    for order in orders:
        groups.setdefault(order["date"][:7], []).append(order)
    return sorted(groups.items(), reverse=True)


# --- sales -------------------------------------------------------------------

def _immunotherapy_money(saved):
    evidence = saved.get("financialBreakdown")
    if not evidence:
        return None
    stamped = any(key in evidence for key in ("source", "recordedBy", "recordedAt"))
    money = financials.checked(evidence, saved.get("totalMinor"), saved=stamped, require_total_minor=False)
    return dict(taxable=Decimal(money.taxableAmount), rate=None, gst=Decimal(money.gstAmount),
                discount=Decimal(money.discountAmount), total=Decimal(money.finalPayable))


def _kit_money(saved):
    pricing = saved.get("pricing")
    if not pricing:
        return None
    money = {key: settlements.exact(pricing.get(key)) for key in ("taxable", "gst", "total")}
    # A missing rate or discount does not hide the saved GST amounts.
    for key, field in (("rate", "taxPercentage"), ("discount", "discountAmount")):
        try:
            money[key] = settlements.exact(pricing.get(field))
        except EVIDENCE_ERRORS:
            money[key] = None
    return money


def _sale(kind, row, saved, status):
    order = dict(key=f"{kind}:{row.id}", kind=kind, number=str(row.number), date=row.date.isoformat(),
                 status=status, readable=saved is not None, money=None, invoice=None, irn=None,
                 billed=None, mr=None, doctor=None, patients=None)
    if saved is None:
        return order
    try:
        order["money"] = (_immunotherapy_money if kind == "IT" else _kit_money)(saved)
    except EVIDENCE_ERRORS:
        order["money"] = None
    try:
        order["invoice"] = saved_reference(kind, row, saved)
    except ImmError:
        order["invoice"] = None
    irn = saved.get("irn")
    order["irn"] = str(irn["number"]) if isinstance(irn, dict) and irn.get("number") else None
    # Supply orders bill the saved billing doctor; a saved order without one bills its MR.
    order["mr"] = base._identity(saved.get("mr"))
    order["doctor"] = base._identity(saved.get("billing")) or base._identity(saved.get("doctor"))
    order["billed"] = order["doctor"] or order["mr"]
    return order


def _matches_sale(order, term):
    values = [order["number"], order["invoice"], order["irn"]]
    for person in (order["billed"], order["mr"]):
        if person:
            values.extend((person["name"], person["code"]))
    return any(term in value.casefold() for value in values if value)


def _collect_sales(db, keys, filters):
    """(every matching approved order newest first, whether a search may be incomplete)."""
    _dates(filters)
    budget, scanned, orders = _budget(), 0, []
    for kind in KINDS:
        if filters.get("order_type") and filters["order_type"] != kind:
            continue
        source = SOURCES[kind]
        model = source.Order
        clauses = base._clauses(model, filters) + [model.status.in_(CANDIDATES)]
        if kind == "Kit":
            clauses.append(chargeable_clause(model))
        scanned += db.scalar(select(func.count()).select_from(model).where(*clauses))
        if scanned > SCAN_LIMIT:
            fail("The report exceeds 20,000 orders. Narrow the order dates or other filters.",
                 422, "gst_report_limit")
        rows = db.execute(select(model.id, model.number, model.mr_id, model.date, model.version, model.status,
                                 model.snapshot_ciphertext).where(*clauses).limit(SCAN_LIMIT + 1)).all()
        if len(rows) > SCAN_LIMIT:
            fail("The report exceeds 20,000 orders. Narrow the filters.", 422, "gst_report_limit")
        for row in rows:
            budget()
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
            if status not in APPROVED:
                continue
            damaged_free = False
            if kind == "Kit" and saved is not None:
                try:
                    if is_free(saved):
                        continue
                except ImmError:
                    damaged_free = True
            order = _sale(kind, row, saved, status)
            if damaged_free:
                order["money"] = order["invoice"] = None
            orders.append(order)
    base._fill_codes(db, orders)
    partial = False
    term = (filters.get("search") or "").strip().casefold()
    if term:
        partial = any(not order["readable"] for order in orders)
        orders = [order for order in orders if _matches_sale(order, term)]
    orders.sort(key=lambda o: (o["date"], o["number"], o["key"]), reverse=True)
    return orders, partial


def _present_sale(order):
    money = order["money"] or {}
    result = {key: order[key] for key in ("key", "kind", "number", "date", "status")}
    result["type"] = base.TYPE_LABELS[order["kind"]]
    for key in ("invoice", "irn"):
        result[key] = order[key] if order["readable"] else UNAVAILABLE
    for key in ("billed", "mr"):
        person = order[key]
        result[key] = {"name": person["name"], "code": person["code"]} if person else None
    result["readable"] = order["readable"]
    result["gstRate"] = UNAVAILABLE if money.get("rate") is None else format(money["rate"], "f")
    for key in ("taxable", "gst", "discount", "total"):
        result[key] = _text(money.get(key))
    return result


def _sales_amounts(orders, names):
    return {name: _sum((o["money"][name] if o["money"] else None for o in orders), bool(orders))
            for name in names}


def _sales_summary(orders, partial):
    if partial:
        return dict(orderCount=None, missing=None, **{name: UNAVAILABLE for name in SALES_AMOUNTS})
    return dict(orderCount=len(orders), missing=sum(o["money"] is None for o in orders),
                **_sales_amounts(orders, SALES_AMOUNTS))


def _sales_monthly(orders, partial):
    result = []
    for month, mine in _months(orders):
        for kind in KINDS:
            typed = [o for o in mine if o["kind"] == kind]
            if not typed:
                continue
            row = dict(month=month, type=base.TYPE_LABELS[kind])
            if partial:
                row.update(orderCount=None, missing=None, taxable=UNAVAILABLE, gst=UNAVAILABLE)
            else:
                row.update(orderCount=len(typed), missing=sum(o["money"] is None for o in typed),
                           **_sales_amounts(typed, ("taxable", "gst")))
            result.append(row)
    return result


# --- purchases ---------------------------------------------------------------

def _paise(value):
    if type(value) is not int or value < 0:
        return None
    return (Decimal(value) / 100).quantize(Decimal(".01"))


def _purchase(row):
    basis = row.tax_basis if isinstance(row.tax_basis, dict) else {}
    split = row.tax_components if isinstance(row.tax_components, dict) else {}
    parts = {key: _paise(split.get(key)) for key in COMPONENTS}
    if any(value is None for value in parts.values()):
        parts = dict.fromkeys(COMPONENTS)
    place = basis.get("placeOfSupplyName")
    if place and basis.get("placeOfSupplyCode"):
        place = f"{place} ({basis['placeOfSupplyCode']})"
    return dict(row=row, key=str(row.id), date=row.po_date.isoformat(), number=row.number,
                vendor=row.vendor_name, gstin=basis.get("supplierGstin") or None, place=place or None,
                location=row.location_name,
                money=dict(taxable=_paise(row.subtotal), gst=_paise(row.gst_amount), total=_paise(row.total), **parts))


def _collect_purchases(db, filters):
    _dates(filters)
    clauses = [PO.status == "open"]  # "open" is every purchase order that is not deleted.
    if filters.get("date_from"):
        clauses.append(PO.po_date >= filters["date_from"])
    if filters.get("date_to"):
        clauses.append(PO.po_date <= filters["date_to"])
    if filters.get("vendor_id"):
        clauses.append(PO.vendor_id == filters["vendor_id"])
    if filters.get("location_id"):
        clauses.append(PO.location_id == filters["location_id"])
    term = (filters.get("search") or "").strip()
    if term:
        like = purchase_orders.pattern(term)
        clauses.append(or_(*(column.ilike(like, escape="\\") for column in (
            PO.number, PO.vendor_name, PO.location_name, PO.tax_basis["supplierGstin"].as_string()))))
    rows = db.scalars(select(PO).where(*clauses).order_by(PO.po_date.desc(), PO.created_at.desc(), PO.id.desc())
                      .limit(SCAN_LIMIT + 1)).all()
    if len(rows) > SCAN_LIMIT:
        fail("The report exceeds 20,000 purchase orders. Narrow the PO dates or other filters.",
             422, "gst_report_limit")
    return [_purchase(row) for row in rows]


def _receiving(db, orders):
    """Purchase Received's own fulfillment status, read only for the rows shown or exported."""
    result = {order["key"]: "Open" for order in orders}
    if not orders or not db.scalar(text("SELECT to_regclass('purchase_receipts') IS NOT NULL")):
        return result
    budget, identities, receipts = _budget(), [order["row"].id for order in orders], {}
    for start in range(0, len(identities), 1000):
        for row in db.scalars(select(PR).where(PR.po_id.in_(identities[start:start + 1000]),
                                               PR.status == "active")):
            receipts.setdefault(row.po_id, []).append(row)
    crypto = None
    for identity, saved in receipts.items():
        budget()
        try:
            crypto = crypto or ReceiptCrypto(get_settings(), db)
            lines = db.scalars(select(Line).where(Line.order_id == identity, Line.position >= 0))
            po = {"lines": [{"id": str(line.id),
                             "quantity": purchase_orders.operational_line(db, line)["quantity"]} for line in lines]}
            result[str(identity)] = fulfillment(po, [crypto.open(row.id, "receipt", row.payload_ciphertext)
                                                     for row in saved])
        except (PRError, *EVIDENCE_ERRORS):
            result[str(identity)] = UNAVAILABLE
    return result


def _present_purchases(db, orders):
    receiving = _receiving(db, orders)
    return [dict({key: order[key] for key in ("key", "date", "number", "vendor", "gstin", "place", "location")},
                 receiving=receiving[order["key"]],
                 **{name: _text(order["money"][name]) for name in PURCHASE_AMOUNTS})
            for order in orders]


def _purchase_amounts(orders):
    return {name: _sum((o["money"][name] for o in orders), bool(orders)) for name in PURCHASE_AMOUNTS}


def _missing_split(orders):
    return sum(o["money"]["cgst"] is None for o in orders)


def _purchase_summary(orders):
    return dict(orderCount=len(orders), missingSplit=_missing_split(orders), **_purchase_amounts(orders))


def _purchase_monthly(orders):
    return [dict(month=month, orderCount=len(mine), missingSplit=_missing_split(mine), **_purchase_amounts(mine))
            for month, mine in _months(orders)]


# --- operations --------------------------------------------------------------

def sales(db, actor, filters, *, offset, limit):
    def work(keys):
        orders, partial = _collect_sales(db, keys, filters)
        return dict(items=[_present_sale(o) for o in orders[offset:offset + limit]], total=len(orders),
                    offset=offset, limit=limit, summary=_sales_summary(orders, partial),
                    monthly=_sales_monthly(orders, partial))
    return read(db, actor, work)


def purchases(db, actor, filters, *, offset, limit):
    def work(_):
        orders = _collect_purchases(db, filters)
        return dict(items=_present_purchases(db, orders[offset:offset + limit]), total=len(orders),
                    offset=offset, limit=limit, summary=_purchase_summary(orders),
                    monthly=_purchase_monthly(orders))
    return read(db, actor, work)


def options(db, actor):
    # The sales choices are the other order reports' own MR, doctor and geography lists.
    try:
        result = mr_report.options(db, actor)
    except ImmError as error:
        if error.code != "mr_report_unavailable":
            raise
        fail("GST Report filters could not be read. Retry.", 503, "gst_report_unavailable")

    def work(_):
        def saved(identity, name):
            rows = db.execute(select(identity, func.max(name)).where(PO.status == "open").group_by(identity)).all()
            return sorted((dict(id=str(i), name=n) for i, n in rows), key=lambda r: (r["name"].casefold(), r["id"]))
        return dict(result, vendors=saved(PO.vendor_id, PO.vendor_name),
                    locations=saved(PO.location_id, PO.location_name))
    return read(db, actor, work)


def _filter_labels(db, filters):
    """Applied filters by name, for the exported file."""
    result = [(label, filters[key]) for label, key in (("From", "date_from"), ("To", "date_to")) if filters.get(key)]
    result = [(label, documents.date_text(value.isoformat())) for label, value in result]
    if filters.get("order_type"):
        result.append(("Order Type", base.TYPE_LABELS[filters["order_type"]]))
    for label, key, model, code in (("MR", "mr_id", MRDirectory, "employeeCode"),
                                    ("Doctor", "doctor_id", DoctorDirectory, "doctorNumber"),
                                    ("Zone", "zone_id", Zone, None), ("HQ", "hq_id", Headquarter, None),
                                    ("Area", "area_id", HeadquarterArea, None)):
        if filters.get(key):
            row = db.get(model, filters[key])
            try:
                name = str(row.name) if row is not None else UNAVAILABLE
                if code and row is not None:
                    name = f"{name} ({getattr(row, code)})"
            except EVIDENCE_ERRORS:
                name = UNAVAILABLE
            result.append((label, name))
    for label, key, identity, name in (("Vendor", "vendor_id", PO.vendor_id, PO.vendor_name),
                                       ("Location", "location_id", PO.location_id, PO.location_name)):
        if filters.get(key):
            value = db.scalar(select(func.max(name)).where(identity == filters[key], PO.status == "open"))
            result.append((label, value or UNAVAILABLE))
    if (filters.get("search") or "").strip():
        result.append(("Search", filters["search"].strip()))
    return result


def export(db, actor, report, filters, *, scope, keys_selected, limit):
    """One complete document from the same applied result as the screen, or a clear failure."""
    filters = {} if scope == "all" else filters

    def work(keys):
        if report == "sales":
            orders, partial = _collect_sales(db, keys, filters)
        else:
            orders, partial = _collect_purchases(db, filters), False
        if scope == "selected":
            wanted = set(keys_selected)
            orders = [o for o in orders if o["key"] in wanted]
            if len(orders) != len(wanted):
                fail("Some selected orders no longer match. No file was created. Select the orders again.",
                     409, "gst_report_selection")
            partial = False
        elif partial:
            fail("An unreadable order prevents a complete search result. No file was created.",
                 503, "gst_report_unavailable")
        if not orders:
            fail("No orders to export.", 422, "gst_report_empty")
        if len(orders) > limit:
            fail(f"An export holds at most {limit:,} orders. Narrow the filters or select fewer orders.",
                 422, "gst_report_export_limit")
        labels = [("Rows", {"all": "All orders", "filtered": "Filtered result", "selected": "Selected rows"}[scope]),
                  *_filter_labels(db, filters)]
        if report == "sales":
            return documents.sales_document([_present_sale(o) for o in orders], _sales_summary(orders, partial),
                                            _sales_monthly(orders, partial), labels)
        return documents.purchase_document(_present_purchases(db, orders), _purchase_summary(orders),
                                           _purchase_monthly(orders), labels)
    return read(db, actor, work)
