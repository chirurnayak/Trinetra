import { StrictMode } from 'react';
import { render, screen, waitFor } from '@testing-library/react';
import type { Auth } from 'firebase/auth';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthStepPanel } from '../../components/AuthStepPanel';
import { TextToSpeechController } from '../voice/textToSpeech';
import { VoiceEngine } from '../voice/voiceEngine';
import {
  AuthWorkflowController,
  RecaptchaManager,
  toFirebasePhoneAuthError,
  type VerifierLike,
} from './index';

describe('RecaptchaManager Lifecycle & Duplicate Render Prevention', () => {
  beforeEach(() => {
    document.body.innerHTML = '<div id="recaptcha-container"></div>';
    vi.restoreAllMocks();
  });

  it('guarantees a single active verifier across first request, second request, and retry without reusing DOM elements', async () => {
    const renderedElements = new Set<HTMLElement>();
    const createdVerifiers: Array<{ render: ReturnType<typeof vi.fn>; clear: ReturnType<typeof vi.fn> }> = [];

    const manager = new RecaptchaManager((_auth, containerOrId) => {
      const el =
        typeof containerOrId === 'string'
          ? (document.getElementById(containerOrId) as HTMLElement)
          : containerOrId;

      // Simulate real Google grecaptcha failure if the exact same DOM element is rendered twice
      if (renderedElements.has(el)) {
        throw new Error('reCAPTCHA has already been rendered in this element.');
      }
      renderedElements.add(el);

      const verifier = {
        render: vi.fn().mockResolvedValue(createdVerifiers.length + 1),
        clear: vi.fn(),
      };
      createdVerifiers.push(verifier);
      return verifier as VerifierLike;
    });

    const fakeAuth = {} as Auth;
    const host = document.getElementById('recaptcha-container')!;

    // 1. First OTP request
    const v1 = await manager.acquireVerifier(fakeAuth, 'recaptcha-container');
    expect(v1.render).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(1);
    expect(manager.hasActiveVerifier).toBe(true);

    // 2. Second OTP request / retry clears v1 and mounts a fresh disposable child slot
    const v2 = await manager.acquireVerifier(fakeAuth, 'recaptcha-container');
    expect(createdVerifiers[0].clear).toHaveBeenCalledTimes(1);
    expect(v2.render).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(1);
    expect(createdVerifiers).toHaveLength(2);

    // 3. Third retry clears v2 cleanly
    await manager.acquireVerifier(fakeAuth, 'recaptcha-container');
    expect(createdVerifiers[1].clear).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(1);

    // 4. Clear removes widget and empties container
    manager.clear();
    expect(createdVerifiers[2].clear).toHaveBeenCalledTimes(1);
    expect(host.children).toHaveLength(0);
    expect(manager.hasActiveVerifier).toBe(false);
  });

  it('prevents concurrent duplicate initializations when called simultaneously', async () => {
    let count = 0;
    const manager = new RecaptchaManager(() => {
      count += 1;
      return {
        render: vi.fn().mockImplementation(
          () => new Promise((resolve) => setTimeout(() => resolve(1), 15)),
        ),
        clear: vi.fn(),
      };
    });

    const fakeAuth = {} as Auth;
    const [a, b] = await Promise.all([
      manager.acquireVerifier(fakeAuth, 'recaptcha-container'),
      manager.acquireVerifier(fakeAuth, 'recaptcha-container'),
    ]);

    expect(count).toBe(1);
    expect(a).toBe(b);
  });

  it('cleans up reCAPTCHA session on changePhoneNumber, startWelcomeFlow, and component unmount (StrictMode)', async () => {
    const tts = new TextToSpeechController(false);
    vi.spyOn(tts, 'speak').mockResolvedValue({
      interrupted: false,
      engineUsed: 'browser_speech_synthesis',
    });
    const engine = new VoiceEngine({ ttsController: tts, postSpeechGuardMs: 0 });
    vi.spyOn(engine, 'listen').mockResolvedValue(null);

    const resetSpy = vi.fn();
    let resolveOtp!: () => void;
    const sendOtp = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          resolveOtp = resolve;
        }),
    );

    const auth = new AuthWorkflowController(engine, {
      useBackendIntent: false,
      phoneAuth: {
        isConfigured: () => true,
        sendOtp,
        verifyOtp: vi.fn(),
        signOutUser: vi.fn().mockResolvedValue(undefined),
        resetSession: resetSpy,
      },
    });
    auth.bindToVoiceEngine();

    await auth.beginExistingUserLogin();
    await engine.submitManualText('9876543210');

    // Fire two rapid sendFirebaseOtp calls while first is in flight
    const firstSend = auth.sendFirebaseOtp();
    const secondSend = auth.sendFirebaseOtp();
    expect(sendOtp).toHaveBeenCalledTimes(1);
    expect(auth.getSnapshot().isOtpProcessing).toBe(true);

    resolveOtp();
    await Promise.all([firstSend, secondSend]);
    expect(auth.getSnapshot().isOtpProcessing).toBe(false);

    // Change phone number resets reCAPTCHA session
    await auth.changePhoneNumber();
    expect(resetSpy).toHaveBeenCalled();
    expect(auth.getSnapshot().step).toBe('capture_phone');

    // Start over resets reCAPTCHA session
    await auth.startWelcomeFlow();
    expect(resetSpy).toHaveBeenCalledTimes(2);
    expect(auth.getSnapshot().step).toBe('choose_user_type');

    // React StrictMode mount -> unmount -> remount cleans up verifier properly
    const cleanupSpy = vi.fn();
    const { unmount } = render(
      <StrictMode>
        <AuthStepPanel
          authSnapshot={auth.getSnapshot()}
          micPermission="unknown"
          voiceState="IDLE"
          backendFirebaseReady={true}
          onStartNewUser={vi.fn()}
          onStartExistingUser={vi.fn()}
          onSubmitInput={vi.fn()}
          onRetryOtp={vi.fn()}
          onResendOtp={vi.fn()}
          onChangePhoneNumber={vi.fn()}
          onSignOut={vi.fn()}
          onBackToWelcome={vi.fn()}
          onCleanupRecaptcha={cleanupSpy}
        />
      </StrictMode>,
    );

    await waitFor(() => {
      // StrictMode simulates an initial unmount, then final unmount below
      expect(cleanupSpy).toHaveBeenCalled();
    });

    expect(screen.getByText(/Welcome — Choose Account Mode/i)).toBeInTheDocument();
    unmount();
    expect(cleanupSpy.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('maps duplicate reCAPTCHA render error to a helpful retry message', () => {
    const mapped = toFirebasePhoneAuthError(
      new Error('reCAPTCHA has already been rendered in this element.'),
    );
    expect(mapped.code).toBe('auth/captcha-check-failed');
    expect(mapped.retryable).toBe(true);
    expect(mapped.message).toContain('reCAPTCHA verification widget was reset');
  });
});
