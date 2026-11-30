"""Server-owned effective evidence; configured sources are never edited in place."""
from copy import deepcopy
from decimal import Decimal
import uuid

from app.services.immunotherapy import ImmError

POLICY = "order_values_v1"


def values(data):
    return [dict(id=g["id"], mrp=g.get("mrp"), items=[
        dict(allergenId=i["allergenId"], extract=i.get("extract"), dilution=i.get("dilution"))
        for i in g["items"]]) for g in data["groups"]]


def clinical(data):
    from app.services.immunotherapy_material_pricing import basis
    result = deepcopy(basis(data))
    for group in result["groups"]:
        for item in group:
            item.pop("extract", None)
            item.pop("dilution", None)
    return result


def rebuild(data, previous):
    """Same clinical basis: no dependency on today's Settings or tariff tables."""
    from app.services.immunotherapy_material_pricing import basis
    evidence = deepcopy(previous["pricingEvidence"])
    source = deepcopy(evidence.get("sourceEvidence") or previous["pricingEvidence"])
    for group, saved_group, priced in zip(data["groups"], previous["groups"], evidence["groups"]):
        if group.get("mrp") is None or any(
            i.get(f) is None for i in group["items"] for f in ("extract", "dilution")
        ):
            raise ImmError("Enter a total SUB MRP and independent Extract and Dilution ml for every child. Blank is not zero.",
                           422, "imm_order_values_missing")
        old_amount = priced["amount"]
        priced.setdefault("standardAmount", old_amount)
        if old_amount != group["mrp"]:
            priced["mrpSource"] = "manual"
        priced["amount"] = group["mrp"]
        if previous["pricingPolicy"] != "configured_combination_mrp_v1":
            priced["tariff"] = None  # Original historical formula stays in sourceEvidence.
        saved_items = {i["allergenId"]: i for i in saved_group["items"]}
        sources = {i["allergenId"]: i for i in priced.get("quantitySources", [])}
        priced["quantitySources"] = [dict(allergenId=i["allergenId"], **{
            f: "manual" if i[f] != saved_items[i["allergenId"]].get(f)
            else sources.get(i["allergenId"], {}).get(f, "historical") for f in ("extract", "dilution")
        }) for i in group["items"]]
        for item, component in zip(group["items"], priced["components"][:-1]):
            component["quantityMl"] = item["extract"]
        priced["components"][-1]["quantityMl"] = format(sum(
            (Decimal(i["dilution"]) for i in group["items"]), Decimal(0)), ".2f")
    # Keep the historical monetary policy in sourceEvidence only. Effective ml
    # are inventory requirements, not a recomputed INR/ml monetary formula.
    from app.services.combination_order_pricing import POLICY as PRICE_POLICY
    evidence.update(policy=PRICE_POLICY, effectivePolicy=POLICY, sourceEvidence=source,
                    basis=basis(data), totalMinor=data["totalMinor"])
    data.update(pricingPolicy=PRICE_POLICY, pricingEvidence=evidence,
                pricingNeedsReview=False, materialConsumption=None)


def record(data, previous, actor_id):
    """Called only after token verification, inside the encrypted order write."""
    from app.core.security import utcnow
    evidence = data.get("pricingEvidence") or {}
    if evidence.get("effectivePolicy") != POLICY:
        return
    before, after = values(previous) if previous else None, values(data)
    if before != after or (previous and data["pricingEvidence"] != previous.get("pricingEvidence")):
        history = deepcopy((previous or {}).get("orderValueHistory", []))
        history.append(dict(actorId=str(actor_id), recordedAt=utcnow().isoformat(),
                            before=before, after=after))
        data["orderValueHistory"] = history
    elif previous:
        data["orderValueHistory"] = deepcopy(previous.get("orderValueHistory", []))


def validate(data):
    """Validate saved effective amounts/stock, never require equality to defaults."""
    from app.services.immunotherapy_material_pricing import basis
    from app.schemas.immunotherapy import ImmBottle
    from app.schemas.rates import rate
    from datetime import date
    evidence = data["pricingEvidence"]
    date.fromisoformat(evidence["orderDate"])
    if (evidence["effectivePolicy"] != POLICY or evidence["policy"] != data["pricingPolicy"]
            or evidence["basis"] != basis(data)
            or evidence["totalMinor"] != data["totalMinor"]
            or len(evidence["groups"]) != len(data["groups"])):
        raise ValueError("Saved effective evidence differs")
    dilution_id, total = None, 0
    for group, priced in zip(data["groups"], evidence["groups"]):
        from app.services.immunotherapy_grouping import validate as validate_group
        validate_group(group, ImmError)
        ImmBottle.model_validate(dict(id=group["id"], mrp=group["mrp"], items=[
            {k: i[k] for k in ("allergenId", "result", "extract", "dilution")} for i in group["items"]]))
        if rate(group["mrp"]) != group["mrp"] or priced["amount"] != group["mrp"]:
            raise ValueError("Saved effective MRP differs")
        components = priced["components"]
        if len(components) != len(group["items"]) + 1:
            raise ValueError("Saved effective material count differs")
        for item, component in zip(group["items"], components[:-1]):
            if (component["kind"] != "extract" or component["materialId"] != item["allergenId"]
                    or item["extract"] is None or item["dilution"] is None
                    or Decimal(component["quantityMl"]) != Decimal(item["extract"])):
                raise ValueError("Saved effective Extract differs")
        dilution = components[-1]
        uuid.UUID(dilution["materialId"])
        if (dilution["kind"] != "dilution" or dilution["materialId"] in {i["allergenId"] for i in group["items"]}
                or (dilution_id is not None and dilution_id != dilution["materialId"])
                or Decimal(dilution["quantityMl"]) != sum((Decimal(i["dilution"]) for i in group["items"]), Decimal(0))):
            raise ValueError("Saved effective Dilution differs")
        dilution_id = dilution["materialId"]
        total += int(Decimal(group["mrp"]) * 100)
    if total != data["totalMinor"] or not 0 <= total <= 10000000000:
        raise ValueError("Saved effective total differs")
