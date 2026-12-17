"""Reviewed physical stock initialization in the one authoritative ledger."""
import uuid
from decimal import Decimal
from sqlalchemy import func, select
from app.core.security import utcnow
from app.db.models import AuditEvent
from app.db.opening_stock_models import OpeningStock as Opening, OpeningStockRequest as Retry, OpeningStockRevision as Revision
from app.db.inventory_models import InventoryLot as Lot
from app.db.allergen_models import AllergenProduct
from app.db.product_category_models import ProductCategory
from app.db.product_models import ComboProduct
from app.db.location_models import StorageLocation
from app.services import inventory as inv
from app.services.allergens import ALLOWED_CONCENTRATIONS, canonical_concentration
from app.services.purchase_received_crypto import PRError
from app.services.zones import label

CONCENTRATION_ERROR = (
    "Concentration must be one of: "
    + ", ".join(ALLOWED_CONCENTRATIONS)
    + " (bare or with mg/mL), or match the allergen's saved concentration."
)

HISTORY = "Pre-system batch, expiry, receipt and assembly history unavailable; no historical values inferred."
DATED_HISTORY = "Expiry explicitly entered at opening; pre-system batch, receipt and assembly history unavailable; no historical values inferred."
SCOPE = ("All matching committed opening records, not current stock or sales revenue. Opening value is exact "
         "canonical quantity × retained two-place unit rate, rounded half-up to hundredths, not an accounting valuation. "
         "Current reviewed revisions grouped by item, established unit and corrected opening location; original evidence is retained.")


def historical_note(batch_no, expiry_date, *, corrected=False):
    action = "retained in a reviewed opening correction" if corrected else "entered at opening"
    if batch_no and expiry_date:
        return f"Batch number and expiry explicitly {action}; pre-system receipt and assembly history unavailable; no historical values inferred."
    if batch_no:
        return f"Batch number explicitly {action}; pre-system expiry, receipt and assembly history unavailable; no historical values inferred."
    if expiry_date:
        return (
            "Expiry explicitly retained in a reviewed opening correction; pre-system batch, receipt and assembly history unavailable; no historical values inferred."
            if corrected else DATED_HISTORY
        )
    return HISTORY


def value(quantity, rate):
    return inv.q(Decimal(quantity) * Decimal(rate))


def summary(records):
    groups = {}
    sources = set()
    for row in records:
        if row.get("mode") == "import":
            sources.add(row["sourceId"])
        key = (row["itemKind"], row["itemId"], row["unit"], row["locationId"])
        if key not in groups:
            groups[key] = dict(itemKind=row["itemKind"], itemId=row["itemId"],
                productName=row["productName"], unit=row["unit"], locationId=row["locationId"],
                locationName=row["location"]["name"], quantity="0.00", openingValue="0.00")
        group = groups[key]
        group["quantity"] = inv.q(Decimal(group["quantity"]) + Decimal(row["quantity"]))
        group["openingValue"] = inv.q(Decimal(group["openingValue"]) + Decimal(row["openingValue"]))
    return dict(records=len(records), imports=len(sources), breakdown=list(groups.values()), scope=SCOPE)


def catalogue(db, crypto):
    allergens = inv.bounded(db, select(AllergenProduct).where(
        AllergenProduct.deleted_at.is_(None), AllergenProduct.status == "active").order_by(AllergenProduct.id))
    products = inv.bounded(db, select(ComboProduct).where(
        ComboProduct.deleted_at.is_(None), ComboProduct.status == "active").order_by(ComboProduct.id))
    result = [dict(id=str(r.id), itemKind="allergen", name=f"{r.name} · {r.concentration}",
                   unit="ml", version=r.version, concentration=r.concentration) for r in allergens]
    result += [dict(id=str(r.id), itemKind="combo", name=crypto.open(r.id, "product", r.payload_ciphertext)["name"],
                    unit="whole combos", version=r.version, concentration=None) for r in products]
    if len(result) > inv.LIMIT:
        raise PRError("Combined eligible catalogue exceeds the finite 2000-item bound.", 422, "opening_scope")
    return result


def references(db, actor, query="", offset=0, limit=25):
    def work(_, crypto):
        rows = [r for r in catalogue(db, crypto) if query.strip().casefold() in
                f"{r['name']} {r['itemKind']} {r['id']}".casefold()]
        return dict(items=rows[offset:offset + limit], filtered=len(rows), offset=offset, limit=limit)
    return inv.transaction(db, actor, work, capability=("opening_stock", None))


def existing(db, row):
    return db.scalar(select(Opening).where(Opening.source_id == row.sourceId, Opening.row_id == row.rowId))


def same_input(saved, row):
    return all(saved[k] == row.model_dump(mode="json")[k] for k in
               ("sourceId", "rowId", "itemKind", "itemId", "unitRate", "locationId")) and \
        Decimal(saved["quantity"]) == Decimal(row.quantity) and \
        saved.get("concentration") == row.concentration and \
        saved.get("batchNo") == row.batchNo and \
        saved.get("expiryDate") == (row.expiryDate.isoformat() if row.expiryDate else None)


def retained_versions(db, crypto, opening):
    original = crypto.open(opening.id, "opening", opening.payload_ciphertext)
    revisions = inv.bounded(db, select(Revision).where(Revision.opening_id == opening.id).order_by(Revision.version))
    history = [crypto.open(r.id, "opening_revision", r.payload_ciphertext) for r in revisions]
    if any(row.version != index or snapshot.get("version") != index
           or snapshot["after"].get("id") != str(opening.id)
           or snapshot["after"].get("sourceId") != str(opening.source_id)
           or snapshot["after"].get("rowId") != str(opening.row_id)
           for index, (row, snapshot) in enumerate(zip(revisions, history), 2)):
        raise PRError("Opening revision history is incomplete or inconsistent.", 409, "opening_history")
    return original, history


def projection(db, crypto, opening):
    original, history = retained_versions(db, crypto, opening)
    current = dict(history[-1]["after"] if history else original)
    if current.get("itemKind") != "combo":
        current["unit"] = inv.normalize_unit(current.get("unit"))
    current.update(version=len(history) + 1, revisions=history,
        activity=original["activity"] + [h["activity"] for h in history])
    return current


def review_row(db, crypto, row, recorded_date, *, correction=False, preserved_concentration=None):
    old = existing(db, row)
    if old and not correction:
        original, history = retained_versions(db, crypto, old)
        saved = next((r for r in [original] + [h["after"] for h in history] if same_input(r, row)), None)
        if not saved:
            raise PRError("This source/row identity is already posted with different values. It cannot be reused.", 409, "opening_source_conflict")
        # Backups retain their recorded date; re-upload cannot relabel it.
        fields = {k: saved[k] for k in ("productName", "unit", "location", "itemVersion", "openingValue")}
        fields["unit"] = inv.normalize_unit(fields.get("unit"), default="whole combos" if row.itemKind == "combo" else inv.ALLERGEN_UNIT)
        return {**row.model_dump(mode="json"), **fields,
                "quantity": inv.q(Decimal(row.quantity)), "state": "already_imported"}
    model = ComboProduct if row.itemKind == "combo" else AllergenProduct
    item = db.scalar(select(model).where(model.id == row.itemId).with_for_update())
    if not item or item.deleted_at or item.status != "active":
        raise PRError("Item ID/type must resolve to an existing active eligible item.", 409, "opening_item")
    if row.itemKind == "allergen" and row.concentration is not None:
        item_conc = " ".join(str(item.concentration).split()) if item.concentration else None
        allowed_legacy = {c for c in (item.concentration, item_conc, preserved_concentration if correction else None) if c}
        if canonical_concentration(row.concentration) is None and row.concentration not in allowed_legacy:
            raise PRError(CONCENTRATION_ERROR, 422, "opening_concentration")
    name = crypto.open(item.id, "product", item.payload_ciphertext)["name"] if row.itemKind == "combo" else f"{item.name} · {item.concentration}"
    if row.locationId is None:
        location = inv.unallocated_snapshot()
    else:
        target = db.scalar(select(StorageLocation).where(StorageLocation.id == row.locationId).with_for_update())
        if not target or target.deleted_at or target.status != "active":
            raise PRError("Storage location ID must resolve to an active location, or be blank for Unallocated.", 409, "opening_location")
        location = inv.location_snapshot(target)
    return {**row.model_dump(mode="json"), "quantity": inv.q(Decimal(row.quantity)),
        "productName": name, "unit": "whole combos" if row.itemKind == "combo" else "ml",
        "itemVersion": item.version, "location": location, "openingValue": value(row.quantity, row.unitRate),
        "state": "ready" if Decimal(row.quantity) > 0 else "skipped"}


def review_data(db, crypto, body):
    rows = [review_row(db, crypto, row, body.recordedDate) for row in body.rows]
    snapshot = dict(rows=rows, recordedDate=body.recordedDate.isoformat(), mode=body.mode)
    return dict(rows=rows, reviewToken=crypto.digests(["opening-review:v1", snapshot])[crypto.active],
                summary=summary([{**r, "mode": body.mode} for r in rows if r["state"] == "ready"]))


def preview(db, actor, body):
    return inv.transaction(db, actor, lambda _, c: review_data(db, c, body),
                           capability=("opening_stock", "import" if body.mode == "import" else "add"))


def create(db, actor, body):
    from app.services.retry_capabilities import envelope, result as retry_response
    def work(current, crypto):
        hashes = crypto.digests(["opening-request:v1", body.model_dump(mode="json")])
        # Pre-concentration, pre-batch and pre-expiry retries hashed rows without optional fields.
        # Only commands omitting those fields may match those immutable historical digests.
        compatible_hashes = set(hashes.values())
        if all(row.concentration is None for row in body.rows):
            legacy = body.model_dump(mode="json")
            for row in legacy["rows"]:
                row.pop("concentration")
            compatible_hashes.update(crypto.digests(["opening-request:v1", legacy]).values())
            if all(row.batchNo is None for row in body.rows):
                for row in legacy["rows"]:
                    row.pop("batchNo")
                compatible_hashes.update(crypto.digests(["opening-request:v1", legacy]).values())
                if all(row.expiryDate is None for row in body.rows):
                    for row in legacy["rows"]:
                        row.pop("expiryDate")
                    compatible_hashes.update(crypto.digests(["opening-request:v1", legacy]).values())
        retry = db.get(Retry, body.idempotencyKey)
        if retry:
            if retry.actor_id != current.user.id or retry.digest not in compatible_hashes:
                raise PRError("Request identity is closed or conflicts; reconcile before another save.", 409, "opening_retry")
            return retry_response(current, "opening_stock", crypto.open(retry.key, "opening_retry", retry.payload_ciphertext))
        review = review_data(db, crypto, body)
        snapshot = dict(rows=review["rows"], recordedDate=body.recordedDate.isoformat(), mode=body.mode)
        if body.reviewToken not in crypto.digests(["opening-review:v1", snapshot]).values():
            raise PRError("References or imported rows changed. Review your preserved draft again.", 409, "opening_review_stale")
        records, posted, already = [], 0, 0
        for row, reviewed in zip(body.rows, review["rows"]):
            if reviewed["state"] == "skipped":
                continue
            if reviewed["state"] == "already_imported":
                old = existing(db, row)
                records.append({**projection(db, crypto, old), "state": "already_imported"})
                already += 1
                continue
            now, oid, lid = utcnow(), uuid.uuid4(), uuid.uuid4()
            actor_name = label(db, current.user.id)
            event = AuditEvent(actor_id=current.user.id, session_id=current.session_id,
                action="opening_stock_imported" if body.mode == "import" else "opening_stock_created",
                resource_type="opening_stock", resource_id=oid, outcome="success",
                request_id=db.info.get("request_id"), created_at=now)
            db.add(event)
            db.flush()
            data = dict(**reviewed, id=str(oid), lotId=str(lid), recordedDate=body.recordedDate.isoformat(),
                mode=body.mode, createdAt=now.isoformat(), actor=actor_name, actorId=str(current.user.id),
                source="opening", appendOnly=True, before="0.00", after=reviewed["quantity"],
                historicalData=historical_note(row.batchNo, row.expiryDate),
                activity=[dict(action="opening_stock_imported" if body.mode == "import" else "opening_stock_created",
                    at=now.isoformat(), actor=actor_name, requestId=db.info.get("request_id"))])
            db.add(Opening(id=oid, source_id=row.sourceId, row_id=row.rowId, actor_id=current.user.id,
                event_id=event.id, created_at=now, payload_ciphertext=crypto.seal(oid, "opening", data)))
            db.flush()
            meta = dict(itemKind=row.itemKind, source="opening", openingId=str(oid),
                productId=str(row.itemId), productName=reviewed["productName"], unit=reviewed["unit"],
                concentration=reviewed.get("concentration"),
                unitRate=row.unitRate, openingValue=reviewed["openingValue"],
                openingLocation=reviewed["location"], recordedDate=body.recordedDate.isoformat(),
                batchNo=reviewed["batchNo"], expiryDate=reviewed["expiryDate"], receiptId=None, receiptNumber=None, lineId=None,
                receivedDate=None, originalCreatedAt=now.isoformat(), historicalData=data["historicalData"],
                originLocationId=str(row.locationId) if row.locationId else None,
                originLocationName=reviewed["location"]["name"])
            lot = Lot(id=lid, opening_id=oid, product_id=row.itemId if row.itemKind == "allergen" else None,
                combo_id=row.itemId if row.itemKind == "combo" else None, origin_id=row.locationId,
                accepted=Decimal(row.quantity), payload_ciphertext=crypto.seal(lid, "lot", meta))
            db.add(lot)
            db.flush()
            inv.post(db, lot, row.locationId, Decimal(row.quantity), f"opening:{oid}", current)
            records.append(data)
            posted += 1
        result = dict(records=records, summary=summary(records), postedCount=posted, alreadyImportedCount=already)
        db.add(Retry(key=body.idempotencyKey, actor_id=current.user.id, digest=hashes[crypto.active],
            payload_ciphertext=crypto.seal(body.idempotencyKey, "opening_retry",
                envelope("opening_stock", "import" if body.mode == "import" else "add", result))))
        return result
    return inv.transaction(db, actor, work,
                           capability=("opening_stock", "import" if body.mode == "import" else "add"))


def reconcile(db, actor, key):
    from app.services.retry_capabilities import result
    def work(current, crypto):
        row = db.get(Retry, key)
        if row and row.actor_id != current.user.id:
            raise PRError("Request belongs to a different actor.", 403, "opening_retry_owner")
        if not row:
            db.add(Retry(key=key, actor_id=current.user.id, digest="cancelled",
                payload_ciphertext=crypto.seal(key, "opening_retry", None)))
        return dict(state="committed" if row and row.digest != "cancelled" else "not_committed",
                    result=result(current, "opening_stock", crypto.open(key, "opening_retry", row.payload_ciphertext)) if row else None)
    return inv.transaction(db, actor, work, capability=("opening_stock", ("add", "import", "edit")))


def filter_references(db, actor, kind, query="", offset=0, limit=25):
    def work(_, crypto):
        model = ProductCategory if kind == "categories" else AllergenProduct
        conditions = [model.deleted_at.is_(None)]
        if kind == "categories":
            from app.services.allergen_choices import category_choice
            conditions.append(category_choice())
        if query.strip():
            term = query.strip().replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")
            searchable = model.name if kind == "categories" else model.name + " · " + model.concentration
            conditions.append(searchable.ilike("%" + term + "%", escape="\\"))
        count = db.scalar(select(func.count()).select_from(model).where(*conditions))
        rows = db.scalars(select(model).where(*conditions).order_by(model.name, model.id).offset(offset).limit(limit))
        data = [dict(id=str(row.id),
                     name=row.name if kind == "categories" else f"{row.name} · {row.concentration}",
                     version=row.version, unit="") for row in rows]
        return dict(items=data, filtered=count, offset=offset, limit=limit)
    return inv.transaction(db, actor, work, capability=("opening_stock", None))


def allergen_lookup(db, records):
    allergen_map = {}
    ids = sorted({uuid.UUID(r["itemId"]) for r in records if r.get("itemKind") == "allergen"})
    for start in range(0, len(ids), 500):
        for row in inv.bounded(db, select(AllergenProduct).where(AllergenProduct.id.in_(ids[start:start + 500]))
                               .order_by(AllergenProduct.id)):
            allergen_map[str(row.id)] = row
    return allergen_map


def attach_allergen_codes(db, records):
    allergen_map = allergen_lookup(db, records)
    for r in records:
        member = allergen_map.get(r["itemId"]) if r.get("itemKind") == "allergen" else None
        code = member.code.strip() if member and member.code else ""
        r["allergenCode"] = code or None
    return allergen_map


def matching(db, crypto, query="", category_id=None, allergen_ids=None):
    rows = inv.bounded(db, select(Opening).order_by(Opening.created_at.desc(), Opening.id))
    data = [projection(db, crypto, r) for r in rows]
    allergen_map = attach_allergen_codes(db, data)
    term = query.strip().casefold()
    selected = {str(key) for key in (allergen_ids or [])}
    candidates = [
        r for r in data
        if term in " ".join((r["productName"], r.get("allergenCode") or "", r["itemKind"], r["itemId"],
                             r.get("concentration") or "",
                             f"{r['concentration']} mg/mL" if canonical_concentration(r.get("concentration")) else "",
                             r.get("batchNo") or "", r["location"]["name"], r["actor"], r["recordedDate"], r["id"])).casefold()
        and (not selected or (r["itemKind"] == "allergen" and r["itemId"] in selected))
    ]
    if category_id:
        # Match only allergen openings by their saved itemId; do not attribute
        # allergen or category membership to finished-product (combo) openings.
        candidates = [
            r for r in candidates
            if r["itemKind"] == "allergen"
            and (member := allergen_map.get(r["itemId"])) is not None
            and member.category_id == category_id
        ]
    return candidates, len(data)


def listing(db, actor, query="", offset=0, limit=25, category_id=None, allergen_ids=None):
    def work(_, crypto):
        rows, total = matching(db, crypto, query, category_id, allergen_ids)
        return dict(items=rows[offset:offset + limit], filtered=len(rows), total=total,
                    offset=offset, limit=limit, summary=summary(rows))
    return inv.transaction(db, actor, work, capability=("opening_stock", None))


def detail(db, actor, record_id, section=None):
    def work(_, crypto):
        row = db.get(Opening, record_id)
        if not row:
            raise PRError("Opening stock record not found.", 404, "opening_not_found")
        data = projection(db, crypto, row)
        if section == "analytics":
            return summary([data])
        if section == "activity":
            return dict(items=data["activity"], filtered=len(data["activity"]))
        attach_allergen_codes(db, [data])
        return data
    return inv.transaction(db, actor, work, capability=("opening_stock", None) if section is None else None)
