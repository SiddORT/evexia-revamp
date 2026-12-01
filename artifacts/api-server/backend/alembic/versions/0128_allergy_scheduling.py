"""Prepared only: shared Doctor/MR appointments and two protected email events.

No appointments/backfills, transport activation, sends or historical template edits.
Applying this source requires separately authorized coordinated schema activation.
"""
from alembic import op
import sqlalchemy as sa

revision = "0128_allergy_scheduling"
down_revision = "0127_order_cancellation"
branch_labels = depends_on = None

EVENT_IDS = {
    "password_recovery": "e7e80000-0000-4000-8000-000000000001",
    "account_invitation": "e7e80000-0000-4000-8000-000000000002",
    "mr_invitation": "e7e80000-0000-4000-8000-000000000003",
    "mr_immunotherapy_placed": "e7e80000-0000-4000-8000-000000000004",
    "doctor_invitation": "e7e80000-0000-4000-8000-000000000005",
    "allergy_test_scheduled": "e7e80000-0000-4000-8000-000000000006",
    "allergy_test_confirmed": "e7e80000-0000-4000-8000-000000000007",
}
DETAILS = (
    ("Patient", "patient_name"), ("Doctor", "doctor_name"), ("MR", "mr_name"),
    ("Date", "appointment_date"), ("Time", "appointment_time"), ("Venue", "venue"),
    ("Status", "appointment_status"),
)
# Frozen migration-owned defaults. Mutable runtime code is never imported here.
SEEDS = {}
for event, label in (("allergy_test_scheduled", "Allergy test scheduled · MR"),
                     ("allergy_test_confirmed", "Allergy test confirmed · Doctor")):
    SEEDS[event] = dict(
        id=EVENT_IDS[event], name=label,
        description="Saved allergy-test appointment details in Asia/Kolkata (IST). No clinical or contact records.",
        subject=label,
        html="<p>Hello {{recipient_name}},</p><p>{{company_name}}</p>" + "".join(
            f"<p>{caption}: {{{{{field}}}}}</p>" for caption, field in DETAILS),
        text="Hello {{recipient_name}},\n{{company_name}}\n" + "\n".join(
            f"{caption}: {{{{{field}}}}}" for caption, field in DETAILS),
    )

# Frozen fresh-install expectations for the two earlier required events that
# were added after the original modern-template seed inventory. No existing
# row is rewritten by this migration.
PRISTINE_PREDECESSORS = {
    "mr_immunotherapy_placed": dict(
        id=EVENT_IDS["mr_immunotherapy_placed"], name="MR Immunotherapy order placement",
        description="New MR Immunotherapy placements: automatic email to protected Super Admin only.",
        subject="Notification: MR Immunotherapy order placed", version=2,
        html="<p>Notification: MR {{mr_name}} has placed an immunotherapy order for patient "
             "{{patient_name}} on {{placement_date}}.</p>"
             "<p>Kindly note the same for your records.</p><p>– Team AllergyEvexia</p>"
             "<p><strong>Allergens:</strong></p><div>{{allergen_list}}</div>"
             '<p><a href="{{order_details_url}}">View order details</a></p>'
             "<p>Order URL: {{order_details_url}}</p>",
        text="Notification: MR {{mr_name}} has placed an immunotherapy order for patient "
             "{{patient_name}} on {{placement_date}}.\n"
             "Kindly note the same for your records.\n– Team AllergyEvexia"
             "\n\nAllergens:\n{{allergen_list}}\n\nView order details: {{order_details_url}}"),
    "doctor_invitation": dict(
        id=EVENT_IDS["doctor_invitation"], name="Invite Doctor to portal",
        description="Explicit invitation for a saved Doctor. No clinical or financial access is granted.",
        subject="Your EVEXIA {{portal_name}} invitation",
        html='<div><h1>Doctor portal invitation</h1><p>Hello {{recipient_name}},</p>'
             '<p>You are invited to the {{portal_name}}. Sign in with {{login_id}}.</p>'
             '<p><a href="{{reset_url}}">Set password</a></p>'
             '<p>This one-use link expires in {{expiry_minutes}} minutes.</p>'
             '<p>Fallback link: <a href="{{reset_url}}">{{reset_url}}</a></p>'
             '<p>Account setup does not enable live clinical, ordering or financial services.</p>'
             '<p>If unexpected, ignore this message.</p><p>{{company_name}}</p></div>',
        text="Hello {{recipient_name}},\nYou are invited to the {{portal_name}}.\n"
             "Sign in with {{login_id}}.\nSet password: {{reset_url}}\n"
             "This one-use link expires in {{expiry_minutes}} minutes.\n"
             "Account setup does not enable live clinical, ordering or financial services.\n"
             "If unexpected, ignore this message.\n{{company_name}}"),
}


def upgrade():
    ids = ",".join(f"'{value}'" for value in EVENT_IDS.values())
    assignment = " OR ".join(f"(id='{value}' AND event_key IS NOT NULL AND event_key='{key}')"
                             for key, value in EVENT_IDS.items())
    op.drop_constraint("ck_email_template_assignment", "email_templates", type_="check")
    op.create_check_constraint("ck_email_template_assignment", "email_templates",
                              assignment + f" OR (id NOT IN ({ids}) AND event_key IS NULL)")
    op.drop_constraint("ck_email_template_provenance", "email_templates", type_="check")
    op.create_check_constraint("ck_email_template_provenance", "email_templates",
        f"(provenance='migration_seed' AND id IN ({ids}) AND created_by IS NULL) "
        "OR (provenance='administrator' AND created_by IS NOT NULL)")
    for event, seed in SEEDS.items():
        # No ON CONFLICT update: collisions require operator review and rollback.
        op.get_bind().execute(sa.text("""
            INSERT INTO email_templates (id,name,description,subject,html,text,event_key,version,provenance)
            VALUES (:id,:name,:description,:subject,:html,:text,:event_key,1,'migration_seed')
        """), dict(**seed, event_key=event))
    op.drop_constraint("ck_email_attempt_purpose", "email_attempts", type_="check")
    op.create_check_constraint("ck_email_attempt_purpose", "email_attempts",
                              "purpose IN ('password_recovery','account_invitation','template_test','allergy_schedule')")
    op.create_table("allergy_appointments",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("request_id", sa.Uuid(), nullable=False),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("mr_id", sa.Uuid(), sa.ForeignKey("mr_profiles.id"), nullable=False),
        sa.Column("doctor_user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("mr_user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("scheduled_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("confirmed_by", sa.Uuid(), sa.ForeignKey("users.id")),
        sa.Column("confirmed_at", sa.DateTime(timezone=True)),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        sa.UniqueConstraint("created_by", "request_id", name="uq_allergy_actor_request"),
        sa.CheckConstraint("status IN ('pending','confirmed')", name="ck_allergy_status"),
        sa.CheckConstraint("created_by=doctor_user_id", name="ck_allergy_creator"),
        sa.CheckConstraint("(status='pending' AND version=1 AND confirmed_by IS NULL AND confirmed_at IS NULL) OR "
                           "(status='confirmed' AND version=2 AND confirmed_by=mr_user_id AND confirmed_at IS NOT NULL)",
                           name="ck_allergy_transition"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_cipher"))
    for role in ("doctor", "mr"):
        op.create_index(f"ix_allergy_{role}_month", "allergy_appointments", [f"{role}_id", "scheduled_at", "id"])
    op.create_table("allergy_appointment_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("appointment_id", sa.Uuid(), sa.ForeignKey("allergy_appointments.id"), nullable=False),
        sa.Column("event", sa.String(32), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempt_id", sa.Uuid(), sa.ForeignKey("email_attempts.id"), nullable=False, unique=True),
        sa.UniqueConstraint("appointment_id", "event", name="uq_allergy_event"),
        sa.CheckConstraint("event IN ('allergy_test_scheduled','allergy_test_confirmed')", name="ck_allergy_event"))
    op.execute("""
      CREATE FUNCTION guard_allergy_appointment() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP='DELETE' THEN RAISE EXCEPTION 'Appointments are retained'; END IF;
        IF ROW(NEW.id,NEW.request_id,NEW.doctor_id,NEW.patient_id,NEW.mr_id,
               NEW.doctor_user_id,NEW.mr_user_id,NEW.scheduled_at,NEW.created_by,
               NEW.created_at,NEW.payload_ciphertext)
           IS DISTINCT FROM
           ROW(OLD.id,OLD.request_id,OLD.doctor_id,OLD.patient_id,OLD.mr_id,
               OLD.doctor_user_id,OLD.mr_user_id,OLD.scheduled_at,OLD.created_by,
               OLD.created_at,OLD.payload_ciphertext)
           OR OLD.status <> 'pending' OR NEW.status <> 'confirmed'
           OR NEW.version <> OLD.version+1 OR NEW.confirmed_by <> OLD.mr_user_id
           OR NEW.scheduled_at <= clock_timestamp() THEN
          RAISE EXCEPTION 'Only a future pending appointment can be confirmed once';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER allergy_appointment_guard BEFORE UPDATE OR DELETE ON allergy_appointments
        FOR EACH ROW EXECUTE FUNCTION guard_allergy_appointment();
      CREATE TRIGGER allergy_appointment_no_truncate BEFORE TRUNCATE ON allergy_appointments
        FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();
      CREATE TRIGGER allergy_event_guard BEFORE UPDATE OR DELETE ON allergy_appointment_events
        FOR EACH ROW EXECUTE FUNCTION inventory_immutable();
      CREATE TRIGGER allergy_event_no_truncate BEFORE TRUNCATE ON allergy_appointment_events
        FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();
    """)


def downgrade():
    raise RuntimeError("Appointment and recipient evidence must be retained; use reviewed forward recovery.")
