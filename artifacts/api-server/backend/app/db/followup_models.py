"""Doctor-scoped patient follow-ups with encrypted notes."""
import uuid
from datetime import date, datetime
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class DoctorFollowUp(Base):
    __tablename__ = "doctor_follow_ups"
    __table_args__ = (
        UniqueConstraint("creator_id", "request_id", name="uq_doctor_followup_request"),
        CheckConstraint("followup_time ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'", name="ck_doctor_followup_time"),
        CheckConstraint("mode IN ('Call','Physical Checkup')", name="ck_doctor_followup_mode"),
        CheckConstraint("followup_type IN ('Normal','Allergy Test','Dosage')", name="ck_doctor_followup_type"),
        CheckConstraint(
            "dosage IS NULL OR dosage IN ('PD','DD','B1','B2','B3','B4','B5','B6','B7','B8')",
            name="ck_doctor_followup_dosage",
        ),
        CheckConstraint(
            "notes_ciphertext IS NULL OR notes_ciphertext LIKE 'v1:%'",
            name="ck_doctor_followup_notes_cipher",
        ),
        CheckConstraint("status IN ('Scheduled','Completed','Cancelled')", name="ck_doctor_followup_status"),
        Index("ix_doctor_followup_list", "doctor_id", "followup_date", "followup_time", "id"),
        Index("ix_doctor_followup_patient", "doctor_id", "patient_id", "followup_date", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    request_id: Mapped[uuid.UUID] = mapped_column()
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    followup_date: Mapped[date] = mapped_column(Date)
    followup_time: Mapped[str] = mapped_column(String(5))
    mode: Mapped[str] = mapped_column(String(24))
    followup_type: Mapped[str] = mapped_column(String(24))
    dosage: Mapped[str | None] = mapped_column(String(8), nullable=True)
    notes_ciphertext: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(String(16), default="Scheduled")
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
