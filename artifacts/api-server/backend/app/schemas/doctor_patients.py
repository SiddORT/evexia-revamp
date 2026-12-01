"""Minimal Doctor-self read contract; no contact or relationship metadata."""
import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field


class DoctorPatient(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    code: str
    name: str
    gender: Literal["male", "female", "other", "prefer not to say"]
    status: Literal["active", "inactive"]


class DoctorPatientPage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[DoctorPatient] = Field(max_length=100)
    total: int = Field(ge=0)
    limit: int = Field(ge=1, le=100)
    offset: int = Field(ge=0, le=1000000)
