"""Blank, reusable forms only; no patient or result fields are accepted."""
from typing import Annotated, Literal
from uuid import UUID
from pydantic import BaseModel, ConfigDict, Field, StringConstraints, model_validator
from app.schemas.master_validation import BusinessWriteFields, business_text

SAFE_TEXT = r"^[^\x00-\x08\x0b\x0c\x0e-\x1f\x7f]*$"
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=240, pattern=SAFE_TEXT)]
SnapshotText = Annotated[str, StringConstraints(strip_whitespace=True, max_length=240, pattern=SAFE_TEXT)]
Title = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=160, pattern=SAFE_TEXT)]


class StellergoItem(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    texts: dict[UUID, Text] = Field(min_length=3, max_length=3)
    photo_id: UUID


class StellergoSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: UUID
    revision: int = Field(ge=1, le=2147483647)


class StellergoPhotoMetadata(BaseModel):
    id: UUID
    key: str
    content_type: str
    size: int
    checksum: str
    state: Literal["verified"]


class StellergoZone(BaseModel):
    id: UUID
    name: str
    eligible: bool


class StellergoSnapshotItem(StellergoItem):
    # Blank selected-language cells are valid output, not authored library text
    # or a relaxation of the historical StellergoItem replay contract.
    texts: dict[UUID, SnapshotText] = Field(min_length=3, max_length=3)
    revision: int
    photo: StellergoPhotoMetadata
    source_kind: Literal["legacy_snapshot"] | None = None


class StellergoAllergenSave(BusinessWriteFields):
    business_fields = frozenset({"name"})
    model_config = ConfigDict(extra="forbid")
    id: UUID
    expected_revision: int = Field(ge=0, le=2147483646)
    name: Title
    texts: dict[UUID, Text] = Field(min_length=1, max_length=100)
    # None/omitted preserves assignments for older callers; [] explicitly clears.
    zone_ids: list[UUID] | None = Field(default=None, max_length=100)

    @model_validator(mode="after")
    def authored(self):
        for value in self.texts.values():
            business_text(value)
        return self


class StellergoAllergenStatus(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expected_revision: int = Field(ge=1, le=2147483646)
    status: Literal["active", "inactive"]


class StellergoSeedStep(BaseModel):
    model_config = ConfigDict(extra="forbid")
    fingerprint: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    number: int = Field(ge=1, le=200)
    confirm: Literal[True]


class StellergoSeedCounts(BaseModel):
    imported: int
    skipped: int
    conflicting: int
    pending: int
    incomplete: int


class StellergoSeedRow(BaseModel):
    number: int
    outcome: Literal["imported", "skipped", "conflicting", "pending"]
    reason: str
    incomplete: bool


class StellergoSeedStatus(BaseModel):
    state: Literal["not_started", "partial", "already_seeded", "conflicting", "blocked"]
    fingerprint: str
    counts: StellergoSeedCounts
    blockers: list[str]
    can_seed: bool
    next_row: int | None
    rows: list[StellergoSeedRow]
    source_rows: Literal[200]
    source_photos: Literal[198]


class StellergoAllergen(BaseModel):
    id: UUID
    revision: int
    name: str
    status: Literal["active", "inactive"] = "active"
    texts: dict[UUID, str]
    zone_ids: list[UUID] = Field(default_factory=list)
    zones: list[StellergoZone] = Field(default_factory=list)
    photo: StellergoPhotoMetadata | None
    photos: list[StellergoPhotoMetadata]
    created_at: str
    updated_at: str


class StellergoAllergenPage(BaseModel):
    items: list[StellergoAllergen]
    total: int
    limit: int
    offset: int


class StellergoPdfState(BaseModel):
    status: Literal["pending", "failed", "ready"]
    failure: str | None = None
    key: str | None = None
    checksum: str | None = None
    size: int | None = None
    renderer: str | None = None
    source_digest: str | None = None
    saved_at: str | None = None


class StellergoPdfFailure(BaseModel):
    model_config = ConfigDict(extra="forbid")
    source_digest: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    reason: Annotated[str, StringConstraints(pattern=r"^render_failed$")]


class StellergoVisibilityInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    mode: Literal["all", "zones", "hidden"]
    zone_ids: list[UUID] = Field(default_factory=list, max_length=100)

    @model_validator(mode="after")
    def consistent(self):
        if len(set(self.zone_ids)) != len(self.zone_ids):
            raise ValueError("Choose each zone once.")
        if (self.mode == "zones") != bool(self.zone_ids):
            raise ValueError("Choose at least one zone for selected zones, and none otherwise.")
        return self


class StellergoVisibility(BaseModel):
    mode: Literal["all", "zones", "hidden"]
    zone_ids: list[UUID] = Field(default_factory=list)
    zones: list[StellergoZone] = Field(default_factory=list)


class StellergoSave(BusinessWriteFields):
    business_fields = frozenset({"name", "heading"})
    model_config = ConfigDict(extra="forbid")
    request_id: UUID
    id: UUID
    expected_version: int = Field(ge=0, le=2147483646)
    name: Title
    heading: Title
    language_ids: list[UUID] = Field(min_length=3, max_length=3)
    # Required for a new template only; later changes use the visibility action.
    visibility: StellergoVisibilityInput | None = None
    # Legacy row bodies are accepted only to reconcile already successful saves.
    items: list[StellergoSelection | StellergoItem] = Field(min_length=1, max_length=200)

    @model_validator(mode="after")
    def complete(self):
        if len(set(self.language_ids)) != 3:
            raise ValueError("Select exactly three distinct languages in display order.")
        if len({item.id for item in self.items}) != len(self.items):
            raise ValueError("Each item must have a distinct row identity.")
        if len({type(item) for item in self.items}) != 1:
            raise ValueError("Use library selections, or an unchanged historical save request, not a mixture.")
        for index, item in enumerate(self.items, 1):
            if isinstance(item, StellergoSelection):
                continue
            for text in item.texts.values():
                business_text(text)
            if set(item.texts) != set(self.language_ids):
                raise ValueError(f"Row {index}: enter a translation for each selected language, and no other language.")
        return self


class StellergoLanguage(BaseModel):
    id: UUID
    name: str


class StellergoLanguageChoice(StellergoLanguage):
    translation_code: str | None = None


class StellergoNameSuggestionRequest(BusinessWriteFields):
    model_config = ConfigDict(extra="forbid")
    business_fields = frozenset({"english"})
    english: Text
    source_language_id: UUID
    target_language_ids: list[UUID] = Field(min_length=1, max_length=10)

    @model_validator(mode="after")
    def distinct_languages(self):
        if len(set(self.target_language_ids)) != len(self.target_language_ids) or self.source_language_id in self.target_language_ids:
            raise ValueError("Choose distinct source and target languages.")
        return self


class StellergoNameSuggestion(BaseModel):
    language_id: UUID
    text: Text


class StellergoNameSuggestions(BaseModel):
    suggestions: list[StellergoNameSuggestion] = Field(min_length=1, max_length=10)


class StellergoTemplate(BaseModel):
    id: UUID
    version: int
    name: str
    heading: str
    languages: list[StellergoLanguage]
    items: list[StellergoSnapshotItem]
    source_digest: str
    pdf: StellergoPdfState
    created_at: str
    updated_at: str
    created_by: UUID
    updated_by: UUID
    created_by_name: str | None = None
    updated_by_name: str | None = None
    visibility: StellergoVisibility


class StellergoPage(BaseModel):
    items: list[StellergoTemplate]
    total: int
    limit: int
    offset: int


class StellergoLanguagePage(BaseModel):
    items: list[StellergoLanguageChoice]
    total: int
    limit: int
    offset: int


class StellergoZonePage(BaseModel):
    items: list[StellergoZone]
    total: int
    limit: int
    offset: int


class StellergoTransferRow(BaseModel):
    row: int = Field(ge=2, le=1001)
    reference: str
    name: str
    status: str
    texts: dict[UUID, str] = Field(max_length=100)
    language_names: dict[UUID, str] = Field(max_length=100)
    zones: list[StellergoZone] = Field(max_length=100)
    errors: list[str]


class StellergoTransferReview(BaseModel):
    request_id: UUID
    digest: Annotated[str, StringConstraints(pattern=r"^[0-9a-f]{64}$")]
    valid: int = Field(ge=0, le=1000)
    rows: list[StellergoTransferRow] = Field(min_length=1, max_length=1000)


class StellergoTransferResult(BaseModel):
    request_id: UUID
    imported: int = Field(ge=1, le=1000)
    skipped: int = Field(ge=0, le=999)
    rows: list[StellergoTransferRow] = Field(min_length=1, max_length=1000)
    entry_ids: list[UUID] = Field(min_length=1, max_length=1000)


class StellergoPhoto(BaseModel):
    id: UUID
    template_id: UUID
    content_type: str
    size: int
    state: str
