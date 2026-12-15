from app.schemas.record_updates import RecordUpdate
"""Vendor-only schemas: attribution is always server owned."""
import re
import uuid
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.vendor_phone import VENDOR_COUNTRIES, normalize_vendor_phone
from app.schemas.master_validation import MasterWriteFields

VendorCountry = Literal[*VENDOR_COUNTRIES]

ADDRESS_FIELDS = ("pincode", "country", "state", "city", "addressLine1", "addressLine2")
LEGACY_BUSINESS_FIELDS = (
    "vendorName", "gstNo", "registeredAddress",
    "contactPersonName", "emailId", "phoneNo", "dialCountry", "status",
)
BUSINESS_FIELDS = (
    "vendorName", "gstNo", "registeredAddress",
    *ADDRESS_FIELDS,
    "contactPersonName", "emailId", "phoneNo", "dialCountry", "status",
)


def compose_registered_address(address_line1, address_line2="", city="", state="", pincode="", country=""):
    parts = [str(part or "").strip() for part in (address_line1, address_line2, city, state, pincode, country)]
    return ", ".join(part for part in parts if part)


def _check_printable(value, *, allow_multiline=False):
    allowed = "\n\r\t" if allow_multiline else ""
    if any((ord(c) < 32 and c not in allowed) or ord(c) == 127 or
           0xD800 <= ord(c) <= 0xDFFF or c in "\ufffe\uffff" for c in value):
        raise ValueError("Unsupported characters.")
    return value


class _VendorContactFields(MasterWriteFields):
    master_names = {"vendorName": ("vendor name", False), "contactPersonName": ("contact person name", True)}
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    vendorName: str = Field(min_length=1, max_length=200)
    gstNo: str = Field(min_length=15, max_length=15)
    contactPersonName: str = Field(min_length=1, max_length=200)
    emailId: str = Field(min_length=3, max_length=320)
    dialCountry: VendorCountry = "IN"
    phoneNo: str = Field(min_length=1, max_length=30)
    status: Literal["active", "inactive"] = "active"

    @field_validator("vendorName", "contactPersonName", mode="before")
    @classmethod
    def normalize(cls, value):
        return value  # MasterWriteFields normalizes explicit writes only.

    @field_validator("gstNo", mode="before")
    @classmethod
    def uppercase_gst(cls, value):
        return value.strip().upper() if isinstance(value, str) else value

    @field_validator("gstNo")
    @classmethod
    def gst(cls, value):
        if not re.fullmatch(r"[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]", value):
            raise ValueError("Enter a valid 15-character GST number.")
        return value

    @field_validator("emailId")
    @classmethod
    def email(cls, value):
        if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", value):
            raise ValueError("Enter a valid email address.")
        return value

    @field_validator("vendorName", "contactPersonName", "emailId")
    @classmethod
    def printable_contact(cls, value):
        return _check_printable(value)

    @field_validator("phoneNo")
    @classmethod
    def phone(cls, value, info):
        return normalize_vendor_phone(value, info.data.get("dialCountry"))


class VendorLegacyFields(_VendorContactFields):
    business_fields = frozenset({"registeredAddress"})
    registeredAddress: str = Field(min_length=1, max_length=2000)

    @field_validator("registeredAddress")
    @classmethod
    def printable_registered(cls, value):
        return _check_printable(value, allow_multiline=True)


class VendorFields(_VendorContactFields):
    business_fields = frozenset({"registeredAddress", "addressLine1", "addressLine2", "city", "state", "country"})
    country: str = Field(min_length=1, max_length=100)
    state: str = Field(min_length=1, max_length=100)
    city: str = Field(min_length=1, max_length=100)
    pincode: str = Field(min_length=2, max_length=12)
    addressLine1: str = Field(min_length=1, max_length=300)
    addressLine2: str = Field(default="", max_length=300)
    registeredAddress: str = Field(default="", max_length=2000)

    @field_validator("country", "state", "city", "pincode", "addressLine1", "addressLine2", "registeredAddress")
    @classmethod
    def printable_address(cls, value, info):
        return _check_printable(value, allow_multiline=info.field_name == "registeredAddress")

    @field_validator("pincode")
    @classmethod
    def postal_code(cls, value, info):
        if cls.master_read:
            return value
        country = info.data.get("country")
        if country is None:
            return value
        indian = country.lower() == "india"
        if not re.fullmatch(r"\d{6}" if indian else r"[a-zA-Z0-9][a-zA-Z0-9 -]{1,11}", value):
            raise ValueError("Enter a valid 6-digit Indian pincode." if indian else "Enter a valid postal code.")
        return value

    @model_validator(mode="after")
    def compose_address(self):
        if self.master_read:
            return self
        self.registeredAddress = compose_registered_address(
            self.addressLine1, self.addressLine2, self.city, self.state, self.pincode, self.country
        )
        return self


class VendorEdit(VendorFields):
    expected_version: int = Field(ge=1, strict=True)


class VendorVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class VendorStatus(VendorVersion):
    status: Literal["active", "inactive"]


class VendorResponse(VendorFields):
    master_read = True
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=False)
    registeredAddress: str
    pincode: str = ""
    country: str = ""
    state: str = ""
    city: str = ""
    addressLine1: str = ""
    addressLine2: str = ""
    id: uuid.UUID
    version: int
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class VendorPage(BaseModel):
    items: list[VendorResponse]
    total: int
    filtered: int
    limit: int
    offset: int


class VendorFilterChoices(BaseModel):
    states: list[str] = Field(default_factory=list)
    cities: list[str] = Field(default_factory=list)
    citiesByState: dict[str, list[str]] = Field(default_factory=dict)
    limit: int


class VendorImportRow(BaseModel):
    row: int
    values: dict[str, str]
    errors: list[str]


class VendorReview(BaseModel):
    rows: list[VendorImportRow]
    valid: bool
    digest: str
    validCount: int
    invalidCount: int


from app.schemas.import_outcome import ImportOutcome


class VendorImportResult(ImportOutcome):
    imported: int
