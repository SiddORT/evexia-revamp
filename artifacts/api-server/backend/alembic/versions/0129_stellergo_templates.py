"""Independent blank Stellergo report templates and scoped private photographs.

Prepared source only. No sample/patient data, activation, notifications or files.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0129_stellergo_templates"
down_revision = "0128_allergy_scheduling"
branch_labels = depends_on = None


def upgrade():
    op.create_table("stellergo_templates",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("snapshot", pg.JSONB(), nullable=False),
        sa.CheckConstraint("version > 0", name="stellergo_version"),
        sa.CheckConstraint("snapshot->>'id' = id::text AND (snapshot->>'version')::integer = version",
                           name="stellergo_snapshot_identity"))
    op.create_table("stellergo_revisions",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("template_id", pg.UUID(as_uuid=True), sa.ForeignKey("stellergo_templates.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("snapshot", pg.JSONB(), nullable=False),
        sa.UniqueConstraint("template_id", "version", name="uq_stellergo_revision"))
    op.create_table("stellergo_assets",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("template_id", pg.UUID(as_uuid=True), nullable=False),
        sa.Column("uploader_id", pg.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("key", sa.String(160), nullable=False, unique=True),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False),
        sa.Column("checksum", sa.String(64), nullable=False),
        sa.CheckConstraint("size > 0 AND size <= 10485760", name="stellergo_asset_size"),
        sa.CheckConstraint("content_type IN ('image/png','image/jpeg','image/webp')", name="stellergo_asset_type"),
        sa.CheckConstraint("checksum ~ '^[0-9a-f]{64}$'", name="stellergo_asset_checksum"))
    op.create_index("ix_stellergo_assets_template_id", "stellergo_assets", ["template_id"])
    op.create_table("stellergo_save_receipts",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("actor_id", pg.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("template_id", pg.UUID(as_uuid=True), sa.ForeignKey("stellergo_templates.id"), nullable=False),
        sa.Column("digest", sa.String(64), nullable=False),
        sa.Column("snapshot", pg.JSONB(), nullable=False))
    op.execute("""
        CREATE FUNCTION stellergo_retained_guard() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Stellergo historical evidence is immutable'; END $$;
        CREATE TRIGGER stellergo_revision_immutable BEFORE UPDATE OR DELETE ON stellergo_revisions
        FOR EACH ROW EXECUTE FUNCTION stellergo_retained_guard();
        CREATE TRIGGER stellergo_asset_immutable BEFORE UPDATE OR DELETE ON stellergo_assets
        FOR EACH ROW EXECUTE FUNCTION stellergo_retained_guard();
        CREATE TRIGGER stellergo_receipt_immutable BEFORE UPDATE OR DELETE ON stellergo_save_receipts
        FOR EACH ROW EXECUTE FUNCTION stellergo_retained_guard();
    """)


def downgrade():
    # A normal rollback cannot discard authored snapshots or private image links.
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT 1 FROM stellergo_templates) OR EXISTS (SELECT 1 FROM stellergo_assets)
          THEN RAISE EXCEPTION 'Retained Stellergo data prevents downgrade'; END IF;
        END $$;
    """)
    op.drop_table("stellergo_save_receipts")
    op.drop_table("stellergo_revisions")
    op.drop_table("stellergo_assets")
    op.drop_table("stellergo_templates")
    op.execute("DROP FUNCTION stellergo_retained_guard()")
