"""Additive read-only business-audit projection."""
from typing import Literal

from pydantic import BaseModel


class RecordUpdate(BaseModel):
    state: Literal["none", "changed", "unknown"]
    by: str | None
    at: str | None
