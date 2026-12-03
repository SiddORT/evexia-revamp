"""Saved bottle display inputs only. No formulation, master lookup or date inference."""
import re
from decimal import Decimal, InvalidOperation, localcontext

RENDERER = "allergone-three-vials-vertical-864x1296-v3"
QUANTITY = re.compile(r"^\d{1,6}(?:\.\d{1,6})?$")


def inputs(row, saved, _details=None):
    cards, historical = [], {}
    canonical = saved.get("pricingBasis") == "suborder_mrp_v1"
    for group in saved.get("groups", []):
        if canonical:
            card = {"id": group.get("id"), "allergens": []}
            cards.append(card)
        for item in group.get("items", []):
            identity = group.get("id") if canonical else item.get("suborderId")
            # Canonical duplicate group identities are deliberately retained as
            # duplicate cards and rejected below, not silently merged.
            if not canonical:
                if identity not in historical:
                    historical[identity] = {"id": identity, "allergens": []}
                    cards.append(historical[identity])
                card = historical[identity]
            card["allergens"].append({
                "id": item.get("allergenId"),
                "name": (item.get("allergen") or {}).get("name"),
                "extract": item.get("extract"),
            })
    for card in cards:
        try:
            values = [item["extract"] for item in card["allergens"]]
            if not values or any(not isinstance(value, str) or not QUANTITY.fullmatch(value) for value in values):
                raise ValueError()
            with localcontext() as context:
                context.prec = 40
                if any(Decimal(value) <= 0 for value in values):
                    raise ValueError()
                card["extractMl"] = format(sum((Decimal(value) for value in values), Decimal(0)), "f")
        except (ValueError, InvalidOperation):
            card["extractMl"] = None
    return {
        "renderer": RENDERER, "orderId": str(row.id), "number": row.number,
        "batch": (saved.get("orderBatch") or {}).get("number"),
        # The saved placement batch has no finished manufacture/expiry facts.
        # They are optional blank reference fields, not order-date/raw-stock calculations.
        "manufactured": "", "expires": "", "cards": cards,
    }


def preparation_error(data):
    if data.get("renderer") != RENDERER:
        return "The saved bottle renderer revision is unsupported. Retry preparation."
    if not isinstance(data.get("number"), str) or not data["number"].strip():
        return "Saved order number is missing."
    if not isinstance(data.get("batch"), str) or not data["batch"].strip():
        return "Saved order batch number is missing; no batch was inferred."
    cards = data.get("cards")
    if not cards:
        return "No saved suborders are available."
    ids = [card["id"] for card in cards]
    if any(not isinstance(identity, str) or not identity for identity in ids) or len(set(ids)) != len(ids):
        return "Saved suborder identities are missing or duplicated."
    for card in cards:
        if not card["extractMl"]:
            return "Every saved allergen needs a positive exact extract quantity in ml; none was inferred."
        if not card["allergens"] or any(
            not item["id"] or not isinstance(item["name"], str) or not item["name"].strip()
            for item in card["allergens"]
        ):
            return "A saved suborder is missing allergen identity or name evidence."
    return None
