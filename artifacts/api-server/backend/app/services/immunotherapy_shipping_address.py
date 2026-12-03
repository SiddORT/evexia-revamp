"""Canonical shipping evidence, independent of browser samples and directories."""

TEMPLATE = "evexia-shipping-address-reference-v1"
RENDERER = TEMPLATE + ":retained-v1"
COMPANY_FIELDS = ("company_name", "address")
ADDRESS_FIELDS = ("line1", "line2", "landmark", "city", "state", "pincode", "country")


def inputs(row, saved, details):
    # Do not fall back to patient/doctor master data or even the other saved
    # person snapshot: recipient is the order's explicit shipping snapshot.
    recipient = saved.get("recipient")
    recipient = recipient if isinstance(recipient, dict) else {}
    address = recipient.get("address")
    if isinstance(address, dict):
        address = {key: ("" if address.get(key) is None and key in ("line2", "landmark")
                         else address.get(key, "")) for key in ADDRESS_FIELDS}
    company = details or {}
    return {
        "renderer": RENDERER, "template": TEMPLATE, "orderId": str(row.id),
        "number": row.number, "selection": saved.get("shipping"),
        "recipient": {
            "id": recipient.get("id"), "name": recipient.get("name"),
            "address": address,
            "phone": recipient.get("phone") if recipient.get("phone") is not None else "",
        },
        "recipientId": saved.get("patientId") if saved.get("shipping") == "patient" else saved.get("doctorId"),
        "company": {key: company.get(key, "") for key in (*COMPANY_FIELDS, "_error")},
        # No authoritative shipping-check record currently exists. Approval
        # evidence is not checking evidence and must never populate these.
        "checking": {"name": "", "contact": "", "signature": ""},
    }


def preparation_error(data):
    if data.get("renderer") != RENDERER or data.get("template") != TEMPLATE:
        return "The saved shipping renderer is unsupported. Retry shipping-address preparation."
    if data.get("selection") not in ("patient", "doctor"):
        return "Saved Patient-versus-Doctor shipping selection is missing. Review the saved order."
    recipient = data.get("recipient") or {}
    if not recipient.get("id") or recipient["id"] != data.get("recipientId"):
        return "Saved shipping recipient identity does not match the saved selection. Review the order snapshot."
    for value, label in ((data.get("number"), "order number"), (recipient.get("name"), "shipping recipient name")):
        if not isinstance(value, str) or not value.strip():
            return f"Saved {label} is missing. Review the saved order before retrying."
    address = recipient.get("address")
    if not isinstance(address, dict):
        return "Saved shipping address is missing or unsupported. Review the saved order; no directory address was substituted."
    for key in ("line1", "city", "state", "pincode", "country"):
        if not isinstance(address.get(key), str) or not address[key].strip():
            return f"Saved shipping address '{key}' is missing. Review the saved order before retrying."
    if any(not isinstance(address.get(key, ""), str) for key in ADDRESS_FIELDS):
        return "A saved shipping address field is unsupported. Review the saved order."
    if not isinstance(recipient.get("phone", ""), str):
        return "Saved recipient contact is unsupported. Review the saved order."
    company = data.get("company") or {}
    if company.get("_error"):
        return "Saved Invoice Details could not be decrypted. Restore their configured keys, then retry shipping preparation."
    for key in COMPANY_FIELDS:
        if not isinstance(company.get(key), str) or not company[key].strip():
            return f"Save '{key.replace('_', ' ')}' in Settings Invoice Details, then retry shipping preparation."
    return None
