import React from 'react';
import { AlertTriangle, CheckCircle2, Loader2, Mic, Volume2, Radio } from 'lucide-react';
import type { MicPermissionState, PendingConfirmation, VoiceState } from '../types/voice';

interface VoiceStatusPanelProps {
  state: VoiceState;
  micPermission: MicPermissionState;
  interimTranscript: string;
  lastSpokenText: string;
  errorMessage: string | null;
  pendingConfirmation: PendingConfirmation | null;
  activeTtsMode: 'elevenlabs' | 'browser_speech_synthesis' | 'none';
}

const STATE_CONFIG: Record<
  VoiceState,
  {
    label: string;
    description: string;
    badgeClass: string;
    borderClass: string;
    icon: React.ReactNode;
  }
> = {
  IDLE: {
    label: 'Ready',
    description: 'Press Spacebar or tap Speak to start listening.',
    badgeClass: 'bg-navy-800 text-softblue-100 border-softblue-300/40',
    borderClass: 'border-navy-700',
    icon: <Radio className="h-7 w-7 text-softblue-300" aria-hidden="true" />,
  },
  SPEAKING: {
    label: 'Speaking',
    description: 'Trinetra is speaking. Press Spacebar to interrupt and reply.',
    badgeClass: 'bg-teal-700 text-white border-teal-400',
    borderClass: 'border-teal-400',
    icon: <Volume2 className="h-7 w-7 text-teal-400 animate-pulse" aria-hidden="true" />,
  },
  LISTENING: {
    label: 'Listening',
    description: 'Microphone active. Speak naturally; Trinetra detects when you pause.',
    badgeClass: 'bg-teal-600 text-white border-teal-400',
    borderClass: 'border-teal-400 ring-2 ring-teal-400/50',
    icon: <Mic className="h-7 w-7 text-white animate-pulse" aria-hidden="true" />,
  },
  PROCESSING: {
    label: 'Processing',
    description: 'Understanding your request...',
    badgeClass: 'bg-navy-700 text-softblue-100 border-softblue-300',
    borderClass: 'border-softblue-300',
    icon: <Loader2 className="h-7 w-7 text-softblue-300 animate-spin" aria-hidden="true" />,
  },
  CONFIRMING: {
    label: 'Confirmation Required',
    description: 'Say Yes or No to confirm this action.',
    badgeClass: 'bg-navy-700 text-white border-teal-400',
    borderClass: 'border-teal-400',
    icon: <CheckCircle2 className="h-7 w-7 text-teal-400" aria-hidden="true" />,
  },
  ERROR: {
    label: 'Attention Needed',
    description: 'Voice input encountered an issue. Press Spacebar to retry or type below.',
    badgeClass: 'bg-red-950 text-red-100 border-red-400',
    borderClass: 'border-red-400',
    icon: <AlertTriangle className="h-7 w-7 text-red-300" aria-hidden="true" />,
  },
};

export const VoiceStatusPanel: React.FC<VoiceStatusPanelProps> = ({
  state,
  micPermission,
  interimTranscript,
  lastSpokenText,
  errorMessage,
  pendingConfirmation,
  activeTtsMode,
}) => {
  const cfg = STATE_CONFIG[state];

  return (
    <section
      aria-label="Voice assistant status"
      className={`rounded-2xl border-2 bg-navy-900 p-6 shadow-xl transition-colors ${cfg.borderClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-navy-950 border border-navy-700">
            {cfg.icon}
          </div>
          <div>
            <div className="flex items-center gap-3">
              <span
                role="status"
                aria-live="polite"
                className={`inline-flex items-center rounded-full border px-4 py-1 text-base font-bold tracking-wide ${cfg.badgeClass}`}
              >
                {cfg.label}
              </span>
              <span className="text-sm text-softblue-200">
                Mic: <strong className="text-white capitalize">{micPermission}</strong>
              </span>
            </div>
            <p className="mt-2 text-base text-softblue-100">{cfg.description}</p>
          </div>
        </div>

        <div className="text-sm text-softblue-200 bg-navy-950/70 rounded-xl px-4 py-2 border border-navy-700">
          Voice Output:{' '}
          <strong className="text-white">
            {activeTtsMode === 'elevenlabs'
              ? 'ElevenLabs Neural'
              : 'Browser Speech Synthesis'}
          </strong>
        </div>
      </div>

      {pendingConfirmation && (
        <div
          role="alert"
          className="mt-5 rounded-xl border-2 border-teal-400 bg-navy-950 p-4"
        >
          <p className="text-sm font-semibold uppercase tracking-wider text-teal-400">
            {pendingConfirmation.isSecurityConfirmation
              ? 'Security Confirmation (Voice Required)'
              : 'Confirmation Pending'}
          </p>
          <p className="mt-1 text-lg font-semibold text-white">{pendingConfirmation.actionLabel}</p>
          <p className="mt-1 text-base text-softblue-100">{pendingConfirmation.prompt}</p>
        </div>
      )}

      {interimTranscript && (
        <div className="mt-5 rounded-xl border border-teal-500/60 bg-navy-950 p-4" aria-live="polite">
          <p className="text-sm font-semibold text-teal-400">Hearing now:</p>
          <p className="mt-1 text-xl font-medium text-white">“{interimTranscript}”</p>
        </div>
      )}

      {lastSpokenText && !errorMessage && (
        <div className="mt-5 rounded-xl border border-navy-700 bg-navy-950/70 p-4">
          <p className="text-sm font-semibold text-softblue-300">Trinetra says:</p>
          <p className="mt-1 text-lg text-white leading-relaxed">{lastSpokenText}</p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-5 rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-red-100"
        >
          <p className="font-bold text-base">Voice Notice</p>
          <p className="mt-1 text-base">{errorMessage}</p>
        </div>
      )}
    </section>
  );
};
