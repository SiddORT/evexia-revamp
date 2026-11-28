import uuid
from datetime import date, datetime
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base
from app.db.models import Timestamps


class PatientDirectory(Timestamps, Base):
    """Clinical directory extension, never promotes existing identity-only owners."""
    __tablename__ = "patient_directory"
    __table_args__ = (
        CheckConstraint("status IN ('active','inactive')", name="ck_patient_directory_status"),
        CheckConstraint("code ~ '^PAT-[A-Z0-9][A-Z0-9-]{1,59}$'", name="ck_patient_code"),
    )
    id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patients.id"), primary_key=True)
    code: Mapped[str] = mapped_column(String(64), unique=True)
    doctorId: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_directory.id"), index=True)
    status: Mapped[str] = mapped_column(String(8))
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))


from app.db.directory_fields import install
install(PatientDirectory)


class PatientAssignmentEvent(Base):
    __tablename__ = "patient_assignment_events"
    __table_args__ = (
        CheckConstraint("kind IN ('baseline','initial','map','change','unmap','owner')",
                        name="ck_patient_assignment_kind"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_patient_assignment_cipher"),
        Index("ix_patient_assignment_timeline", "patient_id", "recorded_at", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    kind: Mapped[str] = mapped_column(String(10))
    actor_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("users.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
