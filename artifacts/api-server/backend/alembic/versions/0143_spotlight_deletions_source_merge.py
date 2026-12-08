"""Source-only join of Spotlight deletions and the existing Alembic head.

Keeps a single Alembic head without activating unrelated staged branches.
"""

revision = "0143_spotlight_deletions_source_merge"
down_revision = ("0141_episodes_source_merge", "0142_spotlight_deletions")
branch_labels = depends_on = None


def upgrade():
    pass


def downgrade():
    pass
