"""YOLO-based object and obstacle detection for Trinetra Smart Vision."""

import io
import logging
import os
import tempfile
from functools import lru_cache
from pathlib import Path
from typing import List, Protocol, Tuple
from PIL import Image, UnidentifiedImageError
from fastapi import HTTPException, status

from app.config import Settings
from app.models.vision import (
    BoundingBox,
    DetectedObject,
    ObjectDetectionResponse,
    ObstacleDetectionResponse,
    ObstacleWarning,
    ProximityLevel,
    RelativeDirection,
    SurroundingsAnalysisResponse,
)

logger = logging.getLogger(__name__)


class VisionDetector(Protocol):
    """Protocol for object/obstacle detection engines."""

    model_name: str

    def detect_image(self, image_bytes: bytes) -> List[DetectedObject]:
        ...


def classify_direction(center_x: float) -> RelativeDirection:
    """Map normalized horizontal center [0..1] to user-relative direction."""
    if center_x < 0.35:
        return "left"
    if center_x > 0.65:
        return "right"
    return "front"


def classify_proximity(area_ratio: float, height_ratio: float) -> ProximityLevel:
    """Estimate qualitative proximity from bounding-box coverage (no exact meter claims)."""
    if area_ratio >= 0.22 or height_ratio >= 0.55:
        return "very_close"
    if area_ratio >= 0.08 or height_ratio >= 0.30:
        return "nearby"
    return "mid_range"


def _format_direction_phrase(direction: RelativeDirection) -> str:
    if direction == "left":
        return "on your left"
    if direction == "right":
        return "on your right"
    return "in front of you"


def _article_for(label: str) -> str:
    return "an" if label[:1].lower() in ("a", "e", "i", "o", "u") else "a"


def build_spoken_object_summary(detections: List[DetectedObject]) -> str:
    """Create natural, concise spoken description of detected objects."""
    if not detections:
        return "I did not detect any clear objects in view."

    # Speak up to 4 highest-confidence / largest detections to avoid overwhelming audio.
    prioritized = sorted(detections, key=lambda d: (d.area_ratio, d.confidence), reverse=True)[:4]
    phrases = [
        f"{_article_for(d.label)} {d.label} {_format_direction_phrase(d.direction)}"
        for d in prioritized
    ]

    if len(phrases) == 1:
        return f"There is {phrases[0]}."
    if len(phrases) == 2:
        return f"There is {phrases[0]} and {phrases[1]}."
    return f"There is {', '.join(phrases[:-1])}, and {phrases[-1]}."


def build_obstacle_response(
    detections: List[DetectedObject],
    model_name: str,
) -> ObstacleDetectionResponse:
    """Analyze detections for forward-path obstacles without claiming exact distances."""
    warnings: List[ObstacleWarning] = []
    for det in detections:
        is_forward = det.direction == "front" or (det.bbox.x_min < 0.6 and det.bbox.x_max > 0.4)
        if is_forward and det.proximity in ("very_close", "nearby"):
            warnings.append(
                ObstacleWarning(
                    label=det.label,
                    direction=det.direction,
                    proximity=det.proximity,
                    confidence=det.confidence,
                    area_ratio=det.area_ratio,
                )
            )

    warnings.sort(key=lambda w: w.area_ratio, reverse=True)

    if not warnings:
        return ObstacleDetectionResponse(
            path_clear=True,
            warnings=[],
            spoken_warning=(
                "No large obstacles detected directly ahead. "
                "Please still proceed carefully, as small or low objects may not appear in camera view."
            ),
            model_name=model_name,
            exact_distance_available=False,
        )

    top = warnings[0]
    proximity_word = "very close" if top.proximity == "very_close" else "nearby"
    dir_phrase = _format_direction_phrase(top.direction)
    extra = (
        f" There is also {_article_for(warnings[1].label)} {warnings[1].label} {_format_direction_phrase(warnings[1].direction)}."
        if len(warnings) > 1
        else ""
    )

    return ObstacleDetectionResponse(
        path_clear=False,
        warnings=warnings[:4],
        spoken_warning=(
            f"Caution: {_article_for(top.label)} {top.label} appears {proximity_word} {dir_phrase}.{extra} "
            "Exact distance estimation is not available."
        ),
        model_name=model_name,
        exact_distance_available=False,
    )


def _decode_rgb_image(image_bytes: bytes) -> Tuple[Image.Image, int, int]:
    try:
        img = Image.open(io.BytesIO(image_bytes)).convert("RGB")
        if max(img.size) > 960:
            img.thumbnail((960, 960), Image.Resampling.LANCZOS)
        width, height = img.size
        if width <= 0 or height <= 0:
            raise ValueError("Invalid image dimensions.")
        return img, width, height
    except (UnidentifiedImageError, ValueError, OSError) as exc:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail="Invalid or unreadable image file.",
        ) from exc


class YoloVisionDetector:
    """Ultralytics YOLO object detector."""

    def __init__(self, model_path: str, confidence_threshold: float = 0.35) -> None:
        self.model_name = model_path
        self.confidence_threshold = confidence_threshold
        self._model = None

    def _load_model(self):
        if self._model is not None:
            return self._model
        try:
            _ensure_yolo_config_dir()
            from ultralytics import YOLO
        except ImportError as exc:
            logger.error("ultralytics package is not installed: %s", exc)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail="YOLO object detection runtime (ultralytics) is not installed on the server.",
            ) from exc

        try:
            self._model = YOLO(self.model_name)
            return self._model
        except Exception as exc:
            logger.error("Failed to load YOLO model '%s': %s", self.model_name, exc)
            raise HTTPException(
                status_code=status.HTTP_503_SERVICE_UNAVAILABLE,
                detail=f"Unable to load YOLO model '{self.model_name}'.",
            ) from exc

    def detect_image(self, image_bytes: bytes) -> List[DetectedObject]:
        image, width, height = _decode_rgb_image(image_bytes)
        model = self._load_model()

        results = model.predict(
            source=image,
            conf=self.confidence_threshold,
            verbose=False,
        )

        detections: List[DetectedObject] = []
        if not results:
            return detections

        result = results[0]
        names = result.names or {}
        boxes = result.boxes
        if boxes is None:
            return detections

        for box in boxes:
            xyxy = box.xyxy[0].tolist()
            conf = float(box.conf[0].item())
            cls_idx = int(box.cls[0].item())
            label = str(names.get(cls_idx, f"object_{cls_idx}"))

            x_min = max(0.0, min(1.0, xyxy[0] / width))
            y_min = max(0.0, min(1.0, xyxy[1] / height))
            x_max = max(0.0, min(1.0, xyxy[2] / width))
            y_max = max(0.0, min(1.0, xyxy[3] / height))

            box_w = max(0.0, x_max - x_min)
            box_h = max(0.0, y_max - y_min)
            area_ratio = max(0.0, min(1.0, box_w * box_h))
            center_x = (x_min + x_max) / 2.0

            direction = classify_direction(center_x)
            proximity = classify_proximity(area_ratio, box_h)
            is_obstacle = direction == "front" and proximity in ("very_close", "nearby")

            detections.append(
                DetectedObject(
                    label=label,
                    confidence=round(conf, 4),
                    direction=direction,
                    area_ratio=round(area_ratio, 4),
                    bbox=BoundingBox(
                        x_min=round(x_min, 4),
                        y_min=round(y_min, 4),
                        x_max=round(x_max, 4),
                        y_max=round(y_max, 4),
                    ),
                    is_obstacle_candidate=is_obstacle,
                    proximity=proximity,
                )
            )

        return detections


@lru_cache
def _cached_detector(model_path: str, conf_threshold: float) -> YoloVisionDetector:
    return YoloVisionDetector(model_path=model_path, confidence_threshold=conf_threshold)


def get_vision_detector(settings: Settings) -> VisionDetector:
    """Return cached YOLO vision detector instance."""
    return _cached_detector(settings.yolo_model_path, settings.yolo_confidence_threshold)


def _ensure_yolo_config_dir() -> None:
    """Ensure Ultralytics uses a writable config directory (prevents AppData permission errors)."""
    if not os.environ.get("YOLO_CONFIG_DIR"):
        cfg_dir = Path(tempfile.gettempdir()) / "trinetra_ultralytics"
        cfg_dir.mkdir(parents=True, exist_ok=True)
        os.environ["YOLO_CONFIG_DIR"] = str(cfg_dir)


def is_yolo_runtime_available() -> bool:
    """Check if ultralytics is importable in the Python environment."""
    try:
        _ensure_yolo_config_dir()
        import ultralytics  # noqa: F401
        return True
    except Exception as exc:
        logger.warning("YOLO runtime unavailable: %s", exc)
        return False


def analyze_objects_from_bytes(image_bytes: bytes, detector: VisionDetector) -> ObjectDetectionResponse:
    """Run object detection and build accessible spoken description."""
    detections = detector.detect_image(image_bytes)
    return ObjectDetectionResponse(
        detections=detections,
        spoken_summary=build_spoken_object_summary(detections),
        model_name=detector.model_name,
        distance_estimation_supported=False,
    )


def analyze_obstacles_from_bytes(image_bytes: bytes, detector: VisionDetector) -> ObstacleDetectionResponse:
    """Run obstacle detection and build cautious audio warning."""
    detections = detector.detect_image(image_bytes)
    return build_obstacle_response(detections, model_name=detector.model_name)


def analyze_surroundings_from_bytes(
    image_bytes: bytes,
    detector: VisionDetector,
) -> SurroundingsAnalysisResponse:
    """Analyze multiple visible objects and speak a concise surroundings description."""
    detections = detector.detect_image(image_bytes)
    if not detections:
        summary = "No recognizable objects were clearly visible in the current camera frame."
        return SurroundingsAnalysisResponse(
            detections=[],
            environment_summary=summary,
            spoken_description=f"{summary} Try panning the camera slowly and ask again.",
            model_name=detector.model_name,
            distance_estimation_supported=False,
        )

    ordered = sorted(detections, key=lambda d: d.confidence, reverse=True)[:6]
    phrases = [
        f"{_article_for(item.label)} {item.label} {_format_direction_phrase(item.direction)}"
        for item in ordered
    ]
    if len(phrases) == 1:
        joined = phrases[0]
    elif len(phrases) == 2:
        joined = f"{phrases[0]} and {phrases[1]}"
    else:
        joined = ", ".join(phrases[:-1]) + f", and {phrases[-1]}"

    labels_set = {d.label.lower() for d in ordered}
    if labels_set & {"chair", "couch", "sofa", "bed", "dining table", "tv", "laptop"}:
        env = "Indoor room scene detected."
    elif labels_set & {"car", "bus", "truck", "bicycle", "motorcycle", "traffic light"}:
        env = "Outdoor or roadside scene detected."
    else:
        env = f"Detected {len(ordered)} visible element(s) in view."

    spoken = f"{env} I can identify {joined}. Exact distances are not measured."
    return SurroundingsAnalysisResponse(
        detections=ordered,
        environment_summary=env,
        spoken_description=spoken,
        model_name=detector.model_name,
        distance_estimation_supported=False,
    )
