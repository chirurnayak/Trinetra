import type { MedicineReminder } from '../../types/healthcare';

export function formatLocalDateYYYYMMDD(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, '0');
  const d = String(date.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatLocalTimeHHMM(date: Date): string {
  const h = String(date.getHours()).padStart(2, '0');
  const m = String(date.getMinutes()).padStart(2, '0');
  return `${h}:${m}`;
}

export function isReminderDueAt(reminder: MedicineReminder, now = new Date()): boolean {
  if (!reminder.active) return false;
  const today = formatLocalDateYYYYMMDD(now);
  if (today < reminder.start_date) return false;
  if (reminder.end_date && today > reminder.end_date) return false;

  const hhmm = formatLocalTimeHHMM(now);
  return reminder.normalized_hhmm === hhmm;
}

export async function requestBrowserNotificationPermission(): Promise<NotificationPermission | 'unsupported'> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  if (Notification.permission === 'granted' || Notification.permission === 'denied') {
    return Notification.permission;
  }
  return Notification.requestPermission();
}

export function sendBrowserNotification(title: string, body: string): boolean {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission !== 'granted') {
    return false;
  }
  try {
    new Notification(title, { body });
    return true;
  } catch {
    return false;
  }
}

export class ReminderScheduler {
  private timerId: ReturnType<typeof setInterval> | null = null;
  private triggeredKeys = new Set<string>();
  private reminders: MedicineReminder[] = [];
  private readonly onTrigger: (reminder: MedicineReminder) => void;

  constructor(onTrigger: (reminder: MedicineReminder) => void) {
    this.onTrigger = onTrigger;
  }

  public setReminders(reminders: MedicineReminder[]): void {
    this.reminders = [...reminders];
  }

  public checkNow(now = new Date()): MedicineReminder[] {
    const today = formatLocalDateYYYYMMDD(now);
    const hhmm = formatLocalTimeHHMM(now);
    const due: MedicineReminder[] = [];

    for (const rem of this.reminders) {
      if (!isReminderDueAt(rem, now)) continue;
      const dedupKey = `${rem.id}:${today}:${hhmm}`;
      if (this.triggeredKeys.has(dedupKey)) continue;
      this.triggeredKeys.add(dedupKey);
      due.push(rem);
      sendBrowserNotification(
        'Trinetra Medicine Reminder',
        `Time to take ${rem.medicine_name} (${rem.reminder_time}).`,
      );
      this.onTrigger(rem);
    }

    return due;
  }

  public start(intervalMs = 30000): void {
    this.stop();
    this.checkNow();
    this.timerId = setInterval(() => {
      this.checkNow();
    }, intervalMs);
  }

  public stop(): void {
    if (this.timerId) {
      clearInterval(this.timerId);
      this.timerId = null;
    }
  }
}
