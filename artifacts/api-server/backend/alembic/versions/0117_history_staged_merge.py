"""Join the optional staged ancestry without activating it on the main path."""
revision = "0117_history_staged_merge"
down_revision = ("0116_achievement_history", "0115_free_kit_staged_merge")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    raise RuntimeError("History evidence must be retained.")
