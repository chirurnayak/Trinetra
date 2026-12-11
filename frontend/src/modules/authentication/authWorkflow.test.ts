import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextToSpeechController } from '../voice/textToSpeech';
import { VoiceEngine } from '../voice/voiceEngine';
import {
  AuthWorkflowController,
  formatPhoneDigitByDigit,
  normalizeOtpCode,
  normalizePhoneNumber,
  normalizeSpokenName,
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

describe('AuthWorkflowController Voice Registration & Login', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('completes full New User voice registration with OTP verification and Firestore save', async () => {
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

    // Reject once to verify repeat loop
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
    expect(auth.getSnapshot().step).toBe('capture_otp');

    await engine.submitManualText('654321');
    expect(phoneAuth.verifyOtp).toHaveBeenCalledWith('654321');
    expect(auth.getSnapshot().step).toBe('ask_emergency_contact');

    await engine.submitManualText('No');
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(spoken[spoken.length - 1]).toBe('Registration successful. Welcome to Trinetra, Ananya Sharma.');
  });

  it('enforces OTP retry limit and recovers on valid OTP for Existing User Login', async () => {
    const { engine, spoken } = createTestVoiceEngine();

    const verifyOtp = vi
      .fn()
      .mockRejectedValueOnce(new Error('That OTP code is incorrect.'))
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
    expect(auth.getSnapshot().step).toBe('capture_phone');

    await engine.submitManualText('9876543210');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().step).toBe('capture_otp');

    // First wrong OTP decrements attempts from 3 -> 2
    await engine.submitManualText('000000');
    expect(auth.getSnapshot().otpStatus.attemptsRemaining).toBe(2);
    expect(spoken[spoken.length - 1]).toContain('2 attempts remaining');

    // Second correct OTP completes login
    await engine.submitManualText('123456');
    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(auth.getSnapshot().userProfile?.full_name).toBe('Kiran Patel');
    expect(spoken[spoken.length - 1]).toBe('Welcome back, Kiran Patel. What would you like to do today?');
  });
});
