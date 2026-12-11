import React, { useState } from 'react';
import { Mic, MicOff, RotateCcw, Send, VolumeX, Play } from 'lucide-react';
import type { MicPermissionState, VoiceState } from '../types/voice';

interface AccessibleCommandBarProps {
  state: VoiceState;
  audioUnlocked: boolean;
  micPermission: MicPermissionState;
  speechRecognitionSupported: boolean;
  quickPhrases?: string[];
  onStartSession: () => void;
  onListenNow: () => void;
  onStopListening: () => void;
  onInterruptSpeech: () => void;
  onRepeatPrompt: () => void;
  onRequestMic: () => void;
  onSubmitText: (text: string) => void;
}

const DEFAULT_QUICK_PHRASES = ['New user', 'Existing user', 'Yes', 'No', 'Emergency', 'Help'];

export const AccessibleCommandBar: React.FC<AccessibleCommandBarProps> = ({
  state,
  audioUnlocked,
  micPermission,
  speechRecognitionSupported,
  quickPhrases = DEFAULT_QUICK_PHRASES,
  onStartSession,
  onListenNow,
  onStopListening,
  onInterruptSpeech,
  onRepeatPrompt,
  onRequestMic,
  onSubmitText,
}) => {
  const [textInput, setTextInput] = useState('');

  const handleSubmit = (event: React.FormEvent) => {
    event.preventDefault();
    const trimmed = textInput.trim();
    if (!trimmed) return;
    setTextInput('');
    onSubmitText(trimmed);
  };

  return (
    <section
      aria-label="Voice and accessible keyboard controls"
      className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap gap-3">
        {!audioUnlocked ? (
          <button
            type="button"
            onClick={onStartSession}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-3 rounded-xl bg-navy-900 px-6 py-4 text-lg font-bold text-white hover:bg-navy-800 transition-colors"
          >
            <Play className="h-6 w-6 text-teal-400" aria-hidden="true" />
            Start Trinetra Voice Assistant (or Press Spacebar)
          </button>
        ) : state === 'LISTENING' ? (
          <button
            type="button"
            onClick={onStopListening}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-3 rounded-xl bg-red-600 px-6 py-4 text-lg font-bold text-white hover:bg-red-700 transition-colors"
          >
            <MicOff className="h-6 w-6" aria-hidden="true" />
            Finish Speaking (Spacebar)
          </button>
        ) : state === 'SPEAKING' ? (
          <button
            type="button"
            onClick={onInterruptSpeech}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-3 rounded-xl bg-navy-900 border-2 border-teal-500 px-6 py-4 text-lg font-bold text-white hover:bg-navy-800 transition-colors"
          >
            <VolumeX className="h-6 w-6 text-teal-400" aria-hidden="true" />
            Stop Speaking &amp; Listen (Spacebar)
          </button>
        ) : (
          <button
            type="button"
            onClick={onListenNow}
            disabled={!speechRecognitionSupported}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-3 rounded-xl bg-teal-600 px-6 py-4 text-lg font-bold text-white hover:bg-teal-700 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <Mic className="h-6 w-6" aria-hidden="true" />
            Speak Command (Spacebar)
          </button>
        )}

        <button
          type="button"
          onClick={onRepeatPrompt}
          className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 border-softblue-200 bg-surface px-5 py-4 text-base font-semibold text-navy-900 hover:border-teal-600 transition-colors"
        >
          <RotateCcw className="h-5 w-5 text-teal-700" aria-hidden="true" />
          Repeat Prompt
        </button>

        {micPermission !== 'granted' && speechRecognitionSupported && (
          <button
            type="button"
            onClick={onRequestMic}
            className="flex min-h-[56px] items-center justify-center gap-2 rounded-xl border-2 border-teal-600 bg-teal-50 px-5 py-4 text-base font-bold text-teal-800 hover:bg-teal-100 transition-colors"
          >
            <Mic className="h-5 w-5" aria-hidden="true" />
            Allow Microphone
          </button>
        )}
      </div>

      {!speechRecognitionSupported && (
        <p className="rounded-xl border border-softblue-200 bg-surface p-4 text-base text-navy-800">
          Browser speech recognition is unavailable here. Use the accessible command input below, or open Trinetra in Chrome or Edge for full voice input.
        </p>
      )}

      <form onSubmit={handleSubmit} className="space-y-2">
        <label htmlFor="accessible-command-input" className="block text-base font-semibold text-navy-900">
          Accessible Text Fallback (for screen readers, keyboard users, or unsupported browsers)
        </label>
        <div className="flex flex-col sm:flex-row gap-3">
          <input
            id="accessible-command-input"
            type="text"
            value={textInput}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder='Try typing "New user", "Yes", "Help", or "Emergency"'
            className="min-h-[52px] flex-1 rounded-xl border-2 border-softblue-200 bg-surface px-4 py-3 text-lg text-navy-900 placeholder:text-navy-600/60 focus:border-teal-600 focus:bg-white"
          />
          <button
            type="submit"
            className="flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-navy-900 px-6 py-3 text-base font-bold text-white hover:bg-navy-800 transition-colors"
          >
            <Send className="h-5 w-5 text-teal-400" aria-hidden="true" />
            Send Command
          </button>
        </div>
      </form>

      <div className="flex flex-wrap items-center gap-2 pt-1">
        <span className="text-sm font-semibold text-navy-700">Quick voice test phrases:</span>
        {quickPhrases.map((phrase) => (
          <button
            key={phrase}
            type="button"
            onClick={() => onSubmitText(phrase)}
            className="min-h-[44px] rounded-lg border border-softblue-200 bg-surface px-4 py-2 text-sm font-semibold text-navy-900 hover:border-teal-600 hover:bg-teal-50 transition-colors"
          >
            “{phrase}”
          </button>
        ))}
      </div>
    </section>
  );
};
