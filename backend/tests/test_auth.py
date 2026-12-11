"""Tests for OTP-free voice profile registration, phone lookup login, and preferences."""

from datetime import datetime, timezone
from typing import Dict, Optional
from fastapi.testclient import TestClient

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.database.user_repository import get_user_repository
from app.main import app
from app.models.auth import EmergencyContact, UserPreferences, UserProfileResponse


class InMemoryTestUserRepository:
    """In-memory test double replacing Firestore only during pytest runs."""

    def __init__(self) -> None:
        self.users: Dict[str, UserProfileResponse] = {}
        self.password_hashes: Dict[str, str] = {}

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        return self.users.get(uid)

    def get_user_by_phone(self, phone_number: str) -> Optional[UserProfileResponse]:
        for profile in self.users.values():
            if profile.phone_number == phone_number:
                return profile
        return None

    def get_password_hash_by_phone(self, phone_number: str) -> Optional[str]:
        return self.password_hashes.get(phone_number)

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
        if uid in self.users or self.get_user_by_phone(phone_number) is not None:
            from fastapi import HTTPException, status

            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account already exists for this mobile number. Please sign in as an existing user.",
            )
        now_iso = datetime.now(timezone.utc).isoformat()
        contacts = [emergency_contact] if emergency_contact else []
        profile = UserProfileResponse(
            user_id=uid,
            full_name=full_name,
            phone_number=phone_number,
            registration_timestamp=now_iso,
            last_login_at=now_iso,
            emergency_contacts=contacts,
            preferences=preferences or UserPreferences(),
            auth_provider=auth_provider,
        )
        self.users[uid] = profile
        if password_hash:
            self.password_hashes[phone_number] = password_hash
        return profile

    def record_login(self, uid: str) -> Optional[UserProfileResponse]:
        existing = self.users.get(uid)
        if not existing:
            return None
        updated = existing.model_copy(
            update={"last_login_at": datetime.now(timezone.utc).isoformat()}
        )
        self.users[uid] = updated
        return updated

    def add_emergency_contact(
        self,
        uid: str,
        emergency_contact: EmergencyContact,
    ) -> Optional[UserProfileResponse]:
        existing = self.users.get(uid)
        if not existing:
            return None
        updated = existing.model_copy(
            update={"emergency_contacts": [*existing.emergency_contacts, emergency_contact]}
        )
        self.users[uid] = updated
        return updated

    def update_preferences(
        self,
        uid: str,
        preferences: UserPreferences,
    ) -> Optional[UserProfileResponse]:
        existing = self.users.get(uid)
        if not existing:
            return None
        updated = existing.model_copy(update={"preferences": preferences})
        self.users[uid] = updated
        return updated


def test_auth_status_reports_unconfigured_by_default() -> None:
    from app.config import Settings, get_settings

    app.dependency_overrides[get_settings] = lambda: Settings(
        _env_file=None,
        firebase_project_id="",
        firebase_credentials_path="",
    )
    try:
        client = TestClient(app)
        resp = client.get("/api/v1/auth/status")
        assert resp.status_code == 200
        data = resp.json()
        assert data["firebase_configured"] is False
        assert data["firestore_ready"] is False
    finally:
        app.dependency_overrides.clear()


def test_me_requires_bearer_token() -> None:
    app.dependency_overrides.clear()
    client = TestClient(app)
    resp = client.get("/api/v1/auth/me")
    assert resp.status_code == 401


def test_register_login_and_me_flow_without_otp() -> None:
    repo = InMemoryTestUserRepository()
    app.dependency_overrides[get_user_repository] = lambda: repo

    try:
        client = TestClient(app)

        # Before registration, lookup login returns 404
        pre_login = client.post(
            "/api/v1/auth/login",
            json={"phone_number": "+919876543210"},
        )
        assert pre_login.status_code == 404

        # Register new user with name + phone number + password (no OTP)
        reg_resp = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "  asha   rao ",
                "phone_number": "+919876543210",
                "password": "StrongPassword123",
                "emergency_contact": {
                    "name": "Ravi Rao",
                    "phone_number": "+919811122233",
                    "relationship": "Brother",
                },
            },
        )
        assert reg_resp.status_code == 201
        profile = reg_resp.json()
        assert profile["user_id"].startswith("usr_")
        assert profile["full_name"] == "asha rao"
        assert profile["phone_number"] == "+919876543210"
        assert profile["auth_provider"] == "password_auth"
        assert "password_hash" not in profile
        assert "password" not in profile
        assert profile["session_token"].startswith("trinetra-profile:")
        assert len(profile["emergency_contacts"]) == 1

        # Duplicate registration with same phone number is rejected (409 Conflict)
        dup_resp = client.post(
            "/api/v1/auth/register",
            json={"full_name": "asha rao", "phone_number": "+919876543210", "password": "StrongPassword123"},
        )
        assert dup_resp.status_code == 409

        # Wrong password rejected (401)
        bad_login = client.post(
            "/api/v1/auth/login",
            json={"phone_number": "+919876543210", "password": "WrongPassword"},
        )
        assert bad_login.status_code == 401

        # Existing user login retrieves profile with valid phone + password
        login_resp = client.post(
            "/api/v1/auth/login",
            json={"phone_number": "+919876543210", "password": "StrongPassword123"},
        )
        assert login_resp.status_code == 200
        assert login_resp.json()["full_name"] == "asha rao"
        token = login_resp.json()["session_token"]

        # /me returns profile using trinetra-profile session token
        headers = {"Authorization": f"Bearer {token}"}
        me_resp = client.get("/api/v1/auth/me", headers=headers)
        assert me_resp.status_code == 200
        assert me_resp.json()["phone_number"] == "+919876543210"

        # Add another emergency contact via PUT /emergency-contact
        ec_resp = client.put(
            "/api/v1/auth/emergency-contact",
            headers=headers,
            json={"name": "Meera Rao", "phone_number": "+919800011122", "relationship": "Sister"},
        )
        assert ec_resp.status_code == 200
        assert len(ec_resp.json()["emergency_contacts"]) == 2

        # Update voice & accessibility preferences
        pref_resp = client.put(
            "/api/v1/auth/preferences",
            headers=headers,
            json={"speech_rate": 0.8, "prefer_elevenlabs": False, "high_contrast": True},
        )
        assert pref_resp.status_code == 200
        assert pref_resp.json()["preferences"]["speech_rate"] == 0.8
    finally:
        app.dependency_overrides.clear()


def test_register_rejects_invalid_emergency_phone() -> None:
    repo = InMemoryTestUserRepository()
    app.dependency_overrides[get_user_repository] = lambda: repo

    try:
        client = TestClient(app)
        resp = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Asha Rao",
                "phone_number": "+919876543210",
                "emergency_contact": {"name": "Ravi", "phone_number": "not-a-phone"},
            },
        )
        assert resp.status_code == 422
    finally:
        app.dependency_overrides.clear()
