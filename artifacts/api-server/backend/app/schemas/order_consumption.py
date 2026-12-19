"""Protected consumption reporting and manual consumption contracts."""
import uuid
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator
from app.schemas.master_validation import BusinessWriteFields


class OrderConsumptionPortion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str
    allergenId: str
    allergenCode: str | None = None
    allergenName: str
    categoryId: str | None = None
    categoryName: str | None = None
    lotId: str
    batchNo: str | None
    locationId: str | None
    locationName: str
    orderId: str | None
    orderNumber: str | None
    suborder: str | None
    attribution: Literal["exact", "unique_historical", "unavailable", "manual"]
    source: Literal["order", "manual"] = "order"
    reason: str | None = None
    actor: str | None = None
    quantity: str
    unit: Literal["ml"]
    consumedAt: datetime
    version: int = 1
    updatedAt: datetime | None = None
    updatedBy: str | None = None


class OrderConsumptionPage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    items: list[OrderConsumptionPortion]
    filtered: int
    total: int
    offset: int
    limit: int


class ConsumptionFilterOption(BaseModel):
    model_config = ConfigDict(extra="forbid")
    value: str
    label: str


class OrderConsumptionFilters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    suborders: list[ConsumptionFilterOption]
    allergens: list[ConsumptionFilterOption]
    categories: list[ConsumptionFilterOption]
    batches: list[ConsumptionFilterOption]
    locations: list[ConsumptionFilterOption]


class ManualConsumptionAllergenChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    productId: uuid.UUID
    allergenCode: str | None = None
    name: str
    concentration: str
    unit: Literal["ml"]
    available: str


class ManualConsumptionLotChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lotId: uuid.UUID
    locationId: uuid.UUID | None
    locationName: str
    available: str
    batchNo: str | None
    expiryDate: str | None = None
    source: str


class ManualConsumptionOrderChoice(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: uuid.UUID
    number: str
    status: str
    date: str
    hasPriorConsumption: bool
    suborders: list[str]


class ManualConsumptionChoices(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allergens: list[ManualConsumptionAllergenChoice]
    lots: list[ManualConsumptionLotChoice]
    orders: list[ManualConsumptionOrderChoice]
    asOf: datetime


class ManualConsumptionCreate(BusinessWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid")
    allergenId: uuid.UUID
    lotId: uuid.UUID
    locationId: uuid.UUID | None = None
    quantity: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,6})?$", max_length=14)
    orderId: uuid.UUID | None = None
    suborder: str | None = Field(None, max_length=100)
    reason: str = Field(min_length=1, max_length=2000)

    @model_validator(mode="after")
    def valid(self):
        if not self.reason.strip():
            raise ValueError("A reason or note is required.")
        if self.suborder is not None and self.suborder.strip() and self.orderId is None:
            raise ValueError("Select an Immunotherapy order before specifying a suborder.")
        return self


class ManualConsumptionEdit(ManualConsumptionCreate):
    expectedVersion: int = Field(ge=1)


class ManualConsumptionSaved(OrderConsumptionPortion):
    before: str
    after: str
