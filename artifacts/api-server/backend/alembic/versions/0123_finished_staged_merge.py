"""DDL-free join; no activation or operational verification in this delivery."""
revision = "0123_finished_staged_merge"
down_revision = ("0122_it_finished_inventory", "0121_doctor_release_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("Finished-unit history must be retained.")
