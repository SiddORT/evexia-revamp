"""Prepare private Doctor testimonials. Operator-only; do not activate ancestors implicitly."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0133_doctor_spotlight"
down_revision = "0132_stellergo_library"
branch_labels = depends_on = None


def upgrade():
    op.create_table("doctor_testimonials",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("request_id", UUID, nullable=False),
        sa.Column("creator_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", UUID, sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("category_id", UUID, sa.ForeignKey("product_categories.id"), nullable=False),
        sa.Column("dosage", sa.String(2), nullable=False),
        sa.Column("outcome", sa.String(10), nullable=False),
        sa.Column("date", sa.Date, nullable=False),
        sa.Column("rating", sa.Integer, nullable=False),
        sa.Column("payload_ciphertext", sa.Text, nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("creator_id", "request_id", name="uq_spotlight_request"),
        sa.CheckConstraint("dosage IN ('PD','DD','B1','B2','B3','B4','B5','B6','B7','B8')", name="ck_spotlight_dosage"),
        sa.CheckConstraint("outcome IN ('Successful','Ongoing','Paused')", name="ck_spotlight_outcome"),
        sa.CheckConstraint("rating BETWEEN 1 AND 5", name="ck_spotlight_rating"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_spotlight_cipher"))
    op.create_index("ix_spotlight_owner_page", "doctor_testimonials", ["creator_id", "doctor_id", "created_at", "id"])
    op.create_table("doctor_testimonial_images",
        sa.Column("id", UUID, primary_key=True),
        sa.Column("creator_id", UUID, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("doctor_id", UUID, sa.ForeignKey("doctor_directory.id"), nullable=False),
        sa.Column("patient_id", UUID, sa.ForeignKey("patient_directory.id"), nullable=False),
        sa.Column("testimonial_id", UUID, sa.ForeignKey("doctor_testimonials.id")),
        sa.Column("slot", sa.String(6)),
        sa.Column("object_key", sa.String(180), nullable=False, unique=True),
        sa.Column("content_type", sa.String(20), nullable=False),
        sa.Column("state", sa.String(12), nullable=False),
        sa.Column("scanner_status", sa.String(12), nullable=False),
        sa.Column("size", sa.Integer, nullable=False),
        sa.Column("checksum", sa.String(64)),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("testimonial_id", "slot", name="uq_spotlight_image_slot"),
        sa.CheckConstraint("slot IS NULL OR slot IN ('before','after')", name="ck_spotlight_slot"),
        sa.CheckConstraint("(testimonial_id IS NULL) = (slot IS NULL)", name="ck_spotlight_attachment"),
        sa.CheckConstraint("state IN ('uploading','verified','quarantined','rejected')", name="ck_spotlight_image_state"),
        sa.CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_spotlight_scan"),
        sa.CheckConstraint("size BETWEEN 0 AND 5242880", name="ck_spotlight_image_size"),
        sa.CheckConstraint("content_type IN ('image/jpeg','image/png','image/webp')", name="ck_spotlight_media"),
        sa.CheckConstraint("state <> 'verified' OR (size > 0 AND checksum IS NOT NULL AND checksum ~ '^[0-9a-f]{64}$' AND scanner_status='clean')", name="ck_spotlight_verified"),
        sa.CheckConstraint("object_key ~ ('^spotlight/' || doctor_id::text || '/images/' || id::text || '\\.(jpg|png|webp)$')", name="ck_spotlight_key"))
    op.create_index("ix_doctor_testimonial_images_creator_id", "doctor_testimonial_images", ["creator_id"])
    op.create_index("ix_doctor_testimonial_images_testimonial_id", "doctor_testimonial_images", ["testimonial_id"])
    op.execute("""
    CREATE FUNCTION doctor_spotlight_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN RAISE EXCEPTION 'Saved testimonials are immutable'; END $$;
    CREATE TRIGGER spotlight_immutable BEFORE UPDATE OR DELETE ON doctor_testimonials
    FOR EACH ROW EXECUTE FUNCTION doctor_spotlight_immutable();
    CREATE TRIGGER spotlight_no_truncate BEFORE TRUNCATE ON doctor_testimonials
    FOR EACH STATEMENT EXECUTE FUNCTION doctor_spotlight_immutable();
    CREATE FUNCTION doctor_spotlight_image_guard() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF TG_OP IN ('DELETE','TRUNCATE') THEN
        RAISE EXCEPTION 'Spotlight image custody must be retained';
      END IF;
      IF OLD.testimonial_id IS NOT NULL OR
         (to_jsonb(OLD)-ARRAY['testimonial_id','slot','state','scanner_status','size','checksum'])
           IS DISTINCT FROM
         (to_jsonb(NEW)-ARRAY['testimonial_id','slot','state','scanner_status','size','checksum']) THEN
        RAISE EXCEPTION 'Spotlight image binding is immutable';
      END IF;
      IF NEW.testimonial_id IS NOT NULL AND (NEW.state <> 'verified' OR
         NOT EXISTS (SELECT 1 FROM doctor_testimonials t WHERE t.id=NEW.testimonial_id
           AND t.creator_id=NEW.creator_id AND t.doctor_id=NEW.doctor_id AND t.patient_id=NEW.patient_id)) THEN
        RAISE EXCEPTION 'Invalid Spotlight image attachment';
      END IF;
      RETURN NEW;
    END $$;
    CREATE TRIGGER spotlight_image_guard BEFORE UPDATE OR DELETE ON doctor_testimonial_images
    FOR EACH ROW EXECUTE FUNCTION doctor_spotlight_image_guard();
    CREATE TRIGGER spotlight_image_no_truncate BEFORE TRUNCATE ON doctor_testimonial_images
    FOR EACH STATEMENT EXECUTE FUNCTION doctor_spotlight_image_guard();
    """)


def downgrade():
    raise RuntimeError("Private testimonials and image custody require a reviewed preservation plan.")
