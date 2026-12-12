import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { API_BASE_URL } from '../config/api';
import {
  exportAllData,
  restoreAllData,
  type DatabaseBackupPayload,
} from '../db/queries';
import { useAuthStore } from '../store/authStore';
import { useSubjectsStore } from '../store/subjectsStore';

export type SyncStatusState = 'synced' | 'syncing' | 'offline' | 'authExpired';

export interface SyncResult {
  ok: boolean;
  status: number;
}

interface SyncStoreState {
  status: SyncStatusState;
  isDirty: boolean;
  pendingCount: number;
  serverVersion: number;
  isInitialized: boolean;
  setSyncState: (patch: Partial<SyncStoreState>) => void;
}

const SYNC_DIRTY_KEY = 'sync_dirty_flag_v1';
const SYNC_PENDING_COUNT_KEY = 'sync_pending_count_v1';
const SYNC_VERSION_KEY = 'sync_server_version_v1';

const DEBOUNCE_MS = 600;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;

export const useSyncStore = create<SyncStoreState>((set) => ({
  status: 'synced',
  isDirty: false,
  pendingCount: 0,
  serverVersion: 0,
  isInitialized: false,
  setSyncState: (patch) => set(patch),
}));

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSync: Promise<SyncResult> | null = null;
let inFlightPull: Promise<SyncResult> | null = null;
let pendingRerun = false;
let retryAttempt = 0;
let mutationEpoch = 0;

async function readStorageItem(key: string): Promise<string | null> {
  if (Platform.OS === 'web') {
    if (typeof window === 'undefined' || !window.localStorage) return null;
    return window.localStorage.getItem(key);
  }
  return AsyncStorage.getItem(key);
}

async function writeStorageItem(key: string, value: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
    return;
  }
  await AsyncStorage.setItem(key, value);
}

async function removeStorageItem(key: string): Promise<void> {
  if (Platform.OS === 'web') {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(key);
    }
    return;
  }
  await AsyncStorage.removeItem(key);
}

export async function initializeSyncState(): Promise<{
  isDirty: boolean;
  pendingCount: number;
  serverVersion: number;
}> {
  try {
    const [dirtyRaw, countRaw, versionRaw] = await Promise.all([
      readStorageItem(SYNC_DIRTY_KEY),
      readStorageItem(SYNC_PENDING_COUNT_KEY),
      readStorageItem(SYNC_VERSION_KEY),
    ]);
    const isDirty = dirtyRaw === '1';
    const parsedCount = Number(countRaw);
    const pendingCount = isDirty
      ? Number.isFinite(parsedCount) && parsedCount > 0
        ? parsedCount
        : 1
      : 0;
    const parsedVersion = Number(versionRaw);
    const serverVersion = Number.isFinite(parsedVersion) && parsedVersion >= 0 ? parsedVersion : 0;

    useSyncStore.getState().setSyncState({
      isDirty,
      pendingCount,
      serverVersion,
      status: isDirty ? 'offline' : 'synced',
      isInitialized: true,
    });
    return { isDirty, pendingCount, serverVersion };
  } catch {
    useSyncStore.getState().setSyncState({ isInitialized: true });
    return { isDirty: false, pendingCount: 0, serverVersion: 0 };
  }
}

export function getMutationEpoch(): number {
  return mutationEpoch;
}

export function markLocalDirty(): Promise<void> {
  mutationEpoch += 1;
  const nextCount = useSyncStore.getState().pendingCount + 1;
  const prevStatus = useSyncStore.getState().status;
  useSyncStore.getState().setSyncState({
    isDirty: true,
    pendingCount: nextCount,
    status: prevStatus === 'authExpired' ? 'authExpired' : prevStatus,
  });

  return Promise.all([
    writeStorageItem(SYNC_DIRTY_KEY, '1'),
    writeStorageItem(SYNC_PENDING_COUNT_KEY, String(nextCount)),
  ])
    .then(() => undefined)
    .catch(() => {});
}

export async function clearSyncMetadata(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  pendingRerun = false;
  retryAttempt = 0;
  mutationEpoch += 1;

  useSyncStore.getState().setSyncState({
    status: 'synced',
    isDirty: false,
    pendingCount: 0,
    serverVersion: 0,
  });

  await Promise.all([
    removeStorageItem(SYNC_DIRTY_KEY),
    removeStorageItem(SYNC_PENDING_COUNT_KEY),
    removeStorageItem(SYNC_VERSION_KEY),
  ]).catch(() => {});
}

async function persistCleanState(newVersion?: number): Promise<void> {
  const version =
    typeof newVersion === 'number' && Number.isFinite(newVersion)
      ? newVersion
      : useSyncStore.getState().serverVersion;

  useSyncStore.getState().setSyncState({
    status: 'synced',
    isDirty: false,
    pendingCount: 0,
    serverVersion: version,
  });

  await Promise.all([
    writeStorageItem(SYNC_DIRTY_KEY, '0'),
    writeStorageItem(SYNC_PENDING_COUNT_KEY, '0'),
    writeStorageItem(SYNC_VERSION_KEY, String(version)),
  ]).catch(() => {});
}

function clearTimers(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
}

function scheduleRetry(): void {
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  const exp = Math.min(MAX_BACKOFF_MS, BASE_BACKOFF_MS * Math.pow(2, retryAttempt));
  const jitter = Math.floor(Math.random() * Math.max(250, exp * 0.3));
  const delay = exp + jitter;
  retryAttempt = Math.min(retryAttempt + 1, 6);

  retryTimer = setTimeout(() => {
    retryTimer = null;
    syncNow({ immediate: true }).catch(() => {});
  }, delay);
}

export async function pullCloudData(options?: {
  skipIfMutatedAfter?: number;
}): Promise<SyncResult> {
  if (inFlightPull) {
    return inFlightPull;
  }

  inFlightPull = (async (): Promise<SyncResult> => {
    const { user, token } = useAuthStore.getState();
    if (!user || !token) {
      return { ok: false, status: 401 };
    }

    const startEpoch = options?.skipIfMutatedAfter ?? mutationEpoch;
    useSyncStore.getState().setSyncState({ status: 'syncing' });

    try {
      const base = API_BASE_URL.replace(/\/+$/, '');
      const res = await fetch(`${base}/api/sync`, {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      });

      if (res.status === 401) {
        useSyncStore.getState().setSyncState({ status: 'authExpired' });
        return { ok: false, status: 401 };
      }

      if (!res.ok) {
        useSyncStore.getState().setSyncState({ status: 'offline' });
        return { ok: false, status: res.status };
      }

      const data = (await res.json()) as {
        payload?: DatabaseBackupPayload | null;
        version?: number;
      };

      const serverVersion =
        typeof data.version === 'number' && Number.isFinite(data.version)
          ? data.version
          : useSyncStore.getState().serverVersion;

      // Never overwrite local data if dirty or a mutation happened while pull was in flight
      if (useSyncStore.getState().isDirty || mutationEpoch !== startEpoch) {
        useSyncStore.getState().setSyncState({ serverVersion });
        await writeStorageItem(SYNC_VERSION_KEY, String(serverVersion)).catch(() => {});
        return { ok: true, status: res.status };
      }

      if (data.payload && Array.isArray(data.payload.subjects)) {
        restoreAllData(data.payload);
        useSubjectsStore.getState().loadSubjects();
        useSubjectsStore.getState().loadHolidays();
        await useSubjectsStore.getState().resyncNotifications();
      }

      await persistCleanState(serverVersion);
      return { ok: true, status: res.status };
    } catch (err) {
      console.warn('Pull cloud data failed (working offline):', err);
      useSyncStore.getState().setSyncState({ status: 'offline' });
      return { ok: false, status: 0 };
    } finally {
      inFlightPull = null;
    }
  })();

  return inFlightPull;
}

export async function pushCloudData(): Promise<SyncResult> {
  const { user, token } = useAuthStore.getState();
  if (!user || !token) {
    return { ok: false, status: 401 };
  }

  const pushEpoch = mutationEpoch;
  useSyncStore.getState().setSyncState({ status: 'syncing' });

  try {
    const payload = exportAllData();
    const base = API_BASE_URL.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ payload }),
    });

    if (res.status === 401) {
      clearTimers();
      useSyncStore.getState().setSyncState({ status: 'authExpired' });
      return { ok: false, status: 401 };
    }

    if (!res.ok) {
      useSyncStore.getState().setSyncState({ status: 'offline' });
      return { ok: false, status: res.status };
    }

    const data = (await res.json().catch(() => ({}))) as { version?: number };
    const nextVersion =
      typeof data.version === 'number' && Number.isFinite(data.version)
        ? data.version
        : useSyncStore.getState().serverVersion;

    retryAttempt = 0;

    if (mutationEpoch === pushEpoch) {
      await persistCleanState(nextVersion);
    } else {
      pendingRerun = true;
      useSyncStore.getState().setSyncState({ serverVersion: nextVersion });
    }

    return { ok: true, status: res.status };
  } catch (err) {
    console.warn('Push cloud data failed (working offline):', err);
    useSyncStore.getState().setSyncState({ status: 'offline' });
    return { ok: false, status: 0 };
  }
}

async function runSingleFlightPush(): Promise<SyncResult> {
  if (inFlightSync) {
    pendingRerun = true;
    return inFlightSync;
  }

  inFlightSync = (async (): Promise<SyncResult> => {
    let lastResult: SyncResult = { ok: true, status: 200 };
    try {
      do {
        pendingRerun = false;
        lastResult = await pushCloudData();

        if (!lastResult.ok) {
          if (lastResult.status === 401) {
            pendingRerun = false;
            break;
          }
          if (lastResult.status === 0 || lastResult.status >= 500) {
            scheduleRetry();
          }
          break;
        }
      } while (pendingRerun);
    } finally {
      inFlightSync = null;
    }
    return lastResult;
  })();

  return inFlightSync;
}

export function syncNow(options?: { immediate?: boolean }): Promise<SyncResult> {
  if (useSyncStore.getState().status === 'authExpired') {
    return Promise.resolve({ ok: false, status: 401 });
  }

  if (options?.immediate) {
    clearTimers();
    return runSingleFlightPush();
  }

  if (inFlightSync) {
    pendingRerun = true;
    return inFlightSync;
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  return new Promise<SyncResult>((resolve) => {
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runSingleFlightPush().then(resolve);
    }, DEBOUNCE_MS);
  });
}

export async function syncOnSessionStart(): Promise<SyncResult> {
  const { isDirty } = useSyncStore.getState().isInitialized
    ? useSyncStore.getState()
    : await initializeSyncState();

  if (isDirty) {
    const pushRes = await syncNow({ immediate: true });
    if (!pushRes.ok) {
      return pushRes;
    }
  }

  return pullCloudData({ skipIfMutatedAfter: mutationEpoch });
}
