"""Which events message whom, on which channels, with which approved placeholders.

Doctor, Patient and Vendor lists never carry clinical details, quantities,
amounts or contact numbers. Widening a list widens what can leave the portal.
"""
from app.services.order_event_contract import EVENTS, VARIABLES

ALL_CHANNELS = ("email", "sms", "waba")
NO_EMAIL = ("sms", "waba")  # Appointment emails already live in Email Templates.
ORDER_KINDS = ("immunotherapy", "spt", "lupin", "kits")

RECIPIENTS = {"admin": "Super Admin", "mr": "MR", "doctor": "Doctor", "patient": "Patient",
              "vendor": "Vendor", "owner": "Account owner", "new_mr": "New MR",
              "previous_mr": "Previous MR"}

_BASE = ("recipient_name", "event_name", "company_name")
_ORDER = _BASE + ("order_number", "order_type", "status", "mr_name", "timestamp")
_PARTY = _BASE + ("order_number", "status", "courier_name", "tracking_number", "timestamp")
_MONEY = _ORDER + ("transaction_amount",)
_CREDIT = _MONEY + ("credit_note_number",)
_APPOINTMENT = _BASE + ("patient_name", "doctor_name", "mr_name", "appointment_date",
                        "appointment_time", "venue")
_PAYMENT = _BASE + ("order_number", "order_type", "due_date", "outstanding_amount")
_ACCOUNT = _BASE + ("timestamp",)
_MOVED = _BASE + ("doctor_name", "new_mr_name", "previous_mr_name")
# Shared MR + Super Admin order messages keep every earlier placeholder.
_SHARED = VARIABLES + ("courier_name", "tracking_number", "rejection_reason")


def _both(variables):
    return {"mr": variables, "admin": variables}


# event -> (label, {recipient: placeholders}, channels)
CATALOG = {event: (label, _both(_SHARED), ALL_CHANNELS) for event, label in EVENTS.items()}
for _event in ("order_shipped", "order_delivered"):
    CATALOG[_event][1].update(doctor=_PARTY, patient=_PARTY)
CATALOG.update({
    "order_cancelled": ("Order cancelled", _both(_ORDER), ALL_CHANNELS),
    "order_edited": ("Confirmed order edited", _both(_ORDER), ALL_CHANNELS),
    "payment_verified": ("Payment verified", {"mr": _MONEY}, ALL_CHANNELS),
    "credit_issued": ("Credit note issued", {"mr": _CREDIT}, ALL_CHANNELS),
    "credit_reversed": ("Credit note reversed", {"mr": _CREDIT}, ALL_CHANNELS),
    "parking_saved": ("Kits Business Parking saved", _both(_ORDER), ALL_CHANNELS),
    "free_kit_marked": ("Free KIT marked", _both(_ORDER), ALL_CHANNELS),
    "order_irn_saved": ("Order IRN saved or corrected", _both(_ORDER), ALL_CHANNELS),
    "allergy_test_scheduled": ("Allergy test scheduled", {"mr": _APPOINTMENT}, NO_EMAIL),
    "allergy_test_confirmed": ("Allergy test confirmed", {"doctor": _APPOINTMENT}, NO_EMAIL),
    "allergy_test_rejected": ("Allergy test rejected", {"doctor": _APPOINTMENT}, ALL_CHANNELS),
    "allergy_test_reminder": ("Allergy test coming up", {
        "doctor": _APPOINTMENT, "mr": _APPOINTMENT, "patient": _APPOINTMENT}, ALL_CHANNELS),
    "booster_due": ("Booster or next dose due", {
        "mr": _BASE + ("patient_name", "order_number", "due_date"),
        "doctor": _BASE + ("patient_name", "due_date"),
        "patient": _BASE + ("due_date",)}, ALL_CHANNELS),
    "payment_due_soon": ("Payment due soon", {"mr": _PAYMENT}, ALL_CHANNELS),
    "payment_overdue": ("Payment overdue", {"mr": _PAYMENT}, ALL_CHANNELS),
    "password_changed": ("Password changed or reset", {"owner": _ACCOUNT}, ALL_CHANNELS),
    "account_disabled": ("Account disabled", {"owner": _ACCOUNT}, ALL_CHANNELS),
    "session_replaced": ("Signed in elsewhere", {"owner": _ACCOUNT}, ALL_CHANNELS),
    "patient_assigned": ("Patient newly assigned", {
        "doctor": _BASE + ("patient_name", "timestamp")}, ALL_CHANNELS),
    "doctor_moved": ("Doctor moved to another MR", {
        "new_mr": _MOVED, "previous_mr": _MOVED,
        "doctor": _BASE + ("new_mr_name",)}, ALL_CHANNELS),
    "po_placed": ("Purchase order placed", {
        "vendor": _BASE + ("po_number", "po_date", "expected_date")}, ALL_CHANNELS),
})


def template_key(event, recipient):
    """The first eight order events keep their one saved MR + Super Admin message."""
    return event if event in EVENTS and recipient in ("mr", "admin") else f"{event}.{recipient}"


# template key -> choice offered in Settings and accepted by the template API
SLOTS = {}
for _event, (_label, _recipients, _channels) in CATALOG.items():
    for _recipient, _variables in _recipients.items():
        _key = template_key(_event, _recipient)
        _who = "MR and Super Admin" if _key in EVENTS else RECIPIENTS[_recipient]
        SLOTS[_key] = dict(event=_event, label=f"{_label} · {_who}",
                           variables=_variables, channels=_channels)


def event_label(event):
    return CATALOG[event][0] if event in CATALOG else "Notification"


# Who each message goes to, for the Settings audience filter. Patient and Vendor
# are listed only under "All".
AUDIENCE_ORDER = ("admin", "mr", "doctor", "patient", "vendor")
_ROLE_AUDIENCE = {"new_mr": ("mr",), "previous_mr": ("mr",), "owner": ("admin", "mr", "doctor")}
EMAIL_LIBRARY_AUDIENCES = {
    "password_recovery": ("admin", "mr", "doctor"),
    "account_invitation": ("admin",),
    "mr_invitation": ("mr",),
    "doctor_invitation": ("doctor",),
    "mr_immunotherapy_placed": ("admin",),
    "allergy_test_scheduled": ("mr",),
    "allergy_test_confirmed": ("doctor",),
    "testimonial_marketing_consent": ("patient",),
}
EXPIRY_DIGEST_AUDIENCES = ("admin",)


def audiences(key):
    """Audiences of a library event key or an order-event template key."""
    if key in EMAIL_LIBRARY_AUDIENCES:
        return list(EMAIL_LIBRARY_AUDIENCES[key])
    if key not in SLOTS:
        return []
    event = SLOTS[key]["event"]
    roles = [role for role in CATALOG[event][1] if template_key(event, role) == key]
    found = {audience for role in roles for audience in _ROLE_AUDIENCE.get(role, (role,))}
    if event == "session_replaced":
        found.discard("admin")  # Admin and staff keep several sessions.
    return [audience for audience in AUDIENCE_ORDER if audience in found]
