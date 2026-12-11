"""Emergency SOS API routes."""

from typing import List
from fastapi import APIRouter, Depends, HTTPException, status

from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.config import Settings, get_settings
from app.database.emergency_repository import EmergencyRepository, get_emergency_repository
from app.database.user_repository import UserRepository, get_user_repository
from app.models.emergency import (
    EmergencyCapabilitiesResponse,
    EmergencySosRecord,
    EmergencySosRequest,
    GeoCoordinates,
)
from app.services.emergency_service import build_osm_location_link, dispatch_emergency_sos

router = APIRouter(prefix="/emergency", tags=["emergency"])


@router.get("/capabilities", response_model=EmergencyCapabilitiesResponse)
async def emergency_capabilities(
    settings: Settings = Depends(get_settings),
) -> EmergencyCapabilitiesResponse:
    """Report available emergency dispatch channels."""
    return EmergencyCapabilitiesResponse(
        sms_gateway_configured=settings.twilio_configured,
        fcm_configured=bool(settings.fcm_server_key.strip()),
        emergency_service_number=settings.emergency_hotline_number.strip() or "112",
    )


@router.post(
    "/sos",
    response_model=EmergencySosRecord,
    status_code=status.HTTP_201_CREATED,
)
async def trigger_emergency_sos(
    payload: EmergencySosRequest,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    user_repo: UserRepository = Depends(get_user_repository),
    emergency_repo: EmergencyRepository = Depends(get_emergency_repository),
    settings: Settings = Depends(get_settings),
) -> EmergencySosRecord:
    """Record and dispatch a voice-confirmed Emergency SOS alert."""
    profile = user_repo.get_user_by_uid(current_user.uid)
    record = await dispatch_emergency_sos(
        uid=current_user.uid,
        user_phone=current_user.phone_number,
        profile=profile,
        payload=payload,
        settings=settings,
    )
    return emergency_repo.save_alert(current_user.uid, record)


@router.post("/sos/{alert_id}/cancel", response_model=EmergencySosRecord)
async def cancel_emergency_sos(
    alert_id: str,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    emergency_repo: EmergencyRepository = Depends(get_emergency_repository),
) -> EmergencySosRecord:
    """Allow user to mark a triggered SOS alert as cancelled / false alarm."""
    updated = emergency_repo.cancel_alert(current_user.uid, alert_id)
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Emergency alert not found.",
        )
    return updated


@router.post("/sos/{alert_id}/location", response_model=EmergencySosRecord)
async def update_emergency_live_location(
    alert_id: str,
    coordinates: GeoCoordinates,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    emergency_repo: EmergencyRepository = Depends(get_emergency_repository),
) -> EmergencySosRecord:
    """Update live GPS coordinates on an active Emergency SOS alert."""
    location_url = build_osm_location_link(coordinates.latitude, coordinates.longitude)
    updated = emergency_repo.update_alert_location(
        uid=current_user.uid,
        alert_id=alert_id,
        coordinates=coordinates,
        location_url=location_url,
    )
    if updated is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Emergency alert not found.",
        )
    return updated


@router.get("/history", response_model=List[EmergencySosRecord])
async def list_emergency_history(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    emergency_repo: EmergencyRepository = Depends(get_emergency_repository),
) -> List[EmergencySosRecord]:
    """List past Emergency SOS alerts for the authenticated user."""
    return emergency_repo.list_alerts(current_user.uid)
