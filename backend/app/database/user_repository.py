"""Firestore repository for Trinetra user profiles (with local dev fallback when unconfigured)."""

import json
import logging
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Optional, Protocol

from fastapi import Depends, HTTPException, status
from firebase_admin import firestore

from app.authentication.firebase_auth import get_firebase_app
from app.config import Settings, get_settings
from app.models.auth import EmergencyContact, UserPreferences, UserProfileResponse

logger = logging.getLogger(__name__)

USERS_COLLECTION = "users"
LOCAL_DEV_USERS_FILE = Path(__file__).resolve().parents[2] / ".trinetra_dev_users.json"


class UserRepository(Protocol):
    """Repository interface for user profile persistence."""

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        ...

    def get_user_by_phone(self, phone_number: str) -> Optional[UserProfileResponse]:
        ...

    def get_password_hash_by_phone(self, phone_number: str) -> Optional[str]:
        ...

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
        preferences: Optional[UserPreferences] = None,
        auth_provider: str = "voice_profile",
        password_hash: Optional[str] = None,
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

    def get_user_by_phone(self, phone_number: str) -> Optional[UserProfileResponse]:
        db = self._get_client()
        docs = (
            db.collection(USERS_COLLECTION)
            .where("phone_number", "==", phone_number)
            .limit(1)
            .stream()
        )
        for doc in docs:
            data = doc.to_dict() or {}
            return UserProfileResponse(**data)
        return None

    def get_password_hash_by_phone(self, phone_number: str) -> Optional[str]:
        db = self._get_client()
        docs = (
            db.collection(USERS_COLLECTION)
            .where("phone_number", "==", phone_number)
            .limit(1)
            .stream()
        )
        for doc in docs:
            data = doc.to_dict() or {}
            val = data.get("password_hash")
            return str(val) if val else None
        return None

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
        preferences: Optional[UserPreferences] = None,
        auth_provider: str = "voice_profile",
        password_hash: Optional[str] = None,
    ) -> UserProfileResponse:
        db = self._get_client()
        now_iso = datetime.now(timezone.utc).isoformat()
        doc_ref = db.collection(USERS_COLLECTION).document(uid)
        existing = doc_ref.get()

        if existing.exists or self.get_user_by_phone(phone_number) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account already exists for this mobile number. Please sign in as an existing user.",
            )

        contacts = [emergency_contact.model_dump()] if emergency_contact else []
        prefs_dict = (preferences or UserPreferences()).model_dump()
        reg_ts = now_iso

        payload = {
            "user_id": uid,
            "full_name": full_name,
            "phone_number": phone_number,
            "registration_timestamp": reg_ts,
            "last_login_at": now_iso,
            "emergency_contacts": contacts,
            "preferences": prefs_dict,
            "auth_provider": auth_provider,
        }
        if password_hash:
            payload["password_hash"] = password_hash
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


class LocalDevUserRepository:
    """Local JSON user profile store used only in development when Firestore is unconfigured."""

    def __init__(self, store_path: Path = LOCAL_DEV_USERS_FILE) -> None:
        self.store_path = store_path

    def _load(self) -> Dict[str, dict]:
        if not self.store_path.exists():
            return {}
        try:
            return json.loads(self.store_path.read_text(encoding="utf-8"))
        except Exception:
            return {}

    def _save(self, data: Dict[str, dict]) -> None:
        self.store_path.write_text(json.dumps(data, indent=2), encoding="utf-8")

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        users = self._load()
        raw = users.get(uid)
        return UserProfileResponse(**raw) if raw else None

    def get_user_by_phone(self, phone_number: str) -> Optional[UserProfileResponse]:
        users = self._load()
        for raw in users.values():
            if raw.get("phone_number") == phone_number:
                return UserProfileResponse(**raw)
        return None

    def get_password_hash_by_phone(self, phone_number: str) -> Optional[str]:
        users = self._load()
        for raw in users.values():
            if raw.get("phone_number") == phone_number:
                val = raw.get("password_hash")
                return str(val) if val else None
        return None

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
        preferences: Optional[UserPreferences] = None,
        auth_provider: str = "voice_profile",
        password_hash: Optional[str] = None,
    ) -> UserProfileResponse:
        users = self._load()
        if uid in users or self.get_user_by_phone(phone_number) is not None:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account already exists for this mobile number. Please sign in as an existing user.",
            )
        now_iso = datetime.now(timezone.utc).isoformat()
        payload = {
            "user_id": uid,
            "full_name": full_name,
            "phone_number": phone_number,
            "registration_timestamp": now_iso,
            "last_login_at": now_iso,
            "emergency_contacts": [emergency_contact.model_dump()] if emergency_contact else [],
            "preferences": (preferences or UserPreferences()).model_dump(),
            "auth_provider": auth_provider,
        }
        if password_hash:
            payload["password_hash"] = password_hash
        users[uid] = payload
        self._save(users)
        logger.warning("Saved profile to local dev store (Firestore unconfigured): user_id=%s", uid)
        return UserProfileResponse(**payload)

    def record_login(self, uid: str) -> Optional[UserProfileResponse]:
        users = self._load()
        raw = users.get(uid)
        if not raw:
            return None
        raw["last_login_at"] = datetime.now(timezone.utc).isoformat()
        users[uid] = raw
        self._save(users)
        return UserProfileResponse(**raw)

    def add_emergency_contact(
        self,
        uid: str,
        emergency_contact: EmergencyContact,
    ) -> Optional[UserProfileResponse]:
        users = self._load()
        raw = users.get(uid)
        if not raw:
            return None
        contacts = list(raw.get("emergency_contacts", []))
        contacts.append(emergency_contact.model_dump())
        raw["emergency_contacts"] = contacts
        users[uid] = raw
        self._save(users)
        return UserProfileResponse(**raw)

    def update_preferences(
        self,
        uid: str,
        preferences: UserPreferences,
    ) -> Optional[UserProfileResponse]:
        users = self._load()
        raw = users.get(uid)
        if not raw:
            return None
        raw["preferences"] = preferences.model_dump()
        users[uid] = raw
        self._save(users)
        return UserProfileResponse(**raw)


def get_user_repository(settings: Settings = Depends(get_settings)) -> UserRepository:
    """Return Firestore repository when configured, or local dev store in development."""
    if get_firebase_app(settings) is not None:
        return FirestoreUserRepository(settings)
    if settings.app_env == "development":
        return LocalDevUserRepository()
    return FirestoreUserRepository(settings)
