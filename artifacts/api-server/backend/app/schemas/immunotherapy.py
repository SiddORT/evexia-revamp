"""Untrusted writes contain references and clinical values, never identity snapshots."""
import uuid
from decimal import Decimal, ROUND_HALF_UP
from datetime import date
from typing import Literal, Annotated
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator, AfterValidator
from app.schemas.quantities import quantity_string
from app.schemas.finished import FinishedSelection
from app.schemas.master_validation import BusinessWriteFields

Result = Annotated[str, Field(pattern=r"^\d{1,6}(?:\.\d{1,2})?$")]
Amount = Annotated[str, Field(pattern=r"^\d{1,10}(?:\.\d{1,2})?$")]
SignedAmount = Annotated[str, Field(pattern=r"^-?\d{1,10}(?:\.\d{1,2})?$")]
def volume(value):
    integer, separator, fraction = value.partition(".")
    return quantity_string((integer.lstrip("0") or "0") + (separator + fraction if separator else ""),
                           maximum=Decimal("999999.999999"))


Volume = Annotated[str, Field(pattern=r"^[0-9]{1,6}(?:\.[0-9]{1,6})?$")]
Status = Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned", "Cancelled"]
Dosage = Literal["PD", "DD", "B1", "B2", "B3", "B4", "B5", "B6", "B7", "B8"]


class Strict(BusinessWriteFields):
    model_config = ConfigDict(extra="forbid")


class ImmPreviousOrderSource(Strict):
    date: date
    dosage: Dosage | None
    status: Status


class ImmNextDosage(Strict):
    """Minimal authorized order metadata, not administration/clinical history."""
    patientId: uuid.UUID
    state: Literal["no_history", "suggested", "end_of_series", "unsupported_dosage"]
    source: ImmPreviousOrderSource | None
    suggestedDosage: Dosage | None


class ImmItem(Strict):
    allergenId: uuid.UUID
    result: Result
    rate: Amount | None = None
    extract: Volume | None = None
    dilution: Volume | None = None
    suborderId: str | None = Field(default=None, pattern=r"^(?:SUB(?:[0-9]{3,12}|-[0-9]{6,12})|IT-[0-9]{6,}[A-Z]+)$")

    @field_validator("extract", "dilution")
    @classmethod
    def normalized_volume(cls, value):
        return None if value is None else volume(value)


class ImmBottle(Strict):
    id: str = Field(min_length=1, max_length=100)
    mrp: Amount | None = None
    items: list[ImmItem] = Field(min_length=1, max_length=100)

    @model_validator(mode="after")
    def unique(self):
        if len({i.allergenId for i in self.items}) != len(self.items):
            raise ValueError("Duplicate allergens in a bottle")
        return self


class ImmInput(Strict):
    business_fields = frozenset({"remarks"})
    finishedSelections: list[FinishedSelection] = Field(default_factory=list, max_length=1000)
    refreshQuote: bool = False
    pricingBasis: Literal["allergen_rates", "legacy_bottle_mrp", "suborder_mrp_v1"] | None = None
    orderDate: date | None = None
    patientId: uuid.UUID
    doctorId: uuid.UUID
    mrId: uuid.UUID
    dosage: Dosage
    histamine: Result
    saline: Result
    groups: list[ImmBottle] = Field(min_length=1, max_length=1000)
    remarks: str = Field(default="", max_length=4000)
    shipping: Literal["patient", "doctor"]
    status: Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned"] = "Confirmed"
    poNumber: str | None = Field(default=None, min_length=1, max_length=100)
    attachmentIds: list[uuid.UUID] = Field(default_factory=list, max_length=10)

    @field_validator("poNumber", mode="before")
    @classmethod
    def optional_po(cls, value):
        # Direct writes and both import stages share the same normalization.
        # Keep nonblank values intact, including their original length bounds.
        return None if isinstance(value, str) and not value.strip() else value

    @model_validator(mode="after")
    def unique(self):
        if len({g.id for g in self.groups}) != len(self.groups):
            raise ValueError("Bottle IDs must be unique")
        if len(set(self.attachmentIds)) != len(self.attachmentIds):
            raise ValueError("Duplicate attachments")
        if sum(len(g.items) for g in self.groups) > 1000:
            raise ValueError("An order supports at most 1,000 allergen items across all bottles")
        return self


class ImmFinancialInput(Strict):
    """Explicit INR facts; no catalogue/GST-policy inference."""
    version: Literal[1]
    taxableAmount: Amount
    preDiscountAmount: Amount
    gstAmount: Amount
    discountAmount: Amount
    finalPayable: Amount
    discountType: Literal["flat", "percent"] | None = None
    discountValue: Amount | None = None
    roundOffEnabled: bool | None = None
    roundOffAmount: SignedAmount | None = None
    lastAmount: Amount | None = None

    @model_validator(mode="after")
    def reconcile(self):
        fields = ("taxableAmount", "preDiscountAmount", "gstAmount", "discountAmount", "finalPayable")
        if any(Decimal(getattr(self, f)) > Decimal("100000000") for f in fields):
            raise ValueError("Each amount must not exceed INR 10 crore")
        base = Decimal(self.preDiscountAmount)
        gst = Decimal(self.gstAmount)
        discount = Decimal(self.discountAmount)
        final = Decimal(self.finalPayable)
        if base + gst - discount != final:
            raise ValueError("Pre-discount amount plus GST minus discount must equal final payable")

        if (self.discountType is None) != (self.discountValue is None):
            raise ValueError("Discount type and discount value must both be provided or both omitted")
        if self.discountType == "flat":
            val = Decimal(self.discountValue)
            if val > Decimal("100000000"):
                raise ValueError("Discount value must not exceed INR 10 crore")
            if val != discount:
                raise ValueError("Flat discount value must equal discount amount")
        elif self.discountType == "percent":
            val = Decimal(self.discountValue)
            if val > Decimal("100"):
                raise ValueError("Percentage discount must not exceed 100%")
            expected_discount = ((base + gst) * val / Decimal("100")).quantize(
                Decimal("0.01"), rounding=ROUND_HALF_UP
            )
            if expected_discount != discount:
                raise ValueError("Percentage discount does not match discount amount")

        round_fields = (self.roundOffEnabled, self.roundOffAmount, self.lastAmount)
        if any(v is not None for v in round_fields):
            if not all(v is not None for v in round_fields):
                raise ValueError("Round-off enabled, round-off amount, and last amount must all be provided together")
            adj = Decimal(self.roundOffAmount)
            last = Decimal(self.lastAmount)
            if last > Decimal("100000000"):
                raise ValueError("Last amount must not exceed INR 10 crore")
            if self.roundOffEnabled:
                expected_last = final.quantize(Decimal("1"), rounding=ROUND_HALF_UP).quantize(Decimal("0.01"))
                expected_adj = (expected_last - final).quantize(Decimal("0.01"))
                if adj != expected_adj or last != expected_last:
                    raise ValueError("Round-off adjustment and last amount must match nearest-rupee half-up rounding")
            else:
                if adj != Decimal("0.00") or last != final:
                    raise ValueError("When round-off is disabled, round-off amount must be 0.00 and last amount must equal final payable")
            if final + adj != last:
                raise ValueError("Final payable plus round-off must equal last amount")
        return self


class ImmFinancialRecord(ImmFinancialInput):
    source: Literal["admin_manual_v1"]
    recordedBy: uuid.UUID
    recordedAt: str


class ImmWrite(ImmInput):
    financialBreakdown: ImmFinancialInput | None = None
    quoteToken: str | None = Field(default=None, pattern=r"^[0-9a-f]{64}$")
    decision: Literal["approve", "reject"] | None = None
    idempotencyKey: uuid.UUID
    expected_version: int | None = Field(default=None, ge=1, strict=True)

    @field_validator("financialBreakdown")
    @classmethod
    def no_clearing(cls, value):
        if value is None:
            raise ValueError("Omit unchanged evidence; null cannot erase saved evidence")
        return value


class ImmFinishedMatchInput(Strict):
    values: ImmInput
    orderId: uuid.UUID | None = None
    expected_version: int | None = Field(default=None, ge=1, strict=True)


class ImmImportEntry(Strict):
    id: uuid.UUID | None = None
    expected_version: int | None = Field(default=None, ge=1, strict=True)
    values: ImmInput


class ImmImport(Strict):
    entries: list[ImmImportEntry] = Field(min_length=1, max_length=500)
    idempotencyKey: uuid.UUID
    reviewToken: str = ""
    confirmUpdates: bool = False


from app.schemas.order_irn import ImmOrderIRN, ImmIRNCorrectionReceipt


class ImmRecord(BaseModel):
    financialBreakdown: ImmFinancialRecord | None = None
    cancellation: dict | None = None
    adminEditable: bool = False
    finishedSelections: list[dict] = Field(default_factory=list)
    irn: ImmOrderIRN | None = None
    irnCanRecord: bool = False
    irnCanCorrect: bool = False
    pricingPolicy: str | None = None
    pricingEvidence: dict | None = None
    materialConsumption: dict | None = None
    reviewHistory: list[dict] = Field(default_factory=list)
    correctionSaved: bool = False
    pricingNeedsReview: bool = False
    mrEditable: bool = False
    decisionEligibility: dict | None = None
    rejection: dict | None = None
    approval: dict | None = None
    """Encrypted document projected only after protected authorization."""
    id: uuid.UUID
    number: str
    orderBatchNo: str | None = None
    date: str
    version: int
    patientId: uuid.UUID
    doctorId: uuid.UUID
    mrId: uuid.UUID
    status: Status
    dosage: str
    histamine: str
    saline: str
    remarks: str
    shipping: str
    patient: dict
    doctor: dict
    mr: dict
    recipient: dict
    groups: list[dict]
    attachments: list[dict]
    totalMinor: int | None
    pricingBasis: Literal["allergen_rates", "legacy_bottle_mrp", "suborder_mrp_v1"] = "legacy_bottle_mrp"
    historicalGroups: list[dict] | None = None
    historicalPricingBasis: str | None = None
    historicalTotalMinor: int | None = None
    audit: dict | None = None
    poNumber: str | None = None
    reviewDecision: Literal["Approved", "Rejected"] | None = None


class ImmIRNCorrectionRecord(ImmRecord):
    irnCorrection: ImmIRNCorrectionReceipt


class ImmPage(BaseModel):
    items: list[ImmRecord]
    total: int
    filtered: int | None
    nextCursor: uuid.UUID | None
    counts: dict[str, int]


class ImmReferencePage(BaseModel):
    items: list[dict]
    nextCursor: uuid.UUID | None
    limit: int


class ImmRegisteredPatient(Strict):
    """MR presentation only; masks must never be submitted as PatientFields."""
    id: uuid.UUID
    code: str
    name: str
    phone: str
    dialCountry: str
    email: str
    address: dict[str, str]
    dateOfBirth: date
    gender: str
    age: int
    doctorId: uuid.UUID
    mrId: uuid.UUID


class ImmUploadPolicy(BaseModel):
    maxFiles: int
    maxBytes: int
    types: list[str]


class ImmImportReview(BaseModel):
    valid: bool
    entries: list[dict]
    reviewToken: str
    additions: int
    updates: int
    unchanged: int
    rejected: int
    patientAdditions: int


class ImmImportResult(BaseModel):
    imported: int
    orders: list[ImmRecord]


class ImmBatchMaterial(Strict):
    materialId: uuid.UUID
    name: str
    quantityMl: str
    fallbackMl: str
    shortageMl: str


class ImmBatchAllocation(Strict):
    materialId: uuid.UUID
    name: str
    lotId: uuid.UUID
    locationId: uuid.UUID
    locationName: str
    quantityMl: str
    batchNo: str | None
    expiryDate: date
    fallback: bool
    inHouseDiluted: Literal[True] | None = None


class ImmBatchWarning(Strict):
    materialId: uuid.UUID
    name: str
    fallbackMl: str
    message: str


class ImmBatchShortage(Strict):
    materialId: uuid.UUID
    name: str
    quantityMl: str
    message: str


class ImmBatchCheck(Strict):
    orderId: uuid.UUID
    version: int
    state: Literal["ready", "insufficient", "not_applicable", "unavailable"]
    shortages: list[ImmBatchShortage] = Field(default_factory=list)


class ImmBatchCheckPage(Strict):
    checks: list[ImmBatchCheck]


class ImmBatchReview(Strict):
    finishedUses: list[dict] = Field(default_factory=list)
    policy: Literal["it_longer_life_six_calendar_months_v1"]
    businessDate: date
    cutoffDate: date
    timezone: Literal["Asia/Kolkata"]
    orderId: uuid.UUID
    version: int
    state: Literal["ready", "insufficient", "not_applicable"]
    message: str
    materials: list[ImmBatchMaterial]
    allocations: list[ImmBatchAllocation]
    warnings: list[ImmBatchWarning]
    shortages: list[ImmBatchShortage]
    token: str
