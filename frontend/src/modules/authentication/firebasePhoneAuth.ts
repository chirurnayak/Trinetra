import { getApp, getApps, initializeApp, type FirebaseApp } from 'firebase/app';
import {
  getAuth,
  RecaptchaVerifier,
  signInWithPhoneNumber,
  signOut,
  type Auth,
  type ConfirmationResult,
} from 'firebase/auth';

export const OTP_MAX_ATTEMPTS = 3;
export const OTP_EXPIRY_MS = 5 * 60 * 1000; // 5 minutes
export const OTP_RESEND_COOLDOWN_MS = 30 * 1000; // 30 seconds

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
  sendOtp: (phoneE164: string, recaptchaContainerId: string) => Promise<void>;
  verifyOtp: (code: string) => Promise<{ idToken: string; uid: string; phoneNumber: string }>;
  signOutUser: () => Promise<void>;
  resetSession: () => void;
}

export class FirebasePhoneAuthAdapter implements PhoneAuthProviderAdapter {
  private confirmationResult: ConfirmationResult | null = null;
  private recaptchaVerifier: RecaptchaVerifier | null = null;
  private authInstance: Auth | null = null;

  public isConfigured(): boolean {
    return isFirebaseWebConfigured();
  }

  private getAuthInstance(): Auth {
    if (this.authInstance) return this.authInstance;
    const cfg = readFirebaseWebConfig();
    if (!isFirebaseWebConfigured(cfg)) {
      throw new Error(
        'Firebase Phone Authentication credentials are not configured in frontend/.env (VITE_FIREBASE_API_KEY, VITE_FIREBASE_AUTH_DOMAIN, VITE_FIREBASE_PROJECT_ID, VITE_FIREBASE_APP_ID).',
      );
    }
    const app = getOrInitFirebaseApp(cfg);
    this.authInstance = getAuth(app);
    return this.authInstance;
  }

  public resetSession(): void {
    this.confirmationResult = null;
    if (this.recaptchaVerifier) {
      try {
        this.recaptchaVerifier.clear();
      } catch {
        // Ignore clear error if DOM node already unmounted
      }
      this.recaptchaVerifier = null;
    }
  }

  public async sendOtp(phoneE164: string, recaptchaContainerId: string): Promise<void> {
    const auth = this.getAuthInstance();
    this.resetSession();

    const container = document.getElementById(recaptchaContainerId);
    if (!container) {
      throw new Error('Verification container is unavailable. Please reload the page.');
    }

    this.recaptchaVerifier = new RecaptchaVerifier(auth, recaptchaContainerId, {
      size: 'invisible',
    });

    try {
      this.confirmationResult = await signInWithPhoneNumber(
        auth,
        phoneE164,
        this.recaptchaVerifier,
      );
    } catch (err) {
      this.resetSession();
      throw new Error(mapFirebaseAuthError(err));
    }
  }

  public async verifyOtp(code: string): Promise<{ idToken: string; uid: string; phoneNumber: string }> {
    if (!this.confirmationResult) {
      throw new Error('No active OTP session. Please request a new OTP.');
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
      throw new Error(mapFirebaseAuthError(err));
    }
  }

  public async signOutUser(): Promise<void> {
    this.resetSession();
    if (this.authInstance) {
      await signOut(this.authInstance);
    }
  }
}

export function mapFirebaseAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';

  switch (code) {
    case 'auth/invalid-phone-number':
      return 'The mobile number format is invalid. Please include your country code or 10-digit number.';
    case 'auth/invalid-verification-code':
      return 'That OTP code is incorrect. Please check your message and try again.';
    case 'auth/code-expired':
      return 'This OTP has expired. Please ask to resend a new OTP.';
    case 'auth/too-many-requests':
      return 'Too many OTP attempts. Please wait a little while before trying again.';
    case 'auth/quota-exceeded':
      return 'SMS quota exceeded for this Firebase project.';
    case 'auth/network-request-failed':
      return 'Network error while contacting Firebase Authentication. Please check your connection.';
    default:
      return err instanceof Error ? err.message : 'Firebase phone verification failed.';
  }
}
