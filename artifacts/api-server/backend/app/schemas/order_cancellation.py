"""Cancellation is not an ordinary status edit or exceptional order reversal."""
import uuid
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field

Family = Literal["immunotherapy", "kits", "spt", "lupin"]
Disposition = Literal["restore", "finished"]


class CancellationReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(strict=True, ge=1)
    disposition: Disposition | None = None


class CancellationInput(CancellationReviewInput):
    idempotencyKey: uuid.UUID
    reviewToken: str = Field(pattern=r"^[a-f0-9]{64}$")


class CancellationReview(BaseModel):
    model_config = ConfigDict(extra="forbid")
    orderId: str
    number: str
    version: int
    status: str
    disposition: Disposition | None
    eligible: bool
    reasons: list[str]
    effects: list[dict]
    notice: str
    token: str


class CancellationOutcome(BaseModel):
    model_config = ConfigDict(extra="forbid")
    state: Literal["committed", "rejected", "absent"]
    orderId: str | None = None
    version: int | None = None
    cancellation: dict | None = None
    error: str | None = None
