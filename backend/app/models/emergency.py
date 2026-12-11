"""Pydantic schemas for Trinetra Emergency SOS module."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field


class GeoCoordinates(BaseModel):
    """Device geolocation snapshot."""

    latitude: float = Field(..., ge=-90.0, le=90.0)
    longitude: float = Field(..., ge=-180.0, le=180.0)
    accuracy_meters: Optional[float] = Field(default=None, ge=0.0)


class EmergencySosRequest(BaseModel):
    """Payload submitted after strict confirmation and countdown."""

    coordinates: Optional[GeoCoordinates] = None
    trigger_source: Literal["voice", "button"] = "voice"
    note: Optional[str] = Field(default=None, max_length=300)


class ContactDispatchResult(BaseModel):
    """Delivery outcome for a single emergency contact."""

    contact_name: str
    phone_number: str
    channel: Literal["twilio_sms", "none_configured"]
    delivery_confirmed: bool
    detail: str


class EmergencySosRecord(BaseModel):
    """Persisted SOS incident record with honest delivery status."""

    id: str
    user_id: str
    user_name: str
    user_phone: str
    coordinates: Optional[GeoCoordinates] = None
    location_url: Optional[str] = None
    last_location_updated_at: Optional[str] = None
    dispatch_results: List[ContactDispatchResult] = Field(default_factory=list)
    delivery_confirmed: bool
    status: Literal[
        "active_delivered",
        "active_unconfirmed_delivery",
        "cancelled_by_user",
    ]
    emergency_service_number: str
    spoken_result: str
    created_at: str
    cancelled_at: Optional[str] = None


class EmergencyCapabilitiesResponse(BaseModel):
    """Reports configured SOS delivery channels."""

    sms_gateway_configured: bool
    fcm_configured: bool
    emergency_service_number: str
