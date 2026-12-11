import axios, { AxiosError } from 'axios';
import type { EmergencyContact, UserPreferences, UserProfile } from '../types/auth';
import type { BusBooking, BusService, DriverProfile } from '../types/bus';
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
  DestinationCategory,
  DestinationSearchResponse,
  RoutePlanResponse,
} from '../types/navigation';
import type {
  ObjectDetectionResponse,
  ObstacleDetectionResponse,
  OcrResponse,
  SurroundingsAnalysisResponse,
  VisionCapabilitiesResponse,
} from '../types/vision';

const DEFAULT_API_BASE = '/api/v1';

export function getApiBaseUrl(): string {
  const configured = import.meta.env.VITE_API_BASE_URL as string | undefined;
  return configured && configured.trim() ? configured.trim().replace(/\/$/, '') : DEFAULT_API_BASE;
}

const testFetchAdapter =
  import.meta.env.MODE === 'test'
    ? async (config: import('axios').InternalAxiosRequestConfig) => {
        const base = (config.baseURL ?? '').replace(/\/$/, '');
        const rel = config.url ?? '';
        let url = rel.startsWith('http') ? rel : `${base}${rel.startsWith('/') ? '' : '/'}${rel}`;
        if (config.params && typeof config.params === 'object') {
          const search = new URLSearchParams();
          for (const [k, v] of Object.entries(config.params as Record<string, unknown>)) {
            if (v !== undefined && v !== null) {
              search.append(k, String(v));
            }
          }
          const qs = search.toString();
          if (qs) url += (url.includes('?') ? '&' : '?') + qs;
        }
        const headers: Record<string, string> = {};
        if (config.headers) {
          const raw =
            typeof (config.headers as { toJSON?: () => Record<string, unknown> }).toJSON === 'function'
              ? (config.headers as { toJSON: () => Record<string, unknown> }).toJSON()
              : (config.headers as Record<string, unknown>);
          for (const [k, v] of Object.entries(raw)) {
            if (v !== undefined && v !== null) headers[k] = String(v);
          }
        }
        const method = (config.method ?? 'get').toUpperCase();
        let body: BodyInit | undefined;
        if (config.data !== undefined && config.data !== null && method !== 'GET' && method !== 'HEAD') {
          if (typeof FormData !== 'undefined' && config.data instanceof FormData) {
            delete headers['Content-Type'];
            delete headers['content-type'];
            body = config.data;
          } else if (typeof config.data === 'string') {
            body = config.data;
          } else {
            if (!headers['Content-Type'] && !headers['content-type']) {
              headers['Content-Type'] = 'application/json';
            }
            body = JSON.stringify(config.data);
          }
        }
        const res = await globalThis.fetch(url, { method, headers, body });
        let data: unknown = null;
        if (config.responseType === 'blob' && typeof res.blob === 'function') {
          data = await res.blob();
        } else if (typeof res.json === 'function') {
          data = await res.json().catch(() => null);
        } else if (typeof res.text === 'function') {
          data = await res.text();
        }
        const status = res.status ?? (res.ok ? 200 : 500);
        if (!res.ok) {
          throw new AxiosError(
            `Request failed with status code ${status}`,
            'ERR_BAD_RESPONSE',
            config,
            null,
            {
              data,
              status,
              statusText: res.statusText ?? '',
              headers: {},
              config,
            },
          );
        }
        return {
          data,
          status,
          statusText: res.statusText ?? 'OK',
          headers: {},
          config,
        };
      }
    : undefined;

export const httpClient = axios.create({
  baseURL: getApiBaseUrl(),
  timeout: 10000,
  adapter: testFetchAdapter ?? 'fetch',
});

function extractAxiosErrorMessage(error: unknown, fallback: string): string {
  if (axios.isAxiosError(error)) {
    const axErr = error as AxiosError<{ detail?: string }>;
    const detail = axErr.response?.data?.detail;
    if (typeof detail === 'string' && detail.trim()) {
      return detail;
    }
    if (axErr.message) {
      return axErr.message;
    }
  }
  if (error instanceof Error && error.message) {
    return error.message;
  }
  return fallback;
}

function authHeaders(idToken: string) {
  return { Authorization: `Bearer ${idToken}` };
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
    yolo_vision?: boolean;
    cloud_vision_ocr?: boolean;
    emergency_gps?: boolean;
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

export interface ConversationTurnPayload {
  role: 'user' | 'assistant';
  text: string;
}

export interface AuthStatusResponse {
  firebase_configured: boolean;
  firestore_ready: boolean;
  message: string;
}

export async function fetchBackendHealth(): Promise<BackendHealthResponse> {
  const { data } = await httpClient.get<BackendHealthResponse>('/health');
  return data;
}

export async function fetchVoiceCapabilities(): Promise<BackendVoiceCapabilitiesResponse> {
  const { data } = await httpClient.get<BackendVoiceCapabilitiesResponse>('/voice/capabilities');
  return data;
}

export async function requestElevenLabsAudio(text: string): Promise<Blob> {
  try {
    const { data } = await httpClient.post<Blob>(
      '/voice/tts',
      { text },
      { responseType: 'blob' },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'ElevenLabs TTS request failed'));
  }
}

export async function requestIntentParse(params: {
  transcript: string;
  context?: string;
  expectedType?: string;
  history?: ConversationTurnPayload[];
  memory?: Record<string, string>;
}): Promise<BackendIntentResponse> {
  const { data } = await httpClient.post<BackendIntentResponse>(
    '/voice/intent',
    {
      transcript: params.transcript,
      context: params.context,
      expected_type: params.expectedType,
      history: params.history ?? [],
      memory: params.memory ?? {},
    },
    { timeout: 3500 },
  );
  return data;
}

export async function fetchAuthStatus(): Promise<AuthStatusResponse> {
  const { data } = await httpClient.get<AuthStatusResponse>('/auth/status');
  return data;
}

export async function registerUserProfile(payload: {
  full_name: string;
  phone_number: string;
  emergency_contact?: EmergencyContact | null;
}): Promise<UserProfile> {
  try {
    const { data } = await httpClient.post<UserProfile>('/auth/register', payload);
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Registration failed'));
  }
}

export async function loginUserProfile(phoneNumber: string): Promise<UserProfile> {
  try {
    const { data } = await httpClient.post<UserProfile>('/auth/login', {
      phone_number: phoneNumber,
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Profile lookup failed'));
  }
}

export async function fetchMyProfile(idToken: string): Promise<UserProfile> {
  try {
    const { data } = await httpClient.get<UserProfile>('/auth/me', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Profile lookup failed'));
  }
}

export async function addEmergencyContact(
  idToken: string,
  contact: EmergencyContact,
): Promise<UserProfile> {
  try {
    const { data } = await httpClient.put<UserProfile>('/auth/emergency-contact', contact, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to save emergency contact'));
  }
}

export async function updateUserPreferences(
  idToken: string,
  preferences: UserPreferences,
): Promise<UserProfile> {
  try {
    const { data } = await httpClient.put<UserProfile>('/auth/preferences', preferences, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to update preferences'));
  }
}

export async function fetchVisionCapabilities(): Promise<VisionCapabilitiesResponse> {
  const { data } = await httpClient.get<VisionCapabilitiesResponse>('/vision/capabilities');
  return data;
}

async function postVisionImage<T>(
  endpoint: string,
  imageBlob: Blob,
  options: {
    idToken?: string;
    signal?: AbortSignal;
    params?: Record<string, string>;
    retryOnce?: boolean;
  } = {},
): Promise<T> {
  const { idToken, signal, params, retryOnce = true } = options;
  const runOnce = async (): Promise<T> => {
    const formData = new FormData();
    formData.append('image', imageBlob, 'frame.jpg');
    const { data } = await httpClient.post<T>(endpoint, formData, {
      headers: idToken ? authHeaders(idToken) : undefined,
      params,
      signal,
      timeout: 25000,
    });
    return data;
  };

  try {
    return await runOnce();
  } catch (err) {
    if (signal?.aborted || axios.isCancel(err)) {
      throw err;
    }
    const isTransient =
      axios.isAxiosError(err) &&
      (!err.response ||
        err.response.status === 502 ||
        err.response.status === 504 ||
        err.code === 'ECONNABORTED');
    if (retryOnce && isTransient) {
      try {
        return await runOnce();
      } catch (retryErr) {
        throw new Error(extractAxiosErrorMessage(retryErr, 'Vision analysis failed'));
      }
    }
    throw new Error(extractAxiosErrorMessage(err, 'Vision analysis failed'));
  }
}

export function detectObjectsInImage(
  imageBlob: Blob,
  signal?: AbortSignal,
): Promise<ObjectDetectionResponse> {
  return postVisionImage<ObjectDetectionResponse>('/vision/detect-objects', imageBlob, { signal });
}

export function detectObstaclesInImage(
  imageBlob: Blob,
  signal?: AbortSignal,
): Promise<ObstacleDetectionResponse> {
  return postVisionImage<ObstacleDetectionResponse>('/vision/detect-obstacles', imageBlob, {
    signal,
  });
}

export function analyzeSurroundingsInImage(
  imageBlob: Blob,
  signal?: AbortSignal,
): Promise<SurroundingsAnalysisResponse> {
  return postVisionImage<SurroundingsAnalysisResponse>('/vision/surroundings', imageBlob, {
    signal,
  });
}

export function extractTextFromImage(
  imageBlob: Blob,
  options: {
    featureType?: 'TEXT_DETECTION' | 'DOCUMENT_TEXT_DETECTION';
    signal?: AbortSignal;
  } = {},
): Promise<OcrResponse> {
  return postVisionImage<OcrResponse>('/vision/ocr', imageBlob, {
    signal: options.signal,
    params: options.featureType ? { feature_type: options.featureType } : undefined,
  });
}

export function identifyMedicineImage(
  idToken: string,
  imageBlob: Blob,
): Promise<MedicineIdentificationResponse> {
  return postVisionImage<MedicineIdentificationResponse>(
    '/healthcare/medicine/identify',
    imageBlob,
    { idToken },
  );
}

export function readPrescriptionImage(
  idToken: string,
  imageBlob: Blob,
): Promise<PrescriptionReadResponse> {
  return postVisionImage<PrescriptionReadResponse>(
    '/healthcare/prescriptions/read',
    imageBlob,
    { idToken },
  );
}

export async function listPrescriptions(idToken: string): Promise<PrescriptionRecord[]> {
  try {
    const { data } = await httpClient.get<PrescriptionRecord[]>('/healthcare/prescriptions', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to list prescriptions'));
  }
}

export async function savePrescription(
  idToken: string,
  payload: { prescribed_by?: string | null; raw_text: string; medicines: PrescriptionItem[] },
): Promise<PrescriptionRecord> {
  try {
    const { data } = await httpClient.post<PrescriptionRecord>(
      '/healthcare/prescriptions',
      payload,
      { headers: authHeaders(idToken) },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to save prescription'));
  }
}

export async function listMedicineReminders(idToken: string): Promise<MedicineReminder[]> {
  try {
    const { data } = await httpClient.get<MedicineReminder[]>('/healthcare/reminders', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to list reminders'));
  }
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
  try {
    const { data } = await httpClient.post<MedicineReminder>('/healthcare/reminders', payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to create reminder'));
  }
}

export async function deleteMedicineReminder(idToken: string, reminderId: string): Promise<void> {
  try {
    await httpClient.delete(`/healthcare/reminders/${reminderId}`, {
      headers: authHeaders(idToken),
    });
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to delete reminder'));
  }
}

export async function searchHealthcareFacilities(
  idToken: string,
  params: { query?: string; lat?: number; lng?: number },
): Promise<FacilitySearchResponse> {
  try {
    const { data } = await httpClient.get<FacilitySearchResponse>('/healthcare/facilities', {
      params,
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Facility search failed'));
  }
}

export async function listAppointmentRequests(idToken: string): Promise<AppointmentRequestRecord[]> {
  try {
    const { data } = await httpClient.get<AppointmentRequestRecord[]>('/healthcare/appointments', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to list appointments'));
  }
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
  try {
    const { data } = await httpClient.post<AppointmentRequestRecord>(
      '/healthcare/appointments',
      payload,
      { headers: authHeaders(idToken) },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to submit appointment request'));
  }
}

export async function fetchEmergencyCapabilities(): Promise<EmergencyCapabilitiesResponse> {
  const { data } = await httpClient.get<EmergencyCapabilitiesResponse>('/emergency/capabilities');
  return data;
}

export async function triggerEmergencySos(
  idToken: string,
  payload: {
    coordinates?: GeoCoordinates | null;
    trigger_source: 'voice' | 'button';
    note?: string | null;
  },
): Promise<EmergencySosRecord> {
  try {
    const { data } = await httpClient.post<EmergencySosRecord>('/emergency/sos', payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Emergency SOS failed'));
  }
}

export async function cancelEmergencySos(
  idToken: string,
  alertId: string,
): Promise<EmergencySosRecord> {
  try {
    const { data } = await httpClient.post<EmergencySosRecord>(
      `/emergency/sos/${alertId}/cancel`,
      undefined,
      { headers: authHeaders(idToken) },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Cancel SOS failed'));
  }
}

export async function listEmergencyHistory(idToken: string): Promise<EmergencySosRecord[]> {
  try {
    const { data } = await httpClient.get<EmergencySosRecord[]>('/emergency/history', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Emergency history failed'));
  }
}

export async function updateEmergencyLiveLocation(
  idToken: string,
  alertId: string,
  coordinates: GeoCoordinates,
): Promise<EmergencySosRecord> {
  try {
    const { data } = await httpClient.post<EmergencySosRecord>(
      `/emergency/sos/${alertId}/location`,
      coordinates,
      { headers: authHeaders(idToken) },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Live GPS update failed'));
  }
}

export async function searchNavigationDestinations(params: {
  query: string;
  category?: DestinationCategory;
  lat?: number;
  lng?: number;
}): Promise<DestinationSearchResponse> {
  try {
    const { data } = await httpClient.get<DestinationSearchResponse>('/navigation/search', {
      params,
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Destination search failed'));
  }
}

export async function planNavigationRoute(params: {
  origin_lat: number;
  origin_lng: number;
  dest_lat: number;
  dest_lng: number;
  destination_name: string;
}): Promise<RoutePlanResponse> {
  try {
    const { data } = await httpClient.get<RoutePlanResponse>('/navigation/route', {
      params,
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Route generation failed'));
  }
}

export async function searchBusServices(source = '', destination = ''): Promise<BusService[]> {
  try {
    const { data } = await httpClient.get<BusService[]>('/bus/services', {
      params: { source: source.trim(), destination: destination.trim() },
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Bus search failed'));
  }
}

export async function seedDemoBusRoutes(idToken: string): Promise<BusService[]> {
  try {
    const { data } = await httpClient.post<BusService[]>('/bus/demo/seed', undefined, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Demo route seeding failed'));
  }
}

export async function createBusBooking(
  idToken: string,
  payload: { service_id: string; passenger_name?: string; seats_requested: number },
): Promise<BusBooking> {
  try {
    const { data } = await httpClient.post<BusBooking>('/bus/bookings', payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Bus booking failed'));
  }
}

export async function listPassengerBusBookings(idToken: string): Promise<BusBooking[]> {
  try {
    const { data } = await httpClient.get<BusBooking[]>('/bus/bookings', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to load bookings'));
  }
}

export async function cancelPassengerBusBooking(
  idToken: string,
  bookingId: string,
): Promise<BusBooking> {
  try {
    const { data } = await httpClient.post<BusBooking>(
      `/bus/bookings/${bookingId}/cancel`,
      undefined,
      { headers: authHeaders(idToken) },
    );
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Cancel booking failed'));
  }
}

export async function fetchDriverProfile(idToken: string): Promise<DriverProfile | null> {
  try {
    const { data } = await httpClient.get<DriverProfile>('/bus/driver/me', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    if (axios.isAxiosError(err) && err.response?.status === 404) {
      return null;
    }
    throw new Error(extractAxiosErrorMessage(err, 'Driver lookup failed'));
  }
}

export async function registerBusDriver(
  idToken: string,
  payload: {
    full_name: string;
    license_number: string;
    vehicle_number: string;
    contact_phone?: string;
  },
): Promise<DriverProfile> {
  try {
    const { data } = await httpClient.post<DriverProfile>('/bus/driver/register', payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Driver registration failed'));
  }
}

export async function createBusService(
  idToken: string,
  payload: {
    bus_name: string;
    bus_number: string;
    source: string;
    destination: string;
    departure_time: string;
    total_seats: number;
    fare_inr: number;
  },
): Promise<BusService> {
  try {
    const { data } = await httpClient.post<BusService>('/bus/services', payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to add bus route'));
  }
}

export async function updateBusService(
  idToken: string,
  serviceId: string,
  payload: { available_seats?: number; active?: boolean; departure_time?: string },
): Promise<BusService> {
  try {
    const { data } = await httpClient.patch<BusService>(`/bus/services/${serviceId}`, payload, {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to update bus service'));
  }
}

export async function listDriverBusServices(idToken: string): Promise<BusService[]> {
  try {
    const { data } = await httpClient.get<BusService[]>('/bus/driver/services', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to load driver services'));
  }
}

export async function listDriverBusBookings(idToken: string): Promise<BusBooking[]> {
  try {
    const { data } = await httpClient.get<BusBooking[]>('/bus/driver/bookings', {
      headers: authHeaders(idToken),
    });
    return data;
  } catch (err) {
    throw new Error(extractAxiosErrorMessage(err, 'Failed to load driver bookings'));
  }
}
