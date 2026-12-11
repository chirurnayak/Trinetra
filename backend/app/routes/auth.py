"""Authentication and profile endpoints backed by Firebase Phone OTP and Firestore."""

import logging
from fastapi import APIRouter, Depends, HTTPException, status

from app.authentication.firebase_auth import (
    AuthenticatedUser,
    get_current_authenticated_user,
    is_firebase_admin_configured,
)
from app.config import Settings, get_settings
from app.database.user_repository import UserRepository, get_user_repository
from app.models.auth import (
    AuthStatusResponse,
    EmergencyContact,
    RegisterUserRequest,
    UserPreferences,
    UserProfileResponse,
)

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/auth", tags=["authentication"])


@router.get("/status", response_model=AuthStatusResponse)
async def auth_status(settings: Settings = Depends(get_settings)) -> AuthStatusResponse:
    """Report whether Firebase Admin Auth and Firestore are configured."""
    configured = is_firebase_admin_configured(settings)
    return AuthStatusResponse(
        firebase_configured=configured,
        firestore_ready=configured,
        message=(
            "Firebase Authentication and Firestore are configured."
            if configured
            else "Firebase Admin credentials not configured. Set FIREBASE_CREDENTIALS_PATH or FIREBASE_PROJECT_ID."
        ),
    )


@router.post(
    "/register",
    response_model=UserProfileResponse,
    status_code=status.HTTP_201_CREATED,
)
async def register_user(
    payload: RegisterUserRequest,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Save a verified user profile after Firebase Phone OTP confirmation."""
    logger.info("Registering verified Firebase user uid=%s", current_user.uid)
    return repo.save_registered_user(
        uid=current_user.uid,
        full_name=payload.full_name,
        phone_number=current_user.phone_number,
        emergency_contact=payload.emergency_contact,
    )


@router.post("/login", response_model=UserProfileResponse)
async def login_user(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: UserRepository = Depends(get_user_repository),
) -> UserProfileResponse:
    """Verify existing user profile after Firebase Phone OTP login."""
    profile = repo.record_login(current_user.uid)
    if profile is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Trinetra account was found for this phone number. Please register as a new user.",
        )
    logger.info("Authenticated existing user uid=%s", current_user.uid)
    return profile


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
