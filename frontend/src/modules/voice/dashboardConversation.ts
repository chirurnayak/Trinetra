import {
  addEmergencyContact,
  createMedicineReminder,
  deleteMedicineReminder,
  listMedicineReminders,
  planNavigationRoute,
  requestFollowUpAnswer,
  searchNavigationDestinations,
  triggerEmergencySos,
  updateUserPreferences,
  type ConversationTurnPayload,
} from '../../services/apiClient';
import type { EmergencyContact, UserPreferences, UserProfile } from '../../types/auth';
import type { EmergencySosRecord } from '../../types/emergency';
import type { MedicineReminder, ReminderFrequency } from '../../types/healthcare';
import type { DestinationCategory, NavigationDestination } from '../../types/navigation';
import type { DetectedObject } from '../../types/vision';
import type { TrinetraIntent } from '../../types/voice';
import { getCurrentGeoCoordinates } from '../emergency/geolocation';
import { formatLocalDateYYYYMMDD } from '../reminders/reminderScheduler';
import {
  formatPhoneDigitByDigit,
  normalizePhoneNumber,
  normalizeSpokenName,
} from '../authentication/phoneUtils';
import { ContextManager } from './contextManager';
import { isGlobalPriorityIntent, recognizeIntent } from './intentRecognition';
import { NavigationManager } from './navigationManager';
import type { VoiceEngine } from './voiceEngine';

export type DashboardModuleId =
  | 'home'
  | 'surroundings'
  | 'object_detection'
  | 'obstacle_detection'
  | 'read_text'
  | 'medicine_assistance'
  | 'prescription_reader'
  | 'medicine_reminders'
  | 'healthcare_assistance'
  | 'emergency'
  | 'navigation'
  | 'my_profile';

export interface DashboardModuleDescriptor {
  id: DashboardModuleId;
  title: string;
  description: string;
  sampleVoiceCommand: string;
  phaseStatus: 'Active' | string;
}

export const DASHBOARD_MODULES: DashboardModuleDescriptor[] = [
  {
    id: 'surroundings',
    title: 'Surroundings',
    description: 'Describe your surroundings and visible spatial layout.',
    sampleVoiceCommand: 'Describe my surroundings',
    phaseStatus: 'Active',
  },
  {
    id: 'object_detection',
    title: 'Object Detection',
    description: 'Identify surrounding objects and their relative direction.',
    sampleVoiceCommand: 'Identify objects around me',
    phaseStatus: 'Active',
  },
  {
    id: 'obstacle_detection',
    title: 'Obstacle Detection',
    description: 'Detect nearby path obstacles and receive audio alerts.',
    sampleVoiceCommand: 'Check for obstacles',
    phaseStatus: 'Active',
  },
  {
    id: 'read_text',
    title: 'Read Text',
    description: 'Read documents, labels, and signboards aloud.',
    sampleVoiceCommand: 'Read text',
    phaseStatus: 'Active',
  },
  {
    id: 'medicine_assistance',
    title: 'Medicine Assistance',
    description: 'Scan medicine packaging and compare against prescriptions.',
    sampleVoiceCommand: 'Medicine assistance',
    phaseStatus: 'Active',
  },
  {
    id: 'prescription_reader',
    title: 'Prescription Reader',
    description: 'Read printed and handwritten prescriptions aloud safely.',
    sampleVoiceCommand: 'Read prescription',
    phaseStatus: 'Active',
  },
  {
    id: 'medicine_reminders',
    title: 'Medicine Reminders',
    description: 'Schedule and manage spoken medication reminders.',
    sampleVoiceCommand: 'Remind me to take my medicine at 9 AM',
    phaseStatus: 'Active',
  },
  {
    id: 'healthcare_assistance',
    title: 'Healthcare Assistance',
    description: 'Search hospitals/clinics and request appointments.',
    sampleVoiceCommand: 'Find nearest hospital',
    phaseStatus: 'Active',
  },
  {
    id: 'emergency',
    title: 'Emergency',
    description: 'Voice-confirmed SOS alert with live GPS tracking.',
    sampleVoiceCommand: 'Emergency',
    phaseStatus: 'Active',
  },
  {
    id: 'navigation',
    title: 'Navigation',
    description: 'GPS destination search and voice-guided route directions.',
    sampleVoiceCommand: 'Navigate to the nearest hospital',
    phaseStatus: 'Active',
  },
  {
    id: 'my_profile',
    title: 'My Profile',
    description: 'Read your verified profile and manage emergency contacts.',
    sampleVoiceCommand: 'Read my profile',
    phaseStatus: 'Active',
  },
];

type ProfileSubStep =
  | 'none'
  | 'add_contact_name'
  | 'add_contact_phone'
  | 'confirm_contact'
  | 'change_preferences';

export interface VisionLiveSignal {
  action: 'start_live' | 'pause' | 'resume' | 'stop';
  seq: number;
}

export interface DashboardConversationSnapshot {
  activeModule: DashboardModuleId;
  memory: Record<string, string>;
  history: ConversationTurnPayload[];
  lastPrompt: string;
  userProfile: UserProfile;
  profileSubStep: ProfileSubStep;
  statusNote: string | null;
  visionCaptureCounter: number;
  visionLiveSignal: VisionLiveSignal | null;
  reminders: MedicineReminder[];
  emergencyCountdownActive: boolean;
  emergencyCountdownSeconds: number;
  activeEmergencyAlert: EmergencySosRecord | null;
}

type DashboardListener = (snapshot: DashboardConversationSnapshot) => void;

export interface DashboardControllerOptions {
  userProfile: UserProfile;
  getIdToken: () => string | null;
  onProfileUpdated: (profile: UserProfile) => void;
  onSignOut: () => Promise<void>;
  onNavigateModule?: (moduleId: DashboardModuleId) => void;
  useBackendIntent?: boolean;
}

const HELP_DASHBOARD_PROMPT =
  'You can say Start object detection, Read text, Describe my surroundings, Start navigation, Check for obstacles, Repeat, Stop, Go back, or Emergency.';

export class DashboardConversationController {
  private readonly engine: VoiceEngine;
  private readonly getIdToken: () => string | null;
  private readonly onProfileUpdated: (profile: UserProfile) => void;
  private readonly onSignOut: () => Promise<void>;
  private readonly onNavigateModule?: (moduleId: DashboardModuleId) => void;
  private readonly useBackendIntent: boolean;
  private readonly listeners = new Set<DashboardListener>();
  private readonly contextManager = new ContextManager();
  private readonly navigationManager: NavigationManager;

  private activeModule: DashboardModuleId = 'home';
  private awaitingName = false;
  private memory: Record<string, string> = {};
  private history: ConversationTurnPayload[] = [];
  private lastPrompt = 'What would you like to do today?';
  private userProfile: UserProfile;
  private profileSubStep: ProfileSubStep = 'none';
  private pendingContactName = '';
  private pendingContactPhone = '';
  private statusNote: string | null = null;
  private visionCaptureCounter = 0;
  private visionSignalSeq = 0;
  private visionLiveSignal: VisionLiveSignal | null = null;
  private latestVisionSummary = '';
  private latestDetections: DetectedObject[] = [];
  private reminders: MedicineReminder[] = [];
  private emergencyCountdownActive = false;
  private emergencyCountdownSeconds = 5;
  private emergencyTimerId: ReturnType<typeof setInterval> | null = null;
  private emergencySource: 'voice' | 'button' = 'voice';
  private activeEmergencyAlert: EmergencySosRecord | null = null;
  private lastNavigationResults: NavigationDestination[] = [];
  private selectedNavigationDest: NavigationDestination | null = null;
  private lastNavigationCategory: DestinationCategory = 'general';

  constructor(engine: VoiceEngine, options: DashboardControllerOptions) {
    this.engine = engine;
    this.userProfile = options.userProfile;
    this.getIdToken = options.getIdToken;
    this.onProfileUpdated = options.onProfileUpdated;
    this.onSignOut = options.onSignOut;
    this.onNavigateModule = options.onNavigateModule;
    this.useBackendIntent = options.useBackendIntent ?? true;
    this.navigationManager = new NavigationManager(this.contextManager, (modId) => {
      this.activeModule = modId as DashboardModuleId;
      this.memory.last_module = modId;
      this.onNavigateModule?.(this.activeModule);
    });
  }

  public bindToVoiceEngine(): void {
    this.engine.setTranscriptHandler(async (transcript) => {
      await this.handleUserInput(transcript);
    });
    this.engine.setUnlockHandler(async () => {
      await this.speakPromptAndListen(this.lastPrompt);
    });
  }

  public subscribe(listener: DashboardListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((listener) => listener(snap));
  }

  public getSnapshot(): DashboardConversationSnapshot {
    return {
      activeModule: this.activeModule,
      memory: { ...this.memory },
      history: [...this.history],
      lastPrompt: this.lastPrompt,
      userProfile: this.userProfile,
      profileSubStep: this.profileSubStep,
      statusNote: this.statusNote,
      visionCaptureCounter: this.visionCaptureCounter,
      visionLiveSignal: this.visionLiveSignal,
      reminders: [...this.reminders],
      emergencyCountdownActive: this.emergencyCountdownActive,
      emergencyCountdownSeconds: this.emergencyCountdownSeconds,
      activeEmergencyAlert: this.activeEmergencyAlert,
    };
  }

  public dispose(): void {
    this.clearEmergencyTimer();
    this.listeners.clear();
  }

  private clearEmergencyTimer(): void {
    if (this.emergencyTimerId) {
      clearInterval(this.emergencyTimerId);
      this.emergencyTimerId = null;
    }
  }

  public startEmergencyCountdown(source: 'voice' | 'button' = 'button'): void {
    this.clearEmergencyTimer();
    this.activeModule = 'emergency';
    this.onNavigateModule?.('emergency');
    this.emergencySource = source;
    this.emergencyCountdownActive = true;
    this.emergencyCountdownSeconds = 5;
    this.statusNote = 'Emergency countdown active (5s). Say Cancel or press Cancel SOS to abort.';
    this.emit();

    this.emergencyTimerId = setInterval(() => {
      this.emergencyCountdownSeconds -= 1;
      if (this.emergencyCountdownSeconds <= 0) {
        this.clearEmergencyTimer();
        void this.dispatchEmergencySosNow(this.emergencySource);
      } else {
        this.emit();
      }
    }, 1000);
  }

  public cancelEmergencyCountdown(speakCancellation = true): void {
    this.clearEmergencyTimer();
    this.emergencyCountdownActive = false;
    this.emergencyCountdownSeconds = 5;
    this.statusNote = 'Emergency SOS countdown cancelled.';
    this.emit();
    if (speakCancellation) {
      void this.speakPromptAndListen('Emergency alert cancelled. What would you like to do today?');
    }
  }

  public setActiveEmergencyAlert(record: EmergencySosRecord): void {
    this.activeEmergencyAlert = record;
    this.emit();
  }

  public async dispatchEmergencySosNow(source: 'voice' | 'button' = 'voice'): Promise<void> {
    this.clearEmergencyTimer();
    this.emergencyCountdownActive = false;
    this.statusNote = 'Obtaining GPS location and recording Emergency SOS...';
    this.emit();

    const idToken = this.getIdToken();
    if (!idToken) {
      const msg =
        'Unable to verify your session token for SOS dispatch. Call emergency services at 112 immediately.';
      this.statusNote = msg;
      await this.speakPromptAndListen(msg);
      return;
    }

    const coordinates = await getCurrentGeoCoordinates();
    try {
      const record = await triggerEmergencySos(idToken, {
        coordinates,
        trigger_source: source,
      });
      this.activeEmergencyAlert = record;
      this.statusNote = record.delivery_confirmed
        ? 'Emergency SOS delivered to contacts.'
        : 'Emergency SOS recorded (automatic contact delivery unconfirmed).';
      await this.speakPromptAndListen(record.spoken_result);
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Emergency SOS request failed.';
      const spoken = `${errMsg} Please call emergency services at 112 directly.`;
      this.statusNote = spoken;
      await this.speakPromptAndListen(spoken);
    }
  }

  public setReminders(reminders: MedicineReminder[]): void {
    this.reminders = [...reminders];
    this.emit();
  }

  public async createReminderAndNotify(payload: {
    medicine_name: string;
    reminder_time: string;
    frequency: ReminderFrequency;
    start_date: string;
    end_date?: string | null;
  }): Promise<void> {
    const idToken = this.getIdToken();
    if (!idToken) {
      await this.speakPromptAndListen('Please sign in again to save medicine reminders.');
      return;
    }
    const created = await createMedicineReminder(idToken, payload);
    this.reminders = [created, ...this.reminders];
    this.statusNote = `Saved reminder for ${created.medicine_name} at ${created.reminder_time}.`;
    await this.speakPromptAndListen(
      `Reminder saved for ${created.medicine_name} at ${created.reminder_time}. What would you like to do next?`,
    );
  }

  public async deleteReminderById(reminderId: string): Promise<void> {
    const idToken = this.getIdToken();
    if (!idToken) return;
    await deleteMedicineReminder(idToken, reminderId);
    this.reminders = this.reminders.filter((r) => r.id !== reminderId);
    this.statusNote = 'Medicine reminder deleted.';
    await this.speakPromptAndListen('Medicine reminder deleted. What would you like to do next?');
  }

  private recordTurn(role: 'user' | 'assistant', text: string): void {
    this.history = [...this.history.slice(-11), { role, text }];
  }

  private async speakPromptAndListen(prompt: string): Promise<void> {
    this.lastPrompt = prompt;
    this.recordTurn('assistant', prompt);
    this.emit();
    const next = await this.engine.speakAndListen(prompt);
    if (next) {
      await this.handleUserInput(next);
    }
  }

  public async startVoiceOnboarding(): Promise<void> {
    this.activeModule = 'home';
    this.profileSubStep = 'none';
    this.awaitingName = true;
    await this.speakPromptAndListen(
      'Welcome to VisionAssist. I am your personal vision assistant. May I know your name?',
    );
  }

  public async greetAfterAuth(reason: 'registered' | 'logged_in'): Promise<void> {
    if (this.userProfile.auth_provider === 'direct_access') {
      await this.startVoiceOnboarding();
      return;
    }
    this.activeModule = 'home';
    this.profileSubStep = 'none';
    this.awaitingName = false;
    const greeting =
      reason === 'registered'
        ? `Hello ${this.userProfile.full_name}! How can I help you today? Tell me what task you would like me to perform.`
        : `Hello ${this.userProfile.full_name}! How can I help you today? Tell me what task you would like me to perform.`;
    await this.speakPromptAndListen(greeting);
  }

  public async selectModule(moduleId: DashboardModuleId): Promise<void> {
    this.profileSubStep = 'none';
    this.engine.setPendingConfirmation(null);
    await this.navigationManager.switchTo(moduleId);

    if (moduleId === 'home') {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'stop', seq: this.visionSignalSeq };
      await this.speakPromptAndListen('Returned to the main dashboard. What would you like to do today?');
      return;
    }

    if (moduleId === 'my_profile') {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'stop', seq: this.visionSignalSeq };
      await this.handleMyProfile({});
      return;
    }

    if (moduleId === 'emergency') {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'stop', seq: this.visionSignalSeq };
      await this.handleEmergencyIntent();
      return;
    }

    const descriptor = DASHBOARD_MODULES.find((m) => m.id === moduleId);
    const label = descriptor?.title ?? moduleId;
    this.memory.last_module = moduleId;

    if (
      moduleId === 'surroundings' ||
      moduleId === 'object_detection' ||
      moduleId === 'obstacle_detection' ||
      moduleId === 'read_text'
    ) {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'start_live', seq: this.visionSignalSeq };
      const startPhrase =
        moduleId === 'object_detection'
          ? 'Object detection activated. Starting camera. Please point your camera towards your surroundings.'
          : moduleId === 'obstacle_detection'
            ? 'Obstacle detection activated. Starting camera. Please point your camera ahead.'
            : moduleId === 'read_text'
              ? 'Text recognition activated. Starting camera. Please point your camera at the text.'
              : 'Scene description activated. Starting camera. Please point your camera towards your surroundings.';
      this.statusNote = `${label} live scanning active. Say "Stop" when finished.`;
      await this.speakPromptAndListen(startPhrase);
      return;
    }

    if (
      moduleId === 'medicine_assistance' ||
      moduleId === 'prescription_reader'
    ) {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'start_live', seq: this.visionSignalSeq };
      this.statusNote = `${label} camera active. Hold steady while scanning.`;
      await this.speakPromptAndListen(
        `Opening camera for ${label.toLowerCase()}. Please hold steady.`,
      );
      return;
    }

    if (
      moduleId === 'navigation' ||
      moduleId === 'medicine_reminders' ||
      moduleId === 'healthcare_assistance'
    ) {
      this.visionSignalSeq += 1;
      this.visionLiveSignal = { action: 'stop', seq: this.visionSignalSeq };
    }

    if (moduleId === 'medicine_reminders') {
      this.statusNote = 'Medicine Reminders active.';
      await this.speakPromptAndListen(
        'Medicine Reminders opened. Say Remind me to take my medicine at 9 AM, Show reminders, or Delete a reminder.',
      );
      return;
    }

    if (moduleId === 'healthcare_assistance') {
      this.statusNote = 'Healthcare Assistance active.';
      await this.speakPromptAndListen(
        'Healthcare Assistance opened. You can scan medicine packaging, read a prescription, or manage medicine reminders.',
      );
      return;
    }

    this.statusNote = `${label} selected. Ready for ${descriptor?.phaseStatus ?? 'upcoming'} execution.`;
    await this.speakPromptAndListen(
      `${label} opened. What would you like to do next?`,
    );
  }

  public async announceVisionResult(text: string): Promise<void> {
    this.latestVisionSummary = text;
    await this.speakPromptAndListen(text);
  }

  public async stopActiveVisionAndReturnHome(
    spokenMessage = 'Scanning stopped. What would you like to do next?',
  ): Promise<void> {
    this.visionSignalSeq += 1;
    this.visionLiveSignal = { action: 'stop', seq: this.visionSignalSeq };
    this.statusNote = 'Scanning stopped.';
    await this.navigationManager.returnToDashboard();
    await this.speakPromptAndListen(spokenMessage);
  }

  public updateLatestVisionContext(summary: string, detections: DetectedObject[] = []): void {
    this.latestVisionSummary = summary;
    this.latestDetections = detections;
  }

  public async handleUserInput(raw: string): Promise<void> {
    const trimmed = raw.trim();
    if (!trimmed) return;

    this.recordTurn('user', trimmed);
    this.statusNote = null;

    if (this.emergencyCountdownActive && /\b(cancel|stop|abort|no)\b/i.test(trimmed)) {
      this.cancelEmergencyCountdown(true);
      return;
    }

    if (this.awaitingName) {
      const quickIntent = await recognizeIntent({
        transcript: trimmed,
        context: 'onboarding_name',
        expectedType: 'command',
        history: this.history,
        memory: this.memory,
        useBackend: false,
      });
      if (quickIntent.intent === 'unknown') {
        const extractedName = normalizeSpokenName(trimmed);
        if (extractedName) {
          this.awaitingName = false;
          this.userProfile = {
            ...this.userProfile,
            full_name: extractedName,
            auth_provider: 'voice_onboarding',
          };
          this.onProfileUpdated(this.userProfile);
          await this.speakPromptAndListen(
            `Hello ${extractedName}! How can I help you today? Tell me what task you would like me to perform.`,
          );
          return;
        }
        await this.speakPromptAndListen(
          'Sorry, I did not catch your name. Please tell me your name.',
        );
        return;
      }
      this.awaitingName = false;
    }

    if (this.profileSubStep !== 'none') {
      await this.handleProfileSubStep(trimmed);
      return;
    }

    if (
      this.activeModule === 'surroundings' ||
      this.activeModule === 'object_detection' ||
      this.activeModule === 'obstacle_detection' ||
      this.activeModule === 'read_text'
    ) {
      if (/\b(stop scanning|stop camera)\b/i.test(trimmed)) {
        await this.stopActiveVisionAndReturnHome();
        return;
      }
      if (/\b(pause scanning|pause)\b/i.test(trimmed)) {
        this.visionSignalSeq += 1;
        this.visionLiveSignal = { action: 'pause', seq: this.visionSignalSeq };
        this.statusNote = 'Scanning paused.';
        await this.speakPromptAndListen('Scanning paused. Say Resume scanning when ready.');
        return;
      }
      if (/\b(start live scanning|resume scanning|resume)\b/i.test(trimmed)) {
        this.visionSignalSeq += 1;
        this.visionLiveSignal = { action: 'resume', seq: this.visionSignalSeq };
        this.statusNote = 'Live scanning resumed.';
        await this.speakPromptAndListen('Resuming live scanning.');
        return;
      }
      if (/\b(near my feet|lower part|on the floor)\b/i.test(trimmed)) {
        const lowerObjects = this.latestDetections.filter((d) => d.bbox.y_max >= 0.65);
        if (lowerObjects.length > 0) {
          const labels = lowerObjects.map((d) => d.label).join(', ');
          await this.speakPromptAndListen(
            `I can see ${labels} near the lower part of the camera view. Please proceed carefully.`,
          );
          return;
        }
        this.visionCaptureCounter += 1;
        this.emit();
        return;
      }
      if (/\b(what do you see|what is in front|what's in front)\b/i.test(trimmed) && this.latestVisionSummary) {
        await this.speakPromptAndListen(this.latestVisionSummary);
        return;
      }
      if (/\b(take a photo|capture this|upload this image)\b/i.test(trimmed)) {
        this.visionSignalSeq += 1;
        this.visionLiveSignal = { action: 'pause', seq: this.visionSignalSeq };
        this.visionCaptureCounter += 1;
        this.statusNote = 'Capturing single photo for analysis...';
        this.engine.setExecuting('Capturing photo...');
        this.emit();
        return;
      }
    }

    if (
      (this.activeModule === 'surroundings' ||
        this.activeModule === 'object_detection' ||
        this.activeModule === 'obstacle_detection' ||
        this.activeModule === 'read_text' ||
        this.activeModule === 'medicine_assistance' ||
        this.activeModule === 'prescription_reader') &&
      /\b(scan|capture|take photo|check now|read now|analyze|look)\b/i.test(trimmed)
    ) {
      this.visionCaptureCounter += 1;
      this.statusNote = 'Capturing and analyzing visual frame...';
      this.engine.setExecuting('Analyzing visual frame...');
      this.emit();
      return;
    }

    const pending = this.engine.getSnapshot().pendingConfirmation;
    const expectedType = pending ? 'yes_no' : 'command';

    const result = await recognizeIntent({
      transcript: trimmed,
      context: `dashboard:${this.activeModule}`,
      expectedType,
      history: this.history,
      memory: this.memory,
      useBackend: this.useBackendIntent,
    });

    if (
      pending &&
      (!isGlobalPriorityIntent(result.intent) ||
        result.intent === 'confirm_yes' ||
        result.intent === 'confirm_no' ||
        result.intent === 'cancel')
    ) {
      await this.handleConfirmationReply(result.intent);
      return;
    }

    if (result.intent === 'repeat') {
      await this.speakPromptAndListen(this.lastPrompt);
      return;
    }

    if (result.intent === 'help') {
      await this.speakPromptAndListen(HELP_DASHBOARD_PROMPT);
      return;
    }

    if (result.intent === 'go_back') {
      const prev = await this.navigationManager.goBack();
      if (prev) {
        const desc = DASHBOARD_MODULES.find((m) => m.id === prev);
        const title = desc?.title ?? (prev === 'home' ? 'Main Dashboard' : prev);
        this.statusNote = `Returned to ${title}.`;
        await this.speakPromptAndListen(`Going back to ${title}. What would you like to do next?`);
      } else {
        await this.navigationManager.returnToDashboard();
        await this.speakPromptAndListen('You are on the main dashboard. What would you like to do today?');
      }
      return;
    }

    if (result.intent === 'dashboard') {
      await this.navigationManager.returnToDashboard();
      this.statusNote = 'Returned to main dashboard.';
      await this.speakPromptAndListen('Returned to the main dashboard. What would you like to do today?');
      return;
    }

    if (result.intent === 'cancel') {
      await this.stopActiveVisionAndReturnHome('Stopped. What would you like to do today?');
      return;
    }

    this.engine.setExecuting(`Running ${result.intent.replace(/_/g, ' ')}...`);

    switch (result.intent) {
      case 'emergency':
        await this.handleEmergencyIntent();
        return;

      case 'exit':
        await this.handleExitIntent();
        return;

      case 'my_profile':
        await this.handleMyProfile(result.entities);
        return;

      case 'navigation':
        await this.handleNavigationIntent(result.entities);
        return;

      case 'medicine_reminders':
        await this.handleMedicineReminderIntent(result.entities, trimmed);
        return;

      case 'surroundings':
      case 'object_detection':
      case 'obstacle_detection':
      case 'read_text':
      case 'medicine_assistance':
      case 'prescription_reader': {
        await this.selectModule(result.intent);
        return;
      }

      case 'healthcare_assistance':
        await this.selectModule(result.intent);
        return;

      case 'follow_up': {
        try {
          const reply = await requestFollowUpAnswer({
            question: trimmed,
            latestVisionSummary: this.latestVisionSummary,
            latestDetections: this.latestDetections as unknown as Array<Record<string, unknown>>,
          });
          await this.speakPromptAndListen(reply.answer);
        } catch {
          await this.speakPromptAndListen(
            this.latestVisionSummary || 'I do not have a recent scan to reference yet.',
          );
        }
        return;
      }

      default:
        if (result.clarificationQuestion) {
          await this.speakPromptAndListen(result.clarificationQuestion);
          return;
        }
        await this.speakPromptAndListen(
          `I heard "${result.normalizedText}". Say Help to hear all Trinetra commands, or say Repeat.`,
        );
    }
  }

  private async handleConfirmationReply(intent: TrinetraIntent): Promise<void> {
    const pending = this.engine.getSnapshot().pendingConfirmation;
    if (!pending) return;

    if (intent === 'confirm_yes') {
      this.engine.setPendingConfirmation(null);
      this.engine.setState('PROCESSING');
      const outcome = await pending.onConfirm();
      if (typeof outcome === 'string' && outcome.trim()) {
        await this.speakPromptAndListen(outcome);
      }
      return;
    }

    if (intent === 'confirm_no' || intent === 'cancel') {
      this.engine.setPendingConfirmation(null);
      this.engine.setState('PROCESSING');
      const cancelMsg = pending.onCancel
        ? await pending.onCancel()
        : 'Cancelled. What would you like to do today?';
      if (typeof cancelMsg === 'string' && cancelMsg.trim()) {
        await this.speakPromptAndListen(cancelMsg);
      }
      return;
    }

    if (intent === 'repeat') {
      await this.speakPromptAndListen(pending.prompt);
      return;
    }

    await this.speakPromptAndListen(`Please say Yes or No. ${pending.prompt}`);
  }

  private async handleEmergencyIntent(): Promise<void> {
    this.activeModule = 'emergency';
    this.onNavigateModule?.('emergency');
    const prompt = 'Do you need emergency assistance? Please say Yes or No.';
    this.engine.setPendingConfirmation({
      prompt,
      actionLabel: 'Emergency SOS Confirmation',
      isSecurityConfirmation: true,
      onConfirm: async () => {
        this.startEmergencyCountdown('voice');
        return 'Emergency confirmed. Sending alert in 5 seconds. Say Cancel to abort.';
      },
      onCancel: async () => {
        this.activeModule = 'home';
        this.onNavigateModule?.('home');
        return 'Emergency request cancelled. What would you like to do today?';
      },
    });
    await this.speakPromptAndListen(prompt);
  }

  private async handleExitIntent(): Promise<void> {
    const prompt = 'Are you sure you want to sign out and exit Trinetra? Please say Yes or No.';
    this.engine.setPendingConfirmation({
      prompt,
      actionLabel: 'Confirm Sign Out',
      isSecurityConfirmation: true,
      onConfirm: async () => {
        await this.onSignOut();
      },
      onCancel: async () => 'Okay, staying signed in. What would you like to do today?',
    });
    await this.speakPromptAndListen(prompt);
  }

  private async handleMyProfile(entities: Record<string, string>): Promise<void> {
    this.activeModule = 'my_profile';
    this.memory.last_module = 'my_profile';
    this.onNavigateModule?.('my_profile');

    if (entities.profile_action === 'add_emergency_contact') {
      this.profileSubStep = 'add_contact_name';
      await this.speakPromptAndListen('Please tell me the emergency contact full name.');
      return;
    }

    if (entities.profile_action === 'change_preferences' || /\bpreference/i.test(this.history[this.history.length - 1]?.text ?? '')) {
      this.profileSubStep = 'change_preferences';
      await this.speakPromptAndListen(
        'Would you like slower, normal, or faster speech speed? Please say Slower, Normal, or Faster.',
      );
      return;
    }

    if (/\bupdate\b.*\bphone/i.test(this.history[this.history.length - 1]?.text ?? '')) {
      const prompt =
        'Updating your verified mobile number requires signing out and verifying the new number with Firebase OTP. Do you want to sign out now? Please say Yes or No.';
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: 'Sign out to update phone number',
        isSecurityConfirmation: true,
        onConfirm: async () => {
          await this.onSignOut();
        },
        onCancel: async () => 'Kept your current mobile number. What would you like to do next?',
      });
      await this.speakPromptAndListen(prompt);
      return;
    }

    const contacts = this.userProfile.emergency_contacts;
    const contactSummary =
      contacts.length > 0
        ? `Emergency contact is ${contacts[0].name} at ${formatPhoneDigitByDigit(contacts[0].phone_number)}.`
        : 'No emergency contact is saved yet.';

    await this.speakPromptAndListen(
      `Your name is ${this.userProfile.full_name}. Verified mobile number is ${formatPhoneDigitByDigit(this.userProfile.phone_number)}. ${contactSummary} You can say Add emergency contact, or choose another feature.`,
    );
  }

  public async updateAccessibilityPreferences(prefs: UserPreferences): Promise<void> {
    this.engine.setSpeechPreferences({
      rate: prefs.speech_rate,
      preferElevenLabs: prefs.prefer_elevenlabs,
    });
    const idToken = this.getIdToken();
    if (idToken) {
      try {
        const updated = await updateUserPreferences(idToken, prefs);
        this.userProfile = updated;
        this.onProfileUpdated(updated);
      } catch {
        // Keep local voice preference applied even if offline
      }
    }
    this.statusNote = `Speech rate set to ${prefs.speech_rate}x.`;
    this.emit();
  }

  private async handleProfileSubStep(raw: string): Promise<void> {
    if (/\bcancel\b|\bstop\b/i.test(raw)) {
      this.profileSubStep = 'none';
      await this.speakPromptAndListen('Cancelled. What would you like to do next?');
      return;
    }

    if (this.profileSubStep === 'change_preferences') {
      let rate: number | null = null;
      let label = 'normal';
      if (/\bslow/i.test(raw)) {
        rate = 0.8;
        label = 'slower';
      } else if (/\bfast/i.test(raw)) {
        rate = 1.2;
        label = 'faster';
      } else if (/\bnormal|default|medium/i.test(raw)) {
        rate = 0.96;
        label = 'normal';
      }

      if (rate === null) {
        await this.speakPromptAndListen('Please say Slower, Normal, or Faster.');
        return;
      }

      this.profileSubStep = 'none';
      const nextPrefs: UserPreferences = {
        speech_rate: rate,
        prefer_elevenlabs: this.userProfile.preferences?.prefer_elevenlabs ?? true,
        high_contrast: this.userProfile.preferences?.high_contrast ?? true,
      };
      await this.updateAccessibilityPreferences(nextPrefs);
      await this.speakPromptAndListen(
        `Speech speed updated to ${label}. What would you like to do next?`,
      );
      return;
    }

    if (this.profileSubStep === 'add_contact_name') {
      const name = normalizeSpokenName(raw);
      if (name.length < 2) {
        await this.speakPromptAndListen('Please tell me a valid full name for your emergency contact.');
        return;
      }
      this.pendingContactName = name;
      this.profileSubStep = 'add_contact_phone';
      await this.speakPromptAndListen(`Please tell me the mobile number for ${name}.`);
      return;
    }

    if (this.profileSubStep === 'add_contact_phone') {
      const normalized = normalizePhoneNumber(raw);
      if (!normalized.isValid) {
        await this.speakPromptAndListen('I could not recognize a valid 10-digit mobile number. Please repeat it.');
        return;
      }
      this.pendingContactPhone = normalized.e164;
      this.profileSubStep = 'confirm_contact';
      const spokenDigits = formatPhoneDigitByDigit(this.pendingContactPhone);
      await this.speakPromptAndListen(
        `I heard emergency contact ${this.pendingContactName} at ${spokenDigits}. Is that correct? Please say Yes or No.`,
      );
      return;
    }

    if (this.profileSubStep === 'confirm_contact') {
      const intent = await recognizeIntent({
        transcript: raw,
        expectedType: 'yes_no',
        useBackend: false,
      });

      if (intent.intent === 'confirm_no') {
        this.profileSubStep = 'add_contact_name';
        await this.speakPromptAndListen('Okay, let us try again. Please tell me the emergency contact full name.');
        return;
      }

      if (intent.intent !== 'confirm_yes') {
        await this.speakPromptAndListen('Please say Yes to save this emergency contact, or No to re-enter.');
        return;
      }

      this.profileSubStep = 'none';
      const idToken = this.getIdToken();
      if (!idToken) {
        await this.speakPromptAndListen(
          'Your Firebase session token is unavailable right now. Please sign in again to save profile changes.',
        );
        return;
      }

      const contact: EmergencyContact = {
        name: this.pendingContactName,
        phone_number: this.pendingContactPhone,
        relationship: 'Emergency Contact',
      };

      try {
        const updated = await addEmergencyContact(idToken, contact);
        this.userProfile = updated;
        this.onProfileUpdated(updated);
        this.statusNote = `Saved emergency contact ${contact.name}.`;
        await this.speakPromptAndListen(
          `Emergency contact ${contact.name} saved to your profile. What would you like to do next?`,
        );
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not save emergency contact.';
        await this.speakPromptAndListen(`${message} What would you like to do next?`);
      }
    }
  }

  private async handleNavigationIntent(entities: Record<string, string>): Promise<void> {
    await this.navigationManager.switchTo('navigation');

    if (entities.nav_action === 'where_am_i') {
      try {
        const gps = await getCurrentGeoCoordinates();
        if (!gps) {
          const msg = 'GPS location is currently unavailable. Please allow location access.';
          this.statusNote = msg;
          await this.speakPromptAndListen(msg);
          return;
        }
        const msg = `Your current GPS location is latitude ${gps.latitude.toFixed(4)}, longitude ${gps.longitude.toFixed(4)}.`;
        this.statusNote = msg;
        await this.speakPromptAndListen(msg);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Unable to determine your GPS location.';
        this.statusNote = msg;
        await this.speakPromptAndListen(msg);
      }
      return;
    }

    const destination = entities.destination?.trim();
    const category = (entities.category as DestinationCategory | undefined) ?? 'general';
    const searchPref = entities.search_preference?.trim();
    const area = entities.area?.trim();
    const navAction = entities.navigation_action?.trim();
    const selectionIdx = entities.selection_index ? Number(entities.selection_index) - 1 : -1;

    if (category !== 'general') {
      this.lastNavigationCategory = category;
    }

    if (navAction === 'compare_nearest' && this.lastNavigationResults.length > 0) {
      const nearest = this.lastNavigationResults[0];
      this.selectedNavigationDest = nearest;
      const distText =
        typeof nearest.distance_meters === 'number'
          ? nearest.distance_meters >= 1000
            ? `${(nearest.distance_meters / 1000).toFixed(1)} kilometres`
            : `${nearest.distance_meters} metres`
          : 'nearby';
      await this.speakPromptAndListen(
        `The nearest option is ${nearest.name}, approximately ${distText} away. Say Yes to start navigation.`,
      );
      return;
    }

    if (navAction === 'distance' && this.selectedNavigationDest) {
      const d = this.selectedNavigationDest;
      const distText =
        typeof d.distance_meters === 'number'
          ? d.distance_meters >= 1000
            ? `${(d.distance_meters / 1000).toFixed(1)} kilometres`
            : `${d.distance_meters} metres`
          : 'nearby';
      await this.speakPromptAndListen(`${d.name} is ${distText} away.`);
      return;
    }

    if (
      (navAction === 'details' || selectionIdx >= 0) &&
      this.lastNavigationResults.length > 0
    ) {
      const idx = selectionIdx >= 0 ? selectionIdx : 0;
      const target = this.lastNavigationResults[idx];
      if (target) {
        this.selectedNavigationDest = target;
        this.memory.last_facility = target.name;
        const parts = [target.name];
        if (typeof target.distance_meters === 'number') {
          parts.push(
            target.distance_meters >= 1000
              ? `${(target.distance_meters / 1000).toFixed(1)} kilometres away`
              : `${target.distance_meters} metres away`,
          );
        }
        if (target.address) parts.push(`Address: ${target.address}`);
        if (target.phone_number) parts.push(`Phone: ${target.phone_number}`);
        if (target.opening_hours) parts.push(`Hours: ${target.opening_hours}`);
        if (typeof target.rating === 'number') parts.push(`Rating: ${target.rating} out of 5`);
        const prompt =
          navAction === 'details'
            ? `${parts.join('. ')}. Would you like me to start navigation there?`
            : `You selected ${target.name}. Would you like me to start navigation?`;
        const gps = await getCurrentGeoCoordinates().catch(() => null);
        this.engine.setPendingConfirmation({
          prompt,
          actionLabel: `Navigate to ${target.name}`,
          isSecurityConfirmation: false,
          onConfirm: async () => {
            if (!gps) {
              return `Selected ${target.name}. Enable device GPS location to compute turn-by-turn steps.`;
            }
            const route = await planNavigationRoute({
              origin_lat: gps.latitude,
              origin_lng: gps.longitude,
              dest_lat: target.latitude,
              dest_lng: target.longitude,
              destination_name: target.name,
            });
            return `${route.spoken_overview}. ${route.safety_notice}`;
          },
          onCancel: async () => 'Navigation cancelled. Which destination would you like instead?',
        });
        await this.speakPromptAndListen(prompt);
        return;
      }
    }

    if (!destination && !area && category !== 'general' && !searchPref) {
      const catLabel = category.replace(/_/g, ' ');
      await this.speakPromptAndListen(
        `Would you like the nearest ${catLabel} or a particular ${catLabel}?`,
      );
      return;
    }

    const effectiveQuery = area
      ? `${(this.lastNavigationCategory !== 'general' ? this.lastNavigationCategory.replace(/_/g, ' ') : destination || 'place')} near ${area}`
      : destination || (category !== 'general' ? category.replace(/_/g, ' ') : '');

    if (!effectiveQuery) {
      this.statusNote = 'Navigation active. Say where you would like to go.';
      await this.speakPromptAndListen('Sure! Where would you like to go?');
      return;
    }

    this.memory.destination = effectiveQuery;
    this.statusNote = `Searching destinations matching "${effectiveQuery}"...`;
    this.emit();

    try {
      const gps = await getCurrentGeoCoordinates().catch(() => null);
      const searchRes = await searchNavigationDestinations({
        query: effectiveQuery,
        category: this.lastNavigationCategory,
        lat: gps?.latitude,
        lng: gps?.longitude,
      });

      if (searchRes.destinations.length === 0) {
        this.statusNote = `No destinations found for "${effectiveQuery}".`;
        await this.speakPromptAndListen(
          `I could not find destinations matching ${effectiveQuery}. Try saying nearest hospital, railway station, or a specific place name.`,
        );
        return;
      }

      this.lastNavigationResults = searchRes.destinations;
      const first = searchRes.destinations[0];
      this.selectedNavigationDest = first;
      this.memory.last_facility = first.name;
      const topSummary = searchRes.destinations
        .slice(0, 3)
        .map((place, index) => `${index + 1}. ${place.name}${place.address ? ` (${place.address})` : ''}`)
        .join(', ');

      this.statusNote = `Found ${searchRes.destinations.length} destination(s) for "${effectiveQuery}". Top match: ${first.name}.`;
      const confirmPrompt = `I found ${searchRes.destinations.length} option${searchRes.destinations.length > 1 ? 's' : ''}: ${topSummary}. Say Yes to start voice-guided directions to ${first.name}, or No to choose another option from the screen.`;

      this.engine.setPendingConfirmation({
        prompt: confirmPrompt,
        actionLabel: `Navigate to ${first.name}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          try {
            if (!gps) {
              return `Selected ${first.name}, ${first.address}. Enable device GPS location in the Navigation panel to compute turn-by-turn steps.`;
            }
            const route = await planNavigationRoute({
              origin_lat: gps.latitude,
              origin_lng: gps.longitude,
              dest_lat: first.latitude,
              dest_lng: first.longitude,
              destination_name: first.name,
            });
            const distanceKm = (route.total_distance_meters / 1000).toFixed(1);
            this.statusNote = `Route active to ${first.name} (${distanceKm} km, ${route.total_duration_minutes} min).`;
            const firstInstruction = route.steps[0]?.instruction ?? 'Proceed along the highlighted route.';
            return `${route.spoken_overview}. First instruction: ${firstInstruction} ${route.safety_notice}`;
          } catch (err) {
            return err instanceof Error ? err.message : 'Unable to calculate route right now.';
          }
        },
        onCancel: async () => `Route start cancelled. You can pick any destination in Navigation.`,
      });

      await this.speakPromptAndListen(confirmPrompt);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Navigation search failed.';
      this.statusNote = message;
      await this.speakPromptAndListen(`${message} What would you like to do next?`);
    }
  }

  private async handleMedicineReminderIntent(
    entities: Record<string, string>,
    rawTranscript = '',
  ): Promise<void> {
    this.activeModule = 'medicine_reminders';
    this.memory.last_module = 'medicine_reminders';
    this.onNavigateModule?.('medicine_reminders');

    const idToken = this.getIdToken();

    if (/\bshow\b|\blist\b|\bmy reminders\b|\bread\b/i.test(rawTranscript)) {
      if (idToken) {
        try {
          const list = await listMedicineReminders(idToken);
          this.reminders = list;
        } catch {
          // Keep existing cached list if backend unreachable
        }
      }
      if (this.reminders.length === 0) {
        await this.speakPromptAndListen(
          'You have no medicine reminders saved yet. Say Remind me to take my medicine at 9 AM to add one.',
        );
        return;
      }
      const summary = this.reminders
        .slice(0, 4)
        .map((r) => `${r.medicine_name} at ${r.reminder_time}`)
        .join(', ');
      await this.speakPromptAndListen(
        `You have ${this.reminders.length} medicine reminders: ${summary}. What would you like to do next?`,
      );
      return;
    }

    if (/\bdelete\b|\bremove\b/i.test(rawTranscript)) {
      if (this.reminders.length === 0) {
        await this.speakPromptAndListen('There are no saved reminders to delete.');
        return;
      }
      const target = this.reminders[0];
      const prompt = `Do you want to delete the reminder for ${target.medicine_name} at ${target.reminder_time}? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Delete reminder: ${target.medicine_name}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          if (idToken) {
            await deleteMedicineReminder(idToken, target.id);
          }
          this.reminders = this.reminders.filter((r) => r.id !== target.id);
          this.statusNote = `Deleted reminder for ${target.medicine_name}.`;
          return `Deleted reminder for ${target.medicine_name}. What would you like to do next?`;
        },
        onCancel: async () => 'Kept your reminder. What would you like to do next?',
      });
      await this.speakPromptAndListen(prompt);
      return;
    }

    if (entities.reminder_time) {
      const medName = entities.medicine_name || 'Medicine';
      const remTime = entities.reminder_time;
      this.memory.reminder_time = remTime;
      if (entities.medicine_name) {
        this.memory.medicine_name = entities.medicine_name;
      }
      const prompt = `You asked for a daily reminder to take ${medName} at ${remTime}. Should I save this? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Save reminder: ${medName} at ${remTime}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          if (idToken) {
            try {
              const saved = await createMedicineReminder(idToken, {
                medicine_name: medName,
                reminder_time: remTime,
                frequency: 'daily',
                start_date: formatLocalDateYYYYMMDD(new Date()),
                end_date: null,
              });
              this.reminders = [saved, ...this.reminders];
              this.statusNote = `Saved reminder for ${saved.medicine_name} at ${saved.reminder_time}.`;
              return `Reminder saved for ${saved.medicine_name} at ${saved.reminder_time} daily. What would you like to do next?`;
            } catch (err) {
              const errMsg = err instanceof Error ? err.message : 'Unable to save reminder to server.';
              this.statusNote = errMsg;
              return `${errMsg} What would you like to do next?`;
            }
          }
          this.statusNote = `Reminder details (${medName} at ${remTime}) stored in context.`;
          return `Reminder details noted for ${remTime}. Sign in with Firebase to persist reminders.`;
        },
        onCancel: async () => {
          delete this.memory.reminder_time;
          return 'Reminder cancelled. What would you like to do next?';
        },
      });
      await this.speakPromptAndListen(prompt);
      return;
    }

    await this.speakPromptAndListen(
      'Medicine Reminders selected. You can say Remind me to take my medicine at 9 AM, Show reminders, or Delete a reminder.',
    );
  }
}
