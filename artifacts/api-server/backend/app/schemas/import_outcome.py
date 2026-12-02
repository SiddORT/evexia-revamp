"""Shared create-only import completion details, including retained row errors."""
from pydantic import BaseModel, Field


class SkippedImportRow(BaseModel):
    row: int
    errors: list[str]


class ImportOutcome(BaseModel):
    # Defaults keep earlier durable journal outcomes readable after rollout.
    skipped: int = Field(default=0, ge=0)
    skippedRows: list[SkippedImportRow] = Field(default_factory=list)
