"""Talk to Data chats, usage log and the assignable talk_to_data.use grant."""
import re

from alembic import op
import sqlalchemy as sa
from sqlalchemy.dialects import postgresql as pg

revision = "0164_talk_to_data"
down_revision = "0163_template_toggles"
branch_labels = depends_on = None

ADDED_PERMISSION = "talk_to_data.use"


def upgrade():
    # Admit only the new key; every saved role keeps its exact permissions.
    previous = op.get_bind().scalar(sa.text("""
        SELECT pg_get_expr(conbin, conrelid) FROM pg_constraint
        WHERE conrelid='custom_roles'::regclass AND conname='ck_custom_roles_permissions'
    """))
    if not previous or "permissions" not in previous:
        raise RuntimeError("Expected predecessor permission contract is missing")
    filtered = f"array_remove(permissions, '{ADDED_PERMISSION}'::varchar)"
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

    def stamp(name, nullable=False, default=False):
        return sa.Column(name, sa.DateTime(timezone=True), nullable=nullable,
                         server_default=sa.func.now() if default else None)

    def user_ref():
        return sa.Column("owner_id", pg.UUID(as_uuid=True),
                         sa.ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)

    op.create_table(
        "talk_chats",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        user_ref(),
        sa.Column("title_ciphertext", sa.Text(), nullable=False),
        stamp("created_at", default=True),
        stamp("updated_at", default=True),
        stamp("archived_at", nullable=True),
        stamp("deleted_at", nullable=True),
    )
    op.create_index("ix_talk_chats_owner", "talk_chats", ["owner_id", "updated_at"])
    op.create_table(
        "talk_exchanges",
        sa.Column("id", pg.UUID(as_uuid=True), primary_key=True),
        sa.Column("chat_id", pg.UUID(as_uuid=True),
                  sa.ForeignKey("talk_chats.id", ondelete="RESTRICT"), nullable=False),
        user_ref(),
        sa.Column("status", sa.String(10), nullable=False),
        sa.Column("provider", sa.String(20), nullable=False),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("payload_ciphertext", sa.Text(), nullable=False),
        stamp("created_at"),
        stamp("completed_at", nullable=True),
        sa.CheckConstraint("status IN ('pending','answered','failed')", name="ck_talk_exchange_status"),
    )
    op.create_index("ix_talk_exchanges_chat", "talk_exchanges", ["chat_id", "created_at"])
    op.create_index("ix_talk_exchanges_owner", "talk_exchanges", ["owner_id", "created_at"])
    op.create_index("ix_talk_exchanges_created", "talk_exchanges", ["created_at"])


def downgrade():
    raise RuntimeError("Talk to Data usage records and grants must be preserved; downgrade refused.")
