"""Firestore repository for Trinetra user profiles."""

import logging
from datetime import datetime, timezone
from typing import Optional, Protocol

from fastapi import Depends, HTTPException, status
from firebase_admin import firestore

from app.authentication.firebase_auth import get_firebase_app
from app.config import Settings, get_settings
from app.models.auth import EmergencyContact, UserPreferences, UserProfileResponse

logger = logging.getLogger(__name__)

USERS_COLLECTION = "users"


class UserRepository(Protocol):
    """Repository interface for user profile persistence."""

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        ...

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
    ) -> UserProfileResponse:
        ...

    def record_login(self, uid: str) -> Optional[UserProfileResponse]:
        ...

    def add_emergency_contact(
        self,
        uid: str,
        emergency_contact: EmergencyContact,
    ) -> Optional[UserProfileResponse]:
        ...

    def update_preferences(
        self,
        uid: str,
        preferences: UserPreferences,
    ) -> Optional[UserProfileResponse]:
        ...


class FirestoreUserRepository:
    """Cloud Firestore-backed user profile repository."""

    def __init__(self, settings: Settings) -> None:
        self.settings = settings

    def _get_client(self):
        app = get_firebase_app(self.settings)
        if app is None:
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=(
                    "Firebase Firestore is not configured on the server. "
                    "Set FIREBASE_CREDENTIALS_PATH or FIREBASE_PROJECT_ID in backend/.env."
                ),
            )
        return firestore.client(app=app)

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        db = self._get_client()
        doc = db.collection(USERS_COLLECTION).document(uid).get()
        if not doc.exists:
            return None
        data = doc.to_dict() or {}
        return UserProfileResponse(**data)

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
    ) -> UserProfileResponse:
        db = self._get_client()
        now_iso = datetime.now(timezone.utc).isoformat()
        doc_ref = db.collection(USERS_COLLECTION).document(uid)
        existing = doc_ref.get()

        if existing.exists:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account already exists for this verified mobile number. Please sign in as an existing user.",
            )

        contacts = [emergency_contact.model_dump()] if emergency_contact else []
        reg_ts = now_iso

        payload = {
            "user_id": uid,
            "full_name": full_name,
            "phone_number": phone_number,
            "registration_timestamp": reg_ts,
            "last_login_at": now_iso,
            "emergency_contacts": contacts,
            "preferences": UserPreferences().model_dump(),
            "auth_provider": "firebase_phone_otp",
        }
        doc_ref.set(payload)
        logger.info("Saved Firestore profile for user_id=%s", uid)
        return UserProfileResponse(**payload)

    def record_login(self, uid: str) -> Optional[UserProfileResponse]:
        db = self._get_client()
        doc_ref = db.collection(USERS_COLLECTION).document(uid)
        snapshot = doc_ref.get()
        if not snapshot.exists:
            return None
        now_iso = datetime.now(timezone.utc).isoformat()
        doc_ref.update({"last_login_at": now_iso})
        data = snapshot.to_dict() or {}
        data["last_login_at"] = now_iso
        return UserProfileResponse(**data)

    def add_emergency_contact(
        self,
        uid: str,
        emergency_contact: EmergencyContact,
    ) -> Optional[UserProfileResponse]:
        db = self._get_client()
        doc_ref = db.collection(USERS_COLLECTION).document(uid)
        snapshot = doc_ref.get()
        if not snapshot.exists:
            return None
        data = snapshot.to_dict() or {}
        contacts = list(data.get("emergency_contacts", []))
        contacts.append(emergency_contact.model_dump())
        doc_ref.update({"emergency_contacts": contacts})
        data["emergency_contacts"] = contacts
        logger.info("Added emergency contact for user_id=%s", uid)
        return UserProfileResponse(**data)

    def update_preferences(
        self,
        uid: str,
        preferences: UserPreferences,
    ) -> Optional[UserProfileResponse]:
        db = self._get_client()
        doc_ref = db.collection(USERS_COLLECTION).document(uid)
        snapshot = doc_ref.get()
        if not snapshot.exists:
            return None
        prefs_dict = preferences.model_dump()
        doc_ref.update({"preferences": prefs_dict})
        data = snapshot.to_dict() or {}
        data["preferences"] = prefs_dict
        return UserProfileResponse(**data)


def get_user_repository(settings: Settings = Depends(get_settings)) -> UserRepository:
    """FastAPI dependency returning the Firestore user repository."""
    return FirestoreUserRepository(settings)
