"""Convenience voice profile registration and Firestore profile endpoints (no OTP/SMS)."""

import logging
from uuid import uuid4
from fastapi import APIRouter, Depends, HTTPException, status

from app.authentication.firebase_auth import (
    AuthenticatedUser,
    get_current_authenticated_user,
    is_firebase_admin_configured,
)
from app.authentication.password_utils import hash_password, verify_password
from app.config import Settings, get_settings
from app.database.user_repository import UserRepository, get_user_repository
from app.models.auth import (
    AuthStatusResponse,
    EmergencyContact,
    LoginUserRequest,
    RegisterUserRequest,
    UserPreferences,
    UserProfileResponse,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["authentication"])


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(settings: Settings = Depends(get_settings)) -> AuthStatusResponse:
    """Report whether Firebase Firestore is configured for profile persistence."""
    configured = is_firebase_admin_configured(settings)
    return AuthStatusResponse(
        firebase_configured=configured,
        firestore_ready=configured,
        message=(
            "Firebase Firestore is configured for Trinetra user profiles."
            if configured
            else "Firebase Firestore credentials not configured. Using local development profile store until FIREBASE_CREDENTIALS_PATH is set."
        ),
    )


@router.post(
    "/register",
    response_model=UserProfileResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_user(
    payload: RegisterUserRequest,
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Create a user profile with securely hashed password (no OTP/SMS)."""
    uid = f"usr_{uuid4().hex[:16]}"
    pw_hash = hash_password(payload.password) if payload.password else None
    provider = "password_auth" if pw_hash else "voice_profile"
    logger.info("Registering user uid=%s provider=%s", uid, provider)
    profile = repo.save_registered_user(
        uid=uid,
        full_name=payload.full_name,
        phone_number=payload.phone_number,
        emergency_contact=payload.emergency_contact,
        preferences=payload.preferences,
        auth_provider=provider,
        password_hash=pw_hash,
    )
    return profile.model_copy(update={"session_token": f"trinetra-profile:{profile.user_id}"})


@router.post("/login", response_model=UserProfileResponse)
async def login_user(
    payload: LoginUserRequest,
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Authenticate an existing user by mobile number and password."""
    existing = repo.get_user_by_phone(payload.phone_number)
    if existing is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Trinetra account was found for this mobile number. Please register as a new user.",
        )

    stored_hash = repo.get_password_hash_by_phone(payload.phone_number)
    if stored_hash:
        if not payload.password or not verify_password(payload.password, stored_hash):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Incorrect phone number or password.",
            )

    profile = repo.record_login(existing.user_id) or existing
    logger.info("Authenticated existing user uid=%s", profile.user_id)
    return profile.model_copy(update={"session_token": f"trinetra-profile:{profile.user_id}"})


@router.get("/me", response_model=UserProfileResponse)
async def get_my_profile(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Retrieve the authenticated user's profile."""
    profile = repo.get_user_by_uid(current_user.uid)
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found.",
        )
    return profile


@router.put("/emergency-contact", response_model=UserProfileResponse)
async def add_emergency_contact(
    contact: EmergencyContact,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Add an emergency contact to the authenticated user's profile."""
    updated = repo.add_emergency_contact(current_user.uid, contact)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found. Complete registration first.",
        )
    return updated


@router.put("/preferences", response_model=UserProfileResponse)
async def update_user_preferences(
    preferences: UserPreferences,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Update voice speed and accessibility preferences."""
    updated = repo.update_preferences(current_user.uid, preferences)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="User profile not found. Complete registration first.",
        )
    return updated
