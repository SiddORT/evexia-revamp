from datetime import datetime
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator


class Booking(BaseModel):
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    patient_id: UUID
    mr_id: UUID
    scheduled_at: datetime

    @field_validator("scheduled_at")
    @classmethod
    def ist_time(cls, value):
        from datetime import timedelta
        if value.utcoffset() != timedelta(hours=5, minutes=30) or value.second or value.microsecond:
            raise ValueError("Choose a whole minute in Asia/Kolkata (+05:30).")
        return value


class Confirmation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: int = Field(ge=1, le=2)


class Appointment(BaseModel):
    id: UUID
    patient_name: str
    doctor_name: str
    mr_name: str
    scheduled_at: datetime
    venue: str
    status: Literal["pending", "confirmed", "rejected"]
    version: int


class AppointmentPage(BaseModel):
    items: list[Appointment]
    total: int
    limit: int
    offset: int


class PatientChoice(BaseModel):
    id: UUID
    name: str
    code: str


class MRChoice(BaseModel):
    id: UUID
    name: str


class BookingOptions(BaseModel):
    patients: list[PatientChoice]
    total: int
    limit: int
    offset: int
    mr: MRChoice | None
    venue: str
    guidance: list[str]


class BookingOutcome(BaseModel):
    state: Literal["committed", "absent"]
    appointment: Appointment | None
