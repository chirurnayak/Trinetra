"""Health and system readiness endpoints."""

from datetime import datetime, timezone
from fastapi import APIRouter, Depends

from app.ai.yolo_detector import is_yolo_runtime_available
from app.authentication.firebase_auth import is_firebase_admin_configured
from app.config import Settings, get_settings

router = APIRouter(tags=["health"])


@router.get("/health")
async def health_check(settings: Settings = Depends(get_settings)) -> dict:
    """Return service status and configured integrations without leaking secrets."""
    return {
        "status": "ok",
        "service": settings.app_name,
        "version": settings.app_version,
        "environment": settings.app_env,
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "integrations": {
            "elevenlabs_tts": settings.elevenlabs_configured,
            "gemini_ai": settings.gemini_configured,
            "firebase": is_firebase_admin_configured(settings),
            "yolo_vision": is_yolo_runtime_available(),
            "cloud_vision_ocr": settings.cloud_vision_configured,
            "emergency_gps": True,
        },
    }
