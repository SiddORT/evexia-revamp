"""Add nullable encrypted split-address columns to vendors without backfilling legacy rows.

Existing registeredAddress_ciphertext values remain intact. NULL split-address
ciphertexts represent pre-migration legacy vendors until edited with split fields.
"""
from alembic import op
import sqlalchemy as sa

revision = "0149_vendor_split_address"
down_revision = "0148_doctor_partial_location"
branch_labels = depends_on = None

ADDRESS_FIELDS = ("pincode", "country", "state", "city", "addressLine1", "addressLine2")


def upgrade():
    for field in ADDRESS_FIELDS:
        col = f"{field}_ciphertext"
        op.add_column("vendors", sa.Column(col, sa.Text(), nullable=True))
        op.create_check_constraint(
            f"ck_vendor_{field}_cipher",
            "vendors",
            f'"{col}" IS NULL OR "{col}" LIKE \'v1:%\'',
        )


def downgrade():
    raise RuntimeError("Saved vendor split addresses require a reviewed preservation plan; downgrade refused.")
