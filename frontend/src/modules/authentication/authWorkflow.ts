import {
  loginUserProfile,
  registerUserProfile,
} from '../../services/apiClient';
import type {
  AuthFlowMode,
  AuthStep,
  EmergencyContact,
  OtpSessionStatus,
  UserProfile,
} from '../../types/auth';
import { recognizeIntent } from '../voice/intentRecognition';
import type { VoiceEngine } from '../voice/voiceEngine';
import {
  FirebasePhoneAuthAdapter,
  OTP_EXPIRY_MS,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  type PhoneAuthProviderAdapter,
} from './firebasePhoneAuth';
import {
  formatOtpDigitByDigit,
  formatPhoneDigitByDigit,
  normalizeOtpCode,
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
  emergencyContactName: string;
  emergencyContactPhoneE164: string;
  emergencyContact: EmergencyContact | null;
  otpStatus: OtpSessionStatus;
  firebaseWebConfigured: boolean;
  userProfile: UserProfile | null;
  statusMessage: string | null;
  errorMessage: string | null;
  lastPrompt: string;
}

type AuthListener = (snapshot: AuthWorkflowSnapshot) => void;

export interface AuthWorkflowOptions {
  phoneAuth?: PhoneAuthProviderAdapter;
  recaptchaContainerId?: string;
  useBackendIntent?: boolean;
  deferGreetingToDashboard?: boolean;
}

export class AuthWorkflowController {
  private readonly engine: VoiceEngine;
  private readonly phoneAuth: PhoneAuthProviderAdapter;
  private readonly recaptchaContainerId: string;
  private readonly useBackendIntent: boolean;
  private readonly deferGreetingToDashboard: boolean;
  private readonly listeners = new Set<AuthListener>();

  private mode: AuthFlowMode = 'welcome';
  private step: AuthStep = 'choose_user_type';
  private authTransitionReason: 'registered' | 'logged_in' | null = null;
  private fullName = '';
  private phoneE164 = '';
  private emergencyContactName = '';
  private emergencyContactPhoneE164 = '';
  private emergencyContact: EmergencyContact | null = null;
  private userProfile: UserProfile | null = null;
  private idToken: string | null = null;
  private statusMessage: string | null = null;
  private errorMessage: string | null = null;
  private lastPrompt = WELCOME_GREETING;

  private otpStatus: OtpSessionStatus = {
    sent: false,
    phoneE164: '',
    attemptsRemaining: OTP_MAX_ATTEMPTS,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAtMs: null,
    resendAvailableAtMs: null,
  };

  constructor(engine: VoiceEngine, options: AuthWorkflowOptions = {}) {
    this.engine = engine;
    this.phoneAuth = options.phoneAuth ?? new FirebasePhoneAuthAdapter();
    this.recaptchaContainerId = options.recaptchaContainerId ?? 'recaptcha-container';
    this.useBackendIntent = options.useBackendIntent ?? true;
    this.deferGreetingToDashboard = options.deferGreetingToDashboard ?? false;
  }

  public getIdToken(): string | null {
    return this.idToken;
  }

  public updateUserProfile(profile: UserProfile): void {
    this.userProfile = profile;
    this.emit();
  }

  public bindToVoiceEngine(): void {
    this.engine.setTranscriptHandler(async (transcript) => {
      await this.handleUserInput(transcript);
    });
    this.engine.setUnlockHandler(async () => {
      await this.startWelcomeFlow();
    });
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
    this.listeners.forEach((listener) => listener(snap));
  }

  public getSnapshot(): AuthWorkflowSnapshot {
    return {
      mode: this.mode,
      step: this.step,
      authTransitionReason: this.authTransitionReason,
      fullName: this.fullName,
      phoneE164: this.phoneE164,
      emergencyContactName: this.emergencyContactName,
      emergencyContactPhoneE164: this.emergencyContactPhoneE164,
      emergencyContact: this.emergencyContact,
      otpStatus: { ...this.otpStatus },
      firebaseWebConfigured: this.phoneAuth.isConfigured(),
      userProfile: this.userProfile,
      statusMessage: this.statusMessage,
      errorMessage: this.errorMessage,
      lastPrompt: this.lastPrompt,
    };
  }

  private async promptAndListen(prompt: string): Promise<void> {
    this.lastPrompt = prompt;
    this.emit();
    const transcript = await this.engine.speakAndListen(prompt);
    if (transcript) {
      await this.handleUserInput(transcript);
    }
  }

  public async startWelcomeFlow(): Promise<void> {
    this.mode = 'welcome';
    this.step = 'choose_user_type';
    this.errorMessage = null;
    this.statusMessage = null;
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen(WELCOME_GREETING);
  }

  public async beginNewUserRegistration(): Promise<void> {
    this.mode = 'register';
    this.step = 'capture_name';
    this.fullName = '';
    this.phoneE164 = '';
    this.emergencyContact = null;
    this.errorMessage = null;
    this.statusMessage = 'Starting new user registration.';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your full name.');
  }

  public async beginExistingUserLogin(): Promise<void> {
    this.mode = 'login';
    this.step = 'capture_phone';
    this.fullName = '';
    this.phoneE164 = '';
    this.errorMessage = null;
    this.statusMessage = 'Starting existing user login.';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your registered mobile number.');
  }

  public async repeatCurrentPrompt(): Promise<void> {
    await this.promptAndListen(this.lastPrompt);
  }

  public async handleUserInput(rawInput: string): Promise<void> {
    const trimmed = rawInput.trim();
    if (!trimmed) return;

    this.errorMessage = null;

    // Check global repeat/cancel/help commands when not capturing literal name/OTP
    const intent = await recognizeIntent({
      transcript: trimmed,
      context: `auth:${this.mode}:${this.step}`,
      expectedType: this.getExpectedType(),
      useBackend: this.useBackendIntent,
    });

    if (intent.intent === 'repeat') {
      await this.repeatCurrentPrompt();
      return;
    }

    if (intent.intent === 'cancel' && this.step !== 'choose_user_type') {
      this.engine.setPendingConfirmation(null);
      await this.startWelcomeFlow();
      return;
    }

    switch (this.step) {
      case 'choose_user_type':
        await this.handleChooseUserType(intent.intent);
        return;

      case 'capture_name':
        await this.handleCaptureName(trimmed);
        return;

      case 'confirm_name':
        await this.handleConfirmName(intent.intent);
        return;

      case 'capture_phone':
        await this.handleCapturePhone(trimmed);
        return;

      case 'confirm_phone':
        await this.handleConfirmPhone(intent.intent);
        return;

      case 'capture_otp':
        await this.handleCaptureOtp(trimmed);
        return;

      case 'ask_emergency_contact':
        await this.handleAskEmergencyContact(intent.intent);
        return;

      case 'capture_emergency_name':
        await this.handleCaptureEmergencyName(trimmed);
        return;

      case 'capture_emergency_phone':
        await this.handleCaptureEmergencyPhone(trimmed);
        return;

      case 'confirm_emergency_contact':
        await this.handleConfirmEmergencyContact(intent.intent);
        return;

      case 'completed':
        await this.handleAuthenticatedCommand(intent.intent, trimmed);
        return;

      default:
        await this.repeatCurrentPrompt();
    }
  }

  private getExpectedType(): string {
    if (this.step === 'choose_user_type') return 'user_type';
    if (
      this.step === 'confirm_name' ||
      this.step === 'confirm_phone' ||
      this.step === 'ask_emergency_contact' ||
      this.step === 'confirm_emergency_contact'
    ) {
      return 'yes_no';
    }
    return 'text';
  }

  private async handleChooseUserType(intent: string): Promise<void> {
    if (intent === 'new_user') {
      await this.beginNewUserRegistration();
      return;
    }
    if (intent === 'existing_user') {
      await this.beginExistingUserLogin();
      return;
    }
    if (intent === 'help') {
      await this.promptAndListen(
        'Say New user to create a Trinetra account, or say Existing user to sign in with your mobile number.',
      );
      return;
    }

    await this.promptAndListen(
      'I did not catch that. Please say New user or Existing user.',
    );
  }

  private async handleCaptureName(raw: string): Promise<void> {
    const candidate = normalizeSpokenName(raw);
    if (candidate.length < 2) {
      await this.promptAndListen(
        'That name sounded too short. Please tell me your full name clearly.',
      );
      return;
    }

    this.fullName = candidate;
    this.step = 'confirm_name';
    const prompt = `I heard ${candidate}. Is that correct? Please say Yes or No.`;

    this.engine.setPendingConfirmation({
      prompt,
      actionLabel: `Confirm full name: ${candidate}`,
      isSecurityConfirmation: false,
      onConfirm: async () => {
        await this.proceedAfterNameConfirmed();
      },
      onCancel: async () => {
        this.step = 'capture_name';
        return 'Okay, let us try again. Please tell me your full name.';
      },
    });

    await this.promptAndListen(prompt);
  }

  private async handleConfirmName(intent: string): Promise<void> {
    if (intent === 'confirm_yes') {
      this.engine.setPendingConfirmation(null);
      await this.proceedAfterNameConfirmed();
      return;
    }
    if (intent === 'confirm_no') {
      this.engine.setPendingConfirmation(null);
      this.step = 'capture_name';
      await this.promptAndListen('Okay, let us try again. Please tell me your full name.');
      return;
    }
    await this.promptAndListen(`Please say Yes or No. I heard ${this.fullName}. Is that correct?`);
  }

  private async proceedAfterNameConfirmed(): Promise<void> {
    this.step = 'capture_phone';
    await this.promptAndListen('Please tell me your mobile number.');
  }

  private async handleCapturePhone(raw: string): Promise<void> {
    const normalized = normalizePhoneNumber(raw);
    if (!normalized.isValid) {
      this.errorMessage = normalized.reason ?? 'Invalid mobile number.';
      await this.promptAndListen(
        'I could not recognize a valid 10-digit mobile number. Please say your mobile number digit by digit.',
      );
      return;
    }

    this.phoneE164 = normalized.e164;
    this.step = 'confirm_phone';
    const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
    const prompt = `I heard ${spokenDigits}. Is that correct? Please say Yes or No.`;

    this.engine.setPendingConfirmation({
      prompt,
      actionLabel: `Confirm mobile number: ${this.phoneE164}`,
      isSecurityConfirmation: false,
      onConfirm: async () => {
        await this.sendFirebaseOtp();
      },
      onCancel: async () => {
        this.step = 'capture_phone';
        return 'Okay, please tell me your mobile number again.';
      },
    });

    await this.promptAndListen(prompt);
  }

  private async handleConfirmPhone(intent: string): Promise<void> {
    if (intent === 'confirm_yes') {
      this.engine.setPendingConfirmation(null);
      await this.sendFirebaseOtp();
      return;
    }
    if (intent === 'confirm_no') {
      this.engine.setPendingConfirmation(null);
      this.step = 'capture_phone';
      await this.promptAndListen('Okay, please tell me your mobile number again.');
      return;
    }
    const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
    await this.promptAndListen(`Please say Yes or No. I heard ${spokenDigits}. Is that correct?`);
  }

  public async sendFirebaseOtp(isResend = false): Promise<void> {
    if (!this.phoneE164) {
      this.errorMessage = 'Enter and confirm your mobile number before requesting an OTP.';
      this.emit();
      return;
    }

    if (
      isResend &&
      this.otpStatus.resendAvailableAtMs &&
      Date.now() < this.otpStatus.resendAvailableAtMs
    ) {
      const waitSec = Math.ceil((this.otpStatus.resendAvailableAtMs - Date.now()) / 1000);
      await this.promptAndListen(
        `Please wait ${waitSec} seconds before requesting another OTP.`,
      );
      return;
    }

    if (!this.phoneAuth.isConfigured()) {
      this.errorMessage =
        'Firebase Phone Authentication is not configured. Add VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, and VITE_FIREBASE_APP_ID to frontend/.env.';
      this.statusMessage = 'Waiting for Firebase Web SDK credentials.';
      this.step = 'confirm_phone';
      this.emit();
      await this.engine.speak(
        'Firebase Authentication credentials are not configured yet. Please add your Firebase keys to frontend dot env before sending an OTP.',
      );
      return;
    }

    this.step = 'sending_otp';
    this.statusMessage = `Sending verification OTP to ${this.phoneE164}...`;
    this.errorMessage = null;
    this.emit();

    try {
      await this.phoneAuth.sendOtp(this.phoneE164, this.recaptchaContainerId);
      const now = Date.now();
      this.otpStatus = {
        sent: true,
        phoneE164: this.phoneE164,
        attemptsRemaining: OTP_MAX_ATTEMPTS,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAtMs: now + OTP_EXPIRY_MS,
        resendAvailableAtMs: now + OTP_RESEND_COOLDOWN_MS,
      };
      this.step = 'capture_otp';
      this.statusMessage = `OTP sent to ${this.phoneE164}.`;

      // Security gate: OTP entry cannot be bypassed with Spacebar.
      const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
      await this.promptAndListen(
        `I have sent a 6-digit verification code to ${spokenDigits}. Please tell me the 6-digit OTP.`,
      );
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to send OTP via Firebase.';
      this.errorMessage = message;
      this.statusMessage = null;
      this.step = 'confirm_phone';
      this.emit();
      await this.promptAndListen(`${message} Say Yes to try sending the OTP again, or No to change the number.`);
    }
  }

  private async handleCaptureOtp(raw: string): Promise<void> {
    if (/\bresend\b|\bsend again\b|\bnew code\b/i.test(raw)) {
      await this.sendFirebaseOtp(true);
      return;
    }

    if (this.otpStatus.expiresAtMs && Date.now() > this.otpStatus.expiresAtMs) {
      this.errorMessage = 'Your OTP has expired. Please request a new OTP.';
      this.emit();
      await this.promptAndListen('Your OTP has expired. Say Resend OTP to receive a new code.');
      return;
    }

    if (this.otpStatus.attemptsRemaining <= 0) {
      this.errorMessage = 'Maximum OTP verification attempts exceeded. Please resend a new OTP.';
      this.emit();
      await this.promptAndListen(
        'You have used all verification attempts. Say Resend OTP to request a fresh code.',
      );
      return;
    }

    const code = normalizeOtpCode(raw);
    if (!code) {
      await this.promptAndListen(
        'I need a 6-digit verification code. Please say all 6 digits clearly, or type them below.',
      );
      return;
    }

    this.statusMessage = `Verifying OTP ${formatOtpDigitByDigit(code)}...`;
    this.emit();

    try {
      const verified = await this.phoneAuth.verifyOtp(code);
      this.idToken = verified.idToken;
      this.phoneE164 = verified.phoneNumber || this.phoneE164;
      this.statusMessage = 'Phone number verified with Firebase.';
      this.errorMessage = null;

      if (this.mode === 'register') {
        this.step = 'ask_emergency_contact';
        await this.promptAndListen(
          'Your mobile number is verified. Would you like to add an emergency contact now? Please say Yes or No.',
        );
      } else {
        await this.completeExistingLogin();
      }
    } catch (err) {
      const nextAttempts = Math.max(0, this.otpStatus.attemptsRemaining - 1);
      this.otpStatus = {
        ...this.otpStatus,
        attemptsRemaining: nextAttempts,
      };
      const message = err instanceof Error ? err.message : 'OTP verification failed.';
      this.errorMessage = message;
      this.statusMessage = null;
      this.emit();

      if (nextAttempts > 0) {
        await this.promptAndListen(
          `${message} You have ${nextAttempts} ${nextAttempts === 1 ? 'attempt' : 'attempts'} remaining. Please tell me the 6-digit OTP, or say Resend OTP.`,
        );
      } else {
        await this.promptAndListen(
          `${message} No attempts remain. Say Resend OTP to get a new verification code.`,
        );
      }
    }
  }

  private async handleAskEmergencyContact(intent: string): Promise<void> {
    if (intent === 'confirm_yes') {
      this.step = 'capture_emergency_name';
      await this.promptAndListen('Please tell me the emergency contact full name.');
      return;
    }
    if (intent === 'confirm_no') {
      this.emergencyContact = null;
      await this.finalizeRegistration();
      return;
    }
    await this.promptAndListen(
      'Would you like to add an emergency contact now? Please say Yes or No.',
    );
  }

  private async handleCaptureEmergencyName(raw: string): Promise<void> {
    const name = normalizeSpokenName(raw);
    if (name.length < 2) {
      await this.promptAndListen('Please tell me the emergency contact full name clearly.');
      return;
    }
    this.emergencyContactName = name;
    this.step = 'capture_emergency_phone';
    await this.promptAndListen(`Please tell me the mobile number for ${name}.`);
  }

  private async handleCaptureEmergencyPhone(raw: string): Promise<void> {
    const normalized = normalizePhoneNumber(raw);
    if (!normalized.isValid) {
      await this.promptAndListen(
        'I could not recognize a valid 10-digit mobile number for your emergency contact. Please repeat it.',
      );
      return;
    }
    this.emergencyContactPhoneE164 = normalized.e164;
    this.emergencyContact = {
      name: this.emergencyContactName,
      phone_number: this.emergencyContactPhoneE164,
      relationship: 'Emergency Contact',
    };
    this.step = 'confirm_emergency_contact';
    const spokenDigits = formatPhoneDigitByDigit(this.emergencyContactPhoneE164);
    await this.promptAndListen(
      `I heard emergency contact ${this.emergencyContactName} at ${spokenDigits}. Is that correct? Please say Yes or No.`,
    );
  }

  private async handleConfirmEmergencyContact(intent: string): Promise<void> {
    if (intent === 'confirm_yes') {
      await this.finalizeRegistration();
      return;
    }
    if (intent === 'confirm_no') {
      this.emergencyContact = null;
      this.step = 'capture_emergency_name';
      await this.promptAndListen('Okay, let us try again. Please tell me the emergency contact full name.');
      return;
    }
    await this.promptAndListen('Please say Yes to save this emergency contact, or No to re-enter.');
  }

  public async finalizeRegistration(): Promise<void> {
    if (!this.idToken) {
      this.errorMessage = 'OTP verification is required before saving registration.';
      this.emit();
      return;
    }

    this.step = 'submitting';
    this.statusMessage = 'Saving your Trinetra profile...';
    this.emit();

    try {
      const profile = await registerUserProfile(this.idToken, {
        full_name: this.fullName,
        emergency_contact: this.emergencyContact,
      });
      this.userProfile = profile;
      this.mode = 'authenticated';
      this.step = 'completed';
      this.authTransitionReason = 'registered';
      this.statusMessage = 'Registration completed.';
      this.errorMessage = null;
      this.emit();
      if (!this.deferGreetingToDashboard) {
        await this.promptAndListen(
          `Registration successful. Welcome to Trinetra, ${profile.full_name}.`,
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to save user registration.';
      this.errorMessage = message;
      this.statusMessage = null;
      this.step = 'ask_emergency_contact';
      this.emit();
      await this.engine.speak(message);
    }
  }

  private async completeExistingLogin(): Promise<void> {
    if (!this.idToken) return;

    this.step = 'submitting';
    this.statusMessage = 'Retrieving your Trinetra profile...';
    this.emit();

    try {
      const profile = await loginUserProfile(this.idToken);
      this.userProfile = profile;
      this.fullName = profile.full_name;
      this.mode = 'authenticated';
      this.step = 'completed';
      this.authTransitionReason = 'logged_in';
      this.statusMessage = 'Signed in successfully.';
      this.errorMessage = null;
      this.emit();
      if (!this.deferGreetingToDashboard) {
        await this.promptAndListen(
          `Welcome back, ${profile.full_name}. What would you like to do today?`,
        );
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Unable to complete login.';
      this.errorMessage = message;
      this.statusMessage = null;
      this.emit();
      if (message.toLowerCase().includes('no trinetra account')) {
        this.mode = 'register';
        this.step = 'capture_name';
        await this.promptAndListen(
          'Your mobile number is verified, but no Trinetra profile exists yet. Please tell me your full name to finish registering.',
        );
      } else {
        await this.engine.speak(message);
      }
    }
  }

  private async handleAuthenticatedCommand(intent: string, raw: string): Promise<void> {
    if (intent === 'exit') {
      await this.signOut();
      return;
    }

    if (intent === 'my_profile' && this.userProfile) {
      const emergencyText =
        this.userProfile.emergency_contacts.length > 0
          ? `Emergency contact is ${this.userProfile.emergency_contacts[0].name}.`
          : 'No emergency contact saved yet.';
      await this.promptAndListen(
        `Your registered name is ${this.userProfile.full_name}. Verified mobile number is ${formatPhoneDigitByDigit(this.userProfile.phone_number)}. ${emergencyText} What would you like to do today?`,
      );
      return;
    }

    await this.promptAndListen(
      `I heard "${raw}". Full dashboard module routing will be activated in Phase 3. You can say My profile or Exit.`,
    );
  }

  public async signOut(): Promise<void> {
    await this.phoneAuth.signOutUser();
    this.idToken = null;
    this.userProfile = null;
    this.authTransitionReason = null;
    this.fullName = '';
    this.phoneE164 = '';
    this.emergencyContact = null;
    this.otpStatus = {
      sent: false,
      phoneE164: '',
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAtMs: null,
      resendAvailableAtMs: null,
    };
    this.bindToVoiceEngine();
    await this.startWelcomeFlow();
  }
}
