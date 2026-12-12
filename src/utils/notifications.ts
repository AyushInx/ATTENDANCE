/**
 * Notification scheduler and background action handler for class reminders.
 */

import * as Notifications from 'expo-notifications';
import { AndroidImportance } from 'expo-notifications';
import * as TaskManager from 'expo-task-manager';
import { Platform } from 'react-native';
import type { ClassSlot, Subject } from '../types';
import { colors } from '../theme/colors';
import { formatTime, toDateString } from './date';
import { initializeDb } from '../db';
import * as queries from '../db/queries';
import {
  initializeSyncState,
  syncNow,
  syncOutboxChanged,
} from '../services/cloudSync';
import { useAuthStore } from '../store/authStore';

export const ATTENDANCE_CATEGORY_ID = 'ATTENDANCE_ACTION';
export const ACTION_MARK_PRESENT = 'MARK_PRESENT';
export const ACTION_MARK_ABSENT = 'MARK_ABSENT';
export const BACKGROUND_NOTIFICATION_TASK = 'ATTENDANCE_BACKGROUND_NOTIFICATION_TASK';

let isBackgroundTaskDefined = false;

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldShowAlert: true,
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

interface NotificationActionPayload {
  type?: string;
  slotId?: number;
  subjectId?: number;
  slotClientId?: string;
  subjectClientId?: string;
}

async function handleBackgroundNotificationResponse(
  response: Notifications.NotificationResponse
): Promise<void> {
  const actionId = response.actionIdentifier;
  if (actionId !== ACTION_MARK_PRESENT && actionId !== ACTION_MARK_ABSENT) {
    return;
  }

  const rawData = response.notification.request.content.data as NotificationActionPayload | undefined;
  if (
    rawData?.type !== 'class_reminder' ||
    (!rawData.subjectId && !rawData.subjectClientId) ||
    (!rawData.slotId && !rawData.slotClientId)
  ) {
    return;
  }

  const status = actionId === ACTION_MARK_PRESENT ? 'present' : 'absent';
  await initializeDb();

  let resolvedSubjectId = rawData.subjectId ? Number(rawData.subjectId) : 0;
  let resolvedSlotId = rawData.slotId ? Number(rawData.slotId) : 0;

  if (rawData.subjectClientId) {
    const matchedSubject = queries
      .getAllSubjects(true)
      .find((s) => s.clientId === rawData.subjectClientId);
    if (matchedSubject) resolvedSubjectId = matchedSubject.id;
  }
  if (rawData.slotClientId) {
    const matchedSlot = queries
      .getAllSlots()
      .find((sl) => sl.clientId === rawData.slotClientId);
    if (matchedSlot) resolvedSlotId = matchedSlot.id;
  }

  if (!resolvedSubjectId || !resolvedSlotId) {
    return;
  }

  queries.upsertRecord({
    slotId: resolvedSlotId,
    subjectId: resolvedSubjectId,
    slotClientId: rawData.slotClientId,
    subjectClientId: rawData.subjectClientId,
    date: toDateString(new Date()),
    status,
    isExtra: false,
    note: '',
  });

  if (!useAuthStore.getState().isInitialized) {
    await useAuthStore.getState().initialize();
  }
  await initializeSyncState();
  syncOutboxChanged();
  await syncNow({ immediate: true }).catch(() => {});

  try {
    await Notifications.dismissNotificationAsync(response.notification.request.identifier);
  } catch {
    // Ignore dismissal failure on unsupported environments
  }
}

/**
 * Defines the background notification task in module scope.
 * Must be called from the entry file before React renders.
 */
export function defineBackgroundNotificationTask(): void {
  if (isBackgroundTaskDefined) return;
  isBackgroundTaskDefined = true;

  try {
    TaskManager.defineTask<Notifications.NotificationTaskPayload>(
      BACKGROUND_NOTIFICATION_TASK,
      async ({ data, error }) => {
        if (error || !data || !('actionIdentifier' in data)) {
          return Notifications.BackgroundNotificationTaskResult.NoData;
        }
        try {
          await handleBackgroundNotificationResponse(data);
          return Notifications.BackgroundNotificationTaskResult.NewData;
        } catch {
          return Notifications.BackgroundNotificationTaskResult.Failed;
        }
      }
    );
  } catch {
    // TaskManager may not be available in all test/web environments
  }
}

/**
 * Request notification permissions gracefully without throwing if denied.
 */
export async function requestNotificationPermissions(): Promise<boolean> {
  try {
    const { status: existingStatus } = await Notifications.getPermissionsAsync();
    let finalStatus = existingStatus;

    if (existingStatus !== 'granted') {
      const { status } = await Notifications.requestPermissionsAsync();
      finalStatus = status;
    }

    if (finalStatus !== 'granted') {
      return false;
    }

    if (Platform.OS === 'android') {
      await Notifications.setNotificationChannelAsync('class-reminders', {
        name: 'Class Reminders',
        importance: AndroidImportance.HIGH,
        vibrationPattern: [0, 250, 250, 250],
        lightColor: colors.primary,
      });
    }

    return true;
  } catch {
    return false;
  }
}

/**
 * Define notification action categories with Present/Absent buttons that run without foregrounding.
 */
export async function setupNotificationCategories(): Promise<void> {
  try {
    await Notifications.setNotificationCategoryAsync(ATTENDANCE_CATEGORY_ID, [
      {
        identifier: ACTION_MARK_PRESENT,
        buttonTitle: 'Present',
        options: { opensAppToForeground: false },
      },
      {
        identifier: ACTION_MARK_ABSENT,
        buttonTitle: 'Absent',
        options: { opensAppToForeground: false },
      },
    ]);

    if (Platform.OS === 'android') {
      await Notifications.registerTaskAsync(BACKGROUND_NOTIFICATION_TASK);
    }
  } catch {
    // Graceful no-op on unsupported runtimes
  }
}

/**
 * Compute reminder weekday/hour/minute accounting for midnight wraparound.
 */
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

/**
 * Schedule weekly notifications for all active class slots.
 */
export async function scheduleAllNotifications(
  slots: ClassSlot[],
  subjects: Subject[],
  leadMinutes: number = 5
): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();

    for (const slot of slots) {
      const subject = subjects.find((s) => s.id === slot.subjectId);
      if (!subject || subject.archived) continue;

      const reminder = computeReminderTime(slot.weekday, slot.startTime, leadMinutes);

      await Notifications.scheduleNotificationAsync({
        content: {
          title: `${subject.name} starting soon`,
          body: `${formatTime(slot.startTime)} – ${formatTime(slot.endTime)}${
            subject.room ? ` in ${subject.room}` : ''
          }`,
          categoryIdentifier: ATTENDANCE_CATEGORY_ID,
          color: colors.primaryDeep,
          data: {
            slotId: slot.id,
            subjectId: subject.id,
            slotClientId: slot.clientId,
            subjectClientId: subject.clientId,
            type: 'class_reminder',
          },
          sound: 'default',
        },
        trigger: {
          type: Notifications.SchedulableTriggerInputTypes.WEEKLY,
          weekday: reminder.weekday + 1, // Expo Notifications: 1 = Sunday ... 7 = Saturday
          hour: reminder.hour,
          minute: reminder.minute,
          channelId: 'class-reminders',
        },
      });
    }
  } catch {
    // Fail gracefully if permissions or native notifications are unavailable
  }
}

/**
 * Sync scheduled notifications based on current DB slots/subjects and settings.
 */
export async function syncScheduledNotifications(
  enabled: boolean,
  leadMinutes: number
): Promise<void> {
  if (!enabled) {
    await cancelAllNotifications();
    return;
  }

  const hasPermission = await requestNotificationPermissions();
  if (!hasPermission) {
    return;
  }

  await setupNotificationCategories();
  const rawSubjects = queries.getAllSubjects(false);
  const subjects: Subject[] = rawSubjects.map((s) => ({
    ...s,
    archived: Boolean(s.archived),
  }));
  const slots = queries.getAllSlots() as ClassSlot[];
  await scheduleAllNotifications(slots, subjects, leadMinutes);
}

/**
 * Cancel all scheduled notifications.
 */
export async function cancelAllNotifications(): Promise<void> {
  try {
    await Notifications.cancelAllScheduledNotificationsAsync();
  } catch {
    // Ignore when unsupported
  }
}

/**
 * Handle notification action taps while app is active/mounted.
 */
export function setupNotificationResponseHandler(
  onMarkAttendance: (
    subjectId: number,
    slotId: number,
    status: 'present' | 'absent'
  ) => void
) {
  const subscription = Notifications.addNotificationResponseReceivedListener(
    (response) => {
      const data = response.notification.request.content.data as NotificationActionPayload | undefined;
      const actionId = response.actionIdentifier;

      if (data?.type === 'class_reminder' && data.slotId && data.subjectId) {
        if (actionId === ACTION_MARK_PRESENT) {
          onMarkAttendance(Number(data.subjectId), Number(data.slotId), 'present');
          Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => {});
        } else if (actionId === ACTION_MARK_ABSENT) {
          onMarkAttendance(Number(data.subjectId), Number(data.slotId), 'absent');
          Notifications.dismissNotificationAsync(response.notification.request.identifier).catch(() => {});
        }
      }
    }
  );

  return subscription;
}
