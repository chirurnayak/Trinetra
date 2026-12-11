import React from 'react';
import { Link } from 'react-router-dom';
import { Activity, Eye, Home, LogOut } from 'lucide-react';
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
    <header className="border-b border-softblue-200 bg-white shadow-sm">
      <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-5 py-4">
        <div className="flex items-center gap-3">
          <Link
            to="/"
            className="flex h-12 w-12 items-center justify-center rounded-xl bg-navy-900 text-teal-400 shadow-sm hover:bg-navy-800"
            aria-label="Trinetra Landing Page"
          >
            <Eye className="h-7 w-7" aria-hidden="true" />
          </Link>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-navy-900">TRINETRA</h1>
            <p className="text-sm font-medium text-navy-700">
              {userName
                ? `Signed in as ${userName}`
                : 'Voice-First Healthcare & Visual Assistance Companion'}
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <Link
            to="/"
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-softblue-200 bg-surface px-4 py-2 text-sm font-semibold text-navy-900 hover:border-teal-600"
          >
            <Home className="h-4 w-4 text-teal-700" aria-hidden="true" />
            Home
          </Link>

          <div
            className={`inline-flex items-center gap-2 rounded-full border px-4 py-2 text-sm font-semibold ${
              backendHealth
                ? 'border-teal-500/40 bg-teal-50 text-teal-800'
                : 'border-red-300 bg-red-50 text-red-800'
            }`}
          >
            <Activity className="h-4 w-4" aria-hidden="true" />
            {backendHealth ? 'Backend Connected' : backendError ?? 'Checking Backend...'}
          </div>

          {onSignOut && (
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-4 py-2 text-sm font-bold text-red-800 hover:bg-red-100"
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
