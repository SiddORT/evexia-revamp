"""Private presentation metadata and append-only consent evidence; no inferred legacy consent."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, Text, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class Disclosure(Base):
    __tablename__ = "spotlight_disclosures"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"), index=True)
    digest: Mapped[str] = mapped_column(String(64))
    template_id: Mapped[str] = mapped_column(String(20))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_spotlight_disclosure_cipher"),)


class Presentation(Base):
    """Rebuildable current pointer only; business facts and evidence are never edited."""
    __tablename__ = "spotlight_presentations"
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"), primary_key=True)
    disclosure_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spotlight_disclosures.id"))
    status: Mapped[str] = mapped_column(String(16), default="Not requested")
    __table_args__ = (CheckConstraint("status IN ('Not requested','Pending','Approved','Declined')",
                                     name="ck_spotlight_consent_status"),)


class ConsentBatch(Base):
    __tablename__ = "spotlight_consent_batches"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    request_id: Mapped[uuid.UUID] = mapped_column()
    input_digest: Mapped[str] = mapped_column(String(64))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (
        UniqueConstraint("creator_id", "request_id", name="uq_spotlight_consent_batch"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_spotlight_batch_cipher"),
    )


class ConsentGroup(Base):
    __tablename__ = "spotlight_consent_groups"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    batch_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spotlight_consent_batches.id"), index=True)
    creator_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    doctor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_directory.id"))
    patient_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("patient_directory.id"))
    token_hash: Mapped[str] = mapped_column(String(64), unique=True)
    recipient_index: Mapped[str] = mapped_column(String(64))
    email_attempt_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("email_attempts.id"), unique=True)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())


class ConsentItem(Base):
    __tablename__ = "spotlight_consent_items"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    group_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spotlight_consent_groups.id"), index=True)
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"), index=True)
    disclosure_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spotlight_disclosures.id"))
    __table_args__ = (UniqueConstraint("group_id", "testimonial_id", name="uq_spotlight_consent_item"),)


class ConsentDecision(Base):
    __tablename__ = "spotlight_consent_decisions"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    item_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("spotlight_consent_items.id"), unique=True)
    request_id: Mapped[uuid.UUID] = mapped_column()
    choice_digest: Mapped[str] = mapped_column(String(64))
    decision: Mapped[str] = mapped_column(String(8))
    provenance: Mapped[str] = mapped_column(String(32), default="emailed_link_response")
    decided_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (
        CheckConstraint("decision IN ('Approved','Declined')", name="ck_spotlight_decision"),
        CheckConstraint("provenance='emailed_link_response'", name="ck_spotlight_respondent"),
    )


class ConsentEvent(Base):
    __tablename__ = "spotlight_consent_events"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    testimonial_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("doctor_testimonials.id"))
    group_id: Mapped[uuid.UUID | None] = mapped_column(ForeignKey("spotlight_consent_groups.id"))
    kind: Mapped[str] = mapped_column(String(30))
    detail: Mapped[str] = mapped_column(String(500))
    at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
    __table_args__ = (Index("ix_spotlight_consent_history", "testimonial_id", "at", "id"),)
