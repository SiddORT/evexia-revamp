from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict


class BoxLabelStatus(BaseModel):
    state: Literal["unavailable", "pending", "ready", "failed", "blocked"]
    message: str
    revision: UUID | None
    preparationAction: Literal["prepare", "retry"] | None = None


class BoxLabelRetry(BaseModel):
    model_config = ConfigDict(extra="forbid")
