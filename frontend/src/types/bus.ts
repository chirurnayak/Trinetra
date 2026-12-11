export interface DriverProfile {
  driver_id: string;
  user_id: string;
  full_name: string;
  license_number: string;
  vehicle_number: string;
  contact_phone: string;
  created_at: string;
}

export interface BusService {
  id: string;
  driver_id: string;
  driver_name: string;
  bus_name: string;
  bus_number: string;
  source: string;
  destination: string;
  departure_time: string;
  total_seats: number;
  available_seats: number;
  fare_inr: number;
  active: boolean;
  is_demonstration: boolean;
  created_at: string;
}

export interface BusBooking {
  id: string;
  booking_code: string;
  service_id: string;
  passenger_user_id: string;
  passenger_name: string;
  passenger_phone: string;
  driver_id: string;
  bus_name: string;
  bus_number: string;
  source: string;
  destination: string;
  departure_time: string;
  seats_booked: number;
  total_fare_inr: number;
  status: 'confirmed' | 'cancelled';
  is_demonstration: boolean;
  spoken_confirmation: string;
  created_at: string;
}
