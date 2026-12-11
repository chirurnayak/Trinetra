import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  FileText,
  Loader2,
  ScanEye,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  analyzeSurroundingsInImage,
  detectObjectsInImage,
  detectObstaclesInImage,
  extractTextFromImage,
  fetchVisionCapabilities,
} from '../../services/apiClient';
import type {
  ObjectDetectionResponse,
  ObstacleDetectionResponse,
  OcrResponse,
  SurroundingsAnalysisResponse,
  VisionCapabilitiesResponse,
} from '../../types/vision';
import { CameraController, type CameraPermissionState } from './cameraCapture';

export type SmartVisionMode =
  | 'object_detection'
  | 'obstacle_detection'
  | 'surroundings'
  | 'read_text';

interface SmartVisionPanelProps {
  mode: SmartVisionMode;
  onSpeakResult: (text: string) => Promise<void>;
  externalCaptureTrigger: number;
}

export const SmartVisionPanel: React.FC<SmartVisionPanelProps> = ({
  mode,
  onSpeakResult,
  externalCaptureTrigger,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<CameraController>(new CameraController());
  const lastTriggerRef = useRef<number>(externalCaptureTrigger);

  const [cameraState, setCameraState] = useState<CameraPermissionState>('idle');
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [capabilities, setCapabilities] = useState<VisionCapabilitiesResponse | null>(null);

  const [objectResult, setObjectResult] = useState<ObjectDetectionResponse | null>(null);
  const [obstacleResult, setObstacleResult] = useState<ObstacleDetectionResponse | null>(null);
  const [surroundingsResult, setSurroundingsResult] = useState<SurroundingsAnalysisResponse | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResponse | null>(null);

  useEffect(() => {
    fetchVisionCapabilities()
      .then(setCapabilities)
      .catch(() => setCapabilities(null));

    return () => {
      cameraRef.current.stop(videoRef.current);
    };
  }, []);

  // Clear stale results from other modes when switching mode
  useEffect(() => {
    setCameraError(null);
  }, [mode]);

  const handleStartCamera = async () => {
    setCameraState('starting');
    setCameraError(null);
    try {
      await cameraRef.current.start(videoRef.current);
      setCameraState('active');
      await onSpeakResult(
        'Camera is active. Say Scan, or press Capture and Analyze to inspect what is in front of you.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to access camera.';
      setCameraState(msg.toLowerCase().includes('denied') ? 'denied' : 'error');
      setCameraError(msg);
      await onSpeakResult(msg);
    }
  };

  const handleStopCamera = () => {
    cameraRef.current.stop(videoRef.current);
    setCameraState('idle');
  };

  const analyzeBlob = async (blob: Blob) => {
    setIsAnalyzing(true);
    setCameraError(null);
    try {
      if (mode === 'object_detection') {
        const res = await detectObjectsInImage(blob);
        setObjectResult(res);
        setObstacleResult(null);
        setSurroundingsResult(null);
        setOcrResult(null);
        await onSpeakResult(res.spoken_summary);
      } else if (mode === 'obstacle_detection') {
        const res = await detectObstaclesInImage(blob);
        setObstacleResult(res);
        setObjectResult(null);
        setSurroundingsResult(null);
        setOcrResult(null);
        await onSpeakResult(res.spoken_warning);
      } else if (mode === 'surroundings') {
        const res = await analyzeSurroundingsInImage(blob);
        setSurroundingsResult(res);
        setObjectResult(null);
        setObstacleResult(null);
        setOcrResult(null);
        await onSpeakResult(res.spoken_description);
      } else {
        const res = await extractTextFromImage(blob);
        setOcrResult(res);
        setObjectResult(null);
        setObstacleResult(null);
        setSurroundingsResult(null);
        await onSpeakResult(res.spoken_text);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Smart Vision analysis failed.';
      setCameraError(msg);
      await onSpeakResult(msg);
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleCaptureAndAnalyze = async () => {
    if (!cameraRef.current.isActive) {
      const msg = 'Camera is not started yet. Start the camera or upload an image file.';
      setCameraError(msg);
      await onSpeakResult(msg);
      return;
    }

    try {
      const frameBlob = await cameraRef.current.captureFrameBlob(videoRef.current);
      await analyzeBlob(frameBlob);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not capture camera frame.';
      setCameraError(msg);
      await onSpeakResult(msg);
    }
  };

  // Trigger capture when user speaks "Scan" / "Capture" / "Read now"
  useEffect(() => {
    if (externalCaptureTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = externalCaptureTrigger;
      void handleCaptureAndAnalyze();
    }
  });

  const handleFileSelected = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await analyzeBlob(file);
  };

  const title =
    mode === 'object_detection'
      ? 'YOLO Object Detection'
      : mode === 'obstacle_detection'
        ? 'Path Obstacle Awareness'
        : mode === 'surroundings'
          ? 'Surroundings Scene Description'
          : 'Document & Signboard Reader (OCR)';

  return (
    <section
      aria-label={title}
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5 text-white"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
            Phase 4 · Smart Vision Module
          </p>
          <h3 className="text-2xl font-bold text-white mt-1">{title}</h3>
        </div>

        {capabilities && (
          <div className="text-xs sm:text-sm rounded-xl border border-navy-700 bg-navy-950 px-4 py-2 text-softblue-200">
            {mode === 'read_text'
              ? `OCR: ${capabilities.cloud_vision_configured ? 'Google Cloud Vision Ready' : 'Needs GOOGLE_CLOUD_VISION_API_KEY'}`
              : `YOLO (${capabilities.yolo_model_path}): ${capabilities.yolo_available ? 'Ready' : 'Runtime Missing'}`}
          </div>
        )}
      </div>

      {/* Camera Preview */}
      <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
        <video
          ref={videoRef}
          playsInline
          muted
          aria-label="Live camera preview"
          className={`w-full max-h-80 object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
        />
        {cameraState !== 'active' && (
          <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center text-softblue-200">
            <Camera className="h-10 w-10 text-teal-400" aria-hidden="true" />
            <p className="text-base font-medium">
              Camera is currently off. Select <strong>Start Camera</strong> or upload an image.
            </p>
          </div>
        )}
      </div>

      {/* Accessible Controls */}
      <div className="flex flex-wrap gap-3">
        {cameraState !== 'active' ? (
          <button
            type="button"
            onClick={() => void handleStartCamera()}
            className="flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-base font-bold text-white hover:bg-teal-500 transition-colors"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
            Start Camera
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void handleCaptureAndAnalyze()}
              disabled={isAnalyzing}
              className="flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60 transition-colors"
            >
              {isAnalyzing ? (
                <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />
              ) : (
                <ScanEye className="h-5 w-5" aria-hidden="true" />
              )}
              {isAnalyzing ? 'Analyzing...' : 'Capture & Analyze (or say "Scan")'}
            </button>
            <button
              type="button"
              onClick={handleStopCamera}
              className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border border-red-400/60 bg-navy-950 px-5 py-3 text-base font-bold text-red-100 hover:bg-red-950/60"
            >
              <CameraOff className="h-5 w-5" aria-hidden="true" />
              Stop Camera
            </button>
          </>
        )}

        <input
          ref={fileInputRef}
          type="file"
          accept="image/jpeg,image/png,image/webp"
          onChange={(e) => void handleFileSelected(e)}
          className="sr-only"
          id="vision-upload-input"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={isAnalyzing}
          className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl border-2 border-softblue-300/40 bg-navy-950 px-5 py-3 text-base font-semibold text-white hover:border-teal-400 disabled:opacity-60"
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
          Upload Image
        </button>
      </div>

      {cameraError && (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-base text-red-100 flex items-start gap-2"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{cameraError}</span>
        </div>
      )}

      {/* Results */}
      {objectResult && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-bold text-white">{objectResult.spoken_summary}</p>
            <button
              type="button"
              onClick={() => void onSpeakResult(objectResult.spoken_summary)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Speak Again
            </button>
          </div>
          {objectResult.detections.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {objectResult.detections.map((det, idx) => (
                <li
                  key={`${det.label}-${idx}`}
                  className="rounded-lg border border-navy-800 bg-navy-900 px-3 py-2 text-sm text-softblue-100"
                >
                  <strong className="text-white capitalize">{det.label}</strong> — {det.direction} ({Math.round(det.confidence * 100)}%)
                </li>
              ))}
            </ul>
          )}
          <p className="text-xs text-softblue-300">
            Note: Relative directions are inferred from camera framing. Distance in meters is not claimed without a depth sensor.
          </p>
        </div>
      )}

      {surroundingsResult && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-xs font-bold uppercase tracking-wider text-teal-400">
                {surroundingsResult.environment_summary}
              </p>
              <p className="text-lg font-bold text-white mt-1">{surroundingsResult.spoken_description}</p>
            </div>
            <button
              type="button"
              onClick={() => void onSpeakResult(surroundingsResult.spoken_description)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Speak Again
            </button>
          </div>
          {surroundingsResult.detections.length > 0 && (
            <ul className="grid gap-2 sm:grid-cols-2">
              {surroundingsResult.detections.map((det, idx) => (
                <li
                  key={`${det.label}-${idx}`}
                  className="rounded-lg border border-navy-800 bg-navy-900 px-3 py-2 text-sm text-softblue-100"
                >
                  <strong className="text-white capitalize">{det.label}</strong> — {det.direction} ({Math.round(det.confidence * 100)}%)
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {obstacleResult && (
        <div
          className={`rounded-xl border-2 p-5 space-y-3 ${
            obstacleResult.path_clear
              ? 'border-teal-500/60 bg-navy-950'
              : 'border-red-400 bg-red-950/50'
          }`}
        >
          <div className="flex items-center justify-between gap-2">
            <p className="text-lg font-bold text-white">{obstacleResult.spoken_warning}</p>
            <button
              type="button"
              onClick={() => void onSpeakResult(obstacleResult.spoken_warning)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Speak Again
            </button>
          </div>
          {obstacleResult.warnings.length > 0 && (
            <ul className="space-y-1 text-sm text-red-100">
              {obstacleResult.warnings.map((w, idx) => (
                <li key={`${w.label}-${idx}`}>
                  • <strong className="capitalize">{w.label}</strong> ({w.direction}, {w.proximity.replace('_', ' ')})
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {ocrResult && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <h4 className="text-lg font-bold text-white flex items-center gap-2">
              <FileText className="h-5 w-5 text-teal-400" aria-hidden="true" />
              Extracted Text
            </h4>
            <button
              type="button"
              onClick={() => void onSpeakResult(ocrResult.spoken_text)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Read Aloud
            </button>
          </div>
          <pre className="whitespace-pre-wrap font-sans text-base text-softblue-100 bg-navy-900 rounded-lg p-4 border border-navy-800">
            {ocrResult.has_text ? ocrResult.extracted_text : ocrResult.spoken_text}
          </pre>
          {ocrResult.confidence_note && (
            <p className="text-xs text-softblue-300">{ocrResult.confidence_note}</p>
          )}
        </div>
      )}
    </section>
  );
};
