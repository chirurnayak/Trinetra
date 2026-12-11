"""Pydantic models for Trinetra Smart Vision (YOLO detection and OCR)."""

from typing import List, Literal, Optional
from pydantic import BaseModel, Field

RelativeDirection = Literal["left", "front", "right"]
ProximityLevel = Literal["very_close", "nearby", "mid_range"]


class BoundingBox(BaseModel):
    """Normalized [0..1] bounding box coordinates."""

    x_min: float = Field(..., ge=0.0, le=1.0)
    y_min: float = Field(..., ge=0.0, le=1.0)
    x_max: float = Field(..., ge=0.0, le=1.0)
    y_max: float = Field(..., ge=0.0, le=1.0)


class DetectedObject(BaseModel):
    """Single detected object with spatial direction relative to camera view."""

    label: str
    confidence: float = Field(..., ge=0.0, le=1.0)
    direction: RelativeDirection
    area_ratio: float = Field(..., ge=0.0, le=1.0)
    bbox: BoundingBox
    is_obstacle_candidate: bool = False
    proximity: ProximityLevel = "mid_range"


class ObjectDetectionResponse(BaseModel):
    """Response for YOLO object detection."""

    detections: List[DetectedObject] = Field(default_factory=list)
    spoken_summary: str
    model_name: str
    distance_estimation_supported: bool = False


class ObstacleWarning(BaseModel):
    """Potential path obstacle detected in forward camera zone."""

    label: str
    direction: RelativeDirection
    proximity: ProximityLevel
    confidence: float = Field(..., ge=0.0, le=1.0)
    area_ratio: float = Field(..., ge=0.0, le=1.0)


class ObstacleDetectionResponse(BaseModel):
    """Response for obstacle awareness without unverified collision distances."""

    path_clear: bool
    warnings: List[ObstacleWarning] = Field(default_factory=list)
    spoken_warning: str
    model_name: str
    exact_distance_available: bool = False


class OcrResponse(BaseModel):
    """Response for Google Cloud Vision text extraction."""

    extracted_text: str
    spoken_text: str
    has_text: bool
    engine: str
    confidence_note: Optional[str] = None


class SurroundingsAnalysisResponse(BaseModel):
    """Concise spatial surroundings summary built strictly from detected scene objects."""

    detections: List[DetectedObject] = Field(default_factory=list)
    environment_summary: str
    spoken_description: str
    model_name: str
    distance_estimation_supported: bool = False


class VisionCapabilitiesResponse(BaseModel):
    """Reports availability of YOLO object detection and Cloud Vision OCR."""

    yolo_available: bool
    yolo_model_path: str
    cloud_vision_configured: bool
    depth_estimation_supported: bool = False
