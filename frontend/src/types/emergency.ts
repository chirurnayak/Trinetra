export interface GeoCoordinates {
  latitude: number;
  longitude: number;
  accuracy_meters?: number | null;
}

export interface ContactDispatchResult {
  contact_name: string;
  phone_number: string;
  channel: 'twilio_sms' | 'none_configured';
  delivery_confirmed: boolean;
  detail: string;
}

export interface EmergencySosRecord {
  id: string;
  user_id: string;
  user_name: string;
  user_phone: string;
  coordinates?: GeoCoordinates | null;
  location_url?: string | null;
  last_location_updated_at?: string | null;
  dispatch_results: ContactDispatchResult[];
  delivery_confirmed: boolean;
  status: 'active_delivered' | 'active_unconfirmed_delivery' | 'cancelled_by_user';
  emergency_service_number: string;
  spoken_result: string;
  created_at: string;
  cancelled_at?: string | null;
}

export interface EmergencyCapabilitiesResponse {
  sms_gateway_configured: boolean;
  fcm_configured: boolean;
  emergency_service_number: string;
}
