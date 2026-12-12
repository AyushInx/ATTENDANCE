/**
 * Web notification shim – safely delegates to Browser Notifications where supported.
 */

import type { ClassSlot, Subject } from '../types';

export const ATTENDANCE_CATEGORY_ID = 'ATTENDANCE_ACTION';
export const ACTION_MARK_PRESENT = 'MARK_PRESENT';
export const ACTION_MARK_ABSENT = 'MARK_ABSENT';
export const BACKGROUND_NOTIFICATION_TASK = 'ATTENDANCE_BACKGROUND_NOTIFICATION_TASK';

export function defineBackgroundNotificationTask(): void {
  // No-op on web
}

export async function requestNotificationPermissions(): Promise<boolean> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return false;
  }
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const result = await Notification.requestPermission();
    return result === 'granted';
  } catch {
    return false;
  }
}

export async function setupNotificationCategories(): Promise<void> {
  // No-op on web
}

export function computeReminderTime(
  weekday: number,
  startTime: string,
  leadMinutes: number
): { weekday: number; hour: number; minute: number } {
  const [hours, minutes] = startTime.split(':').map(Number);
  const totalMinutes = hours * 60 + minutes - leadMinutes;

  let reminderWeekday = weekday;
  let adjustedMinutes = totalMinutes;

  if (adjustedMinutes < 0) {
    adjustedMinutes += 24 * 60;
    reminderWeekday = (weekday + 6) % 7;
  }

  return {
    weekday: reminderWeekday,
    hour: Math.floor(adjustedMinutes / 60) % 24,
    minute: adjustedMinutes % 60,
  };
}

export async function scheduleAllNotifications(
  _slots: ClassSlot[],
  _subjects: Subject[],
  _leadMinutes: number = 5
): Promise<void> {
  // Weekly OS alarm scheduling is native Android/iOS only
}

export async function syncScheduledNotifications(
  _enabled: boolean,
  _leadMinutes: number
): Promise<void> {
  // No-op on web
}

export async function cancelAllNotifications(): Promise<void> {
  // No-op on web
}

export function setupNotificationResponseHandler(
  _onMarkAttendance: (
    subjectId: number,
    slotId: number,
    status: 'present' | 'absent'
  ) => void
) {
  return { remove: () => {} };
}
