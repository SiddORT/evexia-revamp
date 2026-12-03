"""Independent descriptive concentration and explicit, non-convertible quantities."""
import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Literal, ClassVar
from pydantic import BaseModel, ConfigDict, Field, field_validator
from app.schemas.expiry import ActualCost
from app.schemas.quantities import quantity_string, display_quantity


class ReserveInput(ActualCost):
    business_fields = frozenset({"notes", "costProvenance"})
    read_snapshot: ClassVar[bool] = False
    model_config = ConfigDict(extra="forbid")
    allergenId: uuid.UUID
    concentration: str = Field(min_length=1, max_length=200)
    quantity: str = Field(min_length=1, max_length=14)
    # New entry forms omit units; retain historical unit descriptions unchanged.
    unit: str = Field(default="", max_length=40)
    expiryDate: date
    locationId: uuid.UUID
    batch: str = Field(default="", max_length=100)
    notes: str = Field(default="", max_length=2000)

    @field_validator("expiryDate", mode="before")
    @classmethod
    def calendar_expiry(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", value):
            raise ValueError("Enter an expiry calendar date in YYYY-MM-DD format.")
        return value

    @field_validator("concentration", "unit", "batch", "notes")
    @classmethod
    def clean_text(cls, value, info):
        value = value.strip()
        if info.field_name == "concentration" and not value:
            raise ValueError("This field is required.")
        if any(ord(c) < 32 and c not in "\n\r\t" for c in value):
            raise ValueError("Control characters are not supported.")
        return value

    @field_validator("quantity")
    @classmethod
    def exact_quantity(cls, value):
        value = value.strip()
        if cls.read_snapshot:
            return display_quantity(value)
        return quantity_string(value, positive=True)


class ReserveCreate(ReserveInput):
    idempotencyKey: uuid.UUID
    reviewToken: str = Field(pattern=r"^[0-9a-f]{64}$")


class ReserveSnapshot(ReserveInput):
    master_read = True
    read_snapshot = True
    allergenName: str
    categoryId: uuid.UUID
    categoryName: str
    locationName: str
    allergenVersion: int
    categoryVersion: int
    locationVersion: int
    reserveOnly: Literal[True] = True
    expired: bool


class ReserveSaved(ReserveSnapshot):
    availableQuantity: str | None = None
    locationBalances: list[dict[str, str]] | None = None
    id: uuid.UUID
    actorId: uuid.UUID
    actor: str
    createdAt: str


class ReserveReview(BaseModel):
    record: ReserveSnapshot
    reviewToken: str


class ReservePage(BaseModel):
    items: list[ReserveSaved]
    filtered: int
    total: int
    offset: int
    limit: int


class ReserveReference(BaseModel):
    id: uuid.UUID
    name: str
    version: int
    categoryId: uuid.UUID | None = None
    categoryName: str | None = None


class ReserveReferences(BaseModel):
    items: list[ReserveReference]
    filtered: int
    offset: int
    limit: int


class ReserveReconciliation(BaseModel):
    state: Literal["committed", "not_committed"]
    result: ReserveSaved | None
