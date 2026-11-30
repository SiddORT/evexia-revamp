"""DDL-free join; the document release does not activate staged Doctor work."""
revision = "0125_document_staged_merge"
down_revision = ("0124_it_order_documents", "0123_finished_staged_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("Order document ownership and history must be retained.")
