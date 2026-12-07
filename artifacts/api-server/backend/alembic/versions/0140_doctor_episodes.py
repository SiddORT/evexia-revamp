"""Prepared only: private Doctor episodes; independent of other staged branches.

This branch starts at the coordinated consent/results predecessor. Do not use
upgrade heads or advance a development/operator target to activate this source.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0140_doctor_episodes"
down_revision = "0136_allergy_consent_merge"
branch_labels = depends_on = None

# Frozen existing catalogue, including cancellation. No saved grants are added.
CRUD = ("view", "add", "edit", "delete", "import", "export")
PROCUREMENT = ("view", "add", "edit", "delete", "export", "print", "history", "activity", "analytics")
RESOURCES = {
    **{key: CRUD for key in ("headquarter", "zone", "mr", "patient", "doctor", "product_category",
        "location", "courier", "language", "designation", "allergen", "product", "vendor",
        "sales_target", "opening_balance")},
    "hsn": ("view", "add", "edit"), "symptom": ("view", "add", "edit"),
    "opening_stock": ("view", "add", "edit", "import", "export"),
    "purchase_order": PROCUREMENT, "purchase_received": PROCUREMENT,
    "stock_movement": ("view", "create", "activity", "analytics"),
    "stock_status": ("view", "export", "history", "ledger", "consumption"),
    "immunotherapy": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "print", "cancel"),
    "spt": ("view", "add", "edit", "import", "export", "cancel"),
    "kits": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "cancel"),
    "lupin": ("view", "add", "edit", "import", "export", "upload_attachment", "read_attachment", "cancel"),
    "staff": ("view", "add", "edit", "delete", "status"), "staff_access": ("view",),
    "role": ("view", "add", "edit", "delete"), "permissions": ("view",),
    "custom": ("kits_parking", "approved_order_edit"),
    "doctor_mapping": ("view", "reassign", "area", "history"),
    "patient_mapping": ("view", "reassign", "history"),
    "shipment": ("view", "preview", "dispatch", "delivery", "return", "export"),
    "settlement": ("view", "verify"), "credit_note": ("view", "create", "revert"),
    "setting_batch": ("view", "edit"), "setting_gst": ("view", "edit", "history"),
    "setting_invoice": ("view", "edit", "history"), "setting_extract": ("view", "edit"),
    "setting_cron": ("view", "edit"),
    "setting_communication": ("view", "add", "edit", "default", "delete"),
    "setting_templates": ("view", "add", "edit", "delete", "history"),
    "setting_role_url": ("view",), "setting_free_kit": ("view",), "dashboard": ("view",),
    "activity_log": ("view", "export"), "download_log": ("view",), "email_log": ("view",),
    "document": ("view", "download"), "finished_floor": ("view", "separate"), "low_stock": ("view",),
    "disposal": ("view", "dispose", "flush", "cost"),
    "in_house_stock": ("view", "add", "export", "transfer", "convert"),
    "pricing_rule": ("view", "edit", "status", "history", "import", "export"),
}
# Existing Free KIT configuration includes its independent Edit action.
RESOURCES["setting_free_kit"] = ("view", "edit")


def upgrade():
    op.create_table("symptoms",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("name", sa.String(200), nullable=False),
        sa.Column("normalized_name", sa.String(200), sa.Computed("lower(btrim(name))", persisted=True), nullable=False),
        sa.Column("status", sa.String(8), nullable=False),
        sa.Column("version", sa.Integer, nullable=False),
        sa.Column("request_id", UUID, nullable=False),
        sa.Column("creation_payload", sa.Text, nullable=False),
        sa.Column("created_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("updated_by", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("normalized_name", name="uq_symptoms_name"),
        sa.UniqueConstraint("created_by", "request_id", name="uq_symptoms_request"),
        sa.CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="ck_symptoms_name"),
        sa.CheckConstraint("status IN ('Active','Inactive')", name="ck_symptoms_status"),
        sa.CheckConstraint("version >= 1", name="ck_symptoms_version"))
    op.create_table("doctor_episodes",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("request_id", UUID, nullable=False),
        sa.Column("creator_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", UUID, sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("payload_ciphertext", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("creator_id", "request_id", name="uq_episode_request"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_episode_cipher"))
    op.create_index("ix_episode_patient_page", "doctor_episodes", ["doctor_id", "patient_id", "created_at", "id"])
    op.create_table("doctor_episode_images",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("creator_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", UUID, sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("episode_id", UUID, sa.ForeignKey("doctor_episodes.id")),
        sa.Column("object_key", sa.String(180), nullable=False, unique=True),
        sa.Column("content_type", sa.String(20), nullable=False),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("scanner_status", sa.String(12), nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("checksum", sa.String(64)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("state IN ('uploading','verified','quarantined','rejected')", name="ck_episode_image_state"),
        sa.CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_episode_scan"),
        sa.CheckConstraint("size BETWEEN 0 AND 5242880", name="ck_episode_image_size"),
        sa.CheckConstraint("content_type IN ('image/jpeg','image/png','image/webp')", name="ck_episode_media"),
        sa.CheckConstraint("state <> 'verified' OR (size > 0 AND checksum ~ '^[0-9a-f]{64}$' AND checksum IS NOT NULL AND scanner_status='clean')", name="ck_episode_verified"),
        sa.CheckConstraint("episode_id IS NULL OR (state='verified' AND scanner_status='clean')", name="ck_episode_attached"),
        sa.CheckConstraint("object_key ~ ('^episodes/' || doctor_id::text || '/images/' || id::text || '\\.(jpg|png|webp)$')", name="ck_episode_key"))
    op.create_index("ix_doctor_episode_images_creator_id", "doctor_episode_images", ["creator_id"])
    op.create_index("ix_doctor_episode_images_episode_id", "doctor_episode_images", ["episode_id"])
    keys = sorted(f"{resource}.{action}" for resource, actions in RESOURCES.items() for action in actions)
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles",
        "permissions <@ ARRAY[" + ",".join(f"'{key}'" for key in keys)
        + f"]::varchar[] AND cardinality(permissions) <= {len(keys)} AND array_position(permissions,NULL) IS NULL")
    op.execute("""
        CREATE FUNCTION doctor_episode_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
            IF TG_TABLE_NAME='doctor_episode_images' AND TG_OP='UPDATE' THEN
              IF OLD.episode_id IS NULL THEN
                IF OLD.state='uploading' AND NEW.episode_id IS NULL
                   AND (to_jsonb(NEW)-ARRAY['state','scanner_status','size','checksum'])
                       = (to_jsonb(OLD)-ARRAY['state','scanner_status','size','checksum']) THEN
                    RETURN NEW;
                END IF;
                IF OLD.state='verified' AND NEW.episode_id IS NOT NULL
                   AND (to_jsonb(NEW)-'episode_id')=(to_jsonb(OLD)-'episode_id') THEN
                    RETURN NEW;
                END IF;
              END IF;
            END IF;
            RAISE EXCEPTION 'Doctor episode history is immutable';
        END $$;
    """)
    for table in ("doctor_episodes", "doctor_episode_images"):
        op.execute(f"CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table} "
                   "FOR EACH ROW EXECUTE FUNCTION doctor_episode_immutable()")
        op.execute(f"CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table} "
                   "FOR EACH STATEMENT EXECUTE FUNCTION doctor_episode_immutable()")


def downgrade():
    raise RuntimeError("Clinical episode history must be preserved. Downgrade requires a separately reviewed recovery plan.")
