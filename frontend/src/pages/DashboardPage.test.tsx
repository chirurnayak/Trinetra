import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../context/AuthContext';
import { VoiceProvider } from '../context/VoiceContext';
import type { AuthWorkflowController, AuthWorkflowSnapshot } from '../modules/authentication';
import { DashboardPage } from './DashboardPage';

describe('DashboardPage Accessible Voice UI (Phase 3)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    vi.spyOn(globalThis, 'fetch').mockResolvedValue({
      ok: true,
      json: async () => ({
        status: 'ok',
        service: 'Trinetra API',
        version: '0.1.0',
        environment: 'development',
        timestamp: new Date().toISOString(),
        integrations: { elevenlabs_tts: false, gemini_ai: false, firebase: false },
      }),
    } as Response);
  });

  it('renders authenticated greeting header and all core module cards', async () => {
    const authSnapshot: AuthWorkflowSnapshot = {
      mode: 'authenticated',
      step: 'completed',
      authTransitionReason: 'logged_in',
      fullName: 'Meera Iyer',
      phoneE164: '+919876543210',
      emergencyContactName: '',
      emergencyContactPhoneE164: '',
      emergencyContact: null,
      otpStatus: {
        sent: false,
        verified: false,
        phoneE164: '',
        attemptsRemaining: 3,
        maxAttempts: 3,
        expiresAtMs: null,
        resendAvailableAtMs: null,
        blockedReason: null,
      },
      firebaseWebConfigured: false,
      firebaseConnection: {
        configured: false,
        initialized: false,
        projectId: '',
        authDomain: '',
      },
      userProfile: {
        user_id: 'uid-meera',
        full_name: 'Meera Iyer',
        phone_number: '+919876543210',
        registration_timestamp: '2026-12-11T10:00:00Z',
        last_login_at: '2026-12-11T13:00:00Z',
        emergency_contacts: [],
        auth_provider: 'firebase_phone_otp',
      },
      statusMessage: null,
      errorMessage: null,
      errorCode: null,
      errorRetryable: true,
      isOtpProcessing: false,
      lastPrompt: '',
    };

    const mockAuthController = {
      getIdToken: () => 'mock-token',
      updateUserProfile: vi.fn(),
      signOut: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuthWorkflowController;

    render(
      <VoiceProvider>
        <AuthContext.Provider value={{ controller: mockAuthController, authSnapshot }}>
          <MemoryRouter initialEntries={['/dashboard']}>
            <Routes>
              <Route path="/dashboard" element={<DashboardPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </VoiceProvider>,
    );

    expect(screen.getByText(/Signed in as Meera Iyer/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Object Detection Identify surrounding objects/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Bus Booking Search and book bus routes/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Emergency Voice-confirmed SOS alert/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /My Profile Read your verified profile/i })).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Backend Connected')).toBeInTheDocument();
    });
  });
});
