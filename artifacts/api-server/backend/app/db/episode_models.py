"""Private clinical episodes and a separately permissioned nonclinical catalogue."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, Computed, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class BestPracticeItem(Base):
    __tablename__ = "best_practice_items"
    __table_args__ = (
        CheckConstraint("state IN ('draft','published','archived')", name="ck_best_practice_item_state"),
        CheckConstraint("version >= 1", name="ck_best_practice_item_version"),
        Index("ix_best_practice_items_state_updated", "state", "updated_at", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    current_revision_id: Mapped[uuid.UUID] = mapped_column(
        ForeignKey("best_practice_revisions.id", name="fk_best_practice_items_current_revision",
                   deferrable=True, initially="DEFERRED"), nullable=False)
    state: Mapped[str] = mapped_column(String(12), default="draft", nullable=False)
    version: Mapped[int] = mapped_column(Integer, default=1, nullable=False)
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    updated_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), onupdate=func.now())


class BestPracticeRevision(Base):
    __tablename__ = "best_practice_revisions"
    __table_args__ = (
        UniqueConstraint("item_id", "number", name="uq_best_practice_revision_number"),
        CheckConstraint("kind IN ('faq','video_link','video_upload','pdf')", name="ck_best_practice_revision_kind"),
        CheckConstraint("length(btrim(title)) BETWEEN 1 AND 200", name="ck_best_practice_revision_title"),
        CheckConstraint("number >= 1", name="ck_best_practice_revision_number"),
        Index("ix_best_practice_revisions_item_number", "item_id", "number"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("best_practice_items.id"), nullable=False)
    number: Mapped[int] = mapped_column(Integer, nullable=False)
    kind: Mapped[str] = mapped_column(String(16), nullable=False)
    title: Mapped[str] = mapped_column(String(200), nullable=False)
    body: Mapped[str | None] = mapped_column(Text)
    video_url: Mapped[str | None] = mapped_column(String(2048))
    attachment_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("best_practice_attachments.id"))
    audience_all: Mapped[bool] = mapped_column(nullable=False, default=True)
    # How this revision was saved; NULL for revisions saved before it was recorded.
    published: Mapped[bool | None] = mapped_column()
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class BestPracticeAudience(Base):
    __tablename__ = "best_practice_audiences"
    __table_args__ = (
        Index("ix_best_practice_audiences_doctor", "doctor_id", "revision_id"),
    )
    revision_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("best_practice_revisions.id"), primary_key=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"), primary_key=True)


class BestPracticeAttachment(Base):
    __tablename__ = "best_practice_attachments"
    __table_args__ = (
        CheckConstraint("state IN ('uploading','quarantined','verified','rejected')", name="ck_best_practice_attachment_state"),
        CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_best_practice_attachment_scan"),
        CheckConstraint("content_type IN ('application/pdf','video/mp4','video/webm')", name="ck_best_practice_attachment_type"),
        CheckConstraint("size BETWEEN 0 AND 104857600", name="ck_best_practice_attachment_size"),
        CheckConstraint("checksum IS NULL OR checksum ~ '^[0-9a-f]{64}$'", name="ck_best_practice_attachment_checksum"),
        CheckConstraint("state <> 'verified' OR (size > 0 AND checksum IS NOT NULL AND scanner_status='clean')",
                        name="ck_best_practice_attachment_verified"),
        CheckConstraint("object_key ~ ('^best-practices/' || id::text || '\\.(pdf|mp4|webm)$')",
                        name="ck_best_practice_attachment_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("best_practice_items.id"))
    object_key: Mapped[str] = mapped_column(String(180), unique=True, nullable=False)
    display_name: Mapped[str] = mapped_column(String(255), nullable=False)
    content_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    checksum: Mapped[str | None] = mapped_column(String(64))
    uploader_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    state: Mapped[str] = mapped_column(String(16), default="uploading", nullable=False)
    scanner_status: Mapped[str] = mapped_column(String(16), default="pending", nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class BestPracticeProgress(Base):
    __tablename__ = "best_practice_progress"
    __table_args__ = (
        CheckConstraint("completed_at IS NULL OR opened_at IS NOT NULL", name="ck_best_practice_progress_completion"),
        Index("ix_best_practice_progress_revision", "revision_id", "doctor_id"),
    )
    revision_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("best_practice_revisions.id"), primary_key=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"), primary_key=True)
    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    opened_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    completed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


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


class DoctorCustomSymptom(Base):
    __tablename__ = "doctor_custom_symptoms"
    __table_args__ = (
        UniqueConstraint("doctor_id", "normalized_name", name="uq_doctor_custom_symptoms_doctor_name"),
        CheckConstraint("length(btrim(name)) BETWEEN 1 AND 200", name="ck_doctor_custom_symptoms_name"),
        Index("ix_doctor_custom_symptoms_doctor_id", "doctor_id", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"), nullable=False)
    name: Mapped[str] = mapped_column(String(200), nullable=False)
    normalized_name: Mapped[str] = mapped_column(
        String(200), Computed("lower(btrim(regexp_replace(name, '\\s+', ' ', 'g')))", persisted=True), nullable=False
    )
    created_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class CustomSymptomDecision(Base):
    """Admin decision for one doctor-entered name; a name without a row is waiting."""
    __tablename__ = "custom_symptom_decisions"
    __table_args__ = (
        CheckConstraint("decision IN ('approved','declined')", name="ck_custom_symptom_decisions_decision"),
    )
    normalized_name: Mapped[str] = mapped_column(String(200), primary_key=True)
    decision: Mapped[str] = mapped_column(String(8), nullable=False)
    decided_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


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
