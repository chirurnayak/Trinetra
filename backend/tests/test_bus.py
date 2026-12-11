"""Phase 8 tests for Passenger & Driver Bus Booking endpoints."""

from datetime import datetime, timezone
from typing import Dict, List, Optional
import uuid
from fastapi import HTTPException, status
from fastapi.testclient import TestClient

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.database.bus_repository import get_bus_repository
from app.database.user_repository import get_user_repository
from app.main import app
from app.models.auth import UserProfileResponse
from app.models.bus import (
    BusBookingCreate,
    BusBookingRecord,
    BusServiceCreate,
    BusServiceRecord,
    BusServiceUpdate,
    DriverProfileCreate,
    DriverProfileRecord,
)


class InMemoryTestBusRepository:
    def __init__(self) -> None:
        self.drivers: Dict[str, DriverProfileRecord] = {}
        self.services: Dict[str, BusServiceRecord] = {}
        self.bookings: Dict[str, BusBookingRecord] = {}

    def register_driver(
        self, uid: str, phone: str, payload: DriverProfileCreate
    ) -> DriverProfileRecord:
        drv = DriverProfileRecord(
            driver_id=uid,
            user_id=uid,
            full_name=payload.full_name,
            license_number=payload.license_number,
            vehicle_number=payload.vehicle_number.upper(),
            contact_phone=payload.contact_phone or phone,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.drivers[uid] = drv
        return drv

    def get_driver_by_uid(self, uid: str) -> Optional[DriverProfileRecord]:
        return self.drivers.get(uid)

    def create_service(
        self, driver: DriverProfileRecord, payload: BusServiceCreate, is_demonstration: bool = False
    ) -> BusServiceRecord:
        svc_id = str(uuid.uuid4())
        svc = BusServiceRecord(
            id=svc_id,
            driver_id=driver.driver_id,
            driver_name=driver.full_name,
            bus_name=payload.bus_name,
            bus_number=payload.bus_number.upper(),
            source=payload.source,
            destination=payload.destination,
            departure_time=payload.departure_time,
            total_seats=payload.total_seats,
            available_seats=payload.total_seats,
            fare_inr=payload.fare_inr,
            active=True,
            is_demonstration=is_demonstration,
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.services[svc_id] = svc
        return svc

    def update_service(
        self, driver_uid: str, service_id: str, payload: BusServiceUpdate
    ) -> Optional[BusServiceRecord]:
        svc = self.services.get(service_id)
        if not svc:
            return None
        if svc.driver_id != driver_uid:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Forbidden")
        updated = svc.model_copy(
            update={
                "available_seats": payload.available_seats if payload.available_seats is not None else svc.available_seats,
                "active": payload.active if payload.active is not None else svc.active,
                "departure_time": payload.departure_time if payload.departure_time is not None else svc.departure_time,
            }
        )
        self.services[service_id] = updated
        return updated

    def list_driver_services(self, driver_uid: str) -> List[BusServiceRecord]:
        return [s for s in self.services.values() if s.driver_id == driver_uid]

    def search_services(self, source: str = "", destination: str = "") -> List[BusServiceRecord]:
        return [
            s
            for s in self.services.values()
            if s.active
            and (not source or source.lower() in s.source.lower())
            and (not destination or destination.lower() in s.destination.lower())
        ]

    def create_booking(
        self,
        passenger_uid: str,
        passenger_name: str,
        passenger_phone: str,
        payload: BusBookingCreate,
    ) -> BusBookingRecord:
        svc = self.services.get(payload.service_id)
        if not svc:
            raise HTTPException(status_code=404, detail="Bus service not found.")
        if svc.available_seats < payload.seats_requested:
            raise HTTPException(status_code=409, detail="Not enough seats.")
        self.services[svc.id] = svc.model_copy(
            update={"available_seats": svc.available_seats - payload.seats_requested}
        )
        bk_id = str(uuid.uuid4())
        bk = BusBookingRecord(
            id=bk_id,
            booking_code=f"TRN-{bk_id[:6].upper()}",
            service_id=svc.id,
            passenger_user_id=passenger_uid,
            passenger_name=payload.passenger_name or passenger_name,
            passenger_phone=passenger_phone,
            driver_id=svc.driver_id,
            bus_name=svc.bus_name,
            bus_number=svc.bus_number,
            source=svc.source,
            destination=svc.destination,
            departure_time=svc.departure_time,
            seats_booked=payload.seats_requested,
            total_fare_inr=round(svc.fare_inr * payload.seats_requested, 2),
            status="confirmed",
            is_demonstration=svc.is_demonstration,
            spoken_confirmation="Bus booking confirmed.",
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        self.bookings[bk_id] = bk
        return bk

    def cancel_booking(self, passenger_uid: str, booking_id: str) -> Optional[BusBookingRecord]:
        bk = self.bookings.get(booking_id)
        if not bk:
            return None
        if bk.passenger_user_id != passenger_uid:
            raise HTTPException(status_code=403, detail="Forbidden")
        svc = self.services[bk.service_id]
        self.services[svc.id] = svc.model_copy(
            update={"available_seats": svc.available_seats + bk.seats_booked}
        )
        cancelled = bk.model_copy(update={"status": "cancelled"})
        self.bookings[booking_id] = cancelled
        return cancelled

    def list_passenger_bookings(self, passenger_uid: str) -> List[BusBookingRecord]:
        return [b for b in self.bookings.values() if b.passenger_user_id == passenger_uid]

    def list_driver_bookings(self, driver_uid: str) -> List[BusBookingRecord]:
        return [b for b in self.bookings.values() if b.driver_id == driver_uid]

    def seed_demonstration_routes(self) -> List[BusServiceRecord]:
        drv = DriverProfileRecord(
            driver_id="demo-driver",
            user_id="demo-driver",
            full_name="Demo Transit",
            license_number="DEMO-1",
            vehicle_number="KA-19-D-01",
            contact_phone="+910000000000",
            created_at=datetime.now(timezone.utc).isoformat(),
        )
        svc = self.create_service(
            drv,
            BusServiceCreate(
                bus_name="Coastal Express (Demo)",
                bus_number="KA-19-D-101",
                source="Mangalore",
                destination="Udupi",
                departure_time="08:30 AM",
                total_seats=10,
                fare_inr=120.0,
            ),
            is_demonstration=True,
        )
        return [svc]


class StubUserRepo:
    def get_user_by_uid(self, uid: str) -> Optional[UserProfileResponse]:
        return UserProfileResponse(
            user_id=uid,
            full_name="Meera Passenger",
            phone_number="+919876543210",
            registration_timestamp="2026-12-11T10:00:00Z",
        )


def test_driver_and_passenger_bus_booking_workflow() -> None:
    bus_repo = InMemoryTestBusRepository()
    active_user = AuthenticatedUser(uid="driver-1", phone_number="+919811111111", claims={})

    app.dependency_overrides[get_current_authenticated_user] = lambda: active_user
    app.dependency_overrides[get_bus_repository] = lambda: bus_repo
    app.dependency_overrides[get_user_repository] = lambda: StubUserRepo()

    try:
        client = TestClient(app)

        # 1. Register Driver & Publish Route
        drv_resp = client.post(
            "/api/v1/bus/driver/register",
            json={
                "full_name": "Suresh Driver",
                "license_number": "KA19-2026-999",
                "vehicle_number": "KA-19-AB-1234",
            },
        )
        assert drv_resp.status_code == 201

        svc_resp = client.post(
            "/api/v1/bus/services",
            json={
                "bus_name": "Netravati Express",
                "bus_number": "KA-19-F-404",
                "source": "Mangalore",
                "destination": "Udupi",
                "departure_time": "09:00 AM",
                "total_seats": 3,
                "fare_inr": 150.0,
            },
        )
        assert svc_resp.status_code == 201
        service_id = svc_resp.json()["id"]

        # 2. Switch to Passenger & Search
        active_user = AuthenticatedUser(uid="passenger-1", phone_number="+919876543210", claims={})
        search_resp = client.get("/api/v1/bus/services?source=Mangalore&destination=Udupi")
        assert search_resp.status_code == 200
        assert len(search_resp.json()) == 1

        # 3. Book 2 seats -> 1 seat left
        bk_resp = client.post(
            "/api/v1/bus/bookings",
            json={"service_id": service_id, "seats_requested": 2},
        )
        assert bk_resp.status_code == 201
        booking_id = bk_resp.json()["id"]
        assert bk_resp.json()["total_fare_inr"] == 300.0

        # Trying to book 2 more seats fails with 409 conflict
        conflict_resp = client.post(
            "/api/v1/bus/bookings",
            json={"service_id": service_id, "seats_requested": 2},
        )
        assert conflict_resp.status_code == 409

        # 4. Cancel booking restores seats
        cancel_resp = client.post(f"/api/v1/bus/bookings/{booking_id}/cancel")
        assert cancel_resp.status_code == 200
        assert cancel_resp.json()["status"] == "cancelled"
        assert client.get("/api/v1/bus/services?source=Mangalore&destination=Udupi").json()[0]["available_seats"] == 3

        # 5. Demo seeding clearly tagged is_demonstration=True
        demo_resp = client.post("/api/v1/bus/demo/seed")
        assert demo_resp.status_code == 200
        assert demo_resp.json()[0]["is_demonstration"] is True
    finally:
        app.dependency_overrides.clear()
