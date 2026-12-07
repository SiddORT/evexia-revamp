"""Purpose-bound input contracts. No caller can supply an approval as a Doctor."""
import uuid
from datetime import date, datetime
from typing import Literal
from pydantic import Field, model_validator
from app.schemas.spotlight import Strict

TemplateId = Literal["clinical", "editorial", "feature", "letter", "quote", "minimal"]


class PresentationInput(Strict):
    templateId: TemplateId
    expectedVersion: int = Field(ge=0)
    expectedDisclosureHash: str | None = Field(pattern=r"^[0-9a-f]{64}$")


class ConsentReview(Strict):
    testimonialIds: list[uuid.UUID] = Field(min_length=1, max_length=25)

    @model_validator(mode="after")
    def distinct(self):
        if len(set(self.testimonialIds)) != len(self.testimonialIds):
            raise ValueError("Select each testimonial once.")
        return self


class ConsentSelection(Strict):
    testimonialId: uuid.UUID
    disclosureHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    version: int = Field(ge=0)


class ConsentRequest(Strict):
    requestId: uuid.UUID
    items: list[ConsentSelection] = Field(min_length=1, max_length=25)

    @model_validator(mode="after")
    def distinct(self):
        if len({i.testimonialId for i in self.items}) != len(self.items):
            raise ValueError("Select each testimonial once.")
        return self


class LinkInput(Strict):
    token: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$", repr=False)


class ConsentMedia(LinkInput):
    testimonialId: uuid.UUID
    imageId: uuid.UUID


class ConsentChoice(Strict):
    testimonialId: uuid.UUID
    decision: Literal["Approved", "Declined"]


class ConsentDecide(LinkInput):
    requestId: uuid.UUID
    choices: list[ConsentChoice] = Field(min_length=1, max_length=25)

    @model_validator(mode="after")
    def distinct(self):
        if len({i.testimonialId for i in self.choices}) != len(self.choices):
            raise ValueError("Choose once per testimonial.")
        return self


class SpotlightDisclosurePhoto(Strict):
    id: uuid.UUID
    slot: Literal["before", "after"]
    checksum: str = Field(pattern=r"^[0-9a-f]{64}$")


class SpotlightDisclosure(Strict):
    testimonialId: uuid.UUID
    disclosureHash: str = Field(pattern=r"^[0-9a-f]{64}$")
    templateId: TemplateId
    doctorName: str
    # Missing only in the immutable v1 payload. Never filled from today's master.
    doctorEmail: str | None = None
    doctorPhone: str | None = None
    doctorWebsite: str | None = None
    patientName: str
    text: str
    photos: list[SpotlightDisclosurePhoto] = Field(max_length=2)
    wording: str
    wordingVersion: str
    layoutVersion: str
    approved: bool
    version: int | None = None


class SpotlightConsentReviewItem(Strict):
    testimonialId: uuid.UUID
    version: int | None
    patientId: uuid.UUID | None
    patientName: str
    recipientHint: str
    eligible: bool
    reason: str
    disclosureHash: str | None
    testimonialDate: date | None
    textPreview: str


class SpotlightConsentReviewResult(Strict):
    items: list[SpotlightConsentReviewItem] = Field(max_length=25)


class SpotlightConsentRequestItem(Strict):
    testimonialId: uuid.UUID
    status: Literal["pending", "sending", "smtp_accepted", "failed", "unknown", "blocked"]
    message: str


class SpotlightConsentRequestResult(Strict):
    items: list[SpotlightConsentRequestItem] = Field(max_length=25)


class SpotlightConsentHistoryItem(Strict):
    kind: str
    at: datetime
    detail: str
    requestId: uuid.UUID | None
    deliveryStatus: str | None


class SpotlightConsentHistory(Strict):
    items: list[SpotlightConsentHistoryItem]


class SpotlightConsentLinkItem(SpotlightDisclosure):
    decision: Literal["Approved", "Declined"] | None


class SpotlightConsentLinkReview(Strict):
    requestId: uuid.UUID
    expiresAt: datetime
    items: list[SpotlightConsentLinkItem] = Field(min_length=1, max_length=25)


class SpotlightConsentDecisionItem(Strict):
    testimonialId: uuid.UUID
    decision: Literal["Approved", "Declined"]
    at: datetime


class SpotlightConsentDecisionResult(Strict):
    items: list[SpotlightConsentDecisionItem] = Field(max_length=25)
