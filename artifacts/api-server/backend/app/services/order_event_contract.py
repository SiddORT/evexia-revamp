"""Stable event names, privacy allowlist and single-pass literal substitution."""
from html import escape
from app.services.email_rendering import TOKEN, DeliveryHTML, RenderedEmail

EVENTS = {
    "order_placed": "Order placed",
    "order_confirmed": "Order confirmed",
    "order_rejected": "Order rejected",
    "order_resubmitted": "Order resubmitted",
    "order_shipped": "Order shipped",
    "order_delivered": "Order delivered",
    "order_returned": "Order returned",
    "order_transaction": "MR transaction recorded",
}
VARIABLES = ("order_number", "order_type", "event_name", "status", "mr_name",
             "timestamp", "transaction_amount", "company_name")
KINDS = {"immunotherapy": "Immunotherapy", "spt": "SPT", "lupin": "Lupin",
         "kits": "Kits & Consumables"}


def variables(event, payload, timestamp, recipient_type=None, recipient_id=None):
    from app.services.immunotherapy_placement_notification import scoped, values
    if scoped(event):
        return values(payload)
    from app.services.notification_catalog import CATALOG, SLOTS, template_key, event_label
    recipient_type = recipient_type or "admin"
    name = ((payload.get("patientNames") or {}).get(str(recipient_id)) if recipient_type == "patient"
            else None) or (payload.get("names") or {}).get(recipient_type)
    known = dict(event_name=event_label(event.event), status=payload.get("status"),
                 timestamp=timestamp.isoformat(), company_name="EVEXIA", recipient_name=name)
    if event.kind in KINDS:
        known.update(order_number=payload["number"], order_type=KINDS[event.kind],
                     mr_name=payload["mrName"], transaction_amount=payload.get("amount"))
    known.update(payload.get("facts") or {})
    # Only this recipient's approved placeholders can ever be substituted.
    allowed = (SLOTS[template_key(event.event, recipient_type)]["variables"]
               if recipient_type in CATALOG[event.event][1] else ())
    return {key: str(known.get(key) or "Not applicable") for key in allowed}


def _title(key):
    if key in EVENTS:
        return EVENTS[key]
    from app.services.notification_catalog import event_label
    return event_label((key or "").split(".")[0])


def substitute(source, values, *, html=False):
    # Do not recursively interpret user facts as authored variables or markup.
    return TOKEN.sub(lambda match: escape(values[match[1]], quote=True) if html else values[match[1]], source)


def render(template, values):
    from app.services.immunotherapy_placement_notification import ASSIGNMENT
    from app.services.email_rendering import validate_template
    placement = template.event_key == ASSIGNMENT
    from app.services.email_presentation import (
        order_content, recorded_time, delivery_presentation, ACCOUNT_TITLES,
    )
    source, text = (template.html, template.text) if placement else order_content(template)
    safe = (validate_template(template.subject, source, text, ASSIGNMENT) if placement
            else "".join(DeliveryHTML(source).output))
    # Email-only copy; SMS/WABA and immutable snapshots retain their contract.
    values = dict(values)
    if not placement and "timestamp" in values:
        values["timestamp"] = recorded_time(values["timestamp"])
    import re
    subject = substitute(template.subject, values)
    if re.search(r"[\x00-\x1f\x7f-\x9f]", subject) or len(subject) > 998:
        raise ValueError("Invalid rendered subject.")
    def html_value(match):
        literal = escape(values[match[1]], quote=True)
        return literal.replace("\n", "<br>") if placement and match[1] == "allergen_list" else literal
    return RenderedEmail(subject=subject,
                         text=substitute(text, values),
                         html=delivery_presentation(TOKEN.sub(html_value, safe), source=safe,
                             title=ACCOUNT_TITLES.get(template.event_key, _title(template.event_key))))
