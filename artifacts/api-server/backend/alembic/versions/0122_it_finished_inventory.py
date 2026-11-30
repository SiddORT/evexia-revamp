"""Prepared source only: physical IT bottles, no backfill or raw restocking."""
from alembic import op
import sqlalchemy as sa

revision = "0122_it_finished_inventory"
down_revision = "0120_doctor_email_release"
branch_labels = depends_on = None


def upgrade():
    op.execute("SET LOCAL lock_timeout='5s'")
    op.create_table("inventory_finished_units",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("source_order_id", sa.Uuid(), sa.ForeignKey("immunotherapy_orders.id"), nullable=False),
        sa.Column("source_suborder", sa.String(100), nullable=False),
        sa.Column("formula_index", sa.String(64), nullable=False),
        sa.Column("status", sa.String(12), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("expiry", sa.Date(), nullable=False),
        sa.Column("returned_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("destination_order_id", sa.Uuid(), sa.ForeignKey("immunotherapy_orders.id")),
        sa.Column("destination_suborder", sa.String(100)),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        sa.UniqueConstraint("source_order_id", "source_suborder", name="uq_finished_source"),
        sa.CheckConstraint("status IN ('available','used','disposal','disposed')", name="ck_finished_status"),
        sa.CheckConstraint("version > 0", name="ck_finished_version"))
    for field in ("source_order_id", "formula_index", "status", "expiry"):
        op.create_index(f"ix_inventory_finished_units_{field}", "inventory_finished_units", [field])
    op.create_index("ix_finished_match", "inventory_finished_units", ["formula_index", "status", "expiry", "id"])
    op.create_table("inventory_finished_events",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("unit_id", sa.Uuid(), sa.ForeignKey("inventory_finished_units.id"), nullable=False),
        sa.Column("version", sa.Integer(), nullable=False),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("event_id", sa.Uuid(), sa.ForeignKey("audit_events.id"), nullable=False, unique=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        sa.UniqueConstraint("unit_id", "version", name="uq_finished_event_version"))
    op.create_index("ix_inventory_finished_events_unit_id", "inventory_finished_events", ["unit_id"])
    op.create_table("inventory_finished_returns",
        sa.Column("order_id", sa.Uuid(), sa.ForeignKey("immunotherapy_orders.id"), primary_key=True),
        sa.Column("version", sa.Integer(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False))
    op.alter_column("inventory_expiry_disposals", "source_kind", type_=sa.String(8), existing_type=sa.String(7))
    for table in ("inventory_finished_events", "inventory_finished_returns"):
        op.execute(f"""CREATE TRIGGER {table}_immutable BEFORE UPDATE OR DELETE ON {table}
          FOR EACH ROW EXECUTE FUNCTION inventory_immutable();
          CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE ON {table}
          FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable()""")
    op.execute("""
      CREATE FUNCTION guard_finished_unit() RETURNS trigger LANGUAGE plpgsql AS $$
      BEGIN
        IF TG_OP <> 'UPDATE' THEN RAISE EXCEPTION 'Finished units are retained'; END IF;
        IF (NEW.id,NEW.source_order_id,NEW.source_suborder,NEW.formula_index,NEW.expiry,NEW.payload_ciphertext)
            IS DISTINCT FROM (OLD.id,OLD.source_order_id,OLD.source_suborder,OLD.formula_index,OLD.expiry,OLD.payload_ciphertext)
            OR NEW.version <> OLD.version + 1
            OR NOT ((OLD.status='available' AND NEW.status IN ('used','disposal'))
                    OR (OLD.status='used' AND NEW.status='available')
                    OR (OLD.status='disposal' AND NEW.status='disposed')) THEN
          RAISE EXCEPTION 'Invalid finished-unit transition or immutable source change';
        END IF;
        IF NEW.status='used' AND (NEW.destination_order_id IS NULL OR NEW.destination_suborder IS NULL) THEN
          RAISE EXCEPTION 'Finished use needs an exact destination';
        END IF;
        RETURN NEW;
      END $$;
      CREATE TRIGGER finished_unit_guard BEFORE UPDATE OR DELETE ON inventory_finished_units
        FOR EACH ROW EXECUTE FUNCTION guard_finished_unit();
      CREATE TRIGGER finished_unit_no_truncate BEFORE TRUNCATE ON inventory_finished_units
        FOR EACH STATEMENT EXECUTE FUNCTION inventory_immutable();
    """)


def downgrade():
    raise RuntimeError("Finished bottle provenance and lifecycle must be retained.")
