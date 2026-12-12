/// <reference types="jest" />
import type { DatabaseBackupPayload } from '../db/queries';
import type { SyncEntityType, SyncOutboxItem } from '../db/schema';
import {
  clearSyncMetadata,
  initializeSyncState,
  pushCloudData,
  syncNow,
  syncOnSessionStart,
  syncOutboxChanged,
  useSyncStore,
} from '../services/cloudSync';
import { useAuthStore } from '../store/authStore';

const mockStorage = new Map<string, string>();
const mockOutbox = new Map<string, SyncOutboxItem>();
let mockOpCounter = 0;

const mockLocalData: { payload: DatabaseBackupPayload } = {
  payload: {
    version: 2,
    exportedAt: '2026-12-01T00:00:00.000Z',
    subjects: [],
    classSlots: [],
    attendanceRecords: [],
    holidays: [],
  },
};

function addMockOutboxOp(clientId = 'rec-1', entity: SyncEntityType = 'attendance_record', updatedAt = Date.now()) {
  mockOpCounter += 1;
  mockOutbox.set(clientId, {
    opId: `op-${mockOpCounter}`,
    entity,
    clientId,
    op: 'upsert',
    data: { clientId, updatedAt },
    updatedAt,
  });
}

const mockRestoreAllData = jest.fn((next: DatabaseBackupPayload) => {
  mockLocalData.payload = next;
});
const mockExportAllData = jest.fn(() => mockLocalData.payload);
const mockClearAllData = jest.fn(() => {
  mockOutbox.clear();
  mockLocalData.payload = {
    version: 2,
    exportedAt: '2026-12-01T00:00:00.000Z',
    subjects: [],
    classSlots: [],
    attendanceRecords: [],
    holidays: [],
  };
});
const mockLoadSubjects = jest.fn();
const mockLoadHolidays = jest.fn();
const mockResyncNotifications = jest.fn().mockResolvedValue(undefined);

jest.mock('react-native', () => ({
  Platform: { OS: 'android' },
}));

jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItem: jest.fn(async (key: string, val: string) => {
    mockStorage.set(key, val);
  }),
  removeItem: jest.fn(async (key: string) => {
    mockStorage.delete(key);
  }),
}));

jest.mock('expo-secure-store', () => ({
  getItemAsync: jest.fn(async (key: string) => mockStorage.get(key) ?? null),
  setItemAsync: jest.fn(async (key: string, val: string) => {
    mockStorage.set(key, val);
  }),
  deleteItemAsync: jest.fn(async (key: string) => {
    mockStorage.delete(key);
  }),
}));

jest.mock('../db/queries', () => ({
  exportAllData: () => mockExportAllData(),
  restoreAllData: (payload: DatabaseBackupPayload) => mockRestoreAllData(payload),
  clearAllData: () => mockClearAllData(),
  getOutboxCount: () => mockOutbox.size,
  getOutboxItems: (limit = 200) => Array.from(mockOutbox.values()).slice(0, limit),
  removeOutboxOpsByIds: (opIds: string[]) => {
    const idSet = new Set(opIds);
    for (const [k, v] of mockOutbox.entries()) {
      if (idSet.has(v.opId)) {
        mockOutbox.delete(k);
      }
    }
  },
  clearOutbox: () => {
    mockOutbox.clear();
  },
  enqueueAllActiveToOutbox: () => {
    addMockOutboxOp('migrated-1', 'subject');
  },
}));

jest.mock('../store/subjectsStore', () => ({
  useSubjectsStore: Object.assign(
    () => ({}),
    {
      getState: () => ({
        loadSubjects: mockLoadSubjects,
        loadHolidays: mockLoadHolidays,
        resyncNotifications: mockResyncNotifications,
      }),
      setState: jest.fn(),
    }
  ),
}));

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

describe('cloudSync', () => {
  beforeEach(async () => {
    jest.clearAllMocks();
    mockStorage.clear();
    mockOutbox.clear();
    mockOpCounter = 0;
    mockClearAllData();
    useAuthStore.setState({
      user: { id: 'user-1', name: 'Swarnim', email: 'swaru@example.com', token: 'tok-1' },
      token: 'tok-1',
      pendingAccountSwitch: null,
      isInitialized: true,
      isLoading: false,
      error: null,
    });
    await clearSyncMetadata();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  it('debounces rapid syncNow calls to 600ms and enforces single-flight with pendingRerun', async () => {
    jest.useFakeTimers();

    let resolveFirstFetch!: (res: Response) => void;
    let fetchCalls = 0;
    global.fetch = jest.fn(() => {
      fetchCalls += 1;
      if (fetchCalls === 1) {
        return new Promise<Response>((resolve) => {
          resolveFirstFetch = resolve;
        });
      }
      return Promise.resolve(jsonResponse({ version: 2 }, 200));
    }) as jest.Mock;

    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    const p1 = syncNow();
    const p2 = syncNow();
    const p3 = syncNow();

    expect(global.fetch).not.toHaveBeenCalled();

    jest.advanceTimersByTime(600);
    await Promise.resolve();
    await Promise.resolve();

    expect(fetchCalls).toBe(1);

    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    const inFlightResult = syncNow();
    expect(fetchCalls).toBe(1);

    resolveFirstFetch(jsonResponse({ version: 1 }, 200));
    await Promise.all([p1, p2, p3, inFlightResult]);

    expect(fetchCalls).toBe(2);
    expect(useSyncStore.getState().isDirty).toBe(false);
    expect(useSyncStore.getState().status).toBe('synced');
    expect(useSyncStore.getState().serverVersion).toBe(2);
  });

  it('preserves dirty on 401 (stops retrying, sets authExpired) and on 5xx (sets offline, schedules retry)', async () => {
    jest.useFakeTimers();

    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    global.fetch = jest.fn().mockResolvedValue(jsonResponse({ message: 'expired' }, 401));

    const res401 = await syncNow({ immediate: true });
    expect(res401).toEqual({ ok: false, status: 401 });
    expect(useSyncStore.getState().status).toBe('authExpired');
    expect(useSyncStore.getState().isDirty).toBe(true);
    expect(mockOutbox.size).toBe(1);

    jest.advanceTimersByTime(30000);
    expect(global.fetch).toHaveBeenCalledTimes(1);

    useSyncStore.getState().setSyncState({ status: 'offline' });
    (global.fetch as jest.Mock).mockClear();
    (global.fetch as jest.Mock).mockResolvedValue(jsonResponse({ message: 'err' }, 500));

    const res500 = await syncNow({ immediate: true });
    expect(res500).toEqual({ ok: false, status: 500 });
    expect(useSyncStore.getState().status).toBe('offline');
    expect(useSyncStore.getState().isDirty).toBe(true);

    await jest.advanceTimersByTimeAsync(2000);
    expect((global.fetch as jest.Mock).mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it('pushes before pulling on startup and aborts pull if push fails', async () => {
    addMockOutboxOp('rec-1');
    addMockOutboxOp('rec-2');
    useSyncStore.getState().setSyncState({ isInitialized: false });

    const callMethods: string[] = [];
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      callMethods.push(init?.method ?? 'GET');
      if (init?.method === 'POST') {
        return jsonResponse({ message: 'down' }, 503);
      }
      return jsonResponse({ payload: { version: 2, exportedAt: '2026-12-01', subjects: [], classSlots: [], attendanceRecords: [], holidays: [] }, version: 1 }, 200);
    }) as jest.Mock;

    const failedStart = await syncOnSessionStart();
    expect(failedStart).toEqual({ ok: false, status: 503 });
    expect(callMethods).toEqual(['POST']);
    expect(mockRestoreAllData).not.toHaveBeenCalled();

    callMethods.length = 0;
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      callMethods.push(init?.method ?? 'GET');
      if (init?.method === 'POST') {
        return jsonResponse({ version: 3 }, 200);
      }
      return jsonResponse({
        payload: {
          version: 2,
          exportedAt: '2026-12-01T00:00:00.000Z',
          subjects: [],
          classSlots: [],
          attendanceRecords: [],
          holidays: [],
        },
        version: 3,
      }, 200);
    }) as jest.Mock;

    const okStart = await syncOnSessionStart();
    expect(okStart).toEqual({ ok: true, status: 200 });
    expect(callMethods).toEqual(['POST', 'GET']);
    expect(useSyncStore.getState().isDirty).toBe(false);
    expect(useSyncStore.getState().serverVersion).toBe(3);
  });

  it('merges non-conflicting server and local items on 409 without integer ID collisions and re-pushes', async () => {
    addMockOutboxOp('s-local-1', 'subject');
    useSyncStore.getState().setSyncState({ serverVersion: 1, isDirty: true, pendingCount: 1 });
    mockLocalData.payload = {
      version: 2,
      exportedAt: '2026-12-01T00:00:00.000Z',
      subjects: [
        {
          id: 1,
          clientId: 's-local-1',
          name: 'Pathology',
          color: '#E8D57E',
          colorTint: '#FBF4D6',
          teacher: '',
          room: 'LH 5',
          target: 75,
          type: 'lecture',
          initialPresent: 0,
          initialAbsent: 0,
          startDate: null,
          archived: false,
          createdAt: '2026-12-01',
        },
      ],
      classSlots: [{ id: 1, subjectId: 1, weekday: 1, startTime: '08:00', endTime: '09:00' }],
      attendanceRecords: [
        { id: 1, slotId: 1, subjectId: 1, date: '2026-12-01', status: 'present', isExtra: false, note: '' },
      ],
      holidays: [],
    };

    const serverPayload: DatabaseBackupPayload = {
      version: 2,
      exportedAt: '2026-12-01T00:00:00.000Z',
      subjects: [
        {
          id: 1,
          clientId: 's-server-1',
          name: 'Microbiology',
          color: '#D4A5D0',
          colorTint: '#F5E8F4',
          teacher: '',
          room: 'LH 3',
          target: 75,
          type: 'lecture',
          initialPresent: 0,
          initialAbsent: 0,
          startDate: null,
          archived: false,
          createdAt: '2026-12-01',
        },
      ],
      classSlots: [{ id: 1, subjectId: 1, weekday: 2, startTime: '10:00', endTime: '11:00' }],
      attendanceRecords: [
        { id: 1, slotId: 1, subjectId: 1, date: '2026-12-02', status: 'absent', isExtra: false, note: '' },
      ],
      holidays: [{ id: 1, date: '2026-12-25', reason: 'Christmas' }],
    };

    let postCount = 0;
    const postedBodies: { baseVersion?: number; payload: DatabaseBackupPayload }[] = [];
    global.fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      postCount += 1;
      const body = JSON.parse(String(init?.body)) as { baseVersion?: number; payload: DatabaseBackupPayload };
      postedBodies.push(body);
      if (postCount === 1) {
        return jsonResponse({ message: 'version conflict', version: 2, payload: serverPayload }, 409);
      }
      return jsonResponse({ version: 3 }, 200);
    }) as jest.Mock;

    const res = await syncNow({ immediate: true });
    expect(res).toEqual({ ok: true, status: 200 });
    expect(postCount).toBe(2);
    expect(postedBodies[0].baseVersion).toBe(1);
    expect(postedBodies[1].baseVersion).toBe(2);

    const merged = mockLocalData.payload;
    expect(merged.subjects.map((s) => s.name)).toEqual(['Pathology', 'Microbiology']);
    expect(new Set(merged.subjects.map((s) => s.id)).size).toBe(2);
    expect(merged.classSlots).toHaveLength(2);
    expect(new Set(merged.classSlots.map((s) => s.id)).size).toBe(2);
    expect(merged.attendanceRecords).toHaveLength(2);
    expect(new Set(merged.attendanceRecords.map((r) => r.id)).size).toBe(2);
    const micro = merged.subjects.find((s) => s.name === 'Microbiology')!;
    const microRec = merged.attendanceRecords.find((r) => r.date === '2026-12-02')!;
    expect(microRec.subjectId).toBe(micro.id);
    expect(merged.holidays).toHaveLength(1);
    expect(useSyncStore.getState().serverVersion).toBe(3);
    expect(useSyncStore.getState().isDirty).toBe(false);
  });

  it('does not clear outbox if a mutation happens while push is in flight', async () => {
    let resolveFirstPost!: (res: Response) => void;
    global.fetch = jest.fn(() => {
      return new Promise<Response>((resolve) => {
        resolveFirstPost = resolve;
      });
    }) as jest.Mock;

    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    const firstPush = pushCloudData();

    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    resolveFirstPost(jsonResponse({ version: 1 }, 200));

    const res = await firstPush;
    expect(res).toEqual({ ok: true, status: 200 });
    expect(useSyncStore.getState().isDirty).toBe(true);
    expect(mockOutbox.size).toBe(1);
    expect(useSyncStore.getState().serverVersion).toBe(1);
  });

  it('blocks login as different userId when local outbox is non-empty until user confirms discard', async () => {
    mockStorage.set(
      'auth_user',
      JSON.stringify({ id: 'user-1', name: 'Swarnim', email: 'user1@example.com', token: 'expired' })
    );
    addMockOutboxOp('rec-1');
    syncOutboxChanged();
    await initializeSyncState();
    mockClearAllData.mockClear();

    global.fetch = jest.fn().mockResolvedValue(
      jsonResponse({
        user: { id: 'user-2', name: 'Other', email: 'user2@example.com' },
        token: 'tok-2',
      })
    );

    const ok = await useAuthStore.getState().login('user2@example.com', 'password123');
    expect(ok).toBe(false);
    expect(useAuthStore.getState().pendingAccountSwitch).not.toBeNull();
    expect(useAuthStore.getState().pendingAccountSwitch?.prevEmail).toBe('user1@example.com');
    expect(mockClearAllData).not.toHaveBeenCalled();
    expect(useSyncStore.getState().isDirty).toBe(true);

    useAuthStore.getState().cancelAccountSwitch();
    expect(useAuthStore.getState().pendingAccountSwitch).toBeNull();
    expect(useSyncStore.getState().isDirty).toBe(true);
  });
});
