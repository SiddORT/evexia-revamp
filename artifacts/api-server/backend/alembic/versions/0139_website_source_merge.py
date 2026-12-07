"""Source-only join; does not authorize activation of either staged ancestry.

Keep the development target and separately scoped operator procedures pinned.
Do not upgrade to this source head to restore a running preview.
"""

revision = "0139_website_source_merge"
down_revision = ("0138_reporting_spotlight_merge", "0137_doctor_website")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
