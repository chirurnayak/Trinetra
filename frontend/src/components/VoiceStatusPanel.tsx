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
    label: 'Waiting for user',
    description: 'Press Spacebar or tap Speak to start listening.',
    badgeClass: 'bg-surface text-navy-900 border-softblue-200',
    borderClass: 'border-softblue-200',
    icon: <Radio className="h-7 w-7 text-navy-700" aria-hidden="true" />,
  },
  SPEAKING: {
    label: 'Speaking',
    description: 'Trinetra is speaking. Press Spacebar to interrupt and reply.',
    badgeClass: 'bg-teal-600 text-white border-teal-700',
    borderClass: 'border-teal-500',
    icon: <Volume2 className="h-7 w-7 text-teal-600 animate-pulse" aria-hidden="true" />,
  },
  LISTENING: {
    label: 'Listening',
    description: 'Microphone active. Speak naturally; Trinetra detects when you pause.',
    badgeClass: 'bg-navy-900 text-white border-teal-500',
    borderClass: 'border-teal-500 ring-2 ring-teal-500/30',
    icon: <Mic className="h-7 w-7 text-teal-600 animate-pulse" aria-hidden="true" />,
  },
  PROCESSING: {
    label: 'Processing',
    description: 'Understanding your request...',
    badgeClass: 'bg-softblue-100 text-navy-900 border-softblue-300',
    borderClass: 'border-softblue-300',
    icon: <Loader2 className="h-7 w-7 text-navy-800 animate-spin" aria-hidden="true" />,
  },
  EXECUTING: {
    label: 'Executing',
    description: 'Running your requested Trinetra action...',
    badgeClass: 'bg-navy-900 text-teal-300 border-teal-500',
    borderClass: 'border-teal-500',
    icon: <Loader2 className="h-7 w-7 text-teal-600 animate-spin" aria-hidden="true" />,
  },
  CONFIRMING: {
    label: 'Confirmation Required',
    description: 'Say Yes or No to confirm this action.',
    badgeClass: 'bg-teal-50 text-teal-800 border-teal-500',
    borderClass: 'border-teal-500',
    icon: <CheckCircle2 className="h-7 w-7 text-teal-600" aria-hidden="true" />,
  },
  ERROR: {
    label: 'Error',
    description: 'Voice input encountered an issue. Press Spacebar to retry or type below.',
    badgeClass: 'bg-red-50 text-red-800 border-red-300',
    borderClass: 'border-red-400',
    icon: <AlertTriangle className="h-7 w-7 text-red-600" aria-hidden="true" />,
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
      className={`rounded-2xl border-2 bg-white p-6 shadow-sm transition-colors ${cfg.borderClass}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <div className="flex h-14 w-14 items-center justify-center rounded-xl bg-surface border border-softblue-200">
            {cfg.icon}
          </div>
          <div>
            <div className="flex flex-wrap items-center gap-3">
              <span
                role="status"
                aria-live="polite"
                className={`inline-flex items-center rounded-full border px-4 py-1 text-base font-bold tracking-wide ${cfg.badgeClass}`}
              >
                {cfg.label}
              </span>
              <span className="text-sm text-navy-700">
                Mic: <strong className="text-navy-900 capitalize">{micPermission}</strong>
              </span>
            </div>
            <p className="mt-2 text-base text-navy-700">{cfg.description}</p>
          </div>
        </div>

        <div className="text-sm text-navy-700 bg-surface rounded-xl px-4 py-2 border border-softblue-200">
          Voice Output:{' '}
          <strong className="text-navy-900">
            {activeTtsMode === 'elevenlabs'
              ? 'ElevenLabs Neural'
              : 'Browser Speech Synthesis'}
          </strong>
        </div>
      </div>

      {pendingConfirmation && (
        <div
          role="alert"
          className="mt-5 rounded-xl border-2 border-teal-500 bg-teal-50 p-4"
        >
          <p className="text-sm font-bold uppercase tracking-wider text-teal-800">
            {pendingConfirmation.isSecurityConfirmation
              ? 'Security Confirmation (Voice Required)'
              : 'Confirmation Pending'}
          </p>
          <p className="mt-1 text-lg font-bold text-navy-900">{pendingConfirmation.actionLabel}</p>
          <p className="mt-1 text-base text-navy-800">{pendingConfirmation.prompt}</p>
        </div>
      )}

      {interimTranscript && (
        <div className="mt-5 rounded-xl border border-teal-400 bg-teal-50/70 p-4" aria-live="polite">
          <p className="text-sm font-semibold text-teal-800">Hearing now:</p>
          <p className="mt-1 text-xl font-semibold text-navy-900">“{interimTranscript}”</p>
        </div>
      )}

      {lastSpokenText && !errorMessage && (
        <div className="mt-5 rounded-xl border border-softblue-200 bg-surface p-4">
          <p className="text-sm font-semibold text-teal-700">Trinetra says:</p>
          <p className="mt-1 text-lg text-navy-900 leading-relaxed">{lastSpokenText}</p>
        </div>
      )}

      {errorMessage && (
        <div
          role="alert"
          aria-live="assertive"
          className="mt-5 rounded-xl border-2 border-red-300 bg-red-50 p-4 text-red-900"
        >
          <p className="font-bold text-base">Voice Notice</p>
          <p className="mt-1 text-base">{errorMessage}</p>
        </div>
      )}
    </section>
  );
};
