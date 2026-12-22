"""Pydantic contracts for Doctor Follow-ups."""
import re
import uuid
from datetime import date as CalendarDate, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.episodes import meaningful

FollowUpMode = Literal["Call", "Physical Checkup"]
FollowUpType = Literal["Normal", "Allergy Test", "Dosage"]
FollowUpDosage = Literal["PD", "DD", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"]
FollowUpStatus = Literal["Scheduled", "Completed", "Cancelled", "Missed"]

_TIME_RE = re.compile(r"^([01][0-9]|2[0-3]):[0-5][0-9]$")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FollowUpCreate(Strict):
    requestId: uuid.UUID
    patientId: uuid.UUID
    date: CalendarDate
    time: str = Field(min_length=5, max_length=5)
    mode: FollowUpMode
    type: FollowUpType
    dosage: FollowUpDosage | None = None
    notes: str = Field(default="", max_length=4000)

    @field_validator("time")
    @classmethod
    def valid_time(cls, value: str) -> str:
        cleaned = value.strip()
        if not _TIME_RE.match(cleaned):
            raise ValueError("Enter time in HH:MM 24-hour format.")
        return cleaned

    @field_validator("notes")
    @classmethod
    def valid_notes(cls, value: str) -> str:
        return meaningful(value) if value.strip() else ""


class FollowUpStatusUpdate(Strict):
    status: FollowUpStatus


class FollowUpPatient(Strict):
    id: uuid.UUID
    code: str
    name: str
    isItPatient: bool


class FollowUpRecord(Strict):
    id: uuid.UUID
    requestId: uuid.UUID
    patient: FollowUpPatient
    date: CalendarDate
    time: str
    mode: FollowUpMode
    type: FollowUpType
    dosage: FollowUpDosage | None
    notes: str
    status: FollowUpStatus
    createdAt: datetime
    updatedAt: datetime


class FollowUpPage(Strict):
    items: list[FollowUpRecord]
    total: int = Field(ge=0)
    limit: int = Field(ge=1, le=100)
    offset: int = Field(ge=0, le=1000000)
