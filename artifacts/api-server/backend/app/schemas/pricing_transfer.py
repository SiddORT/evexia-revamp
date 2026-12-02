"""Separate transfer contracts: never alter historical save canonicalization."""
import uuid
from typing import Literal
from pydantic import Field
from app.schemas.combination_pricing import Strict
from app.schemas.import_outcome import ImportOutcome


class PricingTransferRow(Strict):
    row: int
    values: list[str] = Field(min_length=12, max_length=12)
    errors: list[str]


class PricingTransferReview(Strict):
    rows: list[PricingTransferRow] = Field(max_length=1000)
    valid: bool
    digest: str = Field(pattern=r"^[a-f0-9]{64}$")


class PricingTransferResult(ImportOutcome, Strict):
    requestId: uuid.UUID
    outcome: Literal["imported", "rejected", "cancelled"]
    imported: int = Field(ge=0, le=1000)
    message: str


class PricingTransferRecovery(Strict):
    idempotencyKey: uuid.UUID
