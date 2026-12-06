"""Retained appointment-owned reports and version-bound result evidence."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class AllergyConducted(Base):
    __tablename__ = "allergy_conducted"
    appointment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("allergy_appointments.id"), primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    actor_role: Mapped[str] = mapped_column(String(10))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AllergyResultRevision(Base):
    __tablename__ = "allergy_result_revisions"
    __table_args__ = (
        UniqueConstraint("actor_id", "request_id", name="uq_allergy_result_request"),
        CheckConstraint("revision > 0", name="ck_allergy_result_revision"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_result_cipher"),
    )
    appointment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("allergy_appointments.id"), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    id: Mapped[uuid.UUID] = mapped_column(unique=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    actor_role: Mapped[str] = mapped_column(String(10))
    request_id: Mapped[uuid.UUID] = mapped_column()
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)


class AllergyClinicalReview(Base):
    __tablename__ = "allergy_clinical_reviews"
    appointment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("allergy_appointments.id"), primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))


class AllergyReport(Base):
    __tablename__ = "allergy_reports"
    __table_args__ = (
        UniqueConstraint("actor_id", "request_id", name="uq_allergy_report_request"),
        CheckConstraint("state IN ('processing','ready','failed')", name="ck_allergy_report_state"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_report_cipher"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    appointment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("allergy_appointments.id"), index=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    request_id: Mapped[uuid.UUID] = mapped_column()
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    state: Mapped[str] = mapped_column(String(10))
    checksum: Mapped[str] = mapped_column(String(64))
    size: Mapped[int] = mapped_column(Integer)
    payload_ciphertext: Mapped[str] = mapped_column(Text)
