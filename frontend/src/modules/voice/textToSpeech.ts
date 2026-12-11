import { requestElevenLabsAudio } from '../../services/apiClient';

export interface SpeakOptions {
  rate?: number;
  pitch?: number;
  lang?: string;
  preferElevenLabs?: boolean;
}

export interface SpeakResult {
  interrupted: boolean;
  engineUsed: 'elevenlabs' | 'browser_speech_synthesis' | 'none';
}

export function isSpeechSynthesisSupported(): boolean {
  return typeof window !== 'undefined' && 'speechSynthesis' in window && typeof SpeechSynthesisUtterance !== 'undefined';
}

export class TextToSpeechController {
  private activeAudio: HTMLAudioElement | null = null;
  private activeAudioUrl: string | null = null;
  private activeUtterance: SpeechSynthesisUtterance | null = null;
  private safetyTimer: ReturnType<typeof setTimeout> | null = null;
  private resolveActive: ((result: SpeakResult) => void) | null = null;
  private elevenLabsAvailable: boolean;
  private currentEngine: 'elevenlabs' | 'browser_speech_synthesis' | 'none' = 'none';

  constructor(elevenLabsAvailable = false) {
    this.elevenLabsAvailable = elevenLabsAvailable;
  }

  public setElevenLabsAvailable(available: boolean): void {
    this.elevenLabsAvailable = available;
  }

  public get isSpeaking(): boolean {
    return this.resolveActive !== null;
  }

  public get activeEngine(): 'elevenlabs' | 'browser_speech_synthesis' | 'none' {
    return this.currentEngine;
  }

  private cleanupPlayback(): void {
    if (this.safetyTimer) {
      clearTimeout(this.safetyTimer);
      this.safetyTimer = null;
    }
    if (this.activeAudio) {
      this.activeAudio.onended = null;
      this.activeAudio.onerror = null;
      try {
        this.activeAudio.pause();
      } catch {
        // Ignore pause error
      }
      this.activeAudio = null;
    }
    if (this.activeAudioUrl) {
      URL.revokeObjectURL(this.activeAudioUrl);
      this.activeAudioUrl = null;
    }
    if (this.activeUtterance) {
      this.activeUtterance.onend = null;
      this.activeUtterance.onerror = null;
      this.activeUtterance = null;
    }
  }

  public interrupt(): void {
    const resolver = this.resolveActive;
    const engine = this.currentEngine;
    this.resolveActive = null;
    this.cleanupPlayback();

    if (isSpeechSynthesisSupported()) {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors
      }
    }

    if (resolver) {
      resolver({ interrupted: true, engineUsed: engine });
    }
  }

  public async speak(text: string, options: SpeakOptions = {}): Promise<SpeakResult> {
    const trimmed = text.trim();
    if (!trimmed) {
      return { interrupted: false, engineUsed: 'none' };
    }

    // Cancel any overlapping speech before starting new utterance
    if (this.isSpeaking) {
      this.interrupt();
    }

    const useElevenLabs = options.preferElevenLabs !== false && this.elevenLabsAvailable;

    if (useElevenLabs) {
      try {
        return await this.speakWithElevenLabs(trimmed);
      } catch {
        // Gracefully fall back to browser speech synthesis if ElevenLabs fails or autoplay blocks
      }
    }

    return this.speakWithBrowserSynthesis(trimmed, options);
  }

  private async speakWithElevenLabs(text: string): Promise<SpeakResult> {
    const blob = await requestElevenLabsAudio(text);
    const objectUrl = URL.createObjectURL(blob);
    const audio = new Audio(objectUrl);

    this.activeAudio = audio;
    this.activeAudioUrl = objectUrl;
    this.currentEngine = 'elevenlabs';

    return new Promise<SpeakResult>((resolve, reject) => {
      this.resolveActive = resolve;

      const finish = (interrupted: boolean) => {
        if (this.resolveActive !== resolve) return;
        this.resolveActive = null;
        this.cleanupPlayback();
        resolve({ interrupted, engineUsed: 'elevenlabs' });
      };

      audio.onended = () => finish(false);
      audio.onerror = () => {
        if (this.resolveActive !== resolve) return;
        this.resolveActive = null;
        this.cleanupPlayback();
        reject(new Error('ElevenLabs audio playback failed.'));
      };

      audio.play().catch((err) => {
        if (this.resolveActive !== resolve) return;
        this.resolveActive = null;
        this.cleanupPlayback();
        reject(err);
      });
    });
  }

  private speakWithBrowserSynthesis(text: string, options: SpeakOptions): Promise<SpeakResult> {
    if (!isSpeechSynthesisSupported()) {
      this.currentEngine = 'none';
      return Promise.resolve({ interrupted: false, engineUsed: 'none' });
    }

    this.currentEngine = 'browser_speech_synthesis';

    return new Promise<SpeakResult>((resolve) => {
      try {
        window.speechSynthesis.cancel();
      } catch {
        // Ignore cancel errors
      }

      const utterance = new SpeechSynthesisUtterance(text);
      utterance.lang = options.lang ?? 'en-US';
      utterance.rate = options.rate ?? 0.96;
      utterance.pitch = options.pitch ?? 1.0;

      const voices = window.speechSynthesis.getVoices();
      const preferredVoice =
        voices.find((v) => v.lang.startsWith('en') && v.localService) ??
        voices.find((v) => v.lang.startsWith('en'));
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      this.activeUtterance = utterance;
      this.resolveActive = resolve;

      const finish = (interrupted: boolean) => {
        if (this.resolveActive !== resolve) return;
        this.resolveActive = null;
        this.cleanupPlayback();
        resolve({ interrupted, engineUsed: 'browser_speech_synthesis' });
      };

      utterance.onend = () => finish(false);
      utterance.onerror = () => finish(false);

      // Guard against browser bug where speechSynthesis.onend fails to fire
      const estimatedDurationMs = Math.max(4000, text.split(/\s+/).length * 650 + 2500);
      this.safetyTimer = setTimeout(() => finish(false), estimatedDurationMs);

      window.speechSynthesis.speak(utterance);
    });
  }
}
