"""Lupin count-based pricing; patient membership is independent context."""
import re
import uuid
from datetime import date
from decimal import Decimal
from typing import Literal
from pydantic import Field, model_validator
from app.schemas.immunotherapy import Strict

LupinStatus = Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned", "Cancelled"]
LupinPayment = Literal["Unpaid", "Paid", "Partial"]


class LupinInput(Strict):
    business_fields = frozenset({"remarks"})
    orderDate: date | None = None
    doctorId: uuid.UUID
    mrId: uuid.UUID
    patientIds: list[uuid.UUID] = Field(default_factory=list, max_length=200)
    patientCount: int = Field(ge=1, le=1000000, strict=True)
    price: str | None = Field(default=None, max_length=32)
    remarks: str = Field(default="", max_length=4000)
    attachmentIds: list[uuid.UUID] = Field(default_factory=list, max_length=10)
    status: Literal["Confirmed", "In process", "Shipped", "Delivered", "Rejected", "Returned"] = "Confirmed"
    paymentStatus: LupinPayment = "Unpaid"

    @model_validator(mode="after")
    def values(self):
        if self.price is not None and (not re.fullmatch(r"\d{1,9}(?:\.\d{1,2})?", self.price) or Decimal(self.price) <= 0):
            raise ValueError("Enter a positive exact INR price with at most two decimal places")
        if len(set(self.patientIds)) != len(self.patientIds) or len(set(self.attachmentIds)) != len(self.attachmentIds):
            raise ValueError("Duplicate Patient or attachment references")
        return self


class LupinWrite(LupinInput):
    idempotencyKey: uuid.UUID


class LupinUpdate(LupinWrite):
    expected_version: int = Field(ge=1, strict=True)


class LupinImportEntry(Strict):
    id: uuid.UUID | None = None
    number: str = Field(default="", max_length=48)
    expected_version: int | None = Field(default=None, ge=1, strict=True)
    values: LupinInput


class LupinImport(Strict):
    entries: list[LupinImportEntry] = Field(min_length=1, max_length=500)
    idempotencyKey: uuid.UUID
    reviewToken: str = Field(default="", max_length=256)
    confirmUpdates: bool = False


from app.schemas.order_irn import ImmOrderIRN, ImmIRNCorrectionReceipt


class LupinRecord(LupinInput):
    master_read = True
    status: LupinStatus = "Confirmed"
    cancellation: dict | None = None
    adminEditable: bool = False
    irn: ImmOrderIRN | None = None
    irnCanRecord: bool = False
    irnCanCorrect: bool = False
    reviewHistory: list[dict] = Field(default_factory=list)
    reviewDecision: str | None = None
    correctionSaved: bool = False
    pricingNeedsReview: bool = False
    decisionEligibility: dict | None = None
    rejection: dict | None = None
    approval: dict | None = None
    mrEditable: bool = False
    audit: dict | None = None
    id: uuid.UUID
    number: str
    date: str
    version: int
    doctor: dict
    mr: dict
    patients: list[dict]
    total: str | None
    pricingState: str | None = None
    attachments: list[dict]


class LupinIRNCorrectionRecord(LupinRecord):
    irnCorrection: ImmIRNCorrectionReceipt


class LupinPage(Strict):
    items: list[LupinRecord]
    total: int
    filtered: int | None
    nextCursor: uuid.UUID | None
    counts: dict[str, int]


class LupinImportResult(Strict):
    imported: int
    orders: list[LupinRecord]


class LupinUploadCancellation(Strict):
    id: uuid.UUID
    cancelled: bool
