"""MR category/Mix placement and MR edit regrouping. Historical compositions are never inferred."""
from copy import deepcopy
import re

POLICY = "mr_category_mix_v1"
SUB_ID_RE = re.compile(r"^(?:SUB(?:[0-9]{3,12}|-[0-9]{6,12})|IT-[0-9]{6,}[A-Z]+)$")


def governed(previous):
    return bool(previous and (previous.get("pricingPolicy") == "configured_combination_mrp_v1"
                             or any(g.get("compositionPolicy") == POLICY for g in previous["groups"])))


def metadata(row):
    return {"categoryId": str(row.category_id), "mix": row.mix}


def placement(groups, masters, error):
    """Ignore incoming group identities/eligibility; build real canonical headers."""
    result, batches = [], {}
    for source in groups:
        for raw in source["items"]:
            if any(raw.get(field) is not None for field in ("suborderId", "rate")):
                raise error("New selections cannot supply SUB identities or historical rates.", 422, "imm_suborder")
            item = deepcopy(raw)
            item.pop("rate", None)
            item.pop("suborderId", None)
            item["groupingBasis"] = metadata(masters[item["allergenId"]])
            basis = item["groupingBasis"]
            group = batches.get(basis["categoryId"]) if basis["mix"] else None
            # Preserve distinct occurrences without creating duplicate child keys.
            if not group or len(group["items"]) == 3 or any(i["allergenId"] == item["allergenId"] for i in group["items"]):
                group = {"id": f"placement-{len(result) + 1}", "mrp": None, "items": [],
                         "compositionPolicy": POLICY}
                result.append(group)
                if basis["mix"]:
                    batches[basis["categoryId"]] = group
            group["items"].append(item)
            # Clients may price the exact planned header, never an arbitrary
            # selection container that the server subsequently splits/merges.
            if source.get("mrp") is not None:
                if {i["allergenId"] for i in source["items"]} != {i["allergenId"] for i in group["items"]}:
                    continue
                group["mrp"] = source["mrp"]
    for source in groups:
        if source.get("mrp") is not None and not any(
            [i["allergenId"] for i in source["items"]] == [i["allergenId"] for i in g["items"]]
            for g in result
        ):
            raise error("Review the category/Mix grouping before entering a total SUB MRP.", 409, "imm_grouping")
    return result


def retain_basis(groups, previous, masters, error):
    """Edits keep header membership/IDs; validate, never merge or rebalance."""
    if not governed(previous):
        return
    old = {g["id"]: g for g in previous["groups"]}
    for group in groups:
        saved = old.get(group["id"])
        if not saved or (saved.get("compositionPolicy") != POLICY
                         and previous.get("pricingPolicy") != "configured_combination_mrp_v1"):
            raise error("Retain saved grouped SUB identities.", 409, "imm_suborder")
        if saved.get("compositionPolicy") == POLICY:
            group["compositionPolicy"] = POLICY
        old_items = {i["allergenId"]: i for i in saved["items"]}
        for item in group["items"]:
            retained = old_items.get(item["allergenId"])
            item["groupingBasis"] = (deepcopy(retained["groupingBasis"]) if retained
                                     else metadata(masters[item["allergenId"]]))
        validate(group, error)


def regroup_mr_edit(groups, previous, masters, error):
    """Regroup MR edits of Confirmed suborder-MRP orders into category/Mix batches of three.

    Retains existing server-issued SUB IDs where applicable and leaves newly formed
    suborders with placeholder IDs for sequential issuance without recycling.
    """
    saved_queues = {}
    for prev_g in previous["groups"]:
        for prev_item in prev_g["items"]:
            saved_basis = prev_item.get("groupingBasis")
            if (isinstance(saved_basis, dict) and saved_basis.get("categoryId")
                    and type(saved_basis.get("mix")) is bool):
                saved_queues.setdefault(prev_item["allergenId"], []).append(prev_item)

    result, batches = [], {}
    for source in groups:
        for raw in source["items"]:
            if any(raw.get(field) is not None for field in ("suborderId", "rate")):
                raise error("Suborder children have no separate SUB number or price.", 422, "imm_suborder")
            item = deepcopy(raw)
            item.pop("rate", None)
            item.pop("suborderId", None)
            aid = item["allergenId"]
            prev_queue = saved_queues.get(aid)
            saved_item = prev_queue.pop(0) if prev_queue else None
            saved_basis = saved_item.get("groupingBasis") if saved_item else None
            if (isinstance(saved_basis, dict) and saved_basis.get("categoryId")
                    and type(saved_basis.get("mix")) is bool):
                item["groupingBasis"] = deepcopy(saved_basis)
            else:
                item["groupingBasis"] = metadata(masters[aid])
            basis = item["groupingBasis"]
            group = batches.get(basis["categoryId"]) if basis["mix"] else None
            if not group or len(group["items"]) == 3 or any(i["allergenId"] == aid for i in group["items"]):
                group = {"id": f"placement-{len(result) + 1}", "mrp": None, "items": [],
                         "compositionPolicy": POLICY}
                result.append(group)
                if basis["mix"]:
                    batches[basis["categoryId"]] = group
            group["items"].append(item)

    prev_groups = [g for g in previous["groups"] if SUB_ID_RE.fullmatch(g.get("id", ""))]
    claimed = set()
    matched = {}

    for idx, group in enumerate(result):
        aids = [i["allergenId"] for i in group["items"]]
        for prev_g in prev_groups:
            if prev_g["id"] in claimed:
                continue
            if [i["allergenId"] for i in prev_g["items"]] == aids:
                matched[idx] = prev_g
                claimed.add(prev_g["id"])
                break

    for idx, group in enumerate(result):
        if idx in matched:
            continue
        aid_set = {i["allergenId"] for i in group["items"]}
        for prev_g in prev_groups:
            if prev_g["id"] in claimed:
                continue
            if {i["allergenId"] for i in prev_g["items"]} == aid_set:
                matched[idx] = prev_g
                claimed.add(prev_g["id"])
                break

    for idx, group in enumerate(result):
        if idx in matched:
            continue
        aid_set = {i["allergenId"] for i in group["items"]}
        best, best_overlap = None, 0
        for prev_g in prev_groups:
            if prev_g["id"] in claimed:
                continue
            overlap = len(aid_set & {i["allergenId"] for i in prev_g["items"]})
            if overlap > best_overlap:
                best_overlap = overlap
                best = prev_g
        if best is not None:
            matched[idx] = best
            claimed.add(best["id"])

    for idx, group in enumerate(result):
        prev_g = matched.get(idx)
        if prev_g is None:
            continue
        group["id"] = prev_g["id"]
        group["mrp"] = prev_g.get("mrp")
        old_items = {i["allergenId"]: i for i in prev_g["items"]}
        for item in group["items"]:
            old_item = old_items.get(item["allergenId"])
            if old_item:
                item["extract"] = old_item.get("extract")
                item["dilution"] = old_item.get("dilution")
                if old_item.get("clinicalAssignment"):
                    item["clinicalAssignment"] = deepcopy(old_item["clinicalAssignment"])

    return result


def validate(group, error):
    bases = [i.get("groupingBasis") for i in group["items"]]
    if (not 1 <= len(bases) <= 3 or any(
        not isinstance(b, dict) or not b.get("categoryId") or type(b.get("mix")) is not bool for b in bases
    ) or (len(bases) > 1 and (not all(b["mix"] for b in bases)
                            or len({b["categoryId"] for b in bases}) != 1))):
        raise error("A grouped SUB allows up to three Mix allergens from one category; No Mix must remain alone.", 422, "imm_grouping")
