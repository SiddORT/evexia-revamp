"""Add one independent retained document kind; no generation or backfill.

Prepared only. Does not change the coordinated development target. Applying
this full successor also requires separate approval of its staged ancestry.
"""
from alembic import op

revision = "0130_it_shipping_address"
down_revision = "0129_stellergo_templates"
branch_labels = depends_on = None


def upgrade():
    from app.services.immunotherapy_document_schema import verified_kinds
    connection = op.get_bind()
    if not verified_kinds(connection):
        raise RuntimeError("Recognized box/bottle schema required before shipping support; reconcile prerequisites separately.")
    for table in ("imm_label_states", "imm_document_objects"):
        op.drop_constraint(f"{table}_kind", table, type_="check")
        op.create_check_constraint(f"{table}_kind", table,
                                   "kind IN ('box-labels','bottle-labels','shipping-address')")


def downgrade():
    raise RuntimeError("Retained shipping revisions and cleanup intents must not be discarded.")
