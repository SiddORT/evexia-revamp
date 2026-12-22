import uuid
from datetime import datetime
from typing import Literal
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator


class BestPracticeSave(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["faq", "video_link", "video_upload", "pdf"]
    title: str = Field(min_length=1, max_length=200)
    body: str | None = Field(default=None, max_length=20000)
    videoUrl: str | None = Field(default=None, max_length=2048)
    attachmentId: uuid.UUID | None = None
    audienceAll: bool
    doctorIds: list[uuid.UUID] = Field(default_factory=list, max_length=10000)
    publish: bool = False
    expectedVersion: int | None = Field(default=None, ge=1)

    @field_validator("title")
    @classmethod
    def clean_title(cls, value):
        value = value.strip()
        if not value or not any(char.isalnum() for char in value) or any(ord(char) < 32 for char in value):
            raise ValueError("Enter a valid title.")
        return value

    @field_validator("body")
    @classmethod
    def clean_body(cls, value):
        if value is None:
            return None
        value = value.strip()
        if any(ord(char) < 32 and char not in "\n\t\r" for char in value):
            raise ValueError("Text contains unsupported characters.")
        return value

    @model_validator(mode="after")
    def valid_content(self):
        if not self.audienceAll and not self.doctorIds:
            raise ValueError("Choose at least one Doctor.")
        if self.audienceAll and self.doctorIds:
            raise ValueError("Choose all Doctors or specific Doctors.")
        if self.kind == "faq" and (not self.body or not self.body.strip()):
            raise ValueError("FAQ answer is required.")
        if self.kind == "video_link" and not self.videoUrl:
            raise ValueError("Video URL is required.")
        if self.kind in ("pdf", "video_upload") and not self.attachmentId:
            raise ValueError("Choose a verified upload.")
        if self.kind != "video_link" and self.videoUrl:
            raise ValueError("Video URL is only valid for a video link.")
        if self.kind != "faq" and self.body:
            raise ValueError("FAQ text is only valid for an FAQ.")
        return self


class BestPracticePage(BaseModel):
    items: list[dict]
    total: int


class BestPracticeUpload(BaseModel):
    id: uuid.UUID
    state: Literal["verified"]
    scannerStatus: Literal["clean"]
    name: str
    contentType: Literal["application/pdf", "video/mp4", "video/webm"]
    size: int


class BestPracticeProgressResult(BaseModel):
    revisionId: uuid.UUID
    status: Literal["opened", "complete"]
    openedAt: datetime
    completedAt: datetime | None


class BestPracticeArchive(BaseModel):
    model_config = ConfigDict(extra="forbid")
    expectedVersion: int = Field(ge=1)
