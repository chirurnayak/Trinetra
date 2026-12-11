import React, { useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Edit3,
  KeyRound,
  LogOut,
  Mic,
  Phone,
  ShieldAlert,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import type { AuthWorkflowSnapshot } from '../modules/authentication';
import type { MicPermissionState, VoiceState } from '../types/voice';

interface AuthStepPanelProps {
  authSnapshot: AuthWorkflowSnapshot;
  micPermission: MicPermissionState;
  voiceState: VoiceState;
  onStartNewUser: () => void;
  onStartExistingUser: () => void;
  onSubmitInput: (value: string) => void;
  onChangePhoneNumber: () => void;
  onSignOut: () => void;
  onBackToWelcome: () => void;
}

function getProfileStatusLabel(auth: AuthWorkflowSnapshot): string {
  if (auth.errorMessage) return 'Action Needed';
  if (auth.mode === 'authenticated') return 'Profile Active';
  if (auth.step === 'submitting') return 'Saving / Looking Up Profile';
  if (auth.mode === 'register') return 'Registering';
  if (auth.mode === 'login') return 'Looking Up Profile';
  return 'Ready';
}

export const AuthStepPanel: React.FC<AuthStepPanelProps> = ({
  authSnapshot,
  micPermission,
  voiceState,
  onStartNewUser,
  onStartExistingUser,
  onSubmitInput,
  onChangePhoneNumber,
  onSignOut,
  onBackToWelcome,
}) => {
  const [stepInput, setStepInput] = useState('');

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = stepInput.trim();
    if (!trimmed) return;
    setStepInput('');
    onSubmitInput(trimmed);
  };

  const isYesNoStep =
    authSnapshot.step === 'confirm_name' ||
    authSnapshot.step === 'confirm_phone' ||
    authSnapshot.step === 'offer_registration';

  const isTextEntryStep =
    authSnapshot.step === 'capture_name' || authSnapshot.step === 'capture_phone';

  const canChangePhone =
    Boolean(authSnapshot.phoneE164) &&
    authSnapshot.mode !== 'authenticated' &&
    authSnapshot.step === 'confirm_phone';

  return (
    <section
      aria-label="Voice registration and profile lookup workflow"
      className="rounded-2xl border border-softblue-200 bg-white p-6 shadow-sm space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-700">
            Voice Profile Onboarding (No OTP / No SMS)
          </p>
          <h2 className="text-2xl font-bold text-navy-900 mt-1">
            {authSnapshot.mode === 'welcome' && 'Welcome — Choose Account Mode'}
            {authSnapshot.mode === 'register' && 'New User Voice Registration'}
            {authSnapshot.mode === 'login' && 'Existing User Profile Lookup'}
            {authSnapshot.mode === 'authenticated' && 'Active Trinetra Profile'}
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {canChangePhone && (
            <button
              type="button"
              onClick={onChangePhoneNumber}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-600/40 bg-teal-50 px-4 py-2 text-sm font-semibold text-teal-800 hover:bg-teal-100"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              Change Phone Number
            </button>
          )}

          {authSnapshot.mode !== 'welcome' && authSnapshot.mode !== 'authenticated' && (
            <button
              type="button"
              onClick={onBackToWelcome}
              className="min-h-[44px] rounded-xl border border-softblue-200 bg-surface px-4 py-2 text-sm font-semibold text-navy-900 hover:border-teal-600"
            >
              Start Over
            </button>
          )}
        </div>
      </div>

      {/* Live Status Grid */}
      <div
        aria-label="Profile status diagnostics"
        className="grid gap-3 sm:grid-cols-3 rounded-xl border border-softblue-200 bg-surface p-4 text-sm"
      >
        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            Profile Status
          </p>
          <p className="font-bold text-navy-900">{getProfileStatusLabel(authSnapshot)}</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
            <Mic className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            Microphone Status
          </p>
          <p className="font-bold text-navy-900 capitalize">
            {micPermission} ({voiceState.toLowerCase()})
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-bold uppercase tracking-wider text-teal-700 flex items-center gap-1.5">
            <Phone className="h-3.5 w-3.5 text-teal-600" aria-hidden="true" />
            Entered Number
          </p>
          <p className="font-bold text-navy-900">{authSnapshot.phoneE164 || 'Not entered yet'}</p>
        </div>
      </div>

      <div
        role="note"
        className="rounded-xl border border-softblue-200 bg-surface p-3.5 text-xs text-navy-700 flex items-start gap-2"
      >
        <ShieldAlert className="h-4 w-4 shrink-0 text-teal-700 mt-0.5" aria-hidden="true" />
        <span>
          <strong>Convenience Profile Lookup:</strong> Trinetra registers your name and phone number
          directly in Firestore without SMS/OTP verification. Do not rely on this simplified mode as
          cryptographic identity verification.
        </span>
      </div>

      {authSnapshot.statusMessage && !authSnapshot.errorMessage && (
        <div className="rounded-xl border border-teal-500/40 bg-teal-50 px-4 py-3 text-base text-teal-900 flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 shrink-0 text-teal-700" aria-hidden="true" />
          <span>{authSnapshot.statusMessage}</span>
        </div>
      )}

      {authSnapshot.errorMessage && (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-300 bg-red-50 p-4 text-red-900 flex items-start gap-2.5"
        >
          <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-600" aria-hidden="true" />
          <div>
            <p className="font-bold text-base text-red-950">Profile Notice</p>
            <p className="text-base mt-0.5">{authSnapshot.errorMessage}</p>
          </div>
        </div>
      )}

      {authSnapshot.mode !== 'welcome' && authSnapshot.mode !== 'authenticated' && (
        <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-softblue-200 bg-surface p-4 text-base">
          {authSnapshot.mode === 'register' && (
            <div>
              <span className="text-sm text-navy-700">Full Name:</span>{' '}
              <strong className="text-navy-900">{authSnapshot.fullName || 'Pending'}</strong>
            </div>
          )}
          <div>
            <span className="text-sm text-navy-700">Mobile Number:</span>{' '}
            <strong className="text-navy-900">{authSnapshot.phoneE164 || 'Pending'}</strong>
          </div>
        </div>
      )}

      {authSnapshot.step === 'choose_user_type' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onStartNewUser}
            className="flex min-h-[64px] items-center justify-center gap-3 rounded-xl bg-navy-900 px-6 py-4 text-lg font-bold text-white hover:bg-navy-800 transition-colors"
          >
            <UserPlus className="h-6 w-6 text-teal-400" aria-hidden="true" />
            New User (Register)
          </button>

          <button
            type="button"
            onClick={onStartExistingUser}
            className="flex min-h-[64px] items-center justify-center gap-3 rounded-xl border-2 border-navy-900/20 bg-surface px-6 py-4 text-lg font-bold text-navy-900 hover:border-teal-600 hover:bg-teal-50 transition-colors"
          >
            <UserCheck className="h-6 w-6 text-teal-700" aria-hidden="true" />
            Existing User (Log In)
          </button>
        </div>
      )}

      {isYesNoStep && (
        <div className="flex flex-wrap gap-4">
          <button
            type="button"
            disabled={authSnapshot.isSubmitting}
            onClick={() => onSubmitInput('Yes')}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-lg font-bold text-white hover:bg-teal-700 disabled:opacity-50 transition-colors"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {authSnapshot.isSubmitting ? 'Saving...' : 'Yes, Confirm'}
          </button>
          <button
            type="button"
            disabled={authSnapshot.isSubmitting}
            onClick={() => onSubmitInput('No')}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-red-300 bg-red-50 px-6 py-3 text-lg font-bold text-red-800 hover:bg-red-100 disabled:opacity-50 transition-colors"
          >
            No, Repeat
          </button>
        </div>
      )}

      {isTextEntryStep && (
        <form onSubmit={handleFormSubmit} className="space-y-2">
          <label htmlFor="auth-step-input" className="block text-base font-semibold text-navy-900">
            {authSnapshot.step === 'capture_name' && 'Accessible Entry: Full Name'}
            {authSnapshot.step === 'capture_phone' && 'Accessible Entry: Mobile Number'}
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="auth-step-input"
              type={authSnapshot.step === 'capture_phone' ? 'tel' : 'text'}
              inputMode={authSnapshot.step === 'capture_phone' ? 'numeric' : 'text'}
              value={stepInput}
              onChange={(e) => setStepInput(e.target.value)}
              placeholder={
                authSnapshot.step === 'capture_phone'
                  ? 'e.g. 9876543210 or +919876543210'
                  : 'Speak or type your full name'
              }
              className="min-h-[52px] flex-1 rounded-xl border-2 border-softblue-200 bg-surface px-4 py-3 text-lg text-navy-900 placeholder:text-navy-600/60 focus:border-teal-600 focus:bg-white"
            />
            <button
              type="submit"
              disabled={authSnapshot.isSubmitting}
              className="min-h-[52px] rounded-xl bg-navy-900 px-6 py-3 text-base font-bold text-white hover:bg-navy-800 disabled:opacity-50 transition-colors"
            >
              {authSnapshot.isSubmitting ? 'Processing...' : 'Submit'}
            </button>
          </div>
        </form>
      )}

      {authSnapshot.mode === 'authenticated' && authSnapshot.userProfile && (
        <div className="space-y-4">
          <div className="rounded-xl border border-teal-500/40 bg-surface p-5 space-y-2">
            <p className="text-lg font-bold text-navy-900">
              {authSnapshot.userProfile.full_name}
            </p>
            <p className="text-base text-navy-800">
              Mobile Number: <strong className="text-navy-900">{authSnapshot.userProfile.phone_number}</strong>
            </p>
            <p className="text-sm text-navy-700">
              User ID: {authSnapshot.userProfile.user_id}
            </p>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-navy-700">Opening your Trinetra dashboard...</p>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border border-red-300 bg-red-50 px-5 py-2.5 text-base font-bold text-red-800 hover:bg-red-100"
            >
              <LogOut className="h-5 w-5" aria-hidden="true" />
              Sign Out
            </button>
          </div>
        </div>
      )}
    </section>
  );
};
