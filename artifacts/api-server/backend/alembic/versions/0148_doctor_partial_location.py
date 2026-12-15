"""Allow top-down partial Doctor locations (Zone-only and Zone+HQ) alongside complete and legacy locations.

Preserves all existing rows and still forbids orphan child selections (HQ without Zone, Area without HQ).
"""
from alembic import op
import sqlalchemy as sa

revision = "0148_doctor_partial_location"
down_revision = "0147_hsn_transfer_permissions"
branch_labels = depends_on = None

HIERARCHY_CHECK = '("hqId" IS NULL OR "zoneId" IS NOT NULL) AND ("areaId" IS NULL OR "hqId" IS NOT NULL)'
COMPLETE_CHECK = (
    '("zoneId" IS NULL AND "hqId" IS NULL AND "areaId" IS NULL) OR '
    '("zoneId" IS NOT NULL AND "hqId" IS NOT NULL AND "areaId" IS NOT NULL)'
)


def upgrade():
    op.drop_constraint("ck_doctor_location_complete", "doctor_directory", type_="check")
    op.create_check_constraint("ck_doctor_location_hierarchy", "doctor_directory", HIERARCHY_CHECK)


def downgrade():
    if op.get_bind().scalar(sa.text(
        'SELECT EXISTS (SELECT 1 FROM doctor_directory WHERE "zoneId" IS NOT NULL AND ("hqId" IS NULL OR "areaId" IS NULL))'
    )):
        raise RuntimeError("Saved doctors use partial Zone or Zone+HQ locations; resolve them before downgrading.")
    op.drop_constraint("ck_doctor_location_hierarchy", "doctor_directory", type_="check")
    op.create_check_constraint("ck_doctor_location_complete", "doctor_directory", COMPLETE_CHECK)
