"""Main FastAPI application entry point for Trinetra."""

import logging
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

from app.config import get_settings
from app.logging_config import configure_logging
from app.routes.auth import router as auth_router
from app.routes.bus import router as bus_router
from app.routes.emergency import router as emergency_router
from app.routes.health import router as health_router
from app.routes.healthcare import router as healthcare_router
from app.routes.navigation import router as navigation_router
from app.routes.vision import router as vision_router
from app.routes.voice import router as voice_router

settings = get_settings()
configure_logging(settings.log_level)
logger = logging.getLogger(__name__)

app = FastAPI(
    title=settings.app_name,
    version=settings.app_version,
    description="AI-Powered Healthcare & Assistive Technology Platform for Visually Impaired Individuals",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.cors_origin_list,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(request: Request, exc: Exception) -> JSONResponse:
    """Return structured JSON for unexpected server errors."""
    logger.exception("Unhandled error on %s %s: %s", request.method, request.url.path, exc)
    return JSONResponse(
        status_code=500,
        content={"detail": "An unexpected internal server error occurred."},
    )


app.include_router(health_router, prefix="/api/v1")
app.include_router(voice_router, prefix="/api/v1")
app.include_router(auth_router, prefix="/api/v1")
app.include_router(vision_router, prefix="/api/v1")
app.include_router(healthcare_router, prefix="/api/v1")
app.include_router(emergency_router, prefix="/api/v1")
app.include_router(bus_router, prefix="/api/v1")
app.include_router(navigation_router, prefix="/api/v1")


@app.get("/")
async def root() -> dict:
    """Root informational endpoint."""
    return {
        "name": settings.app_name,
        "version": settings.app_version,
        "docs": "/docs",
        "health": "/api/v1/health",
    }
