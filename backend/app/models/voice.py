"""Request and response schemas for voice processing and TTS."""

from typing import Dict, List, Literal, Optional
from pydantic import BaseModel, Field


class SpeechSynthesisRequest(BaseModel):
    """Payload to synthesize natural speech via ElevenLabs."""

    text: str = Field(..., min_length=1, max_length=2500, description="Spoken text to synthesize.")
    voice_id: Optional[str] = Field(default=None, description="Optional override ElevenLabs voice ID.")
    stability: float = Field(default=0.5, ge=0.0, le=1.0)
    similarity_boost: float = Field(default=0.75, ge=0.0, le=1.0)


class ConversationTurn(BaseModel):
    """Single turn in multi-turn conversation history."""

    role: Literal["user", "assistant"]
    text: str = Field(..., min_length=1, max_length=1000)


class IntentParseRequest(BaseModel):
    """Payload to interpret spoken user utterance in conversation context."""

    transcript: str = Field(..., min_length=1, max_length=1000)
    context: Optional[str] = Field(default=None, description="Current workflow context, e.g., dashboard, navigation.")
    expected_type: Optional[str] = Field(
        default=None,
        description="Expected answer type such as yes_no, user_type, name, phone, otp, command.",
    )
    history: List[ConversationTurn] = Field(default_factory=list, max_length=12)
    memory: Dict[str, str] = Field(default_factory=dict)


class IntentParseResponse(BaseModel):
    """Structured intent interpretation returned to the frontend voice engine."""

    intent: str
    target_module: str = "home"
    required_permissions: List[str] = Field(default_factory=list)
    requires_camera: bool = False
    confirmation_prompt: Optional[str] = None
    clarification_question: Optional[str] = None
    confidence: float = Field(..., ge=0.0, le=1.0)
    entities: Dict[str, str] = Field(default_factory=dict)
    source: str = Field(..., description="'gemini' or 'rule_based'")
    needs_confirmation: bool = False
    normalized_text: str


class FollowUpRequest(BaseModel):
    """Contextual follow-up question about previously captured vision/OCR output."""

    question: str = Field(..., min_length=1, max_length=600)
    latest_vision_summary: Optional[str] = None
    latest_detections: List[Dict[str, object]] = Field(default_factory=list)
    latest_ocr_text: Optional[str] = None


class FollowUpResponse(BaseModel):
    """Spoken answer to a contextual follow-up question."""

    answer: str
    source: str


class VoiceCapabilitiesResponse(BaseModel):
    """Reports which voice/AI backends are configured on the server."""

    elevenlabs_configured: bool
    gemini_configured: bool
    recommended_tts_mode: str
    supported_intents: List[str]
