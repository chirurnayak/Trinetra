import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  ConversationManager,
  SpeechRecognitionController,
  TextToSpeechController,
  VoiceEngine,
  recognizeIntentLocally,
  type BrowserSpeechRecognitionInstance,
} from './index';

function createMockRecognitionInstance(): BrowserSpeechRecognitionInstance & {
  emitSpeechResult: (transcript: string, isFinal?: boolean, confidence?: number) => void;
  emitError: (error: string) => void;
  emitEnd: () => void;
} {
  const instance: BrowserSpeechRecognitionInstance & {
    emitSpeechResult: (transcript: string, isFinal?: boolean, confidence?: number) => void;
    emitError: (error: string) => void;
    emitEnd: () => void;
  } = {
    continuous: true,
    interimResults: true,
    lang: 'en-US',
    maxAlternatives: 1,
    onstart: null,
    onspeechstart: null,
    onspeechend: null,
    onresult: null,
    onerror: null,
    onend: null,
    start: vi.fn(),
    stop: vi.fn(() => {
      instance.onend?.(new Event('end'));
    }),
    abort: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
    dispatchEvent: vi.fn(() => true),
    emitSpeechResult(transcript: string, isFinal = true, confidence = 0.95) {
      const event = {
        resultIndex: 0,
        results: {
          length: 1,
          0: {
            isFinal,
            length: 1,
            0: { transcript, confidence },
          },
        },
      };
      instance.onresult?.(event as unknown as Parameters<NonNullable<typeof instance.onresult>>[0]);
      if (isFinal) {
        instance.onspeechend?.(new Event('speechend'));
      }
    },
    emitError(error: string) {
      instance.onerror?.({ error } as unknown as Parameters<NonNullable<typeof instance.onerror>>[0]);
    },
    emitEnd() {
      instance.onend?.(new Event('end'));
    },
  };
  return instance;
}

describe('Trinetra Centralized Voice Engine', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: vi.fn() }],
        }),
      },
    });
  });

  it('recognizes onboarding, confirmation, and module intents locally', () => {
    expect(recognizeIntentLocally('I am a new user', 'user_type').intent).toBe('new_user');
    expect(recognizeIntentLocally('Existing user', 'user_type').intent).toBe('existing_user');
    expect(recognizeIntentLocally('Yes please', 'yes_no').intent).toBe('confirm_yes');
    expect(recognizeIntentLocally('No, try again', 'yes_no').intent).toBe('confirm_no');
    expect(recognizeIntentLocally('Emergency help me').needsConfirmation).toBe(true);
    const nav = recognizeIntentLocally('Take me to the nearest hospital');
    expect(nav.intent).toBe('navigation');
    expect(nav.entities.destination).toBe('the nearest hospital');
  });

  it('prevents duplicate commands within the dedup window', () => {
    const engine = new VoiceEngine({ duplicateWindowMs: 2000, postSpeechGuardMs: 0 });
    expect(engine.isDuplicateCommand('New user', 1000)).toBe(false);
    expect(engine.isDuplicateCommand('new   user', 1500)).toBe(true);
    expect(engine.isDuplicateCommand('new user', 3500)).toBe(false);
  });

  it('prevents microphone and speech synthesis conflicts by aborting recognition before speaking', async () => {
    let mockInstance!: ReturnType<typeof createMockRecognitionInstance>;
    const recognition = new SpeechRecognitionController(() => {
      mockInstance = createMockRecognitionInstance();
      return mockInstance;
    });
    const tts = new TextToSpeechController(false);
    vi.spyOn(tts, 'speak').mockResolvedValue({ interrupted: false, engineUsed: 'browser_speech_synthesis' });

    const engine = new VoiceEngine({
      recognitionController: recognition,
      ttsController: tts,
      postSpeechGuardMs: 0,
    });
    await engine.unlockAudioAndMic();

    const listenPromise = engine.listen();
    await Promise.resolve();
    expect(engine.getSnapshot().state).toBe('LISTENING');

    await engine.speak('Stopping mic first');
    expect(mockInstance.abort).toHaveBeenCalled();

    const transcript = await listenPromise;
    expect(transcript).toBeNull();
  });

  it('retries after no-speech and recovers when user speaks', async () => {
    const instances: ReturnType<typeof createMockRecognitionInstance>[] = [];
    const recognition = new SpeechRecognitionController(() => {
      const inst = createMockRecognitionInstance();
      instances.push(inst);
      return inst;
    });
    const tts = new TextToSpeechController(false);
    vi.spyOn(tts, 'speak').mockResolvedValue({ interrupted: false, engineUsed: 'browser_speech_synthesis' });

    const engine = new VoiceEngine({
      recognitionController: recognition,
      ttsController: tts,
      postSpeechGuardMs: 0,
      maxRetries: 2,
    });
    await engine.unlockAudioAndMic();

    const listenPromise = engine.listen();
    await vi.waitFor(() => expect(instances.length).toBe(1));
    instances[0].emitError('no-speech');

    await vi.waitFor(() => expect(instances.length).toBe(2));
    instances[1].emitSpeechResult('New user', true, 0.96);

    const result = await listenPromise;
    expect(result).toBe('New user');
  });

  it('blocks Spacebar from bypassing security confirmations while allowing non-security step advance', async () => {
    const recognition = new SpeechRecognitionController(() => createMockRecognitionInstance());
    const tts = new TextToSpeechController(false);
    vi.spyOn(tts, 'speak').mockResolvedValue({ interrupted: false, engineUsed: 'browser_speech_synthesis' });

    const engine = new VoiceEngine({
      recognitionController: recognition,
      ttsController: tts,
      postSpeechGuardMs: 0,
    });
    await engine.unlockAudioAndMic();

    const securityConfirmSpy = vi.fn();
    engine.setPendingConfirmation({
      prompt: 'Do you need emergency assistance?',
      actionLabel: 'Emergency Verification',
      isSecurityConfirmation: true,
      onConfirm: securityConfirmSpy,
    });

    const securityOutcome = await engine.handleSpacebarShortcut();
    expect(securityOutcome).toBe('security_requires_voice');
    expect(securityConfirmSpy).not.toHaveBeenCalled();

    // Clean up background listening started for voice security reply before testing non-security step
    recognition.abort();
    await Promise.resolve();

    const normalConfirmSpy = vi.fn().mockResolvedValue('Confirmed step');
    engine.setPendingConfirmation({
      prompt: 'I heard new user. Is that correct?',
      actionLabel: 'Confirm user type',
      isSecurityConfirmation: false,
      onConfirm: normalConfirmSpy,
    });

    vi.spyOn(engine, 'speakAndListen').mockResolvedValue(null);
    const normalOutcome = await engine.handleSpacebarShortcut();
    expect(normalOutcome).toBe('confirmed_step');
    expect(normalConfirmSpy).toHaveBeenCalledTimes(1);
  });

  it('runs full ConversationManager cycle for new user confirmation and emergency security check', async () => {
    const tts = new TextToSpeechController(false);
    const spokenMessages: string[] = [];
    vi.spyOn(tts, 'speak').mockImplementation(async (text) => {
      spokenMessages.push(text);
      return { interrupted: false, engineUsed: 'browser_speech_synthesis' };
    });

    const recognition = new SpeechRecognitionController(() => createMockRecognitionInstance());
    const engine = new VoiceEngine({
      recognitionController: recognition,
      ttsController: tts,
      postSpeechGuardMs: 0,
    });

    const manager = new ConversationManager(engine, { useBackendIntent: false });
    vi.spyOn(engine, 'listen').mockResolvedValue(null);

    await manager.startSession();
    expect(spokenMessages[0]).toContain('Welcome to Trinetra');
    expect(spokenMessages[0]).toContain('Are you a new user or an existing user?');

    await engine.submitManualText('New user');
    expect(engine.getSnapshot().state).toBe('CONFIRMING');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(false);

    await engine.submitManualText('Yes');
    expect(manager.getContext().selectedUserMode).toBe('new');

    await engine.submitManualText('Emergency');
    expect(engine.getSnapshot().pendingConfirmation?.isSecurityConfirmation).toBe(true);
    expect(spokenMessages.some((m) => m.includes('Do you need emergency assistance?'))).toBe(true);
  });

  it('dispatches transcript captured by speakAndListen and never remains stuck on PROCESSING', async () => {
    const mockInst = createMockRecognitionInstance();
    const recognition = new SpeechRecognitionController(() => mockInst);
    const tts = new TextToSpeechController(false);
    vi.spyOn(tts, 'speak').mockResolvedValue({ interrupted: false, engineUsed: 'browser_speech_synthesis' });

    const engine = new VoiceEngine({
      recognitionController: recognition,
      ttsController: tts,
      postSpeechGuardMs: 0,
    });
    await engine.unlockAudioAndMic();

    const received: string[] = [];
    engine.setTranscriptHandler(async (text) => {
      received.push(text);
    });

    const promise = engine.speakAndListen('Please tell me your full name.');
    await new Promise((r) => setTimeout(r, 10));
    expect(engine.getSnapshot().state).toBe('LISTENING');

    mockInst.emitSpeechResult('Priya Nair', true, 0.96);
    await promise;

    expect(received).toEqual(['Priya Nair']);
    expect(engine.getSnapshot().state).toBe('IDLE');

    // Error during transcript handling transitions to ERROR rather than hanging on PROCESSING
    engine.setTranscriptHandler(async () => {
      throw new Error('Simulated backend failure');
    });
    await engine.submitManualText('Trigger failure');
    expect(engine.getSnapshot().state).toBe('ERROR');
    expect(engine.getSnapshot().errorMessage).toBe('Simulated backend failure');
  });
});
