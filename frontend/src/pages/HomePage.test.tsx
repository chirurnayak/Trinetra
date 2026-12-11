import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('Trinetra Direct App Entry (No Login Gate)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    window.history.pushState({}, '', '/');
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

  it('opens the application dashboard directly at / without authentication', async () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'TRINETRA' })).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /What would you like to do today\?/i }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText(/Accessible Text Fallback/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(screen.getByText('Backend Connected')).toBeInTheDocument();
    });
  });

  it('redirects /auth directly to the dashboard without showing login verification', async () => {
    window.history.pushState({}, '', '/auth');
    render(<App />);

    await waitFor(() => {
      expect(
      screen.getByRole('heading', { name: /What would you like to do today\?/i }),
    ).toBeInTheDocument();
    });
    expect(screen.queryByRole('button', { name: /New User \(Register\)/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Existing User \(Log In\)/i })).not.toBeInTheDocument();
  });
});
