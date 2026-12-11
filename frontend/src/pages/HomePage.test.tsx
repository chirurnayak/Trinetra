import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('Trinetra Landing & OTP-Free Voice Registration UI', () => {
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
          yolo_vision: true,
          cloud_vision_ocr: false,
          emergency_gps: true,
        },
      }),
    } as Response);
  });

  it('renders the professional healthcare landing page at / with Start Your Journey CTA', async () => {
    render(<App />);

    expect(
      screen.getByRole('heading', { name: /See Beyond Limitations\. Live Independently\./i }),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: /Start Your Journey/i }).length).toBeGreaterThanOrEqual(1);
    expect(screen.getByRole('link', { name: /Explore Features/i })).toBeInTheDocument();
  });

  it('navigates to /auth and runs OTP-free voice registration choices', async () => {
    window.history.pushState({}, '', '/auth');
    render(<App />);

    expect(screen.getByRole('heading', { name: 'TRINETRA' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /New User \(Register\)/i })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Existing User \(Log In\)/i })).toBeInTheDocument();
    expect(screen.queryByText(/OTP Status/i)).not.toBeInTheDocument();

    const input = screen.getByLabelText(/Accessible Text Fallback/i);
    fireEvent.change(input, { target: { value: 'New user' } });
    fireEvent.click(screen.getByRole('button', { name: /Send Command/i }));

    await waitFor(() => {
      expect(screen.getByText(/New User Voice Registration/i)).toBeInTheDocument();
      expect(screen.getByLabelText(/Accessible Entry: Full Name/i)).toBeInTheDocument();
    });
  });
});
