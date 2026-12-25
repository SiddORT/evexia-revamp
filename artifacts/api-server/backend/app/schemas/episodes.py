import uuid
from datetime import date as CalendarDate, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


def meaningful(value):
    value = value.strip()
    if not value or not any(c.isalnum() for c in value) or any(ord(c) < 32 and c not in "\n\t" for c in value):
        raise ValueError("Enter meaningful text, not symbols alone.")
    return value


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SymptomFields(Strict):
    name: str = Field(min_length=1, max_length=200)
    status: Literal["Active", "Inactive"]
    _name = field_validator("name")(meaningful)


class SymptomCreate(SymptomFields):
    requestId: uuid.UUID


class SymptomEdit(SymptomFields):
    expectedVersion: int = Field(ge=1, strict=True)


class SymptomRecord(SymptomFields):
    id: uuid.UUID
    version: int
    createdAt: datetime
    updatedAt: datetime


from app.schemas.import_outcome import ImportOutcome


class SymptomPage(Strict):
    items: list[SymptomRecord]
    total: int
    limit: int
    offset: int


class WaitingSymptom(Strict):
    id: uuid.UUID
    name: str


class WaitingSymptomPage(Strict):
    items: list[WaitingSymptom]
    total: int
    limit: int
    offset: int


class WaitingSymptomDecision(Strict):
    name: str
    decision: Literal["approved", "declined"]


class SymptomReviewValues(Strict):
    name: str
    status: str


class SymptomReviewRow(Strict):
    row: int
    values: SymptomReviewValues
    errors: list[str]


class SymptomReview(Strict):
    rows: list[SymptomReviewRow]
    valid: bool
    digest: str
    validCount: int
    invalidCount: int


class SymptomImportResult(ImportOutcome):
    imported: int


class EpisodeSymptom(Strict):
    masterId: uuid.UUID | None = None
    name: str = Field(default="", max_length=200)

    @model_validator(mode="after")
    def custom_name(self):
        if self.masterId is None:
            self.name = meaningful(self.name)
        return self


class EpisodeIT(Strict):
    orderId: uuid.UUID
    suborderId: str = Field(min_length=1, max_length=100)


class EpisodeITChoice(EpisodeIT):
    orderNumber: str


class EpisodeCreate(Strict):
    requestId: uuid.UUID
    patientId: uuid.UUID
    date: CalendarDate
    symptoms: list[EpisodeSymptom] = Field(min_length=1, max_length=30)
    severity: Literal["Mild", "Moderate", "Severe"]
    notes: str = Field(default="", max_length=4000)
    itSuborder: EpisodeIT | None = None
    imageIds: list[uuid.UUID] = Field(default_factory=list, max_length=6)

    @field_validator("notes")
    @classmethod
    def notes_text(cls, value):
        return meaningful(value) if value.strip() else ""

    @model_validator(mode="after")
    def distinct(self):
        symptoms = [(str(s.masterId) if s.masterId else " ".join(s.name.split()).casefold()) for s in self.symptoms]
        if len(set(symptoms)) != len(symptoms) or len(set(self.imageIds)) != len(self.imageIds):
            raise ValueError("Choose distinct symptoms and photos.")
        return self


class EpisodeRecord(Strict):
    id: uuid.UUID
    requestId: uuid.UUID
    patientId: uuid.UUID
    date: CalendarDate
    createdAt: datetime
    symptoms: list[EpisodeSymptom]
    severity: Literal["Mild", "Moderate", "Severe"]
    notes: str
    itSuborder: EpisodeITChoice | None
    imageIds: list[uuid.UUID]


class EpisodePage(Strict):
    items: list[EpisodeRecord]
    total: int
    limit: int
    offset: int


class EpisodeRecovery(Strict):
    state: Literal["saved", "absent"]
    item: EpisodeRecord | None


class EpisodePatient(Strict):
    id: uuid.UUID
    code: str
    name: str


class EpisodeListingEntry(Strict):
    id: uuid.UUID
    patient: EpisodePatient
    date: CalendarDate
    severity: Literal["Mild", "Moderate", "Severe"]
    symptoms: list[EpisodeSymptom]


class EpisodeListingPage(Strict):
    items: list[EpisodeListingEntry]
    total: int
    limit: int
    offset: int


class EpisodePatientPage(Strict):
    items: list[EpisodePatient]
    nextCursor: uuid.UUID | None


class EpisodeSymptomChoice(Strict):
    id: uuid.UUID
    name: str
    isCustom: bool = False


class EpisodeSymptomPage(Strict):
    items: list[EpisodeSymptomChoice]
    nextCursor: uuid.UUID | None


class EpisodeITPage(Strict):
    items: list[EpisodeITChoice]
    total: int
    limit: int
    offset: int


class EpisodeUpload(Strict):
    id: uuid.UUID
    state: Literal["verified"]
    scannerStatus: Literal["clean"]
