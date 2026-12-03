"""Independent template snapshots and private images, never order attachments."""
import uuid
from sqlalchemy import CheckConstraint, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class StellergoTemplateRow(Base):
    __tablename__ = "stellergo_templates"
    __table_args__ = (
        CheckConstraint("version > 0", name="stellergo_version"),
        CheckConstraint("snapshot->>'id' = id::text AND (snapshot->>'version')::integer = version",
                        name="stellergo_snapshot_identity"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)


class StellergoRevision(Base):
    __tablename__ = "stellergo_revisions"
    __table_args__ = (UniqueConstraint("template_id", "version", name="uq_stellergo_revision"),)
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    template_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stellergo_templates.id"), nullable=False)
    version: Mapped[int] = mapped_column(Integer, nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)


class StellergoAsset(Base):
    __tablename__ = "stellergo_assets"
    __table_args__ = (
        CheckConstraint("size > 0 AND size <= 10485760", name="stellergo_asset_size"),
        CheckConstraint("content_type IN ('image/png','image/jpeg','image/webp')", name="stellergo_asset_type"),
        CheckConstraint("checksum ~ '^[0-9a-f]{64}$'", name="stellergo_asset_checksum"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    # Draft scope exists before the first complete save; it is not a patient ID.
    template_id: Mapped[uuid.UUID] = mapped_column(index=True, nullable=False)
    uploader_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    key: Mapped[str] = mapped_column(String(160), unique=True, nullable=False)
    content_type: Mapped[str] = mapped_column(String(32), nullable=False)
    size: Mapped[int] = mapped_column(Integer, nullable=False)
    checksum: Mapped[str] = mapped_column(String(64), nullable=False)


class StellergoSaveReceipt(Base):
    __tablename__ = "stellergo_save_receipts"
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"), nullable=False)
    template_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("stellergo_templates.id"), nullable=False)
    digest: Mapped[str] = mapped_column(String(64), nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
