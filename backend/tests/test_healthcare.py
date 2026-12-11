"""Phase 5 tests for Trinetra Healthcare endpoints and safety invariants."""

from datetime import datetime, timezone
from typing import Dict, List, Optional
from fastapi.testclient import TestClient

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.database.healthcare_repository import get_healthcare_repository
from app.main import app
from app.models.healthcare import (
    AppointmentRequestCreate,
    AppointmentRequestRecord,
    MedicineReminder,
    PrescriptionItem,
    PrescriptionRecord,
    PrescriptionSaveRequest,
    ReminderCreateRequest,
)
from app.services.healthcare_service import (
    build_prescription_read_response,
    identify_medicine_against_prescriptions,
    normalize_reminder_time_to_hhmm,
)


class InMemoryTestHealthcareRepository:
    """In-memory test double replacing Firestore during pytest runs."""

    def __init__(self) -> None:
        self.prescriptions: Dict[str, List[PrescriptionRecord]] = {}
        self.reminders: Dict[str, List[MedicineReminder]] = {}
        self.appointments: Dict[str, List[AppointmentRequestRecord]] = {}
        self._counter = 0

    def _next_id(self, prefix: str) -> str:
        self._counter += 1
        return f"{prefix}-{self._counter}"

    def list_prescriptions(self, uid: str) -> List[PrescriptionRecord]:
        return list(self.prescriptions.get(uid, []))

    def save_prescription(self, uid: str, payload: PrescriptionSaveRequest) -> PrescriptionRecord:
        rec = PrescriptionRecord(
            id=self._next_id("rx"),
            user_id=uid,
            prescribed_by=payload.prescribed_by,
            raw_text=payload.raw_text,
            medicines=payload.medicines,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.prescriptions.setdefault(uid, []).insert(0, rec)
        return rec

    def list_reminders(self, uid: str) -> List[MedicineReminder]:
        return list(self.reminders.get(uid, []))

    def create_reminder(
        self, uid: str, payload: ReminderCreateRequest, normalized_hhmm: str
    ) -> MedicineReminder:
        rec = MedicineReminder(
            id=self._next_id("rem"),
            user_id=uid,
            medicine_name=payload.medicine_name,
            reminder_time=payload.reminder_time,
            normalized_hhmm=normalized_hhmm,
            frequency=payload.frequency,
            start_date=payload.start_date,
            end_date=payload.end_date,
            created_at=datetime.now(timezone.utc).isoformat(),
            active=True,
        )
        self.reminders.setdefault(uid, []).insert(0, rec)
        return rec

    def delete_reminder(self, uid: str, reminder_id: str) -> bool:
        items = self.reminders.get(uid, [])
        filtered = [item for item in items if item.id != reminder_id]
        if len(filtered) == len(items):
            return False
        self.reminders[uid] = filtered
        return True

    def list_appointment_requests(self, uid: str) -> List[AppointmentRequestRecord]:
        return list(self.appointments.get(uid, []))

    def create_appointment_request(
        self, uid: str, payload: AppointmentRequestCreate
    ) -> AppointmentRequestRecord:
        rec = AppointmentRequestRecord(
            id=self._next_id("appt"),
            user_id=uid,
            facility_name=payload.facility_name,
            facility_address=payload.facility_address,
            preferred_date=payload.preferred_date,
            preferred_time=payload.preferred_time,
            notes=payload.notes,
            status="requested_pending_provider_confirmation",
            provider_confirmed=False,
            spoken_confirmation=(
                f"Your appointment request for {payload.facility_name} on {payload.preferred_date} "
                f"at {payload.preferred_time} has been saved as pending provider confirmation."
            ),
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.appointments.setdefault(uid, []).insert(0, rec)
        return rec


def test_reminder_time_normalization() -> None:
    assert normalize_reminder_time_to_hhmm("9 AM") == "09:00"
    assert normalize_reminder_time_to_hhmm("8:30 pm") == "20:30"
    assert normalize_reminder_time_to_hhmm("12:00 am") == "00:00"
    assert normalize_reminder_time_to_hhmm("21:15") == "21:15"


def test_medicine_comparison_against_prescriptions() -> None:
    saved = [
        PrescriptionRecord(
            id="rx-1",
            user_id="u1",
            raw_text="Metformin 500mg once daily",
            medicines=[
                PrescriptionItem(
                    medicine_name="Metformin",
                    dosage_instruction="Metformin 500mg once daily",
                    uncertain=False,
                )
            ],
            created_at="2026-12-11T10:00:00Z",
        )
    ]

    exact = identify_medicine_against_prescriptions("Metformin 500 mg Tablets", saved)
    assert exact.prescription_match_status == "matched"
    assert "never prescribes" in exact.safety_notice.lower()

    uncertain = identify_medicine_against_prescriptions("Metformn 500", saved)
    assert uncertain.prescription_match_status == "uncertain_match"

    unmatched = identify_medicine_against_prescriptions("Ibuprofen 400mg", saved)
    assert unmatched.prescription_match_status == "not_in_saved_prescriptions"

    empty = identify_medicine_against_prescriptions("Metformin 500mg", [])
    assert empty.prescription_match_status == "no_saved_prescriptions"


def test_prescription_parsing_and_verification_warning() -> None:
    resp = build_prescription_read_response("1) Amoxicillin 500mg twice daily\n2) ??x* 10mg")
    assert len(resp.medicines) == 2
    assert resp.has_uncertain_sections is True
    assert "verified" in resp.verification_warning.lower()


def test_healthcare_routes_reminders_prescriptions_and_appointments() -> None:
    repo = InMemoryTestHealthcareRepository()
    user = AuthenticatedUser(uid="uid-health-1", phone_number="+919876543210", claims={})
    app.dependency_overrides[get_current_authenticated_user] = lambda: user
    app.dependency_overrides[get_healthcare_repository] = lambda: repo

    try:
        client = TestClient(app)

        # Save prescription
        rx_resp = client.post(
            "/api/v1/healthcare/prescriptions",
            json={
                "prescribed_by": "Dr. Rao",
                "raw_text": "Atorvastatin 10mg once daily",
                "medicines": [
                    {
                        "medicine_name": "Atorvastatin",
                        "dosage_instruction": "10mg once daily at night",
                        "uncertain": False,
                    }
                ],
            },
        )
        assert rx_resp.status_code == 201
        assert len(client.get("/api/v1/healthcare/prescriptions").json()) == 1

        # Create, list, and delete reminder
        rem_resp = client.post(
            "/api/v1/healthcare/reminders",
            json={
                "medicine_name": "Atorvastatin",
                "reminder_time": "9 PM",
                "frequency": "daily",
                "start_date": "2026-12-11",
            },
        )
        assert rem_resp.status_code == 201
        rem_data = rem_resp.json()
        assert rem_data["normalized_hhmm"] == "21:00"

        listed = client.get("/api/v1/healthcare/reminders").json()
        assert len(listed) == 1

        del_resp = client.delete(f"/api/v1/healthcare/reminders/{rem_data['id']}")
        assert del_resp.status_code == 200
        assert len(client.get("/api/v1/healthcare/reminders").json()) == 0

        # Facility search uses OpenStreetMap Nominatim (mocked network error or response in offline test)
        from unittest.mock import AsyncMock, MagicMock, patch

        mock_resp = MagicMock()
        mock_resp.status_code = 200
        mock_resp.json.return_value = [
            {"place_id": "101", "name": "City Care Hospital", "display_name": "City Care Hospital, MG Road"}
        ]
        mock_client = AsyncMock()
        mock_client.get.return_value = mock_resp
        mock_client.__aenter__.return_value = mock_client

        with patch("app.services.healthcare_service.httpx.AsyncClient", return_value=mock_client):
            fac_resp = client.get("/api/v1/healthcare/facilities?query=hospital")
            assert fac_resp.status_code == 200
            assert fac_resp.json()["facilities"][0]["name"] == "City Care Hospital"

        # Appointment request never falsely claims confirmed booking
        appt_resp = client.post(
            "/api/v1/healthcare/appointments",
            json={
                "facility_name": "City Care Hospital",
                "preferred_date": "2026-12-15",
                "preferred_time": "10:30 AM",
            },
        )
        assert appt_resp.status_code == 201
        appt = appt_resp.json()
        assert appt["status"] == "requested_pending_provider_confirmation"
        assert appt["provider_confirmed"] is False
        assert "pending provider confirmation" in appt["spoken_confirmation"].lower()
    finally:
        app.dependency_overrides.clear()
