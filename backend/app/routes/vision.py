"""Smart Vision API routes: YOLO object/obstacle/surroundings detection and Cloud Vision OCR."""

import asyncio
from fastapi import APIRouter, Depends, File, HTTPException, Query, UploadFile, status

from app.ai.ocr_service import OcrFeatureType, extract_text_cloud_vision
from app.ai.yolo_detector import (
    VisionDetector,
    analyze_objects_from_bytes,
    analyze_obstacles_from_bytes,
    analyze_surroundings_from_bytes,
    get_vision_detector,
    is_yolo_runtime_available,
)
from app.config import Settings, get_settings
from app.models.vision import (
    ObjectDetectionResponse,
    ObstacleDetectionResponse,
    OcrResponse,
    SurroundingsAnalysisResponse,
    VisionCapabilitiesResponse,
)

MAX_IMAGE_BYTES = 10 * 1024 * 1024  # 10 MB
ALLOWED_IMAGE_TYPES = {"image/jpeg", "image/jpg", "image/png", "image/webp"}

router = APIRouter(prefix="/vision", tags=["vision"])


def _detector_dep(settings: Settings = Depends(get_settings)) -> VisionDetector:
    return get_vision_detector(settings)


async def _read_validated_image(file: UploadFile) -> bytes:
    if file.content_type and file.content_type.lower() not in ALLOWED_IMAGE_TYPES:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Unsupported image type. Please upload JPEG, PNG, or WebP.",
        )
    data = await file.read()
    if not data:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Uploaded image is empty.",
        )
    if len(data) > MAX_IMAGE_BYTES:
        raise HTTPException(
            status_code=status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail="Image exceeds the 10 MB size limit.",
        )
    return data


@router.get("/capabilities", response_model=VisionCapabilitiesResponse)
async def vision_capabilities(
    settings: Settings = Depends(get_settings),
) -> VisionCapabilitiesResponse:
    """Report server-side Smart Vision readiness."""
    return VisionCapabilitiesResponse(
        yolo_available=is_yolo_runtime_available(),
        yolo_model_path=settings.yolo_model_path,
        cloud_vision_configured=settings.cloud_vision_configured,
        depth_estimation_supported=False,
    )


@router.post("/detect-objects", response_model=ObjectDetectionResponse)
async def detect_objects(
    image: UploadFile = File(...),
    detector: VisionDetector = Depends(_detector_dep),
) -> ObjectDetectionResponse:
    """Run YOLO object detection on an uploaded camera frame or image off the event loop."""
    image_bytes = await _read_validated_image(image)
    return await asyncio.to_thread(analyze_objects_from_bytes, image_bytes, detector)


@router.post("/detect-obstacles", response_model=ObstacleDetectionResponse)
async def detect_obstacles(
    image: UploadFile = File(...),
    detector: VisionDetector = Depends(_detector_dep),
) -> ObstacleDetectionResponse:
    """Analyze a camera frame for nearby forward-path obstacles off the event loop."""
    image_bytes = await _read_validated_image(image)
    return await asyncio.to_thread(analyze_obstacles_from_bytes, image_bytes, detector)


@router.post("/surroundings", response_model=SurroundingsAnalysisResponse)
async def analyze_surroundings(
    image: UploadFile = File(...),
    detector: VisionDetector = Depends(_detector_dep),
    settings: Settings = Depends(get_settings),
) -> SurroundingsAnalysisResponse:
    """Describe multiple visible objects and spatial layout of the user's surroundings."""
    image_bytes = await _read_validated_image(image)
    yolo_res = await asyncio.to_thread(analyze_surroundings_from_bytes, image_bytes, detector)

    if settings.gemini_configured:
        try:
            from google import genai
            from google.genai import types

            detected_labels = ", ".join(
                f"{d.label} ({d.direction})" for d in yolo_res.detections[:8]
            ) or "none"
            prompt = (
                "You are Trinetra assisting a blind user. Describe only what is clearly visible in this camera image "
                "in 1 to 2 short spoken sentences. Mention relative positions (front, left, right) if clear. "
                "Do NOT invent unseen objects or claim exact distances in meters. "
                f"Detected objects from vision model: {detected_labels}."
            )
            client = genai.Client(api_key=settings.gemini_api_key)
            contents = [
                prompt,
                types.Part.from_bytes(
                    data=image_bytes,
                    mime_type=image.content_type or "image/jpeg",
                ),
            ]
            try:
                resp = await asyncio.to_thread(
                    client.models.generate_content,
                    model=settings.gemini_model,
                    contents=contents,
                    config=types.GenerateContentConfig(temperature=0.2),
                )
            except Exception as model_exc:
                if "404" in str(model_exc) or "NOT_FOUND" in str(model_exc):
                    resp = await asyncio.to_thread(
                        client.models.generate_content,
                        model="gemini-3.5-flash-lite",
                        contents=contents,
                        config=types.GenerateContentConfig(temperature=0.2),
                    )
                else:
                    raise
            gemini_desc = (resp.text or "").strip()
            if gemini_desc:
                return yolo_res.model_copy(update={"spoken_description": gemini_desc})
        except Exception:
            pass

    return yolo_res


@router.post("/ocr", response_model=OcrResponse)
async def read_text_ocr(
    image: UploadFile = File(...),
    feature_type: OcrFeatureType = Query(default="TEXT_DETECTION"),
    settings: Settings = Depends(get_settings),
) -> OcrResponse:
    """Extract readable text from documents, labels, or signboards via Cloud Vision."""
    image_bytes = await _read_validated_image(image)
    return await extract_text_cloud_vision(image_bytes, settings, feature_type=feature_type)
