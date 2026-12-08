"""Append-only authored versions and retry receipts; original rows remain immutable."""
import uuid
from datetime import date as CalendarDate, datetime
from sqlalchemy import CheckConstraint, Date, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class TestimonialRevision(Base):
    __tablename__ = "spotlight_revisions"
    __table_args__ = (
        UniqueConstraint("testimonial_id", "version", name="uq_spotlight_revision_version"),
        CheckConstraint("version > 0", name="ck_spotlight_revision_version"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_spotlight_revision_cipher"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"))
    version: Mapped[int] = mapped_column(Integer)
    category_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("product_categories.id"))
    dosage: Mapped[str] = mapped_column(String(2))
    outcome: Mapped[str] = mapped_column(String(10))
    date: Mapped[CalendarDate] = mapped_column(Date)
    rating: Mapped[int] = mapped_column(Integer)
    before_image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_testimonial_images.id"))
    after_image_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_testimonial_images.id"))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class TestimonialEditReceipt(Base):
    __tablename__ = "spotlight_edit_receipts"
    __table_args__ = (UniqueConstraint("testimonial_id", "request_id", name="uq_spotlight_edit_request"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"))
    request_id: Mapped[uuid.UUID] = mapped_column()
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DoctorDownloadHistoryEpoch(Base):
    __tablename__ = "doctor_download_history_epoch"
    __table_args__ = (CheckConstraint("singleton", name="ck_doctor_download_history_singleton"),)
    singleton: Mapped[bool] = mapped_column(primary_key=True, server_default="true")
    started_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class DoctorDownloadBinding(Base):
    __tablename__ = "doctor_download_bindings"
    __table_args__ = (UniqueConstraint("actor_id", "operation_id", name="uq_doctor_download_operation"),)
    download_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("download_logs.id"), primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    operation_id: Mapped[uuid.UUID] = mapped_column()
    testimonial_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("doctor_testimonials.id"), index=True)
    revision_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spotlight_revisions.id"))
    disclosure_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spotlight_disclosures.id"))
    report_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("allergy_reports.id"))
    authorization_digest: Mapped[str] = mapped_column(String(64))


class TestimonialDeletion(Base):
    __tablename__ = "spotlight_deletions"
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"), primary_key=True)
    deleted_by: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    deleted_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
