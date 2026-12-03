"""Versioned saved-order evidence; Settings samples never enter this model."""
from datetime import date
from app.services.immunotherapy_box_labels import inputs as box_inputs, DOSES, COMPANY_FIELDS

TEMPLATE = "evexia-abroad-letter-reference-v1"
RENDERER = TEMPLATE + ":retained-a4-v1"
CONFIRMATION = ("This is to confirm that this Box contains vaccines (protein extract) for specific "
                "allergen for which patient is allergic to, and the duration of the vaccines is 18 to 24 months.")
REGISTRATION = "CIN: U24233MH2015PTC269536"


def inputs(row, saved, details):
    data = box_inputs(row, saved, details)
    data.update(version=1, template=TEMPLATE, renderer=RENDERER,
                confirmation=CONFIRMATION, registration=REGISTRATION)
    data["people"] = {
        kind: {"orderId": str(getattr(row, f"{kind}_id")),
               "savedId": saved.get(f"{kind}Id"),
               "snapshotId": (saved.get(kind) or {}).get("id")}
        for kind in ("patient", "doctor")
    }
    for card in data["cards"]:
        dose = card.get("dosage")
        card["doseMeaning"] = DOSES.get(dose) if isinstance(dose, str) else None
    # Canonical SUB dosage is authoritative; conflicting saved child evidence
    # must not disappear behind a parent-level default.
    if saved.get("pricingBasis") == "suborder_mrp_v1":
        for card, group in zip(data["cards"], saved.get("groups", [])):
            if any(item.get("dosage", card["dosage"]) != card["dosage"]
                   for item in group.get("items", [])):
                card["dosageConflict"] = True
    return data


def preparation_error(data):
    if (data.get("version") != 1 or data.get("renderer") != RENDERER
            or data.get("template") != TEMPLATE or data.get("confirmation") != CONFIRMATION
            or data.get("registration") != REGISTRATION):
        return "Saved Abroad letter inputs use an unsupported version. Retry letter preparation."
    company = data.get("company") or {}
    if company.get("_error"):
        return "Saved Invoice Details cannot be decrypted. Restore their keys, then retry the Abroad letter."
    for key in COMPANY_FIELDS:
        if not isinstance(company.get(key), str) or not company[key].strip():
            return f"Save '{key.replace('_', ' ')}' in Settings Invoice Details, then retry the Abroad letter."
    for key in ("number", "patient", "doctor", "date"):
        if not isinstance(data.get(key), str) or not data[key].strip():
            return f"Saved {key} is missing. Review the order snapshot before retrying the Abroad letter."
    for kind in ("patient", "doctor"):
        evidence = (data.get("people") or {}).get(kind) or {}
        if (not evidence.get("savedId") or evidence["savedId"] != evidence.get("orderId")
                or evidence["savedId"] != evidence.get("snapshotId")):
            return f"Saved {kind} identity conflicts with the order snapshot. Review its saved evidence; no directory value was substituted."
    try:
        date.fromisoformat(data["date"])
    except ValueError:
        return "Saved order date is unsupported. No dispatch date was inferred."
    cards = data.get("cards")
    if not isinstance(cards, list) or not cards:
        return "No saved SUB membership is available for the Abroad letter."
    ids = [card.get("id") for card in cards]
    if any(not isinstance(value, str) or not value.strip() for value in ids) or len(set(ids)) != len(ids):
        return "Saved SUB identities are missing or duplicated. Review the order snapshot."
    for card in cards:
        if card.get("dosageConflict"):
            return "A saved SUB has conflicting doses. Resolve its saved evidence before retrying the Abroad letter."
        if not isinstance(card.get("dosage"), str) or card["dosage"] not in DOSES:
            return "A saved SUB dose has no supported meaning (PD, DD or B1–B8). Review its saved evidence."
        if card.get("doseMeaning") != DOSES[card["dosage"]]:
            return "A saved SUB dose meaning is unsupported. Retry Abroad letter preparation from saved evidence."
        allergens = card.get("allergens")
        if not allergens or any(not item.get("id") or not isinstance(item.get("name"), str)
                                or not item["name"].strip() for item in allergens):
            return "A saved SUB is missing allergen identity or name evidence. No current master was substituted."
        if len({item["id"] for item in allergens}) != len(allergens):
            return "A saved SUB contains duplicate allergen identities. Review its saved membership."
    return None
