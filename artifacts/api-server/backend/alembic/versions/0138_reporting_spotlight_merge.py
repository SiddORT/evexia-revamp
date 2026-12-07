"""Source-only join of independently staged reporting and Spotlight branches.

No schema, data, approval or development-target change is made by this node.
Executing it would require both staged ancestries; do not upgrade to this head
as a substitute for separately scoped feature activation.
"""

revision = "0138_reporting_spotlight_merge"
down_revision = ("0136_mr_reporting_admin", "0137_spotlight_revisions_downloads")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
