from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.master_validation import BusinessWriteFields

Purpose = Literal["password_recovery", "account_invitation", "template_test", "allergy_schedule", "testimonial_marketing_consent"]
MailStatus = Literal["pending", "sending", "smtp_accepted", "failed", "unknown"]


class DeletedStaffReleaseConfirmation(BusinessWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    token: str = Field(min_length=1, max_length=30000)
    reason: str = Field(min_length=10, max_length=500)


class InvitationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)
    deleted_staff_release: DeletedStaffReleaseConfirmation | None = None


class InvitationResult(BaseModel):
    id: UUID
    status: MailStatus
    message: str


class AccountInvitationResult(BaseModel):
    id: UUID | None
    status: Literal["pending", "sending", "smtp_accepted", "failed", "unknown", "release_required"]
    message: str
    confirmation_token: str | None = None
    former_staff_code: str | None = None


class EmailLogFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start: datetime | None = None
    end: datetime | None = None
    purpose: Purpose | None = None
    portal: Literal["admin", "mr", "doctor"] | None = None
    status: MailStatus | None = None
    recipient: str = Field(default="", max_length=320)
    limit: int = Field(default=20, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=10000)


class EmailLogRecord(BaseModel):
    id: UUID
    created_at: datetime
    updated_at: datetime
    recipient: str | None
    purpose: Purpose
    portal: Literal["admin", "mr", "doctor"]
    template_id: UUID | None
    template_version: int | None
    origin: str
    actor_id: UUID | None
    status: MailStatus
    failure_category: str | None


class EmailLogPage(BaseModel):
    items: list[EmailLogRecord]
    total: int
    counts: dict[str, int]
    limit: int
    offset: int
