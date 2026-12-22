"""Add private, revisioned Doctor Best Practices learning content."""
import sqlalchemy as sa
from alembic import op

revision = "0156_best_practices_library"
down_revision = "0155_allergy_appointment_rejection"
branch_labels = depends_on = None


def upgrade():
    op.create_table(
        "best_practice_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("current_revision_id", sa.Uuid(), nullable=False),
        sa.Column("state", sa.String(12), nullable=False, server_default="draft"),
        sa.Column("version", sa.Integer(), nullable=False, server_default="1"),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("updated_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("state IN ('draft','published','archived')", name="ck_best_practice_item_state"),
        sa.CheckConstraint("version >= 1", name="ck_best_practice_item_version"),
    )
    op.create_index("ix_best_practice_items_state_updated", "best_practice_items", ["state", "updated_at", "id"])
    op.create_table(
        "best_practice_attachments",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("best_practice_items.id")),
        sa.Column("object_key", sa.String(180), nullable=False, unique=True),
        sa.Column("display_name", sa.String(255), nullable=False),
        sa.Column("content_type", sa.String(32), nullable=False),
        sa.Column("size", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("checksum", sa.String(64)),
        sa.Column("uploader_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("state", sa.String(16), nullable=False, server_default="uploading"),
        sa.Column("scanner_status", sa.String(16), nullable=False, server_default="pending"),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.CheckConstraint("state IN ('uploading','quarantined','verified','rejected')", name="ck_best_practice_attachment_state"),
        sa.CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_best_practice_attachment_scan"),
        sa.CheckConstraint("content_type IN ('application/pdf','video/mp4','video/webm')", name="ck_best_practice_attachment_type"),
        sa.CheckConstraint("size BETWEEN 0 AND 104857600", name="ck_best_practice_attachment_size"),
        sa.CheckConstraint("checksum IS NULL OR checksum ~ '^[0-9a-f]{64}$'", name="ck_best_practice_attachment_checksum"),
        sa.CheckConstraint("state <> 'verified' OR (size > 0 AND checksum IS NOT NULL AND scanner_status='clean')",
                           name="ck_best_practice_attachment_verified"),
        sa.CheckConstraint("object_key ~ ('^best-practices/' || id::text || '\\.(pdf|mp4|webm)$')",
                           name="ck_best_practice_attachment_key"),
    )
    op.create_table(
        "best_practice_revisions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("item_id", sa.Uuid(), sa.ForeignKey("best_practice_items.id"), nullable=False),
        sa.Column("number", sa.Integer(), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("title", sa.String(200), nullable=False),
        sa.Column("body", sa.Text()),
        sa.Column("video_url", sa.String(2048)),
        sa.Column("attachment_id", sa.Uuid(), sa.ForeignKey("best_practice_attachments.id")),
        sa.Column("audience_all", sa.Boolean(), nullable=False),
        sa.Column("created_by", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False, server_default=sa.func.now()),
        sa.UniqueConstraint("item_id", "number", name="uq_best_practice_revision_number"),
        sa.CheckConstraint("kind IN ('faq','video_link','video_upload','pdf')", name="ck_best_practice_revision_kind"),
        sa.CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="ck_best_practice_revision_title"),
        sa.CheckConstraint("number >= 1", name="ck_best_practice_revision_number"),
    )
    op.create_index("ix_best_practice_revisions_item_number", "best_practice_revisions", ["item_id", "number"])
    op.create_foreign_key(
        "fk_best_practice_items_current_revision", "best_practice_items", "best_practice_revisions",
        ["current_revision_id"], ["id"], deferrable=True, initially="DEFERRED",
    )
    op.create_table(
        "best_practice_audiences",
        sa.Column("revision_id", sa.Uuid(), sa.ForeignKey("best_practice_revisions.id"), primary_key=True),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("doctor_directory.id"), primary_key=True),
    )
    op.create_index("ix_best_practice_audiences_doctor", "best_practice_audiences", ["doctor_id", "revision_id"])
    op.create_table(
        "best_practice_progress",
        sa.Column("revision_id", sa.Uuid(), sa.ForeignKey("best_practice_revisions.id"), primary_key=True),
        sa.Column("doctor_id", sa.Uuid(), sa.ForeignKey("doctor_directory.id"), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("opened_at", sa.DateTime(timezone=True)),
        sa.Column("completed_at", sa.DateTime(timezone=True)),
        sa.CheckConstraint("completed_at IS NULL OR opened_at IS NOT NULL", name="ck_best_practice_progress_completion"),
    )
    op.create_index("ix_best_practice_progress_revision", "best_practice_progress", ["revision_id", "doctor_id"])


def downgrade():
    op.drop_index("ix_best_practice_progress_revision", table_name="best_practice_progress")
    op.drop_table("best_practice_progress")
    op.drop_index("ix_best_practice_audiences_doctor", table_name="best_practice_audiences")
    op.drop_table("best_practice_audiences")
    op.drop_index("ix_best_practice_revisions_item_number", table_name="best_practice_revisions")
    op.drop_constraint("fk_best_practice_items_current_revision", "best_practice_items", type_="foreignkey")
    op.drop_table("best_practice_revisions")
    op.drop_table("best_practice_attachments")
    op.drop_index("ix_best_practice_items_state_updated", table_name="best_practice_items")
    op.drop_table("best_practice_items")
