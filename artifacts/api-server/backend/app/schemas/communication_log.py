from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.email_delivery import Purpose

Channel = Literal["email", "sms", "waba"]
Outcome = Literal["successful", "failed", "not_sent", "pending"]
Source = Literal["account", "order", "low_stock", "expiry"]


class CommunicationLogFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    channel: Channel | None = None
    outcome: Outcome | None = None
    start: datetime | None = None
    end: datetime | None = None
    # These three describe account emails only; setting one excludes other records.
    purpose: Purpose | None = None
    portal: Literal["admin", "mr", "doctor"] | None = None
    recipient: str = Field(default="", max_length=320)
    limit: int = Field(default=25, ge=1, le=100)
    offset: int = Field(default=0, ge=0, le=10000)


class CommunicationLogRecord(BaseModel):
    id: str
    source: Source
    channel: Channel
    created_at: datetime
    updated_at: datetime | None
    outcome: Outcome
    status: str
    category: str | None
    recipient: str | None
    purpose: Purpose | None = None
    portal: Literal["admin", "mr", "doctor"] | None = None
    template_id: UUID | None = None
    template_version: int | None = None
    origin: str | None = None
    actor_id: UUID | None = None
    event_label: str | None = None
    number: str | None = None


class CommunicationCounts(BaseModel):
    total: int = 0
    successful: int = 0
    failed: int = 0
    not_sent: int = 0
    pending: int = 0


class CommunicationChannels(BaseModel):
    email: CommunicationCounts
    sms: CommunicationCounts
    waba: CommunicationCounts


class CommunicationScope(BaseModel):
    account: bool
    orders: bool


class CommunicationLogPage(BaseModel):
    items: list[CommunicationLogRecord]
    total: int
    channels: CommunicationChannels
    scope: CommunicationScope
    retention_days: int
    limit: int
    offset: int
