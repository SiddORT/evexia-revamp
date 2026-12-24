"""Order-specific read-only plans and atomic, reviewed approval consumption."""
import calendar
import hashlib
import time
import uuid
from collections import defaultdict
from datetime import date
from decimal import Decimal
from sqlalchemy import select
from app.core.config import get_settings
from app.core.security import utcnow
from app.db.inventory_models import InventoryLot as Lot, InventoryBalance as Balance, InventoryPosting as Posting
from app.db.location_models import StorageLocation
from app.services.immunotherapy import ImmError, encode
from app.services.immunotherapy_material_pricing import POLICIES, validate_saved
from app.services import inventory
from app.services.purchase_received_crypto import PRError
from app.services.expiry_policy import today, state
from app.services.directory_inventory import DirectoryCryptoError

POLICY = "it_longer_life_six_calendar_months_v1"


def cutoff_date(day):
    """Six calendar months, clamped to the destination month's final day."""
    month = day.month - 1 + 6
    year, month = day.year + month // 12, month % 12 + 1
    return day.replace(year=year, month=month, day=min(day.day, calendar.monthrange(year, month)[1]))


def in_house_diluted(lot, meta):
    """Positive origin evidence only; ordinary transfers retain the same lot.

    Use the original reserve conversion linkage and sealed lot metadata, not
    the latest movement's dilutionFactor (cleared for unchanged transfers).
    Missing historical evidence is unknown, never a negative classification.
    """
    if (lot.reserve_movement_id and lot.product_id
            and meta.get("source") == "in_house_dilution"
            and meta.get("sourceMovementId") == str(lot.reserve_movement_id)
            and meta.get("destinationLotId") == str(lot.id)
            and meta.get("productId") == str(lot.product_id)
            and meta.get("dilutionFactor") in (2, 5, 10)):
        return True
    return None


def plan(db, row, snapshot):
    """Caller holds order + shared inventory lock. No postings or reservations."""
    day = today()
    cutoff = cutoff_date(day)
    view = dict(policy=POLICY, businessDate=day.isoformat(), cutoffDate=cutoff.isoformat(),
                timezone="Asia/Kolkata", orderId=str(row.id), version=row.version,
                state="not_applicable", message="No authorized saved material-consumption recipe. Approval will not deduct inventory.",
                materials=[], allocations=[], warnings=[], shortages=[])
    if snapshot.get("pricingPolicy") not in POLICIES:
        return view, []
    if snapshot.get("materialConsumption"):
        raise ImmError("This order already has consumption evidence. No further stock was deducted.", 409, "imm_consumption_exists")
    from app.services import finished_inventory as finished
    finished_crypto = finished.crypto_for(db)
    uses = finished.use_plan(db, finished_crypto, snapshot)
    view["finishedUses"] = uses
    reused = {use["groupIndex"] for use in uses}
    try:
        validate_saved(snapshot)
        if snapshot["pricingEvidence"]["orderDate"] != row.date.isoformat():
            raise ValueError("Saved pricing date differs")
        required, materials = defaultdict(lambda: Decimal(0)), {}
        for index, group in enumerate(snapshot["pricingEvidence"]["groups"]):
            if index in reused:
                continue
            for component in group["components"]:
                identity, ml = uuid.UUID(component["materialId"]), Decimal(component["quantityMl"])
                if not ml.is_finite() or ml < 0 or ml > Decimal("1000000000") or ml != ml.quantize(Decimal(".01")):
                    raise ValueError("Saved quantity unreadable")
                required[identity] += ml
                materials[identity] = component["name"]
    except (ValueError, KeyError, TypeError, ArithmeticError):
        raise ImmError("Saved material-consumption evidence is unreadable. Ask Admin to reconcile; stock was not consumed.",
                       409, "imm_consumption_evidence") from None
    if any(required.values()):
        inventory.require_complete(db)
    crypto = inventory.InventoryCrypto(get_settings(), db)
    postings = []
    for identity in sorted(required):
        need = required[identity]
        eligible = []
        if need:
            # Inner location join excludes Unallocated; reserves live outside
            # this ledger. Reviewed dilution output lots remain legitimate stock.
            statement = select(Balance, Lot, StorageLocation).join(Lot, Lot.id == Balance.lot_id).join(
                StorageLocation, StorageLocation.id == Balance.location_id).where(
                Lot.product_id == identity, Balance.quantity > 0,
                StorageLocation.deleted_at.is_(None), StorageLocation.status == "active"
            ).order_by(Lot.id, Balance.location_id, Balance.id).with_for_update()
            candidates = list(db.execute(statement.limit(inventory.LIMIT + 1)))
            if len(candidates) > inventory.LIMIT:
                raise ImmError(f"{materials[identity]} stock allocation exceeds the safe scope. Admin must reconcile lot history.",
                               409, "imm_stock_scope")
            for balance, lot, location in candidates:
                meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
                if not meta.get("reserveOnly") and state(meta.get("expiryDate"), day) in ("next15", "future"):
                    meta = {**meta, "expiryDate": date.fromisoformat(meta["expiryDate"]).isoformat()}
                    fallback = date.fromisoformat(meta["expiryDate"]) <= cutoff
                    eligible.append((fallback, meta["expiryDate"], str(lot.id), str(location.id), str(balance.id),
                                     balance, lot, location, meta))
            eligible.sort(key=lambda entry: entry[:5])
        available = sum((inventory.quantity(entry[5].quantity) for entry in eligible), Decimal(0))
        preferred = sum((inventory.quantity(entry[5].quantity) for entry in eligible if not entry[0]), Decimal(0))
        remaining, fallback_ml = need, Decimal(0)
        for fallback, _, _, _, _, balance, lot, location, meta in eligible:
            if remaining <= 0:
                break
            amount = min(remaining, inventory.quantity(balance.quantity))
            allocation = dict(materialId=str(identity), name=materials[identity], lotId=str(lot.id),
                              locationId=str(location.id), locationName=location.name, quantityMl=inventory.q(amount),
                              batchNo=meta.get("batchNo"), expiryDate=meta["expiryDate"], fallback=fallback,
                              inHouseDiluted=in_house_diluted(lot, meta))
            view["allocations"].append(allocation)
            postings.append((lot, location, amount, allocation))
            remaining -= amount
            if fallback:
                fallback_ml += amount
        material = dict(materialId=str(identity), name=materials[identity], quantityMl=inventory.q(need),
                        fallbackMl=inventory.q(fallback_ml), shortageMl=inventory.q(max(remaining, Decimal(0))))
        view["materials"].append(material)
        if need > preferred:
            view["warnings"].append(dict(materialId=str(identity), name=materials[identity],
                fallbackMl=inventory.q(fallback_ml),
                message=f"{materials[identity]}: preferred stock is insufficient; {inventory.q(fallback_ml)} ml proposed from usable batches expiring on or before {cutoff.isoformat()}. This preference warning does not block approval."))
        if need > available:
            view["shortages"].append(dict(materialId=str(identity), name=materials[identity],
                quantityMl=inventory.q(need - available),
                message=f"{materials[identity]}: required {inventory.q(need)} ml; allocated usable available {inventory.q(available)} ml."))
    view.update(state="insufficient" if view["shortages"] else "ready",
                message="Insufficient total usable stock. No partial deductions can be posted." if view["shortages"]
                else "Proposed only, not reserved. Preferred batches first, then usable fallback; earliest expiry within each group.")
    return view, postings


def fingerprint(actor, row, snapshot, view):
    # Actor-bound equality evidence, not an authorization credential. Include the
    # saved recipe as well as the minimal displayed allocations/warnings/date.
    return hashlib.sha256(encode(dict(actor=str(actor.user.id), order=str(row.id), version=row.version,
        recipe=snapshot.get("pricingEvidence"), review=view)).encode()).hexdigest()


def review(db, actor, identity, expected_version):
    from app.services import immunotherapy as service
    from app.services.order_approval import eligibility

    def work(current, keys):
        if current.role == "mr":
            raise ImmError("Admin approval access is required.", 403, "access_denied")
        row = service.find(db, identity)
        if row.version != expected_version:
            raise ImmError("Order changed. Reopen the saved version before reviewing batches.", 409, "order_stale")
        snapshot = service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)
        if not eligibility("immunotherapy", service.project(keys, row))["canReject"]:
            raise ImmError("This order is already decided or closed.", 409, "order_approval")
        try:
            inventory.lock(db)
            view, _ = plan(db, row, snapshot)
            return {**view, "token": fingerprint(current, row, snapshot, view)}
        except PRError as error:
            raise ImmError(error.message, error.status, error.code) from None
    from app.schemas.immunotherapy import ImmBatchReview
    return service.transaction(db, actor, work, action="edit", response_model=ImmBatchReview)


def shortage_checks(db, actor, identities):
    """List hint only: the same plan as batch review, never posts or reserves.

    Orders not awaiting approval are omitted. A check that cannot complete is
    reported as unavailable, never as in stock.
    """
    from app.services import immunotherapy as service
    from app.services.order_approval import eligibility

    def work(current, keys):
        if current.role == "mr":
            raise ImmError("Admin approval access is required.", 403, "access_denied")
        started = time.monotonic()
        checks, awaiting = [], []
        for row in db.scalars(select(service.Order).where(
                service.Order.id.in_(identities), *service.scope(db, service.Order)).order_by(service.Order.id)):
            check = dict(orderId=str(row.id), version=row.version, state="unavailable", shortages=[])
            try:
                if not eligibility("immunotherapy", service.project(keys, row))["canReject"]:
                    continue
                awaiting.append((check, row, service.unseal(keys, "orders", row.id, row.snapshot_ciphertext)))
            except (ImmError, PRError, DirectoryCryptoError):
                pass
            checks.append(check)
        if awaiting:
            try:
                inventory.lock(db)
            except PRError:
                return dict(checks=checks)
        for check, row, snapshot in awaiting:
            # The global inventory lock is held, so keep the whole page bounded.
            if time.monotonic() - started > 5:
                break
            try:
                view, _ = plan(db, row, snapshot)
            except (ImmError, PRError, DirectoryCryptoError):
                continue
            check.update(state=view["state"], shortages=view["shortages"])
        return dict(checks=checks)
    from app.schemas.immunotherapy import ImmBatchCheckPage
    return service.transaction(db, actor, work, action="edit", response_model=ImmBatchCheckPage)


def consume(db, actor, row, snapshot, reviewed_token):
    inventory.lock(db)
    source = f"it-approval:{row.id}"
    try:
        view, allocations = plan(db, row, snapshot)
        if reviewed_token != fingerprint(actor, row, snapshot, view):
            raise ImmError("Batch allocations, warnings or business date changed or were not reviewed. Refresh batch review before approving; nothing was deducted.",
                           409, "imm_batch_review_stale")
        if view["state"] == "not_applicable":
            return  # Never invent a recipe for historical/Admin compositions.
        if db.scalar(select(Posting.id).where(Posting.source_key == source).limit(1)):
            raise ImmError("Consumption history already exists without matching evidence. Ask Admin to reconcile; nothing was deducted.",
                           409, "imm_consumption_history")
        if view["shortages"]:
            raise ImmError("Approval not applied; insufficient usable stock. " +
                           " ".join(item["message"] for item in view["shortages"]) +
                           " Expired, expiry-today, unknown-expiry, Unallocated and reserve quantities cannot be consumed. No partial deductions were posted.",
                           409, "imm_stock_insufficient")
        def require_same_day():
            if today().isoformat() != view["businessDate"]:
                raise ImmError("Kolkata business date changed. Refresh batch review; no deductions were committed.",
                               409, "imm_batch_review_stale")
        require_same_day()
        # Add attribution to the existing selected allocations, not a second
        # stock plan. Any mismatch aborts the same approval transaction.
        from app.services.order_consumption_evidence import split
        try:
            attribution = split(snapshot, view["allocations"], {use["suborderId"] for use in view["finishedUses"]})
        except (ValueError, KeyError, TypeError, ArithmeticError):
            raise ImmError("Saved suborder requirements cannot be reconciled with actual allocations. Nothing was deducted.",
                           409, "imm_consumption_evidence") from None
        evidence = []
        for lot, location, amount, allocation in allocations:
            from app.services.inventory_expiry import cost_basis
            crypto = inventory.InventoryCrypto(get_settings(), db)
            meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
            actual = cost_basis(db, crypto, "lot", lot.id, meta)
            balances = inventory.post(db, lot, location.id, -amount, source, actor)
            evidence.append({**allocation, **balances, "actualCost": actual,
                             "sourceConcentration": meta.get("concentration")})
        from app.services import finished_inventory as finished
        finished.consume(db, finished.crypto_for(db), actor, row, snapshot, view["finishedUses"])
        require_same_day()  # A rollover during posting rolls back the transaction.
        snapshot["materialConsumption"] = dict(
            status="consumed", source=source, transitionVersion=row.version + 1,
            orderId=str(row.id), actorId=str(actor.user.id), at=utcnow().isoformat(), unit="ml",
            materials=[{key: item[key] for key in ("materialId", "name", "quantityMl")} for item in view["materials"]],
            allocations=evidence,
            finishedUses=view["finishedUses"],
            suborderAttribution=attribution,
            preference=dict(policy=POLICY, businessDate=view["businessDate"], cutoffDate=view["cutoffDate"],
                            timezone=view["timezone"], reviewToken=reviewed_token, warnings=view["warnings"]))
    except PRError as error:
        raise ImmError(error.message, error.status, error.code) from None
