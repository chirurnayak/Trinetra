"""Text-to-speech service integrating ElevenLabs API."""

import logging
import httpx
from fastapi import HTTPException, status

from app.config import Settings

logger = logging.getLogger(__name__)


class TTSConfigurationError(Exception):
    """Raised when ElevenLabs credentials are not configured."""


async def synthesize_speech_elevenlabs(
    text: str,
    settings: Settings,
    voice_id: str | None = None,
    stability: float = 0.5,
    similarity_boost: float = 0.75,
) -> bytes:
    """Call ElevenLabs TTS API and return MP3 audio bytes.

    Raises HTTPException(503) if ElevenLabs is not configured so the frontend
    can cleanly fall back to browser SpeechSynthesis without exposing secrets.
    """
    if not settings.elevenlabs_configured:
        logger.info("ElevenLabs TTS requested while ELEVENLABS_API_KEY is unset; signaling fallback.")
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail="ElevenLabs TTS is not configured on the server. Use browser speech synthesis fallback.",
        )

    target_voice = (voice_id or settings.elevenlabs_voice_id).strip()
    url = f"https://api.elevenlabs.io/v1/text-to-speech/{target_voice}"
    headers = {
        "xi-api-key": settings.elevenlabs_api_key,
        "Content-Type": "application/json",
        "Accept": "audio/mpeg",
    }
    payload = {
        "text": text,
        "model_id": settings.elevenlabs_model_id,
        "voice_settings": {
            "stability": stability,
            "similarity_boost": similarity_boost,
        },
    }

    try:
        async with httpx.AsyncClient(timeout=15.0) as client:
            response = await client.post(url, headers=headers, json=payload)
    except httpx.RequestError as exc:
        logger.error("Network error calling ElevenLabs TTS: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail="Unable to reach ElevenLabs TTS service.",
        ) from exc

    if response.status_code != 200:
        logger.warning("ElevenLabs TTS returned status %s", response.status_code)
        raise HTTPException(
            status_code=status.HTTP_502_BAD_GATEWAY,
            detail=f"ElevenLabs TTS failed with upstream status {response.status_code}.",
        )

    return response.content
