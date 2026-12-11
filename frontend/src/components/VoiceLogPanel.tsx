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
      className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm"
    >
      <div className="flex items-center justify-between gap-4 mb-4">
        <h2 className="text-xl font-bold text-navy-900">Conversation Transcript</h2>
        {logs.length > 0 && (
          <button
            type="button"
            onClick={onClear}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-softblue-200 bg-surface px-4 py-2 text-sm font-medium text-navy-800 hover:border-teal-600"
          >
            <Trash2 className="h-4 w-4" aria-hidden="true" />
            Clear Log
          </button>
        )}
      </div>

      {logs.length === 0 ? (
        <p className="text-base text-navy-700">
          No conversation turns yet. Press <kbd className="rounded bg-surface px-2 py-1 border border-softblue-200 text-navy-900">Spacebar</kbd> or select <strong>Start Trinetra Voice Assistant</strong> to begin.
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
                    ? 'border-teal-500/30 bg-teal-50/50'
                    : isUser
                      ? 'border-softblue-200 bg-surface'
                      : 'border-softblue-200 bg-white'
                }`}
              >
                <div className="flex items-center justify-between text-xs font-bold uppercase tracking-wider text-teal-700">
                  <span>
                    {isSystem ? 'Trinetra' : isUser ? 'You' : 'Engine Status'}
                  </span>
                  <span className="text-navy-600">{entry.timestamp}</span>
                </div>
                <p className="mt-1 text-base text-navy-900">{entry.text}</p>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
};
