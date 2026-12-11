import type { IntentResult, TrinetraIntent } from '../../types/voice';
import { recognizeIntent } from './intentRecognition';
import type { VoiceEngine } from './voiceEngine';

export type ConversationStage = 'awaiting_start' | 'onboarding_user_type' | 'confirming_action' | 'listening_commands';

export interface ConversationContextState {
  stage: ConversationStage;
  lastPrompt: string;
  selectedUserMode: 'new' | 'existing' | null;
  lastRecognizedIntent: TrinetraIntent | null;
}

const WELCOME_PROMPT =
  'Welcome to Trinetra, your personal healthcare and visual assistance companion. Are you a new user or an existing user?';

const HELP_PROMPT =
  'You can say New User, Existing User, Object Detection, Read Text, Medicine Assistance, Navigation, Bus Booking, or Emergency. Press Spacebar anytime to start listening or interrupt speech.';

const INTENT_LABELS: Partial<Record<TrinetraIntent, string>> = {
  object_detection: 'Object Detection',
  obstacle_detection: 'Obstacle Detection',
  read_text: 'Read Text and Documents',
  medicine_assistance: 'Medicine Assistance',
  prescription_reader: 'Prescription Reader',
  medicine_reminders: 'Medicine Reminders',
  healthcare_assistance: 'Healthcare Assistance',
  emergency: 'Emergency SOS',
  navigation: 'GPS Navigation',
  bus_booking: 'Bus Booking',
  my_profile: 'My Profile',
  exit: 'Exit Session',
};

export class ConversationManager {
  private readonly engine: VoiceEngine;
  private context: ConversationContextState = {
    stage: 'awaiting_start',
    lastPrompt: WELCOME_PROMPT,
    selectedUserMode: null,
    lastRecognizedIntent: null,
  };
  private useBackendIntent: boolean;

  constructor(engine: VoiceEngine, options: { useBackendIntent?: boolean } = {}) {
    this.engine = engine;
    this.useBackendIntent = options.useBackendIntent ?? true;

    this.engine.setTranscriptHandler(async (transcript) => {
      await this.handleUserTranscript(transcript);
    });

    this.engine.setUnlockHandler(async () => {
      await this.startSession();
    });
  }

  public getContext(): ConversationContextState {
    return { ...this.context };
  }

  public async startSession(): Promise<void> {
    this.context.stage = 'onboarding_user_type';
    this.context.lastPrompt = WELCOME_PROMPT;
    this.engine.setPendingConfirmation(null);

    const transcript = await this.engine.speakAndListen(WELCOME_PROMPT);
    if (transcript) {
      await this.handleUserTranscript(transcript);
    }
  }

  private getExpectedType(): string {
    if (this.engine.getSnapshot().pendingConfirmation) {
      return 'yes_no';
    }
    if (this.context.stage === 'onboarding_user_type') {
      return 'user_type';
    }
    return 'command';
  }

  public async handleUserTranscript(transcript: string): Promise<void> {
    const expectedType = this.getExpectedType();
    const result: IntentResult = await recognizeIntent({
      transcript,
      context: this.context.stage,
      expectedType,
      useBackend: this.useBackendIntent,
    });

    this.context.lastRecognizedIntent = result.intent;

    // 1. Handle active confirmation state first
    const pending = this.engine.getSnapshot().pendingConfirmation;
    if (pending) {
      await this.handlePendingConfirmationResponse(result);
      return;
    }

    // 2. Global utility intents
    if (result.intent === 'repeat') {
      const next = await this.engine.speakAndListen(this.context.lastPrompt);
      if (next) await this.handleUserTranscript(next);
      return;
    }

    if (result.intent === 'help') {
      this.context.lastPrompt = HELP_PROMPT;
      const next = await this.engine.speakAndListen(HELP_PROMPT);
      if (next) await this.handleUserTranscript(next);
      return;
    }

    if (result.intent === 'cancel') {
      const msg = 'Cancelled. Are you a new user, an existing user, or would you like to test another voice command?';
      this.context.lastPrompt = msg;
      const next = await this.engine.speakAndListen(msg);
      if (next) await this.handleUserTranscript(next);
      return;
    }

    // 3. Emergency always requires strict voice confirmation (Spacebar cannot bypass)
    if (result.intent === 'emergency') {
      const prompt = 'Do you need emergency assistance? Please say Yes or No.';
      this.context.stage = 'confirming_action';
      this.context.lastPrompt = prompt;
      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: 'Emergency Assistance Verification',
        isSecurityConfirmation: true,
        onConfirm: async () => {
          this.context.stage = 'listening_commands';
          return 'Emergency assistance confirmed. Full GPS dispatch and emergency contact alerts will connect in Phase 6. What would you like to do next?';
        },
        onCancel: async () => {
          this.context.stage = 'listening_commands';
          return 'Emergency request cancelled. What would you like to do next?';
        },
      });
      const reply = await this.engine.speakAndListen(prompt);
      if (reply) await this.handleUserTranscript(reply);
      return;
    }

    // 4. Onboarding user type confirmation (non-security testing confirmation)
    if (result.intent === 'new_user' || result.intent === 'existing_user') {
      const isNew = result.intent === 'new_user';
      const label = isNew ? 'new user' : 'existing user';
      const prompt = `I heard ${label}. Is that correct? Say Yes or No, or press Spacebar to confirm.`;
      this.context.stage = 'confirming_action';
      this.context.lastPrompt = prompt;

      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm ${label} selection`,
        isSecurityConfirmation: false,
        onConfirm: async () => {
          this.context.selectedUserMode = isNew ? 'new' : 'existing';
          this.context.stage = 'listening_commands';
          const followUp = isNew
            ? 'New user mode confirmed. Voice registration and OTP verification are scheduled for Phase 2. You can test other commands now, or say Help.'
            : 'Existing user login mode confirmed. OTP login is scheduled for Phase 2. You can test other commands now, or say Help.';
          this.context.lastPrompt = followUp;
          return followUp;
        },
        onCancel: async () => {
          this.context.stage = 'onboarding_user_type';
          const retryPrompt = 'Okay, let us try again. Are you a new user or an existing user?';
          this.context.lastPrompt = retryPrompt;
          return retryPrompt;
        },
      });

      const reply = await this.engine.speakAndListen(prompt);
      if (reply) await this.handleUserTranscript(reply);
      return;
    }

    // 5. Other recognized Trinetra module intents (Phase 1 voice cycle demonstration + routing readiness)
    const moduleLabel = INTENT_LABELS[result.intent];
    if (moduleLabel) {
      const needsSecurity = result.intent === 'exit';
      const destinationInfo = result.entities.destination
        ? ` to ${result.entities.destination}`
        : '';
      const prompt = `I understood ${moduleLabel}${destinationInfo}. Should I proceed? Say Yes or No.`;
      this.context.stage = 'confirming_action';
      this.context.lastPrompt = prompt;

      this.engine.setPendingConfirmation({
        prompt,
        actionLabel: `Confirm ${moduleLabel}`,
        isSecurityConfirmation: needsSecurity,
        onConfirm: async () => {
          this.context.stage = 'listening_commands';
          const doneMsg =
            result.intent === 'exit'
              ? 'Session paused. Press Spacebar anytime when you want to speak again.'
              : `${moduleLabel}${destinationInfo} is recognized by the voice engine and ready for integration in upcoming phases. What else would you like to test?`;
          this.context.lastPrompt = doneMsg;
          return doneMsg;
        },
        onCancel: async () => {
          this.context.stage = 'listening_commands';
          const cancelMsg = 'Okay, cancelled. What would you like to do next?';
          this.context.lastPrompt = cancelMsg;
          return cancelMsg;
        },
      });

      const reply = await this.engine.speakAndListen(prompt);
      if (reply) await this.handleUserTranscript(reply);
      return;
    }

    // 6. Unknown utterance handling
    const unknownPrompt = `I heard "${result.normalizedText}", but I did not match a command. Say Help to hear options, or Repeat.`;
    this.context.lastPrompt = unknownPrompt;
    const next = await this.engine.speakAndListen(unknownPrompt);
    if (next) await this.handleUserTranscript(next);
  }

  private async handlePendingConfirmationResponse(result: IntentResult): Promise<void> {
    const pending = this.engine.getSnapshot().pendingConfirmation;
    if (!pending) return;

    if (result.intent === 'confirm_yes') {
      this.engine.setPendingConfirmation(null);
      this.engine.setState('PROCESSING');
      const output = await pending.onConfirm();
      if (typeof output === 'string' && output.trim()) {
        const shouldContinue = this.context.lastRecognizedIntent !== 'exit';
        if (shouldContinue) {
          const next = await this.engine.speakAndListen(output);
          if (next) await this.handleUserTranscript(next);
        } else {
          await this.engine.speak(output);
        }
      }
      return;
    }

    if (result.intent === 'confirm_no' || result.intent === 'cancel') {
      this.engine.setPendingConfirmation(null);
      this.engine.setState('PROCESSING');
      const cancelOutput = pending.onCancel ? await pending.onCancel() : 'Cancelled. What would you like to do?';
      if (typeof cancelOutput === 'string' && cancelOutput.trim()) {
        const next = await this.engine.speakAndListen(cancelOutput);
        if (next) await this.handleUserTranscript(next);
      }
      return;
    }

    if (result.intent === 'repeat') {
      const next = await this.engine.speakAndListen(pending.prompt);
      if (next) await this.handleUserTranscript(next);
      return;
    }

    const clarifyPrompt = `Please say Yes or No. ${pending.prompt}`;
    const retry = await this.engine.speakAndListen(clarifyPrompt);
    if (retry) await this.handleUserTranscript(retry);
  }
}
