"""Explicit combination MRP configuration, independent of clinical quantities."""
import re
import uuid
from datetime import date, datetime
from typing import Annotated, Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.immunotherapy_extract import Dosage
from app.schemas.pricing_rules import ItPricingReference

MAX_MEMBERS = 500
MAX_ROWS = 1000
CombinationMoney = Annotated[str, Field(pattern=r"^(?:0|[1-9][0-9]{0,11})\.[0-9]{2}$", max_length=15)]
AllergenType = Literal["both", "mix", "no-mix"]
CATEGORY_KEY_RE = re.compile(r"^category-rule-s([1-3])-(both|mix|no-mix)$")


def category_member_key(size: int, allergen_type: str = "both") -> str:
    effective_type = allergen_type if size == 1 else "both"
    return f"category-rule-s{size}-{effective_type}"


def parse_category_member_key(member_key: str) -> tuple[int, str] | None:
    match = CATEGORY_KEY_RE.fullmatch(member_key)
    if not match:
        return None
    size, allergen_type = int(match.group(1)), match.group(2)
    if size > 1 and allergen_type != "both":
        return None
    return size, allergen_type


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class CombinationScope(Strict):
    categoryId: uuid.UUID | None = None
    categoryScope: Literal["single", "all"] = "single"
    dosage: Dosage
    size: int = Field(strict=True, ge=1, le=3)
    allergenType: AllergenType = "both"
    # null means all eligible saved allergens, never the visible search results.
    allergenIds: list[uuid.UUID] | None = Field(default=None, max_length=MAX_MEMBERS)
    categoryRule: bool = False

    @model_validator(mode="after")
    def category_scope(self):
        if self.size > 1 and self.allergenType != "both":
            raise ValueError("Allergen type targets apply only to individual rules; combinations remain Mix-only")
        if self.categoryScope == "all":
            if self.categoryId is not None or self.allergenIds is not None or self.categoryRule:
                raise ValueError("All Categories requires the complete catalogue, without a category or subset")
        elif self.categoryId is None:
            raise ValueError("Choose one category")
        if self.categoryRule and self.allergenIds is not None:
            raise ValueError("Category-mapped rules cannot specify an allergen subset")
        return self

    @field_validator("allergenIds")
    @classmethod
    def unique_selection(cls, value):
        if value is not None and value != sorted(set(value)):
            raise ValueError("Allergen selection must be unique and sorted")
        return value


class CombinationGenerate(CombinationScope):
    query: str = Field(default="", max_length=100)
    offset: int = Field(default=0, ge=0, le=1000, strict=True)
    limit: int = Field(default=25, ge=1, le=100, strict=True)


def exact_money(value):
    if not isinstance(value, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,11})\.[0-9]{2}", value):
        raise ValueError("Enter an explicit nonnegative INR amount with exactly two decimal places")
    return value


class CombinationEdit(Strict):
    memberIds: list[uuid.UUID] = Field(default_factory=list, max_length=3)
    memberKey: str | None = Field(default=None, max_length=110)
    totalMrp: CombinationMoney

    @field_validator("totalMrp", mode="before")
    @classmethod
    def money(cls, value):
        return exact_money(value)

    @model_validator(mode="after")
    def ordered(self):
        if self.memberIds:
            if self.memberIds != sorted(set(self.memberIds)):
                raise ValueError("Members must be distinct and sorted")
            if self.memberKey is not None and self.memberKey != ",".join(str(i) for i in self.memberIds):
                raise ValueError("Member key does not match selected members")
        elif not self.memberKey or parse_category_member_key(self.memberKey) is None:
            raise ValueError("Specify one to three members or a valid category rule key")
        return self


class CombinationSave(CombinationScope):
    eligibilityVersion: str = Field(pattern=r"^[a-f0-9]{64}$")
    scopeVersion: str = Field(pattern=r"^[a-f0-9]{64}$")
    effectiveFrom: date
    copyRate: CombinationMoney | None = None
    edits: list[CombinationEdit] = Field(default_factory=list, max_length=MAX_ROWS)
    idempotencyKey: uuid.UUID

    @model_validator(mode="after")
    def common_all_category_price(self):
        if self.categoryScope == "all" and (self.copyRate is None or self.edits):
            raise ValueError("All Categories requires one common explicit MRP and no individual edits")
        return self

    @field_validator("copyRate", mode="before")
    @classmethod
    def copy_money(cls, value):
        return None if value is None else exact_money(value)

    @field_validator("effectiveFrom", mode="before")
    @classmethod
    def explicit_date(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Enter an explicit YYYY-MM-DD date")
        return value


class CombinationMember(Strict):
    id: uuid.UUID
    name: str
    mix: bool
    version: int


class CombinationRevision(Strict):
    id: uuid.UUID
    categoryId: uuid.UUID
    categoryName: str
    dosage: Dosage
    memberKey: str | None = None
    memberIds: list[uuid.UUID]
    members: list[CombinationMember]
    ruleSize: int | None = Field(default=None, ge=1, le=3)
    allergenType: AllergenType | None = None
    totalMrp: CombinationMoney
    effectiveFrom: date
    version: int
    actorId: uuid.UUID
    recordedAt: datetime


class IndividualPriceSource(CombinationRevision):
    """A real singleton revision and the active status observed at quotation."""
    status: Literal["active"]
    statusVersion: int = Field(strict=True, ge=1)


class IndividualSumQuote(Strict):
    """Computed total, deliberately without a fabricated combination revision."""
    kind: Literal["individual_sum"]
    categoryId: uuid.UUID
    dosage: Dosage
    memberIds: list[uuid.UUID] = Field(min_length=2, max_length=3)
    individuals: list[IndividualPriceSource] = Field(min_length=2, max_length=3)
    totalMrp: CombinationMoney


class CombinationRow(Strict):
    key: str
    categoryId: uuid.UUID
    categoryName: str
    members: list[CombinationMember]
    latest: CombinationRevision | None


class CombinationCategoryScope(Strict):
    categoryId: uuid.UUID
    categoryName: str
    eligibleMembers: int
    ruleCount: int
    skipped: bool
    categoryMapped: bool = False


class CombinationPage(Strict):
    categoryId: uuid.UUID | None
    categoryScope: Literal["single", "all"]
    categories: list[CombinationCategoryScope]
    dosage: Dosage
    size: int
    allergenType: AllergenType = "both"
    eligibilityVersion: str
    scopeVersion: str
    scopeTotal: int
    scopeKeys: list[str]
    rowVersions: dict[str, int]
    total: int
    offset: int
    limit: int
    items: list[CombinationRow]


class CombinationResult(Strict):
    requestId: uuid.UUID
    allergenType: AllergenType = "both"
    categoryId: uuid.UUID | None
    categoryScope: Literal["single", "all"] = "single"
    dosage: Dosage
    effectiveFrom: date
    eligibilityVersion: str
    scopeVersion: str
    saved: list[CombinationRevision]


class CombinationHistory(Strict):
    items: list[CombinationRevision]
    nextOffset: int | None


class CombinationAllergenPage(Strict):
    items: list[CombinationMember]
    total: int
    offset: int
    limit: int


class CombinationCategoryPage(Strict):
    items: list[ItPricingReference]
    nextOffset: int | None


class PricingScopeCategories(CombinationCategoryPage):
    total: int
    catalogueVersion: str


class CombinationBulkScope(Strict):
    categoryScope: Literal["selected"] = "selected"
    categoryId: None = None
    dosage: None = None
    allergenIds: None = None
    categoryIds: list[uuid.UUID] = Field(min_length=1, max_length=MAX_MEMBERS)
    dosages: list[Dosage] = Field(min_length=1, max_length=10)
    size: int = Field(strict=True, ge=1, le=3)
    allergenType: AllergenType = "both"
    categoryRule: bool = False

    @model_validator(mode="after")
    def explicit_selection(self):
        if self.size > 1 and self.allergenType != "both":
            raise ValueError("Allergen type targets apply only to individual rules; combinations remain Mix-only")
        if self.categoryIds != sorted(set(self.categoryIds)):
            raise ValueError("Categories must be distinct and sorted")
        if self.dosages != sorted(set(self.dosages)):
            raise ValueError("Dosages must be distinct and sorted")
        return self


class CombinationBulkGenerate(CombinationBulkScope):
    query: str = Field(default="", max_length=100)
    offset: int = Field(default=0, ge=0, le=1000, strict=True)
    limit: int = Field(default=25, ge=1, le=100, strict=True)


class CombinationBulkSave(CombinationBulkScope):
    eligibilityVersion: str = Field(pattern=r"^[a-f0-9]{64}$")
    scopeVersion: str = Field(pattern=r"^[a-f0-9]{64}$")
    effectiveFrom: date
    copyRate: CombinationMoney
    edits: list[CombinationEdit] = Field(default_factory=list, max_length=0)
    idempotencyKey: uuid.UUID

    _money = field_validator("copyRate", mode="before")(exact_money)

    @field_validator("effectiveFrom", mode="before")
    @classmethod
    def explicit_date(cls, value):
        if not isinstance(value, str) or not re.fullmatch(r"[0-9]{4}-[0-9]{2}-[0-9]{2}", value):
            raise ValueError("Enter an explicit YYYY-MM-DD date")
        return value


class CombinationBulkRow(CombinationRow):
    dosage: Dosage


class CombinationBulkPage(CombinationPage):
    categoryScope: Literal["selected"]
    dosage: None = None
    categoryIds: list[uuid.UUID]
    dosages: list[Dosage]
    items: list[CombinationBulkRow]


class CombinationBulkResult(CombinationResult):
    categoryScope: Literal["selected"]
    dosage: None = None
    categoryIds: list[uuid.UUID]
    dosages: list[Dosage]


class CombinationStatusEvent(Strict):
    id: uuid.UUID
    status: Literal["active", "inactive"]
    version: int = Field(ge=1)
    actorId: uuid.UUID
    recordedAt: datetime
    revisionId: uuid.UUID


class CombinationSavedRule(Strict):
    latest: CombinationRevision
    status: Literal["active", "inactive"]
    statusVersion: int = Field(ge=1)


class CombinationSavedPage(Strict):
    items: list[CombinationSavedRule]
    total: int
    filtered: int
    offset: int
    limit: int


class CombinationSavedGroup(Strict):
    categoryId: uuid.UUID
    dosage: Dosage
    categoryName: str
    combinationCount: int = Field(ge=1)


class CombinationSavedGroupPage(Strict):
    items: list[CombinationSavedGroup]
    total: int
    filtered: int
    offset: int
    limit: int
    query: str
    status: Literal["all", "active", "inactive"]
    dosage: Dosage | None = None
    categoryId: uuid.UUID | None = None
    allergenId: uuid.UUID | None = None


class CombinationSavedCategory(Strict):
    id: uuid.UUID
    name: str


class CombinationSavedCategories(Strict):
    items: list[CombinationSavedCategory]
    total: int
    offset: int
    limit: int
    query: str
    nextOffset: int | None


class CombinationSavedAllergen(Strict):
    id: uuid.UUID
    name: str


class CombinationSavedAllergens(Strict):
    items: list[CombinationSavedAllergen]
    total: int
    offset: int
    limit: int
    query: str
    categoryId: uuid.UUID | None = None
    nextOffset: int | None


class CombinationSavedGroupDetails(CombinationSavedPage):
    categoryId: uuid.UUID
    dosage: Dosage
    query: str
    status: Literal["all", "active", "inactive"]
    allergenId: uuid.UUID | None = None


class CombinationStatusInput(Strict):
    status: Literal["active", "inactive"]
    expectedVersion: int = Field(ge=1, strict=True)
    idempotencyKey: uuid.UUID


class CombinationStatusResult(Strict):
    requestId: uuid.UUID
    rule: CombinationSavedRule
    event: CombinationStatusEvent


class CombinationStatusHistory(Strict):
    items: list[CombinationStatusEvent]
    nextOffset: int | None
