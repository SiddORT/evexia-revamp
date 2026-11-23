"""Independent MR/FY quarterly actuals; append-only replacement evidence."""
from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import UUID

revision = "0116_achievement_history"
down_revision = "0114_free_kit_limits"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    uid = UUID(as_uuid=True)
    columns = []
    checks = []
    for q in ("q1", "q2", "q3", "q4"):
        columns.extend([sa.Column(f"{q}_sales", sa.Numeric()),
                        sa.Column(f"{q}_returns", sa.Numeric())])
        checks.append(sa.CheckConstraint(
            f"({q}_sales IS NULL) = ({q}_returns IS NULL) AND "
            f"({q}_sales IS NULL OR ({q}_sales >= 0 AND {q}_sales <= 999999999999.99 "
            f"AND {q}_sales = trunc({q}_sales, 2) AND {q}_returns >= 0 "
            f"AND {q}_returns <= 999999999999.99 AND {q}_returns = trunc({q}_returns, 2)))",
            name=f"ck_achievement_history_{q}"))
    op.create_table("sales_achievement_history",
        sa.Column("mr_id", uid, sa.ForeignKey("mr_directory.id"), primary_key=True),
        sa.Column("start_year", sa.Integer(), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("request_id", uid, nullable=False, unique=True),
        *columns,
        sa.Column("actor_id", uid, sa.ForeignKey("users.id"), nullable=False),
        sa.Column("recorded_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("start_year BETWEEN 1 AND 9998 AND version >= 1",
                           name="ck_achievement_history_period"), *checks)
    op.execute("""CREATE TRIGGER achievement_history_immutable BEFORE UPDATE OR DELETE
        ON sales_achievement_history FOR EACH ROW EXECUTE FUNCTION inventory_immutable();
        CREATE TRIGGER achievement_history_no_truncate BEFORE TRUNCATE
        ON sales_achievement_history FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();""")
    # Protect every writer, including future imports/direct budget updates.
    op.execute("""CREATE FUNCTION guard_target_history_owner() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF (NEW."mrId" IS DISTINCT FROM OLD."mrId" OR NEW."startYear" IS DISTINCT FROM OLD."startYear")
             AND EXISTS (SELECT 1 FROM sales_achievement_history
                         WHERE mr_id=OLD."mrId" AND start_year=OLD."startYear") THEN
            RAISE EXCEPTION 'Saved achievement history belongs to the original MR and financial year'
              USING ERRCODE='23514', CONSTRAINT='ck_target_history_owner';
          END IF;
          RETURN NEW;
        END $$;
        CREATE TRIGGER sales_target_history_owner BEFORE UPDATE ON sales_targets
          FOR EACH ROW EXECUTE FUNCTION guard_target_history_owner();""")


def downgrade():
    raise RuntimeError("Historical actuals and their correction evidence must be retained.")
