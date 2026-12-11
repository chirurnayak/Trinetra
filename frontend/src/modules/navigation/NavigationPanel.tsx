import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  Bus,
  Compass,
  Hospital,
  MapPin,
  Navigation,
  Search,
  Train,
  Volume2,
} from 'lucide-react';
import {
  planNavigationRoute,
  searchNavigationDestinations,
} from '../../services/apiClient';
import type { GeoCoordinates } from '../../types/emergency';
import type {
  DestinationCategory,
  NavigationDestination,
  RoutePlanResponse,
} from '../../types/navigation';
import { getCurrentGeoCoordinates, watchLiveGeoCoordinates } from '../emergency/geolocation';

interface NavigationPanelProps {
  initialDestination?: string;
  onSpeakResult: (text: string) => Promise<void>;
}

function haversineMeters(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371000;
  const toRad = (d: number) => (d * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLon = toRad(lon2 - lon1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export const NavigationPanel: React.FC<NavigationPanelProps> = ({
  initialDestination = '',
  onSpeakResult,
}) => {
  const [query, setQuery] = useState(initialDestination);
  const [category, setCategory] = useState<DestinationCategory>('general');
  const [currentCoords, setCurrentCoords] = useState<GeoCoordinates | null>(null);
  const [destinations, setDestinations] = useState<NavigationDestination[]>([]);
  const [route, setRoute] = useState<RoutePlanResponse | null>(null);
  const [activeStepIdx, setActiveStepIdx] = useState(0);
  const [arrived, setArrived] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setQuery(initialDestination);
  }, [initialDestination]);

  const refreshLocation = async (): Promise<GeoCoordinates | null> => {
    const coords = await getCurrentGeoCoordinates();
    if (coords) {
      setCurrentCoords(coords);
    }
    return coords;
  };

  useEffect(() => {
    void refreshLocation();
  }, []);

  // Monitor live GPS along active route for step updates & arrival announcements
  useEffect(() => {
    if (!route || route.steps.length === 0 || arrived) return;

    const stopWatch = watchLiveGeoCoordinates((coords) => {
      setCurrentCoords(coords);
      const currentStep = route.steps[activeStepIdx];
      if (!currentStep) return;

      const distToEnd = haversineMeters(
        coords.latitude,
        coords.longitude,
        currentStep.end_latitude,
        currentStep.end_longitude,
      );

      if (distToEnd < 28) {
        if (activeStepIdx + 1 < route.steps.length) {
          const nextIdx = activeStepIdx + 1;
          setActiveStepIdx(nextIdx);
          void onSpeakResult(`Next step: ${route.steps[nextIdx].instruction}`);
        } else {
          setArrived(true);
          void onSpeakResult(`You have arrived near ${route.destination_name}.`);
        }
      }
    });

    return () => stopWatch();
  }, [route, activeStepIdx, arrived, onSpeakResult]);

  const runSearch = async (searchQuery: string, searchCat: DestinationCategory) => {
    setBusy(true);
    setError(null);
    setRoute(null);
    setArrived(false);
    try {
      const coords = currentCoords ?? (await refreshLocation());
      const res = await searchNavigationDestinations({
        query: searchQuery,
        category: searchCat,
        lat: coords?.latitude,
        lng: coords?.longitude,
      });
      setDestinations(res.destinations);
      await onSpeakResult(res.spoken_summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to search destinations.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSelectDestination = async (dest: NavigationDestination) => {
    setBusy(true);
    setError(null);
    setArrived(false);
    setActiveStepIdx(0);
    try {
      const origin = currentCoords ?? (await refreshLocation());
      if (!origin) {
        const msg =
          'Current GPS location is unavailable. Please allow browser location access to generate turn-by-turn directions.';
        setError(msg);
        await onSpeakResult(msg);
        return;
      }

      const plan = await planNavigationRoute({
        origin_lat: origin.latitude,
        origin_lng: origin.longitude,
        dest_lat: dest.latitude,
        dest_lng: dest.longitude,
        destination_name: dest.name,
      });
      setRoute(plan);
      await onSpeakResult(plan.spoken_overview);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to generate route.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="GPS Voice Navigation"
      className="rounded-2xl border-2 border-slate-200 bg-white p-6 shadow-sm space-y-5 text-[#0B1730]"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-[#0F766E]">
            Voice-Guided GPS Navigation
          </p>
          <h3 className="text-2xl font-bold text-[#0B1730] mt-1">
            Destination Search &amp; Spoken Directions
          </h3>
        </div>

        <button
          type="button"
          onClick={() => void refreshLocation()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-[#F7FAFC] px-4 py-2 text-sm font-semibold text-[#0B1730] hover:border-[#12B8A6]"
        >
          <MapPin className="h-4 w-4 text-[#12B8A6]" aria-hidden="true" />
          {currentCoords
            ? `GPS: ${currentCoords.latitude.toFixed(4)}, ${currentCoords.longitude.toFixed(4)}`
            : 'Detect Current Location'}
        </button>
      </div>

      {/* Safety Notice */}
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-[#0B1730] flex items-start gap-2.5">
        <AlertTriangle className="h-5 w-5 shrink-0 text-amber-700 mt-0.5" aria-hidden="true" />
        <span>
          <strong>Pedestrian Safety Notice:</strong> Ordinary GPS routing does not guarantee obstacle-free accessible paths. Stay attentive to traffic, curbs, and surroundings.
        </span>
      </div>

      {/* Quick Category Shortcuts */}
      <div className="flex flex-wrap gap-2">
        {[
          { cat: 'hospital' as const, label: 'Nearby Hospitals', icon: <Hospital className="h-4 w-4" aria-hidden="true" /> },
          { cat: 'railway_station' as const, label: 'Railway Stations', icon: <Train className="h-4 w-4" aria-hidden="true" /> },
          { cat: 'bus_station' as const, label: 'Bus Stations', icon: <Bus className="h-4 w-4" aria-hidden="true" /> },
        ].map((item) => (
          <button
            key={item.cat}
            type="button"
            disabled={busy}
            onClick={() => {
              setCategory(item.cat);
              void runSearch(query, item.cat);
            }}
            className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-slate-300 bg-[#F7FAFC] px-4 py-2 text-sm font-semibold text-[#0B1730] hover:border-[#12B8A6] hover:bg-teal-50"
          >
            {item.icon}
            {item.label}
          </button>
        ))}
      </div>

      <form
        onSubmit={(e) => {
          e.preventDefault();
          void runSearch(query, category);
        }}
        className="flex flex-col sm:flex-row gap-3"
      >
        <input
          type="text"
          aria-label="Search destination"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search destination (e.g. City Hospital, Central Station)"
          className="min-h-[48px] flex-1 rounded-xl border-2 border-slate-300 bg-white px-4 py-2 text-base text-[#0B1730] focus:border-[#12B8A6]"
        />
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-[#0B1730] px-6 py-2.5 text-base font-bold text-white hover:bg-[#142952] disabled:opacity-60"
        >
          <Search className="h-5 w-5" aria-hidden="true" />
          Search Destination
        </button>
      </form>

      {error && (
        <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-50 p-4 text-base text-red-900">
          {error}
        </div>
      )}

      {destinations.length > 0 && (
        <ul className="space-y-2">
          {destinations.map((dest, idx) => (
            <li
              key={dest.id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-[#F7FAFC] p-4"
            >
              <div className="max-w-xl">
                <p className="text-base font-bold text-[#0B1730]">
                  {idx + 1}. {dest.name}
                </p>
                <p className="text-sm text-slate-600">{dest.address}</p>
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleSelectDestination(dest)}
                className="inline-flex min-h-[44px] items-center gap-2 rounded-xl bg-[#12B8A6] px-4 py-2 text-sm font-bold text-white hover:bg-[#0F766E]"
              >
                <Navigation className="h-4 w-4" aria-hidden="true" />
                Start Guidance
              </button>
            </li>
          ))}
        </ul>
      )}

      {route && (
        <div className="rounded-xl border-2 border-[#12B8A6] bg-[#F7FAFC] p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h4 className="text-lg font-bold text-[#0B1730] flex items-center gap-2">
                <Compass className="h-5 w-5 text-[#12B8A6]" aria-hidden="true" />
                Route to {route.destination_name}
              </h4>
              <p className="text-sm text-slate-700">
                {route.total_distance_meters} m · ~{route.total_duration_minutes} min · Provider:{' '}
                {route.provider === 'google_maps' ? 'Google Maps' : 'OSRM / OpenStreetMap'}
              </p>
            </div>
            <button
              type="button"
              onClick={() => void onSpeakResult(route.spoken_overview)}
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-semibold text-[#0B1730]"
            >
              <Volume2 className="h-4 w-4 text-[#12B8A6]" aria-hidden="true" />
              Speak Overview
            </button>
          </div>

          {arrived && (
            <p className="rounded-lg bg-teal-100 px-4 py-2 text-base font-bold text-teal-900">
              Arrived near {route.destination_name}.
            </p>
          )}

          <ol className="space-y-2">
            {route.steps.map((step, idx) => (
              <li
                key={`${step.instruction}-${idx}`}
                className={`flex items-center justify-between gap-3 rounded-lg border p-3 text-sm ${
                  idx === activeStepIdx
                    ? 'border-[#12B8A6] bg-white font-semibold text-[#0B1730]'
                    : 'border-slate-200 bg-white/60 text-slate-700'
                }`}
              >
                <span>
                  {idx + 1}. {step.instruction}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setActiveStepIdx(idx);
                    void onSpeakResult(step.instruction);
                  }}
                  className="shrink-0 rounded-md border border-slate-300 px-2.5 py-1 text-xs font-semibold text-[#0B1730]"
                >
                  Speak
                </button>
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
};
