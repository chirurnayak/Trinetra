export type RelativeDirection = 'left' | 'front' | 'right';
export type ProximityLevel = 'very_close' | 'nearby' | 'mid_range';

export interface BoundingBox {
  x_min: number;
  y_min: number;
  x_max: number;
  y_max: number;
}

export interface DetectedObject {
  label: string;
  confidence: number;
  direction: RelativeDirection;
  area_ratio: number;
  bbox: BoundingBox;
  is_obstacle_candidate: boolean;
  proximity: ProximityLevel;
}

export interface ObjectDetectionResponse {
  detections: DetectedObject[];
  spoken_summary: string;
  model_name: string;
  distance_estimation_supported: boolean;
}

export interface ObstacleWarning {
  label: string;
  direction: RelativeDirection;
  proximity: ProximityLevel;
  confidence: number;
  area_ratio: number;
}

export interface ObstacleDetectionResponse {
  path_clear: boolean;
  warnings: ObstacleWarning[];
  spoken_warning: string;
  model_name: string;
  exact_distance_available: boolean;
}

export interface OcrResponse {
  extracted_text: string;
  spoken_text: string;
  has_text: boolean;
  engine: string;
  confidence_note?: string | null;
}

export interface SurroundingsAnalysisResponse {
  detections: DetectedObject[];
  environment_summary: string;
  spoken_description: string;
  model_name: string;
  distance_estimation_supported: boolean;
}

export interface VisionCapabilitiesResponse {
  yolo_available: boolean;
  yolo_model_path: string;
  cloud_vision_configured: boolean;
  depth_estimation_supported: boolean;
}
