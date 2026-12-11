"""Firestore persistence for prescriptions, medicine reminders, and appointment requests."""

import logging
import uuid
from datetime import datetime, timezone
from typing import List, Optional, Protocol

from fastapi import Depends, HTTPException, status
from firebase_admin import firestore

from app.authentication.firebase_auth import get_firebase_app
from app.config import Settings, get_settings
from app.database.user_repository import USERS_COLLECTION
from app.models.healthcare import (
    AppointmentRequestCreate,
    AppointmentRequestRecord,
    MedicineReminder,
    PrescriptionRecord,
    PrescriptionSaveRequest,
    ReminderCreateRequest,
)

logger = logging.getLogger(__name__)


class HealthcareRepository(Protocol):
    """Repository contract for user healthcare data."""

    def list_prescriptions(self, uid: str) -> List[PrescriptionRecord]:
        ...

    def save_prescription(self, uid: str, payload: PrescriptionSaveRequest) -> PrescriptionRecord:
        ...

    def list_reminders(self, uid: str) -> List[MedicineReminder]:
        ...

    def create_reminder(
        self, uid: str, payload: ReminderCreateRequest, normalized_hhmm: str
    ) -> MedicineReminder:
        ...

    def delete_reminder(self, uid: str, reminder_id: str) -> bool:
        ...

    def list_appointment_requests(self, uid: str) -> List[AppointmentRequestRecord]:
        ...

    def create_appointment_request(
        self, uid: str, payload: AppointmentRequestCreate
    ) -> AppointmentRequestRecord:
        ...


class FirestoreHealthcareRepository:
    """Cloud Firestore implementation scoped per authenticated user."""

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

    def _user_subcollection(self, uid: str, subcollection: str):
        return self._get_client().collection(USERS_COLLECTION).document(uid).collection(subcollection)

    def list_prescriptions(self, uid: str) -> List[PrescriptionRecord]:
        docs = (
            self._user_subcollection(uid, "prescriptions")
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .stream()
        )
        return [PrescriptionRecord(**(d.to_dict() or {})) for d in docs]

    def save_prescription(self, uid: str, payload: PrescriptionSaveRequest) -> PrescriptionRecord:
        rec_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        record = PrescriptionRecord(
            id=rec_id,
            user_id=uid,
            prescribed_by=payload.prescribed_by,
            raw_text=payload.raw_text,
            medicines=payload.medicines,
            created_at=now_iso,
        )
        self._user_subcollection(uid, "prescriptions").document(rec_id).set(record.model_dump())
        logger.info("Saved prescription %s for user %s", rec_id, uid)
        return record

    def list_reminders(self, uid: str) -> List[MedicineReminder]:
        docs = (
            self._user_subcollection(uid, "reminders")
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .stream()
        )
        return [MedicineReminder(**(d.to_dict() or {})) for d in docs]

    def create_reminder(
        self, uid: str, payload: ReminderCreateRequest, normalized_hhmm: str
    ) -> MedicineReminder:
        rem_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        record = MedicineReminder(
            id=rem_id,
            user_id=uid,
            medicine_name=payload.medicine_name.strip(),
            reminder_time=payload.reminder_time.strip(),
            normalized_hhmm=normalized_hhmm,
            frequency=payload.frequency,
            start_date=payload.start_date,
            end_date=payload.end_date,
            created_at=now_iso,
            active=True,
        )
        self._user_subcollection(uid, "reminders").document(rem_id).set(record.model_dump())
        logger.info("Created medicine reminder %s for user %s", rem_id, uid)
        return record

    def delete_reminder(self, uid: str, reminder_id: str) -> bool:
        doc_ref = self._user_subcollection(uid, "reminders").document(reminder_id)
        if not doc_ref.get().exists:
            return False
        doc_ref.delete()
        logger.info("Deleted medicine reminder %s for user %s", reminder_id, uid)
        return True

    def list_appointment_requests(self, uid: str) -> List[AppointmentRequestRecord]:
        docs = (
            self._user_subcollection(uid, "appointment_requests")
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .stream()
        )
        return [AppointmentRequestRecord(**(d.to_dict() or {})) for d in docs]

    def create_appointment_request(
        self, uid: str, payload: AppointmentRequestCreate
    ) -> AppointmentRequestRecord:
        req_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        spoken = (
            f"Your appointment request for {payload.facility_name} on {payload.preferred_date} "
            f"at {payload.preferred_time} has been saved as pending provider confirmation. "
            "It is not confirmed until the clinic confirms."
        )
        record = AppointmentRequestRecord(
            id=req_id,
            user_id=uid,
            facility_name=payload.facility_name.strip(),
            facility_address=payload.facility_address,
            preferred_date=payload.preferred_date.strip(),
            preferred_time=payload.preferred_time.strip(),
            notes=payload.notes,
            status="requested_pending_provider_confirmation",
            provider_confirmed=False,
            spoken_confirmation=spoken,
            created_at=now_iso,
        )
        self._user_subcollection(uid, "appointment_requests").document(req_id).set(
            record.model_dump()
        )
        logger.info("Recorded appointment request %s for user %s", req_id, uid)
        return record


def get_healthcare_repository(settings: Settings = Depends(get_settings)) -> HealthcareRepository:
    """FastAPI dependency returning Firestore-backed healthcare repository."""
    return FirestoreHealthcareRepository(settings)
