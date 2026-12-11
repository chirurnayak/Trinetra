export type PrescriptionMatchStatus =
  | 'matched'
  | 'uncertain_match'
  | 'not_in_saved_prescriptions'
  | 'no_saved_prescriptions';

export type ReminderFrequency = 'daily' | 'twice_daily' | 'weekly' | 'once';

export interface PrescriptionItem {
  medicine_name: string;
  dosage_instruction: string;
  uncertain: boolean;
}

export interface PrescriptionRecord {
  id: string;
  user_id: string;
  prescribed_by?: string | null;
  raw_text: string;
  medicines: PrescriptionItem[];
  created_at: string;
}

export interface PrescriptionReadResponse {
  raw_text: string;
  medicines: PrescriptionItem[];
  has_uncertain_sections: boolean;
  spoken_summary: string;
  verification_warning: string;
}

export interface MedicineIdentificationResponse {
  raw_text: string;
  detected_medicine_name?: string | null;
  packaging_details: string;
  prescription_match_status: PrescriptionMatchStatus;
  matched_medicine?: PrescriptionItem | null;
  spoken_summary: string;
  safety_notice: string;
}

export interface MedicineReminder {
  id: string;
  user_id: string;
  medicine_name: string;
  reminder_time: string;
  normalized_hhmm: string;
  frequency: ReminderFrequency;
  start_date: string;
  end_date?: string | null;
  created_at: string;
  active: boolean;
}

export interface HealthcareFacility {
  place_id: string;
  name: string;
  address: string;
  open_now?: boolean | null;
  rating?: number | null;
}

export interface FacilitySearchResponse {
  facilities: HealthcareFacility[];
  spoken_summary: string;
}

export interface AppointmentRequestRecord {
  id: string;
  user_id: string;
  facility_name: string;
  facility_address?: string | null;
  preferred_date: string;
  preferred_time: string;
  notes?: string | null;
  status: 'requested_pending_provider_confirmation';
  provider_confirmed: boolean;
  spoken_confirmation: string;
  created_at: string;
}
