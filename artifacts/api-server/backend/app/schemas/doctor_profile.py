"""Minimal Doctor-self response; no directory-management projection."""
from pydantic import BaseModel, ConfigDict, Field


class DoctorProfileMR(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None
    number: str


class DoctorSelfProfile(BaseModel):
    model_config = ConfigDict(extra="forbid")
    name: str | None
    email: str | None
    phone: str | None
    website: str | None
    associatedMr: DoctorProfileMR | None
    patientCount: int = Field(ge=0)
