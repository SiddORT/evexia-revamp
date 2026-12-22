"""Record whether each Best Practices revision was saved as published or draft."""
import sqlalchemy as sa
from alembic import op

revision = "0157_best_practice_publication"
down_revision = "0156_best_practices_library"
branch_labels = depends_on = None


def upgrade():
    # No default or backfill: earlier publication states were never recorded.
    op.add_column("best_practice_revisions", sa.Column("published", sa.Boolean(), nullable=True))


def downgrade():
    op.drop_column("best_practice_revisions", "published")
