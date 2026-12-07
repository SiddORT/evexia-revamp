"""Source-only join of staged Episodes and the existing source merge.

This node authorizes no activation or target change. Applying its ancestry
requires a separately reviewed coordinated activation, not upgrade heads.
"""

revision = "0141_episodes_source_merge"
down_revision = ("0139_website_source_merge", "0140_doctor_episodes")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
