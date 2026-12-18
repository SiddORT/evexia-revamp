"""Add stock_movement.edit permission and in_house_postings revision support."""
import re
from alembic import op
import sqlalchemy as sa

revision = "0152_movement_edit"
down_revision = "0151_manual_consumption"
branch_labels = depends_on = None

ADDED_PERMISSIONS = ("stock_movement.edit",)


def upgrade():
    connection = op.get_bind()
    previous = connection.scalar(sa.text("""
        SELECT pg_get_expr(conbin, conrelid) FROM pg_constraint
        WHERE conrelid='custom_roles'::regclass AND conname='ck_custom_roles_permissions'
    """))
    if not previous or "permissions" not in previous:
        raise RuntimeError("Expected predecessor permission contract is missing")
    filtered = "permissions"
    for key in ADDED_PERMISSIONS:
        filtered = f"array_remove({filtered}, '{key}'::varchar)"
    parts = re.split(r"('(?:[^']|'')*')", previous)
    predicate = "".join(
        re.sub(r"\bpermissions\b", lambda _: f"({filtered})", part)
        if index % 2 == 0 else part
        for index, part in enumerate(parts)
    )
    op.drop_constraint("ck_custom_roles_permissions", "custom_roles", type_="check")
    op.create_check_constraint(
        "ck_custom_roles_permissions",
        "custom_roles",
        f"({predicate}) AND cardinality(permissions) <= 512 AND array_position(permissions, NULL) IS NULL",
    )
    connection.execute(sa.text("""
        UPDATE custom_roles
        SET permissions = array_append(permissions, 'stock_movement.edit'::varchar)
        WHERE 'stock_movement.create' = ANY(permissions)
          AND NOT ('stock_movement.edit' = ANY(permissions))
    """))

    op.add_column(
        "in_house_postings",
        sa.Column("revision", sa.Integer(), nullable=False, server_default="1"),
    )
    op.add_column(
        "in_house_postings",
        sa.Column("is_reversal", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.drop_constraint("uq_reserve_posting", "in_house_postings", type_="unique")
    op.create_unique_constraint(
        "uq_reserve_posting",
        "in_house_postings",
        ["movement_id", "reserve_id", "location_id", "revision", "is_reversal"],
    )


def downgrade():
    raise RuntimeError("Movement edit permission and revision postings require a reviewed preservation plan; downgrade refused.")
