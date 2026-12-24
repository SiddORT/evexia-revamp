"""Contact recipients, non-order events and switched-off messages for them.

Additive: saved events, delivery history and existing templates are untouched.
Nothing is backfilled, so no past business event can be sent.
"""
import re
import uuid
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0162_notification_events"
down_revision = "0161_stellergo_visibility"
branch_labels = depends_on = None

WHO = {"admin": "Super Admin", "mr": "MR", "doctor": "Doctor", "patient": "Patient", "vendor": "Vendor",
       "owner": "Account owner", "new_mr": "New MR", "previous_mr": "Previous MR"}
HELLO = "Hello {{recipient_name}}, "
SIGN = " - {{company_name}}"
ORDER = "{{order_type}} order {{order_number}}"
WHEN = "{{appointment_date}} at {{appointment_time}}"
COURIER = " Courier: {{courier_name}}. Tracking number: {{tracking_number}}."


def _to(sentence):
    return HELLO + sentence + SIGN


def _order_pair(phrase):
    return {"mr": _to(ORDER + " " + phrase + "."),
            "admin": "{{company_name}}: " + ORDER + " for MR {{mr_name}} " + phrase + "."}


# event -> (label, {recipient: wording})
MESSAGES = {
    "order_shipped": ("Order shipped", {
        "doctor": _to("order {{order_number}} has been shipped." + COURIER),
        "patient": _to("your order {{order_number}} has been shipped." + COURIER)}),
    "order_delivered": ("Order delivered", {
        "doctor": _to("order {{order_number}} has been delivered."),
        "patient": _to("your order {{order_number}} has been delivered.")}),
    "order_cancelled": ("Order cancelled", _order_pair("has been cancelled")),
    "order_edited": ("Confirmed order edited", _order_pair("has been edited")),
    "payment_verified": ("Payment verified", {"mr": _to(
        "your payment of INR {{transaction_amount}} for " + ORDER + " has been verified.")}),
    "credit_issued": ("Credit note issued", {"mr": _to(
        "credit note {{credit_note_number}} for INR {{transaction_amount}} has been issued for " + ORDER + ".")}),
    "credit_reversed": ("Credit note reversed", {"mr": _to(
        "credit note {{credit_note_number}} for INR {{transaction_amount}} on " + ORDER + " has been reversed.")}),
    "parking_saved": ("Kits Business Parking saved", _order_pair("has Business Parking saved")),
    "free_kit_marked": ("Free KIT marked", _order_pair("has been marked as a free KIT")),
    "order_irn_saved": ("Order IRN saved or corrected", _order_pair("has had its IRN saved or corrected")),
    "allergy_test_scheduled": ("Allergy test scheduled", {"mr": _to(
        "an allergy test for {{patient_name}} with {{doctor_name}} is requested for " + WHEN
        + ". Please review it in the MR portal.")}),
    "allergy_test_confirmed": ("Allergy test confirmed", {"doctor": _to(
        "the allergy test for {{patient_name}} on " + WHEN + " is confirmed by {{mr_name}}. Venue: {{venue}}.")}),
    "allergy_test_rejected": ("Allergy test rejected", {"doctor": _to(
        "the allergy test request for {{patient_name}} on " + WHEN + " was rejected by {{mr_name}}.")}),
    "allergy_test_reminder": ("Allergy test coming up", {
        "doctor": _to("reminder: the allergy test for {{patient_name}} is on " + WHEN + ". Venue: {{venue}}."),
        "mr": _to("reminder: the allergy test for {{patient_name}} with {{doctor_name}} is on " + WHEN + "."),
        "patient": _to("reminder: your allergy test with {{doctor_name}} is on " + WHEN + ". Venue: {{venue}}.")}),
    "booster_due": ("Booster or next dose due", {
        "mr": _to("the next dose for {{patient_name}} (order {{order_number}}) is due on {{due_date}}."),
        "doctor": _to("the next dose for {{patient_name}} is due on {{due_date}}."),
        "patient": _to("your next dose is due on {{due_date}}.")}),
    "payment_due_soon": ("Payment due soon", {"mr": _to(
        "INR {{outstanding_amount}} for " + ORDER + " is due on {{due_date}}.")}),
    "payment_overdue": ("Payment overdue", {"mr": _to(
        "INR {{outstanding_amount}} for " + ORDER + " is overdue. It was due on {{due_date}}.")}),
    "password_changed": ("Password changed or reset", {"owner": _to(
        "the password for your account was changed or reset. If you did not expect this, contact your administrator.")}),
    "account_disabled": ("Account disabled", {"owner": _to(
        "your account has been disabled. Contact your administrator if you have questions.")}),
    "session_replaced": ("Signed in elsewhere", {"owner": _to(
        "a new sign-in to your account ended your earlier session. If this was not you, change your password.")}),
    "patient_assigned": ("Patient newly assigned", {"doctor": _to(
        "{{patient_name}} has been assigned to you as a patient.")}),
    "doctor_moved": ("Doctor moved to another MR", {
        "new_mr": _to("{{doctor_name}} is now assigned to you. Previous MR: {{previous_mr_name}}."),
        "previous_mr": _to("{{doctor_name}} has moved from you to {{new_mr_name}}."),
        "doctor": _to("your MR is now {{new_mr_name}}.")}),
    "po_placed": ("Purchase order placed", {"vendor": _to(
        "we have placed purchase order {{po_number}} dated {{po_date}}. Expected delivery: {{expected_date}}.")}),
}
NO_EMAIL = {"allergy_test_scheduled", "allergy_test_confirmed"}
NEW_KINDS = "('immunotherapy','spt','lupin','kits','allergy','account','patient','doctor','purchase_order')"


def upgrade():
    op.drop_constraint("ck_order_notification_kind", "order_notification_events", type_="check")
    op.create_check_constraint("ck_order_notification_kind", "order_notification_events",
                               "kind IN " + NEW_KINDS)
    op.alter_column("order_notification_deliveries", "user_id", existing_type=sa.UUID(), nullable=True)
    op.add_column("order_notification_deliveries", sa.Column("recipient_type", sa.String(16)))
    op.add_column("order_notification_deliveries", sa.Column("recipient_id", sa.UUID()))
    op.create_check_constraint("ck_order_delivery_recipient", "order_notification_deliveries",
        "user_id IS NOT NULL OR (recipient_type IS NOT NULL AND recipient_id IS NOT NULL)")
    op.create_index("uq_order_delivery_contact", "order_notification_deliveries",
        ["event_id", "recipient_type", "recipient_id", "channel"], unique=True,
        postgresql_where=sa.text("user_id IS NULL"))

    table = sa.table("order_event_templates",
        sa.column("id", sa.UUID()), sa.column("channel"), sa.column("event_key"), sa.column("name"),
        sa.column("enabled", sa.Boolean()), sa.column("version", sa.Integer()),
        sa.column("subject"), sa.column("html"), sa.column("text"), sa.column("dlt_id"),
        sa.column("provider_template"), sa.column("language"), sa.column("parameters", postgresql.JSONB()))
    taken = {(channel, name) for channel, name in op.get_bind().execute(
        sa.text("SELECT channel, lower(name) FROM order_event_templates"))}
    rows = []
    for event, (label, wording) in MESSAGES.items():
        for recipient, content in wording.items():
            key = f"{event}.{recipient}"
            for channel in ("email", "sms", "waba"):
                if channel == "email" and event in NO_EMAIL:
                    continue
                name = f"{label} · {WHO[recipient]}"
                while (channel, name.lower()) in taken:
                    name += " (system)"
                taken.add((channel, name.lower()))
                rows.append(dict(
                    id=uuid.uuid5(uuid.NAMESPACE_URL, f"evexia:notification:{channel}:{key}"),
                    channel=channel, event_key=key, name=name, enabled=False, version=1,
                    subject=label if channel == "email" else "",
                    html=f"<p>{content}</p>" if channel == "email" else "", text=content,
                    dlt_id="", provider_template="", language="",
                    parameters=(list(dict.fromkeys(re.findall(r"\{\{([a-z_]+)\}\}", content)))
                                if channel == "waba" else [])))
    op.bulk_insert(table, rows)


def downgrade():
    raise RuntimeError("Notification history cannot be discarded by downgrade.")
