import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('Trinetra Phase 2 Accessible Auth & Voice UI', () => {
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
        integrations: {
          elevenlabs_tts: false,
          gemini_ai: false,
          firebase: false,
        },
      }),
    } as Response);
  });

  it('renders accessible voice status, diagnostics grid, account mode choices, and text fallback', async () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'TRINETRA' })).toBeInTheDocument();
    expect(screen.getByLabelText(/Authentication diagnostics/i)).toBeInTheDocument();
    expect(screen.getByText('Auth Status')).toBeInTheDocument();
    expect(screen.getByText('Microphone Status')).toBeInTheDocument();
    expect(screen.getByText('OTP Status')).toBeInTheDocument();
    expect(screen.getByText('Firebase Connection')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New User \(Register\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Existing User \(Log In\)/i })).toBeInTheDocument();
    expect(screen.getByLabelText(/Accessible Text Fallback/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Backend Connected')).toBeInTheDocument();
    });
  });

  it('transitions into voice name capture when New user is submitted', async () => {
    render(<App />);

    const input = screen.getByLabelText(/Accessible Text Fallback/i);
    fireEvent.change(input, { target: { value: 'New user' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Command/i }));

    await waitFor(() => {
      expect(screen.getByText(/New User Voice Registration/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Accessible Entry: Full Name/i)).toBeInTheDocument();
    });
  });
});
