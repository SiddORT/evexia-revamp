from app.schemas.record_updates import RecordUpdate
import uuid
from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.product_categories import exact_price, exact_quantity
from app.schemas.rates import rate
from app.schemas.master_validation import MasterWriteFields

BUSINESS_FIELDS = ("name", "category_id", "storage_location_id", "selling_price", "gst",
                   "hsn_code", "concentration", "remark", "threshold_limit", "status", "mix")


class AllergenFields(MasterWriteFields):
    master_names = {"name": ("allergen name", False)}
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    category_id: uuid.UUID
    storage_location_id: uuid.UUID
    selling_price: str | None = Field(default=None, max_length=64, description="Optional plain decimal rate, up to six source places; half-up rounded and returned with two places. Omitted creates default to null; omitted edits preserve the saved price. Explicit null clears it.")
    gst: str = Field(min_length=1, max_length=64, description="Original percentage 0–100, up to six source places; half-up rounded and returned with two places.")
    hsn_code: str | None = Field(default=None, pattern=r"^[0-9]{1,16}$", description="Saved HSN snapshot. Required on ordinary creates; historical nulls remain readable.")
    concentration: str = Field(min_length=1, max_length=200)
    remark: str | None = Field(default=None, max_length=500)
    threshold_limit: str | None = Field(default=None, max_length=64)
    status: Literal["active", "inactive"]
    mix: bool = Field(strict=True, description="True means Mix; false means No Mix. Catalogue metadata, not a stock operation.")

    @field_validator("name", "concentration", mode="before")
    @classmethod
    def normalize(cls, value, info):
        if cls.master_read or info.field_name == "name":
            return value
        return " ".join(value.split()) if isinstance(value, str) else value

    @field_validator("remark", mode="before")
    @classmethod
    def normalize_remark(cls, value):
        if cls.master_read or value is None:
            return value
        if not isinstance(value, str):
            return value
        trimmed = " ".join(value.split())
        return trimmed or None

    @field_validator("name", "concentration", "remark")
    @classmethod
    def printable(cls, value):
        if value is None:
            return value
        if any(ord(char) < 32 or 0xD800 <= ord(char) <= 0xDFFF or char in "\ufffe\uffff" for char in value):
            raise ValueError("Unsupported characters")
        return value

    @field_validator("selling_price", mode="before")
    @classmethod
    def optional_decimal(cls, value):
        return None if value is None else exact_price(value)

    @field_validator("threshold_limit", mode="before")
    @classmethod
    def threshold(cls, value):
        return None if value is None else exact_quantity(value)

    @field_validator("gst", mode="before")
    @classmethod
    def tax(cls, value):
        return rate(value, Decimal("100"))


class AllergenVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class AllergenEdit(AllergenFields, AllergenVersion):
    pass


class DilutionMaterialSetup(AllergenFields):
    idempotencyKey: uuid.UUID


class AllergenStatus(AllergenVersion):
    status: Literal["active", "inactive"]


class AllergenResponse(AllergenFields):
    inventoryOnly: bool = False
    code: str
    master_read = True
    id: uuid.UUID
    version: int
    category_name: str
    storage_location_name: str
    category_status: Literal["active", "inactive", "deleted"]
    storage_location_status: Literal["active", "inactive", "deleted"]
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class AllergenPage(BaseModel):
    items: list[AllergenResponse]
    total: int
    filtered: int
    limit: int
    offset: int


class AllergenReference(BaseModel):
    id: uuid.UUID
    name: str
    status: Literal["active", "inactive", "deleted"]


class AllergenReferencePage(BaseModel):
    items: list[AllergenReference]
    total: int
    limit: int
    offset: int


class AllergenImportRow(BaseModel):
    row: int
    name: str
    category_name: str
    storage_location_name: str
    gst: str
    hsn_code: str | None
    concentration: str
    threshold_limit: str | None
    status: str
    mix: str
    errors: list[str]


class AllergenReview(BaseModel):
    rows: list[AllergenImportRow]
    valid: bool
    digest: str


from app.schemas.import_outcome import ImportOutcome


class AllergenImportResult(ImportOutcome):
    imported: int
