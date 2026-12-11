import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextToSpeechController } from '../voice/textToSpeech';
import { VoiceEngine } from '../voice/voiceEngine';
import {
  AuthWorkflowController,
  FirebasePhoneAuthError,
  formatPhoneDigitByDigit,
  normalizeOtpCode,
  normalizePhoneNumber,
  normalizeSpokenName,
  toFirebasePhoneAuthError,
  type PhoneAuthProviderAdapter,
} from './index';

function createTestVoiceEngine() {
  const tts = new TextToSpeechController(false);
  const spoken: string[] = [];
  vi.spyOn(tts, 'speak').mockImplementation(async (text) => {
    spoken.push(text);
    return { interrupted: false, engineUsed: 'browser_speech_synthesis' };
  });

  const engine = new VoiceEngine({ ttsController: tts, postSpeechGuardMs: 0 });
  vi.spyOn(engine, 'listen').mockResolvedValue(null);
  return { engine, spoken };
}

describe('Phone & Spoken Input Normalization', () => {
  it('normalizes spoken names and phone numbers accurately', () => {
    expect(normalizeSpokenName('my name is ananya sharma.')).toBe('Ananya Sharma');

    const num1 = normalizePhoneNumber('nine eight seven six five four three two one zero', '+91');
    expect(num1.isValid).toBe(true);
    expect(num1.e164).toBe('+919876543210');
    expect(formatPhoneDigitByDigit(num1.e164)).toBe('plus 9 1 9 8 7 6 5 4 3 2 1 0');

    const num2 = normalizePhoneNumber('plus 1 415 555 0199', '+91');
    expect(num2.isValid).toBe(true);
    expect(num2.e164).toBe('+14155550199');

    expect(normalizeOtpCode('one two three four five six')).toBe('123456');
    expect(normalizeOtpCode('12345')).toBeNull();
  });
});

describe('Firebase Auth Error Mapping (Billing, Domain, Captcha, OTP)', () => {
  it('maps all required Firebase Phone Auth error codes cleanly', () => {
    const billing = toFirebasePhoneAuthError({ code: 'auth/billing-not-enabled' });
    expect(billing.code).toBe('auth/billing-not-enabled');
    expect(billing.retryable).toBe(false);
    expect(billing.message).toBe(
      'Real SMS verification is currently unavailable because Firebase billing is not enabled. You can use a configured Firebase test phone number for development.',
    );

    const op = toFirebasePhoneAuthError({ code: 'auth/operation-not-allowed' });
    expect(op.code).toBe('auth/operation-not-allowed');
    expect(op.retryable).toBe(false);

    const domain = toFirebasePhoneAuthError({ code: 'auth/unauthorized-domain' });
    expect(domain.code).toBe('auth/unauthorized-domain');
    expect(domain.retryable).toBe(false);

    const invalidPhone = toFirebasePhoneAuthError({ code: 'auth/invalid-phone-number' });
    expect(invalidPhone.code).toBe('auth/invalid-phone-number');
    expect(invalidPhone.retryable).toBe(true);

    const tooMany = toFirebasePhoneAuthError({ code: 'auth/too-many-requests' });
    expect(tooMany.code).toBe('auth/too-many-requests');
    expect(tooMany.retryable).toBe(false);

    const captcha = toFirebasePhoneAuthError({ code: 'auth/captcha-check-failed' });
    expect(captcha.code).toBe('auth/captcha-check-failed');
    expect(captcha.retryable).toBe(true);

    const expired = toFirebasePhoneAuthError({ code: 'auth/code-expired' });
    expect(expired.code).toBe('auth/code-expired');
    expect(expired.retryable).toBe(true);

    const invalidCode = toFirebasePhoneAuthError({ code: 'auth/invalid-verification-code' });
    expect(invalidCode.code).toBe('auth/invalid-verification-code');
    expect(invalidCode.retryable).toBe(true);
  });
});

describe('AuthWorkflowController Scenarios A-I', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  // Scenarios A, B, H: Configured Firebase test phone number + correct test OTP + successful registration
  it('completes New User voice registration with configured test phone number and OTP (A, B, H)', async () => {
    const { engine, spoken } = createTestVoiceEngine();

    const phoneAuth: PhoneAuthProviderAdapter = {
      isConfigured: () => true,
      sendOtp: vi.fn().mockResolvedValue(undefined),
      verifyOtp: vi.fn().mockResolvedValue({
        idToken: 'firebase-id-token-xyz',
        uid: 'uid-999',
        phoneNumber: '+919876543210',
      }),
      signOutUser: vi.fn().mockResolvedValue(undefined),
      resetSession: vi.fn(),
    };

    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        user_id: 'uid-999',
        full_name: 'Ananya Sharma',
        phone_number: '+919876543210',
        registration_timestamp: '2026-12-11T13:30:00Z',
        last_login_at: '2026-12-11T13:30:00Z',
        emergency_contacts: [],
        auth_provider: 'firebase_phone_otp',
      }),
    } as Response);

    const auth = new AuthWorkflowController(engine, {
      phoneAuth,
      useBackendIntent: false,
    });
    auth.bindToVoiceEngine();

    await auth.startWelcomeFlow();
    expect(spoken[0]).toContain('Welcome to Trinetra');
    expect(spoken[0]).toContain('Are you a new user or an existing user?');

    await engine.submitManualText('New user');
    expect(auth.getSnapshot().step).toBe('capture_name');

    await engine.submitManualText('My name is Ananya Sharma');
    expect(auth.getSnapshot().step).toBe('confirm_name');
    expect(spoken[spoken.length - 1]).toContain('I heard Ananya Sharma. Is that correct?');

    await engine.submitManualText('No');
    expect(auth.getSnapshot().step).toBe('capture_name');

    await engine.submitManualText('Ananya Sharma');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().step).toBe('capture_phone');

    await engine.submitManualText('9876543210');
    expect(auth.getSnapshot().step).toBe('confirm_phone');
    expect(spoken[spoken.length - 1]).toContain('plus 9 1 9 8 7 6 5 4 3 2 1 0');

    await engine.submitManualText('Yes');
    expect(phoneAuth.sendOtp).toHaveBeenCalledWith('+919876543210', 'recaptcha-container');
    expect(auth.getSnapshot().otpStatus.sent).toBe(true);
    expect(auth.getSnapshot().step).toBe('capture_otp');

    await engine.submitManualText('654321');
    expect(phoneAuth.verifyOtp).toHaveBeenCalledWith('654321');
    expect(auth.getSnapshot().otpStatus.verified).toBe(true);
    expect(auth.getSnapshot().step).toBe('ask_emergency_contact');

    await engine.submitManualText('No');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(spoken[spoken.length - 1]).toBe('Registration successful. Welcome to Trinetra, Ananya Sharma.');
  });

  // Scenarios C, D, I: Incorrect OTP, Expired OTP, and Existing User Login
  it('handles incorrect OTP, expired OTP, and completes Existing User Login (C, D, I)', async () => {
    const { engine, spoken } = createTestVoiceEngine();

    const verifyOtp = vi
      .fn()
      .mockRejectedValueOnce(
        new FirebasePhoneAuthError(
          'auth/invalid-verification-code',
          'That OTP code is incorrect. Please check the 6-digit code and try again.',
          true,
        ),
      )
      .mockRejectedValueOnce(
        new FirebasePhoneAuthError(
          'auth/code-expired',
          'This OTP has expired. Please request a new verification code.',
          true,
        ),
      )
      .mockResolvedValueOnce({
        idToken: 'firebase-id-token-login',
        uid: 'uid-777',
        phoneNumber: '+919876543210',
      });

    const phoneAuth: PhoneAuthProviderAdapter = {
      isConfigured: () => true,
      sendOtp: vi.fn().mockResolvedValue(undefined),
      verifyOtp,
      signOutUser: vi.fn().mockResolvedValue(undefined),
      resetSession: vi.fn(),
    };

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        user_id: 'uid-777',
        full_name: 'Kiran Patel',
        phone_number: '+919876543210',
        registration_timestamp: '2026-12-10T10:00:00Z',
        last_login_at: '2026-12-11T13:30:00Z',
        emergency_contacts: [],
        auth_provider: 'firebase_phone_otp',
      }),
    } as Response);

    const auth = new AuthWorkflowController(engine, {
      phoneAuth,
      useBackendIntent: false,
    });
    auth.bindToVoiceEngine();

    await auth.startWelcomeFlow();
    await engine.submitManualText('Existing user');
    await engine.submitManualText('9876543210');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().step).toBe('capture_otp');

    // Scenario C: Incorrect OTP
    await engine.submitManualText('000000');
    expect(auth.getSnapshot().errorCode).toBe('auth/invalid-verification-code');
    expect(auth.getSnapshot().otpStatus.attemptsRemaining).toBe(2);
    expect(spoken[spoken.length - 1]).toContain('2 attempts remaining');

    // Scenario D: Expired OTP
    await engine.submitManualText('111111');
    expect(auth.getSnapshot().errorCode).toBe('auth/code-expired');
    expect(spoken[spoken.length - 1]).toContain('Resend OTP');

    // Resend clears expiry & completes Existing User Login (Scenario I)
    await auth.sendFirebaseOtp(true);
    // Reset cooldown check by calling verify directly after sendOtp
    expect(auth.getSnapshot().otpStatus.sent).toBe(true);
    await engine.submitManualText('123456');
    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(auth.getSnapshot().userProfile?.full_name).toBe('Kiran Patel');
    expect(spoken[spoken.length - 1]).toBe('Welcome back, Kiran Patel. What would you like to do today?');
  });

  // Scenario F: Billing not enabled -> speaks exact message, does not claim OTP sent, blocks retry loop, allows switching to test number
  it('handles auth/billing-not-enabled without retrying and allows switching to test phone number (F)', async () => {
    const { engine, spoken } = createTestVoiceEngine();

    const sendOtp = vi
      .fn()
      .mockRejectedValueOnce({ code: 'auth/billing-not-enabled', message: 'Firebase: Error (auth/billing-not-enabled).' })
      .mockResolvedValueOnce(undefined);

    const phoneAuth: PhoneAuthProviderAdapter = {
      isConfigured: () => true,
      sendOtp,
      verifyOtp: vi.fn(),
      signOutUser: vi.fn().mockResolvedValue(undefined),
      resetSession: vi.fn(),
    };

    const auth = new AuthWorkflowController(engine, {
      phoneAuth,
      useBackendIntent: false,
    });
    auth.bindToVoiceEngine();

    await auth.beginExistingUserLogin();
    await engine.submitManualText('9876543210');
    await engine.submitManualText('Yes');

    const snap = auth.getSnapshot();
    expect(snap.otpStatus.sent).toBe(false);
    expect(snap.errorCode).toBe('auth/billing-not-enabled');
    expect(snap.errorRetryable).toBe(false);
    expect(snap.otpStatus.blockedReason).toBe('auth/billing-not-enabled');
    expect(spoken[spoken.length - 1]).toBe(
      'Real SMS verification is currently unavailable because Firebase billing is not enabled. You can use a configured Firebase test phone number for development.',
    );

    // Repeating send for the same blocked number must NOT hit Firebase again
    await auth.sendFirebaseOtp();
    expect(sendOtp).toHaveBeenCalledTimes(1);

    // Switching to configured Firebase test phone number succeeds
    await auth.changePhoneNumber();
    expect(auth.getSnapshot().step).toBe('capture_phone');
    await engine.submitManualText('9999999999');
    await engine.submitManualText('Yes');
    expect(sendOtp).toHaveBeenCalledTimes(2);
    expect(auth.getSnapshot().otpStatus.sent).toBe(true);
    expect(auth.getSnapshot().step).toBe('capture_otp');
  });

  // Scenarios E & G: Invalid phone number & Unauthorized domain
  it('handles invalid phone number (E) and unauthorized domain (G) cleanly', async () => {
    const { engine, spoken } = createTestVoiceEngine();

    const sendOtp = vi
      .fn()
      .mockRejectedValueOnce({ code: 'auth/invalid-phone-number' })
      .mockRejectedValueOnce({ code: 'auth/unauthorized-domain' });

    const phoneAuth: PhoneAuthProviderAdapter = {
      isConfigured: () => true,
      sendOtp,
      verifyOtp: vi.fn(),
      signOutUser: vi.fn().mockResolvedValue(undefined),
      resetSession: vi.fn(),
    };

    const auth = new AuthWorkflowController(engine, {
      phoneAuth,
      useBackendIntent: false,
    });
    auth.bindToVoiceEngine();

    await auth.beginExistingUserLogin();
    // Pre-send invalid short number rejected locally (E)
    await engine.submitManualText('12345');
    expect(auth.getSnapshot().step).toBe('capture_phone');
    expect(sendOtp).not.toHaveBeenCalled();

    // Firebase auth/invalid-phone-number moves back to capture_phone
    await engine.submitManualText('9876543210');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().errorCode).toBe('auth/invalid-phone-number');
    expect(auth.getSnapshot().step).toBe('capture_phone');

    // Firebase auth/unauthorized-domain blocks retries cleanly (G)
    await engine.submitManualText('9876543210');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().errorCode).toBe('auth/unauthorized-domain');
    expect(auth.getSnapshot().errorRetryable).toBe(false);
    expect(auth.getSnapshot().otpStatus.sent).toBe(false);
    expect(spoken[spoken.length - 1]).toContain('Authorized domains in Firebase Console');
  });
});
