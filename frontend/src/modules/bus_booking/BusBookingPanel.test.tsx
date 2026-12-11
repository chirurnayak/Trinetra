import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { BusBookingPanel } from './BusBookingPanel';

describe('BusBookingPanel (Phase 8)', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
  });

  it('searches routes, books a ticket, and switches to Driver Portal', async () => {
    const onSpeakResult = vi.fn().mockResolvedValue(undefined);
    const service = {
      id: 'svc-1',
      driver_id: 'drv-1',
      driver_name: 'Suresh',
      bus_name: 'Coastal Express (Demo)',
      bus_number: 'KA-19-D-101',
      source: 'Mangalore',
      destination: 'Udupi',
      departure_time: '08:30 AM',
      total_seats: 32,
      available_seats: 32,
      fare_inr: 120,
      active: true,
      is_demonstration: true,
      created_at: '2026-12-11T08:00:00Z',
    };

    vi.spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
      const url = String(input);
      const method = (init?.method ?? 'GET').toUpperCase();
      if (url.includes('/bus/services')) {
        return { ok: true, json: async () => [service] } as Response;
      }
      if (url.includes('/bus/bookings') && method === 'POST') {
        return {
          ok: true,
          json: async () => ({
            id: 'bk-1',
            booking_code: 'TRN-123456',
            service_id: 'svc-1',
            passenger_user_id: 'uid-1',
            passenger_name: 'Asha',
            passenger_phone: '+919876543210',
            driver_id: 'drv-1',
            bus_name: 'Coastal Express (Demo)',
            bus_number: 'KA-19-D-101',
            source: 'Mangalore',
            destination: 'Udupi',
            departure_time: '08:30 AM',
            seats_booked: 1,
            total_fare_inr: 120,
            status: 'confirmed',
            is_demonstration: true,
            spoken_confirmation: 'Bus booking confirmed. Code TRN-123456.',
            created_at: '2026-12-11T09:00:00Z',
          }),
        } as Response;
      }
      if (url.includes('/bus/driver/me')) {
        return { ok: false, status: 404, json: async () => ({}) } as Response;
      }
      return { ok: true, json: async () => [] } as Response;
    });

    render(
      <BusBookingPanel
        idToken="tok-1"
        passengerName="Asha"
        initialSource="Mangalore"
        initialDestination="Udupi"
        onSpeakResult={onSpeakResult}
      />,
    );

    await waitFor(() => {
      expect(screen.getByText(/Coastal Express \(Demo\)/i)).toBeInTheDocument();
      expect(screen.getByText('Demonstration Data')).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole('button', { name: /Confirm & Book/i }));
    await waitFor(() => {
      expect(screen.getByText(/TRN-123456/)).toBeInTheDocument();
    });
    expect(onSpeakResult).toHaveBeenCalledWith('Bus booking confirmed. Code TRN-123456.');

    fireEvent.click(screen.getByRole('tab', { name: /Driver Portal/i }));
    expect(screen.getByRole('button', { name: /Complete Driver Registration/i })).toBeInTheDocument();
  });
});
