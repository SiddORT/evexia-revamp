"""Explicit mappings for 0124 and its separately approved kind extension.

No DDL, worker activation or bottle-to-box fallback. Supplemental capability
requires a full known shape, not the mere presence of a kind column.
Separate metadata keeps predecessor mappings out of schema generation.
"""
import uuid
from datetime import datetime

from sqlalchemy import DateTime, Integer, String, Text, literal, text
from sqlalchemy.orm import DeclarativeBase, Mapped, column_property, mapped_column

from app.db.immunotherapy_document_models import ImmLabelState, ImmDocumentObject


class _BoxBase(DeclarativeBase):
    pass


class BoxLabelState(_BoxBase):
    __tablename__ = "imm_label_states"
    order_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    kind: Mapped[str] = column_property(literal("box-labels"))
    revision: Mapped[uuid.UUID] = mapped_column()
    fingerprint: Mapped[str] = mapped_column(String(64))
    input_ciphertext: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(16))
    error: Mapped[str | None] = mapped_column(String(200))
    attempts: Mapped[int] = mapped_column(Integer)
    lease_token: Mapped[uuid.UUID | None] = mapped_column()
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_attempt: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    active_object: Mapped[uuid.UUID | None] = mapped_column()


class BoxDocumentObject(_BoxBase):
    __tablename__ = "imm_document_objects"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    order_id: Mapped[uuid.UUID] = mapped_column()
    kind: Mapped[str] = column_property(literal("box-labels"))
    key: Mapped[str] = mapped_column(String(200))
    state: Mapped[str] = mapped_column(String(16))
    checksum: Mapped[str | None] = mapped_column(String(64))
    size: Mapped[int | None] = mapped_column(Integer)
    retry_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))


def document_models(db):
    """Only the exact declared predecessor can use its box-only projection."""
    revisions = db.execute(text("SELECT version_num FROM alembic_version")).scalars().all()
    if revisions != ["0124_it_order_documents"]:
        return ImmLabelState, ImmDocumentObject
    count = db.scalar(text("""
        SELECT count(*) FROM information_schema.columns
        WHERE table_schema='public'
          AND table_name IN ('imm_label_states','imm_document_objects')
          AND column_name='kind'
    """))
    if count == 2:
        from app.services.immunotherapy_document_schema import verified_kinds
        if verified_kinds(db.connection()):
            return ImmLabelState, ImmDocumentObject
    if count:
        from app.services.immunotherapy import ImmError
        raise ImmError("The declared box-only document schema has unexpected kind columns.",
                       503, "imm_document_schema")
    return BoxLabelState, BoxDocumentObject


def supports_kind(db, kind):
    if kind not in ("box-labels", "bottle-labels", "shipping-address", "abroad-letter"):
        raise ValueError("Unsupported document kind")
    state_model, _ = document_models(db)
    if kind in ("shipping-address", "abroad-letter"):
        if state_model is BoxLabelState:
            return False
        from app.services.immunotherapy_document_schema import verified_kinds
        return verified_kinds(db.connection(), shipping=True, abroad=kind == "abroad-letter")
    return kind == "box-labels" or state_model is ImmLabelState
