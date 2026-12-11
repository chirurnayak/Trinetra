import React, { useEffect, useState } from 'react';
import { CalendarClock, Hospital, MapPin, Search } from 'lucide-react';
import {
  createAppointmentRequest,
  listAppointmentRequests,
  searchHealthcareFacilities,
} from '../../services/apiClient';
import type { AppointmentRequestRecord, HealthcareFacility } from '../../types/healthcare';

interface HealthcareAppointmentsPanelProps {
  idToken: string | null;
  onSpeakResult: (text: string) => Promise<void>;
}

export const HealthcareAppointmentsPanel: React.FC<HealthcareAppointmentsPanelProps> = ({
  idToken,
  onSpeakResult,
}) => {
  const [query, setQuery] = useState('hospital clinic');
  const [facilities, setFacilities] = useState<HealthcareFacility[]>([]);
  const [appointments, setAppointments] = useState<AppointmentRequestRecord[]>([]);
  const [selectedFacility, setSelectedFacility] = useState<HealthcareFacility | null>(null);
  const [facilityName, setFacilityName] = useState('');
  const [preferredDate, setPreferredDate] = useState('');
  const [preferredTime, setPreferredTime] = useState('10:30 AM');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!idToken) return;
    listAppointmentRequests(idToken)
      .then(setAppointments)
      .catch(() => {
        // Ignore initial load error if Firestore unconfigured
      });
  }, [idToken]);

  const runSearch = async (useGps: boolean) => {
    if (!idToken) {
      const msg = 'Authentication token missing. Please sign in again.';
      setError(msg);
      await onSpeakResult(msg);
      return;
    }

    setBusy(true);
    setError(null);
    try {
      let lat: number | undefined;
      let lng: number | undefined;
      if (useGps && navigator.geolocation) {
        const pos = await new Promise<GeolocationPosition>((resolve, reject) =>
          navigator.geolocation.getCurrentPosition(resolve, reject, { timeout: 8000 }),
        );
        lat = pos.coords.latitude;
        lng = pos.coords.longitude;
      }
      const res = await searchHealthcareFacilities(idToken, { query, lat, lng });
      setFacilities(res.facilities);
      await onSpeakResult(res.spoken_summary);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to search hospitals.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleRequestAppointment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idToken || !facilityName.trim() || !preferredDate.trim() || !preferredTime.trim()) {
      return;
    }

    setBusy(true);
    setError(null);
    try {
      const created = await createAppointmentRequest(idToken, {
        facility_name: facilityName.trim(),
        facility_address: selectedFacility?.address ?? null,
        preferred_date: preferredDate.trim(),
        preferred_time: preferredTime.trim(),
        notes: notes.trim() || null,
      });
      setAppointments((prev) => [created, ...prev]);
      setNotes('');
      await onSpeakResult(created.spoken_confirmation);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Could not save appointment request.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Healthcare Appointments"
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      <div>
        <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
          Phase 5 · Hospitals &amp; Appointments
        </p>
        <h3 className="text-2xl font-bold text-white mt-1">Healthcare Facility Search &amp; Requests</h3>
      </div>

      <div className="flex flex-col sm:flex-row gap-3">
        <input
          type="text"
          aria-label="Search hospitals or clinics"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search hospitals or clinics (e.g., Eye clinic Mangalore)"
          className="min-h-[48px] flex-1 rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSearch(false)}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60"
        >
          <Search className="h-5 w-5" aria-hidden="true" />
          Search
        </button>
        <button
          type="button"
          disabled={busy}
          onClick={() => void runSearch(true)}
          className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl border-2 border-softblue-300/40 bg-navy-950 px-5 py-2.5 text-base font-semibold text-white hover:border-teal-400 disabled:opacity-60"
        >
          <MapPin className="h-5 w-5" aria-hidden="true" />
          Near Me
        </button>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-base text-red-100">
          {error}
        </div>
      )}

      {facilities.length > 0 && (
        <ul className="space-y-2">
          {facilities.map((fac) => (
            <li
              key={fac.place_id}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-navy-700 bg-navy-950 px-4 py-3"
            >
              <div>
                <p className="text-base font-bold text-white flex items-center gap-2">
                  <Hospital className="h-4 w-4 text-teal-400" aria-hidden="true" />
                  {fac.name}
                </p>
                <p className="text-sm text-softblue-200">{fac.address}</p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setSelectedFacility(fac);
                  setFacilityName(fac.name);
                }}
                className="min-h-[44px] rounded-lg border border-teal-400/60 bg-navy-900 px-4 py-2 text-sm font-semibold text-teal-300 hover:bg-navy-800"
              >
                Select for Request
              </button>
            </li>
          ))}
        </ul>
      )}

      <form onSubmit={(e) => void handleRequestAppointment(e)} className="space-y-4 border-t border-navy-800 pt-4">
        <h4 className="text-lg font-bold text-white flex items-center gap-2">
          <CalendarClock className="h-5 w-5 text-teal-400" aria-hidden="true" />
          Request Appointment (Requires Provider Confirmation)
        </h4>
        <div className="grid gap-4 sm:grid-cols-3">
          <div>
            <label htmlFor="appt-facility" className="block text-sm font-semibold text-softblue-100 mb-1">
              Hospital / Clinic Name
            </label>
            <input
              id="appt-facility"
              type="text"
              required
              value={facilityName}
              onChange={(e) => setFacilityName(e.target.value)}
              placeholder="Enter hospital or clinic"
              className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            />
          </div>
          <div>
            <label htmlFor="appt-date" className="block text-sm font-semibold text-softblue-100 mb-1">
              Preferred Date
            </label>
            <input
              id="appt-date"
              type="date"
              required
              value={preferredDate}
              onChange={(e) => setPreferredDate(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            />
          </div>
          <div>
            <label htmlFor="appt-time" className="block text-sm font-semibold text-softblue-100 mb-1">
              Preferred Time
            </label>
            <input
              id="appt-time"
              type="text"
              required
              value={preferredTime}
              onChange={(e) => setPreferredTime(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            />
          </div>
        </div>
        <button
          type="submit"
          disabled={busy}
          className="inline-flex min-h-[52px] items-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60"
        >
          Submit Appointment Request
        </button>
      </form>

      {appointments.length > 0 && (
        <div className="space-y-2 border-t border-navy-800 pt-4">
          <h4 className="text-base font-bold text-white">Submitted Requests</h4>
          <ul className="space-y-2">
            {appointments.map((appt) => (
              <li
                key={appt.id}
                className="rounded-xl border border-navy-700 bg-navy-950 px-4 py-3 text-sm text-softblue-100"
              >
                <strong className="text-white">{appt.facility_name}</strong> — {appt.preferred_date} at{' '}
                {appt.preferred_time} ·{' '}
                <span className="text-teal-300 font-semibold">
                  Pending Provider Confirmation
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
