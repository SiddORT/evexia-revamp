import uuid
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field
from app.schemas.master_validation import BusinessWriteFields


class FinishedSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    groupIndex: int = Field(ge=0, le=999)
    unitId: uuid.UUID
    recipeToken: str = Field(pattern=r"^[0-9a-f]{64}$")


class FinishedAction(BusinessWriteFields):
    business_fields = frozenset({"reason"})
    model_config = ConfigDict(extra="forbid")
    sourceKind: Literal["finished"] = "finished"
    batchId: uuid.UUID
    expectedVersion: int = Field(ge=1, strict=True)
    reason: str = Field(min_length=3, max_length=1000)
    operation: Literal["push", "flush"]


class FinishedCommit(FinishedAction):
    reviewToken: str = Field(pattern=r"^[0-9a-f]{64}$")
    idempotencyKey: uuid.UUID


class FinishedCandidate(BaseModel):
    unitId: uuid.UUID
    returnedAt: str | None
    expiryDate: str
    notice: str


class FinishedMatchGroup(BaseModel):
    groupIndex: int
    state: Literal["available", "unavailable"]
    recipeToken: str | None = None
    items: list[FinishedCandidate]
    filtered: int
    offset: int = 0
    limit: int = 10
    reason: str | None = None


class FinishedMatches(BaseModel):
    groups: list[FinishedMatchGroup]
    businessDate: str
    notice: str


class FinishedFloorAllergen(BaseModel):
    name: str | None
    concentration: str | None


class FinishedFloorSummary(BaseModel):
    id: uuid.UUID
    version: int
    bottleNumber: str
    orderNumber: str
    state: Literal["available", "expired", "used", "disposal", "disposed"]
    expiryDate: str
    daysLeft: int
    mrp: str | None
    actualCost: str | None


class FinishedFloorBottle(FinishedFloorSummary):
    allergens: list[FinishedFloorAllergen]
    volumeMl: str | None
    arrivedBy: Literal["return", "cancellation"]
    arrivedAt: str | None
    usedOrderNumber: str | None
    usedBottleNumber: str | None


class FinishedFloorOlderBottle(BaseModel):
    bottleNumber: str
    allergens: list[FinishedFloorAllergen]


class FinishedFloorOlderReturn(BaseModel):
    key: str
    orderNumber: str
    returnedAt: str | None
    bottles: list[FinishedFloorOlderBottle]


class FinishedFloorIngredient(BaseModel):
    name: str | None
    quantityMl: str | None
    batchNo: str | None
    expiryDate: str | None
    locationName: str | None


class FinishedFloorEvent(BaseModel):
    at: str
    text: str


class FinishedFloorDetail(FinishedFloorSummary):
    ingredients: list[FinishedFloorIngredient]
    timeline: list[FinishedFloorEvent]


class FinishedPage(BaseModel):
    items: list[FinishedFloorBottle]
    olderReturns: list[FinishedFloorOlderReturn]
    olderReturnCount: int | None
    filtered: int
    offset: int
    limit: int
    asOf: str


class FinishedReview(BaseModel):
    batch: dict
    reviewToken: str
