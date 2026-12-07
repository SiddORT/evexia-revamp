"""Private clinical episodes and a separately permissioned nonclinical catalogue."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, Computed, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class Symptom(Base):
    __tablename__ = "symptoms"
    __table_args__ = (
        UniqueConstraint("normalized_name", name="uq_symptoms_name"),
        UniqueConstraint("created_by", "request_id", name="uq_symptoms_request"),
        CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="ck_symptoms_name"),
        CheckConstraint("status IN ('Active','Inactive')", name="ck_symptoms_status"),
        CheckConstraint("version >= 1", name="ck_symptoms_version"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    name: Mapped[str] = mapped_column(String(200))
    normalized_name: Mapped[str] = mapped_column(String(200), Computed("lower(btrim(name))", persisted=True))
    status: Mapped[str] = mapped_column(String(8))
    version: Mapped[int] = mapped_column(Integer, default=1)
    request_id: Mapped[uuid.UUID] = mapped_column()
    creation_payload: Mapped[str] = mapped_column(Text)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DoctorEpisode(Base):
    __tablename__ = "doctor_episodes"
    __table_args__ = (
        UniqueConstraint("creator_id", "request_id", name="uq_episode_request"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_episode_cipher"),
        Index("ix_episode_patient_page", "doctor_id", "patient_id", "created_at", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    request_id: Mapped[uuid.UUID] = mapped_column()
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class EpisodeImage(Base):
    __tablename__ = "doctor_episode_images"
    __table_args__ = (
        CheckConstraint("state IN ('uploading','verified','quarantined','rejected')", name="ck_episode_image_state"),
        CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_episode_scan"),
        CheckConstraint("size BETWEEN 0 AND 5242880", name="ck_episode_image_size"),
        CheckConstraint("content_type IN ('image/jpeg','image/png','image/webp')", name="ck_episode_media"),
        CheckConstraint("state <> 'verified' OR (size > 0 AND checksum ~ '^[0-9a-f]{64}$' AND checksum IS NOT NULL AND scanner_status='clean')", name="ck_episode_verified"),
        CheckConstraint("episode_id IS NULL OR (state='verified' AND scanner_status='clean')", name="ck_episode_attached"),
        CheckConstraint("object_key ~ ('^episodes/' || doctor_id::text || '/images/' || id::text || '\\.(jpg|png|webp)$')", name="ck_episode_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    episode_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_episodes.id"), index=True)
    object_key: Mapped[str] = mapped_column(String(180), unique=True)
    content_type: Mapped[str] = mapped_column(String(20))
    state: Mapped[str] = mapped_column(String(12))
    scanner_status: Mapped[str] = mapped_column(String(12))
    size: Mapped[int] = mapped_column(Integer, default=0)
    checksum: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
