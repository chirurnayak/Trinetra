import React from 'react';
import { Activity, Eye, LogOut } from 'lucide-react';
import type { BackendHealthResponse } from '../services/apiClient';

interface AppHeaderProps {
  backendHealth: BackendHealthResponse | null;
  backendError: string | null;
  userName?: string;
  onSignOut?: () => void;
}

export const AppHeader: React.FC<AppHeaderProps> = ({
  backendHealth,
  backendError,
  userName,
  onSignOut,
}) => {
  return (
    <header className="border-b border-navy-800 bg-navy-900/90">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-4 px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-teal-600 text-white shadow-md">
            <Eye className="h-7 w-7" aria-hidden="true" />
          </div>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-white">TRINETRA</h1>
            <p className="text-sm text-softblue-200">
              {userName
                ? `Signed in as ${userName}`
                : 'Voice-First Healthcare & Visual Assistance Companion'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <div
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${
              backendHealth
                ? 'border-teal-500/60 bg-navy-950 text-teal-400'
                : 'border-red-400/70 bg-red-950/60 text-red-200'
            }`}
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            {backendHealth ? 'Backend Connected' : backendError ?? 'Checking Backend...'}
          </div>

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-red-400/60 bg-navy-950 px-4 py-2 text-sm font-bold text-red-100 hover:bg-red-950/70"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              Sign Out
            </button>
          )}
        </div>
      </div>
    </header>
  );
};
