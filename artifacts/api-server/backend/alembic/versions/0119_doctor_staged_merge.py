"""Join optional staged ancestry without activating staged features on the main path."""
revision = "0119_doctor_staged_merge"
down_revision = ("0118_doctor_invitations", "0117_history_staged_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("Doctor identity history must be retained.")
