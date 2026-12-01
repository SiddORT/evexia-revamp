"""STAGED ONLY: terminal cancellation, exact outcomes and non-return finished origin.

No data adoption, role grants, startup hooks or live cancellation.
"""
from alembic import op
import sqlalchemy as sa
import re

revision = "0127_order_cancellation"
down_revision = ("0126_admin_inventory_pricing", "0126_it_bottle_labels")
branch_labels = depends_on = None

STATUSES = {
    "immunotherapy_orders": ("ck_imm_status", "'Confirmed','Approved','In process','Shipped','Delivered','Rejected','Returned','Cancelled'"),
    "kits_orders": ("ck_kits_status", "'Confirmed','In process','Shipped','Delivered','Rejected','Returned','Cancelled'"),
    "spt_orders": ("ck_spt_status", "'Draft','Saved','Approved','In process','Shipped','Delivered','Returned','Rejected','Cancelled'"),
    "lupin_orders": ("ck_lupin_status", "'Confirmed','Approved','In process','Shipped','Delivered','Rejected','Returned','Cancelled'"),
}


def upgrade():
    for table, (name, values) in STATUSES.items():
        op.drop_constraint(name, table, type_="check")
        op.create_check_constraint(name, table, f"status IN ({values})")
    # Preserve the predecessor's frozen permission predicate exactly for all
    # existing keys; strip ONLY these four additions before applying it.
    # Existing arrays are not updated and gain no implicit grants.
    connection = op.get_bind()
    previous = connection.scalar(sa.text("""
        SELECT pg_get_expr(conbin, conrelid) FROM pg_constraint
        WHERE conrelid='custom_roles'::regclass AND conname='ck_custom_roles_permissions'
    """))
    if not previous or "permissions" not in previous:
        raise RuntimeError("Expected predecessor permission contract is missing")
    filtered = "permissions"
    for family in ("immunotherapy", "kits", "spt", "lupin"):
        filtered = f"array_remove({filtered}, '{family}.cancel'::varchar)"
    # Replace identifier tokens only, never grant names inside SQL literals
    # (for example 'permissions.view').
    parts = re.split(r"('(?:[^']|'')*')", previous)
    predicate = "".join(re.sub(r"\bpermissions\b", lambda _: f"({filtered})", part)
                        if index % 2 == 0 else part for index, part in enumerate(parts))
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint("ck_custom_roles_permissions", "custom_roles",
        predicate + " AND cardinality(permissions) <= 512")
    op.create_table("order_cancellation_requests",
        sa.Column("key", sa.Uuid(), primary_key=True),
        sa.Column("actor_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(20), nullable=False),
        sa.Column("order_id", sa.Uuid(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        sa.CheckConstraint("kind IN ('immunotherapy','kits','spt','lupin')", name="ck_cancellation_kind"),
        sa.CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_cancellation_cipher"))
    op.create_index("ix_order_cancellation_requests_order_id", "order_cancellation_requests", ["order_id"])
    op.execute("""
        CREATE FUNCTION guard_order_cancellation_outcome() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN RAISE EXCEPTION 'Cancellation outcomes are immutable'; END $$;
        CREATE TRIGGER order_cancellation_outcomes_immutable BEFORE UPDATE OR DELETE
        ON order_cancellation_requests FOR EACH ROW EXECUTE FUNCTION guard_order_cancellation_outcome();
        CREATE FUNCTION guard_cancelled_order() RETURNS trigger LANGUAGE plpgsql AS $$
        BEGIN
          IF OLD.status = 'Cancelled' THEN
            RAISE EXCEPTION 'Cancelled orders are terminal and immutable';
          END IF;
          IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
          RETURN NEW;
        END $$;
    """)
    for table in STATUSES:
        op.execute(f"CREATE TRIGGER {table}_cancelled_terminal BEFORE UPDATE OR DELETE ON {table} "
                   "FOR EACH ROW EXECUTE FUNCTION guard_cancelled_order()")
    op.alter_column("inventory_finished_units", "returned_at", nullable=True)
    op.add_column("inventory_finished_units", sa.Column("registered_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("inventory_finished_units", sa.Column("source_kind", sa.String(20), nullable=False, server_default="return"))
    op.create_check_constraint("ck_finished_origin", "inventory_finished_units",
        "(source_kind='return' AND returned_at IS NOT NULL) OR "
        "(source_kind='cancellation' AND registered_at IS NOT NULL)")


def downgrade():
    raise RuntimeError("Cancellation evidence and physical identities must not be discarded.")
