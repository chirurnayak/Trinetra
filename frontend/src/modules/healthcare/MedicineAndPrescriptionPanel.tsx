import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkCheck,
  Camera,
  CameraOff,
  Loader2,
  Pill,
  ShieldAlert,
  Square,
  Upload,
  Volume2,
} from 'lucide-react';
import {
  identifyMedicineImage,
  listPrescriptions,
  readPrescriptionImage,
  savePrescription,
} from '../../services/apiClient';
import type {
  MedicineIdentificationResponse,
  PrescriptionReadResponse,
  PrescriptionRecord,
} from '../../types/healthcare';
import { getSharedCameraController, type CameraPermissionState } from '../vision/cameraCapture';
import type { VisionLiveSignal } from '../voice/dashboardConversation';

export type MedicineVisionMode = 'medicine_assistance' | 'prescription_reader';

interface MedicineAndPrescriptionPanelProps {
  mode: MedicineVisionMode;
  idToken: string | null;
  onSpeakResult: (text: string) => Promise<void>;
  onStopAndClose?: () => void;
  externalCaptureTrigger: number;
  liveSignal?: VisionLiveSignal | null;
}

export const MedicineAndPrescriptionPanel: React.FC<MedicineAndPrescriptionPanelProps> = ({
  mode,
  idToken,
  onSpeakResult,
  onStopAndClose,
  externalCaptureTrigger,
  liveSignal = null,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef(getSharedCameraController());
  const lastTriggerRef = useRef<number>(externalCaptureTrigger);
  const lastSignalSeqRef = useRef<number>(0);

  const [cameraState, setCameraState] = useState<CameraPermissionState>(() =>
    cameraRef.current.isActive ? 'active' : 'idle',
  );
  const [popupOpen, setPopupOpen] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [medicineResult, setMedicineResult] = useState<MedicineIdentificationResponse | null>(null);
  const [rxResult, setRxResult] = useState<PrescriptionReadResponse | null>(null);
  const [savedRx, setSavedRx] = useState<PrescriptionRecord[]>([]);
  const [saveSuccess, setSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    if (!idToken) return;
    listPrescriptions(idToken)
      .then(setSavedRx)
      .catch(() => {
        // Handled cleanly when user scans or saves
      });
  }, [idToken]);

  useEffect(() => {
    return () => {
      cameraRef.current.stop(videoRef.current);
    };
  }, []);

  useEffect(() => {
    if (cameraRef.current.isActive && videoRef.current) {
      void cameraRef.current.attachToVideo(videoRef.current);
    }
  }, [popupOpen, cameraState]);

  const handleStartCamera = async () => {
    setPopupOpen(true);
    setCameraState('starting');
    setError(null);
    try {
      await cameraRef.current.start(videoRef.current);
      setCameraState('active');
      await onSpeakResult(
        'Camera active. Hold the medicine packaging or prescription steady, then say Scan or press Capture.',
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to start camera.';
      setCameraState('error');
      setError(msg);
      await onSpeakResult(msg);
    }
  };

  const handleStopCamera = () => {
    setPopupOpen(false);
    cameraRef.current.stop(videoRef.current);
    setCameraState('idle');
  };

  const analyzeImage = async (blob: Blob) => {
    if (!idToken) {
      const msg = 'Authentication token is missing. Please sign in again.';
      setError(msg);
      await onSpeakResult(msg);
      return;
    }

    setBusy(true);
    setError(null);
    setSaveSuccess(null);
    try {
      if (mode === 'medicine_assistance') {
        const res = await identifyMedicineImage(idToken, blob);
        setMedicineResult(res);
        setRxResult(null);
        await onSpeakResult(res.spoken_summary);
      } else {
        const res = await readPrescriptionImage(idToken, blob);
        setRxResult(res);
        setMedicineResult(null);
        await onSpeakResult(res.spoken_summary);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to analyze healthcare image.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCapture = async () => {
    if (!cameraRef.current.isActive) {
      const msg = 'Start the camera or upload an image first.';
      setError(msg);
      await onSpeakResult(msg);
      return;
    }
    try {
      const blob = await cameraRef.current.captureFrameBlob(videoRef.current);
      await analyzeImage(blob);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Camera capture failed.';
      setError(msg);
      await onSpeakResult(msg);
    }
  };

  useEffect(() => {
    if (!liveSignal || liveSignal.seq === lastSignalSeqRef.current) return;
    lastSignalSeqRef.current = liveSignal.seq;

    if (liveSignal.action === 'start_live' || liveSignal.action === 'resume') {
      setPopupOpen(true);
      setCameraState('starting');
      setError(null);
      void (async () => {
        try {
          await cameraRef.current.start(videoRef.current);
          setCameraState('active');
          await new Promise((r) => setTimeout(r, 700));
          if (cameraRef.current.isActive && videoRef.current) {
            const blob = await cameraRef.current.captureFrameBlob(videoRef.current, {
              maxDimension: 1024,
              quality: 0.84,
            });
            await analyzeImage(blob);
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'Unable to start camera.';
          setCameraState('error');
          setError(msg);
          await onSpeakResult(msg);
        }
      })();
    } else if (liveSignal.action === 'stop') {
      handleStopCamera();
    }
  });

  useEffect(() => {
    if (externalCaptureTrigger !== lastTriggerRef.current) {
      lastTriggerRef.current = externalCaptureTrigger;
      void handleCapture();
    }
  });

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = '';
    if (!file) return;
    await analyzeImage(file);
  };

  const handleSavePrescription = async () => {
    if (!idToken || !rxResult) return;
    setBusy(true);
    setError(null);
    try {
      const saved = await savePrescription(idToken, {
        raw_text: rxResult.raw_text,
        medicines: rxResult.medicines,
      });
      setSavedRx((prev) => [saved, ...prev]);
      const msg = 'Prescription saved for future medicine packaging checks.';
      setSaveSuccess(msg);
      await onSpeakResult(msg);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save prescription.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label={mode === 'medicine_assistance' ? 'Medicine Identification' : 'Prescription Reader'}
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      {popupOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Healthcare live camera popup"
          className="fixed inset-0 z-50 flex items-center justify-center bg-navy-950/90 p-4 backdrop-blur-sm"
        >
          <div className="w-full max-w-2xl rounded-2xl border-2 border-teal-400 bg-navy-900 p-5 shadow-2xl space-y-4 text-white max-h-[92vh] overflow-y-auto">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-teal-400">
                  Healthcare Camera Popup · Audio Guidance Active
                </p>
                <h3 className="text-xl font-extrabold text-white">
                  {mode === 'medicine_assistance'
                    ? 'Medicine Packaging Identification'
                    : 'Prescription Reader'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => {
                  handleStopCamera();
                  onStopAndClose?.();
                }}
                className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-red-600 px-5 py-2.5 text-base font-bold text-white hover:bg-red-500"
              >
                <Square className="h-4 w-4 fill-current" aria-hidden="true" />
                Stop Scanning
              </button>
            </div>

            <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
              <video
                ref={videoRef}
                autoPlay
                playsInline
                muted
                aria-label="Healthcare camera preview"
                className={`w-full max-h-72 object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
              />
              {cameraState !== 'active' && (
                <div className="flex flex-col items-center justify-center gap-2 py-12 px-4 text-center text-softblue-200">
                  {cameraState === 'starting' ? (
                    <Loader2 className="h-10 w-10 animate-spin text-teal-400" aria-hidden="true" />
                  ) : (
                    <Pill className="h-9 w-9 text-teal-400" aria-hidden="true" />
                  )}
                  <p className="text-base">{error ?? 'Starting camera for healthcare scan...'}</p>
                </div>
              )}
            </div>

            {(medicineResult || rxResult) && (
              <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-4 space-y-2">
                <p className="text-xs font-bold uppercase tracking-wider text-teal-400">
                  Extracted Result
                </p>
                <p className="text-base font-bold text-white">
                  {medicineResult?.spoken_summary ?? rxResult?.spoken_summary}
                </p>
              </div>
            )}

            <div className="flex flex-wrap gap-3">
              <button
                type="button"
                onClick={() => void handleCapture()}
                disabled={busy || cameraState !== 'active'}
                className="inline-flex min-h-[48px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-60"
              >
                {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
                {busy ? 'Analyzing...' : 'Scan Again'}
              </button>
            </div>
          </div>
        </div>
      )}

      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
          Healthcare Assistance
        </p>
        <h3 className="text-2xl font-bold text-white mt-1">
          {mode === 'medicine_assistance'
            ? 'Medicine Packaging Identification'
            : 'Prescription Reader'}
        </h3>
        <p className="mt-1 text-sm text-softblue-200">
          Safety Notice: Trinetra never prescribes medication or recommends dosage changes. Always confirm unclear instructions with a doctor or pharmacist.
        </p>
      </div>

      {!popupOpen && (
        <div className="overflow-hidden rounded-xl border border-navy-700 bg-navy-950">
          <video
            ref={videoRef}
            playsInline
            muted
            aria-label="Healthcare camera preview"
            className={`w-full max-h-72 object-cover ${cameraState === 'active' ? 'block' : 'hidden'}`}
          />
          {cameraState !== 'active' && (
            <div className="flex flex-col items-center justify-center gap-2 py-10 px-4 text-center text-softblue-200">
              <Pill className="h-9 w-9 text-teal-400" aria-hidden="true" />
              <p className="text-base">
                Start the camera or upload a photo of your {mode === 'medicine_assistance' ? 'medicine packaging' : 'prescription'}.
              </p>
            </div>
          )}
        </div>
      )}

      <div className="flex flex-wrap gap-3">
        {cameraState !== 'active' ? (
          <button
            type="button"
            onClick={() => void handleStartCamera()}
            className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-base font-bold text-white hover:bg-teal-500"
          >
            <Camera className="h-5 w-5" aria-hidden="true" />
            Start Camera
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={() => void handleCapture()}
              disabled={busy}
              className="flex min-h-[52px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-3 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60"
            >
              {busy && <Loader2 className="h-5 w-5 animate-spin" aria-hidden="true" />}
              {busy ? 'Reading...' : 'Capture & Read'}
            </button>
            <button
              type="button"
              onClick={handleStopCamera}
              className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border border-red-400/60 bg-navy-950 px-5 py-3 text-base font-bold text-red-100"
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
          onChange={(e) => void handleFileChange(e)}
          className="sr-only"
          id="healthcare-upload-input"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl border-2 border-softblue-300/40 bg-navy-950 px-5 py-3 text-base font-semibold text-white hover:border-teal-400"
        >
          <Upload className="h-5 w-5" aria-hidden="true" />
          Upload Image
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-base text-red-100 flex items-start gap-2"
        >
          <AlertTriangle className="h-5 w-5 shrink-0 mt-0.5" aria-hidden="true" />
          <span>{error}</span>
        </div>
      )}

      {medicineResult && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="rounded-full border border-teal-400/60 bg-navy-900 px-3 py-1 text-xs font-bold uppercase text-teal-300">
              {medicineResult.prescription_match_status.replace(/_/g, ' ')}
            </span>
            <button
              type="button"
              onClick={() => void onSpeakResult(medicineResult.spoken_summary)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Read Aloud
            </button>
          </div>
          <p className="text-lg font-bold text-white">{medicineResult.spoken_summary}</p>
          {medicineResult.packaging_details && (
            <p className="text-sm text-softblue-200">
              Label Details: {medicineResult.packaging_details}
            </p>
          )}
          <p className="text-xs text-softblue-300">{medicineResult.safety_notice}</p>
        </div>
      )}

      {rxResult && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-lg font-bold text-white">{rxResult.spoken_summary}</p>
            <button
              type="button"
              onClick={() => void onSpeakResult(rxResult.spoken_summary)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-navy-700 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-teal-300"
            >
              <Volume2 className="h-4 w-4" aria-hidden="true" />
              Read Aloud
            </button>
          </div>

          {rxResult.has_uncertain_sections && (
            <div className="rounded-lg border border-red-400/70 bg-red-950/60 p-3 text-sm text-red-100 flex items-center gap-2">
              <ShieldAlert className="h-4 w-4 shrink-0" aria-hidden="true" />
              <span>{rxResult.verification_warning}</span>
            </div>
          )}

          {rxResult.medicines.length > 0 && (
            <ul className="space-y-2">
              {rxResult.medicines.map((item, idx) => (
                <li
                  key={`${item.medicine_name}-${idx}`}
                  className="rounded-lg border border-navy-800 bg-navy-900 px-4 py-2 text-sm text-softblue-100"
                >
                  <strong className="text-white">{item.medicine_name}</strong> — {item.dosage_instruction}
                  {item.uncertain && (
                    <span className="ml-2 text-xs font-bold text-red-300">(Uncertain)</span>
                  )}
                </li>
              ))}
            </ul>
          )}

          <button
            type="button"
            onClick={() => void handleSavePrescription()}
            disabled={busy || !rxResult.raw_text.trim()}
            className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-50"
          >
            <BookmarkCheck className="h-5 w-5" aria-hidden="true" />
            Save Prescription for Medicine Checks
          </button>

          {saveSuccess && <p className="text-sm font-semibold text-teal-300">{saveSuccess}</p>}
        </div>
      )}

      <div className="text-sm text-softblue-200 border-t border-navy-800 pt-3">
        Saved Prescriptions: <strong className="text-white">{savedRx.length}</strong>
      </div>
    </section>
  );
};
