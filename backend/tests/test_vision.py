"""Phase 4 tests for Smart Vision (YOLO object/obstacle detection and Cloud Vision OCR)."""

import io
from typing import List
from fastapi.testclient import TestClient
from PIL import Image

from app.ai.yolo_detector import (
    build_spoken_object_summary,
    classify_direction,
    classify_proximity,
)
from app.main import app
from app.models.vision import BoundingBox, DetectedObject
from app.routes.vision import _detector_dep


def _make_test_jpeg_bytes() -> bytes:
    buf = io.BytesIO()
    img = Image.new("RGB", (64, 64), color=(120, 180, 220))
    img.save(buf, format="JPEG")
    return buf.getvalue()


class StubYoloDetector:
    """Test double simulating parsed YOLO detections without downloading weights in unit tests."""

    model_name = "yolov8n.pt"

    def __init__(self, detections: List[DetectedObject]) -> None:
        self._detections = detections

    def detect_image(self, image_bytes: bytes) -> List[DetectedObject]:
        assert len(image_bytes) > 0
        return self._detections


def test_spatial_direction_and_proximity_helpers() -> None:
    assert classify_direction(0.2) == "left"
    assert classify_direction(0.5) == "front"
    assert classify_direction(0.85) == "right"
    assert classify_proximity(0.30, 0.4) == "very_close"
    assert classify_proximity(0.10, 0.25) == "nearby"
    assert classify_proximity(0.02, 0.1) == "mid_range"


def test_vision_capabilities_endpoint() -> None:
    client = TestClient(app)
    resp = client.get("/api/v1/vision/capabilities")
    assert resp.status_code == 200
    data = resp.json()
    assert data["yolo_model_path"] == "yolov8n.pt"
    assert data["depth_estimation_supported"] is False


def test_detect_objects_speaks_directions() -> None:
    detections = [
        DetectedObject(
            label="chair",
            confidence=0.91,
            direction="front",
            area_ratio=0.18,
            bbox=BoundingBox(x_min=0.35, y_min=0.3, x_max=0.65, y_max=0.9),
            is_obstacle_candidate=True,
            proximity="nearby",
        ),
        DetectedObject(
            label="person",
            confidence=0.88,
            direction="right",
            area_ratio=0.12,
            bbox=BoundingBox(x_min=0.70, y_min=0.2, x_max=0.95, y_max=0.7),
            is_obstacle_candidate=False,
            proximity="nearby",
        ),
    ]
    app.dependency_overrides[_detector_dep] = lambda: StubYoloDetector(detections)
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/v1/vision/detect-objects",
            files={"image": ("frame.jpg", _make_test_jpeg_bytes(), "image/jpeg")},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["distance_estimation_supported"] is False
        assert data["spoken_summary"] == "There is a chair in front of you and a person on your right."
        assert len(data["detections"]) == 2
    finally:
        app.dependency_overrides.clear()


def test_detect_obstacles_warns_without_fake_meters() -> None:
    detections = [
        DetectedObject(
            label="table",
            confidence=0.94,
            direction="front",
            area_ratio=0.32,
            bbox=BoundingBox(x_min=0.25, y_min=0.35, x_max=0.75, y_max=0.98),
            is_obstacle_candidate=True,
            proximity="very_close",
        )
    ]
    app.dependency_overrides[_detector_dep] = lambda: StubYoloDetector(detections)
    try:
        client = TestClient(app)
        resp = client.post(
            "/api/v1/vision/detect-obstacles",
            files={"image": ("frame.jpg", _make_test_jpeg_bytes(), "image/jpeg")},
        )
        assert resp.status_code == 200
        data = resp.json()
        assert data["path_clear"] is False
        assert data["exact_distance_available"] is False
        assert "Caution:" in data["spoken_warning"]
        assert "table" in data["spoken_warning"]
    finally:
        app.dependency_overrides.clear()


def test_ocr_requires_cloud_vision_key_and_rejects_bad_mime() -> None:
    client = TestClient(app)
    bad_resp = client.post(
        "/api/v1/vision/ocr",
        files={"image": ("notes.txt", b"hello", "text/plain")},
    )
    assert bad_resp.status_code == 400

    ocr_resp = client.post(
        "/api/v1/vision/ocr",
        files={"image": ("doc.jpg", _make_test_jpeg_bytes(), "image/jpeg")},
    )
    assert ocr_resp.status_code == 503
    assert "GOOGLE_CLOUD_VISION_API_KEY" in ocr_resp.json()["detail"]


def test_empty_object_summary() -> None:
    assert "did not detect" in build_spoken_object_summary([]).lower()
