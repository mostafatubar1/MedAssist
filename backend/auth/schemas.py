from __future__ import annotations

from typing import Literal

from pydantic import EmailStr, Field, field_validator

from shared.python.schemas import RequestBody, UserRole


class SignupRequest(RequestBody):
    email: EmailStr
    password: str = Field(min_length=8, max_length=1024)
    role: UserRole = UserRole.patient
    invite_token: str | None = Field(default=None, min_length=32, max_length=256)

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class LoginRequest(RequestBody):
    email: str
    password: str


class TokenRequest(RequestBody):
    token: str = Field(min_length=32, max_length=256)


class ResendVerificationRequest(RequestBody):
    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class PasswordResetRequest(RequestBody):
    email: EmailStr

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class PasswordResetConfirmRequest(TokenRequest):
    new_password: str = Field(min_length=8, max_length=1024)


class InvitationRequest(RequestBody):
    email: EmailStr
    role: UserRole

    @field_validator("email", mode="before")
    @classmethod
    def normalize_email(cls, value: object) -> object:
        return value.strip().lower() if isinstance(value, str) else value


class AuthAcceptedResponse(RequestBody):
    message: str


class SignupResponse(AuthAcceptedResponse):
    status: Literal["verification_required", "created"] = "verification_required"


class InvitationResponse(AuthAcceptedResponse):
    status: Literal["invitation_sent"] = "invitation_sent"
