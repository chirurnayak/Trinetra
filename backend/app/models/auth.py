"""Pydantic schemas for Trinetra authentication and user profiles."""

import re
from typing import List, Optional
from pydantic import BaseModel, Field, field_validator

E164_PHONE_REGEX = re.compile(r"^\+[1-9]\d{6,14}$")


class EmergencyContact(BaseModel):
    """Emergency contact attached to a user profile."""

    name: str = Field(..., min_length=2, max_length=120)
    phone_number: str = Field(..., description="Normalized E.164 phone number, e.g., +919876543210")
    relationship: Optional[str] = Field(default="Family", max_length=60)

    @field_validator("phone_number")
    @classmethod
    def validate_e164(cls, value: str) -> str:
        cleaned = re.sub(r"[\s\-()]+", "", value.strip())
        if not E164_PHONE_REGEX.match(cleaned):
            raise ValueError("Phone number must be in valid E.164 format (e.g., +919876543210).")
        return cleaned


class RegisterUserRequest(BaseModel):
    """User registration payload with name, phone number, and optional/mobile password."""

    full_name: str = Field(..., min_length=2, max_length=120)
    phone_number: str = Field(..., description="Normalized E.164 phone number, e.g., +919876543210")
    password: Optional[str] = Field(default=None, min_length=6, max_length=128)
    emergency_contact: Optional[EmergencyContact] = None
    preferences: Optional["UserPreferences"] = None

    @field_validator("full_name")
    @classmethod
    def normalize_name(cls, value: str) -> str:
        cleaned = re.sub(r"\s+", " ", value.strip())
        if len(cleaned) < 2:
            raise ValueError("Full name must contain at least 2 characters.")
        return cleaned

    @field_validator("phone_number")
    @classmethod
    def validate_phone_e164(cls, value: str) -> str:
        cleaned = re.sub(r"[\s\-()]+", "", value.strip())
        if not E164_PHONE_REGEX.match(cleaned):
            raise ValueError("Phone number must be in valid E.164 format (e.g., +919876543210).")
        return cleaned


class LoginUserRequest(BaseModel):
    """User login payload by phone number and password."""

    phone_number: str = Field(..., description="Normalized E.164 phone number, e.g., +919876543210")
    password: Optional[str] = Field(default=None, min_length=1, max_length=128)

    @field_validator("phone_number")
    @classmethod
    def validate_login_phone_e164(cls, value: str) -> str:
        cleaned = re.sub(r"[\s\-()]+", "", value.strip())
        if not E164_PHONE_REGEX.match(cleaned):
            raise ValueError("Phone number must be in valid E.164 format (e.g., +919876543210).")
        return cleaned


class UserPreferences(BaseModel):
    """Accessibility & voice preferences for a Trinetra user."""

    speech_rate: float = Field(default=0.96, ge=0.6, le=1.6)
    prefer_elevenlabs: bool = True
    high_contrast: bool = True


class UserProfileResponse(BaseModel):
    """Stored user profile returned to active frontend sessions."""

    user_id: str
    full_name: str
    phone_number: str
    registration_timestamp: str
    last_login_at: Optional[str] = None
    emergency_contacts: List[EmergencyContact] = Field(default_factory=list)
    preferences: UserPreferences = Field(default_factory=UserPreferences)
    auth_provider: str = "voice_profile"
    session_token: Optional[str] = None


class AuthStatusResponse(BaseModel):
    """Public auth readiness status (never exposes secrets)."""

    firebase_configured: bool
    firestore_ready: bool
    message: str
