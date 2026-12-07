"""Read-only composition contracts; private sections never imply shared access."""
import uuid
from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.episodes import EpisodeRecord


class P360Model(BaseModel):
    model_config = ConfigDict(extra="forbid")


class P360Identity(P360Model):
    id: uuid.UUID
    code: str
    name: str
    gender: str
    status: str
    dateOfBirth: date | None
    registeredAt: datetime
    registrationBasis: Literal["Patient Master creation timestamp"] = "Patient Master creation timestamp"
    careStartedAt: None = None


class P360Report(P360Model):
    id: uuid.UUID
    type: str
    source: str
    recordedAt: datetime | None = None
    sourcePath: str


class P360Finding(P360Model):
    appointmentId: uuid.UUID
    scheduledAt: datetime
    testRecordedAt: datetime | None
    resultsRecordedAt: datetime | None
    histamine: dict
    saline: dict
    rows: list[dict]
    ranked_rows: list[dict]
    reports: list[P360Report]


class P360Findings(P360Model):
    state: Literal["available", "restricted"]
    items: list[P360Finding] = Field(default_factory=list)
    total: int | None = None
    offset: int = 0
    limit: int = 25


class P360Frequency(P360Model):
    date: date
    count: int


class P360Symptom(P360Model):
    date: date
    name: str
    count: int


class P360Episodes(P360Model):
    state: Literal["available", "restricted"]
    items: list[EpisodeRecord] = Field(default_factory=list)
    total: int | None = None
    offset: int = 0
    limit: int = 25
    start: date
    end: date
    frequency: list[P360Frequency] = Field(default_factory=list)
    symptoms: list[P360Symptom] = Field(default_factory=list)
    coverage: str


class P360Order(P360Model):
    id: uuid.UUID
    family: str
    number: str
    date: date | None
    status: str
    identifiers: list[str]
    detailPath: str | None = None
    deliveryRecordedAt: datetime | None = None
    actualDeliveryDate: date | None = None
    shippedAt: datetime | None = None
    deliveryState: Literal["available", "restricted"] = "restricted"
    reportAssociation: Literal["Not linked"] = "Not linked"


class P360Orders(P360Model):
    state: Literal["available", "restricted", "unavailable"]
    items: list[P360Order] = Field(default_factory=list)
    total: int | None = None
    limit: int = 25
    offset: int = 0
    explanation: str


class P360Reports(P360Model):
    state: Literal["available", "restricted"]
    items: list[P360Report] = Field(default_factory=list)
    total: int | None = None
    limit: int = 25
    offset: int = 0
    explanation: str
