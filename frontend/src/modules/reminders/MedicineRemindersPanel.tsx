import React, { useState } from 'react';
import { Bell, BellRing, Plus, Trash2 } from 'lucide-react';
import type { MedicineReminder, ReminderFrequency } from '../../types/healthcare';
import {
  formatLocalDateYYYYMMDD,
  requestBrowserNotificationPermission,
} from './reminderScheduler';

interface MedicineRemindersPanelProps {
  reminders: MedicineReminder[];
  onCreateReminder: (payload: {
    medicine_name: string;
    reminder_time: string;
    frequency: ReminderFrequency;
    start_date: string;
    end_date?: string | null;
  }) => Promise<void>;
  onDeleteReminder: (id: string) => Promise<void>;
  onSpeakStatus: (text: string) => Promise<void>;
}

export const MedicineRemindersPanel: React.FC<MedicineRemindersPanelProps> = ({
  reminders,
  onCreateReminder,
  onDeleteReminder,
  onSpeakStatus,
}) => {
  const [medicineName, setMedicineName] = useState('');
  const [reminderTime, setReminderTime] = useState('9:00 AM');
  const [frequency, setFrequency] = useState<ReminderFrequency>('daily');
  const [startDate, setStartDate] = useState(() => formatLocalDateYYYYMMDD(new Date()));
  const [endDate, setEndDate] = useState('');
  const [notifStatus, setNotifStatus] = useState<string>(() =>
    typeof window !== 'undefined' && 'Notification' in window
      ? Notification.permission
      : 'unsupported',
  );
  const [busy, setBusy] = useState(false);

  const handleEnableNotifications = async () => {
    const res = await requestBrowserNotificationPermission();
    setNotifStatus(res);
    await onSpeakStatus(
      res === 'granted'
        ? 'Browser notifications enabled for medicine reminders.'
        : 'Browser notifications are not enabled; spoken alerts will still play while Trinetra is open.',
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!medicineName.trim() || !reminderTime.trim()) return;
    setBusy(true);
    try {
      await onCreateReminder({
        medicine_name: medicineName.trim(),
        reminder_time: reminderTime.trim(),
        frequency,
        start_date: startDate,
        end_date: endDate.trim() || null,
      });
      setMedicineName('');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section
      aria-label="Medicine Reminders"
      className="rounded-2xl border-2 border-teal-500/60 bg-navy-900 p-6 shadow-xl space-y-5"
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-bold uppercase tracking-wider text-teal-400">
            Phase 5 · Medication Schedule
          </p>
          <h3 className="text-2xl font-bold text-white mt-1">Medicine Reminders</h3>
        </div>

        <button
          type="button"
          onClick={() => void handleEnableNotifications()}
          className="inline-flex min-h-[44px] items-center gap-2 rounded-xl border border-teal-400/60 bg-navy-950 px-4 py-2 text-sm font-semibold text-teal-300 hover:bg-navy-800"
        >
          <BellRing className="h-4 w-4" aria-hidden="true" />
          Notifications: <span className="capitalize text-white">{notifStatus}</span>
        </button>
      </div>

      <form onSubmit={(e) => void handleSubmit(e)} className="grid gap-4 sm:grid-cols-2">
        <div>
          <label htmlFor="rem-med-name" className="block text-sm font-semibold text-softblue-100 mb-1">
            Medicine Name
          </label>
          <input
            id="rem-med-name"
            type="text"
            required
            value={medicineName}
            onChange={(e) => setMedicineName(e.target.value)}
            placeholder="e.g. Metformin 500mg"
            className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
          />
        </div>

        <div>
          <label htmlFor="rem-time" className="block text-sm font-semibold text-softblue-100 mb-1">
            Reminder Time
          </label>
          <input
            id="rem-time"
            type="text"
            required
            value={reminderTime}
            onChange={(e) => setReminderTime(e.target.value)}
            placeholder="e.g. 9:00 AM or 21:00"
            className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
          />
        </div>

        <div>
          <label htmlFor="rem-freq" className="block text-sm font-semibold text-softblue-100 mb-1">
            Frequency
          </label>
          <select
            id="rem-freq"
            value={frequency}
            onChange={(e) => setFrequency(e.target.value as ReminderFrequency)}
            className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-4 py-2 text-base text-white focus:border-teal-400"
          >
            <option value="daily">Daily</option>
            <option value="twice_daily">Twice Daily</option>
            <option value="weekly">Weekly</option>
            <option value="once">Once</option>
          </select>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label htmlFor="rem-start" className="block text-sm font-semibold text-softblue-100 mb-1">
              Start Date
            </label>
            <input
              id="rem-start"
              type="date"
              required
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white focus:border-teal-400"
            />
          </div>
          <div>
            <label htmlFor="rem-end" className="block text-sm font-semibold text-softblue-100 mb-1">
              End Date (Optional)
            </label>
            <input
              id="rem-end"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="min-h-[48px] w-full rounded-xl border-2 border-navy-700 bg-navy-950 px-3 py-2 text-sm text-white focus:border-teal-400"
            />
          </div>
        </div>

        <div className="sm:col-span-2">
          <button
            type="submit"
            disabled={busy}
            className="inline-flex min-h-[52px] items-center justify-center gap-2 rounded-xl bg-teal-600 px-6 py-3 text-base font-bold text-white hover:bg-teal-500 disabled:opacity-60"
          >
            <Plus className="h-5 w-5" aria-hidden="true" />
            Save Medicine Reminder
          </button>
        </div>
      </form>

      <div className="space-y-3 border-t border-navy-800 pt-4">
        <h4 className="text-lg font-bold text-white flex items-center gap-2">
          <Bell className="h-5 w-5 text-teal-400" aria-hidden="true" />
          Scheduled Reminders ({reminders.length})
        </h4>
        {reminders.length === 0 ? (
          <p className="text-base text-softblue-200">
            No reminders yet. Say “Remind me to take my medicine at 9 AM” or add one above.
          </p>
        ) : (
          <ul className="space-y-2">
            {reminders.map((rem) => (
              <li
                key={rem.id}
                className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-navy-700 bg-navy-950 px-4 py-3"
              >
                <div>
                  <p className="text-base font-bold text-white">
                    {rem.medicine_name} — {rem.reminder_time} ({rem.frequency.replace(/_/g, ' ')})
                  </p>
                  <p className="text-xs text-softblue-300">
                    Starts {rem.start_date}
                    {rem.end_date ? ` · Ends ${rem.end_date}` : ''}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => void onDeleteReminder(rem.id)}
                  aria-label={`Delete reminder for ${rem.medicine_name}`}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-lg border border-red-400/60 bg-navy-900 px-3 py-2 text-sm font-semibold text-red-200 hover:bg-red-950/60"
                >
                  <Trash2 className="h-4 w-4" aria-hidden="true" />
                  Delete
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};
