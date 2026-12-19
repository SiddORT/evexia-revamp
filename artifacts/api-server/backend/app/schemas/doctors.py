from app.schemas.record_updates import RecordUpdate
"""Doctor business records: no credentials, writable Zone or client audit fields."""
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
from app.schemas.rates import rate
from app.schemas.master_validation import MasterWriteFields
from app.schemas.mrs import normalize_mr_email
from urllib.parse import urlsplit


class DoctorEmailCandidate(BaseModel):
    model_config = ConfigDict(extra="forbid")
    email: str = Field(max_length=320)
    doctorId: uuid.UUID | None = None

    @field_validator("email")
    @classmethod
    def email_address(cls, value):
        return normalize_mr_email(value)


class DoctorEmailAvailability(BaseModel):
    available: bool


class DoctorFields(MasterWriteFields):
    business_fields = frozenset({"qualification", "clinicName", "addressLine1", "addressLine2", "landmark", "city", "state", "country"})
    master_names = {"name": ("doctor name", True)}
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    phone: str = Field(default="", max_length=20)
    dialCountry: DialCountry = "IN"
    alternatePhone: str = Field(default="", max_length=20)
    email: str = Field(default="", max_length=320)
    website: str = Field(default="", max_length=2048)
    contactRequirement: Literal["required", "optional"] = "optional"
    dateOfJoining: date | None = None
    registrationNumber: str = Field(min_length=1, max_length=100)
    qualification: str = Field(min_length=1, max_length=200)
    clinicName: str = Field(default="", max_length=200)
    mrId: uuid.UUID
    zoneId: uuid.UUID | None = None
    hqId: uuid.UUID | None = None
    areaId: uuid.UUID | None = None
    invoiceType: Literal["normal", "gst", "detailed"] = "normal"
    gstNumber: str = Field(default="", max_length=20)
    drugLicenceNumber: str = Field(default="", max_length=100)
    orderDiscount: Decimal = Field(default=Decimal("0.00"), ge=0, le=100, decimal_places=2, description="Original 0–100 percentage; up to six source decimal places, half-up rounded to two.")
    daysLimit: int = Field(default=0, ge=0, le=2147483647, strict=True)
    paymentLimit: Decimal = Field(default=Decimal("0.00"), ge=0, le=Decimal("9999999999999.99"), max_digits=15, decimal_places=2)
    status: Literal["active", "inactive"] = "active"
    pincode: str = Field(min_length=2, max_length=12)
    addressLine1: str = Field(min_length=1, max_length=300)
    addressLine2: str = Field(default="", max_length=300)
    landmark: str = Field(default="", max_length=200)
    country: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    city: str = Field(min_length=1, max_length=100)

    @field_validator("*", mode="before")
    @classmethod
    def trim(cls, value, info):
        if cls.master_read or info.field_name == "name":
            return value
        if isinstance(value, str):
            value = value.strip()
            if any((unicodedata.category(c).startswith("C") and
                    not (info.field_name == "name" and c in "\u200c\u200d")) or c in "\ufffe\uffff" for c in value):
                raise ValueError("Unsupported characters")
        return value

    @field_validator("dateOfJoining", mode="before")
    @classmethod
    def joining(cls, value):
        if value == "":
            return None
        if value is not None and (isinstance(value, datetime) or not (
            isinstance(value, date) or isinstance(value, str) and re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value)
        )):
            raise ValueError("Use an ISO calendar date")
        return value

    @field_validator("dateOfJoining")
    @classmethod
    def nonfuture(cls, value):
        if value and value > datetime.now(ZoneInfo("Asia/Kolkata")).date():
            raise ValueError("Joining date cannot be in the future")
        return value

    @field_validator("orderDiscount", mode="before", json_schema_input_type=str | int | None)
    @classmethod
    def discount(cls, value):
        if isinstance(value, (float, bool)):
            raise ValueError("Send rates as exact decimal strings")
        text = "0" if value is None or value == "" else str(value)
        if not re.fullmatch(r"\d{1,13}(?:\.\d{1,6})?", text):
            raise ValueError("Use up to thirteen integer and six source fractional digits")
        return Decimal(rate(text, Decimal("100")))

    @field_validator("paymentLimit", mode="before", json_schema_input_type=str | int | None)
    @classmethod
    def exact(cls, value):
        if isinstance(value, (float, bool)):
            raise ValueError("Send monetary values as exact decimal strings, not floating-point numbers")
        value = "0" if value is None or value == "" else str(value)
        if not re.fullmatch(r"\d{1,13}(?:\.\d{1,2})?", value):
            raise ValueError("Use a nonnegative exact decimal with at most two places")
        return Decimal(value).quantize(Decimal("0.01"))

    @field_validator("website")
    @classmethod
    def website_url(cls, value):
        if not value:
            return ""
        try:
            url = urlsplit(value)
            if (url.scheme not in ("https", "http") or not url.hostname
                    or url.username is not None or url.password is not None
                    or "\\" in value or any(c.isspace() for c in value)):
                raise ValueError()
            # Accessing port also rejects malformed/out-of-range ports.
            url.port
        except ValueError:
            raise ValueError("Use a complete http:// or https:// website without credentials.") from None
        return value

    @field_validator("email")
    @classmethod
    def mail(cls, value):
        if value:
            try:
                return validate_email(value, check_deliverability=False).normalized
            except EmailNotValidError:
                raise ValueError("Invalid email") from None
        return value

    @model_validator(mode="after")
    def business(self, info):
        if self.master_read:
            return self
        for key in ("phone", "alternatePhone"):
            value = getattr(self, key)
            if value:
                setattr(self, key, normalize_phone(value, self.dialCountry))
        if not self.phone and not self.email and not (info.context or {}).get("allow_legacy_contact"):
            raise ValueError("Enter either a phone number or an email address.")
        indian = self.country.lower() == "india"
        if not re.fullmatch(r"\d{6}" if indian else r"[a-zA-Z0-9][a-zA-Z0-9 -]{1,11}", self.pincode):
            raise ValueError("Invalid postal code")
        if self.invoiceType == "gst" and not self.gstNumber:
            raise ValueError("GST number is required for GST invoices")
        if self.gstNumber and not re.fullmatch(r"[0-9A-Z]{15}" if indian else r"[A-Za-z0-9 -]{5,20}", self.gstNumber.upper()):
            raise ValueError("Invalid GST number")
        self.gstNumber = self.gstNumber.upper()
        return self


class DoctorVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class DoctorEdit(DoctorFields):
    expected_version: int = Field(ge=1, strict=True)
    assignmentReason: str = Field(default="", max_length=1000)
    areaReason: str = Field(default="", max_length=1000)
    expected_area_version: int | None = Field(default=None, ge=1, strict=True)


class DoctorStatus(DoctorVersion):
    status: Literal["active", "inactive"]

class DoctorDeletion(DoctorVersion):
    """Only the concurrency version is client-owned."""


class DoctorContact(DoctorVersion):
    contactRequirement: Literal["required", "optional"]


class DoctorSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    expected_version: int = Field(ge=1, strict=True)


class DoctorBulk(MasterWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid")
    selected: list[DoctorSelection] = Field(min_length=1, max_length=100)
    operation: Literal["shift", "verification"]
    mrId: uuid.UUID | None = None
    verification: Literal["verified", "unverified"] | None = None
    reason: str = Field(default="", max_length=1000)

    @model_validator(mode="after")
    def selection(self):
        if len({s.id for s in self.selected}) != len(self.selected):
            raise ValueError("Duplicate selected doctors")
        if self.operation == "shift" and (not self.mrId or self.verification is not None):
            raise ValueError("Shift requires only an MR")
        if self.operation == "verification" and (not self.verification or self.mrId is not None):
            raise ValueError("Verification requires only a verification value")
        return self


class DoctorResponse(DoctorFields):
    master_read = True
    daysLimit: int | None = None
    doctorNumber: str
    id: uuid.UUID
    version: int
    areaVersion: int
    areaHeadquarterName: str
    mrStatus: str
    headquarterName: str
    zoneNames: list[str]
    verification: Literal["verified", "unverified"]
    mrName: str
    mrUserId: str
    zoneId: uuid.UUID | None
    zoneName: str
    hqName: str = ""
    areaName: str = ""
    assignmentWarnings: list[str]
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class DoctorPage(SearchSection):
    items: list[DoctorResponse]
    total: int
    filtered: int | None
    limit: int
    offset: int


class MRDoctorOverviewDomain(BaseModel):
    kind: Literal["immunotherapy", "kits", "spt", "lupin"]
    orderCount: int
    pendingFulfillment: int | None


class MRDoctorOverviewPaymentFlags(BaseModel):
    paid: int
    unpaid: int
    partial: int
    notTracked: int


class MRDoctorOverview(BaseModel):
    orderCount: int
    pendingFulfillment: int
    fulfillmentUntracked: int
    knownValueMinor: str | None = Field(description="Exact INR minor-unit subtotal of known saved prices; never an outstanding balance.")
    pricedOrders: int | None
    unpricedOrders: int | None
    valueAvailability: Literal["available", "unavailable"]
    valueUnavailableReason: Literal["scan_limit", "snapshot_unreadable", "scope_changed"] | None
    paymentFlags: MRDoctorOverviewPaymentFlags
    balanceAvailability: Literal["not_tracked"]
    domains: list[MRDoctorOverviewDomain]


class MRDoctorOpeningBalance(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount: str
    startYear: int
    endYear: int


class MRDoctorRead(BaseModel):
    """Read-only MR presentation DTO, deliberately independent of write validators.

    Contacts are never returned as writable phone/email fields on MR reads.
    Saved addresses remain visible under the shared MR contact policy.
    """
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    doctorNumber: str
    name: str
    phoneDisplay: str
    alternatePhoneDisplay: str
    emailDisplay: str
    dialCountry: DialCountry
    contactRequirement: Literal["required", "optional"]
    dateOfJoining: date | None
    registrationNumber: str
    qualification: str
    clinicName: str
    mrId: uuid.UUID
    mrName: str
    mrUserId: str
    zoneId: uuid.UUID | None
    zoneName: str
    hqId: uuid.UUID | None = None
    areaId: uuid.UUID | None = None
    hqName: str = ""
    areaName: str = ""
    invoiceType: Literal["normal", "gst", "detailed"]
    gstNumber: str
    drugLicenceNumber: str
    orderDiscount: Decimal
    daysLimit: int | None
    paymentLimit: Decimal
    status: Literal["active", "inactive"]
    verification: Literal["verified", "unverified"]
    pincode: str
    addressLine1: str
    addressLine2: str
    landmark: str
    country: str
    state: str
    city: str
    version: int
    assignmentWarnings: list[str]
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None
    orderSummary: MRDoctorOverview | None = Field(default=None, description="MR-scoped saved-order summary on list/detail reads only. Not a payment ledger.")
    openingBalance: MRDoctorOpeningBalance | None = Field(default=None, description="Saved active opening balance (current Indian financial year preferred, else most recent active financial year).")


class MRDoctorReadPage(SearchSection):
    items: list[MRDoctorRead]
    total: int
    filtered: int | None
    limit: int
    offset: int


class MRDoctorOrderRow(BaseModel):
    id: uuid.UUID
    number: str = Field(min_length=1, max_length=48)
    kind: Literal["immunotherapy", "kits", "spt", "lupin"]
    date: date | None
    status: Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned", "Saved"]


class MRDoctorOrderPage(BaseModel):
    items: list[MRDoctorOrderRow]
    nextCursor: str | None
    limit: int
    offset: int = 0
    total: int = 0
    filtered: int = 0


class SingleLocation(BaseModel):
    zoneId: uuid.UUID
    zoneName: str
    hqId: uuid.UUID
    hqName: str
    areaId: uuid.UUID
    areaName: str


class DefaultLocation(BaseModel):
    zoneId: uuid.UUID
    zoneName: str
    hqId: uuid.UUID | None = None
    hqName: str | None = None
    areaId: uuid.UUID | None = None
    areaName: str | None = None


class DoctorChoice(BaseModel):
    id: uuid.UUID
    doctorDaysLimit: int
    name: str
    userId: str
    status: str
    zoneId: uuid.UUID | None
    zoneName: str
    zoneStatus: Literal["active", "inactive"] | None
    usable: bool
    deleted: bool
    coverageScope: Literal["zone", "hq", "area"] | None = None
    singleLocation: SingleLocation | None = None
    defaultLocation: DefaultLocation | None = None


class DoctorChoices(SearchSection):
    items: list[DoctorChoice]
    total: int | None
    limit: int
    offset: int


class DoctorFilters(BaseModel):
    zones: list[dict[str, str]]
    headquarters: list[dict[str, str]] = Field(default_factory=list)
    states: list[str]
    missingMR: bool
    missingZone: bool


class DoctorImportRow(BaseModel):
    row: int
    name: str
    registrationNumber: str
    orderDiscount: str
    paymentLimit: str
    errors: list[str]


class DoctorReview(BaseModel):
    rows: list[DoctorImportRow]
    valid: bool
    digest: str


from app.schemas.import_outcome import ImportOutcome


class DoctorImportResult(ImportOutcome):
    imported: int


class DoctorAreaCorrection(MasterWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid")
    expected_area_version: int = Field(ge=1, strict=True)
    areaId: uuid.UUID | None
    reason: str = Field(min_length=10, max_length=1000)


class MappingIdentity(BaseModel):
    id: str
    name: str
    number: str


class MappingAreaSnapshot(BaseModel):
    id: str
    name: str
    headquarter: str


class MappingActor(BaseModel):
    id: str | None
    name: str


class MappingEventDetails(BaseModel):
    doctor: MappingIdentity
    previousMR: MappingIdentity | None
    newMR: MappingIdentity | None
    previousArea: MappingAreaSnapshot | None
    newArea: MappingAreaSnapshot | None
    actor: MappingActor
    reason: str


class DoctorAssignmentHistoryEvent(BaseModel):
    id: uuid.UUID
    kind: Literal["baseline", "initial", "transfer", "area"]
    recordedAt: datetime
    details: MappingEventDetails


class DoctorAssignmentHistoryPage(BaseModel):
    items: list[DoctorAssignmentHistoryEvent]
    total: int
    limit: int
    offset: int


class DoctorMappingReference(BaseModel):
    id: uuid.UUID
    name: str
    userId: str
    status: str
    usable: bool
    deleted: bool


class DoctorMappingReferences(SearchSection):
    items: list[DoctorMappingReference]
    total: int | None
    limit: int
    offset: int
