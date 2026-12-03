"""Independent retained Abroad letter capability. No queueing or backfill."""
from alembic import op

revision = "0131_it_abroad_letter"
down_revision = "0130_it_shipping_address"
branch_labels = depends_on = None


def upgrade():
    from app.services.immunotherapy_document_schema import verified_kinds
    if not verified_kinds(op.get_bind(), shipping=True):
        raise RuntimeError("Recognized shipping/label capability required; reconcile staged ancestry separately.")
    for table in ("imm_label_states", "imm_document_objects"):
        op.drop_constraint(f"{table}_kind", table, type_="check")
        op.create_check_constraint(f"{table}_kind", table,
            "kind IN ('box-labels','bottle-labels','shipping-address','abroad-letter')")


def downgrade():
    raise RuntimeError("Retained Abroad letter revisions and recoverable cleanup intents must not be discarded.")
