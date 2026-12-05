"""Exactly two feature tables; bytes remain in private immutable storage."""
import uuid
from sqlalchemy import CheckConstraint, Integer, String, Index
from sqlalchemy.dialects.postgresql import ARRAY, JSONB, UUID
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class StellergoAllergen(Base):
    __tablename__ = "stellergo_allergens"
    __table_args__ = (
        CheckConstraint("revision > 0", name="stellergo_allergen_revision"),
    )
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    revision: Mapped[int] = mapped_column(Integer, nullable=False)
    name: Mapped[str] = mapped_column(String(160), nullable=False)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)


class StellergoTemplateRow(Base):
    __tablename__ = "stellergo_templates"
    __table_args__ = (
        CheckConstraint("version > 0", name="stellergo_version"),
        CheckConstraint("snapshot->>'id' = id::text AND (snapshot->>'version')::integer = version",
                        name="stellergo_snapshot_identity"),
        CheckConstraint("source_digest ~ '^[0-9a-f]{64}$'", name="stellergo_source_digest"),
        Index("ix_stellergo_request_ids", "request_ids", postgresql_using="gin"),
    )
    # A logical template has append-only versions, not a mutable 'latest' row.
    id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    version: Mapped[int] = mapped_column(Integer, primary_key=True)
    snapshot: Mapped[dict] = mapped_column(JSONB, nullable=False)
    source_digest: Mapped[str] = mapped_column(String(64), nullable=False)
    # Arrays consolidate all historical successful-save receipts without
    # inventing extra template versions when more than one receipt exists.
    request_ids: Mapped[list] = mapped_column(ARRAY(UUID(as_uuid=True)), nullable=False)
    receipts: Mapped[list] = mapped_column(JSONB, nullable=False)
    pdf: Mapped[dict] = mapped_column(JSONB, nullable=False)
