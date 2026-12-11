"""Pydantic schemas for Trinetra Passenger & Driver Bus Booking."""

from typing import Literal, Optional
from pydantic import BaseModel, Field, field_validator


class DriverProfileCreate(BaseModel):
    """Driver onboarding registration payload."""

    full_name: str = Field(..., min_length=2, max_length=120)
    license_number: str = Field(..., min_length=4, max_length=40)
    vehicle_number: str = Field(..., min_length=4, max_length=30)
    contact_phone: Optional[str] = Field(default=None, max_length=25)


class DriverProfileRecord(BaseModel):
    """Persisted bus driver profile."""

    driver_id: str
    user_id: str
    full_name: str
    license_number: str
    vehicle_number: str
    contact_phone: str
    created_at: str


class BusServiceCreate(BaseModel):
    """Bus route & schedule creation payload for registered drivers."""

    bus_name: str = Field(..., min_length=2, max_length=120)
    bus_number: str = Field(..., min_length=2, max_length=40)
    source: str = Field(..., min_length=2, max_length=100)
    destination: str = Field(..., min_length=2, max_length=100)
    departure_time: str = Field(..., min_length=3, max_length=30)
    total_seats: int = Field(..., ge=1, le=100)
    fare_inr: float = Field(..., ge=0.0, le=50000.0)

    @field_validator("source", "destination")
    @classmethod
    def clean_city(cls, value: str) -> str:
        return " ".join(value.strip().split())


class BusServiceUpdate(BaseModel):
    """Availability or schedule update from a driver."""

    available_seats: Optional[int] = Field(default=None, ge=0, le=100)
    active: Optional[bool] = None
    departure_time: Optional[str] = Field(default=None, min_length=3, max_length=30)


class BusServiceRecord(BaseModel):
    """Published bus service record."""

    id: str
    driver_id: str
    driver_name: str
    bus_name: str
    bus_number: str
    source: str
    destination: str
    departure_time: str
    total_seats: int
    available_seats: int
    fare_inr: float
    active: bool = True
    is_demonstration: bool = False
    created_at: str


class BusBookingCreate(BaseModel):
    """Passenger bus booking payload after confirmation."""

    service_id: str = Field(..., min_length=1, max_length=100)
    passenger_name: Optional[str] = Field(default=None, max_length=120)
    seats_requested: int = Field(default=1, ge=1, le=6)


class BusBookingRecord(BaseModel):
    """Confirmed or cancelled passenger bus booking."""

    id: str
    booking_code: str
    service_id: str
    passenger_user_id: str
    passenger_name: str
    passenger_phone: str
    driver_id: str
    bus_name: str
    bus_number: str
    source: str
    destination: str
    departure_time: str
    seats_booked: int
    total_fare_inr: float
    status: Literal["confirmed", "cancelled"] = "confirmed"
    is_demonstration: bool = False
    spoken_confirmation: str
    created_at: str
