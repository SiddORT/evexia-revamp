"""Protected reserve availability and exact, explicitly reviewed conversions."""
import re
import uuid
import calendar
from datetime import date
from decimal import Decimal, localcontext
from sqlalchemy import select, text
from app.db.in_house_stock_models import InHouseStock, InHousePosting
from app.db.location_models import StorageLocation
from app.services.purchase_received_crypto import PRError


def acquire(db, actor, *, capability=None):
    from app.services.allergens import authorize
    from app.services.in_house_stock import LOCK
    if capability is None:
        authorize(db, actor)
    else:
        from app.services.capability_policy import authorize as require
        require(db, actor, *capability, error=PRError)
    # All mixed operations take inventory first, reserve second, before row locks.
    db.execute(text("SELECT pg_advisory_xact_lock(:key)"), {"key": LOCK})


def require_actions(actor, lines):
    """Supplement Move Stocks Create; ordinary transfers never imply conversion."""
    from app.services.capability_policy import allowed
    for entry in lines:
        line = entry.model_dump(mode="json") if hasattr(entry, "model_dump") else entry
        if line.get("sourceKind") != "reserve":
            continue
        # Requests carry dilute; saved acknowledgements may carry only a
        # factor (or a null dilute). Either conversion indicator requires
        # Convert again during reconciliation, never Transfer alone.
        converted = line.get("dilute") is True or line.get("dilutionFactor") is not None
        action = "convert" if converted else "transfer"
        if not allowed(actor, "in_house_stock", action):
            raise PRError(f"In-house Stock {action} permission is required. Your draft is preserved.",
                          403, "access_denied")


def balances(db, record):
    from app.services.inventory import bounded, quantity
    from app.services.quantity_precision import reserve_baseline
    checkpoint = reserve_baseline(db, uuid.UUID(record["id"]))
    amounts = checkpoint if checkpoint is not None else {record["locationId"]: quantity(record["quantity"])}
    query = select(InHousePosting).where(InHousePosting.reserve_id == uuid.UUID(record["id"]))
    if checkpoint is not None:
        query = query.where(InHousePosting.precision_epoch == 2)
    for posting in bounded(db, query.order_by(InHousePosting.id)):
        key = str(posting.location_id)
        amounts[key] = amounts.get(key, Decimal(0)) + posting.delta
    return amounts


def balances_for(db, records):
    """`balances` for many reserves with grouped reads: {record id: {location: amount}}."""
    from app.services.inventory import LIMIT, PRError, quantity
    from app.services.quantity_precision import checkpoints
    identities = [uuid.UUID(record["id"]) for record in records]
    baselines, postings = {}, {}
    for start in range(0, len(identities), 500):
        part = identities[start:start + 500]
        for row in checkpoints(db, "reserve", part):
            baselines.setdefault(str(row["owner_id"]), {})[row["location_key"]] = Decimal(row["normalized"])
        for posting in db.scalars(select(InHousePosting).where(InHousePosting.reserve_id.in_(part))
                                  .order_by(InHousePosting.id)):
            postings.setdefault(str(posting.reserve_id), []).append(posting)
    result = {}
    for record in records:
        key = str(uuid.UUID(record["id"]))
        checkpoint = baselines.get(key)
        amounts = dict(checkpoint) if checkpoint is not None else {record["locationId"]: quantity(record["quantity"])}
        applied = [p for p in postings.get(key, ()) if checkpoint is None or p.precision_epoch == 2]
        if len(applied) > LIMIT:
            raise PRError(f"Inventory scope exceeds {LIMIT} records. Narrow the scope; no partial inventory is returned.",
                          422, "inventory_scope")
        for posting in applied:
            location = str(posting.location_id)
            amounts[location] = amounts.get(location, Decimal(0)) + posting.delta
        result[record["id"]] = amounts
    return result


def availability(db, record):
    from app.services.inventory import q
    from app.services.expiry_policy import usable
    amounts = balances(db, record)
    return dict(availableQuantity=q(sum(amounts.values(), Decimal(0))) if usable(record) else "0.00",
        locationBalances=[dict(locationId=key, locationName=db.get(StorageLocation, uuid.UUID(key)).name,
                               quantity=q(amount)) for key, amount in sorted(amounts.items()) if amount])


def metadata(record):
    return dict(source="in_house_reserve", sourceKind="reserve", reserveOnly=True,
        reserveId=record["id"], productId=record["allergenId"], productName=record["allergenName"],
        concentration=record["concentration"], batchNo=record["batch"] or None,
        expiryDate=record["expiryDate"], unit=record["unit"] or "ml", itemKind="allergen",
        receiptId=None, receiptNumber=None, lineId=None, receivedDate=None,
        originalCreatedAt=record["createdAt"])


def choices(db, crypto, source_id, extra_amounts=None):
    from app.services.inventory import bounded, q
    extras = extra_amounts or {}
    result = []
    from app.services.expiry_policy import usable
    rows = bounded(db, select(InHouseStock).order_by(InHouseStock.id))
    crypto.prefetch("in_house_reserve", [row.id for row in rows])
    records = ((row, crypto.open(row.id, "in_house_reserve", row.payload_ciphertext)) for row in rows)
    held = [(row, record) for row, record in records if usable(record)]
    amounts = balances_for(db, [record for _, record in held])
    for row, record in held:
        amount = amounts[record["id"]].get(str(source_id), Decimal(0)) + extras.get(str(row.id), Decimal(0))
        if amount > 0:
            meta = metadata(record)
            result.append(dict(**meta, id=str(row.id), available=q(amount),
                name=f"{meta['productName']} · {meta['batchNo'] or 'Batch unavailable'} · In-house reserve"))
    return result


def default_expiry_date(movement_date):
    if movement_date.year > 9997:
        raise PRError("Movement date cannot represent a two-year expiry. Choose an earlier date.", 422, "reserve_dilution_expiry")
    year = movement_date.year + 2
    return date(year, movement_date.month, min(movement_date.day, calendar.monthrange(year, movement_date.month)[1]))


def calculate(amount, concentration, unit, factor, movement_date, resulting_expiry_date=None):
    """Canonical ml arithmetic; clinical concentration remains exact separately."""
    from datetime import datetime
    from app.services.inventory import quantity, q
    if unit not in ("", "ml"):
        raise PRError("Dilution requires an explicit ml reserve. This legacy unit cannot be converted; choose No or use a supported reserve.", 422, "reserve_dilution_unit")
    if factor not in (2, 5, 10):
        raise PRError("Choose 2-fold, 5-fold or 10-fold dilution.", 422, "reserve_dilution_factor")
    if not re.fullmatch(r"(?:0|[1-9]\d{0,2})(?:\.\d{1,6})?%?", concentration):
        raise PRError("Dilution requires a positive plain numeric concentration (up to three integer digits and six decimals), optionally followed by %. Choose No to transfer a descriptive reserve unchanged.", 422, "reserve_dilution_concentration")
    with localcontext() as ctx:
        ctx.prec = 40
        suffix = "%" if concentration.endswith("%") else ""
        original = Decimal(concentration[:-1] if suffix else concentration)
        if original <= 0 or (suffix and original > 100):
            raise PRError("Dilution requires a concentration above zero; explicit percentages cannot exceed 100%.", 422, "reserve_dilution_concentration")
        output = quantity(amount * factor)
        result = original / factor
        if result != result.quantize(Decimal(".000001")):
            raise PRError("Resulting concentration cannot be represented exactly to six decimals. Choose another approved factor; nothing was saved.", 422, "reserve_dilution_precision")
        if resulting_expiry_date is not None:
            if isinstance(resulting_expiry_date, str):
                try:
                    expiry = date.fromisoformat(resulting_expiry_date)
                except ValueError:
                    raise PRError("Enter a valid post-dilution expiry date.", 422, "reserve_dilution_expiry") from None
            elif isinstance(resulting_expiry_date, date) and not isinstance(resulting_expiry_date, datetime):
                expiry = resulting_expiry_date
            else:
                raise PRError("Enter a valid post-dilution expiry date.", 422, "reserve_dilution_expiry")
            from app.services.expiry_policy import state as expiry_state
            if expiry_state(expiry.isoformat()) not in ("next15", "future"):
                raise PRError("Post-dilution expiry date must be after today (Asia/Kolkata). Expired or expiry-today dates cannot be used.", 422, "reserve_dilution_expiry")
        else:
            expiry = default_expiry_date(movement_date)
        rendered = format(result, "f")
        rendered = rendered.rstrip("0").rstrip(".") if "." in rendered else rendered
        return dict(resultingQuantity=q(output), resultingConcentration=rendered + suffix,
                    resultingExpiryDate=expiry.isoformat(), dilutionFactor=factor)


def review_line(db, crypto, body, line):
    from app.services.inventory import quantity, q
    from app.db.allergen_models import AllergenProduct
    row = db.get(InHouseStock, line.lotId)
    if not row:
        raise PRError("In-house reserve is unavailable. Refresh source balances.", 409, "reserve_missing")
    record = crypto.open(row.id, "in_house_reserve", row.payload_ciphertext)
    from app.services.expiry_policy import require_usable, state as expiry_state
    require_usable(record)
    product = db.get(AllergenProduct, uuid.UUID(record["allergenId"]))
    if not product or product.deleted_at or product.status != "active":
        raise PRError("This reserve's allergen is no longer active. Select an available active allergen batch.", 409, "inventory_product")
    amounts = balances(db, record)
    src, dst = amounts.get(str(body.sourceId), Decimal(0)), amounts.get(str(body.destinationId), Decimal(0))
    amount = quantity(line.quantity)
    if amount <= 0 or amount > src:
        raise PRError("Available reserve stock changed. Review your retained draft again.", 409, "inventory_insufficient")
    meta = metadata(record)
    result = calculate(
        amount,
        record["concentration"],
        record["unit"],
        line.dilutionFactor,
        body.date,
        line.resultingExpiryDate,
    ) if line.dilute else dict(
        resultingQuantity=q(amount), resultingConcentration=record["concentration"],
        resultingExpiryDate=record["expiryDate"], dilutionFactor=None)
    if line.dilute and expiry_state(result["resultingExpiryDate"]) not in ("next15", "future"):
        raise PRError("Post-dilution expiry date must be after today (Asia/Kolkata). Expired or expiry-today dates cannot be used.", 422, "reserve_dilution_expiry")
    if not line.dilute:
        quantity(dst + amount)
    return dict(**meta, **result, lotId=str(row.id), quantity=q(amount),
        sourceBefore=q(src), sourceAfter=q(src - amount),
        destinationBefore="0.00" if line.dilute else q(dst),
        destinationAfter=result["resultingQuantity"] if line.dilute else q(dst + amount),
        productVersion=product.version)


def commit_line(db, crypto, current, body, line, mid, *, revision=1):
    from app.services.inventory import Lot, post
    from app.services.expiry_policy import require_usable
    reserve = db.get(InHouseStock, uuid.UUID(line["reserveId"]))
    require_usable(crypto.open(reserve.id, "in_house_reserve", reserve.payload_ciphertext))
    amount = Decimal(line["quantity"])
    db.add(InHousePosting(reserve_id=uuid.UUID(line["reserveId"]), movement_id=mid, location_id=body.sourceId,
        delta=-amount, before=Decimal(line["sourceBefore"]), after=Decimal(line["sourceAfter"]),
        revision=revision, is_reversal=False))
    if not line["dilutionFactor"]:
        db.add(InHousePosting(reserve_id=uuid.UUID(line["reserveId"]), movement_id=mid, location_id=body.destinationId,
            delta=amount, before=Decimal(line["destinationBefore"]), after=Decimal(line["destinationAfter"]),
            revision=revision, is_reversal=False))
        return
    lid = uuid.uuid5(mid, line["reserveId"] if revision == 1 else f"{line['reserveId']}:rev:{revision}")
    line["destinationLotId"] = str(lid)
    meta = {**line, "source": "in_house_dilution", "sourceKind": "inventory", "reserveOnly": False,
        "sourceMovementId": str(mid), "concentration": line["resultingConcentration"],
        "expiryDate": line["resultingExpiryDate"], "unit": "ml"}
    for key in ("lotId", "quantity", "sourceBefore", "sourceAfter", "destinationBefore", "destinationAfter", "productVersion"):
        meta.pop(key, None)
    lot = Lot(id=lid, product_id=uuid.UUID(line["productId"]), reserve_movement_id=mid,
        origin_id=body.destinationId, accepted=Decimal(line["resultingQuantity"]),
        payload_ciphertext=crypto.seal(lid, "lot", meta))
    db.add(lot)
    db.flush()
    source_key = f"dilution:{mid}" if revision == 1 else f"dilution:{mid}:{revision}"
    post(db, lot, body.destinationId, Decimal(line["resultingQuantity"]), source_key, current, mid)


def reverse_line(db, crypto, current, movement_data, line, mid, next_version):
    from app.services.inventory import Lot, post
    reserve_id = uuid.UUID(line["reserveId"])
    reserve = db.get(InHouseStock, reserve_id)
    if not reserve:
        raise PRError("Original reserve record is unavailable; movement cannot be edited.", 409, "movement_edit_blocked")
    record = crypto.open(reserve.id, "in_house_reserve", reserve.payload_ciphertext)
    amounts = balances(db, record)
    old_src = uuid.UUID(movement_data["source"]["id"])
    old_dst = uuid.UUID(movement_data["destination"]["id"])
    amount = Decimal(line["quantity"])
    src_bal = amounts.get(str(old_src), Decimal(0))
    db.add(InHousePosting(
        reserve_id=reserve_id, movement_id=mid, location_id=old_src,
        delta=amount, before=src_bal, after=src_bal + amount,
        revision=next_version, is_reversal=True,
    ))
    if not line.get("dilutionFactor"):
        dst_bal = amounts.get(str(old_dst), Decimal(0))
        if dst_bal < amount:
            raise PRError("Transferred reserve stock at the destination has already been used.", 409, "movement_edit_blocked")
        db.add(InHousePosting(
            reserve_id=reserve_id, movement_id=mid, location_id=old_dst,
            delta=-amount, before=dst_bal, after=dst_bal - amount,
            revision=next_version, is_reversal=True,
        ))
        db.flush()
        return
    dest_lot_id = uuid.UUID(line["destinationLotId"])
    dest_lot = db.get(Lot, dest_lot_id)
    if not dest_lot:
        raise PRError("Diluted output lot is unavailable; movement cannot be edited.", 409, "movement_edit_blocked")
    post(db, dest_lot, old_dst, -Decimal(line["resultingQuantity"]), f"dilution-reversal:{mid}:{next_version}", current, mid)
    db.flush()
