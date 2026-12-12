/**
 * Settings store – manages app preferences and notification synchronization.
 */

import { create } from 'zustand';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { syncScheduledNotifications } from '../utils/notifications';
import { API_BASE_URL } from '../config/api';

interface SettingsState {
  reminderLeadMinutes: number;
  notificationsEnabled: boolean;
  apiUrl: string;
  isLoading: boolean;

  initialize: () => Promise<void>;
  setReminderLead: (minutes: number) => Promise<void>;
  setNotificationsEnabled: (enabled: boolean) => Promise<void>;
}

const SETTINGS_KEY = 'app_settings';

export const useSettingsStore = create<SettingsState>((set, get) => ({
  reminderLeadMinutes: 5,
  notificationsEnabled: true,
  apiUrl: API_BASE_URL,
  isLoading: false,

  initialize: async () => {
    try {
      const stored = await AsyncStorage.getItem(SETTINGS_KEY);
      if (stored) {
        const parsed = JSON.parse(stored) as Partial<{
          reminderLeadMinutes: number;
          notificationsEnabled: boolean;
        }>;
        set({
          reminderLeadMinutes: parsed.reminderLeadMinutes ?? 5,
          notificationsEnabled: parsed.notificationsEnabled ?? true,
          apiUrl: API_BASE_URL,
        });
      }
    } catch {
      // Use defaults
    }
  },

  setReminderLead: async (minutes) => {
    set({ reminderLeadMinutes: minutes });
    await _persist(get());
    const { notificationsEnabled } = get();
    await syncScheduledNotifications(notificationsEnabled, minutes);
  },

  setNotificationsEnabled: async (enabled) => {
    set({ notificationsEnabled: enabled });
    await _persist(get());
    const { reminderLeadMinutes } = get();
    await syncScheduledNotifications(enabled, reminderLeadMinutes);
  },
}));

async function _persist(state: SettingsState) {
  await AsyncStorage.setItem(
    SETTINGS_KEY,
    JSON.stringify({
      reminderLeadMinutes: state.reminderLeadMinutes,
      notificationsEnabled: state.notificationsEnabled,
    })
  );
}
