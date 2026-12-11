# Phase 4 Architecture: Smart Vision (YOLO Object/Obstacle Detection & Cloud Vision OCR)

## Overview

Phase 4 connects device camera capture and image upload to real backend computer-vision endpoints:

1. **Object Detection (`POST /api/v1/vision/detect-objects`)**:
   - Uses `ultralytics` YOLO (`YOLO_MODEL_PATH`, default `yolov8n.pt`).
   - Maps each bounding box's normalized horizontal center to user-relative direction (`left`, `front`, `right`) and speaks concise summaries such as *"There is a chair in front of you and a person on your right."*
   - Reports `distance_estimation_supported: false` so exact meter distances are never fabricated without depth hardware.

2. **Obstacle Detection (`POST /api/v1/vision/detect-obstacles`)**:
   - Evaluates forward-zone detections using qualitative frame coverage (`very_close`, `nearby`, `mid_range`).
   - Emits audio caution alerts while explicitly avoiding unverified collision distance claims.

3. **OCR (`POST /api/v1/vision/ocr`)**:
   - Calls Google Cloud Vision `DOCUMENT_TEXT_DETECTION` securely from the backend using `GOOGLE_CLOUD_VISION_API_KEY`.
   - Supports signboards, documents, labels, and packaging via live camera capture or accessible image upload.
