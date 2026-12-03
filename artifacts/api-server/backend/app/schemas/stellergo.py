"""Blank, reusable forms only; no patient or result fields are accepted."""
from typing import Annotated
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from app.schemas.master_validation import BusinessWriteFields, business_text

SAFE_TEXT = r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$"
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240, pattern=SAFE_TEXT)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160, pattern=SAFE_TEXT)]


class StellergoItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    texts: dict[UUID, Text] = Field(min_length=3, max_length=3)
    photo_id: UUID


class StellergoSave(BusinessWriteFields):
    business_fields = frozenset({"name", "heading"})
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    id: UUID
    expected_version: int = Field(ge=0, le=2147483646)
    name: Title
    heading: Title
    language_ids: list[UUID] = Field(min_length=3, max_length=3)
    items: list[StellergoItem] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def complete(self):
        if len(set(self.language_ids)) != 3:
            raise ValueError("Select exactly three distinct languages in display order.")
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError("Each item must have a distinct row identity.")
        for index, item in enumerate(self.items, 1):
            for text in item.texts.values():
                business_text(text)
            if set(item.texts) != set(self.language_ids):
                raise ValueError(f"Row {index}: enter a translation for each selected language, and no other language.")
        return self


class StellergoLanguage(BaseModel):
    id: UUID
    name: str


class StellergoTemplate(BaseModel):
    id: UUID
    version: int
    name: str
    heading: str
    languages: list[StellergoLanguage]
    items: list[StellergoItem]
    created_at: str
    updated_at: str
    created_by: UUID
    updated_by: UUID


class StellergoPage(BaseModel):
    items: list[StellergoTemplate]
    total: int
    limit: int
    offset: int


class StellergoLanguagePage(BaseModel):
    items: list[StellergoLanguage]
    total: int
    limit: int
    offset: int


class StellergoPhoto(BaseModel):
    id: UUID
    template_id: UUID
    content_type: str
    size: int
    state: str
