export type DestinationCategory =
  | 'general'
  | 'hospital'
  | 'pharmacy'
  | 'railway_station'
  | 'bus_station'
  | 'atm'
  | 'restaurant'
  | 'petrol_station'
  | 'shopping_mall';

export interface NavigationDestination {
  id: string;
  name: string;
  address: string;
  latitude: number;
  longitude: number;
  category: DestinationCategory;
  distance_meters?: number | null;
  estimated_minutes?: number | null;
  phone_number?: string | null;
  opening_hours?: string | null;
  rating?: number | null;
}

export interface DestinationSearchResponse {
  destinations: NavigationDestination[];
  provider: 'google_maps' | 'openstreetmap';
  spoken_summary: string;
}

export interface RouteStep {
  instruction: string;
  distance_meters: number;
  duration_seconds: number;
  end_latitude: number;
  end_longitude: number;
}

export interface RoutePlanResponse {
  destination_name: string;
  total_distance_meters: number;
  total_duration_minutes: number;
  steps: RouteStep[];
  provider: 'google_maps' | 'osrm';
  accessible_pedestrian_verified: boolean;
  safety_notice: string;
  spoken_overview: string;
}
