"""Pydantic schemas for Trinetra Healthcare module."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

PrescriptionMatchStatus = Literal[
    "matched",
    "uncertain_match",
    "not_in_saved_prescriptions",
    "no_saved_prescriptions",
]

ReminderFrequency = Literal["daily", "twice_daily", "weekly", "once"]


class PrescriptionItem(BaseModel):
    """Single medicine line extracted from or saved in a prescription."""

    medicine_name: str = Field(..., min_length=2, max_length=120)
    dosage_instruction: str = Field(default="", max_length=240)
    uncertain: bool = False


class PrescriptionSaveRequest(BaseModel):
    """Request to save a reviewed prescription for the authenticated user."""

    prescribed_by: Optional[str] = Field(default=None, max_length=120)
    raw_text: str = Field(..., min_length=1, max_length=5000)
    medicines: List[PrescriptionItem] = Field(default_factory=list)


class PrescriptionRecord(BaseModel):
    """Persisted prescription document."""

    id: str
    user_id: str
    prescribed_by: Optional[str] = None
    raw_text: str
    medicines: List[PrescriptionItem] = Field(default_factory=list)
    created_at: str


class PrescriptionReadResponse(BaseModel):
    """Response from reading a prescription image via OCR and structured parsing."""

    raw_text: str
    medicines: List[PrescriptionItem] = Field(default_factory=list)
    has_uncertain_sections: bool = False
    spoken_summary: str
    verification_warning: str = (
        "Handwritten or unclear dosage instructions must be verified with your doctor or pharmacist."
    )


class MedicineIdentificationResponse(BaseModel):
    """Response from scanning medicine packaging and comparing with saved prescriptions."""

    raw_text: str
    detected_medicine_name: Optional[str] = None
    packaging_details: str = ""
    prescription_match_status: PrescriptionMatchStatus
    matched_medicine: Optional[PrescriptionItem] = None
    spoken_summary: str
    safety_notice: str = (
        "Trinetra reads packaging labels only and never prescribes medication or recommends dosage changes."
    )


class ReminderCreateRequest(BaseModel):
    """Payload to create a medicine reminder."""

    medicine_name: str = Field(..., min_length=1, max_length=120)
    reminder_time: str = Field(..., min_length=3, max_length=20, description="Time such as 09:00 or 9:00 AM")
    frequency: ReminderFrequency = "daily"
    start_date: str = Field(..., min_length=8, max_length=20, description="YYYY-MM-DD")
    end_date: Optional[str] = Field(default=None, max_length=20, description="Optional YYYY-MM-DD")


class MedicineReminder(BaseModel):
    """Persisted medicine reminder."""

    id: str
    user_id: str
    medicine_name: str
    reminder_time: str
    normalized_hhmm: str
    frequency: ReminderFrequency
    start_date: str
    end_date: Optional[str] = None
    created_at: str
    active: bool = True


class HealthcareFacility(BaseModel):
    """Hospital or clinic returned from Google Places."""

    place_id: str
    name: str
    address: str
    open_now: Optional[bool] = None
    rating: Optional[float] = None


class FacilitySearchResponse(BaseModel):
    """Response for hospital and clinic lookup."""

    facilities: List[HealthcareFacility] = Field(default_factory=list)
    spoken_summary: str


class AppointmentRequestCreate(BaseModel):
    """Voice-confirmed appointment request payload."""

    facility_name: str = Field(..., min_length=2, max_length=160)
    facility_address: Optional[str] = Field(default=None, max_length=300)
    preferred_date: str = Field(..., min_length=4, max_length=40)
    preferred_time: str = Field(..., min_length=2, max_length=40)
    notes: Optional[str] = Field(default=None, max_length=400)


class AppointmentRequestRecord(BaseModel):
    """Recorded appointment request (honestly marked pending provider confirmation)."""

    id: str
    user_id: str
    facility_name: str
    facility_address: Optional[str] = None
    preferred_date: str
    preferred_time: str
    notes: Optional[str] = None
    status: Literal["requested_pending_provider_confirmation"] = (
        "requested_pending_provider_confirmation"
    )
    provider_confirmed: bool = False
    spoken_confirmation: str
    created_at: str
