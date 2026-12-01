import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class LoginRequest(StrictModel):
    identifier: str = Field(min_length=1, max_length=320)
    password: str = Field(min_length=1, max_length=128)
    remember_me: bool = False
    # Portal selection constrains issuance; it never grants a role or permission.
    identity_kind: Literal["admin", "mr", "doctor"] | None = None

    @field_validator("identifier")
    @classmethod
    def normalized_identifier(cls, value: str) -> str:
        value = value.strip().lower()
        if not value or any(ord(character) < 32 or 127 <= ord(character) <= 159 for character in value):
            raise ValueError("Invalid identifier")
        return value


class ChangePasswordRequest(StrictModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=12, max_length=128)


class RecoveryRequest(StrictModel):
    identifier: str = Field(min_length=3, max_length=320)
    identity_kind: Literal["admin", "mr", "doctor"] = "admin"

    @field_validator("identifier")
    @classmethod
    def normalized_identifier(cls, value: str) -> str:
        return LoginRequest.normalized_identifier(value)


class ResetPasswordRequest(StrictModel):
    token: str = Field(min_length=1, max_length=2048)
    new_password: str = Field(min_length=12, max_length=128)


class DoctorInvitationContextRequest(StrictModel):
    token: str = Field(min_length=1, max_length=2048)


class DoctorInvitationContextResponse(BaseModel):
    email: EmailStr


class RecoveryResponse(BaseModel):
    message: str


class ResetPasswordResponse(BaseModel):
    message: str
    identity_kind: Literal["admin", "mr", "doctor"]


class CurrentUser(BaseModel):
    id: uuid.UUID
    email: EmailStr | None
    username: str | None
    system_role: Literal["super_admin", "mr", "doctor"] | None
    mr_id: uuid.UUID | None = None
    doctor_id: uuid.UUID | None = None
    doctor_number: str | None = None
    permissions: list[str]
    identity_kind: Literal["super_admin", "mr", "staff", "doctor"]
    display_name: str | None = None
    staff_name: str | None = None
    staff_designation: str | None = None
    staff_role: str | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    expires_in: int
    user: CurrentUser


class SessionResponse(BaseModel):
    id: str
    status: Literal["ACTIVE", "EXPIRED", "REVOKED"]
    created_at: datetime
    last_refreshed_at: datetime | None
    expires_at: datetime
    persistent: bool


class SessionListResponse(BaseModel):
    items: list[SessionResponse]
    limit: int
    offset: int