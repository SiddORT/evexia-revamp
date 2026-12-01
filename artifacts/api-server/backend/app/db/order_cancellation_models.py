"""Actor-bound immutable outcomes, including durable cancellation of late requests."""
import uuid
from datetime import datetime
from sqlalchemy import CheckConstraint, DateTime, ForeignKey, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.db.base import Base


class CancellationRequest(Base):
    __tablename__ = "order_cancellation_requests"
    __table_args__ = (
        CheckConstraint("kind IN ('immunotherapy','kits','spt','lupin')", name="ck_cancellation_kind"),
        CheckConstraint("payload_ciphertext LIKE 'v1:%'", name="ck_cancellation_cipher"),
    )
    key: Mapped[uuid.UUID] = mapped_column(primary_key=True)
    actor_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("users.id"))
    kind: Mapped[str] = mapped_column(String(20))
    order_id: Mapped[uuid.UUID] = mapped_column(index=True)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    payload_ciphertext: Mapped[str] = mapped_column(Text)
