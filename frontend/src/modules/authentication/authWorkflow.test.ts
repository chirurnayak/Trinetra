import { beforeEach, describe, expect, it, vi } from 'vitest';
import { TextToSpeechController } from '../voice/textToSpeech';
import { VoiceEngine } from '../voice/voiceEngine';
import { AuthWorkflowController, WELCOME_GREETING } from './authWorkflow';

function createTestAuthHarness() {
  const tts = new TextToSpeechController(false);
  const spoken: string[] = [];
  vi.spyOn(tts, 'speak').mockImplementation(async (text) => {
    spoken.push(text);
    return { interrupted: false, engineUsed: 'browser_speech_synthesis' };
  });

  const engine = new VoiceEngine({ ttsController: tts, postSpeechGuardMs: 0 });
  vi.spyOn(engine, 'listen').mockResolvedValue(null);

  const auth = new AuthWorkflowController(engine, {
    useBackendIntent: false,
  });
  auth.bindToVoiceEngine();

  return { engine, auth, spoken };
}

describe('AuthWorkflowController (OTP-Free Voice Registration & Profile Lookup)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('registers a new user with name correction, phone correction, and zero OTP', async () => {
    const { engine, auth, spoken } = createTestAuthHarness();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(
        JSON.stringify({
          user_id: 'usr_123456',
          full_name: 'Ananya Sharma',
          phone_number: '+919876543210',
          registration_timestamp: '2026-12-12T00:00:00Z',
          last_login_at: '2026-12-12T00:00:00Z',
          emergency_contacts: [],
          auth_provider: 'voice_profile',
          session_token: 'trinetra-profile:usr_123456',
        }),
        { status: 201, headers: { 'Content-Type': 'application/json' } },
      ),
    );

    await auth.startWelcomeFlow();
    expect(spoken[0]).toBe(WELCOME_GREETING);

    await engine.submitManualText('New user');
    expect(auth.getSnapshot().mode).toBe('register');
    expect(auth.getSnapshot().step).toBe('capture_name');

    // Name spoken incorrectly -> reject -> correct
    await engine.submitManualText('Wrong Name');
    expect(auth.getSnapshot().step).toBe('confirm_name');
    await engine.submitManualText('No');
    expect(auth.getSnapshot().step).toBe('capture_name');

    await engine.submitManualText('My name is Ananya Sharma');
    expect(auth.getSnapshot().fullName).toBe('Ananya Sharma');
    expect(spoken[spoken.length - 1]).toContain('I heard Ananya Sharma');
    await engine.submitManualText('Yes');
    expect(auth.getSnapshot().step).toBe('capture_phone');

    // Phone spoken incorrectly -> reject -> correct
    await engine.submitManualText('9876543211');
    expect(auth.getSnapshot().step).toBe('confirm_phone');
    await engine.submitManualText('No');
    expect(auth.getSnapshot().step).toBe('capture_phone');

    await engine.submitManualText('9876543210');
    expect(auth.getSnapshot().phoneE164).toBe('+919876543210');
    await engine.submitManualText('Yes');

    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(auth.getSnapshot().userProfile?.full_name).toBe('Ananya Sharma');
    expect(auth.getIdToken()).toBe('trinetra-profile:usr_123456');
    expect(spoken[spoken.length - 1]).toContain('Your registration is complete. Welcome to Trinetra, Ananya Sharma.');
  });

  it('looks up an existing user by phone and offers registration when not found', async () => {
    const { engine, auth, spoken } = createTestAuthHarness();

    vi.spyOn(globalThis, 'fetch')
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({ detail: 'No Trinetra profile was found for this mobile number.' }),
          { status: 404, headers: { 'Content-Type': 'application/json' } },
        ),
      )
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            user_id: 'usr_existing',
            full_name: 'Karthik Rao',
            phone_number: '+919900112233',
            registration_timestamp: '2026-12-10T00:00:00Z',
            last_login_at: '2026-12-12T00:00:00Z',
            emergency_contacts: [],
            auth_provider: 'voice_profile',
            session_token: 'trinetra-profile:usr_existing',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
      );

    await auth.startWelcomeFlow();
    await engine.submitManualText('Existing user');
    await engine.submitManualText('9111222333');
    await engine.submitManualText('Yes');

    expect(auth.getSnapshot().step).toBe('offer_registration');
    expect(spoken[spoken.length - 1]).toContain('Would you like to register as a new user?');

    await engine.submitManualText('No');
    await engine.submitManualText('Existing user');
    await engine.submitManualText('9900112233');
    await engine.submitManualText('Yes');

    expect(auth.getSnapshot().mode).toBe('authenticated');
    expect(auth.getSnapshot().userProfile?.full_name).toBe('Karthik Rao');
    expect(spoken[spoken.length - 1]).toContain('Welcome back, Karthik Rao');
  });
});
