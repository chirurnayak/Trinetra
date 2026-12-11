import {
  loginUserProfile,
  registerUserProfile,
} from '../../services/apiClient';
import type {
  AuthFlowMode,
  AuthStep,
  EmergencyContact,
  FirebaseConnectionStatus,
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
  toFirebasePhoneAuthError,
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
  firebaseConnection: FirebaseConnectionStatus;
  userProfile: UserProfile | null;
  statusMessage: string | null;
  errorMessage: string | null;
  errorCode: string | null;
  errorRetryable: boolean;
  isOtpProcessing: boolean;
  lastPrompt: string;
}

type AuthListener = (snapshot: AuthWorkflowSnapshot) => void;

export interface AuthWorkflowOptions {
  phoneAuth?: PhoneAuthProviderAdapter;
  recaptchaContainerId?: string;
  useBackendIntent?: boolean;
  deferGreetingToDashboard?: boolean;
  directAccess?: boolean;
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
  private errorCode: string | null = null;
  private errorRetryable = true;
  private isOtpProcessing = false;
  private lastPrompt = WELCOME_GREETING;

  private otpStatus: OtpSessionStatus = {
    sent: false,
    verified: false,
    phoneE164: '',
    attemptsRemaining: OTP_MAX_ATTEMPTS,
    maxAttempts: OTP_MAX_ATTEMPTS,
    expiresAtMs: null,
    resendAvailableAtMs: null,
    blockedReason: null,
  };

  constructor(engine: VoiceEngine, options: AuthWorkflowOptions = {}) {
    this.engine = engine;
    this.phoneAuth = options.phoneAuth ?? new FirebasePhoneAuthAdapter();
    this.recaptchaContainerId = options.recaptchaContainerId ?? 'recaptcha-container';
    this.useBackendIntent = options.useBackendIntent ?? true;
    this.deferGreetingToDashboard = options.deferGreetingToDashboard ?? false;

    if (options.directAccess) {
      const nowIso = new Date().toISOString();
      this.mode = 'authenticated';
      this.step = 'completed';
      this.authTransitionReason = 'logged_in';
      this.idToken = 'trinetra-direct-access';
      this.userProfile = {
        user_id: 'trinetra-guest-user',
        full_name: 'Trinetra User',
        phone_number: '+910000000000',
        registration_timestamp: nowIso,
        last_login_at: nowIso,
        emergency_contacts: [],
        auth_provider: 'firebase_phone_otp',
        preferences: {
          speech_rate: 0.96,
          prefer_elevenlabs: true,
          high_contrast: true,
        },
      };
    }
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
    const conn = this.phoneAuth.getConnectionStatus
      ? this.phoneAuth.getConnectionStatus()
      : {
          configured: this.phoneAuth.isConfigured(),
          initialized: this.phoneAuth.isConfigured(),
          projectId: '',
          authDomain: '',
        };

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
      firebaseConnection: conn,
      userProfile: this.userProfile,
      statusMessage: this.statusMessage,
      errorMessage: this.errorMessage,
      errorCode: this.errorCode,
      errorRetryable: this.errorRetryable,
      isOtpProcessing: this.isOtpProcessing,
      lastPrompt: this.lastPrompt,
    };
  }

  public cleanupRecaptcha(): void {
    this.phoneAuth.resetSession();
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
    this.errorCode = null;
    this.errorRetryable = true;
    this.statusMessage = null;
    this.phoneAuth.resetSession();
    this.otpStatus = {
      sent: false,
      verified: false,
      phoneE164: '',
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAtMs: null,
      resendAvailableAtMs: null,
      blockedReason: null,
    };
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
    this.errorCode = null;
    this.errorRetryable = true;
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
    this.errorCode = null;
    this.errorRetryable = true;
    this.statusMessage = 'Starting existing user login.';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your registered mobile number.');
  }

  public async changePhoneNumber(): Promise<void> {
    this.phoneAuth.resetSession();
    this.errorMessage = null;
    this.errorCode = null;
    this.errorRetryable = true;
    this.statusMessage = null;
    this.otpStatus = {
      sent: false,
      verified: false,
      phoneE164: '',
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAtMs: null,
      resendAvailableAtMs: null,
      blockedReason: null,
    };
    this.step = 'capture_phone';
    this.engine.setPendingConfirmation(null);
    await this.promptAndListen('Please tell me your mobile number.');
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

    if (
      /\bchange\b.*\b(?:number|phone)\b|\bdifferent\s+number\b|\bnew\s+number\b/i.test(trimmed) &&
      (this.step === 'confirm_phone' || this.step === 'capture_otp')
    ) {
      await this.changePhoneNumber();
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
      if (!this.errorRetryable && this.otpStatus.blockedReason) {
        await this.promptAndListen(
          `${this.errorMessage ?? 'OTP sending is blocked.'} Please say Change number to enter a different mobile number.`,
        );
        return;
      }
      this.engine.setPendingConfirmation(null);
      await this.sendFirebaseOtp();
      return;
    }
    if (intent === 'confirm_no') {
      this.engine.setPendingConfirmation(null);
      await this.changePhoneNumber();
      return;
    }
    const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
    await this.promptAndListen(`Please say Yes or No. I heard ${spokenDigits}. Is that correct?`);
  }

  public async sendFirebaseOtp(isResend = false): Promise<void> {
    if (this.isOtpProcessing) {
      return;
    }

    if (!this.phoneE164) {
      this.errorMessage = 'Enter and confirm your mobile number before requesting an OTP.';
      this.errorCode = 'auth/missing-phone';
      this.errorRetryable = true;
      this.emit();
      return;
    }

    if (
      !this.errorRetryable &&
      this.otpStatus.blockedReason === 'auth/billing-not-enabled' &&
      this.otpStatus.phoneE164 === this.phoneE164
    ) {
      // Do not repeatedly retry OTP requests for the same number when billing is disabled.
      const billingMsg =
        'Real SMS verification is currently unavailable because Firebase billing is not enabled. You can use a configured Firebase test phone number for development.';
      this.errorMessage = billingMsg;
      this.emit();
      await this.engine.speak(billingMsg);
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
      this.errorCode = 'auth/missing-config';
      this.errorRetryable = false;
      this.statusMessage = null;
      this.step = 'confirm_phone';
      this.emit();
      await this.engine.speak(
        'Firebase Authentication credentials are not configured yet. Please add your Firebase keys to frontend dot env before sending an OTP.',
      );
      return;
    }

    this.isOtpProcessing = true;
    this.step = 'sending_otp';
    this.statusMessage = `Verifying reCAPTCHA and requesting OTP for ${this.phoneE164}...`;
    this.errorMessage = null;
    this.errorCode = null;
    this.errorRetryable = true;
    this.otpStatus = {
      ...this.otpStatus,
      sent: false,
      verified: false,
      phoneE164: this.phoneE164,
      blockedReason: null,
    };
    this.emit();

    let sendSucceeded = false;
    try {
      await this.phoneAuth.sendOtp(this.phoneE164, this.recaptchaContainerId);
      sendSucceeded = true;
      const now = Date.now();
      this.otpStatus = {
        sent: true,
        verified: false,
        phoneE164: this.phoneE164,
        attemptsRemaining: OTP_MAX_ATTEMPTS,
        maxAttempts: OTP_MAX_ATTEMPTS,
        expiresAtMs: now + OTP_EXPIRY_MS,
        resendAvailableAtMs: now + OTP_RESEND_COOLDOWN_MS,
        blockedReason: null,
      };
      this.step = 'capture_otp';
      this.statusMessage = `OTP request accepted by Firebase for ${this.phoneE164}.`;
    } catch (err) {
      const authErr = toFirebasePhoneAuthError(err);
      this.errorMessage = authErr.message;
      this.errorCode = authErr.code;
      this.errorRetryable = authErr.retryable;
      this.statusMessage = null;
      this.otpStatus = {
        ...this.otpStatus,
        sent: false,
        verified: false,
        phoneE164: this.phoneE164,
        blockedReason: authErr.retryable ? null : authErr.code,
      };
      this.step = authErr.code === 'auth/invalid-phone-number' ? 'capture_phone' : 'confirm_phone';
    } finally {
      this.isOtpProcessing = false;
      this.emit();
    }

    if (sendSucceeded) {
      const spokenDigits = formatPhoneDigitByDigit(this.phoneE164);
      await this.promptAndListen(
        `I have sent a 6-digit verification code to ${spokenDigits}. Please tell me the 6-digit OTP.`,
      );
    } else if (this.errorCode === 'auth/billing-not-enabled') {
      await this.promptAndListen(
        'Real SMS verification is currently unavailable because Firebase billing is not enabled. You can use a configured Firebase test phone number for development.',
      );
    } else if (!this.errorRetryable) {
      await this.promptAndListen(
        `${this.errorMessage ?? 'OTP blocked.'} Say Change number to enter a different phone number.`,
      );
    } else {
      await this.promptAndListen(
        `${this.errorMessage ?? 'OTP failed.'} Say Yes to retry sending the OTP, or No to change the number.`,
      );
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

    if (this.isOtpProcessing) {
      return;
    }

    this.isOtpProcessing = true;
    this.statusMessage = `Verifying OTP ${formatOtpDigitByDigit(code)}...`;
    this.emit();

    let verifySucceeded = false;
    try {
      const verified = await this.phoneAuth.verifyOtp(code);
      verifySucceeded = true;
      this.idToken = verified.idToken;
      this.phoneE164 = verified.phoneNumber || this.phoneE164;
      this.otpStatus = {
        ...this.otpStatus,
        verified: true,
      };
      this.statusMessage = 'Phone number verified with Firebase.';
      this.errorMessage = null;
      this.errorCode = null;
      this.errorRetryable = true;
    } catch (err) {
      const authErr = toFirebasePhoneAuthError(err);
      const nextAttempts = Math.max(0, this.otpStatus.attemptsRemaining - 1);
      this.otpStatus = {
        ...this.otpStatus,
        verified: false,
        attemptsRemaining: nextAttempts,
        expiresAtMs:
          authErr.code === 'auth/code-expired' ? Date.now() - 1 : this.otpStatus.expiresAtMs,
        resendAvailableAtMs:
          authErr.code === 'auth/code-expired' || nextAttempts <= 0
            ? null
            : this.otpStatus.resendAvailableAtMs,
      };
      this.errorMessage = authErr.message;
      this.errorCode = authErr.code;
      this.errorRetryable = authErr.retryable;
      this.statusMessage = null;
    } finally {
      this.isOtpProcessing = false;
      this.emit();
    }

    if (verifySucceeded) {
      if (this.mode === 'register') {
        this.step = 'ask_emergency_contact';
        await this.promptAndListen(
          'Your mobile number is verified. Would you like to add an emergency contact now? Please say Yes or No.',
        );
      } else {
        await this.completeExistingLogin();
      }
      return;
    }

    if (this.errorCode === 'auth/code-expired') {
      await this.promptAndListen(
        `${this.errorMessage} Say Resend OTP to receive a new verification code.`,
      );
    } else if (this.otpStatus.attemptsRemaining > 0) {
      await this.promptAndListen(
        `${this.errorMessage} You have ${this.otpStatus.attemptsRemaining} ${this.otpStatus.attemptsRemaining === 1 ? 'attempt' : 'attempts'} remaining. Please tell me the 6-digit OTP, or say Resend OTP.`,
      );
    } else {
      await this.promptAndListen(
        `${this.errorMessage} No attempts remain. Say Resend OTP to get a new verification code.`,
      );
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
      if (message.toLowerCase().includes('already exists')) {
        this.mode = 'login';
        await this.engine.speak(
          'An account already exists for this verified mobile number. Signing you in instead.',
        );
        await this.completeExistingLogin();
        return;
      }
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
    this.errorCode = null;
    this.errorRetryable = true;
    this.otpStatus = {
      sent: false,
      verified: false,
      phoneE164: '',
      attemptsRemaining: OTP_MAX_ATTEMPTS,
      maxAttempts: OTP_MAX_ATTEMPTS,
      expiresAtMs: null,
      resendAvailableAtMs: null,
      blockedReason: null,
    };
    this.bindToVoiceEngine();
    await this.startWelcomeFlow();
  }
}
