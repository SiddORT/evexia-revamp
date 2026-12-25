"""Read-only Super Admin inventory reports.

Every report is a list of rows built from saved facts, then filtered, totalled
and paged by the same code. Purchase reports price quantities at the saved PO
line rate; all other values are saved actual cost only. An unknown cost stays
"Unavailable" and is counted out of the totals, never treated as zero.
"""
import uuid
from calendar import monthrange
from datetime import date, datetime, timedelta
from decimal import Decimal, ROUND_HALF_UP, localcontext
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.orm import load_only

from app.core.config import get_settings
from app.db.allergen_models import AllergenProduct
from app.db.expiry_models import ExpiryDisposal
from app.db.finished_models import FinishedUnit
from app.db.immunotherapy_models import ImmunotherapyOrder
from app.db.in_house_stock_models import InHouseStock
from app.db.inventory_models import InventoryMovement
from app.db.location_models import StorageLocation
from app.db.purchase_order_models import PurchaseOrder, PurchaseOrderLine
from app.db.purchase_received_models import PurchaseReceipt
from app.services import finished_inventory, inventory as inv, order_consumption, reserve_movements
from app.core.report_capabilities import REPORT_SOURCES
from app.services.capability_policy import authorize_options
from app.services.directory_inventory import DirectoryCryptoError
from app.services.expiry_policy import state as expiry_state, today
from app.services.immunotherapy import ImmError
from app.services.in_house_stock import LOCK as RESERVE_LOCK
from app.services.inventory_expiry import cost_basis, cost_rows, current_rows, normalize_disposal
from app.services.opening_stock_transfer import format_export_concentration
from app.services.purchase_order_tax import calculate_components
from app.services.purchase_orders import POError, operational_lines
from app.services.purchase_received_crypto import PRError, ReceiptCrypto

LIMIT = 5000
UNAVAILABLE = "Unavailable"
ZERO = Decimal(0)
LOCAL = ZoneInfo("Asia/Kolkata")
TYPES = [("allergen", "Allergen"), ("in_house", "In-house"), ("finished", "Finished")]
TYPE_LABELS = dict(TYPES)


def fail(message, status=422, code="inventory_report"):
    raise ImmError(message, status, code)


def read(db, actor, spec, work, *, export=False):
    try:
        resource = REPORT_SOURCES[spec["source"]]
        authorize_options(db, actor, ((resource, "export" if export else None),), error=ImmError)
        # The same lock order as the operational stock screens.
        inv.lock(db)
        db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": RESERVE_LOCK})
        with localcontext() as context:
            context.prec = 60
            result = work()
        db.commit()
        return result
    except ImmError:
        db.rollback()
        raise
    except (PRError, POError) as error:
        db.rollback()
        fail(error.message, error.status, "inventory_report" if error.status == 422 else error.code)
    except DirectoryCryptoError:
        db.rollback()
        fail("Encrypted report evidence is unavailable. Retry.", 503, "inventory_report_unavailable")
    except SQLAlchemyError:
        db.rollback()
        fail("The report could not be read. Retry.", 503, "inventory_report_unavailable")
    except (ValueError, KeyError, TypeError, ArithmeticError, AttributeError, IndexError, StopIteration):
        db.rollback()
        fail("A saved record is unreadable. No partial report was returned.", 409, "inventory_report_unreadable")
    except Exception:
        db.rollback()
        raise


# --- shared helpers ----------------------------------------------------------

def _bounded(db, statement, limit=LIMIT):
    rows = list(db.scalars(statement.limit(limit + 1)))
    if len(rows) > limit:
        fail(f"This report exceeds the safe limit of {limit:,} records. Narrow the filters; no partial result was returned.")
    return rows


def _chunks(values, size=1000):
    values = list(values)
    for start in range(0, len(values), size):
        yield values[start:start + size]


def _lookup(db, column, identity, identities):
    result = {}
    for part in _chunks(set(identities)):
        for row in db.execute(select(identity, column).where(identity.in_(part))):
            result[row[0]] = row[1]
    return result


def _products(db, identities):
    result = {}
    for part in _chunks({i for i in identities if i}):
        for row in db.scalars(select(AllergenProduct).where(AllergenProduct.id.in_(part))):
            result[row.id] = row
    return result


def _day(value):
    """The local business date of a saved instant."""
    if value is None:
        return None
    if isinstance(value, str):
        value = datetime.fromisoformat(value)
    return value.astimezone(LOCAL).date().isoformat()


def money(value):
    return UNAVAILABLE if value is None else format(value.quantize(Decimal(".01"), rounding=ROUND_HALF_UP), "f")


def _amount(value, unit):
    return f"{inv.q(value)} {unit}"


def _by_unit(pairs):
    """Quantities are added within a unit only."""
    totals = {}
    for value, unit in pairs:
        totals[unit] = totals.get(unit, ZERO) + value
    return "; ".join(_amount(total, unit) for unit, total in sorted(totals.items())) or "0.00"


def _plural(number, word):
    return f"{number:,} {word}{'' if number == 1 else 's'}"


def _card(label, value, kind="count", note=""):
    return dict(label=label, value=value, type=kind, note=note)


def _money_card(label, values, noun="item", prefix=""):
    """A total of the known values that always says what it leaves out."""
    known = [v for v in values if v is not None]
    missing = len(values) - len(known)
    total = None if missing and not known else sum(known, ZERO)
    note = [prefix] if prefix else []
    if missing:
        note.append(f"{_plural(missing, noun)} left out: cost unavailable")
    return _card(label, money(total), "money", " · ".join(note))


def _row(key, cells, facets=None, dates=None, **data):
    return dict(key=key, cells=cells, facets=facets or {}, dates=dates or {}, data=data)


def _facet(identity, label):
    return [(str(identity), str(label))] if identity and label else []


# --- purchases ---------------------------------------------------------------

def _purchase_data(db, filters):
    """Open PO lines and their active receipts. Saved PO rates only."""
    statement = select(PurchaseOrder).where(PurchaseOrder.status == "open")
    if filters.get("po_from"):
        statement = statement.where(PurchaseOrder.po_date >= date.fromisoformat(filters["po_from"]))
    if filters.get("po_to"):
        statement = statement.where(PurchaseOrder.po_date <= date.fromisoformat(filters["po_to"]))
    if filters.get("vendor"):
        statement = statement.where(PurchaseOrder.vendor_id == uuid.UUID(filters["vendor"]))
    orders = _bounded(db, statement.order_by(PurchaseOrder.po_date.desc(), PurchaseOrder.number))
    lines, receipts = [], []
    for part in _chunks([o.id for o in orders]):
        lines += _bounded(db, select(PurchaseOrderLine).where(
            PurchaseOrderLine.order_id.in_(part), PurchaseOrderLine.position >= 0
        ).order_by(PurchaseOrderLine.order_id, PurchaseOrderLine.position))
        receipts += _bounded(db, select(PurchaseReceipt).where(
            PurchaseReceipt.po_id.in_(part), PurchaseReceipt.status == "active"
        ).order_by(PurchaseReceipt.received_date, PurchaseReceipt.number))
    if len(lines) > LIMIT or len(receipts) > LIMIT:
        fail(f"This report exceeds the safe limit of {LIMIT:,} records. Narrow the PO date or vendor.")
    crypto = ReceiptCrypto(get_settings(), db)
    received, known = {}, {str(line.id) for line in lines}
    crypto.prefetch("receipt", [row.id for row in receipts])
    for row in receipts:
        data = crypto.open(row.id, "receipt", row.payload_ciphertext)
        for entry in data["lines"]:
            if entry["lineId"] not in known:
                raise ValueError("Receipt line has no current PO line")
            received.setdefault(entry["lineId"], []).append((data, entry))
    by_order = {}
    for line in lines:
        by_order.setdefault(line.order_id, []).append(line)
    products = _products(db, [line.product_id for line in lines])
    saved = operational_lines(db, lines)
    for order in orders:
        for line in by_order.get(order.id, []):
            yield order, line, saved[line.id], products.get(line.product_id), received.get(str(line.id), [])


def _po_value(order, snapshot, quantity):
    if not quantity:
        return ZERO, ZERO
    price, gst = Decimal(str(snapshot["unitPrice"])), Decimal(str(snapshot["gst"]))
    treatment = (order.tax_basis or {}).get("treatment")
    if treatment:
        parts = calculate_components(quantity, price, gst, treatment)
        return Decimal(parts["subtotal"]) / 100, Decimal(parts["gstAmount"]) / 100
    value = (quantity * price).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)
    return value, (value * gst / 100).quantize(Decimal(".01"), rounding=ROUND_HALF_UP)


def _po_facets(order, product, snapshot, location_id, location_name):
    name = snapshot["productName"]
    category = product.category_name if product else None
    return dict(vendor=_facet(order.vendor_id, order.vendor_name), category=_facet(category, category),
                allergen=_facet(product.id if product else None, name),
                location=_facet(location_id, location_name))


def purchase_rows(db, filters):
    result = []
    for order, line, snapshot, product, entries in _purchase_data(db, filters):
        ordered = Decimal(str(snapshot["quantity"]))
        for receipt, entry in entries or [(None, None)]:
            accepted = Decimal(entry["acceptedQty"]) if entry else ZERO
            rejected = Decimal(entry["rejectedQty"]) if entry else ZERO
            value, gst = _po_value(order, snapshot, accepted)
            location_id = receipt["locationId"] if receipt else order.location_id
            location = receipt["locationName"] if receipt else order.location_name
            received_date = receipt["receivedDate"] if receipt else None
            result.append(_row(
                f"{line.id}:{receipt['id'] if receipt else 'none'}",
                dict(po=order.number, po_date=order.po_date.isoformat(), received_date=received_date,
                     vendor=order.vendor_name, allergen=snapshot["productName"],
                     batch=entry["batchNo"] if entry else "—", expiry=entry["expiryDate"] if entry else None,
                     location=location, ordered=_amount(ordered, inv.ALLERGEN_UNIT),
                     accepted=_amount(accepted, inv.ALLERGEN_UNIT), rejected=_amount(rejected, inv.ALLERGEN_UNIT),
                     rate=str(snapshot["unitPrice"]), value=money(value), gst=money(gst), total=money(value + gst)),
                _po_facets(order, product, snapshot, location_id, location),
                dict(po=order.po_date.isoformat(), received=received_date),
                line=str(line.id), ordered=ordered, accepted=accepted, rejected=rejected, value=value, gst=gst))
    return result


def purchase_cards(rows):
    ordered = {r["data"]["line"]: r["data"]["ordered"] for r in rows}  # Once per PO line.
    total = lambda key: sum((r["data"][key] for r in rows), ZERO)
    ml = lambda value: _amount(value, inv.ALLERGEN_UNIT)
    return [_card("Ordered quantity", ml(sum(ordered.values(), ZERO)), "quantity"),
            _card("Accepted quantity", ml(total("accepted")), "quantity"),
            _card("Rejected quantity", ml(total("rejected")), "quantity"),
            _card("Purchase value (PO value)", money(total("value")), "money"),
            _card("GST (PO rate)", money(total("gst")), "money"),
            _card("Total purchase cost (PO value)", money(total("value") + total("gst")), "money")]


def pending_rows(db, filters):
    result, day = [], today()
    for order, line, snapshot, product, entries in _purchase_data(db, filters):
        ordered = Decimal(str(snapshot["quantity"]))
        accepted = sum((Decimal(entry["acceptedQty"]) for _, entry in entries), ZERO)
        pending = ordered - accepted
        if pending <= 0:
            continue
        value, gst = _po_value(order, snapshot, pending)
        result.append(_row(
            str(line.id),
            dict(po=order.number, po_date=order.po_date.isoformat(), vendor=order.vendor_name,
                 location=order.location_name, allergen=snapshot["productName"],
                 ordered=_amount(ordered, inv.ALLERGEN_UNIT), accepted=_amount(accepted, inv.ALLERGEN_UNIT),
                 pending=_amount(pending, inv.ALLERGEN_UNIT), days=str((day - order.po_date).days),
                 value=money(value), gst=money(gst)),
            _po_facets(order, product, snapshot, order.location_id, order.location_name),
            dict(po=order.po_date.isoformat()),
            order=str(order.id), pending=pending, value=value, gst=gst))
    result.sort(key=lambda r: (r["dates"]["po"], r["cells"]["po"]))
    return result


def pending_cards(rows):
    total = sum((r["data"]["value"] + r["data"]["gst"] for r in rows), ZERO)
    return [_card("Pending POs", len({r["data"]["order"] for r in rows})),
            _card("Pending lines", len(rows)),
            _card("Pending quantity", _amount(sum((r["data"]["pending"] for r in rows), ZERO), inv.ALLERGEN_UNIT), "quantity"),
            _card("Pending value including GST (PO value)", money(total), "money")]


# --- in-house stock ------------------------------------------------------------

EXPIRY_STATUS = {"today": ("expired", "Expired"), "expired": ("expired", "Expired"),
                 "next15": ("next15", "Expiring within 15 days"), "future": ("future", "Later expiry"),
                 "unknown": ("unknown", "Unknown expiry")}


def in_house_rows(db, filters):
    crypto = inv.InventoryCrypto(get_settings(), db)
    items = []
    reserves = inv.bounded(db, select(InHouseStock).order_by(InHouseStock.id))
    crypto.prefetch("in_house_reserve", [row.id for row in reserves])
    held = [(row, crypto.open(row.id, "in_house_reserve", row.payload_ciphertext)) for row in reserves]
    amounts = reserve_movements.balances_for(db, [meta for _, meta in held])
    costs = cost_rows(db, crypto, [("reserve", row.id) for row, _ in held])
    for row, meta in held:
        basis = cost_basis(db, crypto, "reserve", row.id, meta, costs)
        balances = {uuid.UUID(k): v for k, v in amounts[meta["id"]].items() if v > 0}
        items.append(dict(
            kind="entry", id=str(row.id), source=None, type="In-house stock", product=uuid.UUID(meta["allergenId"]),
            name=meta["allergenName"], category=meta.get("categoryName"), concentration=meta["concentration"],
            batch=meta.get("batch"), added_on=_day(row.created_at), expiry=meta.get("expiryDate"),
            unit=inv.normalize_unit(meta.get("unit")), added=inv.quantity(meta["quantity"]),
            balances=balances or {uuid.UUID(meta["locationId"]): ZERO}, basis=basis))
    lots = inv.bounded(db, select(inv.Lot).where(inv.Lot.reserve_movement_id.is_not(None)).order_by(inv.Lot.id))
    reversed_lots = set()
    for part in _chunks([lot.id for lot in lots]):
        # An edited movement replaces its output lot; the reversed one is not stock.
        reversed_lots |= set(db.scalars(select(inv.Posting.lot_id).where(
            inv.Posting.lot_id.in_(part),
            inv.Posting.source_key.startswith("dilution-reversal:", autoescape=True))))
    lots = [lot for lot in lots if lot.id not in reversed_lots]
    balances = {}
    for part in _chunks([lot.id for lot in lots]):
        for balance in inv.bounded(db, select(inv.Balance).where(inv.Balance.lot_id.in_(part)).order_by(inv.Balance.id)):
            if balance.quantity > 0:
                balances.setdefault(balance.lot_id, {})[balance.location_id] = balance.quantity
    moved = _lookup(db, InventoryMovement.created_at, InventoryMovement.id, [lot.reserve_movement_id for lot in lots])
    products = _products(db, [lot.product_id for lot in lots])
    crypto.prefetch("lot", [lot.id for lot in lots])
    opened = [(lot, crypto.open(lot.id, "lot", lot.payload_ciphertext)) for lot in lots]
    costs = cost_rows(db, crypto, [("lot", lot.id) for lot, _ in opened]
                      + [("reserve", uuid.UUID(meta["reserveId"])) for _, meta in opened
                         if meta.get("source") == "in_house_dilution"])
    for lot, meta in opened:
        if meta.get("source") != "in_house_dilution":
            raise ValueError("Unknown dilution origin")
        product = products.get(lot.product_id)
        items.append(dict(
            kind="dilution", id=str(lot.id), source=meta["reserveId"], type="Dilution", product=lot.product_id,
            name=meta["productName"], category=product.category_name if product else None,
            concentration=meta["concentration"], batch=meta.get("batchNo"),
            added_on=_day(moved[lot.reserve_movement_id]), expiry=meta.get("expiryDate"),
            unit=inv.normalize_unit(meta.get("unit")), added=inv.rounded_quantity(lot.accepted),
            balances=balances.get(lot.id) or {lot.origin_id: ZERO},
            basis=cost_basis(db, crypto, "lot", lot.id, meta, costs)))
    locations = _lookup(db, StorageLocation.name, StorageLocation.id,
                        [i for item in items for i in item["balances"] if i])
    day, result = today(), []
    items.sort(key=lambda i: (i["name"].casefold(), i["id"]))
    items.sort(key=lambda i: i["added_on"], reverse=True)
    for item in items:
        rate = Decimal(item["basis"]["unitCost"]) if item["basis"] else None
        status = EXPIRY_STATUS[expiry_state(item["expiry"], day)]
        for location_id, remaining in sorted(item["balances"].items(), key=lambda pair: str(pair[0])):
            location = locations.get(location_id, "Unallocated")
            value = None if rate is None else remaining * rate
            result.append(_row(
                f"{item['kind']}:{item['id']}:{location_id}",
                dict(type=item["type"], allergen=item["name"], concentration=item["concentration"],
                     batch=item["batch"] or "—", added_date=item["added_on"], expiry=item["expiry"],
                     location=location, added=_amount(item["added"], item["unit"]),
                     remaining=_amount(remaining, item["unit"]), cost=money(value)),
                dict(type=_facet(item["kind"], item["type"]), category=_facet(item["category"], item["category"]),
                     allergen=_facet(item["product"], item["name"]), location=_facet(location_id, location),
                     expiry_status=[status]),
                dict(added=item["added_on"]),
                item=item["id"], source=item["source"], unit=item["unit"], added=item["added"],
                remaining=remaining, expired=status[0] == "expired", value=value))
    return result


def in_house_cards(rows):
    items = {r["data"]["item"]: r["data"] for r in rows}
    # A dilution is made from its entry: with both listed, its volume is not added again.
    added = [(d["added"], d["unit"]) for d in items.values() if d["source"] not in items]
    missing = len({r["data"]["item"] for r in rows if r["data"]["value"] is None})
    known = [r["data"]["value"] for r in rows if r["data"]["value"] is not None]
    total = None if missing and not known else sum(known, ZERO)
    return [_card("Items", len(items)),
            _card("Quantity added", _by_unit(added), "quantity"),
            _card("Remaining", _by_unit((r["data"]["remaining"], r["data"]["unit"]) for r in rows), "quantity"),
            _card("Expired", _by_unit((r["data"]["remaining"], r["data"]["unit"]) for r in rows if r["data"]["expired"]), "quantity"),
            _card("Total actual cost of remaining", money(total), "money",
                  f"{_plural(missing, 'item')} left out: cost unavailable" if missing else ""),
            _card("Items without cost", missing)]


# --- finished floor ------------------------------------------------------------

# Only the original finished-inventory columns, as the disposal projection does.
UNIT_COLUMNS = (FinishedUnit.id, FinishedUnit.source_order_id, FinishedUnit.source_suborder, FinishedUnit.status,
                FinishedUnit.version, FinishedUnit.expiry, FinishedUnit.returned_at,
                FinishedUnit.destination_order_id, FinishedUnit.destination_suborder, FinishedUnit.payload_ciphertext)
BOTTLE_STATUS = [("available", "Available"), ("used", "Used"), ("expired", "Expired"),
                 ("disposal", "Pending disposal"), ("disposed", "Disposed")]


def _units(db, *conditions):
    return inv.bounded(db, select(FinishedUnit).options(load_only(*UNIT_COLUMNS, raiseload=True))
                       .where(*conditions).order_by(FinishedUnit.id))


def finished_rows(db, filters):
    crypto = inv.InventoryCrypto(get_settings(), db)
    units = _units(db)
    numbers = _lookup(db, ImmunotherapyOrder.number, ImmunotherapyOrder.id,
                      [u.destination_order_id for u in units if u.destination_order_id])
    day, result = today(), []
    for unit in units:
        original = crypto.open(unit.id, "finished_original", unit.payload_ciphertext)
        status = "expired" if unit.status == "available" and unit.expiry <= day else unit.status
        label = dict(BOTTLE_STATUS)[status]
        number = original["sourceOrderNumber"]
        orders = _facet(unit.source_order_id, number)
        destination = "—"
        if unit.destination_order_id:
            target = numbers[unit.destination_order_id]
            destination = f"{target} / {unit.destination_suborder}"
            orders += _facet(unit.destination_order_id, target)
        value = None if original["actualValue"] is None else Decimal(original["actualValue"])
        returned = _day(unit.returned_at)
        result.append(_row(
            str(unit.id),
            dict(order=number, suborder=unit.source_suborder, returned_date=returned,
                 expiry=unit.expiry.isoformat(), status=label, destination=destination, cost=money(value)),
            dict(status=[(status, label)], order=orders),
            dict(returned=returned, expiry=unit.expiry.isoformat()),
            status=status, value=value))
    result.sort(key=lambda r: (r["cells"]["order"], r["cells"]["suborder"]))
    result.sort(key=lambda r: r["dates"]["returned"] or "", reverse=True)
    return result


def finished_cards(rows):
    count = lambda status: sum(r["data"]["status"] == status for r in rows)
    return [_card("Total bottles", len(rows)),
            *[_card(label, count(key)) for key, label in BOTTLE_STATUS],
            _money_card("Total actual cost", [r["data"]["value"] for r in rows], "bottle"),
            _card("Bottles without cost", sum(r["data"]["value"] is None for r in rows))]


# --- expired, disposed and forecast --------------------------------------------

def _kind(entry):
    if entry["sourceKind"] == "finished":
        return "finished"
    if entry["sourceKind"] == "reserve" or entry.get("costTargetKind") == "reserve":
        return "in_house"
    return "allergen"


def _batch_products(db, crypto, entries):
    """Saved allergen identity of each batch; finished bottles have none."""
    lots = {uuid.UUID(e["batchId"]) for e in entries if e["sourceKind"] == "lot"}
    result = {str(k): v for k, v in _lookup(db, inv.Lot.product_id, inv.Lot.id, lots).items()}
    reserves = {uuid.UUID(e["batchId"]) for e in entries if e["sourceKind"] == "reserve"}
    crypto.prefetch("in_house_reserve", reserves)
    for part in _chunks(reserves):
        for row in db.scalars(select(InHouseStock).where(InHouseStock.id.in_(part))):
            meta = crypto.open(row.id, "in_house_reserve", row.payload_ciphertext)
            result[str(row.id)] = uuid.UUID(meta["allergenId"])
    return result


def _stock_facets(entry, products):
    kind = _kind(entry)
    finished = kind == "finished"
    product = None if finished else products[entry["batchId"]]
    location = entry.get("locationId") or entry["locationName"]
    return dict(type=[(kind, TYPE_LABELS[kind])], category=_facet(entry["category"], entry["category"]),
                allergen=_facet(product, entry["productName"]), location=_facet(location, entry["locationName"]))


def _quantity_text(entry):
    return _amount(Decimal(entry["quantity"]), inv.normalize_unit(entry.get("unit")))


def _value(entry):
    return None if entry.get("expiredValue") is None else Decimal(entry["expiredValue"])


def disposal_report_rows(db, filters):
    crypto = inv.InventoryCrypto(get_settings(), db)
    pending = [r for r in current_rows(db, crypto) if r["status"] in ("today", "expired")]
    pending += finished_inventory.disposal_rows(db, crypto, include_available=True)
    history = [normalize_disposal(crypto.open(r.id, "expiry_disposal", r.payload_ciphertext)) for r in inv.bounded(
        db, select(ExpiryDisposal).order_by(ExpiryDisposal.created_at.desc(), ExpiryDisposal.id))]
    products = _batch_products(db, crypto, pending + history)
    result = []
    for entry, disposed in [(e, False) for e in pending] + [(e, True) for e in history]:
        state = "disposed" if disposed else "awaiting"
        label = "Awaiting disposal"
        if disposed:
            label = "Disposed (early flush)" if entry.get("disposalMode") == "early_flush" else "Disposed"
        on = _day(entry["at"]) if disposed else None
        value = _value(entry)
        kind = _kind(entry)
        facets = _stock_facets(entry, products)
        facets["state"] = [(state, "Disposed" if disposed else label)]
        result.append(_row(
            f"done:{entry['id']}" if disposed else
            f"pending:{entry['sourceKind']}:{entry['batchId']}:{entry.get('locationId')}",
            dict(type=TYPE_LABELS[kind], item=entry["productName"], batch=entry["batchNo"],
                 location=entry["locationName"], quantity=_quantity_text(entry), expiry=entry["expiryDate"],
                 state=label, disposal_date=on, reason=(entry.get("reason") or "—") if disposed else "—",
                 cost=money(value)),
            facets, dict(expiry=entry["expiryDate"], disposed=on), state=state, value=value))
    return result


def disposal_cards(rows):
    values = lambda state: [r["data"]["value"] for r in rows if r["data"]["state"] == state]
    awaiting, disposed = values("awaiting"), values("disposed")
    return [_money_card("Expired awaiting disposal value", awaiting),
            _money_card("Disposed loss", disposed),
            _card("Items awaiting disposal", len(awaiting)),
            _card("Items disposed", len(disposed)),
            _card("Items without cost", sum(v is None for v in awaiting + disposed))]


BUCKETS = ((0, 30), (31, 60), (61, 90), (91, 180))
PERIODS = [("30", "30 days"), ("60", "60 days"), ("90", "90 days"), ("180", "180 days")]


def forecast_rows(db, filters):
    crypto = inv.InventoryCrypto(get_settings(), db)
    day = today()
    last = day + timedelta(days=BUCKETS[-1][1])
    entries = [r for r in current_rows(db, crypto, day)
               if r["expiryDate"] and day < date.fromisoformat(r["expiryDate"]) <= last]
    entries += [finished_inventory.disposal_row(db, crypto, unit) for unit in _units(
        db, FinishedUnit.status == "available", FinishedUnit.expiry > day, FinishedUnit.expiry <= last)]
    entries.sort(key=lambda e: (e["expiryDate"], e["productName"], e["batchId"], e.get("locationId") or ""))
    products = _batch_products(db, crypto, entries)
    result = []
    for entry in entries:
        days = (date.fromisoformat(entry["expiryDate"]) - day).days
        value = _value(entry)
        result.append(_row(
            f"{entry['sourceKind']}:{entry['batchId']}:{entry.get('locationId')}",
            dict(type=TYPE_LABELS[_kind(entry)], item=entry["productName"], batch=entry["batchNo"],
                 location=entry["locationName"], expiry=entry["expiryDate"], days=str(days),
                 quantity=_quantity_text(entry), value=money(value)),
            _stock_facets(entry, products), days=days, value=value))
    return result


def forecast_cards(rows):
    cards = []
    for first, last in BUCKETS:
        inside = [r["data"]["value"] for r in rows if first <= r["data"]["days"] <= last]
        cards.append(_money_card(f"{first}–{last} days", inside, prefix=_plural(len(inside), "item")))
    return cards


# --- consumption -----------------------------------------------------------------

SOURCES = [("order", "Order"), ("manual", "Manual")]
ORDER_TYPES = [("IT", "Immunotherapy")]


def _restored(db, rows):
    """Order rows whose raw stock a cancellation put back: netted out."""
    keys = {}
    for row in rows:
        if row["source"] == "order":
            posting = row["id"].split(":", 1)[0]
            keys[f"it-cancel:{row['orderId']}:{posting}"] = posting
    result = set()
    for part in _chunks(keys):
        for key in db.scalars(select(inv.Posting.source_key).where(inv.Posting.source_key.in_(part))):
            result.add(keys[key])
    return result


def consumption_rows(db, filters):
    # The evidence reader narrows by UTC date; widen a day, then match local dates.
    bounds = {}
    if filters.get("date_from"):
        bounds["from_date"] = date.fromisoformat(filters["date_from"]) - timedelta(days=1)
    if filters.get("date_to"):
        bounds["to_date"] = date.fromisoformat(filters["date_to"]) + timedelta(days=1)
    rows, _ = order_consumption._collect_filtered(db, **bounds)
    restored = _restored(db, rows)
    result = []
    for row in rows:
        if row["source"] == "order" and row["id"].split(":", 1)[0] in restored:
            continue
        on = _day(row["consumedAt"])
        source = dict(SOURCES)[row["source"]]
        kind = "Immunotherapy" if row.get("orderId") else "—"
        quantity = Decimal(row["quantity"])
        category = row.get("categoryName")
        location = row.get("locationId") or row["locationName"]
        result.append(_row(
            row["id"],
            dict(date=on, allergen=row["allergenName"], batch=row.get("batchNo") or "—",
                 location=row["locationName"], quantity=_amount(quantity, row["unit"]), source=source,
                 order=row.get("orderNumber") or "—", order_type=kind),
            dict(category=_facet(category, category), allergen=_facet(row["allergenId"], row["allergenName"]),
                 location=_facet(location, row["locationName"]), source=[(row["source"], source)],
                 order_type=[("IT", kind)] if row.get("orderId") else []),
            dict(date=on),
            source=row["source"], allergen=row["allergenId"], name=row["allergenName"],
            order=row.get("orderId"), quantity=quantity, unit=row["unit"]))
    return result


def consumption_cards(rows):
    pairs = lambda source=None: [(r["data"]["quantity"], r["data"]["unit"]) for r in rows
                                 if source is None or r["data"]["source"] == source]
    return [_card("Quantity consumed", _by_unit(pairs()), "quantity"),
            _card("Order use", _by_unit(pairs("order")), "quantity"),
            _card("Manual use", _by_unit(pairs("manual")), "quantity"),
            _card("Allergens", len({r["data"]["allergen"] for r in rows})),
            _card("Orders", len({r["data"]["order"] for r in rows if r["data"]["order"]}))]


def allergen_totals(rows):
    totals, names = {}, {}
    for row in rows:
        data = row["data"]
        key = (data["allergen"], data["unit"])
        names.setdefault(key, data["name"])
        totals[key] = totals.get(key, ZERO) + data["quantity"]
    return [dict(key=f"{key[0]}:{key[1]}", allergen=names[key], quantity=_amount(total, key[1]))
            for key, total in sorted(totals.items(), key=lambda item: (names[item[0]].casefold(), item[0]))]


# --- stock demand outlook ----------------------------------------------------------

BASES = [("3", "Last 3 months"), ("6", "Last 6 months"), ("12", "Last 12 months")]
HORIZONS = [("1", "Next 1 month"), ("3", "Next 3 months"), ("6", "Next 6 months")]
OUTLOOKS = [("shortage", "Shortage"), ("expiry_risk", "Expiry risk"), ("sufficient", "Sufficient"),
            ("no_use", "No recent use")]
MONTH_DAYS = Decimal("30.4375")
UNALLOCATED = "unallocated"


def _add_months(value, months):
    year, month = divmod(value.year * 12 + value.month - 1 + months, 12)
    return date(year, month + 1, min(value.day, monthrange(year, month + 1)[1]))


def _monthly_use(db, months):
    """Net saved consumption in the last full local months, as the Consumption report reads it.

    Read one month at a time, so the reader's safe limit applies to each month.
    """
    current = today().replace(day=1)
    for back in range(months, 0, -1):
        first = _add_months(current, -back)
        last = _add_months(first, 1) - timedelta(days=1)
        rows, _ = order_consumption._collect_filtered(
            db, from_date=first - timedelta(days=1), to_date=last + timedelta(days=1))
        rows = [r for r in rows if first.isoformat() <= _day(r["consumedAt"]) <= last.isoformat()]
        restored = _restored(db, rows)
        for row in rows:
            if row["source"] != "order" or row["id"].split(":", 1)[0] not in restored:
                yield row


def _demand(lots, rate, day):
    """Earliest expiry first at the average monthly rate: (quantity used, [(expiry, wasted)])."""
    used, wasted = ZERO, []
    for expiry, quantity in sorted(lots):
        # Stock is unusable from its expiry date, so only the days before it count.
        reachable = rate * Decimal((expiry - day).days) / MONTH_DAYS
        take = min(quantity, max(ZERO, reachable - used))
        used += take
        wasted.append((expiry, quantity - take))
    return used, wasted


def _ml_and_others(amounts):
    """Millilitres first; any other unit is listed on its own and never calculated with."""
    ml = amounts.get(inv.ALLERGEN_UNIT, ZERO)
    return "; ".join([_amount(ml, inv.ALLERGEN_UNIT),
                      *[_amount(v, u) for u, v in sorted(amounts.items()) if u != inv.ALLERGEN_UNIT]])


def outlook_rows(db, filters):
    months, horizon = int(filters.get("basis") or "6"), int(filters.get("horizon") or "3")
    wanted = filters.get("location")
    day = today()
    cutoff = _add_months(day, horizon)
    crypto = inv.InventoryCrypto(get_settings(), db)
    inv.require_complete(db)

    balances = inv.bounded(db, select(inv.Balance).join(inv.Lot).where(
        inv.Lot.product_id.is_not(None), inv.Lot.combo_id.is_(None), inv.Balance.quantity > 0
    ).order_by(inv.Balance.id))
    usage = list(_monthly_use(db, months))
    pending = []
    for order, line, snapshot, _, entries in _purchase_data(db, {}):
        remaining = Decimal(str(snapshot["quantity"])) - sum(
            (Decimal(entry["acceptedQty"]) for _, entry in entries), ZERO)
        if remaining > 0:
            pending.append((order, line, snapshot, remaining))

    lot_ids = {b.lot_id for b in balances} | {uuid.UUID(r["lotId"]) for r in usage}
    lots, metas = {}, {}
    crypto.prefetch("lot", lot_ids)
    for part in _chunks(lot_ids):
        for lot in db.scalars(select(inv.Lot).where(inv.Lot.id.in_(part))):
            lots[lot.id] = lot
            metas[lot.id] = crypto.open(lot.id, "lot", lot.payload_ciphertext)
    products = _products(db, [lot.product_id for lot in lots.values()]
                         + [line.product_id for _, line, _, _ in pending])
    locations = _lookup(db, StorageLocation.name, StorageLocation.id,
                        [b.location_id for b in balances if b.location_id])

    groups = {}

    def group(product_id, saved_concentration, name, location_id, location_name):
        """The group for this evidence, or None when it is at another location."""
        location = str(location_id) if location_id else UNALLOCATED
        if wanted and location != wanted:
            return None
        product = products.get(product_id)
        concentration = format_export_concentration(
            saved_concentration or (product.concentration if product else "")) or "—"
        item = groups.setdefault((str(product_id), concentration.casefold()), dict(
            product=str(product_id), name=product.name if product else name, concentration=concentration,
            category=product.category_name if product else None, locations={},
            used=ZERO, lots=[], stock={}, expiring={}, pending={}))
        item["locations"][location] = location_name if location_id else "Unallocated"
        return item

    for balance in balances:
        lot, meta = lots[balance.lot_id], metas[balance.lot_id]
        if meta.get("reserveOnly") or not inv.usable(meta):
            continue
        item = group(lot.product_id, meta.get("concentration"), meta.get("productName"),
                     balance.location_id, locations.get(balance.location_id))
        if item is None:
            continue
        unit, expiry = inv.normalize_unit(meta.get("unit")), date.fromisoformat(meta["expiryDate"])
        item["stock"][unit] = item["stock"].get(unit, ZERO) + balance.quantity
        if expiry <= cutoff:
            item["expiring"][unit] = item["expiring"].get(unit, ZERO) + balance.quantity
        if unit == inv.ALLERGEN_UNIT:
            item["lots"].append((expiry, balance.quantity))

    for row in usage:
        if row["unit"] != inv.ALLERGEN_UNIT:
            raise ValueError("Saved consumption is not in millilitres")
        item = group(uuid.UUID(row["allergenId"]), metas[uuid.UUID(row["lotId"])].get("concentration"),
                     row["allergenName"], row.get("locationId"), row["locationName"])
        if item is not None:
            item["used"] += Decimal(row["quantity"])

    for order, line, snapshot, remaining in pending:
        item = group(line.product_id, snapshot.get("concentration"), snapshot["productName"],
                     order.location_id, order.location_name)
        if item is not None:
            unit = inv.normalize_unit(snapshot.get("unit"))
            item["pending"][unit] = item["pending"].get(unit, ZERO) + remaining

    result, labels = [], dict(OUTLOOKS)
    hundredth = Decimal(".01")
    for key, item in groups.items():
        rate = item["used"] / months
        cover = projection = UNAVAILABLE
        status = "no_use"
        if rate > 0:
            used, wasted = _demand(item["lots"], rate, day)
            cover = format((used / rate).quantize(hundredth, rounding=ROUND_HALF_UP), "f")
            difference = (used - rate * horizon).quantize(hundredth, rounding=ROUND_HALF_UP)
            projection = f"{'Shortfall' if difference < 0 else 'Surplus'} {_amount(abs(difference), inv.ALLERGEN_UNIT)}"
            at_risk = sum((waste for expiry, waste in wasted if expiry <= cutoff), ZERO)
            status = ("shortage" if difference < 0 else
                      "expiry_risk" if at_risk.quantize(hundredth, rounding=ROUND_HALF_UP) > 0 else "sufficient")
        result.append(_row(
            f"{key[0]}:{key[1]}",
            dict(allergen=item["name"], concentration=item["concentration"],
                 average=_amount(rate, inv.ALLERGEN_UNIT), usable=_ml_and_others(item["stock"]), cover=cover,
                 expiring=_ml_and_others(item["expiring"]), pending=_ml_and_others(item["pending"]),
                 projection=projection, status=labels[status]),
            dict(category=_facet(item["category"], item["category"]),
                 allergen=_facet(item["product"], item["name"]),
                 location=sorted(item["locations"].items()), status=[(status, labels[status])]),
            allergen=item["product"], status=status))
    order_of = [key for key, _ in OUTLOOKS]
    result.sort(key=lambda r: (order_of.index(r["data"]["status"]), r["cells"]["allergen"].casefold(),
                               r["cells"]["concentration"], r["key"]))
    return result


def outlook_cards(rows):
    """Allergens with at least one concentration in each status."""
    return [_card(label, len({r["data"]["allergen"] for r in rows if r["data"]["status"] == key}))
            for key, label in OUTLOOKS]


# --- report definitions -----------------------------------------------------------

def _columns(*values):
    return [dict(key=key, label=label, type=kind) for key, label, kind in values]


def _date_filter(key, label):
    return dict(key=key, label=label, type="date")


def _select_filter(key, label, options=None):
    return dict(key=key, label=label, type="select", options=options)


CATEGORY = _select_filter("category", "Category")
ALLERGEN = _select_filter("allergen", "Allergen")
LOCATION = _select_filter("location", "Location")


def _parameter_filter(key, label, options, default):
    """Changes how figures are worked out; it never matches against rows."""
    return dict(key=key, label=label, type="parameter", options=options, default=default)

REPORTS = {
    "allergen-purchases": dict(
        title="Allergen Purchases", source="inventory_allergen_purchases", build=purchase_rows, cards=purchase_cards,
        columns=_columns(("po", "PO", "text"), ("po_date", "PO date", "date"), ("received_date", "Received date", "date"),
                         ("vendor", "Vendor", "text"), ("allergen", "Allergen", "text"), ("batch", "Batch", "text"),
                         ("expiry", "Expiry", "date"), ("location", "Location", "text"), ("ordered", "Ordered", "quantity"),
                         ("accepted", "Accepted", "quantity"), ("rejected", "Rejected", "quantity"),
                         ("rate", "PO rate", "money"), ("value", "PO value", "money"), ("gst", "GST", "money"),
                         ("total", "Total (PO value)", "money")),
        filters=[_date_filter("po", "PO date"), _date_filter("received", "Received date"),
                 _select_filter("vendor", "Vendor"), CATEGORY, ALLERGEN, LOCATION]),
    "in-house": dict(
        title="In-House Inventory", source="inventory_in_house", build=in_house_rows, cards=in_house_cards,
        columns=_columns(("type", "Type", "text"), ("allergen", "Allergen", "text"),
                         ("concentration", "Concentration", "text"), ("batch", "Batch", "text"),
                         ("added_date", "Added date", "date"), ("expiry", "Expiry", "date"), ("location", "Location", "text"),
                         ("added", "Quantity added", "quantity"), ("remaining", "Remaining", "quantity"),
                         ("cost", "Actual cost of remaining", "money")),
        filters=[_date_filter("added", "Added date"),
                 _select_filter("type", "Type", [("entry", "In-house stock"), ("dilution", "Dilution")]),
                 CATEGORY, ALLERGEN, LOCATION,
                 _select_filter("expiry_status", "Expiry status", list(dict.fromkeys(EXPIRY_STATUS.values())))]),
    "finished-floor": dict(
        title="Finished Floor Report", source="inventory_finished_floor", build=finished_rows, cards=finished_cards,
        columns=_columns(("order", "Source order", "text"), ("suborder", "Suborder", "text"),
                         ("returned_date", "Returned date", "date"), ("expiry", "Expiry", "date"),
                         ("status", "Status", "text"), ("destination", "Destination", "text"),
                         ("cost", "Actual cost", "money")),
        filters=[_date_filter("returned", "Return date"), _date_filter("expiry", "Expiry date"),
                 _select_filter("status", "Status", BOTTLE_STATUS), _select_filter("order", "Order")]),
    "expired-disposed": dict(
        title="Expired & Disposed", source="inventory_expired_disposed", build=disposal_report_rows,
        cards=disposal_cards,
        columns=_columns(("type", "Item type", "text"), ("item", "Item", "text"), ("batch", "Batch", "text"),
                         ("location", "Location", "text"), ("quantity", "Quantity", "quantity"),
                         ("expiry", "Expiry", "date"), ("state", "State", "text"),
                         ("disposal_date", "Disposal date", "date"), ("reason", "Reason", "text"),
                         ("cost", "Actual cost / loss", "money")),
        filters=[_date_filter("expiry", "Expiry date"), _date_filter("disposed", "Disposal date"),
                 _select_filter("state", "State", [("awaiting", "Awaiting disposal"), ("disposed", "Disposed")]),
                 _select_filter("type", "Item type", TYPES), CATEGORY, ALLERGEN, LOCATION]),
    "expiry-forecast": dict(
        title="Expiry Forecast", source="inventory_expiry_forecast", build=forecast_rows, cards=forecast_cards,
        columns=_columns(("type", "Item type", "text"), ("item", "Allergen or bottle", "text"), ("batch", "Batch", "text"),
                         ("location", "Location", "text"), ("expiry", "Expiry", "date"), ("days", "Days left", "number"),
                         ("quantity", "Quantity", "quantity"), ("value", "Value at actual cost", "money")),
        filters=[dict(key="period", label="Period", type="period", options=PERIODS),
                 _select_filter("type", "Item type", TYPES), CATEGORY, ALLERGEN, LOCATION]),
    "consumption": dict(
        title="Allergen Consumption", source="inventory_consumption", build=consumption_rows, cards=consumption_cards,
        totals=allergen_totals,
        columns=_columns(("date", "Date", "date"), ("allergen", "Allergen", "text"), ("batch", "Batch", "text"),
                         ("location", "Location", "text"), ("quantity", "Quantity", "quantity"),
                         ("source", "Source", "text"), ("order", "Order ID", "text"), ("order_type", "Order type", "text")),
        filters=[_date_filter("date", "Date"), CATEGORY, ALLERGEN, LOCATION,
                 _select_filter("source", "Source", SOURCES), _select_filter("order_type", "Order type", ORDER_TYPES)]),
    "pending-purchase-orders": dict(
        title="Pending Purchase Orders", source="inventory_pending_orders", build=pending_rows, cards=pending_cards,
        columns=_columns(("po", "PO", "text"), ("po_date", "PO date", "date"), ("vendor", "Vendor", "text"),
                         ("location", "Location", "text"), ("allergen", "Allergen", "text"),
                         ("ordered", "Ordered", "quantity"), ("accepted", "Accepted", "quantity"),
                         ("pending", "Pending", "quantity"), ("days", "Days since order", "number"),
                         ("value", "Pending value (PO value)", "money"), ("gst", "Pending GST", "money")),
        filters=[_date_filter("po", "PO date"), _select_filter("vendor", "Vendor"), LOCATION, CATEGORY, ALLERGEN]),
    "demand-outlook": dict(
        title="Stock Demand Outlook", source="inventory_demand_outlook", build=outlook_rows, cards=outlook_cards,
        # Choices come from the widest usage basis, so none is missing.
        option_filters=dict(basis="12"),
        columns=_columns(("allergen", "Allergen", "text"), ("concentration", "Concentration", "text"),
                         ("average", "Average monthly use", "quantity"), ("usable", "Usable stock", "quantity"),
                         ("cover", "Months of cover", "number"), ("expiring", "Expiring in horizon", "quantity"),
                         ("pending", "Pending PO quantity", "quantity"),
                         ("projection", "Shortfall / surplus", "quantity"), ("status", "Status", "text")),
        filters=[_parameter_filter("basis", "Usage basis", BASES, "6"),
                 _parameter_filter("horizon", "Horizon", HORIZONS, "3"),
                 CATEGORY, ALLERGEN, LOCATION, _select_filter("status", "Status", OUTLOOKS)]),
}


def definition(report):
    if report not in REPORTS:
        fail("Report not found.", 404, "inventory_report_missing")
    return REPORTS[report]


# --- filtering and operations --------------------------------------------------------

def clean(spec, values):
    """Only this report's filters, validated; empty values are dropped."""
    names = {"search"}
    dates = []
    for item in spec["filters"]:
        if item["type"] == "date":
            pair = (f"{item['key']}_from", f"{item['key']}_to")
            dates.append((item["label"], pair))
            names.update(pair)
        else:
            names.add(item["key"])
    if set(values) - names or any(not isinstance(v, str) or len(v) > 200 for v in values.values()):
        fail("These report filters are not supported.", 422, "inventory_report_filters")
    result = {k: v.strip() for k, v in values.items() if v.strip()}
    for label, pair in dates:
        try:
            first, last = (date.fromisoformat(result[k]) if k in result else None for k in pair)
        except ValueError:
            fail("Enter valid dates.", 422, "inventory_report_dates")
        if first and last and first > last:
            fail(f"{label}: From must be on or before To.", 422, "inventory_report_dates")
    for item in spec["filters"]:
        value = result.get(item["key"])
        if value and item["type"] != "date" and item["options"] and value not in dict(item["options"]):
            fail("These report filters are not supported.", 422, "inventory_report_filters")
    if result.get("vendor"):
        try:
            uuid.UUID(result["vendor"])
        except ValueError:
            fail("Choose a listed vendor.", 422, "inventory_report_filters")
    return result


def _matches(spec, row, filters):
    for item in spec["filters"]:
        key = item["key"]
        if item["type"] == "date":
            first, last = filters.get(f"{key}_from"), filters.get(f"{key}_to")
            on = row["dates"].get(key)
            if (first or last) and (not on or (first and on < first) or (last and on > last)):
                return False
        elif item["type"] == "parameter":
            continue
        elif item["type"] == "period":
            if filters.get(key) and row["data"]["days"] > int(filters[key]):
                return False
        elif filters.get(key) and filters[key] not in [v for v, _ in row["facets"].get(key, [])]:
            return False
    term = filters.get("search", "").casefold()
    return not term or term in " ".join(str(v) for v in row["cells"].values() if v is not None).casefold()


def _filtered(db, spec, filters):
    return [row for row in spec["build"](db, filters) if _matches(spec, row, filters)]


def _public(row):
    return dict(key=row["key"], cells=row["cells"])


def listing(db, actor, report, filters, *, offset, limit):
    spec = definition(report)
    filters = clean(spec, filters)

    def work():
        rows = _filtered(db, spec, filters)
        return dict(columns=spec["columns"], items=[_public(r) for r in rows[offset:offset + limit]],
                    total=len(rows), offset=offset, limit=limit, cards=spec["cards"](rows),
                    totals=spec["totals"](rows) if "totals" in spec else None)
    return read(db, actor, spec, work)


def _options(spec, rows):
    result = []
    for item in spec["filters"]:
        entry = dict(key=item["key"], label=item["label"], type=item["type"])
        if "default" in item:
            entry["default"] = item["default"]
        if item["type"] != "date":
            values = item["options"]
            if values is None:
                found = {}
                for row in rows:
                    for value, label in row["facets"].get(item["key"], []):
                        found.setdefault(value, label)
                values = sorted(found.items(), key=lambda pair: (pair[1].casefold(), pair[0]))
            entry["options"] = [dict(value=value, label=label) for value, label in values]
        result.append(entry)
    return result


def options(db, actor, report):
    spec = definition(report)
    return read(db, actor, spec, lambda: dict(filters=_options(spec, spec["build"](db, spec.get("option_filters", {})))))


def export_data(db, actor, report, filters, *, scope, keys, limit):
    """Everything one complete file holds, or a clear failure."""
    spec = definition(report)
    filters = {} if scope == "all" else clean(spec, filters)

    def work():
        rows = _filtered(db, spec, filters)
        if scope == "selected":
            wanted = set(keys)
            rows = [r for r in rows if r["key"] in wanted]
            if len(rows) != len(wanted):
                fail("Some selected rows no longer match. No file was created. Select the rows again.",
                     409, "inventory_report_selection")
        if not rows:
            fail("No rows to export.", 422, "inventory_report_empty")
        if len(rows) > limit:
            fail(f"An export holds at most {limit:,} rows. Narrow the filters or select fewer rows.")
        applied = [("Rows", dict(all="All rows", filtered="Filtered result", selected="Selected rows")[scope])]
        for item in _options(spec, rows):
            key, label = item["key"], item["label"]
            if item["type"] == "date":
                for suffix, word in (("from", "from"), ("to", "to")):
                    if filters.get(f"{key}_{suffix}"):
                        applied.append((f"{label} {word}", date.fromisoformat(filters[f"{key}_{suffix}"])))
            elif value := filters.get(key) or item.get("default"):
                names = {o["value"]: o["label"] for o in item["options"]}
                applied.append((label, names.get(value, value)))
        if filters.get("search"):
            applied.append(("Search", filters["search"]))
        return dict(title=spec["title"], columns=spec["columns"], rows=[r["cells"] for r in rows],
                    cards=spec["cards"](rows), totals=spec["totals"](rows) if "totals" in spec else None,
                    filters=applied)
    return read(db, actor, spec, work, export=True)
