import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Hourglass,
  Mic,
  MicOff,
  Square,
  Volume2,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { useVoiceContext } from '../context/VoiceContext';
import { useVoiceEngine } from '../hooks/useVoiceEngine';
import {
  DashboardConversationController,
  type DashboardConversationSnapshot,
  type DashboardModuleId,
} from '../modules/voice';
import {
  MedicineAndPrescriptionPanel,
  type MedicineVisionMode,
} from '../modules/healthcare';
import { EmergencySosPanel } from '../modules/emergency';
import { NavigationPanel } from '../modules/navigation';
import { MedicineRemindersPanel, ReminderScheduler } from '../modules/reminders';
import { SmartVisionPanel, type SmartVisionMode } from '../modules/vision';
import { listMedicineReminders } from '../services/apiClient';

export const DashboardPage: React.FC = () => {
  const { moduleSlug } = useParams<{ moduleSlug?: string }>();
  const navigate = useNavigate();
  const { engine } = useVoiceContext();
  const {
    snapshot: voiceSnapshot,
    listenNow,
    stopListening,
    interruptSpeech,
  } = useVoiceEngine();

  const { controller: authController, authSnapshot } = useAuth();
  const userProfile = authSnapshot.userProfile;
  const greetedRef = useRef(false);

  const dashboardController = useMemo(() => {
    if (!userProfile) return null;
    return new DashboardConversationController(engine, {
      userProfile,
      getIdToken: () => authController.getIdToken(),
      onProfileUpdated: (updated) => authController.updateUserProfile(updated),
      onSignOut: async () => {
        await authController.signOut();
        navigate('/', { replace: true });
      },
      onNavigateModule: (modId) => {
        navigate(modId === 'home' ? '/' : `/dashboard/${modId}`, {
          replace: false,
        });
      },
    });
  }, [engine, userProfile?.user_id, authController, navigate]);

  const [dashSnapshot, setDashSnapshot] = useState<DashboardConversationSnapshot | null>(() =>
    dashboardController?.getSnapshot() ?? null,
  );

  useEffect(() => {
    if (!dashboardController) return;
    dashboardController.bindToVoiceEngine();
    const unsub = dashboardController.subscribe(setDashSnapshot);

    if (!greetedRef.current) {
      greetedRef.current = true;
      const reason = authSnapshot.authTransitionReason ?? 'logged_in';
      void dashboardController.greetAfterAuth(reason);
    }

    if (userProfile?.preferences) {
      engine.setSpeechPreferences({
        rate: userProfile.preferences.speech_rate,
        preferElevenLabs: userProfile.preferences.prefer_elevenlabs,
      });
    }

    const token = authController.getIdToken();
    if (token) {
      listMedicineReminders(token)
        .then((items) => dashboardController.setReminders(items))
        .catch(() => {
          // Ignore if Firestore credentials are not yet configured
        });
    }

    return () => {
      unsub();
      dashboardController.dispose();
    };
  }, [dashboardController, authSnapshot.authTransitionReason, authController]);

  const schedulerRef = useRef<ReminderScheduler | null>(null);
  useEffect(() => {
    if (!dashboardController) return;
    const scheduler = new ReminderScheduler((dueReminder) => {
      void dashboardController.announceVisionResult(
        `Medicine reminder: it is time to take ${dueReminder.medicine_name}.`,
      );
    });
    schedulerRef.current = scheduler;
    scheduler.start(30000);
    return () => {
      scheduler.stop();
      schedulerRef.current = null;
    };
  }, [dashboardController]);

  useEffect(() => {
    if (schedulerRef.current && dashSnapshot) {
      schedulerRef.current.setReminders(dashSnapshot.reminders);
    }
  }, [dashSnapshot?.reminders]);

  if (!userProfile || !dashboardController || !dashSnapshot) {
    return null;
  }

  const activeModule = (moduleSlug as DashboardModuleId | undefined) ?? dashSnapshot.activeModule;
  const isListening = voiceSnapshot.state === 'LISTENING';
  const isProcessing =
    voiceSnapshot.state === 'PROCESSING' || voiceSnapshot.state === 'EXECUTING';
  const isSpeaking = voiceSnapshot.state === 'SPEAKING';
  const isError = voiceSnapshot.state === 'ERROR';

  const statusLabel = isListening
    ? 'LISTENING'
    : isProcessing
      ? 'PROCESSING'
      : isSpeaking
        ? 'SPEAKING'
        : isError
          ? 'ERROR'
          : 'READY';

  const statusBorderClass = isListening
    ? 'border-cyan-400 text-cyan-300'
    : isProcessing
      ? 'border-yellow-400 text-yellow-300'
      : isSpeaking
        ? 'border-emerald-400 text-emerald-300'
        : isError
          ? 'border-red-500 text-red-400'
          : 'border-slate-500 text-white';

  const showGreetingName =
    userProfile.auth_provider !== 'direct_access' &&
    userProfile.full_name &&
    userProfile.full_name !== 'Trinetra Guest';

  const handleMicTap = () => {
    if (isListening) {
      stopListening();
      return;
    }
    if (isSpeaking) {
      interruptSpeech();
    }
    void listenNow();
  };

  return (
    <div className="min-h-screen bg-black text-white flex flex-col justify-between px-5 py-6">
      <a
        href="#visionassist-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-cyan-400 focus:px-4 focus:py-3 focus:text-black focus:font-bold"
      >
        Skip to main content
      </a>

      <header className="mx-auto w-full max-w-2xl text-center space-y-2">
        <h1 className="text-3xl font-black tracking-wide text-white">VisionAssist</h1>
        {showGreetingName && (
          <p className="text-xl font-bold text-cyan-300">Hello, {userProfile.full_name}</p>
        )}
      </header>

      <main
        id="visionassist-main"
        className="mx-auto w-full max-w-2xl flex-1 flex flex-col items-center justify-center gap-6 py-6"
      >
        <div
          role="status"
          aria-live="polite"
          aria-label={`Assistant status: ${statusLabel}`}
          className={`w-full rounded-2xl border-2 bg-gray-950 px-5 py-4 flex items-center justify-center gap-3 ${statusBorderClass}`}
        >
          {isListening && <Mic className="h-7 w-7" aria-hidden="true" />}
          {isProcessing && <Hourglass className="h-7 w-7" aria-hidden="true" />}
          {isSpeaking && <Volume2 className="h-7 w-7" aria-hidden="true" />}
          {isError && <MicOff className="h-7 w-7" aria-hidden="true" />}
          {!isListening && !isProcessing && !isSpeaking && !isError && (
            <Mic className="h-7 w-7" aria-hidden="true" />
          )}
          <span className="text-2xl font-black tracking-wider">{statusLabel}</span>
        </div>

        <button
          type="button"
          onClick={handleMicTap}
          aria-label={
            isListening
              ? 'Stop listening'
              : isSpeaking
                ? 'Interrupt speech and start listening'
                : 'Activate microphone and speak a command'
          }
          className={`h-44 w-44 rounded-full border-4 flex flex-col items-center justify-center gap-2 transition focus:outline-none focus:ring-4 focus:ring-cyan-300 ${
            isListening
              ? 'bg-cyan-400 text-black border-white'
              : 'bg-gray-900 text-cyan-300 border-cyan-400 hover:bg-gray-800'
          }`}
        >
          <Mic className="h-16 w-16" aria-hidden="true" />
          <span className="text-base font-extrabold uppercase tracking-wider">
            {isListening ? 'Listening' : 'Speak'}
          </span>
        </button>

        <div
          aria-live="polite"
          className="w-full rounded-2xl border border-slate-700 bg-gray-950 p-5 min-h-[96px] flex items-center justify-center text-center"
        >
          <p className="text-lg font-semibold text-white leading-relaxed">
            {isListening && voiceSnapshot.interimTranscript
              ? `Heard: "${voiceSnapshot.interimTranscript}"`
              : voiceSnapshot.errorMessage && isError
                ? voiceSnapshot.errorMessage
                : voiceSnapshot.lastSpokenText || 'Tap the microphone or speak a command.'}
          </p>
        </div>

        {(activeModule === 'surroundings' ||
          activeModule === 'object_detection' ||
          activeModule === 'obstacle_detection' ||
          activeModule === 'read_text') && (
          <div className="w-full">
            <SmartVisionPanel
              mode={activeModule as SmartVisionMode}
              externalCaptureTrigger={dashSnapshot.visionCaptureCounter}
              liveSignal={dashSnapshot.visionLiveSignal}
              onVisionUpdate={(summary, detections) =>
                dashboardController.updateLatestVisionContext(summary, detections)
              }
              onStopAndClose={() => void dashboardController.stopActiveVisionAndReturnHome()}
              onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
            />
          </div>
        )}

        {(activeModule === 'medicine_assistance' ||
          activeModule === 'prescription_reader' ||
          activeModule === 'healthcare_assistance') && (
          <div className="w-full">
            <MedicineAndPrescriptionPanel
              mode={
                activeModule === 'prescription_reader'
                  ? 'prescription_reader'
                  : ('medicine_assistance' as MedicineVisionMode)
              }
              idToken={authController.getIdToken()}
              externalCaptureTrigger={dashSnapshot.visionCaptureCounter}
              liveSignal={dashSnapshot.visionLiveSignal}
              onStopAndClose={() => void dashboardController.stopActiveVisionAndReturnHome()}
              onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
            />
          </div>
        )}

        {activeModule === 'medicine_reminders' && (
          <div className="w-full">
            <MedicineRemindersPanel
              reminders={dashSnapshot.reminders}
              onCreateReminder={(payload) => dashboardController.createReminderAndNotify(payload)}
              onDeleteReminder={(id) => dashboardController.deleteReminderById(id)}
              onSpeakStatus={(text) => dashboardController.announceVisionResult(text)}
            />
          </div>
        )}

        {activeModule === 'navigation' && (
          <div className="w-full">
            <NavigationPanel
              initialDestination={dashSnapshot.memory.destination ?? ''}
              onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
            />
          </div>
        )}

        {activeModule === 'emergency' && (
          <div className="w-full">
            <EmergencySosPanel
              idToken={authController.getIdToken()}
              emergencyContacts={dashSnapshot.userProfile.emergency_contacts}
              countdownActive={dashSnapshot.emergencyCountdownActive}
              countdownSeconds={dashSnapshot.emergencyCountdownSeconds}
              activeAlert={dashSnapshot.activeEmergencyAlert}
              onStartCountdown={() => dashboardController.startEmergencyCountdown('button')}
              onCancelCountdown={() => dashboardController.cancelEmergencyCountdown(true)}
              onSendNow={() => dashboardController.dispatchEmergencySosNow('button')}
              onAlertUpdated={(rec) => dashboardController.setActiveEmergencyAlert(rec)}
              onSpeakStatus={(text) => dashboardController.announceVisionResult(text)}
            />
          </div>
        )}
      </main>

      <footer className="mx-auto w-full max-w-2xl grid grid-cols-2 gap-4 pt-2">
        <button
          type="button"
          onClick={() => void dashboardController.handleUserInput('Stop')}
          aria-label="Stop current task or speech"
          className="min-h-[64px] rounded-2xl bg-red-600 text-white text-xl font-black flex items-center justify-center gap-2 hover:bg-red-700 focus:outline-none focus:ring-4 focus:ring-red-300"
        >
          <Square className="h-6 w-6" aria-hidden="true" />
          STOP
        </button>

        <button
          type="button"
          onClick={() => void dashboardController.handleUserInput('Emergency')}
          aria-label="Emergency SOS"
          className="min-h-[64px] rounded-2xl border-2 border-red-500 bg-gray-950 text-red-400 text-xl font-black flex items-center justify-center gap-2 hover:bg-gray-900 focus:outline-none focus:ring-4 focus:ring-red-300"
        >
          <AlertTriangle className="h-6 w-6" aria-hidden="true" />
          EMERGENCY
        </button>
      </footer>
    </div>
  );
};
