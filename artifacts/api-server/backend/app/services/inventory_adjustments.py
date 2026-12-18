"""Reviewed, actor-bound adjustments; no parallel balances or backdated posting."""
import uuid
from datetime import datetime, time, timezone
from decimal import Decimal
from sqlalchemy import select
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.inventory_models import InventoryAdjustment as Adjustment, InventoryAdjustmentRequest as Retry
from app.db.allergen_models import AllergenProduct
from app.db.location_models import StorageLocation
from app.services import inventory as inv
from app.services.zones import label


def product(db, key):
    row = db.scalar(select(AllergenProduct).where(AllergenProduct.id == key).with_for_update())
    if not row:
        raise inv.PRError("Individual allergen is unavailable.", 404, "inventory_product")
    return row


def normalize_adjustment(data):
    if isinstance(data, dict) and "unit" in data:
        return {**data, "unit": inv.normalize_unit(data.get("unit"))}
    return data


def identity(row):
    return dict(productId=str(row.id), allergenCode=row.code, name=row.name, concentration=row.concentration,
                unit=inv.ALLERGEN_UNIT)


def choices(db, actor, key):
    def work(_, crypto):
        inv.require_complete(db)
        item = product(db, key)
        locations = inv.bounded(db, select(StorageLocation).where(
            StorageLocation.status == "active", StorageLocation.deleted_at.is_(None)).order_by(StorageLocation.id))
        lots = inv.bounded(db, select(inv.Lot).where(inv.Lot.product_id == key).order_by(inv.Lot.id))
        balances = inv.bounded(db, select(inv.Balance).join(inv.Lot).where(
            inv.Lot.product_id == key, inv.Balance.quantity > 0).order_by(inv.Balance.id))
        by_id = {lot.id: lot for lot in lots}
        result = []
        for bal in balances:
            lot = by_id[bal.lot_id]
            meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
            if not inv.usable(meta):
                continue
            location = db.get(StorageLocation, bal.location_id) if bal.location_id else None
            result.append(dict(lotId=str(lot.id), locationId=str(bal.location_id) if bal.location_id else None,
                locationName=location.name if location else "Unallocated", available=inv.q(bal.quantity),
                batchNo=meta.get("batchNo"), source=meta.get("source") or "receipt"))
        return dict(product=identity(item), locations=[dict(id=str(l.id), name=l.name) for l in locations],
                    lots=result, asOf=utcnow().isoformat())
    return inv.transaction(db, actor, work)


def review(db, crypto, body):
    inv.require_complete(db)
    item = product(db, body.productId)
    amount = inv.quantity(body.quantity)
    if not amount:
        raise inv.PRError("Enter a positive adjustment quantity.", 422, "inventory_quantity")
    if body.correctionOf:
        prior = db.get(Adjustment, body.correctionOf)
        if not prior or prior.product_id != item.id:
            raise inv.PRError("The correction reference must be an adjustment for this allergen.", 422, "inventory_reference")
    location = db.scalar(select(StorageLocation).where(StorageLocation.id == body.locationId).with_for_update()) if body.locationId else None
    if body.direction == "add":
        if item.deleted_at or item.status != "active":
            raise inv.PRError("New stock requires an active allergen.", 409, "inventory_product")
        if not location or location.deleted_at or location.status != "active":
            raise inv.PRError("New stock requires an active location.", 409, "inventory_location")
        # This is the new adjustment-origin lot scope, not the product balance.
        before = Decimal(0)
    else:
        lot = db.get(inv.Lot, body.lotId)
        if not lot or lot.product_id != item.id or lot.combo_id:
            raise inv.PRError("Choose an existing lot for this allergen.", 422, "inventory_lot")
        inv.require_usable(crypto.open(lot.id, "lot", lot.payload_ciphertext))
        balance = inv.balance_at(db, lot.id, body.locationId)
        if not balance or balance.quantity < amount:
            raise inv.PRError("Insufficient stock in this exact lot/location. Your draft is preserved.", 409, "inventory_insufficient")
        before = balance.quantity
    delta = amount if body.direction == "add" else -amount
    data = dict(**{**body.model_dump(mode="json"), "quantity": inv.q(amount)}, productName=item.name, concentration=item.concentration,
        productVersion=item.version, locationVersion=location.version if location else None,
        locationName=location.name if location else "Unallocated", before=inv.q(before),
        delta=inv.q(delta), after=inv.q(before + delta), unit=inv.ALLERGEN_UNIT,
        scope="New adjustment lot" if body.direction == "add" else "Selected existing lot/location")
    return dict(adjustment=data, reviewToken=crypto.digests(data)[crypto.active])


def preview(db, actor, body):
    return inv.transaction(db, actor, lambda _, crypto: review(db, crypto, body))


def create(db, actor, body):
    def work(current, crypto):
        hashes = crypto.digests(body.model_dump(mode="json"))
        old = db.get(Retry, body.idempotencyKey)
        if old:
            if old.actor_id != current.user.id or old.digest not in hashes.values():
                raise inv.PRError("Request identity conflicts or is closed. Check its outcome.", 409, "inventory_retry")
            return normalize_adjustment(crypto.open(old.key, "adjustment_retry", old.payload_ciphertext))
        # Never include commit-only fields in the preview digest.
        from app.schemas.inventory_ledger import AdjustmentInput
        checked = review(db, crypto, AdjustmentInput.model_validate(body.model_dump(exclude={"idempotencyKey", "reviewToken"})))
        if body.reviewToken != checked["reviewToken"]:
            raise inv.PRError("Stock or choices changed. Review your preserved draft again.", 409, "inventory_review_stale")
        aid, now = uuid.uuid4(), utcnow()
        data = dict(**checked["adjustment"], id=str(aid), createdAt=now.isoformat(),
                    actor=label(db, current.user.id), actorId=str(current.user.id), appendOnly=True)
        event = AuditEvent(actor_id=current.user.id, session_id=current.session_id,
            action="inventory_adjusted", resource_type="inventory_adjustment", resource_id=aid,
            outcome="success", request_id=db.info.get("request_id"), created_at=now)
        db.add(event)
        db.flush()
        record = Adjustment(id=aid, product_id=body.productId, location_id=body.locationId,
            direction=body.direction, quantity=inv.quantity(body.quantity), correction_of=body.correctionOf,
            actor_id=current.user.id, event_id=event.id, created_at=now,
            payload_ciphertext=crypto.seal(aid, "adjustment", data))
        db.add(record)
        db.flush()
        if body.direction == "add":
            lid = uuid.uuid4()
            meta = dict(source="adjustment", adjustmentId=str(aid), itemKind="allergen",
                receiptId=None, receiptNumber=None, lineId=None, productId=str(body.productId),
                productName=data["productName"], batchNo=body.batchNo, expiryDate=body.expiryDate.isoformat() if body.expiryDate else None,
                receivedDate=None, originalCreatedAt=now.isoformat(), unit=data["unit"],
                originLocationId=str(body.locationId), originLocationName=data["locationName"],
                historicalData="Adjustment-origin stock; not a receipt or pre-system opening.")
            lot = inv.Lot(id=lid, adjustment_id=aid, product_id=body.productId, origin_id=body.locationId,
                accepted=inv.quantity(body.quantity), payload_ciphertext=crypto.seal(lid, "lot", meta))
            db.add(lot)
            db.flush()
        else:
            lot = db.get(inv.Lot, body.lotId)
        inv.post(db, lot, body.locationId, Decimal(data["delta"]), f"adjustment:{aid}", current)
        db.add(Retry(key=body.idempotencyKey, actor_id=current.user.id, digest=hashes[crypto.active],
                     payload_ciphertext=crypto.seal(body.idempotencyKey, "adjustment_retry", data)))
        return data
    return inv.transaction(db, actor, work)


def reconcile(db, actor, key):
    def work(current, crypto):
        row = db.get(Retry, key)
        if row and row.actor_id != current.user.id:
            raise inv.PRError("Request belongs to another actor.", 403, "inventory_retry_owner")
        if not row:
            db.add(Retry(key=key, actor_id=current.user.id, digest="cancelled",
                payload_ciphertext=crypto.seal(key, "adjustment_retry", None)))
        return dict(state="committed" if row and row.digest != "cancelled" else "not_committed",
            adjustment=normalize_adjustment(crypto.open(key, "adjustment_retry", row.payload_ciphertext)) if row else None)
    return inv.transaction(db, actor, work)


def detail(db, actor, key):
    def work(_, crypto):
        row = db.get(Adjustment, key)
        if not row:
            raise inv.PRError("Adjustment is unavailable.", 404, "inventory_adjustment")
        return normalize_adjustment(crypto.open(row.id, "adjustment", row.payload_ciphertext))
    return inv.transaction(db, actor, work)


def collect_filtered(db, crypto, *, query="", allergen_id=None, allergen="", direction="all",
                     location="", batch="", from_date=None, to_date=None):
    statement = select(Adjustment)
    if from_date:
        statement = statement.where(Adjustment.created_at >= datetime.combine(from_date, time.min, timezone.utc))
    if to_date:
        statement = statement.where(Adjustment.created_at <= datetime.combine(to_date, time.max, timezone.utc))
    records = inv.bounded(db, statement.order_by(Adjustment.created_at.desc(), Adjustment.id))
    rows = []
    for record in records:
        data = normalize_adjustment(crypto.open(record.id, "adjustment", record.payload_ciphertext))
        rows.append(data)
    total = len(rows)

    def matches(needle, *values):
        cleaned = (needle or "").strip()
        return not cleaned or any(cleaned.casefold() in str(v).casefold() for v in values if v is not None)

    filtered_rows = [
        r for r in rows
        if (allergen_id is None or str(r.get("productId") or "") == str(allergen_id))
        and (direction == "all" or r.get("direction") == direction)
        and matches(query, r.get("productName"), r.get("productId"), r.get("concentration"),
                    r.get("locationName"), r.get("batchNo"), r.get("lotId"), r.get("reason"), r.get("actor"), r.get("id"))
        and matches(allergen, r.get("productName"), r.get("productId"), r.get("concentration"))
        and matches(location, r.get("locationName"), r.get("locationId"))
        and matches(batch, r.get("batchNo"), r.get("lotId"))
    ]
    return filtered_rows, total


def listing(db, actor, *, query="", allergen_id=None, allergen="", direction="all",
            location="", batch="", from_date=None, to_date=None, offset=0, limit=25):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    def work(_, crypto):
        rows, total = collect_filtered(
            db, crypto, query=query, allergen_id=allergen_id, allergen=allergen,
            direction=direction, location=location, batch=batch,
            from_date=from_date, to_date=to_date,
        )
        return dict(items=rows[offset:offset + limit], filtered=len(rows), total=total,
                    offset=offset, limit=limit)

    return inv.transaction(db, actor, work)


def filter_options(db, actor, *, allergen_id=None, allergen="", from_date=None, to_date=None):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    allergen_needle = (allergen or "").strip().casefold()

    def matches_allergen(row):
        if allergen_id is not None and str(row.get("productId") or "") != str(allergen_id):
            return False
        if allergen_needle and not any(
            allergen_needle in str(v).casefold()
            for v in (row.get("productName"), row.get("productId"), row.get("concentration"))
            if v is not None
        ):
            return False
        return True

    def work(_, crypto):
        rows, _ = collect_filtered(db, crypto, from_date=from_date, to_date=to_date)
        allergens: dict[str, set[str]] = {}
        allergen_concentrations: dict[str, set[str]] = {}
        locations: dict[str, set[str]] = {}
        batches: dict[str, str] = {}
        for r in rows:
            pid = str(r.get("productId") or "")
            pname = str(r.get("productName") or "").strip()
            conc = str(r.get("concentration") or "").strip()
            if pid and pname:
                allergens.setdefault(pid, set()).add(pname)
                if conc:
                    allergen_concentrations.setdefault(pid, set()).add(conc)
            loc_id = r.get("locationId")
            loc_name = str(r.get("locationName") or "Unallocated").strip() or "Unallocated"
            loc_key = str(loc_id) if loc_id else loc_name
            locations.setdefault(loc_key, set()).add(loc_name)
            if matches_allergen(r):
                batch_no = str(r.get("batchNo") or "").strip()
                lot_id = str(r.get("lotId") or "").strip()
                if batch_no:
                    batches[batch_no] = batch_no
                elif lot_id:
                    batches.setdefault(lot_id, f"Lot {lot_id[:8]}")
        return dict(
            allergens=sorted(
                [
                    dict(
                        value=k,
                        label=" / ".join(sorted(v, key=str.casefold)),
                        concentration=next(iter(allergen_concentrations[k])) if len(allergen_concentrations.get(k, ())) == 1 else None,
                    )
                    for k, v in allergens.items()
                ],
                key=lambda o: o["label"].casefold(),
            ),
            locations=sorted(
                [dict(value=k, label=" / ".join(sorted(v, key=str.casefold))) for k, v in locations.items()],
                key=lambda o: o["label"].casefold(),
            ),
            batches=sorted(
                [dict(value=k, label=v) for k, v in batches.items()],
                key=lambda o: o["label"].casefold(),
            ),
        )

    return inv.transaction(db, actor, work)
