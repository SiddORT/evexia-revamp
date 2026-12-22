"""Pydantic contracts for the Doctor's private My Day dashboard."""
import uuid
from datetime import date as CalendarDate, datetime
from typing import Literal

from pydantic import Field

from app.schemas.follow_ups import FollowUpRecord, Strict

MyDaySectionName = Literal[
    "visits", "upcoming", "missed", "overdue", "allergy",
    "doseDue", "doseUpcoming", "dropOff", "unrecorded",
]


class MyDayFollowUps(Strict):
    items: list[FollowUpRecord]
    total: int = Field(ge=0)


class MyDayAllergyTest(Strict):
    id: uuid.UUID
    patientId: uuid.UUID
    patientCode: str
    patientName: str
    scheduledAt: datetime
    status: Literal["pending", "confirmed", "rejected"]


class MyDayAllergyTests(Strict):
    items: list[MyDayAllergyTest]
    total: int = Field(ge=0)
    available: bool


class PatientEngagement(Strict):
    patientId: uuid.UUID
    patientCode: str
    patientName: str
    lastResponseDate: CalendarDate | None
    nextDoseDate: CalendarDate | None
    notResponding: bool
    canMarkNotResponding: bool
    # 0 means nothing has been recorded yet.
    version: int = Field(ge=0)


class MyDayPatients(Strict):
    items: list[PatientEngagement]
    total: int = Field(ge=0)


class MyDaySections(Strict):
    visits: MyDayFollowUps | None = None
    upcoming: MyDayFollowUps | None = None
    missed: MyDayFollowUps | None = None
    overdue: MyDayFollowUps | None = None
    allergy: MyDayAllergyTests | None = None
    doseDue: MyDayPatients | None = None
    doseUpcoming: MyDayPatients | None = None
    dropOff: MyDayPatients | None = None
    unrecorded: MyDayPatients | None = None


class MyDay(Strict):
    today: CalendarDate
    sections: MyDaySections


class EngagementUpdate(Strict):
    lastResponseDate: CalendarDate | None
    nextDoseDate: CalendarDate | None
    expectedVersion: int = Field(ge=0)


class NotRespondingUpdate(Strict):
    expectedVersion: int = Field(ge=1)
