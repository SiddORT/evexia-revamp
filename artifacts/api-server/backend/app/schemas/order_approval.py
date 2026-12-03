import uuid
from pydantic import Field, field_validator
from app.schemas.immunotherapy import Strict


class OrderApproval(Strict):
    business_fields = frozenset({"reason"})
    expected_version: int = Field(ge=1, strict=True)
    idempotencyKey: uuid.UUID
    financialReviewToken: str | None = Field(default=None, max_length=256)
    reason: str | None = Field(default=None, max_length=2000)


class OrderApprovalNote(OrderApproval):
    @field_validator("reason")
    @classmethod
    def plain_optional_reason(cls, value):
        if value is None:
            return None
        value = value.strip()
        if any(ord(c) < 32 and c not in "\n\t" for c in value):
            raise ValueError("Enter a plain-text approval note of up to 2000 characters")
        return value or None


class OrderRejection(OrderApproval):
    reason: str = Field(min_length=1, max_length=2000, strict=True)

    @field_validator("reason")
    @classmethod
    def plain_reason(cls, value):
        value = value.strip()
        if not value or any(ord(c) < 32 and c not in "\n\t" for c in value):
            raise ValueError("Enter a plain-text rejection reason of 1–2000 characters")
        return value
