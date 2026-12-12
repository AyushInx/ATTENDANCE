/**
 * Auth store – manages user session, token, and login/signup/reset flows.
 */

import { create } from 'zustand';
import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import type { User } from '../types';
import { API_BASE_URL } from '../config/api';
import { clearAllData } from '../db/queries';
import {
  clearSyncMetadata,
  initializeSyncState,
  useSyncStore,
} from '../services/cloudSync';
import { useSubjectsStore } from './subjectsStore';

const TOKEN_KEY = 'auth_token';
const USER_KEY = 'auth_user';

async function getStoredItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  }
  return SecureStore.getItemAsync(key);
}

async function setStoredItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
    return;
  }
  await SecureStore.setItemAsync(key, value);
}

async function deleteStoredItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
    return;
  }
  await SecureStore.deleteItemAsync(key);
}

export interface PendingAccountSwitch {
  nextUser: User;
  prevEmail: string;
  pendingCount: number;
}

interface AuthState {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  isInitialized: boolean;
  error: string | null;
  pendingAccountSwitch: PendingAccountSwitch | null;

  initialize: () => Promise<void>;
  login: (email: string, password: string, apiUrl?: string) => Promise<boolean>;
  signup: (
    name: string,
    email: string,
    password: string,
    apiUrl?: string
  ) => Promise<boolean>;
  confirmAccountSwitch: () => Promise<boolean>;
  cancelAccountSwitch: () => void;
  forgotPassword: (email: string, apiUrl?: string) => Promise<boolean>;
  verifyOtp: (email: string, otp: string, apiUrl?: string) => Promise<boolean>;
  resetPassword: (
    email: string,
    otp: string,
    password: string,
    apiUrl?: string
  ) => Promise<boolean>;
  updateName: (name: string) => Promise<boolean>;
  refreshProfile: () => Promise<void>;
  promptReauth: () => Promise<void>;
  logout: () => Promise<void>;
  clearError: () => void;
  setUser: (user: User) => void;
}

function formatAuthError(err: unknown, fallback: string): string {
  if (err instanceof TypeError) {
    return 'could not reach the server — check your internet connection';
  }
  if (err instanceof Error && err.message) {
    return err.message.toLowerCase();
  }
  return fallback;
}

function decodeBase64Url(input: string): string {
  const normalized = input.replace(/-/g, '+').replace(/_/g, '/');
  const padded = normalized.padEnd(normalized.length + ((4 - (normalized.length % 4)) % 4), '=');
  if (typeof globalThis.atob === 'function') {
    return globalThis.atob(padded);
  }
  const chars = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/=';
  let output = '';
  for (let i = 0; i < padded.length; i += 4) {
    const a = chars.indexOf(padded[i]);
    const b = chars.indexOf(padded[i + 1]);
    const c = chars.indexOf(padded[i + 2]);
    const d = chars.indexOf(padded[i + 3]);
    const triple = (a << 18) | (b << 12) | ((c & 63) << 6) | (d & 63);
    output += String.fromCharCode((triple >> 16) & 255);
    if (c !== 64) output += String.fromCharCode((triple >> 8) & 255);
    if (d !== 64) output += String.fromCharCode(triple & 255);
  }
  return output;
}

export function isJwtExpired(token: string): boolean {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return false;
    const payload = JSON.parse(decodeBase64Url(parts[1])) as { exp?: unknown };
    if (typeof payload.exp !== 'number') return false;
    return payload.exp * 1000 <= Date.now();
  } catch {
    return false;
  }
}

async function safeParseJson(res: Response): Promise<Record<string, unknown>> {
  try {
    return (await res.json()) as Record<string, unknown>;
  } catch {
    return {};
  }
}

async function resetLocalUserWorkspace(): Promise<void> {
  clearAllData();
  useSubjectsStore.getState().loadSubjects();
  useSubjectsStore.getState().loadHolidays();
  useSubjectsStore.setState({ lastUndo: null });
  await clearSyncMetadata();
}

async function applyAuthenticatedUser(
  rawUser: { id: string; name: string; email: string },
  token: string,
  currentUser: User | null,
  set: (partial: Partial<AuthState>) => void
): Promise<boolean> {
  const user: User = {
    id: rawUser.id,
    name: rawUser.name,
    email: rawUser.email,
    token,
  };
  const prevUserStr = await getStoredItem(USER_KEY);
  const prevUser = prevUserStr ? (JSON.parse(prevUserStr) as User) : currentUser;
  const syncState = useSyncStore.getState().isInitialized
    ? useSyncStore.getState()
    : await initializeSyncState();

  if (prevUser && prevUser.id !== rawUser.id) {
    if (syncState.isDirty) {
      set({
        isLoading: false,
        pendingAccountSwitch: {
          nextUser: user,
          prevEmail: prevUser.email,
          pendingCount: syncState.pendingCount,
        },
      });
      return false;
    }
    await resetLocalUserWorkspace();
  }

  await setStoredItem(TOKEN_KEY, token);
  await setStoredItem(USER_KEY, JSON.stringify(user));
  const { isDirty } = useSyncStore.getState();
  useSyncStore.getState().setSyncState({ status: isDirty ? 'offline' : 'synced' });
  set({ user, token, isLoading: false, pendingAccountSwitch: null });
  return true;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: null,
  token: null,
  isLoading: false,
  isInitialized: false,
  error: null,
  pendingAccountSwitch: null,

  initialize: async () => {
    try {
      const tokenStr = await getStoredItem(TOKEN_KEY);
      const userStr = await getStoredItem(USER_KEY);

      if (tokenStr && userStr) {
        const user = JSON.parse(userStr) as User;
        if (isJwtExpired(tokenStr)) {
          useSyncStore.getState().setSyncState({ status: 'authExpired' });
        }
        set({ user, token: tokenStr, isInitialized: true });
      } else {
        set({ isInitialized: true });
      }
    } catch {
      set({ isInitialized: true });
    }
  },

  login: async (email, password, apiUrl = API_BASE_URL) => {
    set({ isLoading: true, error: null, pendingAccountSwitch: null });
    try {
      const base = (apiUrl || API_BASE_URL).replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), password }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'invalid email or password'
        );
      }

      const rawUser = data.user as { id: string; name: string; email: string };
      const token = String(data.token ?? '');
      return await applyAuthenticatedUser(rawUser, token, get().user, set);
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'unable to sign in right now'),
      });
      return false;
    }
  },

  signup: async (name, email, password, apiUrl = API_BASE_URL) => {
    set({ isLoading: true, error: null, pendingAccountSwitch: null });
    try {
      const base = (apiUrl || API_BASE_URL).replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/signup`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: name.trim(),
          email: email.trim(),
          password,
        }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'could not create account'
        );
      }

      const rawUser = data.user as { id: string; name: string; email: string };
      const token = String(data.token ?? '');
      return await applyAuthenticatedUser(rawUser, token, get().user, set);
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'unable to sign up right now'),
      });
      return false;
    }
  },

  confirmAccountSwitch: async () => {
    const pending = get().pendingAccountSwitch;
    if (!pending) return false;
    set({ isLoading: true, error: null });
    await resetLocalUserWorkspace();

    await setStoredItem(TOKEN_KEY, pending.nextUser.token);
    await setStoredItem(USER_KEY, JSON.stringify(pending.nextUser));
    set({
      user: pending.nextUser,
      token: pending.nextUser.token,
      pendingAccountSwitch: null,
      isLoading: false,
    });
    return true;
  },

  cancelAccountSwitch: () => {
    set({ pendingAccountSwitch: null });
  },

  forgotPassword: async (email, apiUrl = API_BASE_URL) => {
    set({ isLoading: true, error: null });
    try {
      const base = (apiUrl || API_BASE_URL).replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/forgot-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim() }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'failed to send code'
        );
      }
      set({ isLoading: false });
      return true;
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'failed to send reset code'),
      });
      return false;
    }
  },

  verifyOtp: async (email, otp, apiUrl = API_BASE_URL) => {
    set({ isLoading: true, error: null });
    try {
      const base = (apiUrl || API_BASE_URL).replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/verify-otp`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), otp: otp.trim() }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'invalid or expired code'
        );
      }
      set({ isLoading: false });
      return true;
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'invalid or expired code'),
      });
      return false;
    }
  },

  resetPassword: async (email, otp, password, apiUrl = API_BASE_URL) => {
    set({ isLoading: true, error: null });
    try {
      const base = (apiUrl || API_BASE_URL).replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/reset-password`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: email.trim(), otp: otp.trim(), password }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'failed to reset password'
        );
      }
      set({ isLoading: false });
      return true;
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'failed to reset password'),
      });
      return false;
    }
  },

  updateName: async (name) => {
    const trimmed = name.trim();
    if (!trimmed) {
      set({ error: 'name cannot be empty' });
      return false;
    }

    const { token, user: currentUser } = get();
    if (!token || !currentUser) {
      set({ error: 'please sign in again' });
      return false;
    }

    set({ isLoading: true, error: null });
    try {
      const base = API_BASE_URL.replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/profile`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ name: trimmed }),
      });
      const data = await safeParseJson(res);
      if (!res.ok) {
        throw new Error(
          typeof data.message === 'string' ? data.message : 'could not update name'
        );
      }

      const rawUser = data.user as { id: string; name: string; email: string };
      const updatedUser: User = {
        id: rawUser.id,
        name: rawUser.name,
        email: rawUser.email,
        token,
      };
      await setStoredItem(USER_KEY, JSON.stringify(updatedUser));
      set({ user: updatedUser, isLoading: false });
      return true;
    } catch (e: unknown) {
      set({
        isLoading: false,
        error: formatAuthError(e, 'could not update name'),
      });
      return false;
    }
  },

  refreshProfile: async () => {
    const { token } = get();
    if (!token) return;

    try {
      const base = API_BASE_URL.replace(/\/+$/, '');
      const res = await fetch(`${base}/api/auth/me`, {
        headers: { Authorization: `Bearer ${token}` },
      });
      if (res.status === 401) {
        useSyncStore.getState().setSyncState({ status: 'authExpired' });
        return;
      }
      if (!res.ok) return;
      const data = await safeParseJson(res);
      const rawUser = data.user as { id?: string; name?: string; email?: string } | undefined;
      if (rawUser?.id && rawUser?.name && rawUser?.email) {
        const updatedUser: User = {
          id: rawUser.id,
          name: rawUser.name,
          email: rawUser.email,
          token,
        };
        await setStoredItem(USER_KEY, JSON.stringify(updatedUser));
        set({ user: updatedUser });
      }
    } catch {
      // Offline — keep cached user
    }
  },

  promptReauth: async () => {
    await deleteStoredItem(TOKEN_KEY);
    set({ token: null });
  },

  logout: async () => {
    await deleteStoredItem(TOKEN_KEY);
    await deleteStoredItem(USER_KEY);
    await resetLocalUserWorkspace();
    set({ user: null, token: null, pendingAccountSwitch: null });
  },

  clearError: () => set({ error: null }),
  setUser: (user) => set({ user }),
}));
