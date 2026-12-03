"""Extend the existing label queue; no generation, activation or historical backfill."""
from alembic import op
import sqlalchemy as sa

revision = "0126_it_bottle_labels"
down_revision = "0125_document_staged_merge"
branch_labels = depends_on = None


def upgrade():
    # Converge the separately operator-approved, un-stamped 0124 extension.
    # Never accept partial DDL or use it to skip unrelated staged ancestry.
    connection = op.get_bind()
    count = connection.scalar(sa.text("""
        SELECT count(*) FROM information_schema.columns WHERE table_schema='public'
          AND table_name IN ('imm_label_states','imm_document_objects') AND column_name='kind'
    """))
    if count:
        from app.services.immunotherapy_document_schema import verified_kinds
        if count != 2 or not verified_kinds(connection):
            raise RuntimeError("Partial or unrecognized document-kind extension; operator reconciliation required.")
        return
    op.add_column("imm_label_states", sa.Column("kind", sa.String(24), nullable=False, server_default="box-labels"))
    op.add_column("imm_document_objects", sa.Column("kind", sa.String(24), nullable=False, server_default="box-labels"))
    op.drop_constraint("imm_label_states_pkey", "imm_label_states", type_="primary")
    op.create_primary_key("imm_label_states_pkey", "imm_label_states", ["order_id", "kind"])
    op.drop_index("uq_imm_document_active", table_name="imm_document_objects")
    op.create_index("uq_imm_document_active", "imm_document_objects", ["order_id", "kind"],
                    unique=True, postgresql_where=sa.text("state = 'active'"))
    for table in ("imm_label_states", "imm_document_objects"):
        op.create_check_constraint(f"{table}_kind", table, "kind IN ('box-labels','bottle-labels')")


def downgrade():
    raise RuntimeError("Retained document revisions and cleanup intents must not be discarded.")
