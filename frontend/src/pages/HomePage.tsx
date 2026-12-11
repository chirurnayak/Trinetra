import React, { useEffect, useRef, useState } from 'react';
import { Keyboard, ShieldCheck } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { AccessibleCommandBar } from '../components/AccessibleCommandBar';
import { AppHeader } from '../components/AppHeader';
import { AuthStepPanel } from '../components/AuthStepPanel';
import { VoiceLogPanel } from '../components/VoiceLogPanel';
import { VoiceStatusPanel } from '../components/VoiceStatusPanel';
import { useAuth } from '../context/AuthContext';
import { useVoiceEngine } from '../hooks/useVoiceEngine';
import { fetchBackendHealth, type BackendHealthResponse } from '../services/apiClient';

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const {
    snapshot,
    startVoiceSession,
    listenNow,
    interruptSpeech,
    stopListening,
    submitTextCommand,
    repeatLastPrompt,
    requestMicAccess,
    clearLogs,
  } = useVoiceEngine();

  const { controller: authController, authSnapshot } = useAuth();

  const [backendHealth, setBackendHealth] = useState<BackendHealthResponse | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const autoStartedRef = useRef(false);

  useEffect(() => {
    if (authSnapshot.mode === 'authenticated' && authSnapshot.userProfile) {
      navigate('/dashboard', { replace: true });
    }
  }, [authSnapshot.mode, authSnapshot.userProfile, navigate]);

  useEffect(() => {
    let active = true;
    fetchBackendHealth()
      .then((health) => {
        if (active) {
          setBackendHealth(health);
          setBackendError(null);
        }
      })
      .catch(() => {
        if (active) {
          setBackendHealth(null);
          setBackendError('Backend API unreachable. Start FastAPI on port 8000.');
        }
      });

    return () => {
      active = false;
    };
  }, []);

  // Automatically begin speaking welcome prompt once microphone permission is already granted.
  useEffect(() => {
    if (
      !autoStartedRef.current &&
      snapshot.micPermission === 'granted' &&
      !snapshot.audioUnlocked
    ) {
      autoStartedRef.current = true;
      void startVoiceSession();
    }
  }, [snapshot.micPermission, snapshot.audioUnlocked, startVoiceSession]);

  const handleCleanupRecaptcha = React.useCallback(() => {
    authController.cleanupRecaptcha();
  }, [authController]);

  return (
    <div className="min-h-screen bg-surface text-navy-900">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-teal-600 focus:px-4 focus:py-3 focus:text-white focus:font-bold"
      >
        Skip to main content
      </a>

      <AppHeader backendHealth={backendHealth} backendError={backendError} />

      <main id="main-content" className="mx-auto max-w-5xl space-y-6 px-5 py-8">
        <VoiceStatusPanel
          state={snapshot.state}
          micPermission={snapshot.micPermission}
          interimTranscript={snapshot.interimTranscript}
          lastSpokenText={snapshot.lastSpokenText}
          errorMessage={snapshot.errorMessage}
          pendingConfirmation={snapshot.pendingConfirmation}
          activeTtsMode={snapshot.activeTtsMode}
        />

        <AuthStepPanel
          authSnapshot={authSnapshot}
          micPermission={snapshot.micPermission}
          voiceState={snapshot.state}
          backendFirebaseReady={backendHealth ? backendHealth.integrations.firebase : null}
          onStartNewUser={() => void authController.beginNewUserRegistration()}
          onStartExistingUser={() => void authController.beginExistingUserLogin()}
          onSubmitInput={(value) => void submitTextCommand(value)}
          onRetryOtp={() => void authController.sendFirebaseOtp(false)}
          onResendOtp={() => void authController.sendFirebaseOtp(true)}
          onChangePhoneNumber={() => void authController.changePhoneNumber()}
          onSignOut={() => void authController.signOut()}
          onBackToWelcome={() => void authController.startWelcomeFlow()}
          onCleanupRecaptcha={handleCleanupRecaptcha}
        />

        <AccessibleCommandBar
          state={snapshot.state}
          audioUnlocked={snapshot.audioUnlocked}
          micPermission={snapshot.micPermission}
          speechRecognitionSupported={snapshot.capabilities.speechRecognitionSupported}
          onStartSession={() => void startVoiceSession()}
          onListenNow={() => void listenNow()}
          onStopListening={stopListening}
          onInterruptSpeech={interruptSpeech}
          onRepeatPrompt={() => void repeatLastPrompt()}
          onRequestMic={() => void requestMicAccess()}
          onSubmitText={(text) => void submitTextCommand(text)}
        />

        <div className="grid gap-6 md:grid-cols-2">
          <section
            aria-label="Keyboard and accessibility guide"
            className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-3"
          >
            <div className="flex items-center gap-2 text-teal-700">
              <Keyboard className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-lg font-bold text-navy-900">Voice &amp; Spacebar Shortcut</h2>
            </div>
            <ul className="space-y-2 text-base text-navy-700 list-disc pl-5">
              <li>
                Press <kbd className="rounded bg-surface px-2 py-0.5 border border-softblue-200 text-navy-900">Spacebar</kbd> when idle to start listening, or while Trinetra speaks to interrupt and reply.
              </li>
              <li>
                OTP verification and security confirmations never allow Spacebar bypass.
              </li>
              <li>
                Browser voice capture runs per interaction turn; browsers do not permit silent background recording without an active session.
              </li>
            </ul>
          </section>

          <section
            aria-label="Platform capabilities and phase status"
            className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-3"
          >
            <div className="flex items-center gap-2 text-teal-700">
              <ShieldCheck className="h-5 w-5" aria-hidden="true" />
              <h2 className="text-lg font-bold text-navy-900">Platform Integration Status</h2>
            </div>
            <dl className="space-y-2 text-base">
              <div className="flex justify-between gap-2 border-b border-softblue-200 pb-2">
                <dt className="text-navy-700">Centralized Voice Engine</dt>
                <dd className="font-semibold text-teal-700">Active</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-softblue-200 pb-2">
                <dt className="text-navy-700">Voice Auth &amp; Firebase OTP</dt>
                <dd className="font-semibold text-teal-700">Active</dd>
              </div>
              <div className="flex justify-between gap-2 border-b border-softblue-200 pb-2">
                <dt className="text-navy-700">Smart Vision &amp; Healthcare</dt>
                <dd className="font-semibold text-teal-700">Active</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-navy-700">Emergency SOS, GPS &amp; Bus</dt>
                <dd className="font-semibold text-teal-700">Active</dd>
              </div>
            </dl>
          </section>
        </div>

        <VoiceLogPanel logs={snapshot.logs} onClear={clearLogs} />
      </main>
    </div>
  );
};
