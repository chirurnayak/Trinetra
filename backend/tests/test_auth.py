"""Phase 2 tests for Firebase authentication and user profile persistence."""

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

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        return self.users.get(uid)

    def save_registered_user(
        self,
        uid: str,
        full_name: str,
        phone_number: str,
        emergency_contact: Optional[EmergencyContact] = None,
    ) -> UserProfileResponse:
        if uid in self.users:
            from fastapi import HTTPException, status

            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="An account already exists for this verified mobile number. Please sign in as an existing user.",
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
            auth_provider="firebase_phone_otp",
        )
        self.users[uid] = profile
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


def test_register_requires_bearer_token() -> None:
    app.dependency_overrides.clear()
    client = TestClient(app)
    resp = client.post("/api/v1/auth/register", json={"full_name": "Asha Rao"})
    assert resp.status_code == 401


def test_register_login_and_me_flow_with_verified_user() -> None:
    repo = InMemoryTestUserRepository()
    verified_user = AuthenticatedUser(
        uid="firebase-uid-123",
        phone_number="+919876543210",
        claims={"uid": "firebase-uid-123", "phone_number": "+919876543210"},
    )

    app.dependency_overrides[get_current_authenticated_user] = lambda: verified_user
    app.dependency_overrides[get_user_repository] = lambda: repo

    try:
        client = TestClient(app)

        # Before registration, login returns 404
        pre_login = client.post("/api/v1/auth/login")
        assert pre_login.status_code == 404

        # Register new user with verified Firebase identity and emergency contact
        reg_resp = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "  asha   rao ",
                "emergency_contact": {
                    "name": "Ravi Rao",
                    "phone_number": "+919811122233",
                    "relationship": "Brother",
                },
            },
        )
        assert reg_resp.status_code == 201
        profile = reg_resp.json()
        assert profile["user_id"] == "firebase-uid-123"
        assert profile["full_name"] == "asha rao"
        assert profile["phone_number"] == "+919876543210"
        assert len(profile["emergency_contacts"]) == 1

        # Duplicate registration with same verified UID is rejected (409 Conflict)
        dup_resp = client.post("/api/v1/auth/register", json={"full_name": "asha rao"})
        assert dup_resp.status_code == 409

        # Existing user login retrieves profile
        login_resp = client.post("/api/v1/auth/login")
        assert login_resp.status_code == 200
        assert login_resp.json()["full_name"] == "asha rao"

        # /me returns profile
        me_resp = client.get("/api/v1/auth/me")
        assert me_resp.status_code == 200
        assert me_resp.json()["phone_number"] == "+919876543210"

        # Add another emergency contact via PUT /emergency-contact
        ec_resp = client.put(
            "/api/v1/auth/emergency-contact",
            json={"name": "Meera Rao", "phone_number": "+919800011122", "relationship": "Sister"},
        )
        assert ec_resp.status_code == 200
        assert len(ec_resp.json()["emergency_contacts"]) == 2

        # Update voice & accessibility preferences
        pref_resp = client.put(
            "/api/v1/auth/preferences",
            json={"speech_rate": 0.8, "prefer_elevenlabs": False, "high_contrast": True},
        )
        assert pref_resp.status_code == 200
        assert pref_resp.json()["preferences"]["speech_rate"] == 0.8
    finally:
        app.dependency_overrides.clear()


def test_register_rejects_invalid_emergency_phone() -> None:
    repo = InMemoryTestUserRepository()
    verified_user = AuthenticatedUser(
        uid="firebase-uid-123",
        phone_number="+919876543210",
        claims={},
    )
    app.dependency_overrides[get_current_authenticated_user] = lambda: verified_user
    app.dependency_overrides[get_user_repository] = lambda: repo

    try:
        client = TestClient(app)
        resp = client.post(
            "/api/v1/auth/register",
            json={
                "full_name": "Asha Rao",
                "emergency_contact": {"name": "Ravi", "phone_number": "not-a-phone"},
            },
        )
        assert resp.status_code == 422
    finally:
        app.dependency_overrides.clear()
