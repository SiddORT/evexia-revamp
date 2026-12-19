"""Inventory uses exact procurement quantity strings, never JSON floating point."""
import uuid
from datetime import date, datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, model_validator, field_validator
from app.schemas.quantities import display_quantity
from app.schemas.master_validation import BusinessWriteFields


class MoveLine(BaseModel):
    model_config = ConfigDict(extra="forbid")
    lotId: uuid.UUID
    quantity: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,6})?$", max_length=14, description="Source quantity; exact half-up normalization to hundredths before review and commit.")
    sourceKind: Literal["inventory", "reserve"] = "inventory"
    dilute: bool | None = None
    dilutionFactor: Literal[2, 5, 10] | None = None
    resultingExpiryDate: date | None = None

    @model_validator(mode="after")
    def dilution_choice(self):
        if self.sourceKind == "reserve":
            if self.dilute is None:
                raise ValueError("Choose Yes or No for dilution of each reserve.")
            if self.dilute != (self.dilutionFactor is not None):
                raise ValueError("Choose a factor only when diluting.")
            if not self.dilute and self.resultingExpiryDate is not None:
                raise ValueError("Post-dilution expiry date applies only when diluting an in-house reserve.")
        elif self.dilute is not None or self.dilutionFactor is not None or self.resultingExpiryDate is not None:
            raise ValueError("Dilution applies only to protected in-house reserves.")
        return self


class MoveInput(BusinessWriteFields):
    business_fields = frozenset({"otherName"})
    model_config = ConfigDict(extra="forbid")
    sourceId: uuid.UUID | None
    destinationId: uuid.UUID
    date: date
    deliveryMode: Literal["staff", "other"]
    staffId: uuid.UUID | None = None
    otherName: str | None = Field(default=None, max_length=120)
    lines: list[MoveLine] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def valid(self):
        if self.sourceId == self.destinationId:
            raise ValueError("Source and destination must differ.")
        if self.deliveryMode == "staff":
            if not self.staffId or self.otherName is not None:
                raise ValueError("Choose staff without a custom name.")
        elif self.staffId is not None or not self.otherName or not self.otherName.strip():
            raise ValueError("Enter a delivery name without a staff reference.")
        return self


class MoveCreate(MoveInput):
    idempotencyKey: uuid.UUID
    reviewToken: str = Field(pattern=r"^[0-9a-f]{64}$")


class InitializationInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    receiptId: uuid.UUID
    reviewToken: str = Field(pattern=r"^[0-9a-f]{64}$")


class InventoryCoverage(BaseModel):
    complete: bool
    pendingReceipts: int
    contract: str
    sales: str
    openings: str


class InventoryComponentProvenance(BaseModel):
    source: str | None = None
    adjustmentId: uuid.UUID | None = None
    openingId: uuid.UUID | None = None
    lotId: uuid.UUID
    receiptId: uuid.UUID | None
    receiptNumber: str | None
    lineId: uuid.UUID | None
    productId: uuid.UUID
    productName: str
    batchNo: str | None
    expiryDate: date | None
    unit: str
    quantity: str
    before: str
    after: str


class InventoryRecipeMember(BaseModel):
    allergenId: uuid.UUID
    name: str
    quantity: str
    unit: str
    available: bool

    @field_validator("quantity")
    @classmethod
    def present_quantity(cls, value):
        return display_quantity(value)


class InventoryRecipeSnapshot(BaseModel):
    version: int
    members: list[InventoryRecipeMember]


class InventoryProvenance(BaseModel):
    @field_validator("quantity", "available", "unitRate", "openingValue", "mrp", "sellingPrice",
                     "assembledQuantity", "resultingQuantity", "sourceBefore", "sourceAfter",
                     "destinationBefore", "destinationAfter", check_fields=False)
    @classmethod
    def present_business_value(cls, value):
        return None if value is None else display_quantity(value)
    sourceKind: Literal["inventory", "reserve"] = "inventory"
    reserveId: uuid.UUID | None = None
    reserveOnly: bool = False
    concentration: str | None = None
    resultingConcentration: str | None = None
    resultingQuantity: str | None = None
    resultingExpiryDate: date | None = None
    dilutionFactor: Literal[2, 5, 10] | None = None
    destinationLotId: uuid.UUID | None = None
    sourceMovementId: uuid.UUID | None = None
    source: str | None = None
    adjustmentId: uuid.UUID | None = None
    openingId: uuid.UUID | None = None
    unitRate: str | None = None
    openingValue: str | None = None
    openingLocation: dict | None = None
    recordedDate: date | None = None
    historicalData: str | None = None
    itemKind: Literal["allergen", "combo"] = "allergen"
    assemblyId: uuid.UUID | None = None
    comboProductId: uuid.UUID | None = None
    assembledQuantity: str | None = None
    recipe: InventoryRecipeSnapshot | None = None
    sourceComponents: list[InventoryComponentProvenance] | None = None
    mrp: str | None = None
    sellingPrice: str | None = None


class InventoryLotView(InventoryProvenance):
    receiptId: uuid.UUID | None
    receiptNumber: str | None
    lineId: uuid.UUID | None
    productId: uuid.UUID
    productName: str
    batchNo: str | None
    expiryDate: date | None
    receivedDate: date | None
    originalCreatedAt: str
    unit: str
    lotId: uuid.UUID
    locationId: uuid.UUID | None
    locationName: str
    quantity: str


class InventoryStockRow(BaseModel):
    @field_validator("thresholdLimit", "sellingPrice", "quantity", "unallocatedQuantity",
                     "physicalQuantity", "unknownExpiryOpeningQuantity", "physicalUnallocatedQuantity")
    @classmethod
    def present_business_value(cls, value):
        return None if value is None else display_quantity(value)
    thresholdLimit: str | None = None
    unallocatedQuantity: str = "0.00"
    itemKind: Literal["allergen", "combo", "in_house_reserve"] = "allergen"
    productId: uuid.UUID
    code: str | None = None
    name: str
    category: str
    categoryId: uuid.UUID | None
    concentration: str
    sellingPrice: str | None
    quantity: str
    physicalQuantity: str = Field(description="Stock Status quantity: usable stock plus remaining unknown-expiry openings and unexpired in-house reserves; excludes other unusable stock.")
    unknownExpiryOpeningQuantity: str = Field(description="Remaining physical allergen openings with unknown expiry; not usable.")
    physicalUnallocatedQuantity: str = Field(description="Unallocated portion of the Stock Status physical quantity.")
    physicalLots: list[InventoryLotView] = Field(description="Live lot/location balances underlying physicalQuantity; not a usable-lot selector.")
    unit: str
    lots: list[InventoryLotView]
    state: str


class InventoryStockChoice(BaseModel):
    itemKind: Literal["allergen", "combo", "in_house_reserve"] = "allergen"
    productId: uuid.UUID
    name: str
    concentration: str
    category: str
    categoryId: uuid.UUID | None


class InventoryStockPage(BaseModel):
    filterOptions: list[InventoryStockChoice] = Field(default_factory=list)
    items: list[InventoryStockRow]
    snapshot: list[InventoryStockRow] | None = None
    filtered: int
    total: int
    limit: int
    offset: int
    asOf: datetime
    coverage: InventoryCoverage


class MovementLocation(BaseModel):
    id: uuid.UUID | None
    name: str
    address: str
    pincode: str
    countryCode: str
    state: str
    city: str
    version: int


class MovementLineView(InventoryProvenance):
    receiptId: uuid.UUID | None
    receiptNumber: str | None
    lineId: uuid.UUID | None
    productId: uuid.UUID
    productName: str
    categoryId: uuid.UUID | None = None
    categoryName: str | None = None
    batchNo: str | None
    expiryDate: date | None
    receivedDate: date | None
    originalCreatedAt: str
    unit: str
    lotId: uuid.UUID
    quantity: str
    sourceBefore: str
    sourceAfter: str
    destinationBefore: str
    destinationAfter: str
    productVersion: int


class MovementSnapshot(BaseModel):
    source: MovementLocation
    destination: MovementLocation
    date: date
    deliveryMode: Literal["staff", "other"]
    staffId: uuid.UUID | None
    deliveredBy: str
    staffVersion: int | None
    lines: list[MovementLineView]


class MovementReview(BaseModel):
    movement: MovementSnapshot
    reviewToken: str
    version: int | None = None


class MovementActivity(BaseModel):
    action: str
    at: datetime
    actor: str
    requestId: str | None


class MovementSummary(BaseModel):
    movements: int
    lots: int
    scope: str


class MovementSaved(MovementSnapshot):
    id: uuid.UUID
    createdAt: datetime
    actor: str
    actorId: uuid.UUID
    appendOnly: bool
    version: int = 1
    updatedAt: datetime | None = None
    updatedBy: str | None = None
    editable: bool = False
    editBlockedReason: str | None = None
    activity: list[MovementActivity]
    summary: MovementSummary | None


class MovementPage(BaseModel):
    items: list[MovementSaved]
    filtered: int
    total: int
    limit: int
    offset: int
    summary: MovementSummary | None


class MovementReconciliation(BaseModel):
    state: Literal["committed", "not_committed"]
    movement: MovementSaved | None


class InventoryReference(InventoryProvenance):
    # Location/Staff choices must stay minimal; provenance applies only to lots.
    itemKind: Literal["allergen", "combo"] | None = None
    id: uuid.UUID
    name: str
    available: str | None = None
    productId: uuid.UUID | None = None
    productName: str | None = None
    allergenCode: str | None = None
    categoryId: uuid.UUID | None = None
    categoryName: str | None = None
    batchNo: str | None = None
    expiryDate: date | None = None
    receiptId: uuid.UUID | None = None
    receiptNumber: str | None = None
    unit: str | None = None


class InventoryReferencePage(BaseModel):
    items: list[InventoryReference]
    filtered: int
    offset: int
    limit: int


class InventoryHistoryItem(BaseModel):
    id: uuid.UUID
    at: datetime
    lotId: uuid.UUID
    locationId: uuid.UUID | None
    movementId: uuid.UUID | None
    delta: str
    before: str
    after: str
    actor: str
    source: str


class InventoryHistoryPage(BaseModel):
    items: list[InventoryHistoryItem]
    filtered: int
    offset: int
    limit: int
    scope: str


class InventoryInitializationItem(BaseModel):
    receiptId: uuid.UUID
    state: Literal["eligible", "current", "unavailable"]
    version: int | None = None
    reviewToken: str | None
    historicalLocationGeography: str | None = None
    reconciliation: list[dict[str, str | bool]] | None = None
    originalCreatedAt: str | None = None
    initializedAt: str | None = None


class InventoryInitializationPage(BaseModel):
    items: list[InventoryInitializationItem]
    offset: int
    limit: int
    coverage: InventoryCoverage
