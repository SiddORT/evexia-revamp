"""Library, versioned template and visibility tables; bytes remain in private immutable storage."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, Integer, String, Index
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


class StellergoTemplateVisibility(Base):
    """Applies to every version of a template. No row means All zones."""
    __tablename__ = "stellergo_template_visibility"
    __table_args__ = (
        CheckConstraint("mode IN ('all','zones','hidden')", name="stellergo_visibility_mode"),
        CheckConstraint("CASE WHEN jsonb_typeof(zone_ids) = 'array' "
                        "THEN (mode = 'zones') = (jsonb_array_length(zone_ids) > 0) ELSE false END",
                        name="stellergo_visibility_zones"),
    )
    template_id: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    mode: Mapped[str] = mapped_column(String(8), nullable=False)
    zone_ids: Mapped[list] = mapped_column(JSONB, nullable=False)
    updated_by: Mapped[uuid.UUID] = mapped_column(nullable=False)
    updated_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), nullable=False)
