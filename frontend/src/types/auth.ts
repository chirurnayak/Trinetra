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
  session_token?: string | null;
}

export type AuthFlowMode = 'welcome' | 'register' | 'login' | 'authenticated';

export type AuthStep =
  | 'choose_user_type'
  | 'capture_name'
  | 'confirm_name'
  | 'capture_phone'
  | 'confirm_phone'
  | 'offer_registration'
  | 'submitting'
  | 'completed';
