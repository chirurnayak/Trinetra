import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  signInWithPhoneNumber,
  signOut,
  type ApplicationVerifier,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';
import type { FirebaseConnectionStatus } from '../../types/auth';
import {
  RecaptchaManager,
  RecaptchaManagerError,
  sharedRecaptchaManager,
} from './recaptchaManager';

export const OTP_MAX_ATTEMPTS = 3;
export const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds

export type FirebasePhoneAuthErrorCode =
  | 'auth/billing-not-enabled'
  | 'auth/configuration-not-found'
  | 'auth/operation-not-allowed'
  | 'auth/unauthorized-domain'
  | 'auth/invalid-phone-number'
  | 'auth/too-many-requests'
  | 'auth/captcha-check-failed'
  | 'auth/invalid-app-credential'
  | 'auth/missing-client-identifier'
  | 'auth/code-expired'
  | 'auth/invalid-verification-code'
  | 'auth/quota-exceeded'
  | 'auth/network-request-failed'
  | 'auth/missing-config'
  | 'auth/no-active-session'
  | 'auth/unknown';

export class FirebasePhoneAuthError extends Error {
  public readonly code: FirebasePhoneAuthErrorCode;
  public readonly retryable: boolean;

  constructor(code: FirebasePhoneAuthErrorCode, message: string, retryable = true) {
    super(message);
    this.name = 'FirebasePhoneAuthError';
    this.code = code;
    this.retryable = retryable;
  }
}

export interface FirebaseWebConfig {
  apiKey: string;
  authDomain: string;
  projectId: string;
  appId: string;
  messagingSenderId: string;
}

export function readFirebaseWebConfig(): FirebaseWebConfig {
  return {
    apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() ?? '',
    authDomain: (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ?? '',
    projectId: (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ?? '',
    appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() ?? '',
    messagingSenderId:
      (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ?? '',
  };
}

export function isFirebaseWebConfigured(cfg = readFirebaseWebConfig()): boolean {
  return Boolean(cfg.apiKey && cfg.authDomain && cfg.projectId && cfg.appId);
}

function getOrInitFirebaseApp(cfg: FirebaseWebConfig): FirebaseApp {
  if (getApps().length > 0) {
    return getApp();
  }
  return initializeApp(cfg);
}

export interface PhoneAuthProviderAdapter {
  isConfigured: () => boolean;
  getConnectionStatus?: () => FirebaseConnectionStatus;
  sendOtp: (phoneE164: string, recaptchaContainerId: string) => Promise<void>;
  verifyOtp: (code: string) => Promise<{ idToken: string; uid: string; phoneNumber: string }>;
  signOutUser: () => Promise<void>;
  resetSession: () => void;
}

const E164_REGEX = /^\+[1-9]\d{9,14}$/;

export class FirebasePhoneAuthAdapter implements PhoneAuthProviderAdapter {
  private confirmationResult: ConfirmationResult | null = null;
  private authInstance: Auth | null = null;
  private sendInFlight = false;
  private readonly recaptchaManager: RecaptchaManager;

  constructor(recaptchaManager: RecaptchaManager = sharedRecaptchaManager) {
    this.recaptchaManager = recaptchaManager;
  }

  public isConfigured(): boolean {
    return isFirebaseWebConfigured();
  }

  public getConnectionStatus(): FirebaseConnectionStatus {
    const cfg = readFirebaseWebConfig();
    return {
      configured: isFirebaseWebConfigured(cfg),
      initialized: this.authInstance !== null || getApps().length > 0,
      projectId: cfg.projectId,
      authDomain: cfg.authDomain,
    };
  }

  private getAuthInstance(): Auth {
    if (this.authInstance) return this.authInstance;
    const cfg = readFirebaseWebConfig();
    if (!isFirebaseWebConfigured(cfg)) {
      throw new FirebasePhoneAuthError(
        'auth/missing-config',
        'Firebase Phone Authentication credentials are not configured in frontend/.env (VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID).',
        false,
      );
    }
    const app = getOrInitFirebaseApp(cfg);
    this.authInstance = getAuth(app);
    return this.authInstance;
  }

  public resetSession(): void {
    this.confirmationResult = null;
    this.recaptchaManager.clear();
  }

  public async sendOtp(phoneE164: string, recaptchaContainerId: string): Promise<void> {
    if (!E164_REGEX.test(phoneE164)) {
      throw new FirebasePhoneAuthError(
        'auth/invalid-phone-number',
        'The mobile number format is invalid. Use international E.164 format such as +919876543210.',
        true,
      );
    }

    if (this.sendInFlight) {
      return;
    }

    this.sendInFlight = true;
    try {
      const auth = this.getAuthInstance();
      this.confirmationResult = null;

      const verifier = await this.recaptchaManager.acquireVerifier(auth, recaptchaContainerId);

      this.confirmationResult = await signInWithPhoneNumber(
        auth,
        phoneE164,
        verifier as unknown as ApplicationVerifier,
      );
    } catch (err) {
      this.resetSession();
      if (err instanceof FirebasePhoneAuthError) {
        throw err;
      }
      throw toFirebasePhoneAuthError(err);
    } finally {
      this.sendInFlight = false;
    }
  }

  public async verifyOtp(code: string): Promise<{ idToken: string; uid: string; phoneNumber: string }> {
    if (!this.confirmationResult) {
      throw new FirebasePhoneAuthError(
        'auth/no-active-session',
        'No active OTP session. Please request a new OTP.',
        true,
      );
    }
    try {
      const credential = await this.confirmationResult.confirm(code);
      const idToken = await credential.user.getIdToken();
      return {
        idToken,
        uid: credential.user.uid,
        phoneNumber: credential.user.phoneNumber ?? '',
      };
    } catch (err) {
      throw toFirebasePhoneAuthError(err);
    }
  }

  public async signOutUser(): Promise<void> {
    this.resetSession();
    if (this.authInstance) {
      await signOut(this.authInstance);
    }
  }
}

export function extractFirebaseErrorCode(err: unknown): string {
  if (err instanceof RecaptchaManagerError) {
    return err.code;
  }
  if (typeof err === 'object' && err !== null && 'code' in err) {
    return String((err as { code: unknown }).code);
  }
  if (err instanceof Error) {
    const match = err.message.match(/auth\/[a-z-]+/i);
    if (match) return match[0].toLowerCase();
  }
  return '';
}

export function toFirebasePhoneAuthError(err: unknown): FirebasePhoneAuthError {
  if (err instanceof FirebasePhoneAuthError) {
    return err;
  }

  const rawMsg = err instanceof Error ? err.message : '';
  if (/already been rendered/i.test(rawMsg)) {
    return new FirebasePhoneAuthError(
      'auth/captcha-check-failed',
      'reCAPTCHA verification widget was reset after a duplicate render attempt. Please retry sending the OTP.',
      true,
    );
  }

  const code = extractFirebaseErrorCode(err);

  switch (code) {
    case 'auth/configuration-not-found':
      return new FirebasePhoneAuthError(
        'auth/configuration-not-found',
        'Firebase Phone Authentication configuration was not found. Verify all VITE_FIREBASE_* keys match one Firebase project and enable Phone Sign-In in Firebase Console.',
        false,
      );
    case 'auth/billing-not-enabled':
      return new FirebasePhoneAuthError(
        'auth/billing-not-enabled',
        'Real SMS verification is currently unavailable because Firebase billing is not enabled. You can use a configured Firebase test phone number for development.',
        false,
      );
    case 'auth/operation-not-allowed':
      return new FirebasePhoneAuthError(
        'auth/operation-not-allowed',
        'Phone sign-in is disabled in Firebase Console. Enable Phone authentication under Sign-in method.',
        false,
      );
    case 'auth/unauthorized-domain':
      return new FirebasePhoneAuthError(
        'auth/unauthorized-domain',
        'This domain is not authorized in Firebase Authentication. Add this host (for example localhost) under Authorized domains in Firebase Console.',
        false,
      );
    case 'auth/invalid-phone-number':
      return new FirebasePhoneAuthError(
        'auth/invalid-phone-number',
        'The mobile number format is invalid. Please include your country code such as +91 followed by 10 digits.',
        true,
      );
    case 'auth/too-many-requests':
      return new FirebasePhoneAuthError(
        'auth/too-many-requests',
        'Too many OTP requests have been sent from this device or number. Please wait before trying again or use a Firebase test phone number.',
        false,
      );
    case 'auth/captcha-check-failed':
    case 'auth/invalid-app-credential':
    case 'auth/missing-client-identifier':
      return new FirebasePhoneAuthError(
        code as FirebasePhoneAuthErrorCode,
        'reCAPTCHA security verification failed or could not validate this browser session. Check Authorized domains in Firebase Console and retry.',
        true,
      );
    case 'auth/code-expired':
      return new FirebasePhoneAuthError(
        'auth/code-expired',
        'This OTP has expired. Please request a new verification code.',
        true,
      );
    case 'auth/invalid-verification-code':
      return new FirebasePhoneAuthError(
        'auth/invalid-verification-code',
        'That OTP code is incorrect. Please check the 6-digit code and try again.',
        true,
      );
    case 'auth/quota-exceeded':
      return new FirebasePhoneAuthError(
        'auth/quota-exceeded',
        'SMS quota exceeded for this Firebase project. Try again later or use a Firebase test phone number.',
        false,
      );
    case 'auth/network-request-failed':
      return new FirebasePhoneAuthError(
        'auth/network-request-failed',
        'Network error while contacting Firebase Authentication. Please check your internet connection and retry.',
        true,
      );
    default:
      return new FirebasePhoneAuthError(
        'auth/unknown',
        rawMsg || 'Firebase phone verification failed.',
        true,
      );
  }
}

export function mapFirebaseAuthError(err: unknown): string {
  return toFirebasePhoneAuthError(err).message;
}
