"""Allow symptom.import and symptom.export grants on custom_roles without altering saved roles."""
import re
from alembic import op
import sqlalchemy as sa

revision = "0146_symptom_transfer_permissions"
down_revision = "0145_doctor_invoice_detailed"
branch_labels = depends_on = None

ADDED_PERMISSIONS = ("symptom.import", "symptom.export")


def upgrade():
    # Preserve the predecessor permission contract for all existing keys and
    # admit only symptom.import / symptom.export without mutating saved roles.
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


def downgrade():
    raise RuntimeError("Symptom transfer permission grants must not be silently dropped on downgrade.")
