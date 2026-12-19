"""Protected, bounded read of committed IT and manual consumption postings.

No current balances/catalogue membership, repairs, parallel ledger or writes.
Date bounds limit the posting discovery scope; all allocations of each discovered
order and manual consumption record are reconciled before any filtered page or
count is released.
"""
import uuid
from datetime import datetime, time, timezone
from sqlalchemy import select
from app.core.config import get_settings
from app.db.allergen_models import AllergenProduct
from app.db.immunotherapy_models import ImmunotherapyOrder as Order
from app.db.inventory_models import (
    InventoryLot as Lot,
    InventoryManualConsumption as ManualConsumption,
    InventoryManualConsumptionRevision as ManualConsumptionRevision,
    InventoryPosting as Posting,
)
from app.services import inventory as inv, purchase_received as receipts
from app.services.directory_runtime import crypto_scope
from app.services.directory_inventory import DirectoryCryptoError
from app.services.immunotherapy import unseal
from app.services.manual_consumption import MANUAL_PREFIX, READ_CAPABILITIES, projection as manual_projection
from app.services.order_consumption_evidence import amount, attributed, MAX_PARTS
from app.services.export_presentation import build_uniform_xlsx, present_export
from app.schemas.order_consumption import OrderConsumptionFilters, OrderConsumptionPage

PREFIX = "it-approval:"
EXPORT_HEADERS = [
    "Sr No", "Consumed At", "Source", "Order Number", "Suborder", "Allergen", "Allergen ID",
    "Batch Number", "Lot ID", "Storage Location", "Quantity", "Unit", "Reason / Notes",
]


def fail():
    raise inv.PRError("Consumption evidence is incomplete or unreadable. No partial result is shown. Ask the operator to reconcile the saved order and inventory postings.",
                      409, "inventory_consumption_evidence")


def scope_error():
    raise inv.PRError("Consumption exceeds the safe reporting scope. Narrow the consumption dates; no partial result is shown.",
                      422, "inventory_consumption_scope")


def bounded(db, statement):
    rows = list(db.scalars(statement.limit(inv.LIMIT + 1)))
    if len(rows) > inv.LIMIT:
        scope_error()
    return rows


def text(value):
    if not isinstance(value, str) or not value.strip():
        raise ValueError("Missing saved label")
    return value


def order_rows(order, snapshot, postings, lots):
    consumption = snapshot.get("materialConsumption")
    if not consumption:
        fail()  # A missing snapshot is not zero consumption.
    if (consumption["status"] != "consumed" or consumption["source"] != PREFIX + str(order.id)
            or consumption["orderId"] != str(order.id) or consumption["unit"] != "ml"
            or type(consumption["transitionVersion"]) is not int
            or not 1 <= consumption["transitionVersion"] <= order.version):
        fail()
    allocations = consumption["allocations"]
    if not isinstance(allocations, list) or not 0 < len(allocations) <= inv.LIMIT:
        fail()
    by_key = {(str(p.lot_id), str(p.location_id)): p for p in postings}
    if len(by_key) != len(postings) or len(allocations) != len(postings):
        fail()
    seen, resolved = set(), []
    for allocation in allocations:
        mid = str(uuid.UUID(allocation["materialId"]))
        lot_id = str(uuid.UUID(allocation["lotId"]))
        location_id = str(uuid.UUID(allocation["locationId"]))
        key = (lot_id, location_id)
        posting, lot = by_key.get(key), lots.get(uuid.UUID(lot_id))
        if posting is None or lot is None or key in seen or str(lot.product_id) != mid:
            fail()
        seen.add(key)
        ml = amount(allocation["quantityMl"])
        if (ml <= 0 or posting.delta >= 0 or ml != -posting.delta
                or amount(allocation["before"]) != posting.before
                or amount(allocation["after"]) != posting.after
                or posting.before - posting.after != ml
                or str(posting.actor_id) != consumption["actorId"]
                or posting.movement_id is not None):
            fail()
        batch = allocation.get("batchNo")
        if batch is not None and not isinstance(batch, str):
            fail()
        raw_cat_id = allocation.get("categoryId")
        raw_cat_name = allocation.get("categoryName") or allocation.get("category")
        cat_id = str(raw_cat_id).strip() if raw_cat_id is not None and str(raw_cat_id).strip() else None
        cat_name = raw_cat_name.strip() if isinstance(raw_cat_name, str) and raw_cat_name.strip() else None
        resolved.append(dict(
            allergenId=mid, allergenName=text(allocation["name"]),
            categoryId=cat_id, categoryName=cat_name,
            lotId=lot_id, batchNo=batch or None, locationId=location_id,
            locationName=text(allocation["locationName"]), orderId=str(order.id),
            orderNumber=text(order.number), unit=consumption["unit"],
            consumedAt=posting.created_at, source="order", reason=None, actor=None,
            _posting=posting,
        ))
    result = []
    for index, sid, ml, attribution in attributed(snapshot, consumption):
        row = resolved[index]
        posting = row["_posting"]
        result.append({key: value for key, value in dict(
            **row, id=f"{posting.id}:{sid or 'order'}", suborder=sid,
            attribution=attribution, quantity=inv.q(ml),
        ).items() if key != "_posting"})
    return result


def _collect_manual_rows(db, *, from_date=None, to_date=None):
    statement = select(ManualConsumption)
    if from_date:
        statement = statement.where(ManualConsumption.created_at >= datetime.combine(from_date, time.min, timezone.utc))
    if to_date:
        statement = statement.where(ManualConsumption.created_at <= datetime.combine(to_date, time.max, timezone.utc))
    records = bounded(db, statement.order_by(ManualConsumption.created_at.desc(), ManualConsumption.id))
    if not records:
        return []
    revs_by_id: dict[uuid.UUID, list] = {}
    all_revs = bounded(
        db,
        select(ManualConsumptionRevision)
        .where(ManualConsumptionRevision.consumption_id.in_({r.id for r in records}))
        .order_by(ManualConsumptionRevision.consumption_id, ManualConsumptionRevision.version),
    )
    for rev in all_revs:
        revs_by_id.setdefault(rev.consumption_id, []).append(rev)
    expected_keys = {}
    for rec in records:
        revs = revs_by_id.get(rec.id)
        ver = revs[-1].version if revs else 1
        expected_keys[rec.id] = f"{MANUAL_PREFIX}{rec.id}" if ver == 1 else f"{MANUAL_PREFIX}{rec.id}:{ver}"
    postings = bounded(db, select(Posting).where(Posting.source_key.in_(set(expected_keys.values()))).order_by(Posting.id))
    by_source = {p.source_key: p for p in postings}
    if len(by_source) != len(records):
        fail()
    inv_crypto = inv.InventoryCrypto(get_settings(), db)
    rows = []
    for rec in records:
        revs = revs_by_id.get(rec.id)
        data = manual_projection(rec, inv_crypto, revs)
        posting = by_source.get(expected_keys[rec.id])
        expected_lot_id = uuid.UUID(data["lotId"])
        expected_loc_id = uuid.UUID(data["locationId"]) if data.get("locationId") else None
        expected_qty = amount(data["quantity"])
        if (posting is None or posting.lot_id != expected_lot_id or posting.location_id != expected_loc_id
                or posting.delta >= 0 or -posting.delta != expected_qty or posting.movement_id is not None):
            fail()
        raw_code = data.get("allergenCode")
        allergen_code = raw_code.strip() if isinstance(raw_code, str) and raw_code.strip() else None
        raw_cat_id = data.get("categoryId")
        raw_cat_name = data.get("categoryName") or data.get("category")
        cat_id = str(raw_cat_id).strip() if raw_cat_id is not None and str(raw_cat_id).strip() else None
        cat_name = raw_cat_name.strip() if isinstance(raw_cat_name, str) and raw_cat_name.strip() else None
        rows.append(dict(
            id=f"manual:{rec.id}",
            allergenId=str(data["allergenId"]),
            allergenCode=allergen_code,
            allergenName=text(data["allergenName"]),
            categoryId=cat_id,
            categoryName=cat_name,
            lotId=str(expected_lot_id),
            batchNo=data.get("batchNo") or None,
            locationId=str(expected_loc_id) if expected_loc_id else None,
            locationName=text(data["locationName"]),
            orderId=str(data["orderId"]) if data.get("orderId") else None,
            orderNumber=data.get("orderNumber") or None,
            suborder=data.get("suborder") or None,
            attribution="manual",
            source="manual",
            reason=text(data["reason"]),
            actor=data.get("actor") or None,
            quantity=inv.q(expected_qty),
            unit="ml",
            consumedAt=rec.created_at,
            version=data.get("version", 1),
            updatedAt=data.get("updatedAt"),
            updatedBy=data.get("updatedBy"),
        ))
    return rows


def _collect_filtered(db, *, query="", suborder="", allergen="", allergen_id=None,
                      category="", batch="", location="", from_date=None, to_date=None):
    statement = select(Posting).where(Posting.source_key.startswith(PREFIX, autoescape=True))
    if from_date:
        statement = statement.where(Posting.created_at >= datetime.combine(from_date, time.min, timezone.utc))
    if to_date:
        statement = statement.where(Posting.created_at <= datetime.combine(to_date, time.max, timezone.utc))
    discovered = bounded(db, statement.order_by(Posting.created_at.desc(), Posting.id))
    rows = []
    if discovered:
        sources = {p.source_key for p in discovered}
        identities = {uuid.UUID(source.removeprefix(PREFIX)) for source in sources}
        # Fetch entire orders' postings, not just the requested material or date.
        postings = bounded(db, select(Posting).where(Posting.source_key.in_(sources)).order_by(Posting.id))
        orders = bounded(db, select(Order).where(Order.id.in_(identities)).order_by(Order.id))
        if {o.id for o in orders} != identities:
            fail()
        lots = {lot.id: lot for lot in bounded(db, select(Lot).where(
            Lot.id.in_({p.lot_id for p in postings})).order_by(Lot.id))}
        by_source = {source: [] for source in sources}
        for posting in postings:
            by_source[posting.source_key].append(posting)
        with crypto_scope(db) as keys:
            for order in orders:
                snapshot = unseal(keys, "orders", order.id, order.snapshot_ciphertext)
                rows.extend(order_rows(order, snapshot, by_source[PREFIX + str(order.id)], lots))
                if len(rows) > MAX_PARTS:
                    scope_error()

    rows.extend(_collect_manual_rows(db, from_date=from_date, to_date=to_date))
    if len(rows) > MAX_PARTS:
        scope_error()

    # Compare dates and exact saved identities, never present catalogue names.
    # The total is all portions in the requested UTC date scope; text/identity
    # filters affect filtered and page rows together.
    rows = [r for r in rows if (not from_date or r["consumedAt"].astimezone(timezone.utc).date() >= from_date)
            and (not to_date or r["consumedAt"].astimezone(timezone.utc).date() <= to_date)]
    rows = _attach_allergen_metadata(db, rows)
    total = len(rows)

    def matches(needle, *values):
        return not needle.strip() or any(needle.strip().casefold() in str(v).casefold() for v in values if v is not None)

    rows = [r for r in rows if matches(query, r["orderNumber"], r["suborder"], r["reason"])
            and (not suborder.strip() or (r["suborder"] is not None and matches(suborder, r["suborder"])))
            and (allergen_id is None or r["allergenId"] == str(allergen_id))
            and matches(allergen, r["allergenName"], r["allergenId"])
            and matches(category, r.get("categoryName"), r.get("categoryId"))
            and matches(batch, r["batchNo"], r["lotId"])
            and matches(location, r["locationName"], r["locationId"])]
    rows.sort(key=lambda r: r["id"])
    rows.sort(key=lambda r: r["consumedAt"], reverse=True)
    return rows, total


def _attach_allergen_metadata(db, rows):
    missing_ids = {
        uuid.UUID(r["allergenId"])
        for r in rows
        if r.get("allergenId") and (
            not r.get("allergenCode") or not r.get("categoryId") or not r.get("categoryName")
        )
    }
    if not missing_ids:
        return rows
    products = bounded(
        db,
        select(AllergenProduct)
        .where(AllergenProduct.id.in_(missing_ids))
        .order_by(AllergenProduct.id),
    )
    meta_by_id = {
        str(p.id): (
            p.code.strip() if isinstance(p.code, str) and p.code.strip() else None,
            str(p.category_id) if p.category_id else None,
            p.category_name.strip() if isinstance(p.category_name, str) and p.category_name.strip() else None,
        )
        for p in products
    }
    enriched = []
    for r in rows:
        code, cat_id, cat_name = meta_by_id.get(r["allergenId"], (None, None, None))
        enriched.append({
            **r,
            "allergenCode": r.get("allergenCode") or code,
            "categoryId": r.get("categoryId") or cat_id,
            "categoryName": r.get("categoryName") or cat_name,
        })
    return enriched


def listing(db, actor, *, query="", suborder="", allergen="", allergen_id=None,
            category="", batch="", location="", from_date=None, to_date=None, offset=0, limit=25):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    def work(_, _receipt_crypto):
        rows, total = _collect_filtered(
            db, query=query, suborder=suborder, allergen=allergen, allergen_id=allergen_id,
            category=category, batch=batch, location=location, from_date=from_date, to_date=to_date,
        )
        page_rows = rows[offset:offset + limit]
        return OrderConsumptionPage(items=page_rows, filtered=len(rows), total=total,
                                    offset=offset, limit=limit).model_dump(mode="json")
    try:
        # Read only committed evidence; no inventory initialization or repair.
        return receipts.transaction(db, actor, work, capability_options=READ_CAPABILITIES)
    except (ValueError, KeyError, TypeError, ArithmeticError, AttributeError, IndexError):
        fail()
    except DirectoryCryptoError:
        raise inv.PRError("Encrypted consumption evidence is unavailable. No partial result is shown.",
                          503, "inventory_consumption_unavailable") from None


def filter_options(db, actor, *, allergen="", allergen_id=None, category="", from_date=None, to_date=None):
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
        if allergen_id is not None and row["allergenId"] != str(allergen_id):
            return False
        if allergen_needle and not any(
            allergen_needle in str(v).casefold()
            for v in (row["allergenName"], row["allergenId"])
            if v is not None
        ):
            return False
        return True

    def work(_, _receipt_crypto):
        rows, _ = _collect_filtered(db, from_date=from_date, to_date=to_date)
        suborders: set[str] = set()
        allergens: dict[str, set[str]] = {}
        categories: dict[str, set[str]] = {}
        batches: dict[str, str] = {}
        locations: dict[str, set[str]] = {}
        for r in rows:
            if r["suborder"]:
                suborders.add(r["suborder"])
            cat_key = r.get("categoryId") or r.get("categoryName")
            cat_name = r.get("categoryName")
            if cat_key and cat_name:
                categories.setdefault(cat_key, set()).add(cat_name)
            if r["allergenId"] and matches_category(r):
                allergens.setdefault(r["allergenId"], set()).add(r["allergenName"])
            if matches_allergen(r):
                if r["batchNo"]:
                    batches[r["batchNo"]] = r["batchNo"]
                elif r["lotId"]:
                    batches.setdefault(r["lotId"], f"Lot {r['lotId'][:8]} (no batch)")
            loc_key = r["locationId"] or r["locationName"]
            if loc_key:
                locations.setdefault(loc_key, set()).add(r["locationName"])
        return OrderConsumptionFilters(
            suborders=[dict(value=s, label=s) for s in sorted(suborders, key=str.casefold)],
            allergens=sorted(
                [dict(value=k, label=" / ".join(sorted(v, key=str.casefold))) for k, v in allergens.items()],
                key=lambda o: o["label"].casefold(),
            ),
            categories=sorted(
                [dict(value=k, label=" / ".join(sorted(v, key=str.casefold))) for k, v in categories.items()],
                key=lambda o: o["label"].casefold(),
            ),
            batches=sorted(
                [dict(value=k, label=v) for k, v in batches.items()],
                key=lambda o: o["label"].casefold(),
            ),
            locations=sorted(
                [dict(value=k, label=" / ".join(sorted(v, key=str.casefold))) for k, v in locations.items()],
                key=lambda o: o["label"].casefold(),
            ),
        ).model_dump(mode="json")

    try:
        return receipts.transaction(db, actor, work, capability_options=READ_CAPABILITIES)
    except (ValueError, KeyError, TypeError, ArithmeticError, AttributeError, IndexError):
        fail()
    except DirectoryCryptoError:
        raise inv.PRError("Encrypted consumption evidence is unavailable. No partial result is shown.",
                          503, "inventory_consumption_unavailable") from None


@present_export
def export_xlsx(db, actor, *, query="", suborder="", allergen="", allergen_id=None,
                category="", batch="", location="", from_date=None, to_date=None):
    if from_date and to_date and from_date > to_date:
        raise inv.PRError("From date must be on or before To date.", 422, "inventory_period")

    def work(_, _receipt_crypto):
        rows, _ = _collect_filtered(
            db, query=query, suborder=suborder, allergen=allergen, allergen_id=allergen_id,
            category=category, batch=batch, location=location, from_date=from_date, to_date=to_date,
        )
        table = [
            [
                str(index),
                r["consumedAt"].isoformat(),
                "Manual" if r["source"] == "manual" else "Order approval",
                r["orderNumber"] or ("—" if r["source"] == "manual" else "Unavailable"),
                r["suborder"] or ("—" if r["source"] == "manual" else "Unavailable"),
                r["allergenName"],
                r["allergenId"],
                r["batchNo"] or "",
                r["lotId"],
                r["locationName"],
                r["quantity"],
                r["unit"],
                r["reason"] or "",
            ]
            for index, r in enumerate(rows, 1)
        ]
        return build_uniform_xlsx("Consumption", EXPORT_HEADERS, table)

    try:
        return receipts.transaction(db, actor, work, capability=("stock_status", "consumption"))
    except (ValueError, KeyError, TypeError, ArithmeticError, AttributeError, IndexError):
        fail()
    except DirectoryCryptoError:
        raise inv.PRError("Encrypted consumption evidence is unavailable. No partial result is shown.",
                          503, "inventory_consumption_unavailable") from None
