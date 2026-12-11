export interface EmergencyContact {
  name: string;
  phone_number: string;
  relationship?: string;
}

export interface UserPreferences {
  speech_rate: number;
  prefer_elevenlabs: boolean;
  high_contrast: boolean;
}

export interface UserProfile {
  user_id: string;
  full_name: string;
  phone_number: string;
  registration_timestamp: string;
  last_login_at?: string | null;
  emergency_contacts: EmergencyContact[];
  preferences?: UserPreferences;
  auth_provider: string;
}

export type AuthFlowMode = 'welcome' | 'register' | 'login' | 'authenticated';

export type AuthStep =
  | 'choose_user_type'
  | 'capture_name'
  | 'confirm_name'
  | 'capture_phone'
  | 'confirm_phone'
  | 'sending_otp'
  | 'capture_otp'
  | 'ask_emergency_contact'
  | 'capture_emergency_name'
  | 'capture_emergency_phone'
  | 'confirm_emergency_contact'
  | 'submitting'
  | 'completed';

export interface OtpSessionStatus {
  sent: boolean;
  verified: boolean;
  phoneE164: string;
  attemptsRemaining: number;
  maxAttempts: number;
  expiresAtMs: number | null;
  resendAvailableAtMs: number | null;
  blockedReason: string | null;
}

export interface FirebaseConnectionStatus {
  configured: boolean;
  initialized: boolean;
  projectId: string;
  authDomain: string;
}
