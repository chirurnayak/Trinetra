import {
  addEmergencyContact,
  type ConversationTurnPayload,
} from '../../services/apiClient';
import type { EmergencyContact, UserProfile } from '../../types/auth';
import type { TrinetraIntent } from '../../types/voice';
import {
  formatPhoneDigitByDigit,
  normalizePhoneNumber,
  normalizeSpokenName,
} from '../authentication/phoneUtils';
import { recognizeIntent } from './intentRecognition';
import type { VoiceEngine } from './voiceEngine';

export type DashboardModuleId =
  | 'home'
  | 'object_detection'
  | 'obstacle_detection'
  | 'read_text'
  | 'medicine_assistance'
  | 'prescription_reader'
  | 'medicine_reminders'
  | 'healthcare_assistance'
  | 'emergency'
  | 'navigation'
  | 'bus_booking'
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
    phaseStatus: 'Phase 5',
  },
  {
    id: 'prescription_reader',
    title: 'Prescription Reader',
    description: 'Read printed and handwritten prescriptions aloud safely.',
    sampleVoiceCommand: 'Read prescription',
    phaseStatus: 'Phase 5',
  },
  {
    id: 'medicine_reminders',
    title: 'Medicine Reminders',
    description: 'Schedule and manage spoken medication reminders.',
    sampleVoiceCommand: 'Remind me to take my medicine at 9 AM',
    phaseStatus: 'Phase 5',
  },
  {
    id: 'healthcare_assistance',
    title: 'Healthcare Assistance',
    description: 'Search hospitals/clinics and request appointments.',
    sampleVoiceCommand: 'Find nearest hospital',
    phaseStatus: 'Phase 5',
  },
  {
    id: 'emergency',
    title: 'Emergency',
    description: 'Voice-confirmed SOS alert with GPS location sharing.',
    sampleVoiceCommand: 'Emergency',
    phaseStatus: 'Phase 6',
  },
  {
    id: 'navigation',
    title: 'Navigation',
    description: 'GPS-guided spoken route navigation to destinations.',
    sampleVoiceCommand: 'Navigate to the nearest hospital',
    phaseStatus: 'Phase 7',
  },
  {
    id: 'bus_booking',
    title: 'Bus Booking',
    description: 'Search and book bus routes using voice.',
    sampleVoiceCommand: 'Book a bus from Mangalore to Udupi',
    phaseStatus: 'Phase 8',
  },
  {
    id: 'my_profile',
    title: 'My Profile',
    description: 'Read your verified profile and manage emergency contacts.',
    sampleVoiceCommand: 'Read my profile',
    phaseStatus: 'Active',
  },
];

type ProfileSubStep = 'none' | 'add_contact_name' | 'add_contact_phone' | 'confirm_contact';

export interface DashboardConversationSnapshot {
  activeModule: DashboardModuleId;
  memory: Record<string, string>;
  history: ConversationTurnPayload[];
  lastPrompt: string;
  userProfile: UserProfile;
  profileSubStep: ProfileSubStep;
  statusNote: string | null;
  visionCaptureCounter: number;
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
  'You can say Object Detection, Obstacle Detection, Read Text, Medicine Assistance, Prescription Reader, Medicine Reminders, Healthcare Assistance, Emergency, Navigation, Bus Booking, My Profile, or Exit.';

export class DashboardConversationController {
  private readonly engine: VoiceEngine;
  private readonly getIdToken: () => string | null;
  private readonly onProfileUpdated: (profile: UserProfile) => void;
  private readonly onSignOut: () => Promise<void>;
  private readonly onNavigateModule?: (moduleId: DashboardModuleId) => void;
  private readonly useBackendIntent: boolean;
  private readonly listeners = new Set<DashboardListener>();

  private activeModule: DashboardModuleId = 'home';
  private memory: Record<string, string> = {};
  private history: ConversationTurnPayload[] = [];
  private lastPrompt = 'What would you like to do today?';
  private userProfile: UserProfile;
  private profileSubStep: ProfileSubStep = 'none';
  private pendingContactName = '';
  private pendingContactPhone = '';
  private statusNote: string | null = null;
  private visionCaptureCounter = 0;

  constructor(engine: VoiceEngine, options: DashboardControllerOptions) {
    this.engine = engine;
    this.userProfile = options.userProfile;
    this.getIdToken = options.getIdToken;
    this.onProfileUpdated = options.onProfileUpdated;
    this.onSignOut = options.onSignOut;
    this.onNavigateModule = options.onNavigateModule;
    this.useBackendIntent = options.useBackendIntent ?? true;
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
    };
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

  public async greetAfterAuth(reason: 'registered' | 'logged_in'): Promise<void> {
    this.activeModule = 'home';
    this.profileSubStep = 'none';
    const greeting =
      reason === 'registered'
        ? `Registration successful. Welcome to Trinetra, ${this.userProfile.full_name}. What would you like to do today?`
        : `Welcome back, ${this.userProfile.full_name}. What would you like to do today?`;
    await this.speakPromptAndListen(greeting);
  }

  public async selectModule(moduleId: DashboardModuleId): Promise<void> {
    this.activeModule = moduleId;
    this.onNavigateModule?.(moduleId);

    if (moduleId === 'home') {
      await this.speakPromptAndListen('Returned to the main dashboard. What would you like to do today?');
      return;
    }

    if (moduleId === 'my_profile') {
      await this.handleMyProfile({});
      return;
    }

    if (moduleId === 'emergency') {
      await this.handleEmergencyIntent();
      return;
    }

    const descriptor = DASHBOARD_MODULES.find((m) => m.id === moduleId);
    const label = descriptor?.title ?? moduleId;
    this.memory.last_module = moduleId;

    if (
      moduleId === 'object_detection' ||
      moduleId === 'obstacle_detection' ||
      moduleId === 'read_text'
    ) {
      this.statusNote = `${label} active. Start camera or upload an image, then say "Scan".`;
      await this.speakPromptAndListen(
        `${label} opened. Start the camera or upload an image, then say Scan when ready.`,
      );
      return;
    }

    this.statusNote = `${label} selected. Ready for ${descriptor?.phaseStatus ?? 'upcoming'} execution.`;
    await this.speakPromptAndListen(
      `${label} opened. Full execution for ${label} will be connected in ${descriptor?.phaseStatus ?? 'the next phase'}. What would you like to do next?`,
    );
  }

  public async announceVisionResult(text: string): Promise<void> {
    await this.speakPromptAndListen(text);
  }

  public async handleUserInput(raw: string): Promise<void> {
    const trimmed = raw.trim();
    if (!trimmed) return;

    this.recordTurn('user', trimmed);
    this.statusNote = null;

    if (this.profileSubStep !== 'none') {
      await this.handleProfileSubStep(trimmed);
      return;
    }

    if (
      (this.activeModule === 'object_detection' ||
        this.activeModule === 'obstacle_detection' ||
        this.activeModule === 'read_text') &&
      /\b(scan|capture|take photo|check now|read now|analyze|look)\b/i.test(trimmed)
    ) {
      this.visionCaptureCounter += 1;
      this.statusNote = 'Capturing and analyzing visual frame...';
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

    if (pending) {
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

    if (result.intent === 'cancel') {
      this.activeModule = 'home';
      this.onNavigateModule?.('home');
      await this.speakPromptAndListen('Cancelled. What would you like to do today?');
      return;
    }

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

      case 'bus_booking':
        await this.handleBusBookingIntent(result.entities);
        return;

      case 'medicine_reminders':
        await this.handleMedicineReminderIntent(result.entities);
        return;

      case 'object_detection':
      case 'obstacle_detection':
      case 'read_text':
        await this.selectModule(result.intent);
        return;

      case 'medicine_assistance':
      case 'prescription_reader':
      case 'healthcare_assistance':
        await this.handleModulePreviewIntent(result.intent);
        return;

      default:
        await this.speakPromptAndListen(
          `I heard "${result.normalizedText}". Say Help to hear all 12 Trinetra commands, or say Repeat.`,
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
        this.statusNote = 'Emergency confirmation recorded. Live GPS/SOS dispatch activates in Phase 6.';
        return 'Emergency assistance confirmed. Full GPS location and emergency contact dispatch will be activated in Phase 6. What would you like to do next?';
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

    const contacts = this.userProfile.emergency_contacts;
    const contactSummary =
      contacts.length > 0
        ? `Emergency contact is ${contacts[0].name} at ${formatPhoneDigitByDigit(contacts[0].phone_number)}.`
        : 'No emergency contact is saved yet.';

    await this.speakPromptAndListen(
      `Your name is ${this.userProfile.full_name}. Verified mobile number is ${formatPhoneDigitByDigit(this.userProfile.phone_number)}. ${contactSummary} You can say Add emergency contact, or choose another feature.`,
    );
  }

  private async handleProfileSubStep(raw: string): Promise<void> {
    if (/\bcancel\b|\bstop\b/i.test(raw)) {
      this.profileSubStep = 'none';
      await this.speakPromptAndListen('Cancelled adding emergency contact. What would you like to do next?');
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
    this.activeModule = 'navigation';
    this.memory.last_module = 'navigation';
    this.onNavigateModule?.('navigation');

    if (entities.destination) {
      this.memory.destination = entities.destination;
      const prompt = `You want directions to ${entities.destination}. Is that correct? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm navigation destination: ${entities.destination}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          this.statusNote = `Navigation destination "${entities.destination}" saved in context for Phase 7 GPS routing.`;
          return `Destination ${entities.destination} confirmed. Turn-by-turn GPS navigation will connect in Phase 7. What would you like to do next?`;
        },
        onCancel: async () => {
          delete this.memory.destination;
          return 'Navigation destination cleared. Where would you like to go?';
        },
      });
      await this.speakPromptAndListen(prompt);
      return;
    }

    await this.speakPromptAndListen(
      'Navigation selected. Tell me your destination, such as Navigate to the nearest hospital. Live GPS routing activates in Phase 7.',
    );
  }

  private async handleBusBookingIntent(entities: Record<string, string>): Promise<void> {
    this.activeModule = 'bus_booking';
    this.memory.last_module = 'bus_booking';
    this.onNavigateModule?.('bus_booking');

    if (entities.source && entities.destination) {
      this.memory.bus_source = entities.source;
      this.memory.bus_destination = entities.destination;
      const prompt = `You selected ${entities.source} to ${entities.destination}. Is that correct? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm bus route: ${entities.source} to ${entities.destination}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          this.statusNote = `Bus route ${entities.source} → ${entities.destination} remembered for Phase 8 booking.`;
          return `Route ${entities.source} to ${entities.destination} confirmed. Live bus search and booking will connect in Phase 8. What would you like to do next?`;
        },
        onCancel: async () => {
          delete this.memory.bus_source;
          delete this.memory.bus_destination;
          return 'Bus route cleared. Please tell me your source and destination.';
        },
      });
      await this.speakPromptAndListen(prompt);
      return;
    }

    await this.speakPromptAndListen(
      'Bus Booking selected. You can say Book a bus from Mangalore to Udupi. Live bus availability and booking activate in Phase 8.',
    );
  }

  private async handleMedicineReminderIntent(entities: Record<string, string>): Promise<void> {
    this.activeModule = 'medicine_reminders';
    this.memory.last_module = 'medicine_reminders';
    this.onNavigateModule?.('medicine_reminders');

    if (entities.reminder_time) {
      this.memory.reminder_time = entities.reminder_time;
      if (entities.medicine_name) {
        this.memory.medicine_name = entities.medicine_name;
      }
      const medLabel = entities.medicine_name ? `${entities.medicine_name} ` : 'your medicine ';
      const prompt = `You asked for a reminder to take ${medLabel}at ${entities.reminder_time}. Is that correct? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm reminder time: ${entities.reminder_time}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          this.statusNote = `Reminder details (${medLabel.trim()} at ${entities.reminder_time}) stored in conversation context for Phase 5.`;
          return `Reminder details noted for ${entities.reminder_time}. Persistent reminder scheduling and notifications activate in Phase 5. What would you like to do next?`;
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
      'Medicine Reminders selected. You can say Remind me to take my medicine at 9 AM. Persistent reminder storage activates in Phase 5.',
    );
  }

  private async handleModulePreviewIntent(intent: DashboardModuleId): Promise<void> {
    this.activeModule = intent;
    this.memory.last_module = intent;
    this.onNavigateModule?.(intent);

    const descriptor = DASHBOARD_MODULES.find((m) => m.id === intent);
    const title = descriptor?.title ?? intent;
    const phase = descriptor?.phaseStatus ?? 'an upcoming phase';
    this.statusNote = `${title} recognized (${phase}).`;

    await this.speakPromptAndListen(
      `${title} selected. Full ${title.toLowerCase()} capabilities will be enabled in ${phase}. What would you like to do next?`,
    );
  }
}
