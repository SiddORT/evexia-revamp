"""Separate physical IT units; original contents and lifecycle evidence encrypted."""
import uuid
from datetime import date, datetime
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, Index
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class FinishedUnit(Base):
    __tablename__ = "inventory_finished_units"
    __table_args__ = (
        UniqueConstraint("source_order_id", "source_suborder", name="uq_finished_source"),
        CheckConstraint("status IN ('available','used','disposal','disposed')", name="ck_finished_status"),
        CheckConstraint("version > 0", name="ck_finished_version"),
        Index("ix_finished_match", "formula_index", "status", "expiry", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    source_order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("immunotherapy_orders.id"), index=True)
    source_suborder: Mapped[str] = mapped_column(String(100))
    formula_index: Mapped[str] = mapped_column(String(64), index=True)
    status: Mapped[str] = mapped_column(String(12), index=True)
    version: Mapped[int] = mapped_column(Integer)
    expiry: Mapped[date] = mapped_column(Date, index=True)
    returned_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    registered_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    source_kind: Mapped[str] = mapped_column(String(20), default="return", server_default="return")
    destination_order_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("immunotherapy_orders.id"))
    destination_suborder: Mapped[str | None] = mapped_column(String(100))
    payload_ciphertext: Mapped[str] = mapped_column(Text)


class FinishedEvent(Base):
    __tablename__ = "inventory_finished_events"
    __table_args__ = (UniqueConstraint("unit_id", "version", name="uq_finished_event_version"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    unit_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("inventory_finished_units.id"), index=True)
    version: Mapped[int] = mapped_column(Integer)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    event_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("audit_events.id"), unique=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)


class FinishedReturn(Base):
    """Prospective return reconciliation, never a historical availability backfill."""
    __tablename__ = "inventory_finished_returns"
    order_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("immunotherapy_orders.id"), primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
