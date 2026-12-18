"""Append-only manual allergen consumption with atomic stock deduction and audit."""
import uuid
from collections import defaultdict
from decimal import Decimal
from sqlalchemy import select
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct
from app.db.immunotherapy_models import ImmunotherapyOrder as Order
from app.db.inventory_models import (
    InventoryManualConsumption as ManualConsumption,
    InventoryManualConsumptionRevision as ManualConsumptionRevision,
    InventoryPosting as Posting,
)
from app.db.location_models import StorageLocation
from app.db.models import AuditEvent
from app.services import inventory as inv
from app.services.directory_inventory import DirectoryCryptoError
from app.services.directory_runtime import crypto_scope
from app.services.immunotherapy import unseal
from app.services.zones import label

MANUAL_PREFIX = "manual-consumption:"
MANUAL_REVERSAL_PREFIX = "manual-consumption-reversal:"
CAPABILITY = ("stock_status", "consumption")
EDIT_CAPABILITY = ("stock_status", "consumption_edit")
READ_CAPABILITIES = (CAPABILITY, EDIT_CAPABILITY)


def projection(record, crypto, revisions=None):
    base = crypto.open(record.id, "manual_consumption", record.payload_ciphertext)
    if not revisions:
        return {**base, "version": 1, "updatedAt": None, "updatedBy": None}
    latest = revisions[-1]
    rev_payload = crypto.open(latest.id, "manual_consumption_revision", latest.payload_ciphertext)
    after = dict(rev_payload["after"])
    after["version"] = latest.version
    after["updatedAt"] = rev_payload.get("at") or latest.created_at.isoformat()
    after["updatedBy"] = rev_payload.get("actor")
    return after


def _extract_suborders(snapshot) -> list[str]:
    groups = snapshot.get("groups") if isinstance(snapshot, dict) else None
    if not isinstance(groups, list):
        return []
    seen, out = set(), []
    for group in groups:
        if isinstance(group, dict):
            sid = group.get("id")
            if isinstance(sid, str) and sid.strip() and sid not in seen:
                seen.add(sid)
                out.append(sid)
    return out


def _usable_lots_for_product(db, crypto, product_id: uuid.UUID):
    lots = inv.bounded(db, select(inv.Lot).where(inv.Lot.product_id == product_id).order_by(inv.Lot.id))
    balances = inv.bounded(
        db,
        select(inv.Balance)
        .join(inv.Lot)
        .where(inv.Lot.product_id == product_id, inv.Balance.quantity > 0)
        .order_by(inv.Balance.id),
    )
    by_id = {lot.id: lot for lot in lots}
    location_ids = {bal.location_id for bal in balances if bal.location_id is not None}
    locations = (
        {
            loc.id: loc
            for loc in inv.bounded(
                db, select(StorageLocation).where(StorageLocation.id.in_(location_ids)).order_by(StorageLocation.id)
            )
        }
        if location_ids
        else {}
    )
    result = []
    for bal in balances:
        lot = by_id.get(bal.lot_id)
        if not lot or lot.combo_id:
            continue
        meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
        if not inv.usable(meta):
            continue
        location = locations.get(bal.location_id) if bal.location_id else None
        result.append(
            dict(
                lotId=str(lot.id),
                locationId=str(bal.location_id) if bal.location_id else None,
                locationName=location.name if location else "Unallocated",
                available=inv.q(bal.quantity),
                batchNo=meta.get("batchNo"),
                expiryDate=meta.get("expiryDate"),
                source=meta.get("source") or "receipt",
            )
        )
    result.sort(key=lambda item: (item["expiryDate"] or "9999-12-31", item["batchNo"] or "", item["locationName"]))
    return result


def choices(db, actor, *, allergen_id: uuid.UUID | None = None):
    def work(_, crypto):
        inv.require_complete(db)
        now = utcnow()
        if allergen_id is not None:
            product = db.get(AllergenProduct, allergen_id)
            if not product:
                raise inv.PRError("Selected allergen is unavailable.", 404, "inventory_product")
            return dict(
                allergens=[],
                lots=_usable_lots_for_product(db, crypto, allergen_id),
                orders=[],
                asOf=now.isoformat(),
            )

        rows = list(
            db.execute(
                select(inv.Lot, inv.Balance)
                .join(inv.Balance, inv.Balance.lot_id == inv.Lot.id)
                .where(inv.Lot.product_id.is_not(None), inv.Lot.combo_id.is_(None), inv.Balance.quantity > 0)
                .order_by(inv.Balance.id)
                .limit(inv.LIMIT + 1)
            )
        )
        if len(rows) > inv.LIMIT:
            raise inv.PRError(
                f"Inventory scope exceeds {inv.LIMIT} records. Narrow the scope; no partial inventory is returned.",
                422,
                "inventory_scope",
            )
        totals: dict[uuid.UUID, Decimal] = defaultdict(lambda: Decimal(0))
        for lot, balance in rows:
            meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
            if inv.usable(meta):
                totals[lot.product_id] += balance.quantity

        allergens = []
        if totals:
            products = inv.bounded(
                db,
                select(AllergenProduct)
                .where(AllergenProduct.id.in_(set(totals.keys())))
                .order_by(AllergenProduct.name, AllergenProduct.id),
            )
            for item in products:
                avail = totals.get(item.id, Decimal(0))
                if avail <= 0:
                    continue
                allergens.append(
                    dict(
                        productId=str(item.id),
                        allergenCode=item.code,
                        name=item.name,
                        concentration=item.concentration,
                        unit=inv.ALLERGEN_UNIT,
                        available=inv.q(avail),
                    )
                )

        # Load existing Immunotherapy orders including orders already approved/consumed.
        orders_rows = inv.bounded(
            db,
            select(Order).order_by(Order.date.desc(), Order.number.desc(), Order.id),
        )
        prior_keys = set()
        if orders_rows:
            approval_keys = {f"it-approval:{o.id}" for o in orders_rows}
            prior_keys = set(
                db.scalars(
                    select(Posting.source_key).where(Posting.source_key.in_(approval_keys)).distinct()
                )
            )
        orders_out = []
        if orders_rows:
            with crypto_scope(db) as keys:
                for order in orders_rows:
                    snapshot = unseal(keys, "orders", order.id, order.snapshot_ciphertext)
                    has_prior = (
                        f"it-approval:{order.id}" in prior_keys
                        or bool(isinstance(snapshot, dict) and snapshot.get("materialConsumption"))
                    )
                    orders_out.append(
                        dict(
                            id=str(order.id),
                            number=order.number,
                            status=order.status,
                            date=order.date.isoformat(),
                            hasPriorConsumption=has_prior,
                            suborders=_extract_suborders(snapshot),
                        )
                    )

        return dict(
            allergens=allergens,
            lots=[],
            orders=orders_out,
            asOf=now.isoformat(),
        )

    try:
        return inv.transaction(db, actor, work, capability_options=READ_CAPABILITIES)
    except DirectoryCryptoError:
        raise inv.PRError(
            "Encrypted order evidence is unavailable. Retry or contact the operator.",
            503,
            "inventory_consumption_unavailable",
        ) from None


def create(db, actor, body):
    def work(current, crypto):
        inv.require_complete(db)
        item = db.scalar(select(AllergenProduct).where(AllergenProduct.id == body.allergenId).with_for_update())
        if not item:
            raise inv.PRError("Selected allergen is unavailable.", 404, "inventory_product")
        amount = inv.quantity(body.quantity)
        if amount <= 0:
            raise inv.PRError("Enter a positive consumption quantity (at least 0.01 ml).", 422, "inventory_quantity")
        lot = db.get(inv.Lot, body.lotId)
        if not lot or lot.product_id != item.id or lot.combo_id:
            raise inv.PRError("Choose an existing lot for this allergen.", 422, "inventory_lot")
        meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
        inv.require_usable(meta)
        location = (
            db.scalar(select(StorageLocation).where(StorageLocation.id == body.locationId).with_for_update())
            if body.locationId
            else None
        )
        if body.locationId and not location:
            raise inv.PRError("Selected storage location is unavailable.", 404, "inventory_location")
        balance = inv.balance_at(db, lot.id, body.locationId)
        if not balance or balance.quantity < amount:
            avail = inv.q(balance.quantity) if balance else "0.00"
            raise inv.PRError(
                f"Insufficient usable stock in this lot and storage location. Available: {avail} ml; requested: {inv.q(amount)} ml.",
                409,
                "inventory_insufficient",
            )

        order = None
        clean_suborder = body.suborder.strip() if body.suborder and body.suborder.strip() else None
        if body.orderId:
            order = db.get(Order, body.orderId)
            if not order:
                raise inv.PRError("Selected Immunotherapy order is unavailable.", 404, "inventory_order")
            if clean_suborder:
                with crypto_scope(db) as keys:
                    snapshot = unseal(keys, "orders", order.id, order.snapshot_ciphertext)
                valid_suborders = set(_extract_suborders(snapshot))
                if valid_suborders and clean_suborder not in valid_suborders:
                    raise inv.PRError(
                        "Select a valid suborder for the chosen Immunotherapy order.",
                        422,
                        "inventory_suborder",
                    )

        clean_reason = body.reason.strip()
        cid, now = uuid.uuid4(), utcnow()
        actor_label = label(db, current.user.id)
        event = AuditEvent(
            actor_id=current.user.id,
            session_id=current.session_id,
            action="inventory_manual_consumed",
            resource_type="inventory_manual_consumption",
            resource_id=cid,
            outcome="success",
            request_id=db.info.get("request_id"),
            created_at=now,
        )
        db.add(event)
        db.flush()

        posted = inv.post(db, lot, body.locationId, -amount, f"{MANUAL_PREFIX}{cid}", current)
        location_name = location.name if location else "Unallocated"
        data = dict(
            id=str(cid),
            allergenId=str(item.id),
            allergenName=item.name,
            allergenCode=item.code,
            concentration=item.concentration,
            lotId=str(lot.id),
            batchNo=meta.get("batchNo") or None,
            locationId=str(body.locationId) if body.locationId else None,
            locationName=location_name,
            orderId=str(order.id) if order else None,
            orderNumber=order.number if order else None,
            suborder=clean_suborder,
            quantity=inv.q(amount),
            unit=inv.ALLERGEN_UNIT,
            before=posted["before"],
            after=posted["after"],
            reason=clean_reason,
            actor=actor_label,
            actorId=str(current.user.id),
            consumedAt=now.isoformat(),
            source="manual",
        )
        record = ManualConsumption(
            id=cid,
            product_id=item.id,
            lot_id=lot.id,
            location_id=body.locationId,
            order_id=order.id if order else None,
            quantity=amount,
            actor_id=current.user.id,
            event_id=event.id,
            created_at=now,
            payload_ciphertext=crypto.seal(cid, "manual_consumption", data),
        )
        db.add(record)
        db.flush()

        return dict(
            id=f"manual:{cid}",
            allergenId=data["allergenId"],
            allergenCode=data["allergenCode"],
            allergenName=data["allergenName"],
            lotId=data["lotId"],
            batchNo=data["batchNo"],
            locationId=data["locationId"],
            locationName=data["locationName"],
            orderId=data["orderId"],
            orderNumber=data["orderNumber"],
            suborder=data["suborder"],
            attribution="manual",
            source="manual",
            reason=data["reason"],
            actor=data["actor"],
            quantity=data["quantity"],
            unit=data["unit"],
            consumedAt=now.isoformat(),
            version=1,
            updatedAt=None,
            updatedBy=None,
            before=posted["before"],
            after=posted["after"],
        )

    try:
        return inv.transaction(db, actor, work, capability=CAPABILITY)
    except DirectoryCryptoError:
        raise inv.PRError(
            "Encrypted order evidence is unavailable. Retry or contact the operator.",
            503,
            "inventory_consumption_unavailable",
        ) from None


def edit(db, actor, record_id: uuid.UUID, body):
    def work(current, crypto):
        inv.require_complete(db)
        record = db.get(ManualConsumption, record_id)
        if not record:
            raise inv.PRError("Manual consumption record is unavailable.", 404, "inventory_manual_consumption")
        revisions = inv.bounded(
            db,
            select(ManualConsumptionRevision)
            .where(ManualConsumptionRevision.consumption_id == record.id)
            .order_by(ManualConsumptionRevision.version),
        )
        before_state = projection(record, crypto, revisions)
        if before_state["version"] != body.expectedVersion:
            raise inv.PRError(
                "A newer edit was saved for this manual consumption. Refresh and try again.",
                409,
                "manual_consumption_edit_stale",
            )

        old_lot = db.get(inv.Lot, uuid.UUID(before_state["lotId"]))
        if not old_lot:
            raise inv.PRError("Original consumed lot is unavailable; edit is blocked.", 409, "inventory_consumption_evidence")
        old_location_id = uuid.UUID(before_state["locationId"]) if before_state.get("locationId") else None
        old_qty = Decimal(before_state["quantity"])

        item = db.scalar(select(AllergenProduct).where(AllergenProduct.id == body.allergenId).with_for_update())
        if not item:
            raise inv.PRError("Selected allergen is unavailable.", 404, "inventory_product")
        amount = inv.quantity(body.quantity)
        if amount <= 0:
            raise inv.PRError("Enter a positive consumption quantity (at least 0.01 ml).", 422, "inventory_quantity")
        lot = db.get(inv.Lot, body.lotId)
        if not lot or lot.product_id != item.id or lot.combo_id:
            raise inv.PRError("Choose an existing lot for this allergen.", 422, "inventory_lot")
        meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
        inv.require_usable(meta)
        location = (
            db.scalar(select(StorageLocation).where(StorageLocation.id == body.locationId).with_for_update())
            if body.locationId
            else None
        )
        if body.locationId and not location:
            raise inv.PRError("Selected storage location is unavailable.", 404, "inventory_location")

        balance = inv.balance_at(db, lot.id, body.locationId)
        base_qty = balance.quantity if balance else Decimal(0)
        restored = old_qty if (lot.id == old_lot.id and body.locationId == old_location_id) else Decimal(0)
        effective_available = base_qty + restored
        if effective_available < amount:
            raise inv.PRError(
                f"Insufficient usable stock in this lot and storage location. Available: {inv.q(effective_available)} ml; requested: {inv.q(amount)} ml.",
                409,
                "inventory_insufficient",
            )

        order = None
        clean_suborder = body.suborder.strip() if body.suborder and body.suborder.strip() else None
        if body.orderId:
            order = db.get(Order, body.orderId)
            if not order:
                raise inv.PRError("Selected Immunotherapy order is unavailable.", 404, "inventory_order")
            if clean_suborder:
                with crypto_scope(db) as keys:
                    snapshot = unseal(keys, "orders", order.id, order.snapshot_ciphertext)
                valid_suborders = set(_extract_suborders(snapshot))
                if valid_suborders and clean_suborder not in valid_suborders:
                    raise inv.PRError(
                        "Select a valid suborder for the chosen Immunotherapy order.",
                        422,
                        "inventory_suborder",
                    )

        clean_reason = body.reason.strip()
        next_version = before_state["version"] + 1
        now = utcnow()
        rid = uuid.uuid4()
        editor = label(db, current.user.id)

        event = AuditEvent(
            actor_id=current.user.id,
            session_id=current.session_id,
            action="inventory_manual_consumption_edited",
            resource_type="inventory_manual_consumption",
            resource_id=record.id,
            outcome="success",
            request_id=db.info.get("request_id"),
            created_at=now,
        )
        db.add(event)
        db.flush()

        # 1. Reverse prior deduction
        inv.post(db, old_lot, old_location_id, old_qty, f"{MANUAL_REVERSAL_PREFIX}{record.id}:{next_version}", current)
        # 2. Post revised deduction
        posted = inv.post(db, lot, body.locationId, -amount, f"{MANUAL_PREFIX}{record.id}:{next_version}", current)

        location_name = location.name if location else "Unallocated"
        saved = dict(
            id=str(record.id),
            allergenId=str(item.id),
            allergenName=item.name,
            allergenCode=item.code,
            concentration=item.concentration,
            lotId=str(lot.id),
            batchNo=meta.get("batchNo") or None,
            locationId=str(body.locationId) if body.locationId else None,
            locationName=location_name,
            orderId=str(order.id) if order else None,
            orderNumber=order.number if order else None,
            suborder=clean_suborder,
            quantity=inv.q(amount),
            unit=inv.ALLERGEN_UNIT,
            before=posted["before"],
            after=posted["after"],
            reason=clean_reason,
            actor=before_state["actor"],
            actorId=before_state["actorId"],
            consumedAt=before_state["consumedAt"],
            source="manual",
            version=next_version,
            updatedAt=now.isoformat(),
            updatedBy=editor,
        )
        db.add(
            ManualConsumptionRevision(
                id=rid,
                consumption_id=record.id,
                version=next_version,
                actor_id=current.user.id,
                event_id=event.id,
                created_at=now,
                payload_ciphertext=crypto.seal(
                    rid,
                    "manual_consumption_revision",
                    dict(before=before_state, after=saved, version=next_version, actor=editor, at=now.isoformat()),
                ),
            )
        )
        db.flush()

        return dict(
            id=f"manual:{record.id}",
            allergenId=saved["allergenId"],
            allergenCode=saved["allergenCode"],
            allergenName=saved["allergenName"],
            lotId=saved["lotId"],
            batchNo=saved["batchNo"],
            locationId=saved["locationId"],
            locationName=saved["locationName"],
            orderId=saved["orderId"],
            orderNumber=saved["orderNumber"],
            suborder=saved["suborder"],
            attribution="manual",
            source="manual",
            reason=saved["reason"],
            actor=saved["actor"],
            quantity=saved["quantity"],
            unit=saved["unit"],
            consumedAt=saved["consumedAt"],
            version=next_version,
            updatedAt=saved["updatedAt"],
            updatedBy=saved["updatedBy"],
            before=posted["before"],
            after=posted["after"],
        )

    try:
        return inv.transaction(db, actor, work, capability=EDIT_CAPABILITY)
    except DirectoryCryptoError:
        raise inv.PRError(
            "Encrypted order evidence is unavailable. Retry or contact the operator.",
            503,
            "inventory_consumption_unavailable",
        ) from None
