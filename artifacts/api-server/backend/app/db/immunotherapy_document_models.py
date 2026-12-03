"""Private order documents. Scope IDs may be reserved before an order is placed."""
import uuid
from datetime import datetime
from sqlalchemy import DateTime, ForeignKey, Integer, String, Text, CheckConstraint, Index, text
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class ImmDocumentScope(Base):
    __tablename__ = "imm_document_scopes"
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patients.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class ImmLabelState(Base):
    __tablename__ = "imm_label_states"
    __table_args__ = (
        CheckConstraint("state IN ('pending','leased','ready','failed','blocked')", name="imm_label_state"),
        CheckConstraint("kind IN ('box-labels','bottle-labels','shipping-address','abroad-letter')", name="imm_label_states_kind"),
        Index("ix_imm_labels_work", "state", "next_attempt"),
    )
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("immunotherapy_orders.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(String(24), primary_key=True, default="box-labels", server_default="box-labels")
    revision: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True))
    fingerprint: Mapped[str] = mapped_column(String(64))
    input_ciphertext: Mapped[str] = mapped_column(Text)
    state: Mapped[str] = mapped_column(String(16))
    error: Mapped[str | None] = mapped_column(String(200))
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    lease_token: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))
    lease_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    next_attempt: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    active_object: Mapped[uuid.UUID | None] = mapped_column(UUID(as_uuid=True))


class ImmDocumentObject(Base):
    __tablename__ = "imm_document_objects"
    __table_args__ = (
        CheckConstraint("state IN ('writing','active','delete')", name="imm_document_object_state"),
        CheckConstraint("kind IN ('box-labels','bottle-labels','shipping-address','abroad-letter')", name="imm_document_objects_kind"),
        Index("uq_imm_document_active", "order_id", "kind", unique=True, postgresql_where=text("state = 'active'")),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("immunotherapy_orders.id"))
    kind: Mapped[str] = mapped_column(String(24), default="box-labels", server_default="box-labels")
    key: Mapped[str] = mapped_column(String(200), unique=True)
    state: Mapped[str] = mapped_column(String(16))
    checksum: Mapped[str | None] = mapped_column(String(64))
    size: Mapped[int | None] = mapped_column(Integer)
    retry_after: Mapped[datetime] = mapped_column(DateTime(timezone=True))
