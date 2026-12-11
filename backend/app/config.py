"""Application configuration loaded from environment variables."""

from functools import lru_cache
from typing import List
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    """Typed environment settings for Trinetra backend."""

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "Trinetra API"
    app_version: str = "0.1.0"
    app_env: str = "development"
    app_host: str = "0.0.0.0"
    app_port: int = 8000
    log_level: str = "INFO"
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173"

    # Voice & AI credentials (never hardcoded, never exposed to frontend)
    elevenlabs_api_key: str = ""
    elevenlabs_voice_id: str = "EXAVITQu4vr4xnSDxMaL"
    elevenlabs_model_id: str = "eleven_multilingual_v2"

    gemini_api_key: str = ""
    gemini_model: str = "gemini-3.5-flash-lite"

    # Future phases credentials
    firebase_project_id: str = ""
    firebase_credentials_path: str = ""
    google_cloud_vision_api_key: str = ""
    yolo_model_path: str = "yolov8n.pt"
    yolo_confidence_threshold: float = 0.35
    google_maps_api_key: str = ""
    fcm_server_key: str = ""
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    emergency_hotline_number: str = "112"

    @property
    def cors_origin_list(self) -> List[str]:
        """Parse comma-separated CORS origins."""
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    @property
    def elevenlabs_configured(self) -> bool:
        """Return True if ElevenLabs API key is provided."""
        return bool(self.elevenlabs_api_key.strip())

    @property
    def gemini_configured(self) -> bool:
        """Return True if Gemini API key is provided."""
        return bool(self.gemini_api_key.strip())

    @property
    def cloud_vision_configured(self) -> bool:
        """Return True if Google Cloud Vision API key is provided."""
        return bool(self.google_cloud_vision_api_key.strip())

    @property
    def google_maps_configured(self) -> bool:
        """Return True if Google Maps API key is provided."""
        return bool(self.google_maps_api_key.strip())

    @property
    def twilio_configured(self) -> bool:
        """Return True if Twilio SMS credentials are configured for SOS alerts."""
        return bool(
            self.twilio_account_sid.strip()
            and self.twilio_auth_token.strip()
            and self.twilio_from_number.strip()
        )


@lru_cache
def get_settings() -> Settings:
    """Return cached application settings instance."""
    return Settings()
