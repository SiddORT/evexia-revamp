"""Narrow contracts, independent of Doctor Patient management schemas."""
import uuid
from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.immunotherapy import Dosage


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SpotlightCreate(Strict):
    requestId: uuid.UUID
    patientId: uuid.UUID
    categoryId: uuid.UUID
    dosage: Dosage
    outcome: Literal["Successful", "Ongoing", "Paused"]
    text: str = Field(min_length=1, max_length=8000)
    comments: str = Field(default="", max_length=4000)
    date: date
    rating: int = Field(strict=True, ge=1, le=5)
    beforeImageId: uuid.UUID | None = None
    afterImageId: uuid.UUID | None = None
    templateId: Literal["clinical", "editorial", "feature", "letter", "quote", "minimal"] | None = None

    @field_validator("text", "comments")
    @classmethod
    def ordinary_text(cls, value):
        value = value.strip()
        if value and not any(c.isalnum() for c in value):
            raise ValueError("Use meaningful text, not symbols alone.")
        return value

    @field_validator("text")
    @classmethod
    def required_text(cls, value):
        if not value:
            raise ValueError("Testimonial text is required.")
        return value


class SpotlightPatient(Strict):
    id: uuid.UUID
    code: str
    name: str
    registeredAt: datetime | None


class SpotlightEdit(SpotlightCreate):
    expectedVersion: int = Field(ge=0)
    expectedDisclosureHash: str | None = Field(pattern=r"^[0-9a-f]{64}$")


class SpotlightCategory(Strict):
    id: uuid.UUID
    name: str


class SpotlightRecord(Strict):
    id: uuid.UUID
    version: int = Field(ge=0)
    disclosureHash: str | None
    downloads: int | None = Field(ge=0)
    editingAvailable: bool
    patient: SpotlightPatient
    category: SpotlightCategory
    dosage: Dosage
    outcome: Literal["Successful", "Ongoing", "Paused"]
    text: str
    comments: str
    date: date
    rating: int
    beforeImageId: uuid.UUID | None
    afterImageId: uuid.UUID | None
    templateId: Literal["clinical", "editorial", "feature", "letter", "quote", "minimal"] | None = None
    consentAvailable: bool
    consentStatus: Literal["Not requested", "Pending", "Approved", "Declined"] | None
    consentInfo: str = ""


class SpotlightPage(Strict):
    consentAvailable: bool
    items: list[SpotlightRecord]
    total: int
    unfilteredTotal: int
    limit: int
    offset: int


class SpotlightPatientPage(Strict):
    items: list[SpotlightPatient]
    nextCursor: uuid.UUID | None
    partial: bool
    scanned: int


class SpotlightCategoryPage(Strict):
    items: list[SpotlightCategory]
    nextCursor: uuid.UUID | None


class SpotlightRecovery(Strict):
    state: Literal["saved", "absent"]
    item: SpotlightRecord | None


class SpotlightUpload(Strict):
    id: uuid.UUID
    state: Literal["verified"]
    scannerStatus: Literal["clean"]


class SpotlightDeleted(Strict):
    id: uuid.UUID
    deleted: Literal[True]


class SpotlightDownload(Strict):
    operationId: uuid.UUID
    expectedVersion: int = Field(ge=0)
    disclosureHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    approved: bool


class DoctorReportDownload(Strict):
    operationId: uuid.UUID
    appointmentId: uuid.UUID
    reportId: uuid.UUID


class DoctorDownloadItem(Strict):
    id: uuid.UUID
    created_at: datetime
    label: str
    module: str
    format: Literal["PDF", "CSV", "XLSX"]
    provenance: Literal["browser_reported", "server_prepared"]


class DoctorDownloadPage(Strict):
    historyStartedAt: datetime
    items: list[DoctorDownloadItem]
    total: int
    limit: int
    offset: int
    has_more: bool
