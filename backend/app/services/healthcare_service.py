"""Healthcare business logic: medicine comparison, prescription parsing, reminders, and clinic search."""

from difflib import SequenceMatcher
import logging
import re
from typing import List, Optional, Tuple
import httpx
from fastapi import HTTPException, status

from app.config import Settings
from app.models.healthcare import (
    FacilitySearchResponse,
    HealthcareFacility,
    MedicineIdentificationResponse,
    PrescriptionItem,
    PrescriptionReadResponse,
    PrescriptionRecord,
)

logger = logging.getLogger(__name__)

PACKAGING_NOISE_PATTERNS = re.compile(
    r"^(?:mfg|exp|expiry|batch|lot|mrp|rs\.?|inr|keep out|store in|schedule|for external|warning|caution|manufactured|marketed)\b",
    re.IGNORECASE,
)
DOSAGE_HINT_REGEX = re.compile(
    r"\b(?:\d+\s*(?:mg|mcg|g|ml|iu)|tab(?:let)?s?|cap(?:sule)?s?|syrup|drops|once|twice|daily|od|bd|tds|hs|\d-\d-\d)\b",
    re.IGNORECASE,
)


def normalize_reminder_time_to_hhmm(raw: str) -> str:
    """Convert spoken or typed time (e.g., '9 AM', '21:30', '8:15 pm') to 24h HH:MM."""
    cleaned = re.sub(r"\s+", " ", raw.strip().upper())
    match = re.match(r"^(\d{1,2})(?::(\d{2}))?\s*(AM|PM)?$", cleaned)
    if not match:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"Unable to understand reminder time '{raw}'. Try formats like '9 AM' or '09:30'.",
        )
    hour = int(match.group(1))
    minute = int(match.group(2) or "0")
    meridiem = match.group(3)

    if minute < 0 or minute > 59:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Reminder minutes must be between 00 and 59.",
        )

    if meridiem:
        if hour < 1 or hour > 12:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="12-hour clock hours must be between 1 and 12.",
            )
        if meridiem == "AM":
            hour = 0 if hour == 12 else hour
        elif meridiem == "PM":
            hour = 12 if hour == 12 else hour + 12
    else:
        if hour < 0 or hour > 23:
            raise HTTPException(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="24-hour clock hours must be between 0 and 23.",
            )

    return f"{hour:02d}:{minute:02d}"


def _clean_medicine_token(line: str) -> str:
    # Strip leading numbering like "1)" or "Rx"
    cleaned = re.sub(r"^(?:\d+[.)]\s*|rx[:\s]*|tab\.?\s*|cap\.?\s*)", "", line, flags=re.IGNORECASE)
    # Take text before dosage delimiter if present
    cleaned = re.split(r"\s+(?:\d+\s*(?:mg|mcg|ml|iu)|once|twice|daily|\d-\d-\d)\b", cleaned, maxsplit=1, flags=re.IGNORECASE)[0]
    return re.sub(r"\s+", " ", cleaned).strip(" -:,.")


def parse_prescription_text(raw_text: str) -> Tuple[List[PrescriptionItem], bool]:
    """Parse OCR prescription text into medicine items and flag uncertain lines."""
    lines = [re.sub(r"\s+", " ", ln).strip() for ln in raw_text.splitlines() if ln.strip()]
    items: List[PrescriptionItem] = []
    has_uncertain = False

    for line in lines:
        if len(line) < 3:
            continue
        has_dosage = bool(DOSAGE_HINT_REGEX.search(line))
        looks_like_rx = bool(re.match(r"^(?:\d+[.)]|rx\b|tab\b|cap\b|syr\b)", line, re.IGNORECASE))
        if not (has_dosage or looks_like_rx):
            continue

        med_name = _clean_medicine_token(line)
        if len(med_name) < 2:
            med_name = line[:40]
            uncertain = True
        else:
            # Flag lines with unusual symbols or very short tokens as uncertain
            uncertain = bool(re.search(r"[?*_~]{1,}|[^\w\s.,:/()-]", line)) or len(med_name) < 3

        if uncertain:
            has_uncertain = True

        items.append(
            PrescriptionItem(
                medicine_name=med_name,
                dosage_instruction=line,
                uncertain=uncertain,
            )
        )

    if not items and lines:
        # Prescription had text but no clear dosage tokens; return uncertain single summary
        has_uncertain = True

    return items, has_uncertain


def build_prescription_read_response(raw_text: str) -> PrescriptionReadResponse:
    """Create accessible spoken summary of OCR prescription results."""
    items, has_uncertain = parse_prescription_text(raw_text)
    if not raw_text.strip():
        return PrescriptionReadResponse(
            raw_text="",
            medicines=[],
            has_uncertain_sections=True,
            spoken_summary=(
                "No readable text was extracted from this prescription. "
                "Please retake the photo in bright light or verify directly with your pharmacist."
            ),
        )

    if items:
        med_list = ", ".join(item.medicine_name for item in items[:5])
        uncertainty_note = (
            "Some handwritten or dosage sections appear uncertain. "
            if has_uncertain
            else ""
        )
        spoken = (
            f"Prescription text read. Possible medicines found: {med_list}. "
            f"{uncertainty_note}Please verify all dosage instructions with your doctor or pharmacist."
        )
    else:
        spoken = (
            f"Prescription text detected: {raw_text[:280]}. "
            "Medicine lines could not be separated with certainty. Please verify dosage instructions with your doctor or pharmacist."
        )

    return PrescriptionReadResponse(
        raw_text=raw_text,
        medicines=items,
        has_uncertain_sections=has_uncertain,
        spoken_summary=spoken,
    )


def _match_score(a: str, b: str) -> float:
    return SequenceMatcher(None, a.lower().strip(), b.lower().strip()).ratio()


def identify_medicine_against_prescriptions(
    raw_text: str,
    saved_prescriptions: List[PrescriptionRecord],
) -> MedicineIdentificationResponse:
    """Extract packaging medicine name and safely compare with saved prescriptions."""
    lines = [
        re.sub(r"\s+", " ", ln).strip()
        for ln in raw_text.splitlines()
        if ln.strip() and not PACKAGING_NOISE_PATTERNS.search(ln.strip())
    ]

    if not lines:
        return MedicineIdentificationResponse(
            raw_text=raw_text,
            detected_medicine_name=None,
            packaging_details="",
            prescription_match_status="no_saved_prescriptions" if not saved_prescriptions else "not_in_saved_prescriptions",
            spoken_summary=(
                "No clear medicine name could be read from this packaging. "
                "Please ask a pharmacist or caregiver to verify the label."
            ),
        )

    detected_name = _clean_medicine_token(lines[0]) or lines[0]
    packaging_details = " | ".join(lines[:4])

    all_saved_items: List[PrescriptionItem] = [
        item for rx in saved_prescriptions for item in rx.medicines
    ]

    if not all_saved_items:
        return MedicineIdentificationResponse(
            raw_text=raw_text,
            detected_medicine_name=detected_name,
            packaging_details=packaging_details,
            prescription_match_status="no_saved_prescriptions",
            spoken_summary=(
                f"Packaging label reads {detected_name}. "
                "You do not have any saved prescriptions yet to compare against. "
                "Trinetra does not prescribe or recommend dosage changes."
            ),
        )

    best_item: Optional[PrescriptionItem] = None
    best_score = 0.0
    exact_match = False

    det_lower = detected_name.lower()
    for item in all_saved_items:
        rx_lower = item.medicine_name.lower()
        if det_lower == rx_lower or (len(det_lower) >= 4 and (det_lower in rx_lower or rx_lower in det_lower)):
            best_item = item
            best_score = 1.0
            exact_match = True
            break
        score = _match_score(detected_name, item.medicine_name)
        if score > best_score:
            best_score = score
            best_item = item

    if exact_match and best_item is not None:
        return MedicineIdentificationResponse(
            raw_text=raw_text,
            detected_medicine_name=detected_name,
            packaging_details=packaging_details,
            prescription_match_status="matched",
            matched_medicine=best_item,
            spoken_summary=(
                f"Packaging reads {detected_name}, which matches your saved prescription "
                f"({best_item.dosage_instruction or best_item.medicine_name}). "
                "Please follow only your doctor's prescribed instructions."
            ),
        )

    if best_item is not None and best_score >= 0.62:
        return MedicineIdentificationResponse(
            raw_text=raw_text,
            detected_medicine_name=detected_name,
            packaging_details=packaging_details,
            prescription_match_status="uncertain_match",
            matched_medicine=best_item,
            spoken_summary=(
                f"Packaging reads {detected_name}. This is an uncertain partial match to {best_item.medicine_name} "
                "in your saved prescription. Please verify with a pharmacist before taking this medicine."
            ),
        )

    return MedicineIdentificationResponse(
        raw_text=raw_text,
        detected_medicine_name=detected_name,
        packaging_details=packaging_details,
        prescription_match_status="not_in_saved_prescriptions",
        matched_medicine=None,
        spoken_summary=(
            f"Packaging reads {detected_name}, which was not found in your saved prescriptions. "
            "Do not take unverified medication without consulting your doctor or pharmacist."
        ),
    )


async def search_healthcare_facilities(
    query: str,
    lat: Optional[float],
    lng: Optional[float],
    settings: Settings,
) -> FacilitySearchResponse:
    """Search hospitals and clinics using OpenStreetMap Nominatim (no Google Maps key needed)."""
    _ = settings
    clean_query = query.strip() or "hospital clinic"
    params = {
        "q": clean_query if "hospital" in clean_query.lower() or "clinic" in clean_query.lower() else f"hospital {clean_query}",
        "format": "jsonv2",
        "limit": 6,
        "addressdetails": 1,
    }
    if lat is not None and lng is not None:
        delta = 0.08
        params["viewbox"] = f"{lng - delta},{lat + delta},{lng + delta},{lat - delta}"
        params["bounded"] = 1

    try:
        async with httpx.AsyncClient(
            timeout=12.0,
            headers={"User-Agent": "TrinetraAssistivePlatform/1.0"},
        ) as client:
            resp = await client.get("https://nominatim.openstreetmap.org/search", params=params)
    except httpx.RequestError as exc:
        logger.error("Network error calling OpenStreetMap facility search: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach hospital and clinic directory service.",
        ) from exc

    if resp.status_code != 200:
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Hospital directory search failed with HTTP {resp.status_code}.",
        )

    results = resp.json() or []
    facilities: List[HealthcareFacility] = []
    for item in results[:6]:
        facilities.append(
            HealthcareFacility(
                place_id=str(item.get("place_id", "")),
                name=str(item.get("name") or item.get("display_name", "Healthcare Facility").split(",")[0]),
                address=str(item.get("display_name") or "Address unavailable"),
                open_now=None,
                rating=None,
            )
        )

    if not facilities:
        return FacilitySearchResponse(
            facilities=[],
            spoken_summary="No hospitals or clinics matched your search. Try a city or area name.",
        )

    top_names = ", ".join(f"{f.name}" for f in facilities[:3])
    return FacilitySearchResponse(
        facilities=facilities,
        spoken_summary=f"Found {len(facilities)} healthcare facilities. Top results include {top_names}.",
    )
