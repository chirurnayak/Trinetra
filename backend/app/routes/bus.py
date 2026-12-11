"""Passenger and Driver Bus Booking API routes."""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.database.bus_repository import BusRepository, get_bus_repository
from app.database.user_repository import UserRepository, get_user_repository
from app.models.bus import (
    BusBookingCreate,
    BusBookingRecord,
    BusServiceCreate,
    BusServiceRecord,
    BusServiceUpdate,
    DriverProfileCreate,
    DriverProfileRecord,
)

router = APIRouter(prefix="/bus", tags=["bus_booking"])


@router.post("/driver/register", response_model=DriverProfileRecord, status_code=status.HTTP_201_CREATED)
async def register_driver(
    payload: DriverProfileCreate,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> DriverProfileRecord:
    """Register the authenticated user as a bus driver."""
    return repo.register_driver(current_user.uid, current_user.phone_number, payload)


@router.get("/driver/me", response_model=DriverProfileRecord)
async def get_driver_profile(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> DriverProfileRecord:
    """Retrieve the authenticated user's driver profile if registered."""
    driver = repo.get_driver_by_uid(current_user.uid)
    if driver is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Driver profile not found. Complete driver registration first.",
        )
    return driver


@router.get("/driver/services", response_model=List[BusServiceRecord])
async def list_my_driver_services(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> List[BusServiceRecord]:
    """List bus routes managed by the authenticated driver."""
    return repo.list_driver_services(current_user.uid)


@router.get("/driver/bookings", response_model=List[BusBookingRecord])
async def list_my_driver_bookings(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> List[BusBookingRecord]:
    """List passenger bookings for buses operated by the authenticated driver."""
    return repo.list_driver_bookings(current_user.uid)


@router.post("/services", response_model=BusServiceRecord, status_code=status.HTTP_201_CREATED)
async def create_bus_service(
    payload: BusServiceCreate,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> BusServiceRecord:
    """Publish a new bus service (requires registered driver)."""
    driver = repo.get_driver_by_uid(current_user.uid)
    if driver is None:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Driver registration is required before adding bus services.",
        )
    return repo.create_service(driver, payload, is_demonstration=False)


@router.patch("/services/{service_id}", response_model=BusServiceRecord)
async def update_bus_service(
    service_id: str,
    payload: BusServiceUpdate,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> BusServiceRecord:
    """Update seat availability or active status on a driver's bus service."""
    updated = repo.update_service(current_user.uid, service_id, payload)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bus service not found.",
        )
    return updated


@router.get("/services", response_model=List[BusServiceRecord])
async def search_bus_services(
    source: str = Query(default="", max_length=100),
    destination: str = Query(default="", max_length=100),
    repo: BusRepository = Depends(get_bus_repository),
) -> List[BusServiceRecord]:
    """Search active bus services by source and destination."""
    return repo.search_services(source=source, destination=destination)


@router.post("/bookings", response_model=BusBookingRecord, status_code=status.HTTP_201_CREATED)
async def book_bus(
    payload: BusBookingCreate,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    user_repo: UserRepository = Depends(get_user_repository),
    repo: BusRepository = Depends(get_bus_repository),
) -> BusBookingRecord:
    """Confirm and create a passenger bus booking after verifying seat availability."""
    profile = user_repo.get_user_by_uid(current_user.uid)
    passenger_name = profile.full_name if profile else "Trinetra Passenger"
    return repo.create_booking(
        passenger_uid=current_user.uid,
        passenger_name=passenger_name,
        passenger_phone=current_user.phone_number,
        payload=payload,
    )


@router.get("/bookings", response_model=List[BusBookingRecord])
async def list_my_bookings(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> List[BusBookingRecord]:
    """List bookings made by the authenticated passenger."""
    return repo.list_passenger_bookings(current_user.uid)


@router.post("/bookings/{booking_id}/cancel", response_model=BusBookingRecord)
async def cancel_bus_booking(
    booking_id: str,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> BusBookingRecord:
    """Cancel a passenger bus booking and restore seat availability."""
    cancelled = repo.cancel_booking(current_user.uid, booking_id)
    if cancelled is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Bus booking not found.",
        )
    return cancelled


@router.post("/demo/seed", response_model=List[BusServiceRecord])
async def seed_demo_bus_routes(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: BusRepository = Depends(get_bus_repository),
) -> List[BusServiceRecord]:
    """Explicitly seed clearly-labelled demonstration routes for prototype testing."""
    _ = current_user
    return repo.seed_demonstration_routes()
