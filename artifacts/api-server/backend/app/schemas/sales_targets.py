from app.schemas.record_updates import RecordUpdate
"""Exact string money and existing consecutive April–March period."""
import re
import uuid
from app.schemas.directory_search import SearchSection
from datetime import datetime
from decimal import Decimal
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

QUARTERS = ("q1", "q2", "q3", "q4")
BUSINESS_FIELDS = ("mrId", "startYear", "endYear", *QUARTERS, "status")


class SalesTargetFields(BaseModel):
    model_config = ConfigDict(extra="forbid", str_strip_whitespace=True)
    mrId: uuid.UUID
    startYear: int = Field(ge=1, le=9998, strict=True)
    endYear: int = Field(ge=2, le=9999, strict=True)
    q1: str
    q2: str
    q3: str
    q4: str
    status: Literal["active", "inactive"] = "active"

    @field_validator(*QUARTERS)
    @classmethod
    def money(cls, value):
        if not re.fullmatch(r"(?:[0-9]{1,12})(?:\.[0-9]{1,2})?", value):
            raise ValueError("Use a nonnegative plain rupee amount with up to 12 integer and two fractional digits.")
        return format(Decimal(value), ".2f")

    @model_validator(mode="after")
    def consecutive(self):
        if self.endYear != self.startYear + 1:
            raise ValueError("Financial end year must be the consecutive year after financial start year.")
        return self


class SalesTargetEdit(SalesTargetFields):
    expected_version: int = Field(ge=1, strict=True)


class SalesTargetVersion(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_version: int = Field(ge=1, strict=True)


class SalesTargetStatus(SalesTargetVersion):
    status: Literal["active", "inactive"]


class SalesTargetQuarterBreakdown(BaseModel):
    q1: str
    q2: str
    q3: str
    q4: str
    annualTotal: str


class SalesTargetRollupPreview(BaseModel):
    mrId: uuid.UUID
    startYear: int
    directReportCount: int
    directReportTargets: SalesTargetQuarterBreakdown


class SalesTargetResponse(SalesTargetFields):
    hasHistory: bool = False
    mrUserId: str
    id: uuid.UUID
    version: int
    mrName: str
    employeeCode: str
    zoneId: uuid.UUID
    zoneName: str
    headquarterId: uuid.UUID | None
    headquarterName: str
    annualTotal: str
    directReportCount: int = 0
    directReportTargets: SalesTargetQuarterBreakdown
    effectiveTargets: SalesTargetQuarterBreakdown
    createdBy: str
    updatedBy: str
    createdAt: datetime
    updatedAt: datetime
    recordUpdate: RecordUpdate | None = None


class SalesTargetTotals(BaseModel):
    q1: str
    q2: str
    q3: str
    q4: str
    total: str


class SalesTargetPage(SearchSection):
    items: list[SalesTargetResponse]
    total: int
    filtered: int | None
    limit: int
    offset: int
    totals: SalesTargetTotals


class SalesTargetMRChoice(BaseModel):
    userId: str
    id: uuid.UUID
    name: str
    employeeCode: str
    zoneId: uuid.UUID
    zoneName: str
    headquarterId: uuid.UUID | None
    headquarterName: str


class SalesTargetZoneChoice(BaseModel):
    id: uuid.UUID
    name: str


class SalesTargetChoices(SearchSection):
    mrs: list[SalesTargetMRChoice]
    zones: list[SalesTargetZoneChoice]
    years: list[int]
    total: int | None
    limit: int
    offset: int
    zonesTotal: int
    zoneOffset: int


class SalesTargetImportRow(BaseModel):
    row: int
    values: dict[str, str]
    errors: list[str]


class SalesTargetReview(BaseModel):
    rows: list[SalesTargetImportRow]
    valid: bool
    digest: str
    validCount: int
    invalidCount: int


from app.schemas.import_outcome import ImportOutcome


class SalesTargetImportResult(ImportOutcome):
    imported: int


class AchievementHistoryQuarter(BaseModel):
    model_config = ConfigDict(extra="forbid")
    sales: str | None
    returns: str | None

    @field_validator("sales", "returns")
    @classmethod
    def money(cls, value):
        if value is None:
            return None
        if not re.fullmatch(r"[0-9]{1,12}(?:\.[0-9]{1,2})?", value):
            raise ValueError("Use a nonnegative plain rupee amount with up to 12 integer and two fractional digits.")
        return format(Decimal(value), ".2f")

    @model_validator(mode="after")
    def paired(self):
        if (self.sales is None) != (self.returns is None):
            raise ValueError("Enter both Sales and Returns, using zero where applicable, or leave both blank.")
        return self


class AchievementHistoryQuarters(BaseModel):
    model_config = ConfigDict(extra="forbid")
    q1: AchievementHistoryQuarter
    q2: AchievementHistoryQuarter
    q3: AchievementHistoryQuarter
    q4: AchievementHistoryQuarter


class AchievementHistoryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mrId: uuid.UUID
    startYear: int = Field(ge=1, le=9998, strict=True)
    expected_version: int = Field(ge=0, strict=True)
    request_id: uuid.UUID
    quarters: AchievementHistoryQuarters


class AchievementHistoryResponse(BaseModel):
    mrId: uuid.UUID
    startYear: int
    version: int
    quarters: AchievementHistoryQuarters
    updatedAt: datetime | None
    updatedBy: str | None
