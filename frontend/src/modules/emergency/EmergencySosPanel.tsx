import React, { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  MapPin,
  MessageSquare,
  PhoneCall,
  Radio,
  Share2,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import {
  cancelEmergencySos,
  fetchEmergencyCapabilities,
  listEmergencyHistory,
  updateEmergencyLiveLocation,
} from '../../services/apiClient';
import type { EmergencyContact } from '../../types/auth';
import type {
  EmergencyCapabilitiesResponse,
  EmergencySosRecord,
} from '../../types/emergency';
import { watchLiveGeoCoordinates } from './geolocation';

interface EmergencySosPanelProps {
  idToken: string | null;
  emergencyContacts: EmergencyContact[];
  countdownActive: boolean;
  countdownSeconds: number;
  activeAlert: EmergencySosRecord | null;
  onStartCountdown: () => void;
  onCancelCountdown: () => void;
  onSendNow: () => Promise<void>;
  onAlertUpdated: (record: EmergencySosRecord) => void;
  onSpeakStatus: (text: string) => Promise<void>;
}

export const EmergencySosPanel: React.FC<EmergencySosPanelProps> = ({
  idToken,
  emergencyContacts,
  countdownActive,
  countdownSeconds,
  activeAlert,
  onStartCountdown,
  onCancelCountdown,
  onSendNow,
  onAlertUpdated,
  onSpeakStatus,
}) => {
  const [capabilities, setCapabilities] = useState<EmergencyCapabilitiesResponse | null>(null);
  const [history, setHistory] = useState<EmergencySosRecord[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [liveGpsNote, setLiveGpsNote] = useState<string | null>(null);
  const lastLocationPushRef = useRef<number>(0);

  useEffect(() => {
    fetchEmergencyCapabilities()
      .then(setCapabilities)
      .catch(() => setCapabilities(null));
  }, []);

  useEffect(() => {
    if (!idToken) return;
    listEmergencyHistory(idToken)
      .then(setHistory)
      .catch(() => {
        // Ignore if Firestore unconfigured
      });
  }, [idToken, activeAlert?.id]);

  // Stream live GPS updates while an SOS alert is active
  const isAlertActive =
    Boolean(activeAlert) && activeAlert?.status !== 'cancelled_by_user';

  useEffect(() => {
    if (!isAlertActive || !activeAlert || !idToken) {
      setLiveGpsNote(null);
      return;
    }

    setLiveGpsNote('Live GPS tracking active for emergency response.');
    const stopWatch = watchLiveGeoCoordinates(
      (coords) => {
        const now = Date.now();
        if (now - lastLocationPushRef.current < 8000) return;
        lastLocationPushRef.current = now;
        void updateEmergencyLiveLocation(idToken, activeAlert.id, coords)
          .then((updated) => {
            onAlertUpdated(updated);
            setLiveGpsNote(
              `Live GPS updated (${coords.latitude.toFixed(5)}, ${coords.longitude.toFixed(5)})`,
            );
          })
          .catch(() => {
            // Keep existing alert state if transient update fails
          });
      },
      (gpsErr) => {
        setLiveGpsNote(`GPS status: ${gpsErr}`);
      },
    );

    return () => {
      stopWatch();
    };
  }, [isAlertActive, activeAlert?.id, idToken]);

  const hotline =
    activeAlert?.emergency_service_number ?? capabilities?.emergency_service_number ?? '112';

  const handleCancelRecordedAlert = async () => {
    if (!idToken || !activeAlert) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await cancelEmergencySos(idToken, activeAlert.id);
      onAlertUpdated(updated);
      await onSpeakStatus('Emergency alert marked as cancelled.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to cancel alert.');
    } finally {
      setBusy(false);
    }
  };

  const handleNativeShare = async () => {
    if (!activeAlert || typeof navigator === 'undefined' || !navigator.share) return;
    const coordsText = activeAlert.coordinates
      ? `GPS: ${activeAlert.coordinates.latitude.toFixed(6)}, ${activeAlert.coordinates.longitude.toFixed(6)}`
      : '';
    try {
      await navigator.share({
        title: 'Trinetra Emergency SOS',
        text: `Emergency SOS from ${activeAlert.user_name}. ${coordsText} ${activeAlert.location_url ?? ''}`.trim(),
        url: activeAlert.location_url ?? undefined,
      });
    } catch {
      // User dismissed share sheet
    }
  };

  return (
    <section
      aria-label="Emergency SOS Assistance"
      className="rounded-2xl border-2 border-red-400 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-red-300">
            Phase 6 · Emergency SOS &amp; Live GPS Response
          </p>
          <h3 className="text-2xl font-bold text-white mt-1">
            Emergency Alert &amp; Live GPS Tracking
          </h3>
        </div>

        <a
          href={`tel:${hotline}`}
          className="inline-flex min-h-[54px] items-center gap-2 rounded-xl bg-red-700 px-5 py-3 text-base font-extrabold text-white hover:bg-red-600 transition-colors"
        >
          <PhoneCall className="h-5 w-5" aria-hidden="true" />
          Call Emergency Services ({hotline})
        </a>
      </div>

      {/* Accidental-trigger 5-second countdown */}
      {countdownActive && (
        <div
          role="alert"
          aria-live="assertive"
          className="rounded-2xl border-2 border-red-400 bg-red-950/80 p-5 space-y-4"
        >
          <div className="flex items-center gap-3">
            <AlertTriangle className="h-8 w-8 text-red-300 animate-pulse" aria-hidden="true" />
            <div>
              <p className="text-xl font-extrabold text-white">
                Sending SOS Alert in {countdownSeconds}s
              </p>
              <p className="text-base text-red-100">
                Say “Cancel” or press Cancel SOS immediately if this was accidental.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onCancelCountdown}
              className="flex min-h-[54px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-white bg-navy-950 px-5 py-3 text-lg font-bold text-white hover:bg-navy-800"
            >
              <XCircle className="h-5 w-5" aria-hidden="true" />
              Cancel SOS (Accidental Trigger)
            </button>
            <button
              type="button"
              onClick={() => void onSendNow()}
              className="flex min-h-[54px] items-center justify-center gap-2 rounded-xl bg-red-700 px-6 py-3 text-lg font-bold text-white hover:bg-red-600"
            >
              Send Immediately
            </button>
          </div>
        </div>
      )}

      {/* Manual trigger when not currently in countdown */}
      {!countdownActive && (
        <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-navy-700 bg-navy-950 p-4">
          <div className="space-y-1">
            <p className="text-base font-bold text-white">
              Registered Emergency Contacts: {emergencyContacts.length}
            </p>
            <p className="text-sm text-softblue-200">
              {emergencyContacts.length > 0
                ? emergencyContacts.map((c) => `${c.name} (${c.phone_number})`).join(', ')
                : 'No emergency contact saved yet. Add one in My Profile.'}
            </p>
          </div>
          <button
            type="button"
            onClick={onStartCountdown}
            className="inline-flex min-h-[54px] items-center gap-2 rounded-xl bg-red-700 px-6 py-3 text-base font-bold text-white hover:bg-red-600"
          >
            <ShieldAlert className="h-5 w-5" aria-hidden="true" />
            Trigger Emergency SOS (5s Safety Countdown)
          </button>
        </div>
      )}

      {error && (
        <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-base text-red-100">
          {error}
        </div>
      )}

      {/* Active SOS Delivery & Live GPS Report */}
      {activeAlert && (
        <div className="rounded-xl border-2 border-teal-500/60 bg-navy-950 p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`rounded-full px-3 py-1 text-xs font-bold uppercase ${
                  activeAlert.status === 'active_delivered'
                    ? 'bg-teal-700 text-white'
                    : activeAlert.status === 'cancelled_by_user'
                      ? 'bg-navy-800 text-softblue-200'
                      : 'bg-red-900 text-red-100'
                }`}
              >
                {activeAlert.status.replace(/_/g, ' ')}
              </span>

              {isAlertActive && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-teal-400/60 bg-navy-900 px-3 py-1 text-xs font-semibold text-teal-300">
                  <Radio className="h-3.5 w-3.5 animate-pulse" aria-hidden="true" />
                  Live GPS Active
                </span>
              )}
            </div>

            {activeAlert.status !== 'cancelled_by_user' && (
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleCancelRecordedAlert()}
                className="min-h-[44px] rounded-lg border border-softblue-300/40 bg-navy-900 px-4 py-2 text-sm font-semibold text-white hover:border-teal-400"
              >
                Mark Alert Cancelled / Safe
              </button>
            )}
          </div>

          <p className="text-lg font-bold text-white">{activeAlert.spoken_result}</p>

          {activeAlert.coordinates && (
            <div className="rounded-lg border border-navy-800 bg-navy-900 p-3 space-y-1 text-sm">
              <p className="font-semibold text-teal-300 flex items-center gap-2">
                <MapPin className="h-4 w-4 shrink-0" aria-hidden="true" />
                Live GPS Coordinates: {activeAlert.coordinates.latitude.toFixed(6)},{' '}
                {activeAlert.coordinates.longitude.toFixed(6)}
                {activeAlert.coordinates.accuracy_meters
                  ? ` (±${Math.round(activeAlert.coordinates.accuracy_meters)}m)`
                  : ''}
              </p>
              <div className="flex flex-wrap gap-4 pt-1">
                {activeAlert.location_url && (
                  <a
                    href={activeAlert.location_url}
                    target="_blank"
                    rel="noreferrer"
                    className="underline text-softblue-200 hover:text-white"
                  >
                    OpenStreetMap Pin
                  </a>
                )}
                <a
                  href={`geo:${activeAlert.coordinates.latitude},${activeAlert.coordinates.longitude}`}
                  className="underline text-softblue-200 hover:text-white"
                >
                  Open in Device GPS App
                </a>
              </div>
              {liveGpsNote && <p className="text-xs text-softblue-300">{liveGpsNote}</p>}
            </div>
          )}

          {activeAlert.dispatch_results.length > 0 && (
            <ul className="space-y-2">
              {activeAlert.dispatch_results.map((res) => (
                <li
                  key={res.phone_number}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-navy-800 bg-navy-900 px-4 py-3 text-sm"
                >
                  <div>
                    <p className="font-bold text-white flex items-center gap-1.5">
                      {res.delivery_confirmed ? (
                        <CheckCircle2 className="h-4 w-4 text-teal-400" aria-hidden="true" />
                      ) : (
                        <AlertTriangle className="h-4 w-4 text-red-300" aria-hidden="true" />
                      )}
                      {res.contact_name} ({res.phone_number})
                    </p>
                    <p className="text-softblue-200">{res.detail}</p>
                  </div>

                  <a
                    href={`sms:${res.phone_number}?body=${encodeURIComponent(
                      `EMERGENCY SOS from ${activeAlert.user_name}. ${
                        activeAlert.coordinates
                          ? `GPS: ${activeAlert.coordinates.latitude.toFixed(6)},${activeAlert.coordinates.longitude.toFixed(6)} `
                          : ''
                      }${activeAlert.location_url ?? ''}`.trim(),
                    )}`}
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-500"
                  >
                    <MessageSquare className="h-4 w-4" aria-hidden="true" />
                    Send Device SMS
                  </a>
                </li>
              ))}
            </ul>
          )}

          {typeof navigator !== 'undefined' && typeof navigator.share === 'function' && (
            <button
              type="button"
              onClick={() => void handleNativeShare()}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-teal-400/60 bg-navy-900 px-4 py-2 text-sm font-semibold text-teal-300"
            >
              <Share2 className="h-4 w-4" aria-hidden="true" />
              Share Live Location
            </button>
          )}
        </div>
      )}

      {history.length > 0 && (
        <div className="border-t border-navy-800 pt-3 text-sm text-softblue-200">
          Past recorded SOS incidents: <strong className="text-white">{history.length}</strong>
        </div>
      )}
    </section>
  );
};
