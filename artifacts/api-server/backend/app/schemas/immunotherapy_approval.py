"""IT-only review input; other order decision contracts remain unchanged."""
from pydantic import Field
from app.schemas.order_approval import OrderApproval


class ImmBatchApproval(OrderApproval):
    batchReviewToken: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
