from app.schemas.record_updates import RecordUpdate
import re
import uuid
from datetime import date, datetime, timezone
from typing import Literal, Annotated

from pydantic import BaseModel, ConfigDict, EmailStr, Field, StringConstraints, field_validator, model_validator

from app.schemas.phone import DialCountry, normalize_phone
from app.schemas.master_validation import BusinessWriteFields

StaffBusinessRole = Annotated[str, StringConstraints(min_length=1, max_length=100, pattern=r"^[^\x00-\x1f\x7f]+$")]
StaffBusinessStatus = Literal["active", "inactive"]


class StaffRoleChoice(BaseModel):
    id: uuid.UUID | None = None
    name: StaffBusinessRole


class StaffRoleChoices(BaseModel):
    items: list[StaffRoleChoice]
    total: int


class StaffAccessRecord(BaseModel):
    id: uuid.UUID
    name: str
    employeeCode: str | None
    status: StaffBusinessStatus
    role: str
    workspace_login_enabled: bool


class StaffAccessPage(BaseModel):
    items: list[StaffAccessRecord]
    total: int
    filtered: int


class StaffAccessSearch(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    query: str = Field(min_length=2, max_length=200)
    status: StaffBusinessStatus | None = None
    workspace_login_enabled: bool | None = None
    cursor: uuid.UUID | None = None
    limit: int = Field(default=100, ge=1, le=100)

    @field_validator("query")
    @classmethod
    def safe_query(cls, value):
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError("Invalid search")
        return value


class StaffAccessSearchPage(BaseModel):
    items: list[StaffAccessRecord]
    has_more: bool
    next_cursor: uuid.UUID | None
    scanned: int
    scan_limit: int
    limit: int


class StaffDesignationReferencePage(BaseModel):
    items: list["StaffDesignationChoice"]
    total: int


class StaffDirectoryFilters(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    status: StaffBusinessStatus | None = None
    designation_id: uuid.UUID | None = None
    role: StaffBusinessRole | None = None


class StaffDesignationChoice(BaseModel):
    id: uuid.UUID
    name: str
    status: StaffBusinessStatus
    deleted: bool


class StaffDesignationChoices(BaseModel):
    items: list[StaffDesignationChoice]
    has_more: bool
    next_cursor: uuid.UUID | None


class StaffFields(BusinessWriteFields):
    business_fields = frozenset({"name"})
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    name: str = Field(min_length=1, max_length=200)
    email: EmailStr = Field(max_length=320)
    phone: str = Field(min_length=1, max_length=30)
    dialCountry: DialCountry = "IN"
    custom_role_id: uuid.UUID | None = None
    designation_id: uuid.UUID
    dateOfJoining: date
    status: Literal["active", "inactive"]
    employeeCode: Annotated[str, StringConstraints(min_length=1, max_length=64, pattern=r"^[^\x00-\x1f\x7f-\x9f]+$")]

    @field_validator("employeeCode", mode="before")
    @classmethod
    def employee_code(cls, value):
        if value is None:
            return None
        if not isinstance(value, str) or any(ord(c) < 32 or 127 <= ord(c) <= 159 for c in value):
            raise ValueError("Employee Code must not contain control characters")
        return value.strip() or None

    @field_validator("name")
    @classmethod
    def safe_text(cls, value):
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError("Invalid text")
        return value

    @field_validator("email")
    @classmethod
    def normalized_email(cls, value):
        return str(value).lower()

    @field_validator("dateOfJoining")
    @classmethod
    def joining_day(cls, value):
        if value < date(1900, 1, 1) or value > datetime.now(timezone.utc).date():
            raise ValueError("Invalid joining date")
        return value

    @model_validator(mode="after")
    def phone_country(self):
        self.phone = normalize_phone(self.phone, self.dialCountry, "staff")
        return self


class StaffEdit(StaffFields):
    custom_role_id: uuid.UUID | None = None
    expected_version: int = Field(ge=1)


class StaffCreate(StaffFields):
    employeeCode: str | None = None
    # Preserve spaces exactly, as in MR credentials; never strip passwords.
    initialPassword: Annotated[str, StringConstraints(strip_whitespace=False, min_length=12, max_length=128)] | None = None

    @field_validator("initialPassword", mode="before")
    @classmethod
    def exact_password(cls, value):
        return value


class StaffStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["active", "inactive"]
    expected_version: int = Field(ge=1)


class StaffDeletion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class StaffAccess(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)
    custom_role_id: uuid.UUID | None
    workspace_login_enabled: bool = Field(strict=True)


class StaffResponse(StaffFields):
    master_read = True
    employeeCode: str | None
    role: str
    role_resolution_required: bool = False
    role_available: bool = False
    login_identifiers_ready: bool | None = None
    legacy_role: str | None = None
    designationName: str
    deleted_at: datetime | None = None
    deleted_by: uuid.UUID | None = None
    id: uuid.UUID
    version: int
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None
    custom_role_id: uuid.UUID | None = None
    workspace_login_enabled: bool | None = None


class StaffCreated(BaseModel):
    record: StaffResponse
    initial_password: str | None


class StaffPage(BaseModel):
    items: list[StaffResponse]
    has_more: bool
    limit: int
    offset: int


class StaffSearch(StaffDirectoryFilters):
    query: str = Field(min_length=2, max_length=200)
    cursor: uuid.UUID | None = None
    limit: int = Field(default=100, ge=1, le=100)

    @field_validator("query")
    @classmethod
    def safe_query(cls, value):
        if any(ord(c) < 32 or ord(c) == 127 for c in value):
            raise ValueError("Invalid search")
        return value


class StaffSearchPage(BaseModel):
    items: list[StaffResponse]
    has_more: bool
    next_cursor: uuid.UUID | None
    scanned: int
    scan_limit: int
    limit: int
