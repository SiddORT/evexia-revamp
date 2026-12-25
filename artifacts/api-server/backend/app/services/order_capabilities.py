"""Auxiliary staff order permissions do not change MR or object ownership rules."""
from app.services.capability_policy import allowed


def attachment_changes(actor, resource, identities, previous):
    if actor.staff is None:
        return
    retained = {item["id"] for item in previous.get("attachments", [])} if previous else set()
    if {str(identity) for identity in identities} - retained and not allowed(actor, resource, "upload_attachment"):
        from app.services.immunotherapy import ImmError
        raise ImmError("Upload Prescription / Attachment permission is required.", 403, "access_denied")


def public_result(actor, resource, value):
    """Retain opaque saved IDs for edits without disclosing protected filenames."""
    # Shipment reports have their own singleton-only projection. Internal source
    # projects retain these fields for ordinary-edit preservation, not transport.
    from app.services.capability_policy import is_super_admin
    def without_fulfillment(child):
        if isinstance(child, list):
            return [without_fulfillment(item) for item in child]
        if isinstance(child, dict):
            if "cancellation" in child and isinstance(child["cancellation"], dict):
                child = {**child, "cancellation": {key: item for key, item in child["cancellation"].items()
                    if key in {"actorId", "at", "disposition", "version", "financialClearance", "inventoryChanged"}}}
            return {key: without_fulfillment(item) for key, item in child.items()
                    if key not in {"shipment", "shipmentHistory", "finishedPreparation", "finishedReturn", "finishedReuse", "finishedFormulationBasis", "businessRevisions"}
                    and (key not in {"actualCost", "actualValue", "sources"} or is_super_admin(actor))}
        return child
    value = without_fulfillment(value)
    from app.services.order_corrections import can_edit
    def editability(child):
        if isinstance(child, list):
            return [editability(item) for item in child]
        if isinstance(child, dict):
            result = {key: editability(item) for key, item in child.items()}
            if {"id", "number", "version", "status"}.issubset(result):
                result["adminEditable"] = actor.role != "mr" and can_edit(actor, resource, child)
                if resource == "kits":
                    result["parkingEditable"] = can_edit(actor, "kits", child, parking=True)
            return result
        return child
    value = editability(value)
    if resource == "immunotherapy" and actor.role == "mr":
        hidden_keys = {
            "pricingEvidence", "materialConsumption", "financialBreakdown",
            "historicalGroups", "historicalTotalMinor", "historicalPricingBasis",
            "orderValueHistory", "priceQuote", "proposedBalance", "resultingOutstanding",
        }
        def redact_mr_group(group):
            if not isinstance(group, dict):
                return group
            cleaned = {k: v for k, v in group.items() if k != "mrp"}
            if isinstance(cleaned.get("items"), list):
                cleaned["items"] = [
                    {ik: iv for ik, iv in item.items() if ik not in {"extract", "dilution", "rate", "clinicalAssignment"}}
                    if isinstance(item, dict) else item
                    for item in cleaned["items"]
                ]
            return cleaned
        def redact_mr_it(child):
            if isinstance(child, list):
                return [redact_mr_it(item) for item in child]
            if isinstance(child, dict):
                result = {key: redact_mr_it(item) for key, item in child.items() if key not in hidden_keys}
                if "totalMinor" in result:
                    result["totalMinor"] = None
                if isinstance(result.get("groups"), list):
                    result["groups"] = [redact_mr_group(group) for group in result["groups"]]
                return result
            return child
        value = redact_mr_it(value)
    if resource == "kits":
        from app.services.capability_policy import is_super_admin
        if not is_super_admin(actor):
            # Includes MR and all import-review previous/order envelopes.
            def redact(child):
                if isinstance(child, list):
                    return [redact(item) for item in child]
                if isinstance(child, dict):
                    hidden = {"gstEvidence", "financialContribution", "financialHistory"}
                    # An approver reviews the saved prices it decides on.
                    if not allowed(actor, "kits", ("edit", "decide")):
                        hidden.update({"pricing", "poNumber"})
                    if not allowed(actor, "custom", "kits_parking"):
                        hidden.add("businessParking")
                    return {key: redact(item) for key, item in child.items() if key not in hidden}
                return child
            value = redact(value)
    if actor.staff is None or allowed(actor, resource, "read_attachment"):
        return value
    if isinstance(value, list):
        return [public_result(actor, resource, item) for item in value]
    if isinstance(value, dict):
        return {key: ([{"id": item["id"], "name": "Private attachment", "restricted": True}
                       for item in child] if key == "attachments" and isinstance(child, list)
                      else public_result(actor, resource, child))
                for key, child in value.items()}
    return value
