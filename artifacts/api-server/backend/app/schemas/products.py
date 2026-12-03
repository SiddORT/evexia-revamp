from app.schemas.record_updates import RecordUpdate
"""Whole-combo recipe quantities use the existing exact stock precision."""
import uuid
from datetime import date, datetime
from typing import Literal
from decimal import Decimal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.rates import rate
from app.schemas.quantities import quantity_string
from app.schemas.master_validation import MasterWriteFields
from app.schemas.inventory import MoveLine, MovementLocation, MovementActivity


class ProductMemberInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    allergenId: uuid.UUID
    quantity: str = Field(pattern=r"^(?:0|[1-9][0-9]{0,6})(?:\.[0-9]{1,6})?$", max_length=14)

    @field_validator("quantity")
    @classmethod
    def positive(cls, value):
        return quantity_string(value, positive=True)


class ProductFields(MasterWriteFields):
    master_names = {"name": ("product name", False)}
    model_config = ConfigDict(extra="forbid")
    name: str = Field(min_length=1, max_length=200)
    mrp: str
    sellingPrice: str
    status: Literal["active", "inactive"] = "active"
    members: list[ProductMemberInput] = Field(min_length=2, max_length=100)

    @field_validator("name")
    @classmethod
    def name_trim(cls, value):
        # Already normalized/validated by the write-only field base.
        return value

    @field_validator("mrp", "sellingPrice")
    @classmethod
    def price(cls, value):
        return rate(value)

    @model_validator(mode="after")
    def valid(self):
        if any(not member.quantity.isascii() for member in self.members):
            raise ValueError("Use ASCII digits and a decimal point for member quantities.")
        if len({m.allergenId for m in self.members}) != len(self.members):
            raise ValueError("Choose at least two distinct allergens, each only once.")
        if Decimal(self.sellingPrice) > Decimal(self.mrp):
            raise ValueError("Selling price must not exceed MRP. Both are independent combo-level values.")
        return self


class ProductCreate(ProductFields):
    idempotencyKey: uuid.UUID


class ProductEdit(ProductCreate):
    expected_version: int = Field(ge=1)


class ProductDelete(BaseModel):
    model_config = ConfigDict(extra="forbid")
    idempotencyKey: uuid.UUID
    expected_version: int = Field(ge=1)


class ProductStatus(ProductDelete):
    status: Literal["active", "inactive"]


class ProductMemberView(ProductMemberInput):
    name: str
    unit: str
    available: bool


class ProductView(BaseModel):
    id: uuid.UUID
    name: str
    mrp: str
    sellingPrice: str
    status: Literal["active", "inactive"]
    version: int
    members: list[ProductMemberView]
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None
    createdBy: str
    updatedBy: str
    deletedAt: datetime | None


class ProductQuantitySummary(BaseModel):
    productId: uuid.UUID
    productName: str
    unit: str
    quantity: str
    locationId: uuid.UUID | None = None
    locationName: str | None = None


class ProductSummary(BaseModel):
    products: int
    assemblies: int
    assembled: list[ProductQuantitySummary]
    remaining: list[ProductQuantitySummary]
    scope: str


class ProductPage(BaseModel):
    items: list[ProductView]
    filtered: int
    total: int
    offset: int
    limit: int
    summary: ProductSummary


class ProductReference(BaseModel):
    id: uuid.UUID
    name: str
    version: int
    unit: str


class ProductReferencePage(BaseModel):
    items: list[ProductReference]
    filtered: int
    offset: int
    limit: int


class ProductHistoryItem(BaseModel):
    id: uuid.UUID
    action: str
    at: datetime
    actor: str
    version: int
    before: ProductView | None
    after: ProductView


class ProductHistoryPage(BaseModel):
    items: list[ProductHistoryItem]
    filtered: int
    offset: int
    limit: int


class AssemblyInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    productId: uuid.UUID
    expected_version: int = Field(ge=1)
    locationId: uuid.UUID
    quantity: int = Field(ge=1, le=1000000, strict=True)
    allocations: list[MoveLine] = Field(min_length=2, max_length=100)
    batchNo: str = Field(min_length=1, max_length=80)
    expiryDate: date

    @field_validator("batchNo")
    @classmethod
    def batch_trim(cls, value):
        if not value.strip():
            raise ValueError("An explicit output batch is required; source batches remain separate.")
        return value.strip()


class AssemblyCreate(AssemblyInput):
    idempotencyKey: uuid.UUID
    reviewToken: str = Field(pattern=r"^[0-9a-f]{64}$")


class AssemblyComponent(BaseModel):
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
    receivedDate: date | None
    unit: str
    quantity: str
    before: str
    after: str
    productVersion: int


class AssemblySnapshot(BaseModel):
    productId: uuid.UUID
    productName: str
    version: int
    mrp: str
    sellingPrice: str
    members: list[ProductMemberView]
    location: MovementLocation
    quantity: int
    unit: str
    batchNo: str
    expiryDate: date
    components: list[AssemblyComponent]


class AssemblyReview(BaseModel):
    assembly: AssemblySnapshot
    reviewToken: str


class AssemblySaved(AssemblySnapshot):
    id: uuid.UUID
    lotId: uuid.UUID
    createdAt: datetime
    actor: str
    actorId: uuid.UUID
    outputBefore: str
    outputAfter: str
    activity: list[MovementActivity]


class AssemblyPage(BaseModel):
    items: list[AssemblySaved]
    filtered: int
    offset: int
    limit: int


from app.schemas.import_outcome import ImportOutcome


class ProductImportResult(ImportOutcome):
    id: uuid.UUID
    kind: Literal["product_import"]
    imported: int
    memberRows: int


class ProductImportRow(BaseModel):
    row: int
    name: str
    mrp: str
    sellingPrice: str
    status: str
    allergenId: str
    allergenName: str
    quantity: str
    errors: list[str]


class ProductImportReview(BaseModel):
    eligibleProducts: int
    eligibleMemberRows: int
    rows: list[ProductImportRow]
    products: int
    memberRows: int
    valid: bool
    digest: str


class ProductReconciliation(BaseModel):
    state: Literal["committed", "not_committed"]
    result: ProductView | AssemblySaved | ProductImportResult | None
