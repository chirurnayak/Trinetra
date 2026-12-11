import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  Bus,
  Camera,
  FileText,
  HeartPulse,
  HelpCircle,
  Navigation,
  Pill,
  ScanEye,
  ShieldAlert,
  Sparkles,
  User,
} from 'lucide-react';
import { AccessibleCommandBar } from '../components/AccessibleCommandBar';
import { AppHeader } from '../components/AppHeader';
import { VoiceLogPanel } from '../components/VoiceLogPanel';
import { VoiceStatusPanel } from '../components/VoiceStatusPanel';
import { useAuth } from '../context/AuthContext';
import { useVoiceContext } from '../context/VoiceContext';
import { useVoiceEngine } from '../hooks/useVoiceEngine';
import {
  DASHBOARD_MODULES,
  DashboardConversationController,
  type DashboardConversationSnapshot,
  type DashboardModuleId,
} from '../modules/voice';
import {
  HealthcareAppointmentsPanel,
  MedicineAndPrescriptionPanel,
  type MedicineVisionMode,
} from '../modules/healthcare';
import { EmergencySosPanel } from '../modules/emergency';
import { NavigationPanel } from '../modules/navigation';
import { BusBookingPanel } from '../modules/bus_booking';
import { MedicineRemindersPanel, ReminderScheduler } from '../modules/reminders';
import { SmartVisionPanel, type SmartVisionMode } from '../modules/vision';
import {
  fetchBackendHealth,
  listMedicineReminders,
  type BackendHealthResponse,
} from '../services/apiClient';

const MODULE_ICONS: Record<DashboardModuleId, React.ReactNode> = {
  home: <Sparkles className="h-6 w-6" aria-hidden="true" />,
  surroundings: <ScanEye className="h-6 w-6" aria-hidden="true" />,
  object_detection: <Camera className="h-6 w-6" aria-hidden="true" />,
  obstacle_detection: <ShieldAlert className="h-6 w-6" aria-hidden="true" />,
  read_text: <FileText className="h-6 w-6" aria-hidden="true" />,
  medicine_assistance: <Pill className="h-6 w-6" aria-hidden="true" />,
  prescription_reader: <FileText className="h-6 w-6" aria-hidden="true" />,
  medicine_reminders: <Pill className="h-6 w-6" aria-hidden="true" />,
  healthcare_assistance: <HeartPulse className="h-6 w-6" aria-hidden="true" />,
  emergency: <AlertTriangle className="h-6 w-6" aria-hidden="true" />,
  navigation: <Navigation className="h-6 w-6" aria-hidden="true" />,
  bus_booking: <Bus className="h-6 w-6" aria-hidden="true" />,
  my_profile: <User className="h-6 w-6" aria-hidden="true" />,
};

export const DashboardPage: React.FC = () => {
  const { moduleSlug } = useParams<{ moduleSlug?: string }>();
  const navigate = useNavigate();
  const { engine } = useVoiceContext();
  const {
    snapshot: voiceSnapshot,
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
  const userProfile = authSnapshot.userProfile;

  const [backendHealth, setBackendHealth] = useState<BackendHealthResponse | null>(null);
  const [backendError, setBackendError] = useState<string | null>(null);
  const greetedRef = useRef(false);

  useEffect(() => {
    let active = true;
    fetchBackendHealth()
      .then((h) => {
        if (active) {
          setBackendHealth(h);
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
        navigate(modId === 'home' ? '/dashboard' : `/dashboard/${modId}`, {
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

  // Foreground medicine reminder scheduler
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
  const activeDescriptor = DASHBOARD_MODULES.find((m) => m.id === activeModule);
  const memoryEntries = Object.entries(dashSnapshot.memory);

  return (
    <div className="min-h-screen bg-surface text-navy-900">
      <a
        href="#dashboard-main"
        className="sr-only focus:not-sr-only focus:fixed focus:top-4 focus:left-4 focus:z-50 focus:rounded-lg focus:bg-teal-600 focus:px-4 focus:py-3 focus:text-white focus:font-bold"
      >
        Skip to dashboard content
      </a>

      <AppHeader
        backendHealth={backendHealth}
        backendError={backendError}
        userName={userProfile.full_name}
        onSignOut={() => void dashboardController.handleUserInput('Exit')}
      />

      <main id="dashboard-main" className="mx-auto max-w-6xl space-y-6 px-5 py-8">
        <VoiceStatusPanel
          state={voiceSnapshot.state}
          micPermission={voiceSnapshot.micPermission}
          interimTranscript={voiceSnapshot.interimTranscript}
          lastSpokenText={voiceSnapshot.lastSpokenText}
          errorMessage={voiceSnapshot.errorMessage}
          pendingConfirmation={voiceSnapshot.pendingConfirmation}
          activeTtsMode={voiceSnapshot.activeTtsMode}
        />

        <AccessibleCommandBar
          state={voiceSnapshot.state}
          audioUnlocked={voiceSnapshot.audioUnlocked}
          micPermission={voiceSnapshot.micPermission}
          speechRecognitionSupported={voiceSnapshot.capabilities.speechRecognitionSupported}
          quickPhrases={[
            'Object detection',
            'Read text',
            'My profile',
            'Navigation',
            'Bus booking',
            'Help',
          ]}
          onStartSession={() => void startVoiceSession()}
          onListenNow={() => void listenNow()}
          onStopListening={stopListening}
          onInterruptSpeech={interruptSpeech}
          onRepeatPrompt={() => void repeatLastPrompt()}
          onRequestMic={() => void requestMicAccess()}
          onSubmitText={(text) => void submitTextCommand(text)}
        />

        {/* Active Module & Remembered Context */}
        <section
          aria-label="Active voice context"
          className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-4"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-bold uppercase tracking-wider text-teal-700">
                Voice-Controlled Main Dashboard
              </p>
              <h2 className="text-2xl font-bold text-navy-900 mt-1">
                {activeDescriptor ? activeDescriptor.title : 'What would you like to do today?'}
              </h2>
            </div>

            <div className="flex flex-wrap gap-2">
              {activeModule !== 'home' && (
                <button
                  type="button"
                  onClick={() => void dashboardController.selectModule('home')}
                  className="min-h-[44px] rounded-xl border border-softblue-200 bg-surface px-4 py-2 text-sm font-semibold text-navy-900 hover:border-teal-600"
                >
                  All Features
                </button>
              )}
              <button
                type="button"
                onClick={() => void submitTextCommand('Help')}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-softblue-200 bg-surface px-4 py-2 text-sm font-semibold text-navy-900 hover:border-teal-600"
              >
                <HelpCircle className="h-4 w-4 text-teal-700" aria-hidden="true" />
                Hear All Commands
              </button>
            </div>
          </div>

          {dashSnapshot.statusNote && (
            <p className="rounded-xl border border-teal-500/40 bg-teal-50 px-4 py-3 text-base font-medium text-teal-900">
              {dashSnapshot.statusNote}
            </p>
          )}

          {memoryEntries.length > 0 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="text-sm font-semibold text-navy-700">
                Remembered Context:
              </span>
              {memoryEntries.map(([key, value]) => (
                <span
                  key={key}
                  className="rounded-full border border-teal-500/40 bg-teal-50 px-3 py-1 text-sm text-navy-900"
                >
                  <strong className="text-teal-800">{key.replace(/_/g, ' ')}:</strong> {value}
                </span>
              ))}
            </div>
          )}

          {activeModule === 'my_profile' && (
            <div className="rounded-xl border border-teal-500/40 bg-surface p-5 space-y-3">
              <h3 className="text-lg font-bold text-navy-900">Verified Profile &amp; Preferences</h3>
              <p className="text-base text-navy-800">
                Name: <strong className="text-navy-900">{dashSnapshot.userProfile.full_name}</strong>
              </p>
              <p className="text-base text-navy-800">
                Verified Mobile:{' '}
                <strong className="text-navy-900">{dashSnapshot.userProfile.phone_number}</strong>
              </p>
              <p className="text-base text-navy-800">
                Emergency Contacts:{' '}
                {dashSnapshot.userProfile.emergency_contacts.length > 0
                  ? dashSnapshot.userProfile.emergency_contacts
                      .map((c) => `${c.name} (${c.phone_number})`)
                      .join(', ')
                  : 'None saved yet — say "Add emergency contact" to add one.'}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-softblue-200">
                <span className="text-sm font-semibold text-navy-700">Speech Speed:</span>
                {[
                  ['Slower (0.8x)', 0.8],
                  ['Normal (1.0x)', 0.96],
                  ['Faster (1.2x)', 1.2],
                ].map(([label, rate]) => (
                  <button
                    key={String(label)}
                    type="button"
                    onClick={() =>
                      void dashboardController.updateAccessibilityPreferences({
                        speech_rate: Number(rate),
                        prefer_elevenlabs: dashSnapshot.userProfile.preferences?.prefer_elevenlabs ?? true,
                        high_contrast: dashSnapshot.userProfile.preferences?.high_contrast ?? true,
                      })
                    }
                    className="min-h-[40px] rounded-lg border border-softblue-200 bg-white px-3 py-1 text-sm font-semibold text-navy-900 hover:border-teal-600"
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>

        {(activeModule === 'object_detection' ||
          activeModule === 'obstacle_detection' ||
          activeModule === 'surroundings' ||
          activeModule === 'read_text') && (
          <SmartVisionPanel
            mode={activeModule as SmartVisionMode}
            externalCaptureTrigger={dashSnapshot.visionCaptureCounter}
            liveSignal={dashSnapshot.visionLiveSignal}
            onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {(activeModule === 'medicine_assistance' ||
          activeModule === 'prescription_reader') && (
          <MedicineAndPrescriptionPanel
            mode={activeModule as MedicineVisionMode}
            idToken={authController.getIdToken()}
            externalCaptureTrigger={dashSnapshot.visionCaptureCounter}
            onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {activeModule === 'medicine_reminders' && (
          <MedicineRemindersPanel
            reminders={dashSnapshot.reminders}
            onCreateReminder={(payload) => dashboardController.createReminderAndNotify(payload)}
            onDeleteReminder={(id) => dashboardController.deleteReminderById(id)}
            onSpeakStatus={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {activeModule === 'healthcare_assistance' && (
          <HealthcareAppointmentsPanel
            idToken={authController.getIdToken()}
            onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {activeModule === 'emergency' && (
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
        )}

        {activeModule === 'navigation' && (
          <NavigationPanel
            initialDestination={dashSnapshot.memory.destination ?? ''}
            onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {activeModule === 'bus_booking' && (
          <BusBookingPanel
            idToken={authController.getIdToken()}
            passengerName={dashSnapshot.userProfile.full_name}
            initialSource={dashSnapshot.memory.bus_source ?? ''}
            initialDestination={dashSnapshot.memory.bus_destination ?? ''}
            onSpeakResult={(text) => dashboardController.announceVisionResult(text)}
          />
        )}

        {/* Accessible 12-Intent Module Grid (supplementing voice control) */}
        <section aria-label="Assistive feature modules" className="space-y-4">
          <h2 className="text-xl font-bold text-navy-900">
            Voice Commands &amp; Modules (No Visual Navigation Required)
          </h2>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {DASHBOARD_MODULES.map((mod) => {
              const isSelected = activeModule === mod.id;
              const isEmergency = mod.id === 'emergency';
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => void dashboardController.selectModule(mod.id)}
                  aria-pressed={isSelected}
                  className={`flex min-h-[136px] flex-col justify-between rounded-2xl border-2 p-5 text-left shadow-sm transition-colors ${
                    isSelected
                      ? 'border-teal-600 bg-teal-50'
                      : isEmergency
                        ? 'border-red-300 bg-white hover:border-red-500'
                        : 'border-softblue-200 bg-white hover:border-teal-600'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span
                      className={`inline-flex h-11 w-11 items-center justify-center rounded-xl ${
                        isEmergency ? 'bg-red-50 text-red-700' : 'bg-navy-900 text-teal-400'
                      }`}
                    >
                      {MODULE_ICONS[mod.id]}
                    </span>
                    <span className="rounded-full border border-softblue-200 bg-surface px-3 py-1 text-xs font-semibold text-navy-800">
                      {mod.phaseStatus}
                    </span>
                  </div>
                  <div className="mt-3">
                    <p className="text-lg font-bold text-navy-900">{mod.title}</p>
                    <p className="mt-1 text-sm text-navy-700">{mod.description}</p>
                    <p className="mt-2 text-xs font-bold text-teal-700">
                      Say: “{mod.sampleVoiceCommand}”
                    </p>
                  </div>
                </button>
              );
            })}
          </div>
        </section>

        {/* Overview Summary Cards: Recent Activities & Reminders */}
        <section aria-label="Recent activities and reminders summary" className="grid gap-5 md:grid-cols-2">
          <div className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-3">
            <h2 className="text-lg font-bold text-navy-900">Recent Voice Activities</h2>
            {voiceSnapshot.logs.length === 0 ? (
              <p className="text-sm text-navy-700">
                No recent voice interactions recorded in this session yet.
              </p>
            ) : (
              <ul className="space-y-2 text-sm text-navy-800">
                {voiceSnapshot.logs.slice(-4).reverse().map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start justify-between gap-3 rounded-xl border border-softblue-200 bg-surface px-3.5 py-2"
                  >
                    <span className="line-clamp-2">{item.text}</span>
                    <span className="shrink-0 text-xs font-semibold text-teal-700">
                      {item.timestamp}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>

          <div className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-3">
            <h2 className="text-lg font-bold text-navy-900">Upcoming Medicine Reminders</h2>
            {dashSnapshot.reminders.length === 0 ? (
              <p className="text-sm text-navy-700">
                No medicine reminders scheduled yet. Say “Remind me to take my medicine at 9 AM”.
              </p>
            ) : (
              <ul className="space-y-2 text-sm text-navy-800">
                {dashSnapshot.reminders.slice(0, 4).map((rem) => (
                  <li
                    key={rem.id}
                    className="flex items-center justify-between gap-3 rounded-xl border border-softblue-200 bg-surface px-3.5 py-2"
                  >
                    <span className="font-bold text-navy-900">{rem.medicine_name}</span>
                    <span className="text-xs font-semibold text-teal-700">
                      {rem.reminder_time} · {rem.frequency}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>

        <VoiceLogPanel logs={voiceSnapshot.logs} onClear={clearLogs} />
      </main>
    </div>
  );
};
