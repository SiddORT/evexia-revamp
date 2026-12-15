from app.schemas.record_updates import RecordUpdate
"""Patient business input; identity, ownership and attribution are server owned."""
import re
import uuid
from app.schemas.directory_search import SearchSection
from datetime import date, datetime
from typing import Literal
from zoneinfo import ZoneInfo
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.doctors import DoctorFields, DoctorVersion
from app.schemas.phone import DialCountry, normalize_phone
from app.schemas.master_validation import MasterWriteFields


class PatientEnrollmentFields(MasterWriteFields):
    business_fields = frozenset({"addressLine1", "addressLine2", "landmark", "city", "state", "country"})
    master_names = {"name": ("patient name", True)}
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    gender: Literal["male", "female", "other", "prefer not to say"]
    phone: str = Field(min_length=1, max_length=20)
    dialCountry: DialCountry = "IN"
    email: str = Field(default="", max_length=320)
    dateOfBirth: date
    instructionsLanguage: str = Field(min_length=1, max_length=200)
    status: Literal["active", "inactive"] = "active"
    addressLine1: str = Field(min_length=1, max_length=300)
    addressLine2: str = Field(default="", max_length=300)
    landmark: str = Field(default="", max_length=200)
    pincode: str = Field(min_length=2, max_length=12)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=1, max_length=100)

    _trim = field_validator("*", mode="before")(DoctorFields.trim.__func__)
    _email = field_validator("email")(DoctorFields.mail.__func__)

    @field_validator("dateOfBirth", mode="before")
    @classmethod
    def calendar(cls, value):
        if not isinstance(value, date) and (not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)):
            raise ValueError("Use an ISO calendar date")
        if isinstance(value, datetime):
            raise ValueError("Use a date, not a timestamp")
        return value

    @field_validator("dateOfBirth")
    @classmethod
    def nonfuture(cls, value):
        if value > datetime.now(ZoneInfo("Asia/Kolkata")).date():
            raise ValueError("Date of birth cannot be in the future")
        return value

    @model_validator(mode="after")
    def business(self):
        if self.master_read:
            return self
        self.phone = normalize_phone(self.phone, self.dialCountry, "patient")
        if not re.fullmatch(r"\d{6}" if self.country.lower() == "india" else r"[a-zA-Z0-9][a-zA-Z0-9 -]{1,11}", self.pincode):
            raise ValueError("Invalid postal code")
        return self


class PatientFields(PatientEnrollmentFields):
    doctorId: uuid.UUID


class PatientEdit(PatientFields):
    # Null only retains an already-unmapped record; explicit unmapping has its
    # own reviewed operation. Creation/import/order registration stay required.
    doctorId: uuid.UUID | None
    expected_version: int = Field(ge=1, strict=True)
    expected_mr_id: uuid.UUID | None = None


class PatientStatus(DoctorVersion):
    status: Literal["active", "inactive"]

class PatientDeletion(DoctorVersion):
    """Directory deletion does not change the Patient owner lifecycle."""


class PatientDirectoryResponse(PatientFields):
    master_read = True
    doctorId: uuid.UUID | None
    id: uuid.UUID
    code: str
    version: int
    doctorName: str
    doctorNumber: str
    doctorAvailable: bool = False
    doctorUnavailableReason: str = ""
    mrUserId: str
    doctorRegistrationNumber: str
    mrId: uuid.UUID | None
    mrName: str
    zoneId: uuid.UUID | None
    zoneName: str
    assignmentWarnings: list[str]
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class PatientPage(SearchSection):
    items: list[PatientDirectoryResponse]
    total: int
    filtered: int | None
    limit: int
    offset: int


class PatientChoice(BaseModel):
    id: uuid.UUID
    name: str
    doctorNumber: str
    status: str
    usable: bool
    unavailableReason: str = ""
    mrName: str
    mrId: uuid.UUID | None = None
    zoneName: str


class PatientChoices(SearchSection):
    items: list[PatientChoice]
    # Display/resolution metadata only; never an extra selectable page item.
    savedChoice: PatientChoice | None = None
    total: int | None
    limit: int
    offset: int


class PatientLanguageChoice(BaseModel):
    name: str = Field(min_length=1, max_length=200)


class PatientLanguageChoices(BaseModel):
    items: list[PatientLanguageChoice]
    limit: int = Field(ge=1, le=100)
    nextCursor: uuid.UUID | None


class PatientFilterMR(BaseModel):
    id: uuid.UUID
    name: str
    userId: str = ""
    status: Literal["active", "inactive"]
    zoneId: uuid.UUID | None
    zoneName: str


class PatientFilterDoctor(BaseModel):
    id: uuid.UUID
    name: str
    doctorNumber: str
    status: Literal["active", "inactive"]


class PatientFilterChoices(BaseModel):
    items: list[PatientFilterMR]
    doctors: list[PatientFilterDoctor] = Field(default_factory=list)
    languages: list[str] = Field(default_factory=list)
    states: list[str] = Field(default_factory=list)
    cities: list[str] = Field(default_factory=list)
    citiesByState: dict[str, list[str]] = Field(default_factory=dict)
    limit: int


class PatientImportRow(BaseModel):
    row: int
    name: str
    code: str
    errors: list[str]


class PatientReview(BaseModel):
    rows: list[PatientImportRow]
    valid: bool
    digest: str


from app.schemas.import_outcome import ImportOutcome


class PatientImportResult(ImportOutcome):
    imported: int


class PatientAssignmentInput(MasterWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid")
    doctorId: uuid.UUID | None
    expected_version: int = Field(ge=1, strict=True)
    reason: str = Field(default="", max_length=1000)
    confirm_unmap: bool = False
    expected_mr_id: uuid.UUID | None = None


class PatientAssignmentPerson(BaseModel):
    id: uuid.UUID
    name: str
    number: str


class PatientAssignmentActor(BaseModel):
    id: uuid.UUID | None
    name: str


class PatientAssignmentDetails(BaseModel):
    patient: PatientAssignmentPerson
    previousDoctor: PatientAssignmentPerson | None
    newDoctor: PatientAssignmentPerson | None
    previousMR: PatientAssignmentPerson | None
    newMR: PatientAssignmentPerson | None
    actor: PatientAssignmentActor
    reason: str


class PatientAssignmentEvidence(BaseModel):
    id: uuid.UUID
    kind: Literal["baseline", "initial", "map", "change", "unmap", "owner"]
    recordedAt: datetime
    details: PatientAssignmentDetails


class PatientAssignmentHistory(BaseModel):
    items: list[PatientAssignmentEvidence]
    total: int
    limit: int
    offset: int
