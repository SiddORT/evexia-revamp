"""Reviewed, actor-bound adjustments; no parallel balances or backdated posting."""
import uuid
from datetime import datetime, time, timezone
from decimal import Decimal
from sqlalchemy import select
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.expiry_models import ExpirySeparation, ExpiryDisposal, BatchCost
from app.db.inventory_models import (
    InventoryAdjustment as Adjustment,
    InventoryAdjustmentRequest as Retry,
    InventoryAdjustmentRevision as Revision,
)
from app.db.allergen_models import AllergenProduct
from app.db.location_models import StorageLocation
from app.services import inventory as inv
from app.services.zones import label

EDIT_CAPABILITY = ("stock_status", "adjustment_edit")
CREATE_CAPABILITY = ("stock_status", "adjustment_create")
IMPORT_CAPABILITY = ("stock_status", "adjustment_import")
# Shared by the form, its retries and the screen where each action starts.
FORM_CAPABILITY = ("stock_status", ("adjustment_edit", "adjustment_create"))
SCREEN_CAPABILITY = ("stock_status", ("adjustment_edit", "adjustment_create", "adjustment_import"))


def product(db, key):
    row = db.scalar(select(AllergenProduct).where(AllergenProduct.id == key).with_for_update())
    if not row:
        raise inv.PRError("Individual allergen is unavailable.", 404, "inventory_product")
    return row


def normalize_adjustment(data):
    if isinstance(data, dict):
        out = dict(data)
        if "unit" in out:
            out["unit"] = inv.normalize_unit(out.get("unit"))
        out.setdefault("version", 1)
        out.setdefault("updatedAt", None)
        out.setdefault("updatedBy", None)
        return out
    return data


def projection(record, crypto, revisions=None):
    base = normalize_adjustment(crypto.open(record.id, "adjustment", record.payload_ciphertext))
    if not revisions:
        return base
    latest = revisions[-1]
    rev_payload = crypto.open(latest.id, "adjustment_revision", latest.payload_ciphertext)
    after = normalize_adjustment(rev_payload["after"])
    after["version"] = latest.version
    after["updatedAt"] = rev_payload.get("at") or latest.created_at.isoformat()
    after["updatedBy"] = rev_payload.get("actor")
    return after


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
    return inv.transaction(db, actor, work, capability=FORM_CAPABILITY)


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
    return inv.transaction(db, actor, lambda _, crypto: review(db, crypto, body), capability=CREATE_CAPABILITY)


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
                    actor=label(db, current.user.id), actorId=str(current.user.id), appendOnly=True,
                    version=1, updatedAt=None, updatedBy=None)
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
    return inv.transaction(db, actor, work, capability=CREATE_CAPABILITY)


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
    return inv.transaction(db, actor, work, capability=FORM_CAPABILITY)


def _eligible_add_lot(db, crypto, record, current):
    lots = inv.bounded(
        db,
        select(inv.Lot)
        .where(inv.Lot.adjustment_id == record.id)
        .order_by(inv.Lot.adjustment_revision, inv.Lot.id),
    )
    active = next((l for l in lots if l.adjustment_revision == current["version"]), None)
    if not active:
        raise inv.PRError("Adjustment lot evidence is unavailable; edit is blocked.", 409, "adjustment_history")
    for lot in lots:
        postings = inv.bounded(
            db,
            select(inv.Posting)
            .where(inv.Posting.lot_id == lot.id)
            .order_by(inv.Posting.created_at, inv.Posting.id),
        )
        balances = inv.bounded(
            db,
            select(inv.Balance).where(inv.Balance.lot_id == lot.id).order_by(inv.Balance.id),
        )
        ver = lot.adjustment_revision
        credit = f"adjustment:{record.id}" + (f":{ver}" if ver > 1 else "")
        rev_prefix = f"adjustment-reversal:{record.id}:"
        if any(
            p.movement_id is not None
            or (p.source_key != credit and not p.source_key.startswith(rev_prefix))
            for p in postings
        ):
            raise inv.PRError(
                "This Add adjustment lot already has downstream transfer, consumption, adjustment, or disposal activity and cannot be edited.",
                409,
                "adjustment_lot_used",
            )
        retained = (
            db.get(ExpirySeparation, ("lot", lot.id))
            or db.scalar(select(ExpiryDisposal.id).where(ExpiryDisposal.source_kind == "lot", ExpiryDisposal.batch_id == lot.id).limit(1))
            or db.scalar(select(BatchCost.id).where(BatchCost.source_kind == "lot", BatchCost.batch_id == lot.id).limit(1))
        )
        if retained:
            raise inv.PRError(
                "This Add adjustment lot has retained expiry, disposal, or cost evidence and cannot be edited.",
                409,
                "adjustment_lot_used",
            )
        expected = inv.quantity(current["quantity"]) if lot == active else Decimal(0)
        if sum((b.quantity for b in balances), Decimal(0)) != expected or any(
            b.quantity and (lot != active or str(b.location_id) != str(lot.origin_id)) for b in balances
        ):
            raise inv.PRError(
                "This Add adjustment lot balance no longer matches the saved adjustment and cannot be edited.",
                409,
                "adjustment_lot_used",
            )
    return active


def review_edit(db, crypto, record_id, body):
    inv.require_complete(db)
    record = db.get(Adjustment, record_id)
    if not record:
        raise inv.PRError("Adjustment is unavailable.", 404, "inventory_adjustment")
    revisions = inv.bounded(
        db,
        select(Revision).where(Revision.adjustment_id == record.id).order_by(Revision.version),
    )
    before_state = projection(record, crypto, revisions)
    if before_state["version"] != body.expectedVersion:
        raise inv.PRError(
            "A newer edit was saved for this adjustment. Your draft is preserved; refresh and review again.",
            409,
            "adjustment_edit_stale",
        )
    old_add_lot = None
    old_reduce_lot = None
    if before_state["direction"] == "add":
        old_add_lot = _eligible_add_lot(db, crypto, record, before_state)
    else:
        old_reduce_lot = db.get(inv.Lot, uuid.UUID(before_state["lotId"]))
        if not old_reduce_lot:
            raise inv.PRError("Original reduced lot is unavailable; edit is blocked.", 409, "adjustment_history")

    item = product(db, body.productId)
    amount = inv.quantity(body.quantity)
    if not amount:
        raise inv.PRError("Enter a positive adjustment quantity.", 422, "inventory_quantity")
    if body.correctionOf:
        prior = db.get(Adjustment, body.correctionOf)
        if not prior or prior.product_id != item.id or prior.id == record.id:
            raise inv.PRError("The correction reference must be another adjustment for this allergen.", 422, "inventory_reference")
    location = (
        db.scalar(select(StorageLocation).where(StorageLocation.id == body.locationId).with_for_update())
        if body.locationId
        else None
    )
    if body.direction == "add":
        if item.deleted_at or item.status != "active":
            raise inv.PRError("New stock requires an active allergen.", 409, "inventory_product")
        if not location or location.deleted_at or location.status != "active":
            raise inv.PRError("New stock requires an active location.", 409, "inventory_location")
        lot_before = Decimal(0)
    else:
        lot = db.get(inv.Lot, body.lotId)
        if not lot or lot.product_id != item.id or lot.combo_id:
            raise inv.PRError("Choose an existing lot for this allergen.", 422, "inventory_lot")
        if old_add_lot is not None and lot.id == old_add_lot.id:
            raise inv.PRError(
                "Cannot reduce the same Add adjustment lot being reversed by this edit.",
                409,
                "inventory_lot",
            )
        inv.require_usable(crypto.open(lot.id, "lot", lot.payload_ciphertext))
        balance = inv.balance_at(db, lot.id, body.locationId)
        base_qty = balance.quantity if balance else Decimal(0)
        restored = (
            Decimal(before_state["quantity"])
            if (
                before_state["direction"] == "reduce"
                and str(lot.id) == before_state.get("lotId")
                and (str(body.locationId) if body.locationId else None) == before_state.get("locationId")
            )
            else Decimal(0)
        )
        effective_before = base_qty + restored
        if effective_before < amount:
            raise inv.PRError("Insufficient stock in this exact lot/location. Your draft is preserved.", 409, "inventory_insufficient")
        lot_before = effective_before

    delta = amount if body.direction == "add" else -amount
    input_fields = {
        k: v for k, v in body.model_dump(mode="json").items()
        if k not in {"expectedVersion", "idempotencyKey", "reviewToken"}
    }
    data = dict(
        **{**input_fields, "quantity": inv.q(amount)},
        productName=item.name,
        concentration=item.concentration,
        productVersion=item.version,
        locationVersion=location.version if location else None,
        locationName=location.name if location else "Unallocated",
        before=inv.q(lot_before),
        delta=inv.q(delta),
        after=inv.q(lot_before + delta),
        unit=inv.ALLERGEN_UNIT,
        scope="New adjustment lot" if body.direction == "add" else "Selected existing lot/location",
    )
    token_payload = ["adjustment-edit-review:v1", str(record_id), body.expectedVersion, data]
    return dict(
        adjustment=data,
        reviewToken=crypto.digests(token_payload)[crypto.active],
        _record=record,
        _before=before_state,
        _old_add_lot=old_add_lot,
        _old_reduce_lot=old_reduce_lot,
    )


def edit_preview(db, actor, record_id, body):
    def work(_, crypto):
        checked = review_edit(db, crypto, record_id, body)
        return dict(adjustment=checked["adjustment"], reviewToken=checked["reviewToken"])
    return inv.transaction(db, actor, work, capability=EDIT_CAPABILITY)


def edit_commit(db, actor, record_id, body):
    def work(current, crypto):
        hashes = crypto.digests(["adjustment-edit-request:v1", str(record_id), body.model_dump(mode="json")])
        old = db.get(Retry, body.idempotencyKey)
        if old:
            if old.actor_id != current.user.id or old.digest not in hashes.values():
                raise inv.PRError("Request identity conflicts or is closed. Check its outcome.", 409, "inventory_retry")
            return normalize_adjustment(crypto.open(old.key, "adjustment_retry", old.payload_ciphertext))
        checked = review_edit(db, crypto, record_id, body)
        token_payload = ["adjustment-edit-review:v1", str(record_id), body.expectedVersion, checked["adjustment"]]
        if body.reviewToken not in crypto.digests(token_payload).values():
            raise inv.PRError("Stock or choices changed. Review your preserved draft again.", 409, "inventory_review_stale")

        record = checked["_record"]
        before_state = checked["_before"]
        old_add_lot = checked["_old_add_lot"]
        old_reduce_lot = checked["_old_reduce_lot"]
        next_version = before_state["version"] + 1
        now = utcnow()
        rid = uuid.uuid4()
        editor = label(db, current.user.id)

        event = AuditEvent(
            actor_id=current.user.id,
            session_id=current.session_id,
            action="inventory_adjustment_edited",
            resource_type="inventory_adjustment",
            resource_id=record.id,
            outcome="success",
            request_id=db.info.get("request_id"),
            created_at=now,
        )
        db.add(event)
        db.flush()

        # 1. Reverse prior stock posting
        reversal_key = f"adjustment-reversal:{record.id}:{next_version}"
        if before_state["direction"] == "add":
            inv.post(db, old_add_lot, old_add_lot.origin_id, -Decimal(before_state["quantity"]), reversal_key, current)
        else:
            old_loc_id = uuid.UUID(before_state["locationId"]) if before_state.get("locationId") else None
            inv.post(db, old_reduce_lot, old_loc_id, Decimal(before_state["quantity"]), reversal_key, current)

        # 2. Post revised adjustment
        new_source_key = f"adjustment:{record.id}:{next_version}"
        amount = inv.quantity(body.quantity)
        if body.direction == "add":
            lid = uuid.uuid4()
            meta = dict(
                source="adjustment",
                adjustmentId=str(record.id),
                adjustmentRevision=next_version,
                itemKind="allergen",
                receiptId=None,
                receiptNumber=None,
                lineId=None,
                productId=str(body.productId),
                productName=checked["adjustment"]["productName"],
                batchNo=body.batchNo,
                expiryDate=body.expiryDate.isoformat() if body.expiryDate else None,
                receivedDate=None,
                originalCreatedAt=before_state["createdAt"],
                unit=checked["adjustment"]["unit"],
                originLocationId=str(body.locationId),
                originLocationName=checked["adjustment"]["locationName"],
                historicalData="Adjustment-origin stock (audited revision); not a receipt or pre-system opening.",
            )
            lot = inv.Lot(
                id=lid,
                adjustment_id=record.id,
                adjustment_revision=next_version,
                product_id=body.productId,
                origin_id=body.locationId,
                accepted=amount,
                payload_ciphertext=crypto.seal(lid, "lot", meta),
            )
            db.add(lot)
            db.flush()
            inv.post(db, lot, body.locationId, amount, new_source_key, current)
        else:
            lot = db.get(inv.Lot, body.lotId)
            inv.post(db, lot, body.locationId, -amount, new_source_key, current)

        saved = dict(
            **checked["adjustment"],
            id=str(record.id),
            createdAt=before_state["createdAt"],
            actor=before_state["actor"],
            actorId=before_state["actorId"],
            appendOnly=True,
            version=next_version,
            updatedAt=now.isoformat(),
            updatedBy=editor,
        )
        db.add(
            Revision(
                id=rid,
                adjustment_id=record.id,
                version=next_version,
                actor_id=current.user.id,
                event_id=event.id,
                created_at=now,
                payload_ciphertext=crypto.seal(
                    rid,
                    "adjustment_revision",
                    dict(before=before_state, after=saved, version=next_version, actor=editor, at=now.isoformat()),
                ),
            )
        )
        db.add(
            Retry(
                key=body.idempotencyKey,
                actor_id=current.user.id,
                digest=hashes[crypto.active],
                payload_ciphertext=crypto.seal(body.idempotencyKey, "adjustment_retry", saved),
            )
        )
        db.flush()
        return saved
    return inv.transaction(db, actor, work, capability=EDIT_CAPABILITY)


def _attach_categories(db, rows):
    missing_ids = set()
    for r in rows:
        if r.get("categoryId") and r.get("categoryName"):
            continue
        pid = r.get("productId")
        if pid:
            try:
                missing_ids.add(uuid.UUID(str(pid)))
            except (ValueError, TypeError):
                pass
    if not missing_ids:
        return rows
    products = inv.bounded(
        db,
        select(AllergenProduct)
        .where(AllergenProduct.id.in_(missing_ids))
        .order_by(AllergenProduct.id),
    )
    by_id = {
        str(p.id): (
            str(p.category_id) if p.category_id else None,
            p.category_name.strip() if isinstance(p.category_name, str) and p.category_name.strip() else None,
        )
        for p in products
    }
    enriched = []
    for r in rows:
        pid = str(r.get("productId") or "")
        cat_id, cat_name = by_id.get(pid, (None, None))
        enriched.append({
            **r,
            "categoryId": r.get("categoryId") or cat_id,
            "categoryName": r.get("categoryName") or cat_name,
        })
    return enriched


def detail(db, actor, key):
    def work(_, crypto):
        row = db.get(Adjustment, key)
        if not row:
            raise inv.PRError("Adjustment is unavailable.", 404, "inventory_adjustment")
        revisions = inv.bounded(
            db,
            select(Revision).where(Revision.adjustment_id == row.id).order_by(Revision.version),
        )
        return _attach_categories(db, [projection(row, crypto, revisions)])[0]
    return inv.transaction(db, actor, work, capability=EDIT_CAPABILITY)


def collect_filtered(db, crypto, *, query="", allergen_id=None, allergen="", category="", direction="all",
                     location="", batch="", from_date=None, to_date=None):
    statement = select(Adjustment)
    if from_date:
        statement = statement.where(Adjustment.created_at >= datetime.combine(from_date, time.min, timezone.utc))
    if to_date:
        statement = statement.where(Adjustment.created_at <= datetime.combine(to_date, time.max, timezone.utc))
    records = inv.bounded(db, statement.order_by(Adjustment.created_at.desc(), Adjustment.id))
    revs_by_id: dict[uuid.UUID, list] = {}
    if records:
        all_revs = inv.bounded(
            db,
            select(Revision)
            .where(Revision.adjustment_id.in_({r.id for r in records}))
            .order_by(Revision.adjustment_id, Revision.version),
        )
        for rev in all_revs:
            revs_by_id.setdefault(rev.adjustment_id, []).append(rev)
    rows = _attach_categories(db, [projection(record, crypto, revs_by_id.get(record.id)) for record in records])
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
        and matches(category, r.get("categoryName"), r.get("categoryId"))
        and matches(location, r.get("locationName"), r.get("locationId"))
        and matches(batch, r.get("batchNo"), r.get("lotId"))
    ]
    return filtered_rows, total


def listing(db, actor, *, query="", allergen_id=None, allergen="", category="", direction="all",
            location="", batch="", from_date=None, to_date=None, offset=0, limit=25):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    def work(_, crypto):
        rows, total = collect_filtered(
            db, crypto, query=query, allergen_id=allergen_id, allergen=allergen,
            category=category, direction=direction, location=location, batch=batch,
            from_date=from_date, to_date=to_date,
        )
        return dict(items=rows[offset:offset + limit], filtered=len(rows), total=total,
                    offset=offset, limit=limit)

    return inv.transaction(db, actor, work, capability=SCREEN_CAPABILITY)


def filter_options(db, actor, *, allergen_id=None, allergen="", category="", from_date=None, to_date=None):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    allergen_needle = (allergen or "").strip().casefold()
    category_needle = (category or "").strip().casefold()

    def matches_category(row):
        if not category_needle:
            return True
        return any(
            category_needle in str(v).casefold()
            for v in (row.get("categoryName"), row.get("categoryId"))
            if v is not None
        )

    def matches_allergen(row):
        if not matches_category(row):
            return False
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
        categories: dict[str, set[str]] = {}
        locations: dict[str, set[str]] = {}
        batches: dict[str, str] = {}
        for r in rows:
            cat_id = r.get("categoryId")
            cat_name = str(r.get("categoryName") or "").strip()
            cat_key = str(cat_id) if cat_id else cat_name
            if cat_key and cat_name:
                categories.setdefault(cat_key, set()).add(cat_name)
            pid = str(r.get("productId") or "")
            pname = str(r.get("productName") or "").strip()
            conc = str(r.get("concentration") or "").strip()
            if pid and pname and matches_category(r):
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
            categories=sorted(
                [dict(value=k, label=" / ".join(sorted(v, key=str.casefold))) for k, v in categories.items()],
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

    return inv.transaction(db, actor, work, capability=SCREEN_CAPABILITY)
