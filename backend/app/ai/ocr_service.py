"""Google Cloud Vision OCR integration for documents, signboards, and labels."""

import base64
import logging
import re
from typing import Literal, Optional
import httpx
from fastapi import HTTPException, status

from app.config import Settings
from app.models.vision import OcrResponse

logger = logging.getLogger(__name__)

OcrFeatureType = Literal["TEXT_DETECTION", "DOCUMENT_TEXT_DETECTION"]


def _clean_ocr_text(raw: str) -> str:
    lines = [re.sub(r"\s+", " ", line).strip() for line in raw.splitlines()]
    non_empty = [line for line in lines if line]
    return "\n".join(non_empty)


def _extract_confidence(first_response: dict) -> Optional[float]:
    pages = (first_response.get("fullTextAnnotation") or {}).get("pages") or []
    scores = []
    for page in pages:
        for block in page.get("blocks") or []:
            conf = block.get("confidence")
            if isinstance(conf, (int, float)) and conf > 0:
                scores.append(float(conf))
    if not scores:
        return None
    return round((sum(scores) / len(scores)) * 100.0, 1)


async def extract_text_cloud_vision(
    image_bytes: bytes,
    settings: Settings,
    feature_type: OcrFeatureType = "TEXT_DETECTION",
) -> OcrResponse:
    """Extract text from an image using Google Cloud Vision TEXT_DETECTION or DOCUMENT_TEXT_DETECTION."""
    if not settings.cloud_vision_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Google Cloud Vision OCR is not configured on the server. "
                "Enable the Cloud Vision API in Google Cloud Console and set GOOGLE_CLOUD_VISION_API_KEY in backend/.env."
            ),
        )

    encoded_image = base64.b64encode(image_bytes).decode("ascii")
    url = f"https://vision.googleapis.com/v1/images:annotate?key={settings.google_cloud_vision_api_key}"
    payload = {
        "requests": [
            {
                "image": {"content": encoded_image},
                "features": [{"type": feature_type}],
            }
        ]
    }

    try:
        async with httpx.AsyncClient(timeout=18.0) as client:
            resp = await client.post(url, json=payload)
    except httpx.TimeoutException as exc:
        logger.warning("Google Cloud Vision API timed out: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_504_GATEWAY_TIMEOUT,
            detail="Google Cloud Vision OCR timed out. Hold the camera steady and try again.",
        ) from exc
    except httpx.RequestError as exc:
        logger.error("Network error calling Google Cloud Vision API: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach Google Cloud Vision OCR service.",
        ) from exc

    if resp.status_code == 429:
        logger.warning("Google Cloud Vision quota exceeded (HTTP 429)")
        raise HTTPException(
            status_code=status.HTTP_429_TOO_MANY_REQUESTS,
            detail="Google Cloud Vision OCR quota limit reached. Please wait a moment before scanning again.",
        )

    if resp.status_code in (401, 403):
        logger.warning("Google Cloud Vision auth/API activation error (HTTP %s)", resp.status_code)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Google Cloud Vision API key is invalid or the Cloud Vision API is not enabled in Google Cloud Console.",
        )

    if resp.status_code != 200:
        logger.warning("Google Cloud Vision OCR returned HTTP %s", resp.status_code)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"Google Cloud Vision OCR failed with upstream status {resp.status_code}.",
        )

    data = resp.json()
    responses = data.get("responses") or []
    if not responses:
        return OcrResponse(
            extracted_text="",
            spoken_text="No readable text was detected in this image.",
            has_text=False,
            engine="google_cloud_vision",
        )

    first = responses[0]
    if "error" in first:
        err_msg = first["error"].get("message", "Cloud Vision returned an annotation error.")
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=err_msg,
        )

    raw_text = (
        (first.get("fullTextAnnotation") or {}).get("text")
        or ((first.get("textAnnotations") or [{}])[0].get("description"))
        or ""
    )
    cleaned = _clean_ocr_text(raw_text)

    if not cleaned:
        return OcrResponse(
            extracted_text="",
            spoken_text=(
                "No readable text was detected. Try holding the camera steady with better lighting."
            ),
            has_text=False,
            engine="google_cloud_vision",
        )

    avg_conf = _extract_confidence(first)
    conf_msg = (
        f"Average OCR confidence: {avg_conf}%. "
        if avg_conf is not None
        else ""
    )
    spoken_ready = re.sub(r"\s*\n+\s*", ". ", cleaned)
    return OcrResponse(
        extracted_text=cleaned,
        spoken_text=f"Text detected: {spoken_ready}",
        has_text=True,
        engine=f"google_cloud_vision:{feature_type.lower()}",
        confidence_note=f"{conf_msg}Verify critical numbers or medical details if lighting or focus was low.",
    )
