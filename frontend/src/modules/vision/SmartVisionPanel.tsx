import React, { useCallback, useEffect, useRef, useState } from 'react';
import axios from 'axios';
import {
  AlertTriangle,
  Camera,
  CameraOff,
  FileText,
  Loader2,
  Pause,
  Play,
  ScanEye,
  Square,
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
  DetectedObject,
  ObjectDetectionResponse,
  ObstacleDetectionResponse,
  OcrResponse,
  SurroundingsAnalysisResponse,
  VisionCapabilitiesResponse,
} from '../../types/vision';
import type { VisionLiveSignal } from '../voice/dashboardConversation';
import {
  getSharedCameraController,
  type CameraPermissionState,
} from './cameraCapture';

export type SmartVisionMode =
  | 'object_detection'
  | 'obstacle_detection'
  | 'surroundings'
  | 'read_text';

interface SmartVisionPanelProps {
  mode: SmartVisionMode;
  onSpeakResult: (text: string) => Promise<void>;
  onVisionUpdate?: (summary: string, detections?: DetectedObject[]) => void;
  onStopAndClose?: () => void;
  externalCaptureTrigger: number;
  liveSignal?: VisionLiveSignal | null;
}

export const SmartVisionPanel: React.FC<SmartVisionPanelProps> = ({
  mode,
  onSpeakResult,
  onVisionUpdate,
  onStopAndClose,
  externalCaptureTrigger,
  liveSignal = null,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef(getSharedCameraController());
  const lastTriggerRef = useRef<number>(externalCaptureTrigger);
  const lastSignalSeqRef = useRef<number>(0);
  const abortControllerRef = useRef<AbortController | null>(null);
  const inFlightRef = useRef(false);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSpokenSignatureRef = useRef<string>('');

  const [cameraState, setCameraState] = useState<CameraPermissionState>(() =>
    cameraRef.current.isActive ? 'active' : 'idle',
  );
  const [liveScanning, setLiveScanning] = useState(false);
  const [popupOpen, setPopupOpen] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [capabilities, setCapabilities] = useState<VisionCapabilitiesResponse | null>(null);

  const [objectResult, setObjectResult] = useState<ObjectDetectionResponse | null>(null);
  const [obstacleResult, setObstacleResult] = useState<ObstacleDetectionResponse | null>(null);
  const [surroundingsResult, setSurroundingsResult] = useState<SurroundingsAnalysisResponse | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrResponse | null>(null);

  const cancelInFlight = useCallback(() => {
    if (liveTimerRef.current) {
      clearTimeout(liveTimerRef.current);
      liveTimerRef.current = null;
    }
    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
      abortControllerRef.current = null;
    }
    inFlightRef.current = false;
  }, []);

  useEffect(() => {
    fetchVisionCapabilities()
      .then(setCapabilities)
      .catch(() => setCapabilities(null));

    if (cameraRef.current.isActive) {
      setCameraState('active');
      void cameraRef.current.attachToVideo(videoRef.current);
    }

    return () => {
      cancelInFlight();
    };
  }, [cancelInFlight]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden && liveScanning) {
        setLiveScanning(false);
        cancelInFlight();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, [liveScanning, cancelInFlight]);

  useEffect(() => {
    setCameraError(null);
    lastSpokenSignatureRef.current = '';
    cancelInFlight();
    if (cameraRef.current.isActive) {
      setCameraState('active');
      void cameraRef.current.attachToVideo(videoRef.current);
    }
  }, [mode, cancelInFlight]);

  const ensureCameraStarted = useCallback(
    async (announceReady = false): Promise<boolean> => {
      if (cameraRef.current.isActive) {
        setCameraState('active');
        await cameraRef.current.attachToVideo(videoRef.current);
        return true;
      }
      setCameraState('starting');
      setCameraError(null);
      try {
        await cameraRef.current.start(videoRef.current);
        setCameraState('active');
        if (announceReady) {
          await onSpeakResult('Camera is active. Live scanning or manual capture is ready.');
        }
        return true;
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to access camera.';
        setCameraState(msg.toLowerCase().includes('permission') ? 'denied' : 'error');
        setCameraError(msg);
        setLiveScanning(false);
        await onSpeakResult(msg);
        return false;
      }
    },
    [onSpeakResult],
  );

  useEffect(() => {
    if (cameraRef.current.isActive && videoRef.current) {
      void cameraRef.current.attachToVideo(videoRef.current);
    }
  }, [popupOpen, cameraState]);

  const handleStartCamera = async () => {
    setPopupOpen(true);
    await ensureCameraStarted(true);
  };

  const handleStopCamera = useCallback(() => {
    setLiveScanning(false);
    setPopupOpen(false);
    cancelInFlight();
    cameraRef.current.stop(videoRef.current);
    setCameraState('idle');
  }, [cancelInFlight]);

  const analyzeBlob = useCallback(
    async (
      blob: Blob,
      options: { isLive?: boolean; ocrFeatureType?: 'TEXT_DETECTION' | 'DOCUMENT_TEXT_DETECTION' } = {},
    ) => {
      const { isLive = false, ocrFeatureType = 'DOCUMENT_TEXT_DETECTION' } = options;
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      setIsAnalyzing(true);
      setCameraError(null);

      const controller = new AbortController();
      abortControllerRef.current = controller;

      try {
        let speechText = '';
        let signature = '';

        if (mode === 'object_detection') {
          const res = await detectObjectsInImage(blob, controller.signal);
          setObjectResult(res);
          setObstacleResult(null);
          setSurroundingsResult(null);
          setOcrResult(null);
          speechText = res.spoken_summary;
          onVisionUpdate?.(res.spoken_summary, res.detections);
          signature = res.detections.map((d) => `${d.label}:${d.direction}`).join('|') || 'none';
        } else if (mode === 'obstacle_detection') {
          const res = await detectObstaclesInImage(blob, controller.signal);
          setObstacleResult(res);
          setObjectResult(null);
          setSurroundingsResult(null);
          setOcrResult(null);
          speechText = res.spoken_warning;
          signature = res.path_clear
            ? 'clear'
            : res.warnings.map((w) => `${w.label}:${w.direction}`).join('|');
        } else if (mode === 'surroundings') {
          const res = await analyzeSurroundingsInImage(blob, controller.signal);
          setSurroundingsResult(res);
          setObjectResult(null);
          setObstacleResult(null);
          setOcrResult(null);
          speechText = res.spoken_description;
          onVisionUpdate?.(res.spoken_description, res.detections);
          signature = res.detections.map((d) => `${d.label}:${d.direction}`).join('|') || 'empty';
        } else {
          const res = await extractTextFromImage(blob, {
            featureType: ocrFeatureType,
            signal: controller.signal,
          });
          setOcrResult(res);
          setObjectResult(null);
          setObstacleResult(null);
          setSurroundingsResult(null);
          speechText = res.spoken_text;
          signature = res.has_text ? res.extracted_text.trim().toLowerCase() : 'no_text';
        }

        const shouldSpeak =
          !isLive ||
          (signature !== 'none' &&
            signature !== 'empty' &&
            signature !== 'no_text' &&
            signature !== lastSpokenSignatureRef.current);

        if (shouldSpeak && speechText) {
          lastSpokenSignatureRef.current = signature;
          await onSpeakResult(speechText);
        }
      } catch (err) {
        if (controller.signal.aborted || axios.isCancel(err)) {
          return;
        }
        const msg = err instanceof Error ? err.message : 'Smart Vision analysis failed.';
        setCameraError(msg);
        if (isLive && (msg.toLowerCase().includes('not configured') || msg.toLowerCase().includes('quota'))) {
          setLiveScanning(false);
        }
        await onSpeakResult(msg);
      } finally {
        if (abortControllerRef.current === controller) {
          abortControllerRef.current = null;
        }
        inFlightRef.current = false;
        setIsAnalyzing(false);
      }
    },
    [mode, onSpeakResult],
  );

  useEffect(() => {
    if (!liveScanning || cameraState !== 'active') return;
    let active = true;

    const runCycle = async () => {
      if (!active || !liveScanning || !cameraRef.current.isActive) return;
      try {
        const frameBlob = await cameraRef.current.captureFrameBlob(videoRef.current, {
          maxDimension: mode === 'read_text' ? 800 : 640,
          quality: 0.72,
        });
        if (!active) return;
        await analyzeBlob(frameBlob, {
          isLive: true,
          ocrFeatureType: mode === 'read_text' ? 'TEXT_DETECTION' : 'DOCUMENT_TEXT_DETECTION',
        });
      } catch {
        // Skip frame if video stream is still warming up
      }
      if (active && liveScanning) {
        const intervalMs = mode === 'read_text' ? 3000 : 2200;
        liveTimerRef.current = setTimeout(() => {
          void runCycle();
        }, intervalMs);
      }
    };

    liveTimerRef.current = setTimeout(() => {
      void runCycle();
    }, 350);

    return () => {
      active = false;
      if (liveTimerRef.current) {
        clearTimeout(liveTimerRef.current);
        liveTimerRef.current = null;
      }
    };
  }, [liveScanning, cameraState, mode, analyzeBlob]);

  useEffect(() => {
    if (!liveSignal || liveSignal.seq === lastSignalSeqRef.current) return;
    lastSignalSeqRef.current = liveSignal.seq;

    if (liveSignal.action === 'start_live' || liveSignal.action === 'resume') {
      setPopupOpen(true);
      void (async () => {
        const ok = await ensureCameraStarted(false);
        if (ok) {
          setLiveScanning(true);
        }
      })();
    } else if (liveSignal.action === 'pause') {
      setLiveScanning(false);
      cancelInFlight();
    } else if (liveSignal.action === 'stop') {
      handleStopCamera();
    }
  }, [liveSignal, ensureCameraStarted, cancelInFlight, handleStopCamera]);

  const handleCaptureAndAnalyze = async () => {
    if (!cameraRef.current.isActive) {
      const msg = 'Camera is not started yet. Start the camera or upload an image file.';
      setCameraError(msg);
      await onSpeakResult(msg);
      return;
    }

    try {
      const frameBlob = await cameraRef.current.captureFrameBlob(videoRef.current, {
        maxDimension: 1024,
        quality: 0.84,
      });
      await analyzeBlob(frameBlob, {
        isLive: false,
        ocrFeatureType: mode === 'read_text' ? 'DOCUMENT_TEXT_DETECTION' : 'TEXT_DETECTION',
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not capture camera frame.';
      setCameraError(msg);
      await onSpeakResult(msg);
    }
  };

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
    setLiveScanning(false);
    await analyzeBlob(file, {
      isLive: false,
      ocrFeatureType: 'DOCUMENT_TEXT_DETECTION',
    });
  };

  const title =
    mode === 'object_detection'
      ? 'YOLO Object Detection'
      : mode === 'obstacle_detection'
        ? 'Path Obstacle Awareness'
        : mode === 'surroundings'
          ? 'Surroundings Scene Description'
          : 'Document & Signboard Reader (OCR)';

  const activeStatusLabel = cameraError
    ? `Error: ${cameraError}`
    : isAnalyzing
      ? 'Analyzing camera frame...'
      : cameraState === 'starting'
        ? 'Requesting camera permission & starting video...'
        : liveScanning
          ? 'Live scanning active · Spoken updates enabled'
          : cameraState === 'active'
            ? 'Camera active · Ready'
            : 'Camera idle';

  const latestSummaryText =
    objectResult?.spoken_summary ??
    obstacleResult?.spoken_warning ??
    surroundingsResult?.spoken_description ??
    (ocrResult ? (ocrResult.has_text ? ocrResult.extracted_text : ocrResult.spoken_text) : null);

  return (
    <section
      aria-label={title}
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5 text-white"
    >
      {popupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`${title} live camera popup`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/90 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl rounded-2xl border-2 border-teal-400 bg-navy-900 p-5 shadow-2xl space-y-4 text-white max-h-[92vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-teal-400">
                  Live Camera Popup · Audio Guidance Active
                </p>
                <h3 className="text-xl font-extrabold text-white">{title}</h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleStopCamera();
                  onStopAndClose?.();
                }}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-base font-bold text-white hover:bg-red-500 transition-colors"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                Stop Scanning
              </button>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-navy-700 bg-navy-950 px-4 py-2.5 text-sm">
              <span className="font-semibold text-teal-300">{activeStatusLabel}</span>
              <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-softblue-200">
                <Volume2 className="h-4 w-4 text-teal-400" aria-hidden="true" />
                Say “Stop scanning” anytime
              </span>
            </div>

            <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Live camera preview"
                className={`w-full max-h-72 object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
              />
              {cameraState !== 'active' && (
                <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center text-softblue-200">
                  {cameraState === 'starting' ? (
                    <Loader2 className="h-10 w-10 animate-spin text-teal-400" aria-hidden="true" />
                  ) : (
                    <Camera className="h-10 w-10 text-teal-400" aria-hidden="true" />
                  )}
                  <p className="text-base font-medium">{activeStatusLabel}</p>
                </div>
              )}
            </div>

            {latestSummaryText && (
              <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-400">
                  Detected Output
                </p>
                <p className="text-base font-bold text-white whitespace-pre-wrap">
                  {latestSummaryText}
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => setLiveScanning((prev) => !prev)}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-teal-400 bg-teal-950 px-4 py-2 text-sm font-bold text-teal-200 hover:bg-teal-900"
              >
                {liveScanning ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
                {liveScanning ? 'Pause Live' : 'Resume Live'}
              </button>
              <button
                type="button"
                onClick={() => void handleCaptureAndAnalyze()}
                disabled={isAnalyzing || cameraState !== 'active'}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60"
              >
                <ScanEye className="h-4 w-4" />
                Capture Once
              </button>
            </div>
          </div>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
            Smart Vision Module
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

      {/* Camera Preview (inline fallback when popup is closed) */}
      {!popupOpen && (
        <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            aria-label="Live camera preview"
            className={`w-full max-h-80 object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
          />
          {cameraState !== 'active' && (
            <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center text-softblue-200">
              <Camera className="h-10 w-10 text-teal-400" aria-hidden="true" />
              <p className="text-base font-medium">
                Camera is currently off. Say <strong>“Start live scanning”</strong> or select <strong>Start Camera</strong>.
              </p>
            </div>
          )}
        </div>
      )}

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
              onClick={() => setLiveScanning((prev) => !prev)}
              className={`flex min-h-[54px] items-center justify-center gap-2 rounded-xl border-2 px-5 py-3 text-base font-bold transition-colors ${
                liveScanning
                  ? 'border-teal-400 bg-teal-950 text-teal-200 hover:bg-teal-900'
                  : 'border-softblue-300/40 bg-navy-950 text-white hover:border-teal-400'
              }`}
            >
              {liveScanning ? (
                <>
                  <Pause className="h-5 w-5" aria-hidden="true" />
                  Pause Live
                </>
              ) : (
                <>
                  <Play className="h-5 w-5" aria-hidden="true" />
                  Start Live
                </>
              )}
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
