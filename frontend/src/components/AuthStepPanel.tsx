import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Cloud,
  Edit3,
  KeyRound,
  LogOut,
  Mic,
  Phone,
  RefreshCw,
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
  backendFirebaseReady: boolean | null;
  onStartNewUser: () => void;
  onStartExistingUser: () => void;
  onSubmitInput: (value: string) => void;
  onRetryOtp: () => void;
  onResendOtp: () => void;
  onChangePhoneNumber: () => void;
  onSignOut: () => void;
  onBackToWelcome: () => void;
  onCleanupRecaptcha?: () => void;
}

function formatSeconds(msRemaining: number): string {
  const totalSec = Math.max(0, Math.ceil(msRemaining / 1000));
  const min = Math.floor(totalSec / 60);
  const sec = totalSec % 60;
  return `${min}:${sec.toString().padStart(2, '0')}`;
}

function getAuthStatusLabel(auth: AuthWorkflowSnapshot): string {
  if (auth.errorCode === 'auth/billing-not-enabled') return 'SMS Blocked (Billing Disabled)';
  if (auth.errorCode && !auth.errorRetryable) return `Blocked (${auth.errorCode})`;
  if (auth.mode === 'authenticated') return 'Authenticated';
  if (auth.step === 'sending_otp') return 'Requesting OTP';
  if (auth.step === 'capture_otp') return 'Awaiting OTP';
  if (auth.step === 'submitting') return 'Saving Profile';
  if (auth.mode === 'register') return 'Registering';
  if (auth.mode === 'login') return 'Logging In';
  return 'Ready';
}

function getOtpStatusLabel(auth: AuthWorkflowSnapshot, nowMs: number): string {
  if (auth.otpStatus.verified) return 'Verified';
  if (auth.otpStatus.blockedReason) return `Unavailable (${auth.otpStatus.blockedReason})`;
  if (auth.step === 'sending_otp') return 'Sending via Firebase...';
  if (auth.otpStatus.sent) {
    if (auth.otpStatus.expiresAtMs && nowMs > auth.otpStatus.expiresAtMs) {
      return 'Expired — Resend Required';
    }
    return `Sent (${auth.otpStatus.attemptsRemaining}/${auth.otpStatus.maxAttempts} attempts left)`;
  }
  return 'Not Sent';
}

export const AuthStepPanel: React.FC<AuthStepPanelProps> = ({
  authSnapshot,
  micPermission,
  voiceState,
  backendFirebaseReady,
  onStartNewUser,
  onStartExistingUser,
  onSubmitInput,
  onRetryOtp,
  onResendOtp,
  onChangePhoneNumber,
  onSignOut,
  onBackToWelcome,
  onCleanupRecaptcha,
}) => {
  const [stepInput, setStepInput] = useState('');
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    return () => {
      onCleanupRecaptcha?.();
    };
  }, [onCleanupRecaptcha]);

  useEffect(() => {
    setStepInput('');
  }, [authSnapshot.step]);

  useEffect(() => {
    if (authSnapshot.step !== 'capture_otp') return;
    const timer = setInterval(() => setNowMs(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [authSnapshot.step]);

  const handleFormSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = stepInput.trim();
    if (!trimmed) return;
    setStepInput('');
    onSubmitInput(trimmed);
  };

  const otpExpiresIn = authSnapshot.otpStatus.expiresAtMs
    ? authSnapshot.otpStatus.expiresAtMs - nowMs
    : 0;
  const resendWaitMs = authSnapshot.otpStatus.resendAvailableAtMs
    ? authSnapshot.otpStatus.resendAvailableAtMs - nowMs
    : 0;

  const isYesNoStep =
    authSnapshot.step === 'confirm_name' ||
    authSnapshot.step === 'confirm_phone' ||
    authSnapshot.step === 'ask_emergency_contact' ||
    authSnapshot.step === 'confirm_emergency_contact';

  const isTextEntryStep =
    authSnapshot.step === 'capture_name' ||
    authSnapshot.step === 'capture_phone' ||
    authSnapshot.step === 'capture_otp' ||
    authSnapshot.step === 'capture_emergency_name' ||
    authSnapshot.step === 'capture_emergency_phone';

  const canChangePhone =
    Boolean(authSnapshot.phoneE164) &&
    authSnapshot.mode !== 'authenticated' &&
    (authSnapshot.step === 'confirm_phone' ||
      authSnapshot.step === 'capture_otp' ||
      Boolean(authSnapshot.errorCode));

  const showRetryOtp =
    Boolean(authSnapshot.errorMessage) &&
    authSnapshot.errorRetryable &&
    Boolean(authSnapshot.phoneE164) &&
    authSnapshot.step === 'confirm_phone';

  const firebaseConnLabel = authSnapshot.firebaseConnection.configured
    ? `Client Ready${authSnapshot.firebaseConnection.projectId ? ` (${authSnapshot.firebaseConnection.projectId})` : ''}`
    : 'Client Keys Missing';

  return (
    <section
      aria-label="Voice registration and login workflow"
      className="rounded-2xl border-2 border-navy-700 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      {/* Invisible Firebase reCAPTCHA container */}
      <div id="recaptcha-container" />

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
            Phase 2 · Voice Authentication &amp; OTP
          </p>
          <h2 className="text-2xl font-bold text-white mt-1">
            {authSnapshot.mode === 'welcome' && 'Welcome — Choose Account Mode'}
            {authSnapshot.mode === 'register' && 'New User Voice Registration'}
            {authSnapshot.mode === 'login' && 'Existing User OTP Login'}
            {authSnapshot.mode === 'authenticated' && 'Verified Trinetra Session'}
          </h2>
        </div>

        <div className="flex flex-wrap gap-2">
          {canChangePhone && (
            <button
              type="button"
              onClick={onChangePhoneNumber}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-xl border border-teal-400/60 bg-navy-950 px-4 py-2 text-sm font-semibold text-teal-300 hover:bg-navy-800"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              Change Phone Number
            </button>
          )}

          {authSnapshot.mode !== 'welcome' && authSnapshot.mode !== 'authenticated' && (
            <button
              type="button"
              onClick={onBackToWelcome}
              className="min-h-[44px] rounded-xl border border-navy-700 bg-navy-950 px-4 py-2 text-sm font-semibold text-softblue-200 hover:border-softblue-300 hover:text-white"
            >
              Start Over
            </button>
          )}
        </div>
      </div>

      {/* Live Diagnostics Status Grid */}
      <div
        aria-label="Authentication diagnostics"
        className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4 rounded-xl border border-navy-800 bg-navy-950 p-4 text-sm"
      >
        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-softblue-300 flex items-center gap-1.5">
            <KeyRound className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            Auth Status
          </p>
          <p className="font-bold text-white">{getAuthStatusLabel(authSnapshot)}</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-softblue-300 flex items-center gap-1.5">
            <Mic className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            Microphone Status
          </p>
          <p className="font-bold text-white capitalize">
            {micPermission} ({voiceState.toLowerCase()})
          </p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-softblue-300 flex items-center gap-1.5">
            <Phone className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            OTP Status
          </p>
          <p className="font-bold text-white">{getOtpStatusLabel(authSnapshot, nowMs)}</p>
        </div>

        <div className="space-y-1">
          <p className="text-xs font-semibold uppercase tracking-wider text-softblue-300 flex items-center gap-1.5">
            <Cloud className="h-3.5 w-3.5 text-teal-400" aria-hidden="true" />
            Firebase Connection
          </p>
          <p className="font-bold text-white">
            {firebaseConnLabel}
            {backendFirebaseReady !== null &&
              ` · Server ${backendFirebaseReady ? 'Ready' : 'Unconfigured'}`}
          </p>
        </div>
      </div>

      {(!authSnapshot.firebaseWebConfigured || backendFirebaseReady === false) && (
        <div
          role="note"
          className="rounded-xl border border-softblue-300/40 bg-navy-950 p-4 text-sm text-softblue-100 space-y-1"
        >
          <p className="font-bold text-softblue-300 flex items-center gap-2">
            <ShieldAlert className="h-4 w-4" aria-hidden="true" />
            Firebase Configuration Notice
          </p>
          <p>
            {!authSnapshot.firebaseWebConfigured && (
              <>
                Add <code className="text-teal-400">VITE_FIREBASE_*</code> keys in{' '}
                <code>frontend/.env</code> for Firebase Client Phone Auth.{' '}
              </>
            )}
            {backendFirebaseReady === false && (
              <>
                Set <code className="text-teal-400">FIREBASE_CREDENTIALS_PATH</code> (or{' '}
                <code className="text-teal-400">FIREBASE_PROJECT_ID</code>) in{' '}
                <code>backend/.env</code> for server-side ID token verification and Firestore persistence.
              </>
            )}
          </p>
        </div>
      )}

      {authSnapshot.statusMessage && !authSnapshot.errorMessage && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 px-4 py-3 text-base text-teal-300 flex items-center gap-2">
          <CheckCircle2 className="h-5 w-5 shrink-0" aria-hidden="true" />
          <span>{authSnapshot.statusMessage}</span>
        </div>
      )}

      {/* Detailed Error Interface */}
      {authSnapshot.errorMessage && (
        <div
          role="alert"
          className="rounded-xl border-2 border-red-400 bg-red-950/80 p-4 text-red-100 space-y-3"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="h-5 w-5 shrink-0 mt-0.5 text-red-300" aria-hidden="true" />
            <div className="space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <p className="font-bold text-base text-white">Authentication Issue</p>
                {authSnapshot.errorCode && (
                  <code className="rounded bg-navy-950 px-2 py-0.5 text-xs text-red-200 border border-red-400/50">
                    {authSnapshot.errorCode}
                  </code>
                )}
              </div>
              <p className="text-base">{authSnapshot.errorMessage}</p>
            </div>
          </div>

          <div className="flex flex-wrap gap-3">
            {showRetryOtp && (
              <button
                type="button"
                disabled={authSnapshot.isOtpProcessing}
                onClick={onRetryOtp}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg bg-teal-600 px-4 py-2 text-sm font-bold text-white hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <RefreshCw className="h-4 w-4" aria-hidden="true" />
                {authSnapshot.isOtpProcessing ? 'Sending OTP...' : 'Retry OTP'}
              </button>
            )}
            {canChangePhone && (
              <button
                type="button"
                onClick={onChangePhoneNumber}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-white/60 bg-navy-950 px-4 py-2 text-sm font-bold text-white hover:bg-navy-800"
              >
                <Edit3 className="h-4 w-4" aria-hidden="true" />
                Change Phone Number
              </button>
            )}
          </div>
        </div>
      )}

      {/* Progress summary */}
      {authSnapshot.mode !== 'welcome' && authSnapshot.mode !== 'authenticated' && (
        <div className="grid gap-3 sm:grid-cols-2 rounded-xl border border-navy-800 bg-navy-950/70 p-4 text-base">
          {authSnapshot.mode === 'register' && (
            <div>
              <span className="text-sm text-softblue-300">Full Name:</span>{' '}
              <strong className="text-white">{authSnapshot.fullName || 'Pending'}</strong>
            </div>
          )}
          <div>
            <span className="text-sm text-softblue-300">Mobile Number:</span>{' '}
            <strong className="text-white">{authSnapshot.phoneE164 || 'Pending'}</strong>
          </div>
        </div>
      )}

      {/* Step 0: Choose New or Existing User */}
      {authSnapshot.step === 'choose_user_type' && (
        <div className="grid gap-4 sm:grid-cols-2">
          <button
            type="button"
            onClick={onStartNewUser}
            className="flex min-h-[64px] items-center justify-center gap-3 rounded-xl bg-teal-600 px-6 py-4 text-lg font-bold text-white hover:bg-teal-500 transition-colors"
          >
            <UserPlus className="h-6 w-6" aria-hidden="true" />
            New User (Register)
          </button>

          <button
            type="button"
            onClick={onStartExistingUser}
            className="flex min-h-[64px] items-center justify-center gap-3 rounded-xl border-2 border-softblue-300/60 bg-navy-950 px-6 py-4 text-lg font-bold text-white hover:bg-navy-800 transition-colors"
          >
            <UserCheck className="h-6 w-6" aria-hidden="true" />
            Existing User (Log In)
          </button>
        </div>
      )}

      {/* Accessible Yes / No buttons for confirmation steps */}
      {isYesNoStep && !(authSnapshot.step === 'confirm_phone' && !authSnapshot.errorRetryable && authSnapshot.otpStatus.blockedReason) && (
        <div className="flex flex-wrap gap-4">
          <button
            type="button"
            disabled={authSnapshot.isOtpProcessing}
            onClick={() => onSubmitInput('Yes')}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-lg font-bold text-white hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            <CheckCircle2 className="h-5 w-5" aria-hidden="true" />
            {authSnapshot.isOtpProcessing
              ? 'Sending OTP...'
              : authSnapshot.step === 'confirm_phone'
                ? 'Yes, Send OTP'
                : 'Yes, Confirm'}
          </button>
          <button
            type="button"
            disabled={authSnapshot.isOtpProcessing}
            onClick={() => onSubmitInput('No')}
            className="flex min-h-[56px] flex-1 items-center justify-center gap-2 rounded-xl border-2 border-red-400/70 bg-navy-950 px-6 py-3 text-lg font-bold text-red-100 hover:bg-red-950/60 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
          >
            No, Repeat
          </button>
        </div>
      )}

      {/* OTP status + Resend control */}
      {authSnapshot.step === 'capture_otp' && (
        <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3 text-sm text-softblue-100">
            <span className="inline-flex items-center gap-1.5">
              <Phone className="h-4 w-4 text-teal-400" aria-hidden="true" />
              Sent to <strong className="text-white">{authSnapshot.otpStatus.phoneE164}</strong>
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Clock className="h-4 w-4 text-teal-400" aria-hidden="true" />
              Expires in <strong className="text-white">{formatSeconds(otpExpiresIn)}</strong>
            </span>
            <span>
              Attempts left:{' '}
              <strong className="text-white">
                {authSnapshot.otpStatus.attemptsRemaining}/{authSnapshot.otpStatus.maxAttempts}
              </strong>
            </span>
          </div>

          <div className="flex flex-wrap gap-3">
            <button
              type="button"
              onClick={onResendOtp}
              disabled={resendWaitMs > 0 || authSnapshot.isOtpProcessing}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-teal-400/60 bg-navy-900 px-4 py-2 text-sm font-semibold text-teal-300 hover:bg-navy-800 disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <RefreshCw className="h-4 w-4" aria-hidden="true" />
              {authSnapshot.isOtpProcessing
                ? 'Sending OTP...'
                : resendWaitMs > 0
                  ? `Resend OTP in ${Math.ceil(resendWaitMs / 1000)}s`
                  : 'Resend OTP'}
            </button>
            <button
              type="button"
              onClick={onChangePhoneNumber}
              className="inline-flex min-h-[44px] items-center gap-2 rounded-lg border border-navy-700 bg-navy-900 px-4 py-2 text-sm font-semibold text-softblue-200 hover:text-white"
            >
              <Edit3 className="h-4 w-4" aria-hidden="true" />
              Change Phone Number
            </button>
          </div>
        </div>
      )}

      {/* Accessible direct input for current step */}
      {isTextEntryStep && (
        <form onSubmit={handleFormSubmit} className="space-y-2">
          <label htmlFor="auth-step-input" className="block text-base font-semibold text-softblue-100">
            {authSnapshot.step === 'capture_name' && 'Accessible Entry: Full Name'}
            {authSnapshot.step === 'capture_phone' && 'Accessible Entry: Mobile Number'}
            {authSnapshot.step === 'capture_otp' && 'Accessible Entry: 6-Digit OTP Code'}
            {authSnapshot.step === 'capture_emergency_name' && 'Accessible Entry: Emergency Contact Name'}
            {authSnapshot.step === 'capture_emergency_phone' && 'Accessible Entry: Emergency Contact Number'}
          </label>
          <div className="flex flex-col sm:flex-row gap-3">
            <input
              id="auth-step-input"
              type={authSnapshot.step === 'capture_phone' || authSnapshot.step === 'capture_emergency_phone' ? 'tel' : 'text'}
              inputMode={
                authSnapshot.step === 'capture_otp' ||
                authSnapshot.step === 'capture_phone' ||
                authSnapshot.step === 'capture_emergency_phone'
                  ? 'numeric'
                  : 'text'
              }
              value={stepInput}
              onChange={(e) => setStepInput(e.target.value)}
              placeholder={
                authSnapshot.step === 'capture_otp'
                  ? 'Enter 6-digit OTP'
                  : authSnapshot.step === 'capture_phone' || authSnapshot.step === 'capture_emergency_phone'
                    ? 'e.g. 9876543210 or +919876543210'
                    : 'Type your response'
              }
              className="min-h-[52px] flex-1 rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-3 text-lg text-white placeholder:text-softblue-300/60 focus:border-teal-400"
            />
            <button
              type="submit"
              disabled={authSnapshot.isOtpProcessing}
              className="min-h-[52px] rounded-xl bg-teal-600 px-6 py-3 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {authSnapshot.isOtpProcessing ? 'Processing...' : 'Submit'}
            </button>
          </div>
        </form>
      )}

      {/* Authenticated Profile View */}
      {authSnapshot.mode === 'authenticated' && authSnapshot.userProfile && (
        <div className="space-y-4">
          <div className="rounded-xl border border-teal-500/50 bg-navy-950 p-5 space-y-2">
            <p className="text-lg font-bold text-white">
              {authSnapshot.userProfile.full_name}
            </p>
            <p className="text-base text-softblue-100">
              Verified Mobile: <strong className="text-white">{authSnapshot.userProfile.phone_number}</strong>
            </p>
            <p className="text-sm text-softblue-300">
              User ID: {authSnapshot.userProfile.user_id}
            </p>
            <p className="text-sm text-softblue-300">
              Registered: {new Date(authSnapshot.userProfile.registration_timestamp).toLocaleString()}
            </p>
            {authSnapshot.userProfile.emergency_contacts.length > 0 && (
              <p className="text-base text-teal-300 pt-1">
                Emergency Contact: {authSnapshot.userProfile.emergency_contacts[0].name} (
                {authSnapshot.userProfile.emergency_contacts[0].phone_number})
              </p>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-softblue-200">
              Authenticated via Firebase Phone OTP. Opening dashboard...
            </p>
            <button
              type="button"
              onClick={onSignOut}
              className="inline-flex min-h-[48px] items-center gap-2 rounded-xl border-2 border-red-400/70 bg-navy-950 px-5 py-2.5 text-base font-bold text-red-100 hover:bg-red-950/70"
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
