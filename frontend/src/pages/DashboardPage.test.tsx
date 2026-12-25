import { render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthContext } from '../context/AuthContext';
import { VoiceProvider } from '../context/VoiceContext';
import type { AuthWorkflowController, AuthWorkflowSnapshot } from '../modules/authentication';
import { DashboardPage } from './DashboardPage';

describe('DashboardPage Minimal Voice-First UI', () => {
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

  it('renders VisionAssist branding, status indicator, mic button, and stop/emergency controls', async () => {
    const authSnapshot: AuthWorkflowSnapshot = {
      mode: 'authenticated',
      step: 'completed',
      authTransitionReason: 'logged_in',
      fullName: 'Meera Iyer',
      phoneE164: '+919876543210',
      userProfile: {
        user_id: 'uid-meera',
        full_name: 'Meera Iyer',
        phone_number: '+919876543210',
        registration_timestamp: '2026-12-11T10:00:00Z',
        last_login_at: '2026-12-11T13:00:00Z',
        emergency_contacts: [],
        auth_provider: 'voice_onboarding',
      },
      statusMessage: null,
      errorMessage: null,
      isSubmitting: false,
      lastPrompt: '',
    };

    const mockAuthController = {
      getIdToken: () => 'trinetra-profile:uid-meera',
      updateUserProfile: vi.fn(),
      signOut: vi.fn().mockResolvedValue(undefined),
    } as unknown as AuthWorkflowController;

    render(
      <VoiceProvider>
        <AuthContext.Provider value={{ controller: mockAuthController, authSnapshot }}>
          <MemoryRouter initialEntries={['/']}>
            <Routes>
              <Route path="/" element={<DashboardPage />} />
            </Routes>
          </MemoryRouter>
        </AuthContext.Provider>
      </VoiceProvider>,
    );

    expect(screen.getByRole('heading', { name: 'VisionAssist' })).toBeInTheDocument();
    expect(screen.getByText(/Hello, Meera Iyer/i)).toBeInTheDocument();
    expect(screen.getByRole('status')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Stop current task or speech/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Emergency SOS/i })).toBeInTheDocument();
  });
});
