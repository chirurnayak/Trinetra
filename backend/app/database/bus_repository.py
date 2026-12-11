"""Firestore repository for Bus Booking drivers, services, and passenger bookings."""

import logging
import uuid
from datetime import datetime, timezone
from typing import List, Optional, Protocol

from fastapi import Depends, HTTPException, status
from firebase_admin import firestore

from app.authentication.firebase_auth import get_firebase_app
from app.config import Settings, get_settings
from app.models.bus import (
    BusBookingCreate,
    BusBookingRecord,
    BusServiceCreate,
    BusServiceRecord,
    BusServiceUpdate,
    DriverProfileCreate,
    DriverProfileRecord,
)

logger = logging.getLogger(__name__)


class BusRepository(Protocol):
    """Repository interface for passenger & driver bus operations."""

    def register_driver(
        self, uid: str, phone: str, payload: DriverProfileCreate
    ) -> DriverProfileRecord:
        ...

    def get_driver_by_uid(self, uid: str) -> Optional[DriverProfileRecord]:
        ...

    def create_service(
        self, driver: DriverProfileRecord, payload: BusServiceCreate, is_demonstration: bool = False
    ) -> BusServiceRecord:
        ...

    def update_service(
        self, driver_uid: str, service_id: str, payload: BusServiceUpdate
    ) -> Optional[BusServiceRecord]:
        ...

    def list_driver_services(self, driver_uid: str) -> List[BusServiceRecord]:
        ...

    def search_services(self, source: str = "", destination: str = "") -> List[BusServiceRecord]:
        ...

    def create_booking(
        self,
        passenger_uid: str,
        passenger_name: str,
        passenger_phone: str,
        payload: BusBookingCreate,
    ) -> BusBookingRecord:
        ...

    def cancel_booking(self, passenger_uid: str, booking_id: str) -> Optional[BusBookingRecord]:
        ...

    def list_passenger_bookings(self, passenger_uid: str) -> List[BusBookingRecord]:
        ...

    def list_driver_bookings(self, driver_uid: str) -> List[BusBookingRecord]:
        ...

    def seed_demonstration_routes(self) -> List[BusServiceRecord]:
        ...


class FirestoreBusRepository:
    """Cloud Firestore implementation for bus drivers, routes, and bookings."""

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

    def register_driver(
        self, uid: str, phone: str, payload: DriverProfileCreate
    ) -> DriverProfileRecord:
        db = self._get_client()
        now_iso = datetime.now(timezone.utc).isoformat()
        record = DriverProfileRecord(
            driver_id=uid,
            user_id=uid,
            full_name=payload.full_name.strip(),
            license_number=payload.license_number.strip(),
            vehicle_number=payload.vehicle_number.strip().upper(),
            contact_phone=(payload.contact_phone or phone).strip(),
            created_at=now_iso,
        )
        db.collection("bus_drivers").document(uid).set(record.model_dump())
        logger.info("Registered bus driver uid=%s", uid)
        return record

    def get_driver_by_uid(self, uid: str) -> Optional[DriverProfileRecord]:
        db = self._get_client()
        snap = db.collection("bus_drivers").document(uid).get()
        if not snap.exists:
            return None
        return DriverProfileRecord(**(snap.to_dict() or {}))

    def create_service(
        self, driver: DriverProfileRecord, payload: BusServiceCreate, is_demonstration: bool = False
    ) -> BusServiceRecord:
        db = self._get_client()
        svc_id = str(uuid.uuid4())
        now_iso = datetime.now(timezone.utc).isoformat()
        record = BusServiceRecord(
            id=svc_id,
            driver_id=driver.driver_id,
            driver_name=driver.full_name,
            bus_name=payload.bus_name.strip(),
            bus_number=payload.bus_number.strip().upper(),
            source=payload.source,
            destination=payload.destination,
            departure_time=payload.departure_time.strip(),
            total_seats=payload.total_seats,
            available_seats=payload.total_seats,
            fare_inr=payload.fare_inr,
            active=True,
            is_demonstration=is_demonstration,
            created_at=now_iso,
        )
        db.collection("bus_services").document(svc_id).set(record.model_dump())
        return record

    def update_service(
        self, driver_uid: str, service_id: str, payload: BusServiceUpdate
    ) -> Optional[BusServiceRecord]:
        db = self._get_client()
        doc_ref = db.collection("bus_services").document(service_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("driver_id") != driver_uid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Only the owning driver can update this bus service.",
            )
        updates = {}
        if payload.available_seats is not None:
            updates["available_seats"] = min(payload.available_seats, int(data.get("total_seats", 100)))
        if payload.active is not None:
            updates["active"] = payload.active
        if payload.departure_time is not None:
            updates["departure_time"] = payload.departure_time.strip()
        if updates:
            doc_ref.update(updates)
            data.update(updates)
        return BusServiceRecord(**data)

    def list_driver_services(self, driver_uid: str) -> List[BusServiceRecord]:
        db = self._get_client()
        docs = db.collection("bus_services").where("driver_id", "==", driver_uid).stream()
        return [BusServiceRecord(**(d.to_dict() or {})) for d in docs]

    def search_services(self, source: str = "", destination: str = "") -> List[BusServiceRecord]:
        db = self._get_client()
        docs = db.collection("bus_services").where("active", "==", True).stream()
        src_q = source.strip().lower()
        dst_q = destination.strip().lower()
        results: List[BusServiceRecord] = []
        for doc in docs:
            svc = BusServiceRecord(**(doc.to_dict() or {}))
            if src_q and src_q not in svc.source.lower():
                continue
            if dst_q and dst_q not in svc.destination.lower():
                continue
            results.append(svc)
        return results

    def create_booking(
        self,
        passenger_uid: str,
        passenger_name: str,
        passenger_phone: str,
        payload: BusBookingCreate,
    ) -> BusBookingRecord:
        db = self._get_client()
        svc_ref = db.collection("bus_services").document(payload.service_id)
        snap = svc_ref.get()
        if not snap.exists:
            raise HTTPException(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Bus service not found.",
            )

        svc = BusServiceRecord(**(snap.to_dict() or {}))
        if not svc.active:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail="This bus service is currently inactive.",
            )
        if svc.available_seats < payload.seats_requested:
            raise HTTPException(
                status_code=status.HTTP_409_CONFLICT,
                detail=f"Only {svc.available_seats} seat(s) available on {svc.bus_name}.",
            )

        new_seats = svc.available_seats - payload.seats_requested
        svc_ref.update({"available_seats": new_seats})

        booking_id = str(uuid.uuid4())
        booking_code = f"TRN-{booking_id[:6].upper()}"
        total_fare = round(svc.fare_inr * payload.seats_requested, 2)
        demo_note = " (Demonstration Route)" if svc.is_demonstration else ""
        spoken = (
            f"Bus booking confirmed{demo_note}. Code {booking_code}. "
            f"{svc.bus_name} from {svc.source} to {svc.destination} departing at {svc.departure_time}, "
            f"{payload.seats_requested} seat(s), total fare {total_fare} rupees."
        )
        record = BusBookingRecord(
            id=booking_id,
            booking_code=booking_code,
            service_id=svc.id,
            passenger_user_id=passenger_uid,
            passenger_name=(payload.passenger_name or passenger_name).strip(),
            passenger_phone=passenger_phone,
            driver_id=svc.driver_id,
            bus_name=svc.bus_name,
            bus_number=svc.bus_number,
            source=svc.source,
            destination=svc.destination,
            departure_time=svc.departure_time,
            seats_booked=payload.seats_requested,
            total_fare_inr=total_fare,
            status="confirmed",
            is_demonstration=svc.is_demonstration,
            spoken_confirmation=spoken,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        db.collection("bus_bookings").document(booking_id).set(record.model_dump())
        return record

    def cancel_booking(self, passenger_uid: str, booking_id: str) -> Optional[BusBookingRecord]:
        db = self._get_client()
        doc_ref = db.collection("bus_bookings").document(booking_id)
        snap = doc_ref.get()
        if not snap.exists:
            return None
        data = snap.to_dict() or {}
        if data.get("passenger_user_id") != passenger_uid:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="You can only cancel your own bus bookings.",
            )
        if data.get("status") == "cancelled":
            return BusBookingRecord(**data)

        doc_ref.update({"status": "cancelled"})
        svc_ref = db.collection("bus_services").document(str(data.get("service_id")))
        svc_snap = svc_ref.get()
        if svc_snap.exists:
            svc_data = svc_snap.to_dict() or {}
            restored = min(
                int(svc_data.get("total_seats", 100)),
                int(svc_data.get("available_seats", 0)) + int(data.get("seats_booked", 1)),
            )
            svc_ref.update({"available_seats": restored})

        data["status"] = "cancelled"
        data["spoken_confirmation"] = f"Booking {data.get('booking_code')} has been cancelled."
        return BusBookingRecord(**data)

    def list_passenger_bookings(self, passenger_uid: str) -> List[BusBookingRecord]:
        db = self._get_client()
        docs = db.collection("bus_bookings").where("passenger_user_id", "==", passenger_uid).stream()
        return [BusBookingRecord(**(d.to_dict() or {})) for d in docs]

    def list_driver_bookings(self, driver_uid: str) -> List[BusBookingRecord]:
        db = self._get_client()
        docs = db.collection("bus_bookings").where("driver_id", "==", driver_uid).stream()
        return [BusBookingRecord(**(d.to_dict() or {})) for d in docs]

    def seed_demonstration_routes(self) -> List[BusServiceRecord]:
        demo_driver = DriverProfileRecord(
            driver_id="demo-driver-coastal",
            user_id="demo-driver-coastal",
            full_name="Coastal Transit Demo",
            license_number="DEMO-KA-19",
            vehicle_number="KA-19-DEMO-01",
            contact_phone="+910000000000",
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        existing = self.list_driver_services(demo_driver.driver_id)
        if existing:
            return existing

        routes = [
            BusServiceCreate(
                bus_name="Coastal Express (Demo)",
                bus_number="KA-19-D-101",
                source="Mangalore",
                destination="Udupi",
                departure_time="08:30 AM",
                total_seats=32,
                fare_inr=120.0,
            ),
            BusServiceCreate(
                bus_name="Karavali Shuttle (Demo)",
                bus_number="KA-19-D-204",
                source="Mangalore",
                destination="Udupi",
                departure_time="11:15 AM",
                total_seats=28,
                fare_inr=140.0,
            ),
        ]
        return [self.create_service(demo_driver, r, is_demonstration=True) for r in routes]


def get_bus_repository(settings: Settings = Depends(get_settings)) -> BusRepository:
    """FastAPI dependency returning Firestore bus repository."""
    return FirestoreBusRepository(settings)
