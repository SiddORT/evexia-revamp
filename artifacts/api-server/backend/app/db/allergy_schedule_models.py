"""Scheduling metadata; personal evidence and original recipients are encrypted."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class AllergyAppointment(Base):
    __tablename__ = "allergy_appointments"
    __table_args__ = (
        UniqueConstraint("created_by", "request_id", name="uq_allergy_actor_request"),
        CheckConstraint("status IN ('pending','confirmed','rejected')", name="ck_allergy_status"),
        CheckConstraint("created_by=doctor_user_id", name="ck_allergy_creator"),
        CheckConstraint("(status='pending' AND version=1 AND confirmed_by IS NULL AND confirmed_at IS NULL AND rejected_by IS NULL AND rejected_at IS NULL) OR "
                        "(status='confirmed' AND version=2 AND confirmed_by=mr_user_id AND confirmed_at IS NOT NULL AND rejected_by IS NULL AND rejected_at IS NULL) OR "
                        "(status='rejected' AND version=2 AND rejected_by=mr_user_id AND rejected_at IS NOT NULL AND confirmed_by IS NULL AND confirmed_at IS NULL)",
                        name="ck_allergy_transition"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_allergy_cipher"),
        Index("ix_allergy_doctor_month", "doctor_id", "scheduled_at", "id"),
        Index("ix_allergy_mr_month", "mr_id", "scheduled_at", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    request_id: Mapped[uuid.UUID] = mapped_column(nullable=False)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    mr_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("mr_profiles.id"))
    doctor_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    mr_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    scheduled_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    status: Mapped[str] = mapped_column(String(10), default="pending")
    version: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    confirmed_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    confirmed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    rejected_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    rejected_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)


class AllergyAppointmentEvent(Base):
    __tablename__ = "allergy_appointment_events"
    __table_args__ = (
        UniqueConstraint("appointment_id", "event", name="uq_allergy_event"),
        CheckConstraint("event IN ('allergy_test_scheduled','allergy_test_confirmed')", name="ck_allergy_event"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    appointment_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("allergy_appointments.id"))
    event: Mapped[str] = mapped_column(String(32))
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("email_attempts.id"), unique=True)
