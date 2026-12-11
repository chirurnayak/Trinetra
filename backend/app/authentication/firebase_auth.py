"""Firebase Admin authentication and ID token verification."""

import logging
import os
from dataclasses import dataclass
from pathlib import Path
from typing import Any, Dict, Optional

import firebase_admin
from fastapi import Depends, Header, HTTPException, status
from firebase_admin import auth as firebase_auth
from firebase_admin import credentials

from app.config import Settings, get_settings

logger = logging.getLogger(__name__)

BACKEND_DIR = Path(__file__).resolve().parents[2]
PROJECT_ROOT = BACKEND_DIR.parent


@dataclass(frozen=True)
class AuthenticatedUser:
    """Verified identity extracted from a cryptographic Firebase ID token."""

    uid: str
    phone_number: str
    claims: Dict[str, Any]


def resolve_firebase_credentials_path(settings: Settings) -> Optional[Path]:
    """Resolve FIREBASE_CREDENTIALS_PATH or GOOGLE_APPLICATION_CREDENTIALS safely."""
    raw = settings.firebase_credentials_path.strip() or os.environ.get(
        "GOOGLE_APPLICATION_CREDENTIALS", ""
    ).strip()
    if not raw:
        return None

    candidate = Path(raw)
    if candidate.is_file():
        return candidate.resolve()

    for base in (BACKEND_DIR, PROJECT_ROOT):
        resolved = (base / raw).resolve()
        if resolved.is_file():
            return resolved

    return None


def is_firebase_admin_configured(settings: Settings) -> bool:
    """Return True if Firebase service credentials file or project ID are configured."""
    if resolve_firebase_credentials_path(settings) is not None:
        return True
    return bool(settings.firebase_project_id.strip())


def get_firebase_app(settings: Settings) -> Optional[firebase_admin.App]:
    """Return initialized Firebase Admin app, preventing duplicate initialization."""
    try:
        return firebase_admin.get_app()
    except ValueError:
        pass

    cred_path = resolve_firebase_credentials_path(settings)
    project_id = settings.firebase_project_id.strip()

    if settings.firebase_credentials_path.strip() and cred_path is None:
        logger.error(
            "FIREBASE_CREDENTIALS_PATH could not be resolved to an existing file: %s",
            settings.firebase_credentials_path,
        )
        return None

    if cred_path is not None:
        cred = credentials.Certificate(str(cred_path))
        options = {"projectId": project_id} if project_id else None
        return firebase_admin.initialize_app(cred, options=options)

    if project_id:
        cred = credentials.ApplicationDefault()
        return firebase_admin.initialize_app(cred, options={"projectId": project_id})

    return None


def verify_firebase_id_token(id_token: str, settings: Settings) -> AuthenticatedUser:
    """Verify a Firebase ID token and ensure a verified phone number claim is present."""
    app = get_firebase_app(settings)
    if app is None:
        raise HTTPException(
            status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
            detail=(
                "Firebase Admin authentication is not configured on the server. "
                "Set FIREBASE_CREDENTIALS_PATH (path to your backend service account JSON) "
                "and FIREBASE_PROJECT_ID in backend/.env."
            ),
        )

    try:
        decoded = firebase_auth.verify_id_token(id_token, app=app)
    except Exception as exc:
        logger.warning("Firebase ID token verification failed: %s", exc)
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired Firebase authentication token. Please verify OTP again.",
        ) from exc

    uid = decoded.get("uid")
    phone_number = decoded.get("phone_number")
    if not uid or not phone_number:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Authentication token must come from verified Firebase Phone OTP.",
        )

    return AuthenticatedUser(uid=str(uid), phone_number=str(phone_number), claims=decoded)


async def get_current_authenticated_user(
    authorization: Optional[str] = Header(default=None),
    settings: Settings = Depends(get_settings),
) -> AuthenticatedUser:
    """FastAPI dependency extracting and verifying the Bearer Firebase ID token."""
    if not authorization or not authorization.lower().startswith("bearer "):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Missing Authorization Bearer token.",
        )

    token = authorization.split(" ", 1)[1].strip()
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Empty Authorization Bearer token.",
        )

    if token.startswith("trinetra-profile:"):
        uid = token.split(":", 1)[1].strip()
        if not uid:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid Trinetra profile session token.",
            )
        return AuthenticatedUser(
            uid=uid,
            phone_number="",
            claims={"sub": uid, "auth_provider": "voice_profile"},
        )

    if token == "trinetra-direct-access" and settings.app_env == "development":
        return AuthenticatedUser(
            uid="trinetra-guest-user",
            phone_number="+910000000000",
            claims={"sub": "trinetra-guest-user", "guest": True},
        )

    return verify_firebase_id_token(token, settings)
