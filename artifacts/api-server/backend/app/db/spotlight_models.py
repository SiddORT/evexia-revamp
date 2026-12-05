"""Private Doctor testimonials; no public or management projection."""
import uuid
from datetime import date as CalendarDate, datetime
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Index, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class DoctorTestimonial(Base):
    __tablename__ = "doctor_testimonials"
    __table_args__ = (
        UniqueConstraint("creator_id", "request_id", name="uq_spotlight_request"),
        CheckConstraint("dosage IN ('PD','DD','B1','B2','B3','B4','B5','B6','B7','B8')", name="ck_spotlight_dosage"),
        CheckConstraint("outcome IN ('Successful','Ongoing','Paused')", name="ck_spotlight_outcome"),
        CheckConstraint("rating BETWEEN 1 AND 5", name="ck_spotlight_rating"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_spotlight_cipher"),
        Index("ix_spotlight_owner_page", "creator_id", "doctor_id", "created_at", "id"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    request_id: Mapped[uuid.UUID] = mapped_column(nullable=False)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_categories.id"))
    dosage: Mapped[str] = mapped_column(String(2))
    outcome: Mapped[str] = mapped_column(String(10))
    date: Mapped[CalendarDate] = mapped_column(Date)
    rating: Mapped[int] = mapped_column(Integer)
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class SpotlightImage(Base):
    __tablename__ = "doctor_testimonial_images"
    __table_args__ = (
        UniqueConstraint("testimonial_id", "slot", name="uq_spotlight_image_slot"),
        CheckConstraint("slot IS NULL OR slot IN ('before','after')", name="ck_spotlight_slot"),
        CheckConstraint("(testimonial_id IS NULL) = (slot IS NULL)", name="ck_spotlight_attachment"),
        CheckConstraint("state IN ('uploading','verified','quarantined','rejected')", name="ck_spotlight_image_state"),
        CheckConstraint("scanner_status IN ('pending','clean','infected','unavailable','error')", name="ck_spotlight_scan"),
        CheckConstraint("size BETWEEN 0 AND 5242880", name="ck_spotlight_image_size"),
        CheckConstraint("content_type IN ('image/jpeg','image/png','image/webp')", name="ck_spotlight_media"),
        CheckConstraint("state <> 'verified' OR (size > 0 AND checksum IS NOT NULL AND checksum ~ '^[0-9a-f]{64}$' AND scanner_status='clean')", name="ck_spotlight_verified"),
        CheckConstraint("object_key ~ ('^spotlight/' || doctor_id::text || '/images/' || id::text || '\\.(jpg|png|webp)$')", name="ck_spotlight_key"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), index=True)
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    testimonial_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_testimonials.id"), index=True)
    slot: Mapped[str | None] = mapped_column(String(6))
    object_key: Mapped[str] = mapped_column(String(180), unique=True)
    content_type: Mapped[str] = mapped_column(String(20))
    state: Mapped[str] = mapped_column(String(12), default="uploading")
    scanner_status: Mapped[str] = mapped_column(String(12), default="pending")
    size: Mapped[int] = mapped_column(Integer, default=0)
    checksum: Mapped[str | None] = mapped_column(String(64))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
