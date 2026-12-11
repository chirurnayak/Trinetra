import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { UserProfile } from '../../types/auth';
import { DashboardConversationController } from './dashboardConversation';
import { TextToSpeechController } from './textToSpeech';
import { VoiceEngine } from './voiceEngine';

const TEST_PROFILE: UserProfile = {
  user_id: 'uid-321',
  full_name: 'Vikram Nair',
  phone_number: '+919876543210',
  registration_timestamp: '2026-12-11T10:00:00Z',
  last_login_at: '2026-12-11T13:00:00Z',
  emergency_contacts: [
    { name: 'Sneha Nair', phone_number: '+919811122233', relationship: 'Sister' },
  ],
  auth_provider: 'firebase_phone_otp',
};

function createTestDashboard(overrides?: { onSignOut?: () => Promise<void> }) {
  const tts = new TextToSpeechController(false);
  const spoken: string[] = [];
  vi.spyOn(tts, 'speak').mockImplementation(async (text) => {
    spoken.push(text);
    return { interrupted: false, engineUsed: 'browser_speech_synthesis' };
  });

  const engine = new VoiceEngine({ ttsController: tts, postSpeechGuardMs: 0 });
  vi.spyOn(engine, 'listen').mockResolvedValue(null);

  let currentProfile = { ...TEST_PROFILE };
  const onProfileUpdated = vi.fn((updated: UserProfile) => {
    currentProfile = updated;
  });
  const onSignOut = overrides?.onSignOut ?? vi.fn().mockResolvedValue(undefined);

  const controller = new DashboardConversationController(engine, {
    userProfile: currentProfile,
    getIdToken: () => 'token-abc',
    onProfileUpdated,
    onSignOut,
    useBackendIntent: false,
  });
  controller.bindToVoiceEngine();

  return { engine, controller, spoken, onProfileUpdated, onSignOut };
}

describe('DashboardConversationController (Phase 3)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('greets logged-in user and routes all core intents while maintaining conversation memory', async () => {
    const { engine, controller, spoken } = createTestDashboard();

    await controller.greetAfterAuth('logged_in');
    expect(spoken[0]).toBe('Welcome back, Vikram Nair. What would you like to do today?');

    // Bus booking retains route context
    await engine.submitManualText('Book a bus from Mangalore to Udupi');
    expect(controller.getSnapshot().activeModule).toBe('bus_booking');
    expect(controller.getSnapshot().memory.bus_source).toBe('Mangalore');
    expect(controller.getSnapshot().memory.bus_destination).toBe('Udupi');
    expect(spoken[spoken.length - 1]).toContain('Mangalore to Udupi');
    await engine.submitManualText('Yes');

    // Navigation retains destination
    await engine.submitManualText('Navigate to Apollo Hospital');
    expect(controller.getSnapshot().activeModule).toBe('navigation');
    expect(controller.getSnapshot().memory.destination).toBe('Apollo Hospital');
    await engine.submitManualText('Yes');

    // Reminder captures time
    await engine.submitManualText('Remind me to take my medicine at 9 AM');
    expect(controller.getSnapshot().activeModule).toBe('medicine_reminders');
    expect(controller.getSnapshot().memory.reminder_time).toBe('9 AM');
    await engine.submitManualText('Yes');

    // Object Detection, Obstacle Detection, Read Text, Medicine Assistance, Prescription, Healthcare
    for (const cmd of [
      ['Object detection', 'object_detection'],
      ['Check for obstacles', 'obstacle_detection'],
      ['Read text', 'read_text'],
      ['Medicine assistance', 'medicine_assistance'],
      ['Read prescription', 'prescription_reader'],
      ['Healthcare assistance', 'healthcare_assistance'],
    ] as const) {
      await engine.submitManualText(cmd[0]);
      expect(controller.getSnapshot().activeModule).toBe(cmd[1]);
    }
  });

  it('reads profile aloud and saves new emergency contact via backend API', async () => {
    const { engine, controller, spoken, onProfileUpdated } = createTestDashboard();

    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        ...TEST_PROFILE,
        emergency_contacts: [
          ...TEST_PROFILE.emergency_contacts,
          { name: 'Rohan Nair', phone_number: '+919900112233', relationship: 'Emergency Contact' },
        ],
      }),
    } as Response);

    await engine.submitManualText('Read my profile');
    expect(spoken[spoken.length - 1]).toContain('Vikram Nair');
    expect(spoken[spoken.length - 1]).toContain('Sneha Nair');

    await engine.submitManualText('Add emergency contact');
    await engine.submitManualText('Rohan Nair');
    await engine.submitManualText('9900112233');
    await engine.submitManualText('Yes');

    expect(onProfileUpdated).toHaveBeenCalledTimes(1);
    expect(controller.getSnapshot().userProfile.emergency_contacts).toHaveLength(2);
    expect(spoken[spoken.length - 1]).toContain('Emergency contact Rohan Nair saved');
  });

  it('protects emergency and exit intents with strict voice confirmations', async () => {
    const onSignOut = vi.fn().mockResolvedValue(undefined);
    const { engine, spoken } = createTestDashboard({ onSignOut });

    await engine.submitManualText('Emergency');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(true);
    expect(spoken[spoken.length - 1]).toContain('Do you need emergency assistance?');
    await engine.submitManualText('No');

    await engine.submitManualText('Exit');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(true);
    await engine.submitManualText('Yes');
    expect(onSignOut).toHaveBeenCalledTimes(1);
  });
});
