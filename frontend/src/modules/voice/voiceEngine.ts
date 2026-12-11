import { fetchVoiceCapabilities } from '../../services/apiClient';
import type {
  MicPermissionState,
  PendingConfirmation,
  TrinetraIntent,
  VoiceEngineSnapshot,
  VoiceLogEntry,
  VoiceState,
} from '../../types/voice';
import {
  queryMicrophonePermission,
  requestMicrophonePermission,
  SpeechRecognitionController,
  SpeechRecognitionError,
  type ListenOptions,
} from './speechRecognition';
import {
  isSpeechSynthesisSupported,
  TextToSpeechController,
  type SpeakOptions,
} from './textToSpeech';

export interface VoiceEngineConfig {
  postSpeechGuardMs?: number;
  duplicateWindowMs?: number;
  maxRetries?: number;
  recognitionController?: SpeechRecognitionController;
  ttsController?: TextToSpeechController;
}

type SnapshotListener = (snapshot: VoiceEngineSnapshot) => void;

function createLogId(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
}

export class VoiceEngine {
  private state: VoiceState = 'IDLE';
  private micPermission: MicPermissionState = 'unknown';
  private audioUnlocked = false;
  private interimTranscript = '';
  private lastTranscript = '';
  private lastSpokenText = '';
  private errorMessage: string | null = null;
  private retryCount = 0;
  private pendingConfirmation: PendingConfirmation | null = null;
  private logs: VoiceLogEntry[] = [];
  private listeners = new Set<SnapshotListener>();

  private lastAcceptedNormalized = '';
  private lastAcceptedPrompt = '';
  private lastAcceptedAt = 0;
  private isProcessingCommand = false;

  private elevenlabsConfigured = false;
  private geminiConfigured = false;
  private recommendedTtsMode: 'elevenlabs' | 'browser_speech_synthesis' = 'browser_speech_synthesis';
  private speechRate = 0.96;
  private preferElevenLabs = true;
  private language: 'en-IN' | 'kn-IN' | 'hi-IN' = 'en-IN';

  private readonly postSpeechGuardMs: number;
  private readonly duplicateWindowMs: number;
  private readonly maxRetries: number;
  private readonly recognition: SpeechRecognitionController;
  private readonly tts: TextToSpeechController;

  private onTranscriptHandler: ((transcript: string) => Promise<void>) | null = null;
  private onUnlockHandler: (() => Promise<void>) | null = null;

  constructor(config: VoiceEngineConfig = {}) {
    this.postSpeechGuardMs = config.postSpeechGuardMs ?? 180;
    this.duplicateWindowMs = config.duplicateWindowMs ?? 2000;
    this.maxRetries = config.maxRetries ?? 2;
    this.recognition = config.recognitionController ?? new SpeechRecognitionController();
    this.tts = config.ttsController ?? new TextToSpeechController(false);
  }

  public subscribe(listener: SnapshotListener): () => void {
    this.listeners.add(listener);
    listener(this.getSnapshot());
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(): void {
    const snap = this.getSnapshot();
    this.listeners.forEach((listener) => listener(snap));
  }

  public getSnapshot(): VoiceEngineSnapshot {
    return {
      state: this.state,
      micPermission: this.micPermission,
      audioUnlocked: this.audioUnlocked,
      interimTranscript: this.interimTranscript,
      lastTranscript: this.lastTranscript,
      lastSpokenText: this.lastSpokenText,
      errorMessage: this.errorMessage,
      retryCount: this.retryCount,
      pendingConfirmation: this.pendingConfirmation,
      activeTtsMode: this.tts.activeEngine,
      capabilities: {
        speechRecognitionSupported: this.recognition.isSupported,
        speechSynthesisSupported: isSpeechSynthesisSupported(),
        elevenlabsConfigured: this.elevenlabsConfigured,
        geminiConfigured: this.geminiConfigured,
        recommendedTtsMode: this.recommendedTtsMode,
        continuousBackgroundListeningSupported: false,
      },
      logs: [...this.logs],
    };
  }

  public setTranscriptHandler(handler: (transcript: string) => Promise<void>): void {
    this.onTranscriptHandler = handler;
  }

  public setUnlockHandler(handler: () => Promise<void>): void {
    this.onUnlockHandler = handler;
  }

  public setPendingConfirmation(confirmation: PendingConfirmation | null): void {
    this.pendingConfirmation = confirmation;
    if (confirmation) {
      this.state = 'CONFIRMING';
    } else if (this.state === 'CONFIRMING') {
      this.state = 'IDLE';
    }
    this.emit();
  }

  public setState(nextState: VoiceState, errorMessage: string | null = null): void {
    this.state = nextState;
    this.errorMessage = errorMessage;
    this.emit();
  }

  public addLog(speaker: VoiceLogEntry['speaker'], text: string, intent?: TrinetraIntent): void {
    this.logs = [
      ...this.logs.slice(-49),
      {
        id: createLogId(),
        timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
        speaker,
        text,
        state: this.state,
        intent,
      },
    ];
    this.emit();
  }

  public clearLogs(): void {
    this.logs = [];
    this.emit();
  }

  public async initializeCapabilities(): Promise<void> {
    this.micPermission = await queryMicrophonePermission();
    try {
      const caps = await fetchVoiceCapabilities();
      this.elevenlabsConfigured = caps.elevenlabs_configured;
      this.geminiConfigured = caps.gemini_configured;
      this.recommendedTtsMode = caps.recommended_tts_mode;
      this.tts.setElevenLabsAvailable(caps.elevenlabs_configured);
    } catch {
      // Backend offline or unavailable during standalone check; browser fallback remains active.
    }
    this.emit();
  }

  public async unlockAudioAndMic(): Promise<MicPermissionState> {
    this.audioUnlocked = true;
    if (this.micPermission !== 'granted') {
      this.micPermission = await requestMicrophonePermission();
    }
    this.emit();
    return this.micPermission;
  }

  public async requestMicAccess(): Promise<MicPermissionState> {
    this.micPermission = await requestMicrophonePermission();
    if (this.micPermission === 'denied') {
      this.errorMessage =
        'Microphone permission is blocked. Enable microphone access in browser settings or use the accessible text box.';
      this.state = 'ERROR';
      this.addLog('status', this.errorMessage);
    }
    this.emit();
    return this.micPermission;
  }

  public isDuplicateCommand(transcript: string, now = Date.now()): boolean {
    const normalized = transcript.replace(/\s+/g, ' ').trim().toLowerCase();
    if (!normalized) return true;
    // Allow identical answers (e.g. consecutive "Yes") whenever Trinetra has spoken a new prompt.
    if (
      normalized === this.lastAcceptedNormalized &&
      this.lastSpokenText === this.lastAcceptedPrompt &&
      now - this.lastAcceptedAt < this.duplicateWindowMs
    ) {
      return true;
    }
    this.lastAcceptedNormalized = normalized;
    this.lastAcceptedPrompt = this.lastSpokenText;
    this.lastAcceptedAt = now;
    return false;
  }

  public setLanguage(lang: 'en-IN' | 'kn-IN' | 'hi-IN'): void {
    this.language = lang;
    this.emit();
  }

  public getLanguage(): 'en-IN' | 'kn-IN' | 'hi-IN' {
    return this.language;
  }

  public setExecuting(label?: string): void {
    this.state = 'EXECUTING';
    if (label) {
      this.addLog('status', label);
    } else {
      this.emit();
    }
  }

  public setSpeechPreferences(prefs: { rate?: number; preferElevenLabs?: boolean }): void {
    if (typeof prefs.rate === 'number') {
      this.speechRate = Math.max(0.6, Math.min(1.6, prefs.rate));
    }
    if (typeof prefs.preferElevenLabs === 'boolean') {
      this.preferElevenLabs = prefs.preferElevenLabs;
    }
  }

  public async speak(text: string, options: SpeakOptions = {}): Promise<{ interrupted: boolean }> {
    const trimmed = text.trim();
    if (!trimmed) return { interrupted: false };

    // Prevent microphone and speech synthesis conflict: never keep mic open while speaking.
    if (this.recognition.isListening) {
      this.recognition.abort();
    }

    this.interimTranscript = '';
    this.errorMessage = null;
    this.lastSpokenText = trimmed;
    this.state = 'SPEAKING';
    this.addLog('system', trimmed);

    const result = await this.tts.speak(trimmed, {
      rate: this.speechRate,
      preferElevenLabs: this.preferElevenLabs,
      lang: options.lang ?? this.language,
      ...options,
    });

    if (!result.interrupted && this.state === 'SPEAKING') {
      this.state = this.pendingConfirmation ? 'CONFIRMING' : 'IDLE';
      this.emit();
    }

    return { interrupted: result.interrupted };
  }

  public interruptSpeech(): void {
    if (this.tts.isSpeaking || this.state === 'SPEAKING') {
      this.tts.interrupt();
      this.state = this.pendingConfirmation ? 'CONFIRMING' : 'IDLE';
      this.addLog('status', 'Speech interrupted by user.');
    }
  }

  public async speakAndListen(text: string, listenOptions: ListenOptions = {}): Promise<string | null> {
    const { interrupted } = await this.speak(text);
    if (interrupted) {
      return null;
    }
    if (this.postSpeechGuardMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, this.postSpeechGuardMs));
    }
    // Release command-processing lock before opening mic for the next user turn.
    this.isProcessingCommand = false;
    const transcript = await this.listen(listenOptions);
    if (transcript && this.onTranscriptHandler) {
      await this.dispatchTranscript(transcript);
    }
    return transcript;
  }

  public async listen(options: ListenOptions = {}): Promise<string | null> {
    // Do not start recording while TTS is speaking.
    if (this.tts.isSpeaking || this.state === 'SPEAKING') {
      this.tts.interrupt();
    }
    // Prevent duplicate concurrent recognition sessions.
    if (this.recognition.isListening) {
      this.recognition.abort();
    }

    if (!this.recognition.isSupported) {
      this.micPermission = 'unsupported';
      this.state = 'IDLE';
      this.errorMessage =
        'Voice input is not supported in this browser. Use the accessible text input box below.';
      this.addLog('status', this.errorMessage);
      return null;
    }

    if (this.micPermission !== 'granted') {
      const perm = await requestMicrophonePermission();
      this.micPermission = perm;
      if (perm !== 'granted') {
        this.state = 'ERROR';
        this.errorMessage =
          'Microphone permission is required for voice input. You can also type commands in the accessible input box.';
        this.addLog('status', this.errorMessage);
        return null;
      }
    }

    this.retryCount = 0;

    while (this.retryCount <= this.maxRetries) {
      this.interimTranscript = '';
      this.errorMessage = null;
      this.state = 'LISTENING';
      this.emit();

      try {
        const result = await this.recognition.listenOnce({
          lang: this.language,
          ...options,
          onInterim: (interim) => {
            this.interimTranscript = interim;
            options.onInterim?.(interim);
            this.emit();
          },
        });

        this.interimTranscript = '';
        if (this.isDuplicateCommand(result.transcript)) {
          this.addLog('status', `Ignored duplicate command: "${result.transcript}"`);
          this.state = this.pendingConfirmation ? 'CONFIRMING' : 'IDLE';
          this.emit();
          return null;
        }

        this.lastTranscript = result.transcript;
        this.state = 'PROCESSING';
        this.addLog('user', result.transcript);
        return result.transcript;
      } catch (err) {
        this.interimTranscript = '';
        if (err instanceof SpeechRecognitionError) {
          if (err.code === 'aborted') {
            this.state = this.pendingConfirmation ? 'CONFIRMING' : 'IDLE';
            this.emit();
            return null;
          }
          if (err.code === 'permission-denied') {
            this.micPermission = 'denied';
            this.state = 'ERROR';
            this.errorMessage = err.message;
            this.addLog('status', err.message);
            return null;
          }
          if (
            (err.code === 'no-speech' || err.code === 'timeout' || err.code === 'low-confidence') &&
            this.retryCount < this.maxRetries
          ) {
            this.retryCount += 1;
            this.addLog('status', `${err.message} Retrying (${this.retryCount}/${this.maxRetries})...`);
            await this.speak('I did not catch that clearly. Please speak again.');
            if (this.postSpeechGuardMs > 0) {
              await new Promise((resolve) => setTimeout(resolve, this.postSpeechGuardMs));
            }
            continue;
          }

          this.state = 'ERROR';
          this.errorMessage = err.message;
          this.addLog('status', err.message);
          return null;
        }

        this.state = 'ERROR';
        this.errorMessage = 'Unexpected speech recognition failure.';
        this.addLog('status', this.errorMessage);
        return null;
      }
    }

    return null;
  }

  public stopListening(): void {
    if (this.recognition.isListening) {
      this.recognition.stop();
    }
  }

  public async submitManualText(text: string): Promise<void> {
    const trimmed = text.trim();
    if (!trimmed) return;
    if (this.isProcessingCommand) return;

    if (this.tts.isSpeaking) {
      this.tts.interrupt();
    }
    if (this.recognition.isListening) {
      this.recognition.abort();
    }
    if (this.isDuplicateCommand(trimmed)) {
      return;
    }

    this.audioUnlocked = true;
    this.lastTranscript = trimmed;
    this.errorMessage = null;
    this.state = 'PROCESSING';
    this.addLog('user', trimmed);

    await this.dispatchTranscript(trimmed);
  }

  public async listenAndProcess(): Promise<void> {
    if (this.isProcessingCommand) return;
    const transcript = await this.listen();
    if (transcript) {
      await this.dispatchTranscript(transcript);
    }
  }

  private async dispatchTranscript(transcript: string): Promise<void> {
    if (!this.onTranscriptHandler) {
      this.state = 'IDLE';
      this.emit();
      return;
    }

    this.isProcessingCommand = true;
    try {
      await this.onTranscriptHandler(transcript);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to process voice command.';
      this.state = 'ERROR';
      this.errorMessage = msg;
      this.addLog('status', msg);
      this.emit();
    } finally {
      this.isProcessingCommand = false;
      if (this.state === 'PROCESSING' || this.state === 'EXECUTING') {
        this.state = this.pendingConfirmation ? 'CONFIRMING' : 'IDLE';
        this.emit();
      }
    }
  }

  /**
   * Handles the global SPACEBAR accessibility/testing shortcut:
   * - Never bypasses security confirmations (pendingConfirmation.isSecurityConfirmation === true).
   * - If audio/welcome hasn't been unlocked yet, unlocks and runs the welcome prompt.
   * - If speaking, interrupts speech and immediately starts listening.
   * - If listening, stops recording so captured speech processes.
   * - If awaiting non-security confirmation/step advance, confirms next step.
   * - Otherwise activates listening.
   */
  public async handleSpacebarShortcut(): Promise<'unlocked' | 'interrupted_to_listen' | 'stopped_listening' | 'confirmed_step' | 'started_listening' | 'security_requires_voice'> {
    if (!this.audioUnlocked && this.onUnlockHandler) {
      await this.unlockAudioAndMic();
      await this.onUnlockHandler();
      return 'unlocked';
    }

    if (this.state === 'SPEAKING' || this.tts.isSpeaking) {
      this.interruptSpeech();
      void this.listenAndProcess();
      return 'interrupted_to_listen';
    }

    if (this.state === 'LISTENING' || this.recognition.isListening) {
      this.stopListening();
      return 'stopped_listening';
    }

    if (this.pendingConfirmation) {
      if (this.pendingConfirmation.isSecurityConfirmation) {
        this.addLog(
          'status',
          'Security confirmation cannot be bypassed with Spacebar. Please say Yes or No.',
        );
        void this.listenAndProcess();
        return 'security_requires_voice';
      }

      const conf = this.pendingConfirmation;
      this.setPendingConfirmation(null);
      this.setState('PROCESSING');
      const resultMsg = await conf.onConfirm();
      if (typeof resultMsg === 'string' && resultMsg.trim()) {
        await this.speakAndListen(resultMsg);
      } else if (this.state === 'PROCESSING') {
        this.setState('IDLE');
      }
      return 'confirmed_step';
    }

    void this.listenAndProcess();
    return 'started_listening';
  }

  public async unlockAndStart(): Promise<void> {
    await this.unlockAudioAndMic();
    if (this.onUnlockHandler) {
      await this.onUnlockHandler();
    }
  }

  public dispose(): void {
    this.tts.interrupt();
    this.recognition.abort();
    this.listeners.clear();
  }
}
