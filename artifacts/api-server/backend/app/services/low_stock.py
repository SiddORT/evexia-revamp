"""One complete, bounded usable-inventory projection for screen and digest."""
from decimal import Decimal, InvalidOperation
from sqlalchemy import select
from app.core.security import utcnow
from app.db.allergen_models import AllergenProduct
from app.db.product_models import ComboProduct
from app.services import inventory as inv

COMBO_UNIT = "whole combos"
COMBO_CATEGORY = "Assembled combos"
ITEM_KINDS = frozenset({"all", "allergen", "combo"})


def snapshot(db, crypto):
    inv.lock(db)
    eligible_allergens = {str(p.id) for p in inv.bounded(db, select(AllergenProduct).where(
        AllergenProduct.deleted_at.is_(None), AllergenProduct.status == "active").order_by(
            AllergenProduct.id).with_for_update(read=True))}
    eligible_combos = {str(p.id) for p in inv.bounded(db, select(ComboProduct).where(
        ComboProduct.deleted_at.is_(None), ComboProduct.status == "active").order_by(
            ComboProduct.id).with_for_update(read=True))}
    data = inv.stock_snapshot(db, crypto, dict(snapshot=True, offset=0, limit=100))
    if not data["coverage"]["complete"] or data.get("snapshot") is None:
        raise inv.PRError("Complete usable inventory is unavailable. No zero quantities or empty alert result can be inferred.",
                          503, "low_stock_unavailable")
    # Same allergen eligibility as PO's products references/locked_reference,
    # including the stable bound Dilution material, plus active non-deleted
    # assembled combos at zero usable stock. In-house reserve rows and inactive
    # or soft-deleted records remain excluded.
    rows = []
    for row in data["snapshot"]:
        kind = row["itemKind"]
        if kind == "allergen":
            if row["productId"] not in eligible_allergens:
                continue
            expected_unit = inv.ALLERGEN_UNIT
        elif kind == "combo":
            if row["productId"] not in eligible_combos:
                continue
            expected_unit = COMBO_UNIT
        else:
            continue
        try:
            amount = Decimal(row["quantity"])
            threshold = Decimal(row["thresholdLimit"]) if kind == "allergen" and row["thresholdLimit"] is not None else None
            if not amount.is_finite() or (threshold is not None and (not threshold.is_finite() or threshold < 0)):
                raise ValueError()
            if kind == "combo" and row["thresholdLimit"] is not None:
                raise ValueError()
            # Allergen lots normalize legacy procurement quantity units to ml;
            # combo lots use whole combos. Reject unknown or mixed units.
            units = {inv.normalize_unit(lot["unit"], default=expected_unit) for lot in row["lots"]}
            if any(u != expected_unit for u in units):
                raise ValueError()
            if inv.normalize_unit(row["unit"], default=expected_unit) != expected_unit:
                raise ValueError()
            unit = expected_unit
        except (InvalidOperation, ValueError, KeyError):
            raise inv.PRError("A material's usable inventory cannot be represented completely. Ask an administrator to review inventory.",
                              503, "low_stock_unrepresentable") from None
        zero = amount <= 0
        low = kind == "allergen" and threshold is not None and amount <= threshold
        if zero or low:
            rows.append(dict(
                itemKind=kind,
                productId=row["productId"],
                name=row["name"],
                category=COMBO_CATEGORY if kind == "combo" else row["category"],
                quantity=row["quantity"],
                unit=unit,
                thresholdLimit=row["thresholdLimit"] if kind == "allergen" else None,
                reason="Zero usable stock; at or below threshold" if zero and low else
                       "Zero usable stock" if zero else "At or below threshold",
            ))
    rows.sort(key=lambda row: (row["name"].casefold(), row["productId"]))
    categories = sorted({row["category"] for row in rows if row["category"]}, key=str.casefold)
    return dict(items=rows, categories=categories, total=len(rows), asOf=utcnow().isoformat())


def listing(db, actor, query="", item_kind="all", category="", offset=0, limit=25):
    if item_kind not in ITEM_KINDS:
        raise inv.PRError("Choose a valid item type.", 422, "low_stock_filter")

    def work(_, crypto):
        data = snapshot(db, crypto)
        term = query.strip().casefold()
        selected_category = category.strip().casefold()
        rows = [
            r for r in data["items"]
            if (item_kind == "all" or r["itemKind"] == item_kind)
            and (not selected_category or r["category"].casefold() == selected_category)
            and (not term or term in " ".join((r["name"], r["category"], r["productId"])).casefold())
        ]
        return {**data, "items": rows[offset:offset + limit], "filtered": len(rows), "offset": offset, "limit": limit}
    return inv.transaction(db, actor, work, capability=("low_stock", None))
