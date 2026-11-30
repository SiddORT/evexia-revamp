"""Exact attribution within saved allocations; never selects or posts stock."""
import uuid
from collections import defaultdict
from decimal import Decimal

PORTION_POLICY = "saved_suborder_allocation_portions_v1"
MAX_PARTS = 20000


def amount(value):
    """Retain historical precision; operational formatting happens at the edge."""
    if not isinstance(value, (str, Decimal)):
        raise ValueError("Quantity must be exact")
    result = Decimal(value)
    if not result.is_finite() or result < 0 or result > Decimal("1000000000"):
        raise ValueError("Invalid consumption quantity")
    return result


def requirements(snapshot, excluded=()):
    from app.services.immunotherapy_material_pricing import validate_saved
    validate_saved(snapshot)
    if snapshot.get("pricingBasis") != "suborder_mrp_v1":
        raise ValueError("No saved suborder headers")
    groups = snapshot["groups"]
    priced = snapshot["pricingEvidence"]["groups"]
    if len(groups) != len(priced) or not groups or len(groups) > 1000:
        raise ValueError("Invalid saved group scope")
    result, seen, count = defaultdict(dict), set(), 0
    for group, evidence in zip(groups, priced):
        sid = group["id"]
        if not isinstance(sid, str) or not sid or len(sid) > 100 or sid in seen:
            raise ValueError("Invalid saved suborder identity")
        seen.add(sid)
        if sid in excluded:
            continue
        for component in evidence["components"]:
            count += 1
            if count > MAX_PARTS:
                raise ValueError("Requirement scope exceeded")
            identity = str(uuid.UUID(component["materialId"]))
            ml = amount(component["quantityMl"])
            result[identity][sid] = result[identity].get(sid, Decimal(0)) + ml
    return dict(result)


def split(snapshot, allocations, excluded=()):
    """Assign each existing planner allocation in order to saved group needs.

    This changes neither the planner's amounts nor its order. Shared Dilution
    and repeated Extract materials use a single remaining-need stream each.
    """
    needs = requirements(snapshot, excluded)
    remaining = {mid: dict(groups) for mid, groups in needs.items()}
    portions = []
    for index, allocation in enumerate(allocations):
        mid = str(uuid.UUID(allocation["materialId"]))
        left = amount(allocation["quantityMl"])
        if left <= 0 or mid not in remaining:
            raise ValueError("Unexpected allocation")
        for sid in remaining[mid]:
            used = min(left, remaining[mid][sid])
            if used:
                portions.append(dict(allocationIndex=index, suborderId=sid, quantityMl=format(used, "f")))
                remaining[mid][sid] -= used
                left -= used
            if not left:
                break
        if left or len(portions) > MAX_PARTS:
            raise ValueError("Allocation exceeds saved requirements or scope")
    if any(value for groups in remaining.values() for value in groups.values()):
        raise ValueError("Allocation does not cover saved requirements")
    return dict(policy=PORTION_POLICY, portions=portions)


def attributed(snapshot, consumption):
    """Return per-allocation portions, validating new evidence independently.

    Old shared allocations are deliberately not passed through split().
    """
    uses = consumption.get("finishedUses") or []
    # Only committed reuse evidence can reduce the reporting requirement.
    saved_uses = snapshot.get("finishedReuse") or []
    if uses != saved_uses:
        raise ValueError("Finished reuse evidence differs")
    owners = [u["suborderId"] for u in uses]
    if len(set(owners)) != len(owners) or not set(owners) <= {g["id"] for g in snapshot["groups"]}:
        raise ValueError("Invalid finished reuse ownership")
    needs = requirements(snapshot, owners)
    allocations = consumption["allocations"]
    totals = defaultdict(lambda: Decimal(0))
    for allocation in allocations:
        totals[str(uuid.UUID(allocation["materialId"]))] += amount(allocation["quantityMl"])
    expected = {mid: sum(groups.values(), Decimal(0)) for mid, groups in needs.items()}
    materials = {}
    for material in consumption["materials"]:
        mid = str(uuid.UUID(material["materialId"]))
        if mid in materials:
            raise ValueError("Duplicate saved material total")
        materials[mid] = amount(material["quantityMl"])
    if materials != expected or any(totals[mid] != value for mid, value in expected.items()) or set(totals) - set(expected):
        raise ValueError("Consumption differs from saved requirements")
    evidence = consumption.get("suborderAttribution")
    if evidence is None:
        result = []
        for index, allocation in enumerate(allocations):
            owners = [sid for sid, ml in needs[allocation["materialId"]].items() if ml > 0]
            sid = owners[0] if len(owners) == 1 else None
            result.append((index, sid, amount(allocation["quantityMl"]),
                           "unique_historical" if sid else "unavailable"))
        return result
    if evidence["policy"] != PORTION_POLICY or len(evidence["portions"]) > MAX_PARTS:
        raise ValueError("Unknown or excessive attribution evidence")
    by_allocation, by_group = defaultdict(lambda: Decimal(0)), defaultdict(lambda: Decimal(0))
    result, seen = [], set()
    for portion in evidence["portions"]:
        index, sid = portion["allocationIndex"], portion["suborderId"]
        if type(index) is not int or not 0 <= index < len(allocations) or (index, sid) in seen:
            raise ValueError("Invalid or duplicate allocation portion")
        seen.add((index, sid))
        allocation = allocations[index]
        mid, ml = allocation["materialId"], amount(portion["quantityMl"])
        if sid not in needs[mid] or ml <= 0:
            raise ValueError("Unknown suborder requirement")
        by_allocation[index] += ml
        by_group[(mid, sid)] += ml
        result.append((index, sid, ml, "exact"))
    if any(by_allocation[i] != amount(a["quantityMl"]) for i, a in enumerate(allocations)):
        raise ValueError("Portions differ from actual allocations")
    if any(by_group[(mid, sid)] != ml for mid, groups in needs.items() for sid, ml in groups.items()):
        raise ValueError("Portions differ from saved group requirements")
    return result
