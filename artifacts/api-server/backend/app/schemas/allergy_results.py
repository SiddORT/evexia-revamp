"""Decimal strings avoid binary floating-point and implicit missing-to-zero conversion."""
import re
from decimal import Decimal
from typing import Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from app.schemas.allergy_schedules import Appointment


class ResultMeasurements(BaseModel):
    model_config = ConfigDict(extra="forbid")
    wheal: str | None = Field(None, pattern=r"^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?$")
    erythema: str | None = Field(None, pattern=r"^(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?$")
    source_report_id: UUID | None = None
    source_page: int | None = Field(None, ge=1, le=12)
    source_row: int | None = Field(None, ge=1, le=2000)

    @field_validator("wheal", "erythema", mode="before")
    @classmethod
    def measurement(cls, value):
        if value is None or value == "":
            return None
        if not isinstance(value, str) or not re.fullmatch(r"(?:0|[1-9][0-9]{0,3})(?:\.[0-9]{1,6})?", value) or Decimal(value) > 1000:
            raise ValueError("Use a nonnegative decimal up to 1000 with at most six decimal places, or leave missing.")
        return value


class ResultAllergen(ResultMeasurements):
    name: str = Field(min_length=1, max_length=200)
    template_item_id: UUID | None = None
    source_report_id: UUID | None = None
    source_page: int | None = Field(None, ge=1, le=12)
    source_row: int | None = Field(None, ge=1, le=2000)

    @field_validator("name")
    @classmethod
    def named(cls, value):
        value = value.strip()
        if not any(c.isalnum() for c in value) or any(ord(c) < 32 for c in value):
            raise ValueError("Enter an allergen name, not symbols alone.")
        if value.casefold() in {"histamine", "saline"}:
            raise ValueError("Enter Histamine and Saline in their separate control fields.")
        return value


class ResultHistamineControl(ResultMeasurements):
    # Unreadable/invalid control text can be retained in an incomplete saved
    # entry, but is never coerced into a measurement or calculated flag.
    raw_wheal: str | None = Field(None, max_length=100)

    @model_validator(mode="after")
    def unresolved_only(self):
        if self.raw_wheal is not None:
            if self.wheal is not None or not self.raw_wheal.strip() or any(ord(c) < 32 for c in self.raw_wheal):
                raise ValueError("An unresolved Histamine value must remain separate from a numeric measurement.")
        return self


class AllergyTemplateSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    version: int = Field(ge=1, le=2147483647)
    language_id: UUID
    controls: dict[UUID, Literal["histamine", "saline"]] = Field(default_factory=dict, max_length=200)


class AllergyTemplateLanguage(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    name: str


class AllergyTemplateItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    texts: dict[UUID, str]


class AllergyEntryTemplate(BaseModel):
    """Participant projection only: no photos, keys, receipts or author IDs."""
    model_config = ConfigDict(extra="forbid")
    id: UUID
    version: int = Field(ge=1, le=2147483647)
    name: str
    heading: str
    languages: list[AllergyTemplateLanguage] = Field(min_length=3, max_length=3)
    items: list[AllergyTemplateItem] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def complete(self):
        languages = {item.id for item in self.languages}
        if len(languages) != 3 or len({item.id for item in self.items}) != len(self.items):
            raise ValueError("Invalid saved template identities.")
        if any(set(item.texts) != languages for item in self.items):
            raise ValueError("Invalid saved template labels.")
        return self


class AllergyTemplateChoice(BaseModel):
    id: UUID
    version: int
    name: str
    pdf_ready: bool = False


class AllergyTemplatePage(BaseModel):
    items: list[AllergyTemplateChoice]
    total: int
    limit: int
    offset: int


class AllergyResultInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=0, le=10000)
    request_id: UUID
    reviewed: Literal[True]
    histamine: ResultHistamineControl
    saline: ResultMeasurements
    rows: list[ResultAllergen] = Field(max_length=200)
    template: AllergyTemplateSelection | None = None

    @field_validator("reviewed", mode="before")
    @classmethod
    def explicit_review(cls, value):
        if value is not True:
            raise ValueError("Explicit review is required.")
        return value

    @field_validator("rows")
    @classmethod
    def distinct_names(cls, rows):
        if len({r.name.casefold() for r in rows}) != len(rows):
            raise ValueError("Allergen names must be distinct.")
        return rows


class AllergyReviewInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_revision: int = Field(ge=1, le=10000)


class AllergyConductInput(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    expected_version: Literal[2]


class AllergyResultDetails(BaseModel):
    results_available: bool = True
    appointment: Appointment
    conducted: dict | None
    revision: int
    results: dict | None
    history: list[dict]
    doctor_review: dict | None
    reports: list[dict]
