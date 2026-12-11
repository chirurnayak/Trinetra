"""Healthcare API routes: medicine scan, prescription reader, reminders, and appointments."""

from typing import List, Optional
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status

from app.ai.ocr_service import extract_text_cloud_vision
from app.authentication.firebase_auth import AuthenticatedUser, get_current_authenticated_user
from app.config import Settings, get_settings
from app.database.healthcare_repository import HealthcareRepository, get_healthcare_repository
from app.models.healthcare import (
    AppointmentRequestCreate,
    AppointmentRequestRecord,
    FacilitySearchResponse,
    MedicineIdentificationResponse,
    MedicineReminder,
    PrescriptionReadResponse,
    PrescriptionRecord,
    PrescriptionSaveRequest,
    ReminderCreateRequest,
)
from app.routes.vision import _read_validated_image
from app.services.healthcare_service import (
    build_prescription_read_response,
    identify_medicine_against_prescriptions,
    normalize_reminder_time_to_hhmm,
    search_healthcare_facilities,
)

router = APIRouter(prefix="/healthcare", tags=["healthcare"])


@router.post("/medicine/identify", response_model=MedicineIdentificationResponse)
async def identify_medicine_packaging(
    image: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
    settings: Settings = Depends(get_settings),
) -> MedicineIdentificationResponse:
    """Extract packaging label via Cloud Vision OCR and compare with saved prescriptions."""
    image_bytes = await _read_validated_image(image)
    ocr = await extract_text_cloud_vision(image_bytes, settings)
    saved_prescriptions = repo.list_prescriptions(current_user.uid)
    return identify_medicine_against_prescriptions(ocr.extracted_text, saved_prescriptions)


@router.post("/prescriptions/read", response_model=PrescriptionReadResponse)
async def read_prescription_image(
    image: UploadFile = File(...),
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    settings: Settings = Depends(get_settings),
) -> PrescriptionReadResponse:
    """Extract printed/handwritten text from a prescription and advise verification."""
    _ = current_user
    image_bytes = await _read_validated_image(image)
    ocr = await extract_text_cloud_vision(image_bytes, settings)
    return build_prescription_read_response(ocr.extracted_text)


@router.get("/prescriptions", response_model=List[PrescriptionRecord])
async def list_prescriptions(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> List[PrescriptionRecord]:
    """List saved prescriptions for the authenticated user."""
    return repo.list_prescriptions(current_user.uid)


@router.post(
    "/prescriptions",
    response_model=PrescriptionRecord,
    status_code=status.HTTP_201_CREATED,
)
async def save_prescription(
    payload: PrescriptionSaveRequest,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> PrescriptionRecord:
    """Save a confirmed prescription record to Firestore."""
    return repo.save_prescription(current_user.uid, payload)


@router.get("/reminders", response_model=List[MedicineReminder])
async def list_reminders(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> List[MedicineReminder]:
    """List medicine reminders for the authenticated user."""
    return repo.list_reminders(current_user.uid)


@router.post(
    "/reminders",
    response_model=MedicineReminder,
    status_code=status.HTTP_201_CREATED,
)
async def create_reminder(
    payload: ReminderCreateRequest,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> MedicineReminder:
    """Create and persist a medicine reminder after user confirmation."""
    normalized_hhmm = normalize_reminder_time_to_hhmm(payload.reminder_time)
    return repo.create_reminder(current_user.uid, payload, normalized_hhmm)


@router.delete("/reminders/{reminder_id}")
async def delete_reminder(
    reminder_id: str,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> dict:
    """Delete a medicine reminder owned by the authenticated user."""
    deleted = repo.delete_reminder(current_user.uid, reminder_id)
    if not deleted:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="Medicine reminder not found.",
        )
    return {"deleted": True, "reminder_id": reminder_id}


@router.get("/facilities", response_model=FacilitySearchResponse)
async def search_facilities(
    query: str = Query(default="hospital clinic", max_length=150),
    lat: Optional[float] = Query(default=None),
    lng: Optional[float] = Query(default=None),
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    settings: Settings = Depends(get_settings),
) -> FacilitySearchResponse:
    """Search hospitals and clinics using Google Places API."""
    _ = current_user
    return await search_healthcare_facilities(query=query, lat=lat, lng=lng, settings=settings)


@router.get("/appointments", response_model=List[AppointmentRequestRecord])
async def list_appointment_requests(
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> List[AppointmentRequestRecord]:
    """List saved healthcare appointment requests."""
    return repo.list_appointment_requests(current_user.uid)


@router.post(
    "/appointments",
    response_model=AppointmentRequestRecord,
    status_code=status.HTTP_201_CREATED,
)
async def request_appointment(
    payload: AppointmentRequestCreate,
    current_user: AuthenticatedUser = Depends(get_current_authenticated_user),
    repo: HealthcareRepository = Depends(get_healthcare_repository),
) -> AppointmentRequestRecord:
    """Record a voice-confirmed appointment request as pending provider confirmation."""
    return repo.create_appointment_request(current_user.uid, payload)
