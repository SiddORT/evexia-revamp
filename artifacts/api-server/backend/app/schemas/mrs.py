from app.schemas.record_updates import RecordUpdate
"""Business directory input; identifiers are server relationships, never local IDs."""
import re
import uuid
from app.schemas.directory_search import SearchSection
import unicodedata
from datetime import date, datetime
from decimal import Decimal
from typing import Literal
from zoneinfo import ZoneInfo

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from email_validator import validate_email, EmailNotValidError
from app.schemas.phone import DialCountry, normalize_phone
from app.schemas.master_validation import MasterWriteFields


def normalize_mr_email(value):
    value = value.strip().lower()
    if value:
        try:
            return validate_email(value, check_deliverability=False).normalized.lower()
        except EmailNotValidError:
            raise ValueError("Invalid email") from None
    return value


class MREmailCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=320)

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        return normalize_mr_email(value)


class MREmailAvailability(BaseModel):
    available: bool


class MRFields(MasterWriteFields):
    business_fields = frozenset({"addressLine1", "addressLine2", "landmark", "city", "state", "country"})
    master_names = {"name": ("MR name", True)}
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(default="", max_length=20)
    dialCountry: DialCountry = "IN"
    userId: str = Field(min_length=3, max_length=32, pattern=r"^(?:MR-[0-9]{3,}|[a-z][a-z0-9._-]{2,31})$")
    email: str = Field(default="", max_length=320)
    contactRequirement: Literal["required", "optional"] = "required"
    hq: uuid.UUID | None = None
    coverageScope: Literal["zone", "hq", "area"] | None = None
    hqIds: list[uuid.UUID] | None = Field(default=None, max_length=1000)
    areaIds: list[uuid.UUID] | None = Field(default=None, max_length=10000)
    zoneId: uuid.UUID
    zoneIds: list[uuid.UUID] | None = Field(default=None, min_length=1, max_length=10000)
    employeeCode: str = Field(min_length=1, max_length=64)
    dateOfJoining: date
    designation_id: uuid.UUID
    reportingManagerId: uuid.UUID | None = None
    reportingStaffId: uuid.UUID | None = None
    reportingAdminId: uuid.UUID | None = None
    paymentLimit: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("999999999.99"), max_digits=11, decimal_places=2)
    doctorDaysLimit: int = Field(default=0, ge=0, le=3650, strict=True)
    status: Literal["active", "inactive"]
    pincode: str = Field(pattern=r"^[1-9][0-9]{5}$")
    addressLine1: str = Field(min_length=1, max_length=300)
    addressLine2: str = Field(default="", max_length=300)
    landmark: str = Field(min_length=1, max_length=200)
    city: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    country: str = Field(min_length=1, max_length=100)

    @field_validator("*", mode="before")
    @classmethod
    def trim(cls, value, info):
        if cls.master_read or info.field_name in ("initialPassword", "name"):
            return value
        if isinstance(value, str):
            value = value.strip()
            if any((unicodedata.category(c).startswith("C") and
                    not (info.field_name == "name" and c in "\u200c\u200d")) or c in "\ufffe\uffff" for c in value):
                raise ValueError("Unsupported characters")
        return value

    @field_validator("userId", "email", mode="before")
    @classmethod
    def identifier(cls, value):
        if cls.master_read:
            return value
        if isinstance(value, str):
            value = value.strip()
            return value.upper() if re.fullmatch(r"MR-[0-9]{3,}", value, re.IGNORECASE) else value.lower()
        return value

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        return normalize_mr_email(value)

    @field_validator("dateOfJoining", mode="before")
    @classmethod
    def joining_date(cls, value):
        if isinstance(value, datetime) or not (
            isinstance(value, date) or isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)
        ):
            raise ValueError("Use a real ISO calendar date")
        return value

    @field_validator("dateOfJoining")
    @classmethod
    def nonfuture(cls, value):
        if value > datetime.now(ZoneInfo("Asia/Kolkata")).date():
            raise ValueError("Joining date cannot be future in Asia/Kolkata")
        return value

    @field_validator("paymentLimit", mode="before")
    @classmethod
    def exact_amount(cls, value):
        if value is None or value == "":
            return Decimal("0.00")
        if isinstance(value, (float, bool)) or not re.fullmatch(r"\d{1,9}(?:\.\d{1,2})?", str(value)):
            raise ValueError("Use a nonnegative exact amount with at most two places")
        return Decimal(str(value)).quantize(Decimal("0.01"))

    @field_validator("doctorDaysLimit", mode="before")
    @classmethod
    def default_days(cls, value):
        return 0 if value is None or value == "" else value

    @model_validator(mode="after")
    def contact_rule(self):
        if self.master_read:
            return self
        if self.zoneIds is not None:
            if len(set(self.zoneIds)) != len(self.zoneIds):
                raise ValueError("Assigned zones must be distinct")
            if self.zoneId not in self.zoneIds:
                raise ValueError("Primary zone must be among assigned zones")
        if self.phone:
            self.phone = normalize_phone(self.phone, self.dialCountry, "mr")
        if not self.phone and not self.email:
            raise ValueError("Enter either a phone number or an email address.")
        if sum(bool(value) for value in (self.reportingManagerId, self.reportingStaffId, self.reportingAdminId)) > 1:
            raise ValueError("Choose exactly one parent type, or leave all parents empty.")
        return self


class MRCreate(MRFields):
    # Interactive creation owns the login identifier; imports still use MRFields.
    userId: str = ""
    initialPassword: str | None = Field(default=None, min_length=8, max_length=128)

    @field_validator("initialPassword", mode="before")
    @classmethod
    def password_unchanged(cls, value):
        # Passwords are opaque, not trimmed business text.
        return value


class MRVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class MREdit(MRFields):
    expected_version: int = Field(ge=1, strict=True)


class MRStatus(MRVersion):
    status: Literal["active", "inactive"]


class MRContact(MRVersion):
    contactRequirement: Literal["required", "optional"]


class MRDirectoryResponse(MRFields):
    master_read = True
    zoneIds: list[uuid.UUID]
    assignedZones: list["MRChoice"]
    assignedHeadquarters: list["MRChoice"] = Field(default_factory=list)
    assignedAreas: list["MRChoice"] = Field(default_factory=list)
    designationName: str = Field(json_schema_extra={"readOnly": True})
    id: uuid.UUID
    version: int
    hqName: str
    zoneName: str
    reportingManagerName: str
    reportingStaffName: str = ""
    reportingAdminName: str = ""
    assignmentWarnings: list[str]
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class MRCredentials(BaseModel):
    userId: str
    password: str


class MRCreated(BaseModel):
    record: MRDirectoryResponse
    credentials: MRCredentials


class MRPage(SearchSection):
    items: list[MRDirectoryResponse]
    total: int
    filtered: int | None
    limit: int
    offset: int


class MRChoice(BaseModel):
    headquarterId: uuid.UUID | None = None
    userId: str | None = None
    id: uuid.UUID
    name: str
    status: str
    deleted: bool = False


class MRDoctorChoice(BaseModel):
    doctorNumber: str
    id: uuid.UUID
    name: str
    registrationNumber: str
    status: Literal["active", "inactive"]
    zoneName: str
    hqName: str = ""
    areaName: str = ""


class MRDoctorPage(BaseModel):
    items: list[MRDoctorChoice]
    total: int
    filtered: int
    limit: int
    offset: int


class MRChoices(SearchSection):
    catalogueVersion: str | None = None
    items: list[MRChoice]
    total: int | None
    limit: int
    offset: int


class MRManagerChoices(MRChoices):
    selected: MRChoice | None = None
    selectedEligible: bool = False


class MRReportingFilterChoice(BaseModel):
    value: str
    kind: Literal["mr", "admin", "staff"]
    id: uuid.UUID
    name: str
    userId: str | None = None
    status: str
    deleted: bool = False


class MRReportingFilterChoices(SearchSection):
    items: list[MRReportingFilterChoice]
    total: int
    limit: int
    offset: int


class MRUsername(BaseModel):
    userId: str


class MRImportRow(BaseModel):
    row: int
    name: str
    userId: str
    errors: list[str]
    assignmentSummary: list[str] = Field(default_factory=list)


class MRReview(BaseModel):
    rows: list[MRImportRow]
    valid: bool
    digest: str


from app.schemas.import_outcome import ImportOutcome


class MRImportResult(ImportOutcome):
    imported: int
    credentials: list[MRCredentials]


class PostalChoice(BaseModel):
    city: str
    state: str
    country: str


class PostalResponse(BaseModel):
    pincode: str
    choices: list[PostalChoice]
    message: str
