"""Protected append-only ownership evidence, separate from directory history."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text, func
from sqlalchemy.dialects.postgresql import UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class DoctorStaffEmailRelease(Base):
    __tablename__ = "doctor_staff_email_releases"
    __table_args__ = (
        CheckConstraint("identifier_index ~ '^[0-9a-f]{64}$' AND evidence_ciphertext LIKE 'v1:%'",
                        name="ck_doctor_release_encrypted"),
        CheckConstraint("former_user_id <> new_user_id AND actor_id <> former_user_id AND actor_id <> new_user_id",
                        name="ck_doctor_release_distinct"),
    )
    id: Mapped[uuid.UUID] = mapped_column(UUID(as_uuid=True), primary_key=True)
    identifier_index: Mapped[str] = mapped_column(String(64), unique=True)
    staff_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("staff_profiles.id"))
    former_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    new_user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    recorded_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    evidence_ciphertext: Mapped[str] = mapped_column(Text)
