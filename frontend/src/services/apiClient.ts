import type { EmergencyContact, UserProfile } from '../types/auth';
import type {
  EmergencyCapabilitiesResponse,
  EmergencySosRecord,
  GeoCoordinates,
} from '../types/emergency';
import type {
  AppointmentRequestRecord,
  FacilitySearchResponse,
  MedicineIdentificationResponse,
  MedicineReminder,
  PrescriptionItem,
  PrescriptionReadResponse,
  PrescriptionRecord,
  ReminderFrequency,
} from '../types/healthcare';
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

async function postAuthedVisionImage<T>(
  endpoint: string,
  idToken: string,
  imageBlob: Blob,
): Promise<T> {
  const formData = new FormData();
  formData.append('image', imageBlob, 'capture.jpg');
  const response = await fetch(`${getApiBaseUrl()}${endpoint}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
    body: formData,
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Healthcare vision request failed (${response.status})`));
  }
  return response.json() as Promise<T>;
}

export function identifyMedicineImage(
  idToken: string,
  imageBlob: Blob,
): Promise<MedicineIdentificationResponse> {
  return postAuthedVisionImage<MedicineIdentificationResponse>(
    '/healthcare/medicine/identify',
    idToken,
    imageBlob,
  );
}

export function readPrescriptionImage(
  idToken: string,
  imageBlob: Blob,
): Promise<PrescriptionReadResponse> {
  return postAuthedVisionImage<PrescriptionReadResponse>(
    '/healthcare/prescriptions/read',
    idToken,
    imageBlob,
  );
}

export async function listPrescriptions(idToken: string): Promise<PrescriptionRecord[]> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/prescriptions`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to list prescriptions (${response.status})`));
  }
  return response.json() as Promise<PrescriptionRecord[]>;
}

export async function savePrescription(
  idToken: string,
  payload: { prescribed_by?: string | null; raw_text: string; medicines: PrescriptionItem[] },
): Promise<PrescriptionRecord> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/prescriptions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to save prescription (${response.status})`));
  }
  return response.json() as Promise<PrescriptionRecord>;
}

export async function listMedicineReminders(idToken: string): Promise<MedicineReminder[]> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/reminders`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to list reminders (${response.status})`));
  }
  return response.json() as Promise<MedicineReminder[]>;
}

export async function createMedicineReminder(
  idToken: string,
  payload: {
    medicine_name: string;
    reminder_time: string;
    frequency: ReminderFrequency;
    start_date: string;
    end_date?: string | null;
  },
): Promise<MedicineReminder> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/reminders`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to create reminder (${response.status})`));
  }
  return response.json() as Promise<MedicineReminder>;
}

export async function deleteMedicineReminder(idToken: string, reminderId: string): Promise<void> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/reminders/${reminderId}`, {
    method: 'DELETE',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to delete reminder (${response.status})`));
  }
}

export async function searchHealthcareFacilities(
  idToken: string,
  params: { query?: string; lat?: number; lng?: number },
): Promise<FacilitySearchResponse> {
  const qs = new URLSearchParams();
  if (params.query) qs.set('query', params.query);
  if (params.lat !== undefined) qs.set('lat', String(params.lat));
  if (params.lng !== undefined) qs.set('lng', String(params.lng));

  const response = await fetch(`${getApiBaseUrl()}/healthcare/facilities?${qs.toString()}`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Facility search failed (${response.status})`));
  }
  return response.json() as Promise<FacilitySearchResponse>;
}

export async function listAppointmentRequests(idToken: string): Promise<AppointmentRequestRecord[]> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/appointments`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to list appointments (${response.status})`));
  }
  return response.json() as Promise<AppointmentRequestRecord[]>;
}

export async function createAppointmentRequest(
  idToken: string,
  payload: {
    facility_name: string;
    facility_address?: string | null;
    preferred_date: string;
    preferred_time: string;
    notes?: string | null;
  },
): Promise<AppointmentRequestRecord> {
  const response = await fetch(`${getApiBaseUrl()}/healthcare/appointments`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Failed to submit appointment request (${response.status})`));
  }
  return response.json() as Promise<AppointmentRequestRecord>;
}

export async function fetchEmergencyCapabilities(): Promise<EmergencyCapabilitiesResponse> {
  const response = await fetch(`${getApiBaseUrl()}/emergency/capabilities`);
  if (!response.ok) {
    throw new Error(`Emergency capabilities failed (${response.status})`);
  }
  return response.json() as Promise<EmergencyCapabilitiesResponse>;
}

export async function triggerEmergencySos(
  idToken: string,
  payload: {
    coordinates?: GeoCoordinates | null;
    trigger_source: 'voice' | 'button';
    note?: string | null;
  },
): Promise<EmergencySosRecord> {
  const response = await fetch(`${getApiBaseUrl()}/emergency/sos`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(payload),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Emergency SOS failed (${response.status})`));
  }
  return response.json() as Promise<EmergencySosRecord>;
}

export async function cancelEmergencySos(
  idToken: string,
  alertId: string,
): Promise<EmergencySosRecord> {
  const response = await fetch(`${getApiBaseUrl()}/emergency/sos/${alertId}/cancel`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Cancel SOS failed (${response.status})`));
  }
  return response.json() as Promise<EmergencySosRecord>;
}

export async function listEmergencyHistory(idToken: string): Promise<EmergencySosRecord[]> {
  const response = await fetch(`${getApiBaseUrl()}/emergency/history`, {
    headers: { Authorization: `Bearer ${idToken}` },
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Emergency history failed (${response.status})`));
  }
  return response.json() as Promise<EmergencySosRecord[]>;
}

export async function updateEmergencyLiveLocation(
  idToken: string,
  alertId: string,
  coordinates: GeoCoordinates,
): Promise<EmergencySosRecord> {
  const response = await fetch(`${getApiBaseUrl()}/emergency/sos/${alertId}/location`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${idToken}`,
    },
    body: JSON.stringify(coordinates),
  });
  if (!response.ok) {
    throw new Error(await parseErrorDetail(response, `Live GPS update failed (${response.status})`));
  }
  return response.json() as Promise<EmergencySosRecord>;
}
