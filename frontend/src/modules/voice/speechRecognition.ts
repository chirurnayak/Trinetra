import type { MicPermissionState, RecognitionResult } from '../../types/voice';

interface BrowserSpeechRecognitionAlternative {
  transcript: string;
  confidence: number;
}

interface BrowserSpeechRecognitionResult {
  isFinal: boolean;
  length: number;
  [index: number]: BrowserSpeechRecognitionAlternative;
}

interface BrowserSpeechRecognitionEvent extends Event {
  resultIndex: number;
  results: {
    length: number;
    [index: number]: BrowserSpeechRecognitionResult;
  };
}

interface BrowserSpeechRecognitionErrorEvent extends Event {
  error: string;
  message?: string;
}

export interface BrowserSpeechRecognitionInstance extends EventTarget {
  continuous: boolean;
  interimResults: boolean;
  lang: string;
  maxAlternatives: number;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onstart: ((event: Event) => void) | null;
  onspeechstart: ((event: Event) => void) | null;
  onspeechend: ((event: Event) => void) | null;
  onresult: ((event: BrowserSpeechRecognitionEvent) => void) | null;
  onerror: ((event: BrowserSpeechRecognitionErrorEvent) => void) | null;
  onend: ((event: Event) => void) | null;
}

export type SpeechRecognitionConstructor = new () => BrowserSpeechRecognitionInstance;

export interface ListenOptions {
  lang?: string;
  silenceTimeoutMs?: number;
  maxListenTimeoutMs?: number;
  minConfidence?: number;
  onInterim?: (transcript: string) => void;
}

export type RecognitionErrorCode =
  | 'unsupported'
  | 'permission-denied'
  | 'no-speech'
  | 'low-confidence'
  | 'audio-capture'
  | 'network'
  | 'aborted'
  | 'timeout'
  | 'unknown';

export class SpeechRecognitionError extends Error {
  public readonly code: RecognitionErrorCode;

  constructor(code: RecognitionErrorCode, message: string) {
    super(message);
    this.name = 'SpeechRecognitionError';
    this.code = code;
  }
}

export function getSpeechRecognitionConstructor(): SpeechRecognitionConstructor | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    SpeechRecognition?: SpeechRecognitionConstructor;
    webkitSpeechRecognition?: SpeechRecognitionConstructor;
  };
  return win.SpeechRecognition ?? win.webkitSpeechRecognition ?? null;
}

export function isSpeechRecognitionSupported(): boolean {
  return getSpeechRecognitionConstructor() !== null;
}

export async function queryMicrophonePermission(): Promise<MicPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return isSpeechRecognitionSupported() ? 'unknown' : 'unsupported';
  }
  if ('permissions' in navigator && typeof navigator.permissions?.query === 'function') {
    try {
      const status = await navigator.permissions.query({
        name: 'microphone' as PermissionName,
      });
      if (status.state === 'granted') return 'granted';
      if (status.state === 'denied') return 'denied';
      return 'unknown';
    } catch {
      return 'unknown';
    }
  }
  return 'unknown';
}

export async function requestMicrophonePermission(): Promise<MicPermissionState> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
    return isSpeechRecognitionSupported() ? 'unknown' : 'unsupported';
  }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    // Release stream immediately so Web Speech API can access the microphone without conflict.
    stream.getTracks().forEach((track) => track.stop());
    return 'granted';
  } catch (err) {
    if (err instanceof DOMException && (err.name === 'NotAllowedError' || err.name === 'PermissionDeniedError')) {
      return 'denied';
    }
    return 'denied';
  }
}

export class SpeechRecognitionController {
  private activeInstance: BrowserSpeechRecognitionInstance | null = null;
  private activeAbortSettlement: (() => void) | null = null;
  private silenceTimer: ReturnType<typeof setTimeout> | null = null;
  private maxListenTimer: ReturnType<typeof setTimeout> | null = null;
  private activeSessionId = 0;
  private manualStopRequested = false;
  private readonly createInstance: () => BrowserSpeechRecognitionInstance | null;
  private readonly customFactoryProvided: boolean;

  constructor(factory?: () => BrowserSpeechRecognitionInstance | null) {
    this.customFactoryProvided = Boolean(factory);
    this.createInstance =
      factory ??
      (() => {
        const Ctor = getSpeechRecognitionConstructor();
        return Ctor ? new Ctor() : null;
      });
  }

  public get isSupported(): boolean {
    return this.customFactoryProvided || isSpeechRecognitionSupported();
  }

  public get isListening(): boolean {
    return this.activeInstance !== null;
  }

  private clearTimers(): void {
    if (this.silenceTimer) {
      clearTimeout(this.silenceTimer);
      this.silenceTimer = null;
    }
    if (this.maxListenTimer) {
      clearTimeout(this.maxListenTimer);
      this.maxListenTimer = null;
    }
  }

  public stop(): void {
    this.manualStopRequested = true;
    this.clearTimers();
    if (this.activeInstance) {
      try {
        this.activeInstance.stop();
      } catch {
        // Ignore stop errors if recognition already ended
      }
    }
  }

  public abort(): void {
    this.activeSessionId += 1;
    this.manualStopRequested = true;
    this.clearTimers();
    const instance = this.activeInstance;
    const settleAborted = this.activeAbortSettlement;
    this.activeInstance = null;
    this.activeAbortSettlement = null;
    if (instance) {
      instance.onstart = null;
      instance.onspeechstart = null;
      instance.onspeechend = null;
      instance.onresult = null;
      instance.onerror = null;
      instance.onend = null;
      try {
        instance.abort();
      } catch {
        // Ignore abort errors
      }
    }
    if (settleAborted) {
      settleAborted();
    }
  }

  public listenOnce(options: ListenOptions = {}): Promise<RecognitionResult> {
    const {
      lang = 'en-US',
      silenceTimeoutMs = 1200,
      maxListenTimeoutMs = 8000,
      minConfidence = 0.35,
      onInterim,
    } = options;

    this.abort();

    const recognition = this.createInstance();
    if (!recognition) {
      return Promise.reject(
        new SpeechRecognitionError(
          'unsupported',
          'Speech recognition is not supported in this browser. Please use the accessible text input below.',
        ),
      );
    }

    const sessionId = ++this.activeSessionId;
    this.manualStopRequested = false;
    this.activeInstance = recognition;

    recognition.continuous = true;
    recognition.interimResults = true;
    recognition.lang = lang;
    recognition.maxAlternatives = 1;

    return new Promise<RecognitionResult>((resolve, reject) => {
      let settled = false;
      let latestTranscript = '';
      let latestConfidence = 1;
      let receivedFinal = false;

      const cleanup = () => {
        this.clearTimers();
        if (this.activeInstance === recognition) {
          this.activeInstance = null;
          this.activeAbortSettlement = null;
        }
        recognition.onstart = null;
        recognition.onspeechstart = null;
        recognition.onspeechend = null;
        recognition.onresult = null;
        recognition.onerror = null;
        recognition.onend = null;
      };

      this.activeAbortSettlement = () => {
        if (settled) return;
        settled = true;
        cleanup();
        reject(new SpeechRecognitionError('aborted', 'Listening was aborted.'));
      };

      const finishSuccess = (transcript: string, confidence: number, isFinal: boolean) => {
        if (settled || sessionId !== this.activeSessionId) return;
        const trimmed = transcript.trim();
        if (!trimmed) {
          finishError('no-speech', 'I did not hear anything. Please try speaking again.');
          return;
        }
        // Filter out very low-confidence background noise when browser supplies confidence > 0
        if (confidence > 0 && confidence < minConfidence) {
          finishError('low-confidence', 'Background noise made your words unclear. Please repeat.');
          return;
        }
        settled = true;
        cleanup();
        try {
          recognition.stop();
        } catch {
          // Already stopped
        }
        resolve({ transcript: trimmed, confidence, isFinal });
      };

      const finishError = (code: RecognitionErrorCode, message: string) => {
        if (settled || sessionId !== this.activeSessionId) return;
        settled = true;
        cleanup();
        try {
          recognition.abort();
        } catch {
          // Already aborted
        }
        reject(new SpeechRecognitionError(code, message));
      };

      const resetSilenceTimer = (customDelayMs?: number) => {
        if (this.silenceTimer) clearTimeout(this.silenceTimer);
        this.silenceTimer = setTimeout(() => {
          if (settled || sessionId !== this.activeSessionId) return;
          if (latestTranscript.trim()) {
            finishSuccess(latestTranscript, latestConfidence, receivedFinal);
          } else {
            finishError('no-speech', 'Silence detected without a clear response.');
          }
        }, customDelayMs ?? silenceTimeoutMs);
      };

      this.maxListenTimer = setTimeout(() => {
        if (settled || sessionId !== this.activeSessionId) return;
        if (latestTranscript.trim()) {
          finishSuccess(latestTranscript, latestConfidence, receivedFinal);
        } else {
          finishError('timeout', 'Listening timed out because no speech was detected.');
        }
      }, maxListenTimeoutMs);

      recognition.onspeechstart = () => {
        if (settled || sessionId !== this.activeSessionId) return;
        resetSilenceTimer();
      };

      recognition.onresult = (event: BrowserSpeechRecognitionEvent) => {
        if (settled || sessionId !== this.activeSessionId) return;

        let combined = '';
        let finalText = '';
        let confSum = 0;
        let confCount = 0;

        for (let i = 0; i < event.results.length; i += 1) {
          const result = event.results[i];
          const alt = result[0];
          if (!alt) continue;
          combined += `${alt.transcript} `;
          if (result.isFinal) {
            finalText += `${alt.transcript} `;
            if (typeof alt.confidence === 'number' && alt.confidence > 0) {
              confSum += alt.confidence;
              confCount += 1;
            }
          }
        }

        latestTranscript = (finalText || combined).trim();
        latestConfidence = confCount > 0 ? confSum / confCount : 1;
        receivedFinal = Boolean(finalText.trim());

        if (latestTranscript && onInterim) {
          onInterim(latestTranscript);
        }

        if (receivedFinal && latestTranscript) {
          // Brief grace window after final result so desktop and Android Chrome stop promptly.
          resetSilenceTimer(Math.min(silenceTimeoutMs, 450));
        } else if (latestTranscript) {
          resetSilenceTimer(silenceTimeoutMs);
        }
      };

      recognition.onspeechend = () => {
        if (settled || sessionId !== this.activeSessionId) return;
        if (latestTranscript.trim()) {
          finishSuccess(latestTranscript, latestConfidence, true);
        }
      };

      recognition.onerror = (event: BrowserSpeechRecognitionErrorEvent) => {
        if (settled || sessionId !== this.activeSessionId) return;
        const raw = event.error || 'unknown';
        if (raw === 'not-allowed' || raw === 'service-not-allowed') {
          finishError(
            'permission-denied',
            'Microphone access was denied. Please allow microphone permission or use text input.',
          );
          return;
        }
        if (raw === 'no-speech') {
          finishError('no-speech', 'No speech was detected.');
          return;
        }
        if (raw === 'audio-capture') {
          finishError('audio-capture', 'No working microphone was detected.');
          return;
        }
        if (raw === 'network') {
          finishError('network', 'Speech recognition network error occurred.');
          return;
        }
        if (raw === 'aborted') {
          if (this.manualStopRequested && latestTranscript.trim()) {
            finishSuccess(latestTranscript, latestConfidence, receivedFinal);
          } else {
            finishError('aborted', 'Listening was interrupted.');
          }
          return;
        }
        finishError('unknown', `Speech recognition error: ${raw}`);
      };

      recognition.onend = () => {
        if (settled || sessionId !== this.activeSessionId) return;
        if (latestTranscript.trim()) {
          finishSuccess(latestTranscript, latestConfidence, receivedFinal);
        } else {
          finishError('no-speech', 'Listening ended before speech was captured.');
        }
      };

      try {
        recognition.start();
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Could not start speech recognition.';
        finishError('unknown', message);
      }
    });
  }
}
