"""Excel export (Super Admin only), sample, and append-only import for manual adjustments."""
import hashlib
import uuid
from datetime import date
from decimal import Decimal
from pydantic import ValidationError
from sqlalchemy import select
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct
from app.db.inventory_models import InventoryAdjustment as Adjustment
from app.db.location_models import StorageLocation
from app.db.models import AuditEvent
from app.schemas.inventory_ledger import AdjustmentInput
from app.services import inventory as inv, inventory_adjustments as service
from app.services.allergen_transfer import exact_workbook_rows, unsafed
from app.services.allergens import AllergenError
from app.services.export_presentation import build_uniform_xlsx, normalized_import_dates, present_export
from app.services.import_review import outcome, review_stamp
from app.services.zones import ZoneError, label

MAX_BYTES = 2 * 1024 * 1024
MAX_ROWS = 5000

EXPORT_HEADERS = [
    "Sr No", "Created At", "Allergen", "Concentration", "Direction", "Quantity", "Unit",
    "Before", "Change", "After", "Storage Location", "Batch Number", "Lot ID",
    "Expiry date", "Reason", "Recorded By",
]

SAMPLE_HEADERS = [
    "Allergen", "Direction", "Quantity", "Storage Location",
    "Batch Number", "Expiry date", "Reason",
]


def _invalid(message):
    raise inv.PRError(message, 422, "adjustment_invalid_file")


def _clean_text(value):
    return "".join("\ufffd" if 0xD800 <= ord(c) <= 0xDFFF or c in "\ufffe\uffff" else c for c in str(value or ""))


def _header_error(headers):
    expected = ", ".join(SAMPLE_HEADERS)
    if len(headers) != len(SAMPLE_HEADERS):
        detail = f"Expected {len(SAMPLE_HEADERS)} columns ({expected}), but received {len(headers)}."
    else:
        pos = next((i for i, (a, b) in enumerate(zip(headers, SAMPLE_HEADERS)) if a != b), 0)
        detail = f"Column {pos + 1} must be '{SAMPLE_HEADERS[pos]}'."
    _invalid(f"Header mismatch. {detail} Download the Excel sample and keep the exact column order.")


def _parse_xlsx(data, filename):
    if not data or len(data) > MAX_BYTES:
        raise inv.PRError("Upload a non-empty Excel (.xlsx) file no larger than 2 MiB.", 413, "adjustment_file_limit")
    if not filename.lower().endswith(".xlsx"):
        _invalid("Only genuine single-sheet Excel (.xlsx) files are supported.")
    try:
        rows = exact_workbook_rows(
            data,
            max_columns=len(SAMPLE_HEADERS),
            numeric_columns={"C": 2},
            date_columns={5},
        )
    except (ZoneError, AllergenError) as exc:
        _invalid(exc.message)
    if not rows:
        _invalid("The workbook is empty. Download the Excel sample and add at least one adjustment row.")
    rows = normalized_import_dates(rows, _invalid, entry_errors=True)
    header = [c.strip() for c in rows[0]]
    if header != SAMPLE_HEADERS:
        _header_error(header)
    data_rows = rows[1:]
    if not data_rows:
        _invalid("Add at least one adjustment row below the header.")
    if len(data_rows) > MAX_ROWS:
        _invalid(f"At most {MAX_ROWS} adjustment rows can be imported at once.")
    return data_rows


def sample_xlsx():
    rows = [
        ["Dust Mite", "add", "10.00", "Main Cold Storage", "BATCH-001", "2027-12-31", "Physical stock count addition"],
        ["Dust Mite", "reduce", "2.50", "Main Cold Storage", "BATCH-001", "", "Damaged vial write-off"],
    ]
    return build_uniform_xlsx("Manual Adjustments Sample", SAMPLE_HEADERS, rows)


@present_export
def export_xlsx(db, actor, *, query="", allergen_id=None, allergen="", category="", direction="all",
                location="", batch="", from_date=None, to_date=None):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    def work(_, crypto):
        rows, _ = service.collect_filtered(
            db, crypto, query=query, allergen_id=allergen_id, allergen=allergen,
            category=category, direction=direction, location=location, batch=batch,
            from_date=from_date, to_date=to_date,
        )
        table = [
            [
                str(index),
                r.get("createdAt") or "",
                r.get("productName") or "",
                r.get("concentration") or "",
                "Add" if r.get("direction") == "add" else "Reduce",
                r.get("quantity") or "",
                r.get("unit") or inv.ALLERGEN_UNIT,
                r.get("before") or "",
                r.get("delta") or "",
                r.get("after") or "",
                r.get("locationName") or "Unallocated",
                r.get("batchNo") or "",
                r.get("lotId") or "",
                r.get("expiryDate") or "",
                r.get("reason") or "",
                r.get("actor") or "",
            ]
            for index, r in enumerate(rows, 1)
        ]
        return build_uniform_xlsx("Manual Adjustments", EXPORT_HEADERS, table)

    return inv.transaction(db, actor, work)


def _match_allergen(raw_value, products):
    value = raw_value.strip()
    if not value:
        return None, "Allergen is required."
    try:
        uid = uuid.UUID(value)
        found = next((p for p in products if p.id == uid), None)
        if not found:
            return None, "Allergen ID was not found."
        return found, None
    except ValueError:
        pass
    folded = value.casefold()
    exact_with_conc = [
        p for p in products
        if f"{p.name} · {p.concentration}".casefold() == folded
        or f"{p.name} · {p.concentration} mg/ml".casefold() == folded
        or f"{p.name} ({p.concentration})".casefold() == folded
        or f"{p.name} ({p.concentration} mg/ml)".casefold() == folded
        or f"{p.name} {p.concentration}".casefold() == folded
        or f"{p.name} {p.concentration} mg/ml".casefold() == folded
    ]
    if len(exact_with_conc) == 1:
        return exact_with_conc[0], None
    by_name = [p for p in products if p.name.casefold() == folded]
    if len(by_name) == 1:
        return by_name[0], None
    if len(by_name) > 1 or len(exact_with_conc) > 1:
        return None, "Multiple allergens match this name; include the concentration or Allergen ID."
    return None, "Allergen was not found."


def _match_location(raw_value, direction, locations):
    value = raw_value.strip()
    if direction == "reduce" and value.casefold() == "unallocated":
        return None, True, None
    if not value:
        return None, False, "Storage location is required."
    try:
        uid = uuid.UUID(value)
        found = next((loc for loc in locations if loc.id == uid), None)
        if not found:
            return None, False, "Storage location ID was not found."
        return found, False, None
    except ValueError:
        pass
    matches = [loc for loc in locations if loc.name.casefold() == value.casefold()]
    if len(matches) == 1:
        return matches[0], False, None
    if len(matches) > 1:
        return None, False, "Multiple storage locations match this name; use the location ID."
    return None, False, "Storage location was not found."


def _evaluate(db, crypto, current, data, filename):
    inv.require_complete(db)
    raw_rows = _parse_xlsx(data, filename)
    products = inv.bounded(db, select(AllergenProduct).order_by(AllergenProduct.id))
    locations = inv.bounded(db, select(StorageLocation).order_by(StorageLocation.id))
    lots = inv.bounded(db, select(inv.Lot).where(inv.Lot.product_id.is_not(None), inv.Lot.combo_id.is_(None)).order_by(inv.Lot.id))
    balances = inv.bounded(db, select(inv.Balance).where(inv.Balance.quantity > 0).order_by(inv.Balance.id))

    lot_by_id = {lot.id: lot for lot in lots}
    lot_meta = {}
    usable_lots_by_product = {}
    remaining_balance = {}

    for bal in balances:
        lot = lot_by_id.get(bal.lot_id)
        if not lot:
            continue
        meta = lot_meta.get(lot.id)
        if meta is None:
            meta = crypto.open(lot.id, "lot", lot.payload_ciphertext)
            lot_meta[lot.id] = meta
        if not inv.usable(meta):
            continue
        key = (lot.id, bal.location_id)
        remaining_balance[key] = bal.quantity
        usable_lots_by_product.setdefault(lot.product_id, []).append((lot, bal.location_id, meta))

    reviewed_rows = []
    ready_commands = []
    stamp_rows = []

    for row_num, cells in enumerate(raw_rows, 2):
        padded = [unsafed(c.strip()) for c in cells]
        if not any(padded):
            continue
        if len(padded) != len(SAMPLE_HEADERS):
            reviewed_rows.append(dict(
                row=row_num,
                allergen=_clean_text(padded[0] if padded else ""),
                direction=_clean_text(padded[1] if len(padded) > 1 else ""),
                quantity=_clean_text(padded[2] if len(padded) > 2 else ""),
                location=_clean_text(padded[3] if len(padded) > 3 else ""),
                batchNo=_clean_text(padded[4] if len(padded) > 4 else ""),
                expiryDate=_clean_text(padded[5] if len(padded) > 5 else ""),
                reason=_clean_text(padded[6] if len(padded) > 6 else ""),
                before=None, delta=None, after=None,
                errors=[f"Row must have exactly {len(SAMPLE_HEADERS)} columns."],
            ))
            continue

        raw_allergen, raw_dir, raw_qty, raw_loc, raw_batch, raw_expiry, raw_reason = padded
        errors = []

        direction = raw_dir.strip().lower()
        if direction not in ("add", "reduce"):
            errors.append("Direction must be 'add' or 'reduce'.")

        item, item_err = _match_allergen(raw_allergen, products)
        if item_err:
            errors.append(item_err)
        elif direction == "add" and (item.deleted_at is not None or item.status != "active"):
            errors.append("Adding stock requires an active allergen.")

        location, is_unallocated, loc_err = _match_location(raw_loc, direction, locations)
        if loc_err:
            errors.append(loc_err)
        elif direction == "add" and location and (location.deleted_at is not None or location.status != "active"):
            errors.append("Adding stock requires an active storage location.")

        amount = None
        if not raw_qty:
            errors.append("Quantity is required.")
        else:
            try:
                amount = inv.quantity(raw_qty)
                if not amount or amount <= 0:
                    errors.append("Quantity must be positive (at least 0.01 and at most 1,000,000).")
                    amount = None
            except inv.PRError as exc:
                errors.append(exc.message)
                amount = None

        parsed_expiry = None
        if raw_expiry:
            if direction == "reduce":
                errors.append("Expiry date applies only when adding stock; leave blank for reduce rows.")
            else:
                try:
                    parsed_expiry = date.fromisoformat(raw_expiry)
                except ValueError:
                    errors.append("Expiry date must be a real calendar date in YYYY-MM-DD format.")

        if direction == "add" and len(raw_batch) > 120:
            errors.append("Batch number cannot exceed 120 characters.")

        if not raw_reason:
            errors.append("Reason is required.")
        elif len(raw_reason) > 2000:
            errors.append("Reason cannot exceed 2,000 characters.")

        chosen_lot = None
        before_val = None
        delta_val = None
        after_val = None

        if not errors and direction == "reduce":
            target_loc_id = None if is_unallocated else location.id
            candidates = [
                (lot, meta) for lot, lid, meta in usable_lots_by_product.get(item.id, [])
                if lid == target_loc_id and remaining_balance.get((lot.id, target_loc_id), Decimal(0)) > 0
            ]
            if not candidates:
                errors.append("No usable lot with available stock exists for this allergen at the selected location.")
            else:
                if raw_batch:
                    matched = []
                    try:
                        lot_uid = uuid.UUID(raw_batch)
                        matched = [(lot, meta) for lot, meta in candidates if lot.id == lot_uid]
                    except ValueError:
                        matched = [
                            (lot, meta) for lot, meta in candidates
                            if (meta.get("batchNo") or "").strip().casefold() == raw_batch.casefold()
                        ]
                    if len(matched) == 1:
                        chosen_lot = matched[0][0]
                    elif not matched:
                        errors.append("No usable lot matches this batch number or lot ID at the selected location.")
                    else:
                        errors.append("Multiple usable lots share this batch number at this location; enter the Lot ID instead.")
                else:
                    if len(candidates) == 1:
                        chosen_lot = candidates[0][0]
                    else:
                        errors.append("Multiple usable lots exist at this location; enter a Batch Number or Lot ID.")

            if not errors and chosen_lot is not None:
                bal_key = (chosen_lot.id, target_loc_id)
                available = remaining_balance.get(bal_key, Decimal(0))
                if available < amount:
                    errors.append(f"Insufficient available balance ({inv.q(available)} ml) in this lot/location.")
                else:
                    before_val = available
                    delta_val = -amount
                    after_val = available - amount

        if not errors and direction == "add":
            before_val = Decimal(0)
            delta_val = amount
            after_val = amount

        validated_input = None
        if not errors:
            try:
                validated_input = AdjustmentInput(
                    productId=item.id,
                    direction=direction,
                    quantity=inv.q(amount),
                    reason=raw_reason,
                    locationId=None if is_unallocated else location.id,
                    lotId=chosen_lot.id if direction == "reduce" else None,
                    batchNo=(raw_batch or None) if direction == "add" else None,
                    expiryDate=parsed_expiry if direction == "add" else None,
                    correctionOf=None,
                )
            except ValidationError as exc:
                for err in exc.errors():
                    msg = err.get("msg", "Invalid adjustment value.")
                    if msg.startswith("Value error, "):
                        msg = msg[len("Value error, "):]
                    errors.append(msg)

        if not errors and validated_input is not None:
            if direction == "reduce":
                bal_key = (chosen_lot.id, None if is_unallocated else location.id)
                remaining_balance[bal_key] = after_val
            ready_commands.append((row_num, validated_input, item, location))
            stamp_rows.append(dict(
                row=row_num,
                productId=str(item.id),
                direction=direction,
                quantity=inv.q(amount),
                locationId=None if is_unallocated else str(location.id),
                lotId=str(chosen_lot.id) if chosen_lot else None,
                batchNo=(raw_batch or None) if direction == "add" else None,
                expiryDate=parsed_expiry.isoformat() if parsed_expiry else None,
                reason=raw_reason,
                before=inv.q(before_val),
                after=inv.q(after_val),
            ))

        reviewed_rows.append(dict(
            row=row_num,
            allergen=_clean_text(item.name if item else raw_allergen),
            direction=direction if direction in ("add", "reduce") else _clean_text(raw_dir),
            quantity=inv.q(amount) if amount is not None else _clean_text(raw_qty),
            location=_clean_text("Unallocated" if is_unallocated else (location.name if location else raw_loc)),
            batchNo=_clean_text(raw_batch),
            expiryDate=parsed_expiry.isoformat() if parsed_expiry else _clean_text(raw_expiry),
            reason=_clean_text(raw_reason),
            before=inv.q(before_val) if before_val is not None else None,
            delta=inv.q(delta_val) if delta_val is not None else None,
            after=inv.q(after_val) if after_val is not None else None,
            errors=errors,
        ))

    if not reviewed_rows:
        _invalid("Add at least one non-empty adjustment row below the header.")

    signature = dict(
        actor=str(current.user.id),
        fileHash=hashlib.sha256(data).hexdigest(),
        validCount=len(ready_commands),
    )
    digest = review_stamp(signature, stamp_rows)
    return reviewed_rows, ready_commands, digest


def review_import(db, actor, data, filename):
    def work(current, crypto):
        reviewed_rows, ready_commands, digest = _evaluate(db, crypto, current, data, filename)
        valid_count = len(ready_commands)
        return dict(
            filename=_clean_text(filename),
            digest=digest,
            total=len(reviewed_rows),
            valid=valid_count,
            invalid=len(reviewed_rows) - valid_count,
            rows=reviewed_rows,
        )
    return inv.transaction(db, actor, work, capability=service.IMPORT_CAPABILITY)


def commit_import(db, actor, data, filename, digest):
    def work(current, crypto):
        reviewed_rows, ready_commands, fresh_digest = _evaluate(db, crypto, current, data, filename)
        if digest != fresh_digest:
            raise inv.PRError(
                "Stock balances or file contents changed since review. Review the file again before importing.",
                409,
                "adjustment_review_stale",
            )
        if not ready_commands:
            raise inv.PRError("No valid adjustment rows are available to import.", 422, "adjustment_no_valid_rows")

        saved_items = []
        actor_label = label(db, current.user.id)
        for row_num, body, _item, _location in ready_commands:
            checked = service.review(db, crypto, body)
            aid, now = uuid.uuid4(), utcnow()
            payload = dict(
                **checked["adjustment"],
                id=str(aid),
                createdAt=now.isoformat(),
                actor=actor_label,
                actorId=str(current.user.id),
                appendOnly=True,
            )
            event = AuditEvent(
                actor_id=current.user.id,
                session_id=current.session_id,
                action="inventory_adjusted",
                resource_type="inventory_adjustment",
                resource_id=aid,
                outcome="success",
                request_id=db.info.get("request_id"),
                created_at=now,
            )
            db.add(event)
            db.flush()
            record = Adjustment(
                id=aid,
                product_id=body.productId,
                location_id=body.locationId,
                direction=body.direction,
                quantity=inv.quantity(body.quantity),
                correction_of=None,
                actor_id=current.user.id,
                event_id=event.id,
                created_at=now,
                payload_ciphertext=crypto.seal(aid, "adjustment", payload),
            )
            db.add(record)
            db.flush()
            if body.direction == "add":
                lid = uuid.uuid4()
                meta = dict(
                    source="adjustment",
                    adjustmentId=str(aid),
                    itemKind="allergen",
                    receiptId=None,
                    receiptNumber=None,
                    lineId=None,
                    productId=str(body.productId),
                    productName=payload["productName"],
                    batchNo=body.batchNo,
                    expiryDate=body.expiryDate.isoformat() if body.expiryDate else None,
                    receivedDate=None,
                    originalCreatedAt=now.isoformat(),
                    unit=payload["unit"],
                    originLocationId=str(body.locationId),
                    originLocationName=payload["locationName"],
                    historicalData="Adjustment-origin stock; not a receipt or pre-system opening.",
                )
                lot = inv.Lot(
                    id=lid,
                    adjustment_id=aid,
                    product_id=body.productId,
                    origin_id=body.locationId,
                    accepted=inv.quantity(body.quantity),
                    payload_ciphertext=crypto.seal(lid, "lot", meta),
                )
                db.add(lot)
                db.flush()
            else:
                lot = db.get(inv.Lot, body.lotId)
            inv.post(db, lot, body.locationId, Decimal(payload["delta"]), f"adjustment:{aid}", current)
            saved_items.append(dict(
                row=row_num,
                id=aid,
                allergen=payload["productName"],
                direction=body.direction,
                quantity=payload["quantity"],
                unit=payload["unit"],
                location=payload["locationName"],
                after=payload["after"],
            ))

        return outcome(reviewed_rows, len(saved_items), items=saved_items)

    return inv.transaction(db, actor, work, capability=service.IMPORT_CAPABILITY)
