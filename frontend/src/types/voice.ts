export type VoiceState =
  | 'IDLE'
  | 'SPEAKING'
  | 'LISTENING'
  | 'PROCESSING'
  | 'EXECUTING'
  | 'CONFIRMING'
  | 'ERROR';

export type SupportedLanguage = 'en-IN' | 'kn-IN' | 'hi-IN';

export type CommandPriorityCategory =
  | 'GLOBAL_NAVIGATION'
  | 'MODULE_COMMAND'
  | 'GENERAL_QUESTION'
  | 'EMERGENCY'
  | 'STOP_OR_CANCEL'
  | 'UNKNOWN';

export type MicPermissionState =
  | 'unknown'
  | 'granted'
  | 'denied'
  | 'unsupported';

export type TTSMode = 'elevenlabs' | 'browser_speech_synthesis' | 'auto';

export type TrinetraIntent =
  | 'new_user'
  | 'existing_user'
  | 'confirm_yes'
  | 'confirm_no'
  | 'repeat'
  | 'help'
  | 'cancel'
  | 'go_back'
  | 'dashboard'
  | 'surroundings'
  | 'object_detection'
  | 'obstacle_detection'
  | 'read_text'
  | 'medicine_assistance'
  | 'prescription_reader'
  | 'medicine_reminders'
  | 'healthcare_assistance'
  | 'emergency'
  | 'navigation'
  | 'my_profile'
  | 'follow_up'
  | 'exit'
  | 'unknown';

export interface IntentResult {
  intent: TrinetraIntent;
  targetModule?: string;
  requiresCamera?: boolean;
  confirmationPrompt?: string | null;
  clarificationQuestion?: string | null;
  category?: CommandPriorityCategory;
  confidence: number;
  entities: Record<string, string>;
  source: 'gemini' | 'rule_based' | 'local_fallback';
  needsConfirmation: boolean;
  normalizedText: string;
}

export interface RecognitionResult {
  transcript: string;
  confidence: number;
  isFinal: boolean;
}

export interface VoiceLogEntry {
  id: string;
  timestamp: string;
  speaker: 'system' | 'user' | 'status';
  text: string;
  state?: VoiceState;
  intent?: TrinetraIntent;
}

export interface PendingConfirmation {
  prompt: string;
  actionLabel: string;
  isSecurityConfirmation: boolean;
  onConfirm: () => Promise<string | void> | string | void;
  onCancel?: () => Promise<string | void> | string | void;
}

export interface VoiceCapabilities {
  speechRecognitionSupported: boolean;
  speechSynthesisSupported: boolean;
  elevenlabsConfigured: boolean;
  geminiConfigured: boolean;
  recommendedTtsMode: 'elevenlabs' | 'browser_speech_synthesis';
  continuousBackgroundListeningSupported: false;
}

export interface VoiceEngineSnapshot {
  state: VoiceState;
  micPermission: MicPermissionState;
  audioUnlocked: boolean;
  interimTranscript: string;
  lastTranscript: string;
  lastSpokenText: string;
  errorMessage: string | null;
  retryCount: number;
  pendingConfirmation: PendingConfirmation | null;
  activeTtsMode: 'elevenlabs' | 'browser_speech_synthesis' | 'none';
  capabilities: VoiceCapabilities;
  logs: VoiceLogEntry[];
}
