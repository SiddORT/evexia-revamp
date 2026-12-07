"""PREPARED ONLY: an explicit protected-Admin parent for MR reporting.

Independent successor of the approved Allergy Results schema. Do not apply
upgrade heads: unrelated consent/revision branches remain separately staged.
Adds no parent links and changes no existing business records.
"""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql

revision = "0136_mr_reporting_admin"
down_revision = "0135_allergy_results"
branch_labels = depends_on = None


def upgrade():
    op.add_column("mr_directory", sa.Column("reportingAdminId", postgresql.UUID(as_uuid=True), nullable=True))
    op.create_foreign_key("fk_mr_reporting_admin", "mr_directory", "users",
                          ["reportingAdminId"], ["id"], ondelete="RESTRICT")
    op.create_index("ix_mr_directory_reportingAdminId", "mr_directory", ["reportingAdminId"])
    op.drop_constraint("ck_mr_manager_kind", "mr_directory", type_="check")
    op.create_check_constraint("ck_mr_manager_kind", "mr_directory",
                              'num_nonnulls("reportingManagerId","reportingStaffId","reportingAdminId") <= 1')
    # Both MR and Admin parent labels use the already encrypted parent snapshot
    # slot. Existing ciphertext/AAD and historical crypto inventories are intact.
    op.drop_constraint("ck_mr_manager_snapshot", "mr_directory", type_="check")
    op.create_check_constraint("ck_mr_manager_snapshot", "mr_directory",
        '("reportingManagerId" IS NULL AND "reportingAdminId" IS NULL) = (reporting_manager_name_ciphertext IS NULL)')
    op.execute("""
      CREATE FUNCTION mr_reporting_admin_guard() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF NEW."reportingAdminId" IS NOT NULL THEN
          IF TG_OP='UPDATE' THEN
            IF NEW."reportingAdminId" IS NOT DISTINCT FROM OLD."reportingAdminId" THEN
              RETURN NEW;
            END IF;
          END IF;
          PERFORM 1 FROM users WHERE id=NEW."reportingAdminId"
            AND is_protected_system_admin AND system_role='super_admin' AND is_active
            FOR SHARE;
          IF NOT FOUND THEN
            RAISE EXCEPTION 'Reporting Admin must be the active protected system account'
              USING ERRCODE='23514';
          END IF;
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER mr_reporting_admin_guard BEFORE INSERT OR UPDATE OF "reportingAdminId"
        ON mr_directory FOR EACH ROW EXECUTE FUNCTION mr_reporting_admin_guard();
    """)


def downgrade():
    # Dropping the column would silently erase saved Admin parent relationships.
    raise RuntimeError("Saved reporting relationships require a reviewed preservation plan.")
