"""Doctor-self enrollment and minimal reads; no assignment input or relationship projection."""
import uuid
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field
from app.schemas.patients import PatientEnrollmentFields


class DoctorPatientEnrollment(PatientEnrollmentFields):
    """Fresh enrollment only. Assignment, ownership and identifiers are forbidden."""


class DoctorPatientCreated(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    code: str


class DoctorPatient(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    code: str
    name: str
    gender: Literal["male", "female", "other", "prefer not to say"]
    status: Literal["active", "inactive"]
    isItPatient: bool = False


class DoctorPatientPage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[DoctorPatient] = Field(max_length=100)
    total: int = Field(ge=0)
    limit: int = Field(ge=1, le=100)
    offset: int = Field(ge=0, le=1000000)


class DoctorPatientStatusUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["active", "inactive"]


class DoctorPatientStatusResult(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    status: Literal["active", "inactive"]
