"""Phase 1 tests for health and voice backend endpoints."""

from fastapi.testclient import TestClient

from app.main import app

client = TestClient(app)


def test_root_endpoint() -> None:
    resp = client.get("/")
    assert resp.status_code == 200
    data = resp.json()
    assert data["name"] == "Trinetra API"
    assert data["health"] == "/api/v1/health"


def test_health_endpoint() -> None:
    resp = client.get("/api/v1/health")
    assert resp.status_code == 200
    data = resp.json()
    assert data["status"] == "ok"
    assert "integrations" in data


def test_voice_capabilities() -> None:
    resp = client.get("/api/v1/voice/capabilities")
    assert resp.status_code == 200
    data = resp.json()
    assert "recommended_tts_mode" in data
    assert "emergency" in data["supported_intents"]
    assert "new_user" in data["supported_intents"]


def test_tts_returns_503_when_unconfigured() -> None:
    resp = client.post("/api/v1/voice/tts", json={"text": "Welcome to Trinetra."})
    # Without ELEVENLABS_API_KEY in test environment, cleanly signals fallback
    assert resp.status_code == 503
    assert "fallback" in resp.json()["detail"].lower()


def test_tts_validation_rejects_empty_text() -> None:
    resp = client.post("/api/v1/voice/tts", json={"text": ""})
    assert resp.status_code == 422


def test_intent_rule_based_classification() -> None:
    resp = client.post(
        "/api/v1/voice/intent",
        json={"transcript": "I am a new user", "context": "onboarding", "expected_type": "user_type"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["intent"] == "new_user"
    assert data["confidence"] >= 0.9


def test_intent_emergency_requires_confirmation() -> None:
    resp = client.post(
        "/api/v1/voice/intent",
        json={"transcript": "Emergency help me", "context": "dashboard"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["intent"] == "emergency"
    assert data["needs_confirmation"] is True


def test_intent_navigation_extracts_destination() -> None:
    resp = client.post(
        "/api/v1/voice/intent",
        json={"transcript": "Take me to the nearest hospital", "context": "dashboard"},
    )
    assert resp.status_code == 200
    data = resp.json()
    assert data["intent"] == "navigation"
    assert data["entities"].get("destination") == "the nearest hospital"


def test_intent_bus_booking_and_memory_resolution() -> None:
    bus_resp = client.post(
        "/api/v1/voice/intent",
        json={"transcript": "Book a bus from Mangalore to Udupi", "context": "dashboard"},
    )
    assert bus_resp.status_code == 200
    bus_data = bus_resp.json()
    assert bus_data["intent"] == "bus_booking"
    assert bus_data["entities"].get("source") == "mangalore"
    assert bus_data["entities"].get("destination") == "udupi"

    rem_resp = client.post(
        "/api/v1/voice/intent",
        json={"transcript": "Remind me to take my medicine at 9 am", "context": "dashboard"},
    )
    assert rem_resp.status_code == 200
    rem_data = rem_resp.json()
    assert rem_data["intent"] == "medicine_reminders"
    assert rem_data["entities"].get("reminder_time") == "9 AM"

    mem_resp = client.post(
        "/api/v1/voice/intent",
        json={
            "transcript": "Take me there",
            "context": "dashboard",
            "memory": {"last_facility": "Apollo Hospital"},
        },
    )
    assert mem_resp.status_code == 200
    assert mem_resp.json()["entities"].get("destination") == "Apollo Hospital"
