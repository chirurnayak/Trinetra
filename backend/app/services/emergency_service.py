"""Emergency SOS dispatch service with strict delivery verification."""

import logging
import uuid
from datetime import datetime, timezone
from typing import List, Optional
import httpx

from app.config import Settings
from app.models.auth import EmergencyContact, UserProfileResponse
from app.models.emergency import (
    ContactDispatchResult,
    EmergencySosRecord,
    EmergencySosRequest,
)

logger = logging.getLogger(__name__)


def build_osm_location_link(lat: float, lng: float) -> str:
    """Return shareable OpenStreetMap GPS coordinate URL (no Google Maps key required)."""
    return f"https://www.openstreetmap.org/?mlat={lat:.6f}&mlon={lng:.6f}#map=17/{lat:.6f}/{lng:.6f}"


async def _send_twilio_sms(
    to_number: str,
    body: str,
    settings: Settings,
) -> tuple[bool, str]:
    """Attempt real SMS delivery via Twilio REST API and return (confirmed, detail)."""
    url = f"https://api.twilio.com/2010-04-01/Accounts/{settings.twilio_account_sid}/Messages.json"
    try:
        async with httpx.AsyncClient(timeout=10.0) as client:
            resp = await client.post(
                url,
                auth=(settings.twilio_account_sid, settings.twilio_auth_token),
                data={
                    "From": settings.twilio_from_number,
                    "To": to_number,
                    "Body": body,
                },
            )
        if resp.status_code in (200, 201):
            sid = (resp.json() or {}).get("sid", "confirmed")
            return True, f"Twilio SMS accepted (SID: {sid})."
        return False, f"Twilio returned HTTP {resp.status_code}."
    except httpx.RequestError as exc:
        logger.error("Twilio SMS network failure: %s", exc)
        return False, "Network error reaching SMS gateway."


async def dispatch_emergency_sos(
    uid: str,
    user_phone: str,
    profile: Optional[UserProfileResponse],
    payload: EmergencySosRequest,
    settings: Settings,
) -> EmergencySosRecord:
    """Build SOS alert, attempt configured dispatches, and report honest delivery status."""
    user_name = profile.full_name if profile else "Trinetra User"
    contacts: List[EmergencyContact] = profile.emergency_contacts if profile else []

    location_url: Optional[str] = None
    location_text = "GPS location unavailable."
    now_iso = datetime.now(timezone.utc).isoformat()
    if payload.coordinates is not None:
        location_url = build_osm_location_link(
            payload.coordinates.latitude, payload.coordinates.longitude
        )
        location_text = (
            f"GPS ({payload.coordinates.latitude:.6f}, {payload.coordinates.longitude:.6f}) "
            f"{location_url}"
        )

    sms_body = (
        f"TRINETRA EMERGENCY SOS from {user_name} ({user_phone}). "
        f"{location_text}"
    )
    if payload.note:
        sms_body += f" Note: {payload.note}"

    dispatch_results: List[ContactDispatchResult] = []
    any_confirmed = False

    if not contacts:
        logger.warning("SOS triggered by uid=%s with no registered emergency contacts.", uid)
    elif settings.twilio_configured:
        for contact in contacts:
            confirmed, detail = await _send_twilio_sms(
                to_number=contact.phone_number,
                body=sms_body,
                settings=settings,
            )
            if confirmed:
                any_confirmed = True
            dispatch_results.append(
                ContactDispatchResult(
                    contact_name=contact.name,
                    phone_number=contact.phone_number,
                    channel="twilio_sms",
                    delivery_confirmed=confirmed,
                    detail=detail,
                )
            )
    else:
        for contact in contacts:
            dispatch_results.append(
                ContactDispatchResult(
                    contact_name=contact.name,
                    phone_number=contact.phone_number,
                    channel="none_configured",
                    delivery_confirmed=False,
                    detail="SMS gateway is not configured on the server. Use device SMS or Call button.",
                )
            )

    hotline = settings.emergency_hotline_number.strip() or "112"

    if any_confirmed:
        status_val = "active_delivered"
        spoken_result = (
            f"Emergency SOS alert sent and confirmed for your registered contacts. "
            f"{'Your live GPS location was included. ' if location_url else 'GPS location was unavailable. '}"
            f"You can also call emergency services at {hotline}."
        )
    elif not contacts:
        status_val = "active_unconfirmed_delivery"
        spoken_result = (
            f"Emergency alert recorded, but you have no emergency contacts saved yet, so no contact message was delivered. "
            f"Please use the Call Emergency Services button for {hotline}."
        )
    else:
        status_val = "active_unconfirmed_delivery"
        spoken_result = (
            f"Emergency alert recorded with your {'live GPS location' if location_url else 'request'}, "
            f"but automatic message delivery to your contacts could not be confirmed because no SMS gateway is configured. "
            f"Please use the Call Emergency Services button for {hotline} or tap Send Device SMS now."
        )

    return EmergencySosRecord(
        id=str(uuid.uuid4()),
        user_id=uid,
        user_name=user_name,
        user_phone=user_phone,
        coordinates=payload.coordinates,
        location_url=location_url,
        last_location_updated_at=now_iso if payload.coordinates else None,
        dispatch_results=dispatch_results,
        delivery_confirmed=any_confirmed,
        status=status_val,
        emergency_service_number=hotline,
        spoken_result=spoken_result,
        created_at=now_iso,
    )
