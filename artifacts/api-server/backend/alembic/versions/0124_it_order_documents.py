"""Order-owned prescriptions and background box labels; no historical backfill."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0124_it_order_documents"
down_revision = "0122_it_finished_inventory"
branch_labels = depends_on = None


def upgrade():
    op.create_table("imm_document_scopes",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("creator_id", pg.UUID(as_uuid=True), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("patient_id", pg.UUID(as_uuid=True), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False))
    op.add_column("files", sa.Column("imm_staging_id", pg.UUID(as_uuid=True)))
    op.add_column("files", sa.Column("imm_order_id", pg.UUID(as_uuid=True), sa.ForeignKey("imm_document_scopes.id")))
    op.add_column("files", sa.Column("imm_source_id", pg.UUID(as_uuid=True), sa.ForeignKey("files.id")))
    op.add_column("files", sa.Column("imm_finalized", sa.Boolean(), nullable=False, server_default=sa.false()))
    op.create_index("ix_files_imm_staging_id", "files", ["imm_staging_id"])
    op.create_index("ix_files_imm_order_id", "files", ["imm_order_id"])
    op.create_index("uq_files_imm_source", "files", ["imm_order_id", "imm_source_id"], unique=True,
                    postgresql_where=sa.text("imm_source_id IS NOT NULL"))
    op.create_check_constraint("file_imm_binding", "files",
        "(imm_staging_id IS NULL AND imm_order_id IS NULL AND imm_source_id IS NULL AND NOT imm_finalized)"
        " OR (imm_staging_id IS NOT NULL AND imm_order_id IS NOT NULL AND patient_id IS NOT NULL"
        " AND category = 'documents' AND (NOT imm_finalized OR object_key LIKE 'orders/immunotherapy/%'))")
    # Preserve the exact predecessor contract for all existing file rows.
    op.execute("""ALTER TABLE files RENAME CONSTRAINT file_logical_key TO file_legacy_logical_key""")
    op.execute(r"""DO $$ DECLARE old_check text; BEGIN
        SELECT pg_get_expr(conbin, conrelid) INTO old_check FROM pg_constraint
          WHERE conrelid='files'::regclass AND conname='file_legacy_logical_key';
        EXECUTE 'ALTER TABLE files ADD CONSTRAINT file_logical_key CHECK ('
          || '(imm_staging_id IS NULL AND (' || old_check || ')) OR '
          || $q$(imm_staging_id IS NOT NULL AND patient_id IS NOT NULL AND category='documents' AND (
             object_key ~ ('^staging/immunotherapy/' || imm_staging_id::text || '/prescriptions/' || id::text || '\.(jpg|jpeg|png|pdf|webp)$')
             OR (imm_order_id IS NOT NULL AND object_key ~ ('^orders/immunotherapy/' || imm_order_id::text || '/prescriptions/' || id::text || '\.(jpg|jpeg|png|pdf|webp)$')))))$q$;
        ALTER TABLE files DROP CONSTRAINT file_legacy_logical_key;
    END $$""")
    op.create_table("imm_label_states",
        sa.Column("order_id", pg.UUID(as_uuid=True), sa.ForeignKey("immunotherapy_orders.id"), primary_key=True),
        sa.Column("revision", pg.UUID(as_uuid=True), nullable=False),
        sa.Column("fingerprint", sa.String(64), nullable=False),
        sa.Column("input_ciphertext", sa.Text(), nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("error", sa.String(200)),
        sa.Column("attempts", sa.Integer(), nullable=False),
        sa.Column("lease_token", pg.UUID(as_uuid=True)),
        sa.Column("lease_until", sa.DateTime(timezone=True)),
        sa.Column("next_attempt", sa.DateTime(timezone=True), nullable=False),
        sa.Column("active_object", pg.UUID(as_uuid=True)),
        sa.CheckConstraint("state IN ('pending','leased','ready','failed','blocked')", name="imm_label_state"))
    op.create_index("ix_imm_labels_work", "imm_label_states", ["state", "next_attempt"])
    op.create_table("imm_document_objects",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("order_id", pg.UUID(as_uuid=True), sa.ForeignKey("immunotherapy_orders.id"), nullable=False),
        sa.Column("key", sa.String(200), unique=True, nullable=False),
        sa.Column("state", sa.String(16), nullable=False),
        sa.Column("checksum", sa.String(64)), sa.Column("size", sa.Integer()),
        sa.Column("retry_after", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("state IN ('writing','active','delete')", name="imm_document_object_state"))
    op.create_index("uq_imm_document_active", "imm_document_objects", ["order_id"], unique=True,
                    postgresql_where=sa.text("state = 'active'"))
    op.execute("""
        CREATE FUNCTION imm_prescription_binding() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF TG_OP = 'UPDATE' AND OLD.imm_staging_id IS NOT NULL AND
            (OLD.imm_order_id IS DISTINCT FROM NEW.imm_order_id
             OR OLD.imm_staging_id IS DISTINCT FROM NEW.imm_staging_id
             OR OLD.imm_source_id IS DISTINCT FROM NEW.imm_source_id
             OR OLD.patient_id IS DISTINCT FROM NEW.patient_id) THEN
            RAISE EXCEPTION 'Order prescription ownership and clinical provenance are immutable';
          END IF;
          IF NEW.imm_order_id IS NOT NULL AND NOT EXISTS (
            SELECT 1 FROM imm_document_scopes WHERE id=NEW.imm_order_id AND patient_id=NEW.patient_id
          ) THEN
            RAISE EXCEPTION 'Order prescription clinical context does not match';
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER imm_prescription_binding BEFORE INSERT OR UPDATE ON files
        FOR EACH ROW EXECUTE FUNCTION imm_prescription_binding();
        CREATE FUNCTION imm_attachment_order_owner() RETURNS trigger LANGUAGE plpgsql AS $$
        DECLARE owner_id uuid; finalized boolean;
        BEGIN
          SELECT imm_order_id,imm_finalized INTO owner_id,finalized FROM files WHERE id=NEW.file_id;
          IF owner_id IS NOT NULL AND (owner_id <> NEW.order_id OR NOT finalized) THEN
            RAISE EXCEPTION 'Prescription must be finalized for exactly this order';
          END IF;
          RETURN NEW;
        END $$;
        CREATE CONSTRAINT TRIGGER imm_attachment_order_owner
        AFTER INSERT OR UPDATE ON immunotherapy_attachments DEFERRABLE INITIALLY DEFERRED
        FOR EACH ROW EXECUTE FUNCTION imm_attachment_order_owner();
    """)


def downgrade():
    raise RuntimeError("Order document provenance and ownership must be retained.")
