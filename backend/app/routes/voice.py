"""Voice engine support endpoints: TTS synthesis, intent parsing, and capabilities."""

import logging
from fastapi import APIRouter, Depends
from fastapi.responses import Response

from app.config import Settings, get_settings
from app.models.voice import (
    FollowUpRequest,
    FollowUpResponse,
    IntentParseRequest,
    IntentParseResponse,
    SpeechSynthesisRequest,
    VoiceCapabilitiesResponse,
)
from app.services.intent_service import (
    SUPPORTED_INTENTS,
    answer_follow_up_question,
    parse_intent_with_gemini,
)
from app.services.tts_service import synthesize_speech_elevenlabs

logger = logging.getLogger(__name__)
router = APIRouter(prefix="/voice", tags=["voice"])


@router.get("/capabilities", response_model=VoiceCapabilitiesResponse)
async def get_voice_capabilities(settings: Settings = Depends(get_settings)) -> VoiceCapabilitiesResponse:
    """Report server-side TTS and AI capabilities."""
    return VoiceCapabilitiesResponse(
        elevenlabs_configured=settings.elevenlabs_configured,
        gemini_configured=settings.gemini_configured,
        recommended_tts_mode="elevenlabs" if settings.elevenlabs_configured else "browser_speech_synthesis",
        supported_intents=SUPPORTED_INTENTS,
    )


@router.post("/tts")
async def text_to_speech(
    payload: SpeechSynthesisRequest,
    settings: Settings = Depends(get_settings),
) -> Response:
    """Synthesize speech via ElevenLabs without exposing API keys to the browser."""
    audio_bytes = await synthesize_speech_elevenlabs(
        text=payload.text,
        settings=settings,
        voice_id=payload.voice_id,
        stability=payload.stability,
        similarity_boost=payload.similarity_boost,
    )
    return Response(content=audio_bytes, media_type="audio/mpeg")


@router.post("/intent", response_model=IntentParseResponse)
async def parse_intent(
    payload: IntentParseRequest,
    settings: Settings = Depends(get_settings),
) -> IntentParseResponse:
    """Parse spoken user transcript into structured intent and entities."""
    logger.debug("Parsing intent for transcript length=%d, context=%s", len(payload.transcript), payload.context)
    return await parse_intent_with_gemini(
        transcript=payload.transcript,
        context=payload.context,
        expected_type=payload.expected_type,
        settings=settings,
        history=payload.history,
        memory=payload.memory,
    )


@router.post("/follow-up", response_model=FollowUpResponse)
async def follow_up_question(
    payload: FollowUpRequest,
    settings: Settings = Depends(get_settings),
) -> FollowUpResponse:
    """Answer contextual follow-up questions about recent vision or OCR output."""
    answer, source = await answer_follow_up_question(
        question=payload.question,
        latest_vision_summary=payload.latest_vision_summary,
        latest_detections=payload.latest_detections,
        latest_ocr_text=payload.latest_ocr_text,
        settings=settings,
    )
    return FollowUpResponse(answer=answer, source=source)
