import {
  loginUserProfile,
  registerUserProfile,
} from '../../services/apiClient';
import type {
  AuthFlowMode,
  AuthStep,
  UserProfile,
} from '../../types/auth';
import { recognizeIntent } from '../voice/intentRecognition';
import type { VoiceEngine } from '../voice/voiceEngine';
import {
  formatPhoneDigitByDigit,
  normalizePhoneNumber,
  normalizeSpokenName,
} from './phoneUtils';

export const WELCOME_GREETING =
  'Welcome to Trinetra, your personal healthcare and visual assistance companion. Are you a new user or an existing user?';

export interface AuthWorkflowSnapshot {
  mode: AuthFlowMode;
  step: AuthStep;
  authTransitionReason: 'registered' | 'logged_in' | null;
  fullName: string;
  phoneE164: string;
  userProfile: UserProfile | null;
  statusMessage: string | null;
  errorMessage: string | null;
  isSubmitting: boolean;
  lastPrompt: string;
}

type AuthListener = (snapshot: AuthWorkflowSnapshot) => void;

export interface AuthWorkflowOptions {
  useBackendIntent?: boolean;
  deferGreetingToDashboard?: boolean;
  directAccess?: boolean;
}

export class AuthWorkflowController {
  private readonly engine: VoiceEngine;
  private readonly useBackendIntent: boolean;
  private readonly deferGreetingToDashboard: boolean;
  private readonly listeners = new Set<AuthListener>();

  private mode: AuthFlowMode = 'welcome';
  private step: AuthStep = 'choose_user_type';
  private authTransitionReason: 'registered' | 'logged_in' | null = null;
  private fullName = '';
  private phoneE164 = '';
  private userProfile: UserProfile | null = null;
  private sessionToken: string | null = null;
  private statusMessage: string | null = null;
  private errorMessage: string | null = null;
  private isSubmitting = false;
  private lastPrompt = WELCOME_GREETING;

  constructor(engine: VoiceEngine, options: AuthWorkflowOptions = {}) {
    this.engine = engine;
    this.useBackendIntent = options.useBackendIntent ?? true;
    this.deferGreetingToDashboard = options.deferGreetingToDashboard ?? false;

    if (options.directAccess) {
      const nowIso = new Date().toISOString();
      this.mode = 'authenticated';
      this.step = 'completed';
      this.authTransitionReason = 'logged_in';
      this.fullName = 'Trinetra Guest';
      this.phoneE164 = '+910000000000';
      this.sessionToken = 'trinetra-direct-access';
      this.userProfile = {
        user_id: 'trinetra-guest-user',
        full_name: 'Trinetra Guest',
        phone_number: '+910000000000',
        registration_timestamp: nowIso,
        last_login_at: nowIso,
        emergency_contacts: [],
        preferences: {
          speech_rate: 0.96,
          prefer_elevenlabs: true,
          high_contrast: true,
        },
        auth_provider: 'direct_access',
      };
    }
  }

  public getSnapshot(): AuthWorkflowSnapshot {
    return {
      mode: this.mode,
      step: this.step,
      authTransitionReason: this.authTransitionReason,
      fullName: this.fullName,
      phoneE164: this.phoneE164,
      userProfile: this.userProfile,
      statusMessage: this.statusMessage,
      errorMessage: this.errorMessage,
      isSubmitting: this.isSubmitting,
      lastPrompt: this.lastPrompt,
    };
  }

  public getIdToken(): string | null {
    return this.sessionToken;
  }

  public updateUserProfile(profile: UserProfile): void {
    this.userProfile = profile;
    this.fullName = profile.full_name;
    this.emit();
  }

  public setVoiceUserName(name: string): UserProfile {
    const cleaned = normalizeSpokenName(name) || name.trim() || 'User';
    const slug = cleaned
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '');
    const uid = `visionassist-${slug || 'user'}`;
    const nowIso = new Date().toISOString();
    const updated: UserProfile = {
      ...(this.userProfile ?? {
        user_id: uid,
        full_name: cleaned,
        phone_number: '+910000000000',
        registration_timestamp: nowIso,
        last_login_at: nowIso,
        emergency_contacts: [],
        preferences: {
          speech_rate: 0.96,
          prefer_elevenlabs: true,
          high_contrast: true,
        },
        auth_provider: 'voice_onboarding',
      }),
      user_id: uid,
      full_name: cleaned,
      last_login_at: nowIso,
    };
    this.userProfile = updated;
    this.fullName = cleaned;
    this.sessionToken = `trinetra-profile:${uid}`;
    this.emit();
    return updated;
  }

  public subscribe(listener: AuthListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((l) => l(snap));
  }

  public bindToVoiceEngine(): void {
    this.engine.setUnlockHandler(async () => {
      await this.startWelcomeFlow();
    });
    this.engine.setTranscriptHandler(async (transcript) => {
      await this.handleUserInput(transcript);
    });
  }

  private async promptAndListen(
    prompt: string,
    listenAfter = true,
  ): Promise<void> {
    this.lastPrompt = prompt;
    this.emit();
    if (listenAfter) {
      await this.engine.speakAndListen(prompt);
    } else {
      await this.engine.speak(prompt);
    }
  }

  public async startWelcomeFlow(): Promise<void> {
    this.mode = 'welcome';
    this.step = 'choose_user_type';
    this.authTransitionReason = null;
    this.errorMessage = null;
    this.statusMessage = null;
    this.isSubmitting = false;
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen(WELCOME_GREETING);
  }

  public async beginNewUserRegistration(): Promise<void> {
    this.mode = 'register';
    this.step = 'capture_name';
    this.fullName = '';
    this.phoneE164 = '';
    this.errorMessage = null;
    this.statusMessage = 'Starting voice profile registration (name & phone number).';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your full name.');
  }

  public async beginExistingUserLogin(): Promise<void> {
    this.mode = 'login';
    this.step = 'capture_phone';
    this.phoneE164 = '';
    this.errorMessage = null;
    this.statusMessage = 'Looking up an existing Trinetra profile by mobile number.';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your registered mobile number.');
  }

  public async changePhoneNumber(): Promise<void> {
    if (this.mode === 'authenticated') return;
    this.phoneE164 = '';
    this.errorMessage = null;
    this.statusMessage = 'Enter or speak a new mobile number.';
    this.step = 'capture_phone';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your mobile number.');
  }

  public async signOut(): Promise<void> {
    this.userProfile = null;
    this.sessionToken = null;
    this.fullName = '';
    this.phoneE164 = '';
    this.authTransitionReason = null;
    this.statusMessage = 'Profile closed.';
    this.errorMessage = null;
    this.engine.setPendingConfirmation(null);
    await this.startWelcomeFlow();
  }

  private async handleGlobalMetaIntent(
    transcript: string,
    expectedType?: string,
  ): Promise<'repeat' | 'help' | 'cancel' | 'none'> {
    // Check meta-commands locally (0ms) so spoken names or phone digits never trigger backend intent calls.
    const parsed = await recognizeIntent({
      transcript,
      context: `auth:${this.mode}:${this.step}`,
      expectedType,
      useBackend: false,
    });
    if (parsed.intent === 'repeat') {
      await this.promptAndListen(this.lastPrompt);
      return 'repeat';
    }
    if (parsed.intent === 'help') {
      await this.promptAndListen(
        'You can say New user to register with your name and mobile number, Existing user to look up your profile, Repeat to hear the question again, or Cancel to start over.',
      );
      return 'help';
    }
    if (parsed.intent === 'cancel') {
      await this.startWelcomeFlow();
      return 'cancel';
    }
    return 'none';
  }

  public async handleUserInput(transcript: string): Promise<void> {
    const cleaned = transcript.trim();
    if (!cleaned) return;
    this.errorMessage = null;

    if (this.mode === 'authenticated') return;

    if (this.step === 'choose_user_type') {
      const meta = await this.handleGlobalMetaIntent(cleaned);
      if (meta !== 'none') return;

      const parsed = await recognizeIntent({
        transcript: cleaned,
        context: 'auth:choose_user_type',
        useBackend: this.useBackendIntent,
      });

      if (parsed.intent === 'new_user') {
        await this.beginNewUserRegistration();
        return;
      }
      if (parsed.intent === 'existing_user') {
        await this.beginExistingUserLogin();
        return;
      }

      await this.promptAndListen(
        'I did not catch that. Please say New user or Existing user.',
      );
      return;
    }

    if (this.step === 'capture_name') {
      const meta = await this.handleGlobalMetaIntent(cleaned);
      if (meta !== 'none') return;

      const name = normalizeSpokenName(cleaned);
      if (name.length < 2) {
        this.errorMessage = 'Please provide a valid full name with at least two characters.';
        await this.promptAndListen('I could not hear a full name clearly. Please tell me your full name.');
        return;
      }

      this.fullName = name;
      this.step = 'confirm_name';
      const prompt = `I heard ${this.fullName}. Is that correct? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm full name: ${this.fullName}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          this.step = 'capture_phone';
          this.lastPrompt = 'Please tell me your mobile number.';
          return this.lastPrompt;
        },
        onCancel: async () => {
          this.step = 'capture_name';
          this.lastPrompt = 'Please tell me your full name again.';
          return this.lastPrompt;
        },
      });
      await this.promptAndListen(prompt);
      return;
    }

    if (this.step === 'confirm_name') {
      const meta = await this.handleGlobalMetaIntent(cleaned, 'yes_no');
      if (meta !== 'none') return;

      const parsed = await recognizeIntent({
        transcript: cleaned,
        context: 'auth:confirm_name',
        expectedType: 'yes_no',
        useBackend: this.useBackendIntent,
      });

      if (parsed.intent === 'confirm_yes') {
        this.engine.setPendingConfirmation(null);
        this.step = 'capture_phone';
        await this.promptAndListen('Please tell me your mobile number.');
        return;
      }
      if (parsed.intent === 'confirm_no') {
        this.engine.setPendingConfirmation(null);
        this.step = 'capture_name';
        await this.promptAndListen('Okay, let us try again. Please tell me your full name.');
        return;
      }

      await this.promptAndListen(`Please say Yes if your name is ${this.fullName}, or No to repeat it.`);
      return;
    }

    if (this.step === 'capture_phone') {
      const meta = await this.handleGlobalMetaIntent(cleaned);
      if (meta !== 'none') return;

      const normalized = normalizePhoneNumber(cleaned);
      if (!normalized.isValid) {
        this.errorMessage = 'Please speak or enter a valid 10-digit mobile number.';
        await this.promptAndListen('That mobile number did not look complete. Please tell me your mobile number again.');
        return;
      }

      this.phoneE164 = normalized.e164;
      this.step = 'confirm_phone';
      const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
      const prompt = `I heard ${spokenDigits}. Is this number correct? Please say Yes or No.`;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm mobile number: ${this.phoneE164}`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          await this.completeProfileSubmission();
        },
        onCancel: async () => {
          this.step = 'capture_phone';
          this.lastPrompt = 'Please tell me your mobile number again.';
          return this.lastPrompt;
        },
      });
      await this.promptAndListen(prompt);
      return;
    }

    if (this.step === 'confirm_phone') {
      const meta = await this.handleGlobalMetaIntent(cleaned, 'yes_no');
      if (meta !== 'none') return;

      const parsed = await recognizeIntent({
        transcript: cleaned,
        context: 'auth:confirm_phone',
        expectedType: 'yes_no',
        useBackend: this.useBackendIntent,
      });

      if (parsed.intent === 'confirm_yes') {
        this.engine.setPendingConfirmation(null);
        await this.completeProfileSubmission();
        return;
      }
      if (parsed.intent === 'confirm_no') {
        this.engine.setPendingConfirmation(null);
        this.step = 'capture_phone';
        await this.promptAndListen('Okay. Please tell me your mobile number again.');
        return;
      }

      await this.promptAndListen('Please say Yes if this number is correct, or No to repeat it.');
      return;
    }

    if (this.step === 'offer_registration') {
      const meta = await this.handleGlobalMetaIntent(cleaned, 'yes_no');
      if (meta !== 'none') return;

      const parsed = await recognizeIntent({
        transcript: cleaned,
        context: 'auth:offer_registration',
        expectedType: 'yes_no',
        useBackend: this.useBackendIntent,
      });

      if (parsed.intent === 'confirm_yes' || parsed.intent === 'new_user') {
        this.engine.setPendingConfirmation(null);
        this.mode = 'register';
        this.step = 'capture_name';
        this.errorMessage = null;
        await this.promptAndListen('Great. Let us create your profile. Please tell me your full name.');
        return;
      }
      if (parsed.intent === 'confirm_no') {
        this.engine.setPendingConfirmation(null);
        await this.startWelcomeFlow();
        return;
      }

      await this.promptAndListen('Say Yes to register as a new user, or No to return to the start.');
    }
  }

  public async completeProfileSubmission(): Promise<void> {
    if (this.isSubmitting) return;
    this.isSubmitting = true;
    this.step = 'submitting';
    this.errorMessage = null;
    this.statusMessage =
      this.mode === 'register' ? 'Saving your Trinetra profile...' : 'Searching for your Trinetra profile...';
    this.engine.setExecuting(this.statusMessage);
    this.emit();

    try {
      const wasRegister = this.mode === 'register';
      let profile: UserProfile;
      if (wasRegister) {
        profile = await registerUserProfile({
          full_name: this.fullName,
          phone_number: this.phoneE164,
        });
      } else {
        profile = await loginUserProfile(this.phoneE164);
      }

      this.userProfile = profile;
      this.sessionToken = profile.session_token ?? `trinetra-profile:${profile.user_id}`;
      this.mode = 'authenticated';
      this.step = 'completed';
      this.authTransitionReason = wasRegister ? 'registered' : 'logged_in';
      this.statusMessage = `Profile active for ${profile.full_name}.`;
      this.isSubmitting = false;

      if (this.deferGreetingToDashboard) {
        this.emit();
        return;
      }

      const greeting =
        this.authTransitionReason === 'registered'
          ? `Your registration is complete. Welcome to Trinetra, ${profile.full_name}.`
          : `Welcome back, ${profile.full_name}. What would you like to do today?`;
      await this.promptAndListen(greeting, false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to complete profile request.';
      this.isSubmitting = false;
      this.errorMessage = msg;

      if (this.mode === 'login' && msg.toLowerCase().includes('no trinetra profile')) {
        this.step = 'offer_registration';
        await this.promptAndListen(
          'I could not locate a profile for that mobile number. Would you like to register as a new user? Say Yes or No.',
        );
        return;
      }

      if (this.mode === 'register' && msg.toLowerCase().includes('already exists')) {
        this.step = 'capture_phone';
        await this.promptAndListen(
          'A profile already exists for that mobile number. Please tell me a different number or say Cancel to log in.',
        );
        return;
      }

      this.step = 'capture_phone';
      await this.promptAndListen(`${msg} Please tell me your mobile number again.`);
    }
  }
}
