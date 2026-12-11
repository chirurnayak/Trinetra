"""Google Cloud Vision OCR integration for documents, signboards, and labels."""

import base64
import logging
import re
import httpx
from fastapi import HTTPException, status

from app.config import Settings
from app.models.vision import OcrResponse

logger = logging.getLogger(__name__)


def _clean_ocr_text(raw: str) -> str:
    lines = [re.sub(r"\s+", " ", line).strip() for line in raw.splitlines()]
    non_empty = [line for line in lines if line]
    return "\n".join(non_empty)


async def extract_text_cloud_vision(
    image_bytes: bytes,
    settings: Settings,
) -> OcrResponse:
    """Extract text from an image using Google Cloud Vision DOCUMENT_TEXT_DETECTION."""
    if not settings.cloud_vision_configured:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Google Cloud Vision OCR is not configured on the server. "
                "Set GOOGLE_CLOUD_VISION_API_KEY in backend/.env."
            ),
        )

    encoded_image = base64.b64encode(image_bytes).decode("ascii")
    url = f"https://vision.googleapis.com/v1/images:annotate?key={settings.google_cloud_vision_api_key}"
    payload = {
        "requests": [
            {
                "image": {"content": encoded_image},
                "features": [{"type": "DOCUMENT_TEXT_DETECTION"}],
            }
        ]
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            resp = await client.post(url, json=payload)
    except httpx.RequestError as exc:
        logger.error("Network error calling Google Cloud Vision API: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach Google Cloud Vision OCR service.",
        ) from exc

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

    spoken_ready = re.sub(r"\s*\n+\s*", ". ", cleaned)
    return OcrResponse(
        extracted_text=cleaned,
        spoken_text=f"Text detected: {spoken_ready}",
        has_text=True,
        engine="google_cloud_vision",
        confidence_note="Verify critical numbers or medical details if lighting or focus was low.",
    )
