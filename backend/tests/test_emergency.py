"""Phase 6 tests for Emergency SOS dispatch, honesty invariants, and cancellation."""

from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi.testclient import TestClient

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.database.emergency_repository import get_emergency_repository
from app.database.user_repository import get_user_repository
from app.main import app
from app.models.auth import EmergencyContact, UserProfileResponse
from app.models.emergency import EmergencySosRecord


class InMemoryTestUserRepo:
    def __init__(self, profile: Optional[UserProfileResponse]) -> None:
        self._profile = profile

    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        return self._profile if self._profile and self._profile.user_id == uid else None


class InMemoryTestEmergencyRepo:
    def __init__(self) -> None:
        self.alerts: Dict[str, List[EmergencySosRecord]] = {}

    def save_alert(self, uid: str, record: EmergencySosRecord) -> EmergencySosRecord:
        self.alerts.setdefault(uid, []).insert(0, record)
        return record

    def cancel_alert(self, uid: str, alert_id: str) -> Optional[EmergencySosRecord]:
        items = self.alerts.get(uid, [])
        for idx, rec in enumerate(items):
            if rec.id == alert_id:
                updated = rec.model_copy(
                    update={
                        "status": "cancelled_by_user",
                        "cancelled_at": datetime.now(timezone.utc).isoformat(),
                        "spoken_result": "Emergency alert marked as cancelled by user.",
                    }
                )
                items[idx] = updated
                return updated
        return None

    def update_alert_location(self, uid: str, alert_id: str, coordinates, location_url: str) -> Optional[EmergencySosRecord]:
        items = self.alerts.get(uid, [])
        for idx, rec in enumerate(items):
            if rec.id == alert_id:
                updated = rec.model_copy(
                    update={
                        "coordinates": coordinates,
                        "location_url": location_url,
                        "last_location_updated_at": datetime.now(timezone.utc).isoformat(),
                    }
                )
                items[idx] = updated
                return updated
        return None

    def list_alerts(self, uid: str) -> List[EmergencySosRecord]:
        return list(self.alerts.get(uid, []))


def test_emergency_capabilities() -> None:
    client = TestClient(app)
    resp = client.get("/api/v1/emergency/capabilities")
    assert resp.status_code == 200
    data = resp.json()
    assert data["emergency_service_number"] == "112"
    assert data["sms_gateway_configured"] is False


def test_emergency_sos_never_claims_delivery_when_sms_gateway_unconfigured() -> None:
    profile = UserProfileResponse(
        user_id="uid-sos-1",
        full_name="Arjun Mehta",
        phone_number="+919876543210",
        registration_timestamp="2026-12-11T09:00:00Z",
        emergency_contacts=[
            EmergencyContact(name="Priya Mehta", phone_number="+919811122233", relationship="Spouse")
        ],
    )
    user = AuthenticatedUser(uid="uid-sos-1", phone_number="+919876543210", claims={})
    em_repo = InMemoryTestEmergencyRepo()

    app.dependency_overrides[get_current_authenticated_user] = lambda: user
    app.dependency_overrides[get_user_repository] = lambda: InMemoryTestUserRepo(profile)
    app.dependency_overrides[get_emergency_repository] = lambda: em_repo

    try:
        client = TestClient(app)
        resp = client.post(
            "/api/v1/emergency/sos",
            json={
                "coordinates": {"latitude": 12.9141, "longitude": 74.8560, "accuracy_meters": 15.0},
                "trigger_source": "voice",
            },
        )
        assert resp.status_code == 201
        data = resp.json()
        assert data["delivery_confirmed"] is False
        assert data["status"] == "active_unconfirmed_delivery"
        assert (
            "https://www.openstreetmap.org/?mlat=12.914100&mlon=74.856000#map=17/12.914100/74.856000"
            == data["location_url"]
        )
        assert "could not be confirmed" in data["spoken_result"].lower()
        assert data["dispatch_results"][0]["delivery_confirmed"] is False

        # Live GPS update on active alert
        loc_resp = client.post(
            f"/api/v1/emergency/sos/{data['id']}/location",
            json={"latitude": 12.9155, "longitude": 74.8575, "accuracy_meters": 9.0},
        )
        assert loc_resp.status_code == 200
        assert loc_resp.json()["coordinates"]["latitude"] == 12.9155
        assert "12.915500" in loc_resp.json()["location_url"]

        # Cancel accidental/resolved SOS
        cancel_resp = client.post(f"/api/v1/emergency/sos/{data['id']}/cancel")
        assert cancel_resp.status_code == 200
        assert cancel_resp.json()["status"] == "cancelled_by_user"

        history_resp = client.get("/api/v1/emergency/history")
        assert history_resp.status_code == 200
        assert len(history_resp.json()) == 1
    finally:
        app.dependency_overrides.clear()
