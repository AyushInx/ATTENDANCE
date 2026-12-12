import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';
import { create } from 'zustand';
import { API_BASE_URL } from '../config/api';
import {
  applyIncomingChanges,
  clearOutbox,
  enqueueAllActiveToOutbox,
  exportAllData,
  getOutboxCount,
  getOutboxItems,
  purgeAckedTombstones,
  removeOutboxOpsByIds,
  restoreAllData,
  type DatabaseBackupPayload,
  type IncomingSyncChange,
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
  cursor: number;
  serverVersion: number;
  isInitialized: boolean;
  setSyncState: (patch: Partial<SyncStoreState>) => void;
}

const LEGACY_SYNC_DIRTY_KEY = 'sync_dirty_flag_v1';
const LEGACY_SYNC_PENDING_COUNT_KEY = 'sync_pending_count_v1';
const SYNC_VERSION_KEY = 'sync_server_version_v1';
const SYNC_CURSOR_KEY = 'sync_delta_cursor_v2';

const DEBOUNCE_MS = 600;
const BASE_BACKOFF_MS = 1000;
const MAX_BACKOFF_MS = 30000;
const DELTA_BATCH_LIMIT = 200;
const DELTA_PULL_LIMIT = 500;
const REFRESH_THROTTLE_MS = 3000;
const MAX_CONFLICT_RETRIES = 2;

export function isSyncV2Enabled(): boolean {
  return process.env.EXPO_PUBLIC_SYNC_V2 !== 'false';
}

export const useSyncStore = create<SyncStoreState>((set) => ({
  status: 'synced',
  isDirty: false,
  pendingCount: 0,
  cursor: 0,
  serverVersion: 0,
  isInitialized: false,
  setSyncState: (patch) => set(patch),
}));

let debounceTimer: ReturnType<typeof setTimeout> | null = null;
let debounceWaiters: ((res: SyncResult) => void)[] = [];
let retryTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightSync: Promise<SyncResult> | null = null;
let inFlightPull: Promise<SyncResult> | null = null;
let pendingRerun = false;
let retryAttempt = 0;
let lastPullAt = 0;
let serverKillSwitchActive = false;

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

export function refreshOutboxState(): { isDirty: boolean; pendingCount: number } {
  let pendingCount = 0;
  try {
    pendingCount = getOutboxCount();
  } catch {
    pendingCount = 0;
  }
  const isDirty = pendingCount > 0;
  const prevStatus = useSyncStore.getState().status;
  useSyncStore.getState().setSyncState({
    isDirty,
    pendingCount,
    status: isDirty
      ? prevStatus === 'authExpired'
        ? 'authExpired'
        : prevStatus === 'syncing'
          ? 'syncing'
          : 'offline'
      : prevStatus === 'authExpired'
        ? 'authExpired'
        : 'synced',
  });
  return { isDirty, pendingCount };
}

export function syncOutboxChanged(): void {
  refreshOutboxState();
}

export async function initializeSyncState(): Promise<{
  isDirty: boolean;
  pendingCount: number;
  cursor: number;
  serverVersion: number;
}> {
  try {
    const [legacyDirtyRaw, versionRaw, cursorRaw] = await Promise.all([
      readStorageItem(LEGACY_SYNC_DIRTY_KEY),
      readStorageItem(SYNC_VERSION_KEY),
      readStorageItem(SYNC_CURSOR_KEY),
    ]);

    let pendingCount = getOutboxCount();
    if (pendingCount === 0 && legacyDirtyRaw === '1') {
      enqueueAllActiveToOutbox();
      pendingCount = getOutboxCount();
    }

    if (legacyDirtyRaw !== null) {
      await Promise.all([
        removeStorageItem(LEGACY_SYNC_DIRTY_KEY),
        removeStorageItem(LEGACY_SYNC_PENDING_COUNT_KEY),
      ]).catch(() => {});
    }

    const isDirty = pendingCount > 0;
    const parsedVersion = Number(versionRaw);
    const serverVersion =
      Number.isFinite(parsedVersion) && parsedVersion >= 0 ? parsedVersion : 0;
    const parsedCursor = Number(cursorRaw);
    const cursor =
      Number.isFinite(parsedCursor) && parsedCursor >= 0 ? parsedCursor : 0;

    useSyncStore.getState().setSyncState({
      isDirty,
      pendingCount,
      cursor,
      serverVersion,
      status: isDirty ? 'offline' : 'synced',
      isInitialized: true,
    });
    return { isDirty, pendingCount, cursor, serverVersion };
  } catch {
    useSyncStore.getState().setSyncState({ isInitialized: true });
    return { isDirty: false, pendingCount: 0, cursor: 0, serverVersion: 0 };
  }
}

export async function clearSyncMetadata(): Promise<void> {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (debounceWaiters.length > 0) {
    const waiters = debounceWaiters;
    debounceWaiters = [];
    for (const resolve of waiters) {
      resolve({ ok: false, status: 0 });
    }
  }
  if (retryTimer) {
    clearTimeout(retryTimer);
    retryTimer = null;
  }
  pendingRerun = false;
  retryAttempt = 0;
  lastPullAt = 0;
  serverKillSwitchActive = false;

  try {
    clearOutbox();
  } catch {
  }

  useSyncStore.getState().setSyncState({
    status: 'synced',
    isDirty: false,
    pendingCount: 0,
    cursor: 0,
    serverVersion: 0,
  });

  await Promise.all([
    removeStorageItem(LEGACY_SYNC_DIRTY_KEY),
    removeStorageItem(LEGACY_SYNC_PENDING_COUNT_KEY),
    removeStorageItem(SYNC_VERSION_KEY),
    removeStorageItem(SYNC_CURSOR_KEY),
  ]).catch(() => {});
}

async function persistServerVersion(version: number): Promise<void> {
  useSyncStore.getState().setSyncState({ serverVersion: version });
  await writeStorageItem(SYNC_VERSION_KEY, String(version)).catch(() => {});
}

async function persistCursor(cursor: number): Promise<void> {
  useSyncStore.getState().setSyncState({ cursor });
  await writeStorageItem(SYNC_CURSOR_KEY, String(cursor)).catch(() => {});
}

function clearTimers(): void {
  if (debounceTimer) {
    clearTimeout(debounceTimer);
    debounceTimer = null;
  }
  if (debounceWaiters.length > 0) {
    const waiters = debounceWaiters;
    debounceWaiters = [];
    for (const resolve of waiters) {
      resolve({ ok: false, status: 0 });
    }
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

async function pullDeltaLoop(initialHasMore = true): Promise<SyncResult> {
  const { user, token } = useAuthStore.getState();
  if (!user || !token) {
    return { ok: false, status: 401 };
  }

  const base = API_BASE_URL.replace(/\/+$/, '');
  let cursor = useSyncStore.getState().cursor;
  let hasMore = initialHasMore;

  while (hasMore) {
    const res = await fetch(
      `${base}/api/sync/pull?cursor=${encodeURIComponent(String(cursor))}&limit=${DELTA_PULL_LIMIT}`,
      {
        method: 'GET',
        headers: {
          Authorization: `Bearer ${token}`,
        },
      }
    );

    if (res.status === 401) {
      clearTimers();
      useSyncStore.getState().setSyncState({ status: 'authExpired' });
      return { ok: false, status: 401 };
    }

    if (res.status === 410 || res.status === 503) {
      const body = (await res.json().catch(() => ({}))) as { syncV2Disabled?: boolean };
      if (body.syncV2Disabled) {
        serverKillSwitchActive = true;
        return pullV1Blob();
      }
    }

    if (!res.ok) {
      useSyncStore.getState().setSyncState({ status: 'offline' });
      return { ok: false, status: res.status };
    }

    const data = (await res.json()) as {
      newCursor?: number;
      hasMore?: boolean;
      changes?: IncomingSyncChange[];
    };

    const changes = Array.isArray(data.changes) ? data.changes : [];
    if (changes.length > 0) {
      const applied = applyIncomingChanges(changes);
      await useSubjectsStore.getState().refreshSyncedSlices(applied);
    }

    const nextCursor =
      typeof data.newCursor === 'number' && Number.isFinite(data.newCursor)
        ? data.newCursor
        : cursor;
    cursor = nextCursor;
    await persistCursor(nextCursor);
    hasMore = Boolean(data.hasMore);
  }

  lastPullAt = Date.now();
  if (getOutboxCount() === 0) {
    try {
      purgeAckedTombstones();
    } catch {
    }
  }
  refreshOutboxState();
  return { ok: true, status: 200 };
}

async function pullV1Blob(): Promise<SyncResult> {
  const { user, token } = useAuthStore.getState();
  if (!user || !token) {
    return { ok: false, status: 401 };
  }

  if (getOutboxCount() > 0) {
    refreshOutboxState();
    return { ok: true, status: 200 };
  }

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

    if (getOutboxCount() > 0) {
      await persistServerVersion(serverVersion);
      refreshOutboxState();
      return { ok: true, status: res.status };
    }

    if (data.payload && Array.isArray(data.payload.subjects)) {
      restoreAllData(data.payload);
      useSubjectsStore.getState().loadSubjects();
      useSubjectsStore.getState().loadHolidays();
      await useSubjectsStore.getState().resyncNotifications();
    }

    lastPullAt = Date.now();
    await persistServerVersion(serverVersion);
    refreshOutboxState();
    return { ok: true, status: res.status };
  } catch (err) {
    console.warn('Pull cloud data failed (working offline):', err);
    useSyncStore.getState().setSyncState({ status: 'offline' });
    return { ok: false, status: 0 };
  }
}

export async function pullCloudData(): Promise<SyncResult> {
  if (inFlightPull) {
    return inFlightPull;
  }

  inFlightPull = (async (): Promise<SyncResult> => {
    const { user, token } = useAuthStore.getState();
    if (!user || !token) {
      return { ok: false, status: 401 };
    }

    if (getOutboxCount() > 0) {
      refreshOutboxState();
      return { ok: true, status: 200 };
    }

    useSyncStore.getState().setSyncState({ status: 'syncing' });

    try {
      if (!isSyncV2Enabled() || serverKillSwitchActive) {
        return await pullV1Blob();
      }
      return await pullDeltaLoop(true);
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

function mergeBackupPayloads(
  server: DatabaseBackupPayload,
  local: DatabaseBackupPayload
): DatabaseBackupPayload {
  const maxId = (items: { id: number }[]) =>
    items.reduce((max, item) => Math.max(max, item.id), 0);

  let nextSubjectId = Math.max(maxId(local.subjects), maxId(server.subjects)) + 1;
  let nextSlotId = Math.max(maxId(local.classSlots), maxId(server.classSlots)) + 1;
  let nextRecId =
    Math.max(maxId(local.attendanceRecords), maxId(server.attendanceRecords)) + 1;
  let nextHolidayId = Math.max(maxId(local.holidays), maxId(server.holidays)) + 1;

  const subjects = [...local.subjects];
  const subjectKeyToId = new Map<string, number>();
  for (const s of local.subjects) {
    subjectKeyToId.set(`${s.name.trim().toLowerCase()}|${s.type}`, s.id);
  }
  const serverToMergedSubjectId = new Map<number, number>();
  for (const s of server.subjects) {
    const key = `${s.name.trim().toLowerCase()}|${s.type}`;
    const existingId = subjectKeyToId.get(key);
    if (existingId !== undefined) {
      serverToMergedSubjectId.set(s.id, existingId);
    } else {
      const assignedId = !subjects.some((x) => x.id === s.id)
        ? s.id
        : nextSubjectId++;
      subjects.push({ ...s, id: assignedId });
      subjectKeyToId.set(key, assignedId);
      serverToMergedSubjectId.set(s.id, assignedId);
    }
  }

  const classSlots = [...local.classSlots];
  const slotKeyToId = new Map<string, number>();
  for (const sl of local.classSlots) {
    slotKeyToId.set(`${sl.subjectId}|${sl.weekday}|${sl.startTime}|${sl.endTime}`, sl.id);
  }
  const serverToMergedSlotId = new Map<number, number>();
  for (const sl of server.classSlots) {
    const mergedSubjectId = serverToMergedSubjectId.get(sl.subjectId);
    if (mergedSubjectId === undefined) continue;
    const key = `${mergedSubjectId}|${sl.weekday}|${sl.startTime}|${sl.endTime}`;
    const existingSlotId = slotKeyToId.get(key);
    if (existingSlotId !== undefined) {
      serverToMergedSlotId.set(sl.id, existingSlotId);
    } else {
      const assignedSlotId = !classSlots.some((x) => x.id === sl.id) ? sl.id : nextSlotId++;
      classSlots.push({ ...sl, id: assignedSlotId, subjectId: mergedSubjectId });
      slotKeyToId.set(key, assignedSlotId);
      serverToMergedSlotId.set(sl.id, assignedSlotId);
    }
  }

  const attendanceRecords = [...local.attendanceRecords];
  const recKeys = new Set<string>();
  for (const r of local.attendanceRecords) {
    const key =
      r.slotId !== null
        ? `slot|${r.subjectId}|${r.slotId}|${r.date}`
        : `extra|${r.subjectId}|${r.date}|${r.note}`;
    recKeys.add(key);
  }
  for (const r of server.attendanceRecords) {
    const mergedSubjectId = serverToMergedSubjectId.get(r.subjectId);
    if (mergedSubjectId === undefined) continue;
    const mergedSlotId =
      r.slotId !== null ? (serverToMergedSlotId.get(r.slotId) ?? null) : null;
    if (r.slotId !== null && mergedSlotId === null) continue;
    const key =
      mergedSlotId !== null
        ? `slot|${mergedSubjectId}|${mergedSlotId}|${r.date}`
        : `extra|${mergedSubjectId}|${r.date}|${r.note}`;
    if (!recKeys.has(key)) {
      const assignedRecId = !attendanceRecords.some((x) => x.id === r.id)
        ? r.id
        : nextRecId++;
      attendanceRecords.push({
        ...r,
        id: assignedRecId,
        subjectId: mergedSubjectId,
        slotId: mergedSlotId,
      });
      recKeys.add(key);
    }
  }

  const holidays = [...local.holidays];
  const holidayDates = new Set(local.holidays.map((h) => h.date));
  for (const h of server.holidays) {
    if (!holidayDates.has(h.date)) {
      const assignedId = !holidays.some((x) => x.id === h.id) ? h.id : nextHolidayId++;
      holidays.push({ ...h, id: assignedId });
      holidayDates.add(h.date);
    }
  }

  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    subjects,
    classSlots,
    attendanceRecords,
    holidays,
  };
}

async function pushV1Blob(conflictAttempt = 0): Promise<SyncResult> {
  const { user, token, pendingAccountSwitch } = useAuthStore.getState();
  if (!user || !token) {
    return { ok: false, status: 401 };
  }
  if (pendingAccountSwitch) {
    return { ok: false, status: 409 };
  }

  const outboxSnapshot = getOutboxItems(500);
  const ackCandidateOpIds = outboxSnapshot.map((item) => item.opId);
  useSyncStore.getState().setSyncState({ status: 'syncing' });

  try {
    const payload = exportAllData();
    const baseVersion = useSyncStore.getState().serverVersion;
    const base = API_BASE_URL.replace(/\/+$/, '');
    const res = await fetch(`${base}/api/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify({ payload, baseVersion }),
    });

    if (res.status === 401) {
      clearTimers();
      useSyncStore.getState().setSyncState({ status: 'authExpired' });
      return { ok: false, status: 401 };
    }

    if (res.status === 409) {
      const conflictData = (await res.json().catch(() => ({}))) as {
        version?: number;
        payload?: DatabaseBackupPayload | null;
      };
      const serverVersion =
        typeof conflictData.version === 'number' && Number.isFinite(conflictData.version)
          ? conflictData.version
          : useSyncStore.getState().serverVersion;

      await persistServerVersion(serverVersion);

      const serverPayload = conflictData.payload;
      if (getOutboxCount() === 0) {
        if (serverPayload && Array.isArray(serverPayload.subjects)) {
          restoreAllData(serverPayload);
          useSubjectsStore.getState().loadSubjects();
          useSubjectsStore.getState().loadHolidays();
          await useSubjectsStore.getState().resyncNotifications();
        }
        refreshOutboxState();
        return { ok: true, status: 200 };
      }

      if (serverPayload && Array.isArray(serverPayload.subjects)) {
        const merged = mergeBackupPayloads(serverPayload, exportAllData());
        restoreAllData(merged);
        useSubjectsStore.getState().loadSubjects();
        useSubjectsStore.getState().loadHolidays();
        await useSubjectsStore.getState().resyncNotifications();
      }

      if (conflictAttempt < MAX_CONFLICT_RETRIES) {
        return pushV1Blob(conflictAttempt + 1);
      }
      useSyncStore.getState().setSyncState({ status: 'offline' });
      return { ok: false, status: 409 };
    }

    if (!res.ok) {
      useSyncStore.getState().setSyncState({ status: 'offline' });
      return { ok: false, status: res.status };
    }

    const data = (await res.json().catch(() => ({}))) as { version?: number };
    const nextVersion =
      typeof data.version === 'number' && Number.isFinite(data.version)
        ? data.version
        : baseVersion + 1;

    retryAttempt = 0;
    removeOutboxOpsByIds(ackCandidateOpIds);
    await persistServerVersion(nextVersion);
    const { isDirty } = refreshOutboxState();
    if (isDirty) {
      pendingRerun = true;
    }

    return { ok: true, status: res.status };
  } catch (err) {
    console.warn('Push cloud data failed (working offline):', err);
    useSyncStore.getState().setSyncState({ status: 'offline' });
    return { ok: false, status: 0 };
  }
}

export async function pushCloudData(): Promise<SyncResult> {
  const { user, token, pendingAccountSwitch } = useAuthStore.getState();
  if (!user || !token) {
    return { ok: false, status: 401 };
  }
  if (pendingAccountSwitch) {
    return { ok: false, status: 409 };
  }

  if (!isSyncV2Enabled() || serverKillSwitchActive) {
    return pushV1Blob();
  }

  useSyncStore.getState().setSyncState({ status: 'syncing' });
  const base = API_BASE_URL.replace(/\/+$/, '');

  try {
    let hasMoreFromDelta = false;

    do {
      const batch = getOutboxItems(DELTA_BATCH_LIMIT);
      if (batch.length === 0) break;

      const cursor = useSyncStore.getState().cursor;
      const res = await fetch(`${base}/api/sync/delta`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          cursor,
          ops: batch.map((op) => ({
            opId: op.opId,
            entity: op.entity,
            clientId: op.clientId,
            op: op.op,
            updatedAt: op.updatedAt,
            data: op.data,
          })),
        }),
      });

      if (res.status === 401) {
        clearTimers();
        useSyncStore.getState().setSyncState({ status: 'authExpired' });
        return { ok: false, status: 401 };
      }

      if (res.status === 410 || res.status === 503) {
        const errBody = (await res.json().catch(() => ({}))) as { syncV2Disabled?: boolean };
        if (errBody.syncV2Disabled) {
          serverKillSwitchActive = true;
          return pushV1Blob();
        }
      }

      if (!res.ok) {
        useSyncStore.getState().setSyncState({ status: 'offline' });
        return { ok: false, status: res.status };
      }

      const data = (await res.json()) as {
        ackedOpIds?: string[];
        newCursor?: number;
        hasMore?: boolean;
        changes?: IncomingSyncChange[];
      };

      const ackedOpIds = Array.isArray(data.ackedOpIds) ? data.ackedOpIds : [];
      if (ackedOpIds.length > 0) {
        removeOutboxOpsByIds(ackedOpIds);
      }

      const changes = Array.isArray(data.changes) ? data.changes : [];
      if (changes.length > 0) {
        const applied = applyIncomingChanges(changes);
        await useSubjectsStore.getState().refreshSyncedSlices(applied);
      }

      const nextCursor =
        typeof data.newCursor === 'number' && Number.isFinite(data.newCursor)
          ? data.newCursor
          : cursor;
      await persistCursor(nextCursor);
      refreshOutboxState();

      hasMoreFromDelta = Boolean(data.hasMore);
    } while (getOutboxCount() > 0);

    if (hasMoreFromDelta) {
      const pullRes = await pullDeltaLoop(true);
      if (!pullRes.ok) return pullRes;
    }

    retryAttempt = 0;
    lastPullAt = Date.now();
    if (getOutboxCount() === 0) {
      try {
        purgeAckedTombstones();
      } catch {
      }
    } else {
      pendingRerun = true;
    }
    refreshOutboxState();
    return { ok: true, status: 200 };
  } catch (err) {
    console.warn('Delta push failed (working offline):', err);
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
      } while (pendingRerun || getOutboxCount() > 0);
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
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    if (retryTimer) {
      clearTimeout(retryTimer);
      retryTimer = null;
    }
    const waiters = debounceWaiters;
    debounceWaiters = [];
    const p = runSingleFlightPush();
    if (waiters.length > 0) {
      p.then((res) => {
        for (const resolve of waiters) resolve(res);
      });
    }
    return p;
  }

  if (inFlightSync) {
    pendingRerun = true;
    return inFlightSync;
  }

  if (debounceTimer) {
    clearTimeout(debounceTimer);
  }

  return new Promise<SyncResult>((resolve) => {
    debounceWaiters.push(resolve);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const waiters = debounceWaiters;
      debounceWaiters = [];
      runSingleFlightPush().then((res) => {
        for (const w of waiters) w(res);
      });
    }, DEBOUNCE_MS);
  });
}

export async function syncOnSessionStart(): Promise<SyncResult> {
  const { isDirty } = useSyncStore.getState().isInitialized
    ? { isDirty: getOutboxCount() > 0 || useSyncStore.getState().isDirty }
    : await initializeSyncState();

  if (isDirty) {
    const pushRes = await syncNow({ immediate: true });
    if (!pushRes.ok) {
      return pushRes;
    }
  }

  return pullCloudData();
}

export async function refreshCloudIfOnline(options?: {
  force?: boolean;
}): Promise<SyncResult> {
  const { user, token } = useAuthStore.getState();
  if (!user || !token || useSyncStore.getState().status === 'authExpired') {
    return { ok: false, status: 401 };
  }

  const now = Date.now();
  const hasOutbox = getOutboxCount() > 0;
  if (!options?.force && !hasOutbox && now - lastPullAt < REFRESH_THROTTLE_MS) {
    return { ok: true, status: 200 };
  }

  return syncOnSessionStart();
}
