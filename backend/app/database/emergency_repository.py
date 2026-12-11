"""Firestore repository for Emergency SOS incident records."""

import logging
from datetime import datetime, timezone
from typing import List, Optional, Protocol

from fastapi import Depends, HTTPException, status
from firebase_admin import firestore

from app.authentication.firebase_auth import get_firebase_app
from app.config import Settings, get_settings
from app.database.user_repository import USERS_COLLECTION
from app.models.emergency import EmergencySosRecord, GeoCoordinates

logger = logging.getLogger(__name__)


class EmergencyRepository(Protocol):
    """Persistence contract for SOS alert history."""

    def save_alert(self, uid: str, record: EmergencySosRecord) -> EmergencySosRecord:
        ...

    def cancel_alert(self, uid: str, alert_id: str) -> Optional[EmergencySosRecord]:
        ...

    def update_alert_location(
        self,
        uid: str,
        alert_id: str,
        coordinates: GeoCoordinates,
        location_url: str,
    ) -> Optional[EmergencySosRecord]:
        ...

    def list_alerts(self, uid: str) -> List[EmergencySosRecord]:
        ...


class FirestoreEmergencyRepository:
    """Cloud Firestore repository storing SOS logs under users/{uid}/emergency_alerts."""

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

    def _alerts_col(self, uid: str):
        return self._get_client().collection(USERS_COLLECTION).document(uid).collection("emergency_alerts")

    def save_alert(self, uid: str, record: EmergencySosRecord) -> EmergencySosRecord:
        self._alerts_col(uid).document(record.id).set(record.model_dump())
        logger.warning("Recorded Emergency SOS alert %s for user %s (delivery_confirmed=%s)", record.id, uid, record.delivery_confirmed)
        return record

    def cancel_alert(self, uid: str, alert_id: str) -> Optional[EmergencySosRecord]:
        doc_ref = self._alerts_col(uid).document(alert_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        now_iso = datetime.now(timezone.utc).isoformat()
        data = snap.to_dict() or {}
        data["status"] = "cancelled_by_user"
        data["cancelled_at"] = now_iso
        data["spoken_result"] = "Emergency alert marked as cancelled by user."
        doc_ref.update({
            "status": "cancelled_by_user",
            "cancelled_at": now_iso,
            "spoken_result": data["spoken_result"],
        })
        logger.info("Emergency SOS alert %s cancelled by user %s", alert_id, uid)
        return EmergencySosRecord(**data)

    def update_alert_location(
        self,
        uid: str,
        alert_id: str,
        coordinates: GeoCoordinates,
        location_url: str,
    ) -> Optional[EmergencySosRecord]:
        doc_ref = self._alerts_col(uid).document(alert_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        now_iso = datetime.now(timezone.utc).isoformat()
        coords_dict = coordinates.model_dump()
        doc_ref.update({
            "coordinates": coords_dict,
            "location_url": location_url,
            "last_location_updated_at": now_iso,
        })
        data = snap.to_dict() or {}
        data["coordinates"] = coords_dict
        data["location_url"] = location_url
        data["last_location_updated_at"] = now_iso
        return EmergencySosRecord(**data)

    def list_alerts(self, uid: str) -> List[EmergencySosRecord]:
        docs = (
            self._alerts_col(uid)
            .order_by("created_at", direction=firestore.Query.DESCENDING)
            .stream()
        )
        return [EmergencySosRecord(**(d.to_dict() or {})) for d in docs]


def get_emergency_repository(settings: Settings = Depends(get_settings)) -> EmergencyRepository:
    """FastAPI dependency returning Firestore emergency repository."""
    return FirestoreEmergencyRepository(settings)
