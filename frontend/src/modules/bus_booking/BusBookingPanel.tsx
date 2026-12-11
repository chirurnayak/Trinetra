import React, { useEffect, useState } from 'react';
import {
  Bus,
  CheckCircle2,
  Database,
  Plus,
  Search,
  Ticket,
  Users,
  XCircle,
} from 'lucide-react';
import {
  cancelPassengerBusBooking,
  createBusBooking,
  createBusService,
  fetchDriverProfile,
  listDriverBusBookings,
  listDriverBusServices,
  listPassengerBusBookings,
  registerBusDriver,
  searchBusServices,
  seedDemoBusRoutes,
  updateBusService,
} from '../../services/apiClient';
import type { BusBooking, BusService, DriverProfile } from '../../types/bus';

interface BusBookingPanelProps {
  idToken: string | null;
  passengerName: string;
  initialSource?: string;
  initialDestination?: string;
  onSpeakResult: (text: string) => Promise<void>;
}

export const BusBookingPanel: React.FC<BusBookingPanelProps> = ({
  idToken,
  passengerName,
  initialSource = '',
  initialDestination = '',
  onSpeakResult,
}) => {
  const [roleTab, setRoleTab] = useState<'passenger' | 'driver'>('passenger');
  const [source, setSource] = useState(initialSource);
  const [destination, setDestination] = useState(initialDestination);
  const [seatsRequested, setSeatsRequested] = useState(1);

  const [services, setServices] = useState<BusService[]>([]);
  const [myBookings, setMyBookings] = useState<BusBooking[]>([]);
  const [driverProfile, setDriverProfile] = useState<DriverProfile | null>(null);
  const [driverServices, setDriverServices] = useState<BusService[]>([]);
  const [driverBookings, setDriverBookings] = useState<BusBooking[]>([]);

  const [driverName, setDriverName] = useState(passengerName);
  const [licenseNumber, setLicenseNumber] = useState('');
  const [vehicleNumber, setVehicleNumber] = useState('');

  const [busName, setBusName] = useState('');
  const [busNumber, setBusNumber] = useState('');
  const [routeSource, setRouteSource] = useState('Mangalore');
  const [routeDest, setRouteDest] = useState('Udupi');
  const [departureTime, setDepartureTime] = useState('09:00 AM');
  const [totalSeats, setTotalSeats] = useState(30);
  const [fareInr, setFareInr] = useState(120);

  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    setSource(initialSource);
    setDestination(initialDestination);
  }, [initialSource, initialDestination]);

  useEffect(() => {
    searchBusServices(initialSource, initialDestination)
      .then(setServices)
      .catch(() => {
        // Ignore initial search error if Firestore unconfigured
      });
  }, [initialSource, initialDestination]);

  useEffect(() => {
    if (!idToken) return;
    listPassengerBusBookings(idToken)
      .then(setMyBookings)
      .catch(() => undefined);
    fetchDriverProfile(idToken)
      .then((drv) => {
        setDriverProfile(drv);
        if (drv) {
          void listDriverBusServices(idToken).then(setDriverServices).catch(() => undefined);
          void listDriverBusBookings(idToken).then(setDriverBookings).catch(() => undefined);
        }
      })
      .catch(() => undefined);
  }, [idToken]);

  const handleSearch = async (e?: React.FormEvent) => {
    e?.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const results = await searchBusServices(source, destination);
      setServices(results);
      if (results.length === 0) {
        await onSpeakResult(
          `No bus services found${source && destination ? ` from ${source} to ${destination}` : ''}. You can seed clearly labelled demonstration routes or register a driver service.`,
        );
      } else {
        const first = results[0];
        await onSpeakResult(
          `Found ${results.length} bus service${results.length > 1 ? 's' : ''}. First option: ${first.bus_name} from ${first.source} to ${first.destination} departing at ${first.departure_time} with ${first.available_seats} seats at ${first.fare_inr} rupees.`,
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Bus search failed.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleSeedDemo = async () => {
    if (!idToken) return;
    setBusy(true);
    setError(null);
    try {
      const seeded = await seedDemoBusRoutes(idToken);
      setServices(seeded);
      await onSpeakResult(
        `Loaded ${seeded.length} demonstration bus routes between Mangalore and Udupi for testing.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load demonstration routes.');
    } finally {
      setBusy(false);
    }
  };

  const handleBookService = async (svc: BusService) => {
    if (!idToken) return;
    setBusy(true);
    setError(null);
    try {
      const booking = await createBusBooking(idToken, {
        service_id: svc.id,
        passenger_name: passengerName,
        seats_requested: seatsRequested,
      });
      setMyBookings((prev) => [booking, ...prev]);
      setServices((prev) =>
        prev.map((item) =>
          item.id === svc.id
            ? { ...item, available_seats: Math.max(0, item.available_seats - seatsRequested) }
            : item,
        ),
      );
      await onSpeakResult(booking.spoken_confirmation);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Booking failed.';
      setError(msg);
      await onSpeakResult(msg);
    } finally {
      setBusy(false);
    }
  };

  const handleCancelBooking = async (bookingId: string) => {
    if (!idToken) return;
    setBusy(true);
    try {
      const cancelled = await cancelPassengerBusBooking(idToken, bookingId);
      setMyBookings((prev) => prev.map((b) => (b.id === bookingId ? cancelled : b)));
      await onSpeakResult(cancelled.spoken_confirmation);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Cancel failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleRegisterDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idToken) return;
    setBusy(true);
    setError(null);
    try {
      const drv = await registerBusDriver(idToken, {
        full_name: driverName.trim(),
        license_number: licenseNumber.trim(),
        vehicle_number: vehicleNumber.trim(),
      });
      setDriverProfile(drv);
      await onSpeakResult(`Driver registration completed for ${drv.full_name}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Driver registration failed.');
    } finally {
      setBusy(false);
    }
  };

  const handleAddService = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!idToken) return;
    setBusy(true);
    setError(null);
    try {
      const created = await createBusService(idToken, {
        bus_name: busName.trim(),
        bus_number: busNumber.trim(),
        source: routeSource.trim(),
        destination: routeDest.trim(),
        departure_time: departureTime.trim(),
        total_seats: totalSeats,
        fare_inr: fareInr,
      });
      setDriverServices((prev) => [created, ...prev]);
      setBusName('');
      setBusNumber('');
      await onSpeakResult(
        `Published bus service ${created.bus_name} from ${created.source} to ${created.destination}.`,
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not publish bus service.');
    } finally {
      setBusy(false);
    }
  };

  const handleAdjustSeats = async (svc: BusService, delta: number) => {
    if (!idToken) return;
    const nextSeats = Math.max(0, Math.min(svc.total_seats, svc.available_seats + delta));
    const updated = await updateBusService(idToken, svc.id, { available_seats: nextSeats });
    setDriverServices((prev) => prev.map((s) => (s.id === svc.id ? updated : s)));
  };

  const handleToggleActive = async (svc: BusService) => {
    if (!idToken) return;
    const updated = await updateBusService(idToken, svc.id, { active: !svc.active });
    setDriverServices((prev) => prev.map((s) => (s.id === svc.id ? updated : s)));
  };

  return (
    <section
      aria-label="Bus Booking Module"
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
            Phase 8 · Passenger &amp; Driver Bus Booking
          </p>
          <h3 className="text-2xl font-bold text-white mt-1">Voice-First Bus Services</h3>
        </div>

        <div className="flex gap-2" role="tablist" aria-label="Bus interface mode">
          <button
            type="button"
            role="tab"
            aria-selected={roleTab === 'passenger'}
            onClick={() => setRoleTab('passenger')}
            className={`min-h-[46px] rounded-xl px-5 py-2 text-base font-bold transition-colors ${
              roleTab === 'passenger'
                ? 'bg-teal-600 text-white'
                : 'border border-navy-700 bg-navy-950 text-softblue-200'
            }`}
          >
            Passenger
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={roleTab === 'driver'}
            onClick={() => setRoleTab('driver')}
            className={`min-h-[46px] rounded-xl px-5 py-2 text-base font-bold transition-colors ${
              roleTab === 'driver'
                ? 'bg-teal-600 text-white'
                : 'border border-navy-700 bg-navy-950 text-softblue-200'
            }`}
          >
            Driver Portal
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border-2 border-red-400 bg-red-950/70 p-4 text-base text-red-100">
          {error}
        </div>
      )}

      {roleTab === 'passenger' ? (
        <div className="space-y-5">
          <form onSubmit={(e) => void handleSearch(e)} className="grid gap-3 sm:grid-cols-4">
            <input
              type="text"
              aria-label="Source city"
              value={source}
              onChange={(e) => setSource(e.target.value)}
              placeholder="From (e.g. Mangalore)"
              className="min-h-[48px] rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            />
            <input
              type="text"
              aria-label="Destination city"
              value={destination}
              onChange={(e) => setDestination(e.target.value)}
              placeholder="To (e.g. Udupi)"
              className="min-h-[48px] rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            />
            <select
              aria-label="Seats requested"
              value={seatsRequested}
              onChange={(e) => setSeatsRequested(Number(e.target.value))}
              className="min-h-[48px] rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
            >
              {[1, 2, 3, 4].map((n) => (
                <option key={n} value={n}>
                  {n} {n === 1 ? 'Seat' : 'Seats'}
                </option>
              ))}
            </select>
            <button
              type="submit"
              disabled={busy}
              className="inline-flex min-h-[48px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60"
            >
              <Search className="h-5 w-5" aria-hidden="true" />
              Search Buses
            </button>
          </form>

          {services.length === 0 ? (
            <div className="rounded-xl border border-navy-700 bg-navy-950 p-5 space-y-3">
              <p className="text-base text-softblue-100">
                No active bus services found in Firestore for this route yet.
              </p>
              {idToken && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleSeedDemo()}
                  className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-400/60 bg-navy-900 px-4 py-2 text-sm font-semibold text-teal-300 hover:bg-navy-800"
                >
                  <Database className="h-4 w-4" aria-hidden="true" />
                  Load Demonstration Routes (Mangalore → Udupi)
                </button>
              )}
            </div>
          ) : (
            <ul className="space-y-3">
              {services.map((svc) => (
                <li
                  key={svc.id}
                  className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-navy-700 bg-navy-950 p-4"
                >
                  <div>
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="text-lg font-bold text-white flex items-center gap-2">
                        <Bus className="h-5 w-5 text-teal-400" aria-hidden="true" />
                        {svc.bus_name} ({svc.bus_number})
                      </p>
                      {svc.is_demonstration && (
                        <span className="rounded-full border border-softblue-300/40 bg-navy-900 px-2.5 py-0.5 text-xs font-semibold text-softblue-200">
                          Demonstration Data
                        </span>
                      )}
                    </div>
                    <p className="text-base text-softblue-100 mt-1">
                      {svc.source} → {svc.destination} · Departs <strong>{svc.departure_time}</strong>
                    </p>
                    <p className="text-sm text-teal-300">
                      {svc.available_seats}/{svc.total_seats} seats available · ₹{svc.fare_inr} per seat
                    </p>
                  </div>

                  <button
                    type="button"
                    disabled={busy || svc.available_seats < seatsRequested}
                    onClick={() => void handleBookService(svc)}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-teal-600 px-5 py-2.5 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-50"
                  >
                    <Ticket className="h-5 w-5" aria-hidden="true" />
                    Confirm &amp; Book
                  </button>
                </li>
              ))}
            </ul>
          )}

          {myBookings.length > 0 && (
            <div className="space-y-2 border-t border-navy-800 pt-4">
              <h4 className="text-lg font-bold text-white">Your Bus Bookings</h4>
              <ul className="space-y-2">
                {myBookings.map((bk) => (
                  <li
                    key={bk.id}
                    className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-navy-700 bg-navy-950 px-4 py-3 text-sm"
                  >
                    <div>
                      <p className="font-bold text-white flex items-center gap-2">
                        {bk.status === 'confirmed' ? (
                          <CheckCircle2 className="h-4 w-4 text-teal-400" aria-hidden="true" />
                        ) : (
                          <XCircle className="h-4 w-4 text-red-300" aria-hidden="true" />
                        )}
                        {bk.booking_code} — {bk.bus_name} ({bk.source} → {bk.destination})
                      </p>
                      <p className="text-softblue-200">
                        {bk.departure_time} · {bk.seats_booked} seat(s) · ₹{bk.total_fare_inr} ·{' '}
                        <strong className="uppercase">{bk.status}</strong>
                      </p>
                    </div>
                    {bk.status === 'confirmed' && (
                      <button
                        type="button"
                        disabled={busy}
                        onClick={() => void handleCancelBooking(bk.id)}
                        className="min-h-[44px] rounded-lg border border-red-400/60 bg-navy-900 px-3 py-1.5 text-sm font-semibold text-red-200"
                      >
                        Cancel Ticket
                      </button>
                    )}
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : (
        /* Driver Interface */
        <div className="space-y-5">
          {!driverProfile ? (
            <form onSubmit={(e) => void handleRegisterDriver(e)} className="grid gap-4 sm:grid-cols-3">
              <div>
                <label htmlFor="drv-name" className="block text-sm font-semibold text-softblue-100 mb-1">
                  Driver Full Name
                </label>
                <input
                  id="drv-name"
                  required
                  value={driverName}
                  onChange={(e) => setDriverName(e.target.value)}
                  className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white"
                />
              </div>
              <div>
                <label htmlFor="drv-license" className="block text-sm font-semibold text-softblue-100 mb-1">
                  License Number
                </label>
                <input
                  id="drv-license"
                  required
                  value={licenseNumber}
                  onChange={(e) => setLicenseNumber(e.target.value)}
                  placeholder="KA19-2026-001122"
                  className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white"
                />
              </div>
              <div>
                <label htmlFor="drv-vehicle" className="block text-sm font-semibold text-softblue-100 mb-1">
                  Vehicle Number
                </label>
                <input
                  id="drv-vehicle"
                  required
                  value={vehicleNumber}
                  onChange={(e) => setVehicleNumber(e.target.value)}
                  placeholder="KA-19-AB-1234"
                  className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white"
                />
              </div>
              <div className="sm:col-span-3">
                <button
                  type="submit"
                  disabled={busy}
                  className="min-h-[50px] rounded-xl bg-teal-600 px-6 py-2.5 text-base font-bold text-white hover:bg-teal-500"
                >
                  Complete Driver Registration
                </button>
              </div>
            </form>
          ) : (
            <>
              <div className="rounded-xl border border-teal-500/40 bg-navy-950 p-4 text-sm text-softblue-100">
                Registered Driver: <strong className="text-white">{driverProfile.full_name}</strong> · Vehicle{' '}
                <strong className="text-white">{driverProfile.vehicle_number}</strong> · License{' '}
                {driverProfile.license_number}
              </div>

              <form onSubmit={(e) => void handleAddService(e)} className="grid gap-3 sm:grid-cols-3 border-t border-navy-800 pt-4">
                <input
                  required
                  placeholder="Bus Name (e.g. Netravati Express)"
                  value={busName}
                  onChange={(e) => setBusName(e.target.value)}
                  className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
                <input
                  required
                  placeholder="Bus Number (e.g. KA-19-F-404)"
                  value={busNumber}
                  onChange={(e) => setBusNumber(e.target.value)}
                  className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
                <input
                  required
                  placeholder="Departure (e.g. 09:00 AM)"
                  value={departureTime}
                  onChange={(e) => setDepartureTime(e.target.value)}
                  className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
                <input
                  required
                  placeholder="Source"
                  value={routeSource}
                  onChange={(e) => setRouteSource(e.target.value)}
                  className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
                <input
                  required
                  placeholder="Destination"
                  value={routeDest}
                  onChange={(e) => setRouteDest(e.target.value)}
                  className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                />
                <div className="grid grid-cols-2 gap-2">
                  <input
                    type="number"
                    min={1}
                    max={100}
                    aria-label="Total seats"
                    value={totalSeats}
                    onChange={(e) => setTotalSeats(Number(e.target.value))}
                    className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                  />
                  <input
                    type="number"
                    min={0}
                    aria-label="Fare in INR"
                    value={fareInr}
                    onChange={(e) => setFareInr(Number(e.target.value))}
                    className="min-h-[46px] rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white"
                  />
                </div>
                <div className="sm:col-span-3">
                  <button
                    type="submit"
                    disabled={busy}
                    className="inline-flex min-h-[48px] items-center gap-2 rounded-xl bg-teal-600 px-5 py-2 text-base font-bold text-white hover:bg-teal-500"
                  >
                    <Plus className="h-4 w-4" aria-hidden="true" />
                    Publish Bus Route
                  </button>
                </div>
              </form>

              {driverServices.length > 0 && (
                <div className="space-y-2 border-t border-navy-800 pt-4">
                  <h4 className="text-base font-bold text-white">Managed Bus Routes</h4>
                  <ul className="space-y-2">
                    {driverServices.map((svc) => (
                      <li
                        key={svc.id}
                        className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-navy-700 bg-navy-950 px-4 py-3 text-sm"
                      >
                        <div>
                          <p className="font-bold text-white">
                            {svc.bus_name} ({svc.source} → {svc.destination} at {svc.departure_time})
                          </p>
                          <p className="text-softblue-200">
                            Available Seats: <strong className="text-white">{svc.available_seats}</strong>/{svc.total_seats} · Status:{' '}
                            <strong className={svc.active ? 'text-teal-400' : 'text-red-300'}>
                              {svc.active ? 'Active' : 'Paused'}
                            </strong>
                          </p>
                        </div>
                        <div className="flex gap-2">
                          <button
                            type="button"
                            onClick={() => void handleAdjustSeats(svc, -1)}
                            className="min-h-[40px] rounded-lg border border-navy-700 bg-navy-900 px-3 font-bold text-white"
                          >
                            -1 Seat
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleAdjustSeats(svc, 1)}
                            className="min-h-[40px] rounded-lg border border-navy-700 bg-navy-900 px-3 font-bold text-white"
                          >
                            +1 Seat
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleToggleActive(svc)}
                            className="min-h-[40px] rounded-lg border border-teal-400/60 bg-navy-900 px-3 font-semibold text-teal-300"
                          >
                            {svc.active ? 'Pause' : 'Activate'}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              <div className="space-y-2 border-t border-navy-800 pt-4">
                <h4 className="text-base font-bold text-white flex items-center gap-2">
                  <Users className="h-4 w-4 text-teal-400" aria-hidden="true" />
                  Passenger Bookings ({driverBookings.length})
                </h4>
                {driverBookings.length === 0 ? (
                  <p className="text-sm text-softblue-200">No passenger bookings on your buses yet.</p>
                ) : (
                  <ul className="space-y-2">
                    {driverBookings.map((bk) => (
                      <li
                        key={bk.id}
                        className="rounded-xl border border-navy-700 bg-navy-950 px-4 py-3 text-sm text-softblue-100"
                      >
                        <strong className="text-white">{bk.passenger_name}</strong> ({bk.passenger_phone}) ·{' '}
                        {bk.booking_code} · {bk.seats_booked} seat(s) · {bk.status}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </>
          )}
        </div>
      )}
    </section>
  );
};
