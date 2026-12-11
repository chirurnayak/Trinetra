import React from 'react';
import { Trash2 } from 'lucide-react';
import type { VoiceLogEntry } from '../types/voice';

interface VoiceLogPanelProps {
  logs: VoiceLogEntry[];
  onClear: () => void;
}

export const VoiceLogPanel: React.FC<VoiceLogPanelProps> = ({ logs, onClear }) => {
  return (
    <section
      aria-label="Conversation transcript log"
      className="rounded-2xl border border-navy-700 bg-navy-900 p-6 shadow-lg"
    >
      <div className="flex items-center justify-between gap-4 mb-4">
        <h2 className="text-xl font-bold text-white">Conversation Transcript</h2>
        {logs.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-navy-700 bg-navy-950 px-4 py-2 text-sm font-medium text-softblue-200 hover:text-white hover:border-softblue-300"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear Log
          </button>
        )}
      </div>

      {logs.length === 0 ? (
        <p className="text-base text-softblue-200">
          No conversation turns yet. Press <kbd className="rounded bg-navy-950 px-2 py-1 border border-navy-700 text-white">Spacebar</kbd> or select <strong>Start Trinetra Voice Assistant</strong> to begin.
        </p>
      ) : (
        <ul className="space-y-3 max-h-80 overflow-y-auto pr-1" aria-live="polite">
          {logs.map((entry) => {
            const isSystem = entry.speaker === 'system';
            const isUser = entry.speaker === 'user';
            return (
              <li
                key={entry.id}
                className={`rounded-xl p-3.5 border ${
                  isSystem
                    ? 'border-teal-500/40 bg-navy-950'
                    : isUser
                      ? 'border-softblue-300/40 bg-navy-800/80'
                      : 'border-navy-700 bg-navy-950/50'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-softblue-300">
                  <span>
                    {isSystem ? 'Trinetra' : isUser ? 'You' : 'Engine Status'}
                  </span>
                  <span>{entry.timestamp}</span>
                </div>
                <p className="mt-1 text-base text-white">{entry.text}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
