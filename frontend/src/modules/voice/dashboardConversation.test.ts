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

    // Bus booking retains route context and executes real search + confirmation
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/bus/services')) {
        return {
          ok: true,
          json: async () => [
            {
              id: 'svc-10',
              driver_id: 'drv-1',
              driver_name: 'Suresh',
              bus_name: 'Coastal Express',
              bus_number: 'KA-19-101',
              source: 'Mangalore',
              destination: 'Udupi',
              departure_time: '08:30 AM',
              total_seats: 30,
              available_seats: 12,
              fare_inr: 120,
              active: true,
              is_demonstration: false,
              created_at: '2026-12-11T08:00:00Z',
            },
          ],
        } as Response;
      }
      if (url.includes('/bus/bookings') && method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            id: 'bk-10',
            booking_code: 'TRN-889900',
            service_id: 'svc-10',
            passenger_user_id: 'uid-321',
            passenger_name: 'Vikram Nair',
            passenger_phone: '+919876543210',
            driver_id: 'drv-1',
            bus_name: 'Coastal Express',
            bus_number: 'KA-19-101',
            source: 'Mangalore',
            destination: 'Udupi',
            departure_time: '08:30 AM',
            seats_booked: 1,
            total_fare_inr: 120,
            status: 'confirmed',
            is_demonstration: false,
            spoken_confirmation: 'Bus booking confirmed. Code TRN-889900.',
            created_at: '2026-12-11T09:00:00Z',
          }),
        } as Response;
      }
      return { ok: true, json: async () => ({}) } as Response;
    });

    await engine.submitManualText('Book a bus from Mangalore to Udupi');
    expect(controller.getSnapshot().activeModule).toBe('bus_booking');
    expect(controller.getSnapshot().memory.bus_source).toBe('Mangalore');
    expect(controller.getSnapshot().memory.bus_destination).toBe('Udupi');
    expect(spoken[spoken.length - 1]).toContain('Mangalore to Udupi');
    await engine.submitManualText('Yes');
    expect(spoken[spoken.length - 1]).toContain('Coastal Express');
    await engine.submitManualText('Yes');
    expect(spoken[spoken.length - 1]).toContain('TRN-889900');

    // Navigation notes Google Maps disabled & retains destination context
    await engine.submitManualText('Navigate to Apollo Hospital');
    expect(controller.getSnapshot().activeModule).toBe('navigation');
    expect(controller.getSnapshot().memory.destination).toBe('Apollo Hospital');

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

    await engine.submitManualText('Change my preferences');
    expect(spoken[spoken.length - 1]).toContain('slower, normal, or faster');
    await engine.submitManualText('Slower');
    expect(spoken[spoken.length - 1]).toContain('updated to slower');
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

  it('creates, lists, and deletes medicine reminders through voice confirmation', async () => {
    const { engine, controller, spoken } = createTestDashboard();

    const fetchMock = vi.spyOn(globalThis, 'fetch').mockImplementation(async (_url, init) => {
      const method = (init?.method ?? 'GET').toUpperCase();
      if (method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            id: 'rem-99',
            user_id: 'uid-321',
            medicine_name: 'Medicine',
            reminder_time: '9 AM',
            normalized_hhmm: '09:00',
            frequency: 'daily',
            start_date: '2026-12-11',
            end_date: null,
            created_at: '2026-12-11T10:00:00Z',
            active: true,
          }),
        } as Response;
      }
      if (method === 'DELETE') {
        return {
          ok: true,
          json: async () => ({ deleted: true, reminder_id: 'rem-99' }),
        } as Response;
      }
      return {
        ok: true,
        json: async () => [
          {
            id: 'rem-99',
            user_id: 'uid-321',
            medicine_name: 'Medicine',
            reminder_time: '9 AM',
            normalized_hhmm: '09:00',
            frequency: 'daily',
            start_date: '2026-12-11',
            end_date: null,
            created_at: '2026-12-11T10:00:00Z',
            active: true,
          },
        ],
      } as Response;
    });

    await engine.submitManualText('Remind me to take my medicine at 9 AM');
    expect(spoken[spoken.length - 1]).toContain('Should I save this?');
    await engine.submitManualText('Yes');
    expect(controller.getSnapshot().reminders).toHaveLength(1);

    await engine.submitManualText('Show reminders');
    expect(spoken[spoken.length - 1]).toContain('Medicine at 9 AM');

    await engine.submitManualText('Delete a reminder');
    await engine.submitManualText('Yes');
    expect(controller.getSnapshot().reminders).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalled();
  });

  it('supports Emergency 5s accidental-trigger cancellation and honest SOS dispatch', async () => {
    const { engine, controller, spoken } = createTestDashboard();

    await engine.submitManualText('Emergency');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(true);
    await engine.submitManualText('Yes');

    expect(controller.getSnapshot().emergencyCountdownActive).toBe(true);
    expect(spoken[spoken.length - 1]).toContain('5 seconds');

    // Cancel verbally during countdown
    await engine.submitManualText('Cancel');
    expect(controller.getSnapshot().emergencyCountdownActive).toBe(false);
    expect(spoken[spoken.length - 1]).toContain('Emergency alert cancelled');

    // Trigger immediate SOS dispatch
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        id: 'sos-1',
        user_id: 'uid-321',
        user_name: 'Vikram Nair',
        user_phone: '+919876543210',
        coordinates: null,
        location_url: null,
        last_location_updated_at: null,
        dispatch_results: [],
        delivery_confirmed: false,
        status: 'active_unconfirmed_delivery',
        emergency_service_number: '112',
        spoken_result:
          'Emergency alert recorded, but automatic message delivery to your contacts could not be confirmed.',
        created_at: '2026-12-11T14:00:00Z',
        cancelled_at: null,
      }),
    } as Response);

    await controller.dispatchEmergencySosNow('voice');
    expect(controller.getSnapshot().activeEmergencyAlert?.delivery_confirmed).toBe(false);
    expect(spoken[spoken.length - 1]).toContain('could not be confirmed');
    controller.dispose();
  });

  it('switches modules globally via voice from any module and supports Go back, Return to dashboard, Stop, Repeat, and Help', async () => {
    const { engine, controller, spoken } = createTestDashboard();

    await engine.submitManualText('Object detection');
    expect(controller.getSnapshot().activeModule).toBe('object_detection');

    // Object Detection -> Surroundings
    await engine.submitManualText('I want to see my surroundings');
    expect(controller.getSnapshot().activeModule).toBe('surroundings');

    // Surroundings -> OCR
    await engine.submitManualText('Read this document');
    expect(controller.getSnapshot().activeModule).toBe('read_text');

    // OCR -> Healthcare
    await engine.submitManualText('Open healthcare');
    expect(controller.getSnapshot().activeModule).toBe('healthcare_assistance');

    // Healthcare -> Navigation
    await engine.submitManualText('Navigate somewhere');
    expect(controller.getSnapshot().activeModule).toBe('navigation');

    // Navigation -> Object Detection
    await engine.submitManualText('Take me to object detection');
    expect(controller.getSnapshot().activeModule).toBe('object_detection');

    // Go back -> Navigation
    await engine.submitManualText('Go back');
    expect(controller.getSnapshot().activeModule).toBe('navigation');

    // Return to dashboard -> home
    await engine.submitManualText('Return to dashboard');
    expect(controller.getSnapshot().activeModule).toBe('home');

    // Help & Repeat
    await engine.submitManualText('Help');
    const helpPrompt = spoken[spoken.length - 1];
    expect(helpPrompt).toContain('Surroundings');

    await engine.submitManualText('Repeat');
    expect(spoken[spoken.length - 1]).toBe(helpPrompt);

    // Stop from inside a module
    await engine.submitManualText('What is happening around me?');
    expect(controller.getSnapshot().activeModule).toBe('surroundings');
    await engine.submitManualText('Stop');
    expect(controller.getSnapshot().activeModule).toBe('home');

    // Any Feature -> Emergency
    await engine.submitManualText('Open healthcare');
    await engine.submitManualText('Emergency');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(true);
    await engine.submitManualText('No');
    controller.dispose();
  });
});
