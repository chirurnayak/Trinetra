import { render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';

describe('VisionAssist Direct Voice Onboarding Launch', () => {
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

  it('launches directly into VisionAssist voice onboarding without login or registration screens', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'VisionAssist' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /New User/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Existing User/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/OTP Status/i)).not.toBeInTheDocument();
    expect(
      screen.getByText(/Welcome to VisionAssist\. I am your personal vision assistant\. May I know your name\?/i),
    ).toBeInTheDocument();
  });
});
