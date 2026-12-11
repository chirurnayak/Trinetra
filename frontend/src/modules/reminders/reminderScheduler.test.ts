import { describe, expect, it, vi } from 'vitest';
import type { MedicineReminder } from '../../types/healthcare';
import {
  ReminderScheduler,
  formatLocalDateYYYYMMDD,
  isReminderDueAt,
} from './reminderScheduler';

describe('Medicine ReminderScheduler (Phase 5)', () => {
  it('triggers due reminders once per scheduled minute', () => {
    const now = new Date(2026, 11, 11, 9, 0, 0); // 2026-12-11 09:00
    const today = formatLocalDateYYYYMMDD(now);

    const reminder: MedicineReminder = {
      id: 'rem-1',
      user_id: 'u-1',
      medicine_name: 'Metformin',
      reminder_time: '9 AM',
      normalized_hhmm: '09:00',
      frequency: 'daily',
      start_date: today,
      end_date: null,
      created_at: '2026-12-11T00:00:00Z',
      active: true,
    };

    expect(isReminderDueAt(reminder, now)).toBe(true);
    expect(isReminderDueAt(reminder, new Date(2026, 11, 11, 9, 1, 0))).toBe(false);

    const onTrigger = vi.fn();
    const scheduler = new ReminderScheduler(onTrigger);
    scheduler.setReminders([reminder]);

    expect(scheduler.checkNow(now)).toHaveLength(1);
    // Second check in the same minute must not duplicate
    expect(scheduler.checkNow(now)).toHaveLength(0);
    expect(onTrigger).toHaveBeenCalledTimes(1);
  });
});
