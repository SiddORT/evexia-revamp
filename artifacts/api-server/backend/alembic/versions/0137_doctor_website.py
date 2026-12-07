"""PREPARED ONLY: optional encrypted Doctor website; no record backfill.

Independent of the separately staged editing/download and reporting branches.
Activation requires a coordinated operator decision; do not upgrade heads.
NULL ciphertext means no saved website, not an inferred website.
"""
from alembic import op
import sqlalchemy as sa

revision = "0137_doctor_website"
down_revision = "0136_allergy_consent_merge"
branch_labels = depends_on = None


def upgrade():
    op.add_column("doctor_directory", sa.Column("website_ciphertext", sa.Text(), nullable=True))
    op.create_check_constraint("ck_doctor_website_cipher", "doctor_directory",
                               "website_ciphertext IS NULL OR website_ciphertext LIKE 'v1:%'")


def downgrade():
    raise RuntimeError("Saved Doctor websites require a reviewed preservation plan; downgrade refused.")
