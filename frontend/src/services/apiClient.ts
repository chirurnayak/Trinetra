import type { EmergencyContact, UserProfile } from '../types/auth';
import type {
  ObjectDetectionResponse,
  ObstacleDetectionResponse,
  OcrResponse,
  VisionCapabilitiesResponse,
} from '../types/vision';

const DEFAULT_API_BASE = '/api/v1';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return configured && configured.trim() ? configured.trim().replace(/\/$/, '') : DEFAULT_API_BASE;
}

export interface BackendHealthResponse {
  status: string;
  service: string;
  version: string;
  environment: string;
  timestamp: string;
  integrations: {
    elevenlabs_tts: boolean;
    gemini_ai: boolean;
    firebase: boolean;
  };
}

export interface BackendVoiceCapabilitiesResponse {
  elevenlabs_configured: boolean;
  gemini_configured: boolean;
  recommended_tts_mode: 'elevenlabs' | 'browser_speech_synthesis';
  supported_intents: string[];
}

export interface BackendIntentResponse {
  intent: string;
  confidence: number;
  entities: Record<string, string>;
  source: 'gemini' | 'rule_based';
  needs_confirmation: boolean;
  normalized_text: string;
}

export async function fetchBackendHealth(): Promise<BackendHealthResponse> {
  const response = await fetch(`${getApiBaseUrl()}/health`);
  if (!response.ok) {
    throw new Error(`Health check failed with status ${response.status}`);
  }
  return response.json() as Promise<BackendHealthResponse>;
}

export async function fetchVoiceCapabilities(): Promise<BackendVoiceCapabilitiesResponse> {
  const response = await fetch(`${getApiBaseUrl()}/voice/capabilities`);
  if (!response.ok) {
    throw new Error(`Capabilities fetch failed with status ${response.status}`);
  }
  return response.json() as Promise<BackendVoiceCapabilitiesResponse>;
}

export async function requestElevenLabsAudio(text: string): Promise<Blob> {
  const response = await fetch(`${getApiBaseUrl()}/voice/tts`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text }),
  });
  if (!response.ok) {
    throw new Error(`ElevenLabs proxy returned ${response.status}`);
  }
  return response.blob();
}

export interface ConversationTurnPayload {
  role: 'user' | 'assistant';
  text: string;
}

export async function requestIntentParse(params: {
  transcript: string;
  context?: string;
  expectedType?: string;
  history?: ConversationTurnPayload[];
  memory?: Record<string, string>;
}): Promise<BackendIntentResponse> {
  const response = await fetch(`${getApiBaseUrl()}/voice/intent`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      transcript: params.transcript,
      context: params.context,
      expected_type: params.expectedType,
      history: params.history ?? [],
      memory: params.memory ?? {},
    }),
  });
  if (!response.ok) {
    throw new Error(`Intent parse failed with status ${response.status}`);
  }
  return response.json() as Promise<BackendIntentResponse>;
}

export interface AuthStatusResponse {
  firebase_configured: boolean;
  firestore_ready: boolean;
  message: string;
}

async function parseErrorDetail(response: Response, fallback: string): Promise<string> {
  try {
    const body = (await response.json()) as { detail?: string };
    return body.detail || fallback;
  } catch {
    return fallback;
  }
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const response = await fetch(`${getApiBaseUrl()}/auth/status`);
  if (!response.ok) {
    throw new Error(`Auth status failed with status ${response.status}`);
  }
  return response.json() as Promise<AuthStatusResponse>;
}

export async function registerUserProfile(
  idToken: string,
  payload: { full_name: string; emergency_contact?: EmergencyContact | null },
): Promise<UserProfile> {
  const response = await fetch(`${getApiBaseUrl()}/auth/register`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Registration failed (${response.status})`));
  }
  return response.json() as Promise<UserProfile>;
}

export async function loginUserProfile(idToken: string): Promise<UserProfile> {
  const response = await fetch(`${getApiBaseUrl()}/auth/login`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Login failed (${response.status})`));
  }
  return response.json() as Promise<UserProfile>;
}

export async function fetchMyProfile(idToken: string): Promise<UserProfile> {
  const response = await fetch(`${getApiBaseUrl()}/auth/me`, {
    headers: {
      Authorization: `Bearer ${idToken}`,
    },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Profile lookup failed (${response.status})`));
  }
  return response.json() as Promise<UserProfile>;
}

export async function addEmergencyContact(
  idToken: string,
  contact: EmergencyContact,
): Promise<UserProfile> {
  const response = await fetch(`${getApiBaseUrl()}/auth/emergency-contact`, {
    method: 'PUT',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(contact),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to save emergency contact (${response.status})`));
  }
  return response.json() as Promise<UserProfile>;
}

export async function fetchVisionCapabilities(): Promise<VisionCapabilitiesResponse> {
  const response = await fetch(`${getApiBaseUrl()}/vision/capabilities`);
  if (!response.ok) {
    throw new Error(`Vision capabilities failed (${response.status})`);
  }
  return response.json() as Promise<VisionCapabilitiesResponse>;
}

async function postVisionImage<T>(endpoint: string, imageBlob: Blob): Promise<T> {
  const formData = new FormData();
  formData.append('image', imageBlob, 'frame.jpg');

  const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
    method: 'POST',
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Vision request failed (${response.status})`));
  }
  return response.json() as Promise<T>;
}

export function detectObjectsInImage(imageBlob: Blob): Promise<ObjectDetectionResponse> {
  return postVisionImage<ObjectDetectionResponse>('/vision/detect-objects', imageBlob);
}

export function detectObstaclesInImage(imageBlob: Blob): Promise<ObstacleDetectionResponse> {
  return postVisionImage<ObstacleDetectionResponse>('/vision/detect-obstacles', imageBlob);
}

export function extractTextFromImage(imageBlob: Blob): Promise<OcrResponse> {
  return postVisionImage<OcrResponse>('/vision/ocr', imageBlob);
}
