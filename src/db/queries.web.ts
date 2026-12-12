import type {
  AttendanceRecordInsert,
  AttendanceRecordRow,
  ClassSlotInsert,
  ClassSlotRow,
  HolidayRow,
  SubjectInsert,
  SubjectRow,
  SyncEntityType,
  SyncOpType,
  SyncOutboxItem,
} from './schema';
import {
  backfillSnapshotToV2,
  PRE_V2_BACKUP_KEY,
  type LegacyAttendanceRecordInput,
  type LegacyClassSlotInput,
  type LegacyHolidayInput,
  type LegacySubjectInput,
} from './migration';
import { getDateRange } from '../utils/date';
import { generateUuid } from '../utils/uuid';

const LEGACY_STORAGE_KEY_V1 = 'attendance_web_db_v1';
const STORAGE_KEY_V2 = 'attendance_web_db_v2';
export const TOMBSTONE_RETENTION_MS = 60 * 24 * 60 * 60 * 1000;

export type CreateSubjectInput = Omit<SubjectInsert, 'clientId' | 'updatedAt' | 'deletedAt'> & {
  clientId?: string;
  updatedAt?: number;
  deletedAt?: number | null;
};

export type CreateSlotInput = Omit<
  ClassSlotInsert,
  'clientId' | 'subjectClientId' | 'updatedAt' | 'deletedAt'
> & {
  clientId?: string;
  subjectClientId?: string;
  updatedAt?: number;
  deletedAt?: number | null;
};

export type UpsertRecordInput = Omit<
  AttendanceRecordInsert,
  'clientId' | 'subjectClientId' | 'slotClientId' | 'updatedAt' | 'deletedAt'
> & {
  clientId?: string;
  subjectClientId?: string;
  slotClientId?: string | null;
  updatedAt?: number;
  deletedAt?: number | null;
};

export interface WebStoreData {
  schemaVersion: number;
  nextIds: {
    subjects: number;
    classSlots: number;
    attendanceRecords: number;
    holidays: number;
  };
  subjects: SubjectRow[];
  classSlots: ClassSlotRow[];
  attendanceRecords: AttendanceRecordRow[];
  holidays: HolidayRow[];
  syncOutbox: SyncOutboxItem[];
}

export interface StorageLike {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
}

function emptyStore(): WebStoreData {
  return {
    schemaVersion: 2,
    nextIds: { subjects: 1, classSlots: 1, attendanceRecords: 1, holidays: 1 },
    subjects: [],
    classSlots: [],
    attendanceRecords: [],
    holidays: [],
    syncOutbox: [],
  };
}

let cachedStore: WebStoreData | null = null;
let customStorage: StorageLike | null = null;

export function setWebStorageForTesting(storage: StorageLike | null): void {
  customStorage = storage;
  cachedStore = null;
}

function subjectToOutboxData(s: SubjectRow): Record<string, unknown> {
  return {
    clientId: s.clientId,
    name: s.name,
    color: s.color,
    colorTint: s.colorTint,
    teacher: s.teacher,
    room: s.room,
    target: s.target,
    type: s.type,
    initialPresent: s.initialPresent,
    initialAbsent: s.initialAbsent,
    startDate: s.startDate,
    archived: Boolean(s.archived),
    createdAt: s.createdAt,
    updatedAt: s.updatedAt,
    deletedAt: s.deletedAt,
  };
}

function slotToOutboxData(sl: ClassSlotRow): Record<string, unknown> {
  return {
    clientId: sl.clientId,
    subjectClientId: sl.subjectClientId,
    weekday: sl.weekday,
    startTime: sl.startTime,
    endTime: sl.endTime,
    updatedAt: sl.updatedAt,
    deletedAt: sl.deletedAt,
  };
}

function recordToOutboxData(r: AttendanceRecordRow): Record<string, unknown> {
  return {
    clientId: r.clientId,
    subjectClientId: r.subjectClientId,
    slotClientId: r.slotClientId,
    date: r.date,
    status: r.status,
    isExtra: Boolean(r.isExtra),
    note: r.note,
    updatedAt: r.updatedAt,
    deletedAt: r.deletedAt,
  };
}

function holidayToOutboxData(h: HolidayRow): Record<string, unknown> {
  return {
    clientId: h.clientId,
    date: h.date,
    reason: h.reason,
    updatedAt: h.updatedAt,
    deletedAt: h.deletedAt,
  };
}

function enqueueOutboxInStore(
  store: WebStoreData,
  entity: SyncEntityType,
  clientId: string,
  op: SyncOpType,
  data: Record<string, unknown>,
  updatedAt: number
): void {
  const existingIdx = store.syncOutbox.findIndex((item) => item.clientId === clientId);
  const existing = existingIdx >= 0 ? store.syncOutbox[existingIdx] : undefined;
  const item: SyncOutboxItem = {
    opId: generateUuid(),
    entity,
    clientId,
    op,
    data,
    updatedAt: existing ? Math.max(existing.updatedAt, updatedAt) : updatedAt,
  };
  if (existingIdx >= 0) {
    store.syncOutbox.splice(existingIdx, 1);
  }
  store.syncOutbox.push(item);
}

function computeNextIds(data: {
  subjects: { id: number }[];
  classSlots: { id: number }[];
  attendanceRecords: { id: number }[];
  holidays: { id: number }[];
  nextIds?: WebStoreData['nextIds'];
}): WebStoreData['nextIds'] {
  const maxId = (items: { id: number }[], fallback: number) =>
    Math.max(
      fallback,
      items.reduce((max, item) => Math.max(max, item.id), 0) + 1
    );
  return {
    subjects: maxId(data.subjects, data.nextIds?.subjects ?? 1),
    classSlots: maxId(data.classSlots, data.nextIds?.classSlots ?? 1),
    attendanceRecords: maxId(
      data.attendanceRecords,
      data.nextIds?.attendanceRecords ?? 1
    ),
    holidays: maxId(data.holidays, data.nextIds?.holidays ?? 1),
  };
}

export function migrateWebStorageData(
  storage: StorageLike,
  options?: { now?: number; uuidFn?: () => string }
): WebStoreData {
  const rawV2 = storage.getItem(STORAGE_KEY_V2);
  if (rawV2) {
    try {
      const parsed = JSON.parse(rawV2) as Partial<WebStoreData>;
      const normalized = backfillSnapshotToV2(
        {
          subjects: (parsed.subjects ?? []) as LegacySubjectInput[],
          classSlots: (parsed.classSlots ?? []) as LegacyClassSlotInput[],
          attendanceRecords: (parsed.attendanceRecords ?? []) as LegacyAttendanceRecordInput[],
          holidays: (parsed.holidays ?? []) as LegacyHolidayInput[],
        },
        options
      );
      const result: WebStoreData = {
        schemaVersion: 2,
        nextIds: computeNextIds({ ...normalized, nextIds: parsed.nextIds }),
        ...normalized,
        syncOutbox: Array.isArray(parsed.syncOutbox) ? parsed.syncOutbox : [],
      };
      if (parsed.schemaVersion !== 2 || !Array.isArray(parsed.syncOutbox)) {
        storage.setItem(STORAGE_KEY_V2, JSON.stringify(result));
      }
      return result;
    } catch {
      return emptyStore();
    }
  }

  const rawV1 = storage.getItem(LEGACY_STORAGE_KEY_V1);
  if (rawV1) {
    try {
      if (!storage.getItem(PRE_V2_BACKUP_KEY)) {
        storage.setItem(PRE_V2_BACKUP_KEY, rawV1);
      }
      const parsedV1 = JSON.parse(rawV1) as {
        nextIds?: WebStoreData['nextIds'];
        subjects?: LegacySubjectInput[];
        classSlots?: LegacyClassSlotInput[];
        attendanceRecords?: LegacyAttendanceRecordInput[];
        holidays?: LegacyHolidayInput[];
      };
      const normalized = backfillSnapshotToV2(
        {
          subjects: parsedV1.subjects ?? [],
          classSlots: parsedV1.classSlots ?? [],
          attendanceRecords: parsedV1.attendanceRecords ?? [],
          holidays: parsedV1.holidays ?? [],
        },
        options
      );
      const upgraded: WebStoreData = {
        schemaVersion: 2,
        nextIds: computeNextIds({ ...normalized, nextIds: parsedV1.nextIds }),
        ...normalized,
        syncOutbox: [],
      };
      storage.setItem(STORAGE_KEY_V2, JSON.stringify(upgraded));
      return upgraded;
    } catch {
      return emptyStore();
    }
  }

  const fresh = emptyStore();
  storage.setItem(STORAGE_KEY_V2, JSON.stringify(fresh));
  return fresh;
}

function getActiveStorage(): StorageLike | null {
  if (customStorage !== null) return customStorage;
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return null;
}

function readStore(): WebStoreData {
  if (cachedStore !== null) {
    return cachedStore;
  }
  const storage = getActiveStorage();
  if (!storage) {
    cachedStore = emptyStore();
    return cachedStore;
  }
  cachedStore = migrateWebStorageData(storage);
  return cachedStore;
}

function writeStore(data: WebStoreData): void {
  cachedStore = data;
  const storage = getActiveStorage();
  if (storage) {
    try {
      storage.setItem(STORAGE_KEY_V2, JSON.stringify(data));
    } catch {
    }
  }
}

export function resetWebStoreCache(): void {
  cachedStore = null;
}

export function getOutboxItems(limit = 200): SyncOutboxItem[] {
  const store = readStore();
  return [...store.syncOutbox]
    .sort((a, b) => a.updatedAt - b.updatedAt || a.opId.localeCompare(b.opId))
    .slice(0, limit);
}

export function getOutboxCount(): number {
  return readStore().syncOutbox.length;
}

export function getUnackedOutboxClientIds(): Set<string> {
  return new Set(readStore().syncOutbox.map((item) => item.clientId));
}

export function removeOutboxOpsByIds(opIds: string[]): void {
  if (opIds.length === 0) return;
  const store = readStore();
  const idSet = new Set(opIds);
  store.syncOutbox = store.syncOutbox.filter((item) => !idSet.has(item.opId));
  writeStore(store);
}

export function clearOutbox(): void {
  const store = readStore();
  store.syncOutbox = [];
  writeStore(store);
}

export function enqueueAllActiveToOutbox(): void {
  const store = readStore();
  for (const s of store.subjects) {
    if (s.deletedAt === null) {
      enqueueOutboxInStore(store, 'subject', s.clientId, 'upsert', subjectToOutboxData(s), s.updatedAt);
    }
  }
  for (const sl of store.classSlots) {
    if (sl.deletedAt === null) {
      enqueueOutboxInStore(store, 'class_slot', sl.clientId, 'upsert', slotToOutboxData(sl), sl.updatedAt);
    }
  }
  for (const r of store.attendanceRecords) {
    if (r.deletedAt === null) {
      enqueueOutboxInStore(store, 'attendance_record', r.clientId, 'upsert', recordToOutboxData(r), r.updatedAt);
    }
  }
  for (const h of store.holidays) {
    if (h.deletedAt === null) {
      enqueueOutboxInStore(store, 'holiday', h.clientId, 'upsert', holidayToOutboxData(h), h.updatedAt);
    }
  }
  writeStore(store);
}

export function getAllSubjects(includeArchived = false): SubjectRow[] {
  const store = readStore();
  const active = store.subjects.filter((s) => s.deletedAt === null);
  const list = includeArchived ? active : active.filter((s) => !s.archived);
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

export function getSubjectById(id: number): SubjectRow | undefined {
  return readStore().subjects.find((s) => s.id === id && s.deletedAt === null);
}

export function insertSubject(data: CreateSubjectInput): SubjectRow {
  const store = readStore();
  const row: SubjectRow = {
    id: store.nextIds.subjects++,
    clientId: data.clientId ?? generateUuid(),
    name: data.name,
    color: data.color,
    colorTint: data.colorTint,
    teacher: data.teacher ?? '',
    room: data.room ?? '',
    target: data.target ?? 75,
    type: data.type ?? 'lecture',
    initialPresent: data.initialPresent ?? 0,
    initialAbsent: data.initialAbsent ?? 0,
    startDate: data.startDate ?? null,
    archived: data.archived ?? false,
    createdAt: data.createdAt ?? '',
    updatedAt: data.updatedAt ?? Date.now(),
    deletedAt: data.deletedAt ?? null,
  };
  store.subjects.push(row);
  enqueueOutboxInStore(
    store,
    'subject',
    row.clientId,
    'upsert',
    subjectToOutboxData(row),
    row.updatedAt
  );
  writeStore(store);
  return row;
}

export function updateSubject(
  id: number,
  data: Partial<SubjectInsert>
): SubjectRow | undefined {
  const store = readStore();
  const idx = store.subjects.findIndex((s) => s.id === id && s.deletedAt === null);
  if (idx === -1) return undefined;
  const updated: SubjectRow = {
    ...store.subjects[idx],
    ...data,
    updatedAt: data.updatedAt ?? Date.now(),
  };
  store.subjects[idx] = updated;
  enqueueOutboxInStore(
    store,
    'subject',
    updated.clientId,
    'upsert',
    subjectToOutboxData(updated),
    updated.updatedAt
  );
  writeStore(store);
  return updated;
}

export function deleteSubject(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.attendanceRecords = store.attendanceRecords.map((r) => {
    if (r.subjectId === id && r.deletedAt === null) {
      const tombstoned = { ...r, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'attendance_record',
        tombstoned.clientId,
        'delete',
        recordToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return r;
  });
  store.classSlots = store.classSlots.map((sl) => {
    if (sl.subjectId === id && sl.deletedAt === null) {
      const tombstoned = { ...sl, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'class_slot',
        tombstoned.clientId,
        'delete',
        slotToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return sl;
  });
  store.subjects = store.subjects.map((s) => {
    if (s.id === id && s.deletedAt === null) {
      const tombstoned = { ...s, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'subject',
        tombstoned.clientId,
        'delete',
        subjectToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return s;
  });
  writeStore(store);
}

export function archiveSubject(id: number): void {
  updateSubject(id, { archived: true });
}

export function unarchiveSubject(id: number): void {
  updateSubject(id, { archived: false });
}

export function archiveAllSubjects(): void {
  const store = readStore();
  const now = Date.now();
  store.subjects = store.subjects.map((s) => {
    if (s.deletedAt === null && !s.archived) {
      const updated = { ...s, archived: true, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'subject',
        updated.clientId,
        'upsert',
        subjectToOutboxData(updated),
        now
      );
      return updated;
    }
    return s;
  });
  writeStore(store);
}

export function getSlotsForSubject(subjectId: number): ClassSlotRow[] {
  return readStore()
    .classSlots.filter((s) => s.subjectId === subjectId && s.deletedAt === null)
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
}

export function getAllSlots(): ClassSlotRow[] {
  return readStore()
    .classSlots.filter((s) => s.deletedAt === null)
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
}

export function getSlotsForWeekday(weekday: number): ClassSlotRow[] {
  return readStore()
    .classSlots.filter((s) => s.weekday === weekday && s.deletedAt === null)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function insertSlot(data: CreateSlotInput): ClassSlotRow {
  const store = readStore();
  const subjectRow = store.subjects.find(
    (s) => s.id === data.subjectId && s.deletedAt === null
  );
  const subjectClientId = data.subjectClientId ?? subjectRow?.clientId;
  if (!subjectClientId) {
    throw new Error(`Subject ${data.subjectId} not found`);
  }
  const row: ClassSlotRow = {
    id: store.nextIds.classSlots++,
    clientId: data.clientId ?? generateUuid(),
    subjectId: data.subjectId,
    subjectClientId,
    weekday: data.weekday,
    startTime: data.startTime,
    endTime: data.endTime,
    updatedAt: data.updatedAt ?? Date.now(),
    deletedAt: data.deletedAt ?? null,
  };
  store.classSlots.push(row);
  enqueueOutboxInStore(
    store,
    'class_slot',
    row.clientId,
    'upsert',
    slotToOutboxData(row),
    row.updatedAt
  );
  writeStore(store);
  return row;
}

export function deleteSlot(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.classSlots = store.classSlots.map((s) => {
    if (s.id === id && s.deletedAt === null) {
      const tombstoned = { ...s, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'class_slot',
        tombstoned.clientId,
        'delete',
        slotToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return s;
  });
  writeStore(store);
}

export function deleteSlotsForSubject(subjectId: number): void {
  const store = readStore();
  const now = Date.now();
  store.classSlots = store.classSlots.map((s) => {
    if (s.subjectId === subjectId && s.deletedAt === null) {
      const tombstoned = { ...s, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'class_slot',
        tombstoned.clientId,
        'delete',
        slotToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return s;
  });
  writeStore(store);
}

export function replaceSlotsForSubject(
  subjectId: number,
  nextSlots: { weekday: number; startTime: string; endTime: string }[]
): void {
  const store = readStore();
  const subjectRow = store.subjects.find(
    (s) => s.id === subjectId && s.deletedAt === null
  );
  if (!subjectRow) {
    throw new Error(`Subject ${subjectId} not found`);
  }

  const now = Date.now();
  const slotKey = (s: { weekday: number; startTime: string; endTime: string }) =>
    `${s.weekday}|${s.startTime}|${s.endTime}`;
  const incomingKeys = new Set(nextSlots.map(slotKey));
  const keptExistingKeys = new Set<string>();

  store.classSlots = store.classSlots.map((s) => {
    if (s.subjectId !== subjectId || s.deletedAt !== null) return s;
    const k = slotKey(s);
    if (incomingKeys.has(k) && !keptExistingKeys.has(k)) {
      keptExistingKeys.add(k);
      return s;
    }
    const tombstoned = { ...s, deletedAt: now, updatedAt: now };
    enqueueOutboxInStore(
      store,
      'class_slot',
      tombstoned.clientId,
      'delete',
      slotToOutboxData(tombstoned),
      now
    );
    return tombstoned;
  });

  const seenNew = new Set<string>();
  for (const slot of nextSlots) {
    const k = slotKey(slot);
    if (keptExistingKeys.has(k) || seenNew.has(k)) continue;
    seenNew.add(k);
    const created: ClassSlotRow = {
      id: store.nextIds.classSlots++,
      clientId: generateUuid(),
      subjectId,
      subjectClientId: subjectRow.clientId,
      weekday: slot.weekday,
      startTime: slot.startTime,
      endTime: slot.endTime,
      updatedAt: now,
      deletedAt: null,
    };
    store.classSlots.push(created);
    enqueueOutboxInStore(
      store,
      'class_slot',
      created.clientId,
      'upsert',
      slotToOutboxData(created),
      now
    );
  }
  writeStore(store);
}

export function getRecordsForSubject(subjectId: number): AttendanceRecordRow[] {
  return readStore()
    .attendanceRecords.filter((r) => r.subjectId === subjectId && r.deletedAt === null)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}

export function getRecordsForDate(date: string): AttendanceRecordRow[] {
  return readStore().attendanceRecords.filter(
    (r) => r.date === date && r.deletedAt === null
  );
}

export function getRecordForSlotAndDate(
  slotId: number,
  date: string
): AttendanceRecordRow | undefined {
  return readStore().attendanceRecords.find(
    (r) => r.slotId === slotId && r.date === date && r.deletedAt === null
  );
}

export function getRecordsInRange(
  start: string,
  end: string
): AttendanceRecordRow[] {
  return readStore()
    .attendanceRecords.filter(
      (r) => r.date >= start && r.date <= end && r.deletedAt === null
    )
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function upsertRecord(data: UpsertRecordInput): AttendanceRecordRow {
  const store = readStore();
  const noteValue = data.note ?? '';
  const now = data.updatedAt ?? Date.now();
  const idx = data.slotId
    ? store.attendanceRecords.findIndex(
        (r) => r.slotId === data.slotId && r.date === data.date && r.deletedAt === null
      )
    : store.attendanceRecords.findIndex(
        (r) =>
          r.slotId === null &&
          r.subjectId === data.subjectId &&
          r.date === data.date &&
          r.note === noteValue &&
          r.deletedAt === null
      );

  if (idx !== -1) {
    const updated: AttendanceRecordRow = {
      ...store.attendanceRecords[idx],
      status: data.status,
      note: data.note ?? store.attendanceRecords[idx].note ?? '',
      updatedAt: now,
      deletedAt: null,
    };
    store.attendanceRecords[idx] = updated;
    enqueueOutboxInStore(
      store,
      'attendance_record',
      updated.clientId,
      'upsert',
      recordToOutboxData(updated),
      now
    );
    writeStore(store);
    return updated;
  }

  const subjectRow = store.subjects.find(
    (s) => s.id === data.subjectId && s.deletedAt === null
  );
  const subjectClientId = data.subjectClientId ?? subjectRow?.clientId;
  if (!subjectClientId) {
    throw new Error(`Subject ${data.subjectId} not found`);
  }

  let slotClientId: string | null = data.slotClientId ?? null;
  if (!slotClientId && data.slotId !== null && data.slotId !== undefined) {
    const slotRow = store.classSlots.find((s) => s.id === data.slotId);
    slotClientId = slotRow?.clientId ?? null;
  }

  const row: AttendanceRecordRow = {
    id: store.nextIds.attendanceRecords++,
    clientId: data.clientId ?? generateUuid(),
    slotId: data.slotId ?? null,
    slotClientId,
    subjectId: data.subjectId,
    subjectClientId,
    date: data.date,
    status: data.status,
    isExtra: Boolean(data.isExtra),
    note: noteValue,
    updatedAt: now,
    deletedAt: data.deletedAt ?? null,
  };
  store.attendanceRecords.push(row);
  enqueueOutboxInStore(
    store,
    'attendance_record',
    row.clientId,
    'upsert',
    recordToOutboxData(row),
    now
  );
  writeStore(store);
  return row;
}

export function updateRecordById(
  id: number,
  status: 'present' | 'absent' | 'no_class',
  note?: string
): AttendanceRecordRow | undefined {
  const store = readStore();
  const idx = store.attendanceRecords.findIndex(
    (r) => r.id === id && r.deletedAt === null
  );
  if (idx === -1) return undefined;
  const updated: AttendanceRecordRow = {
    ...store.attendanceRecords[idx],
    status,
    ...(note !== undefined ? { note } : {}),
    updatedAt: Date.now(),
  };
  store.attendanceRecords[idx] = updated;
  enqueueOutboxInStore(
    store,
    'attendance_record',
    updated.clientId,
    'upsert',
    recordToOutboxData(updated),
    updated.updatedAt
  );
  writeStore(store);
  return updated;
}

export function deleteRecord(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.attendanceRecords = store.attendanceRecords.map((r) => {
    if (r.id === id && r.deletedAt === null) {
      const tombstoned = { ...r, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'attendance_record',
        tombstoned.clientId,
        'delete',
        recordToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return r;
  });
  writeStore(store);
}

export function getAttendanceCounts(
  subjectId: number
): { present: number; absent: number; noClass: number } {
  const records = readStore().attendanceRecords.filter(
    (r) => r.subjectId === subjectId && r.deletedAt === null
  );
  let present = 0;
  let absent = 0;
  let noClass = 0;

  for (const r of records) {
    if (r.status === 'present') present++;
    else if (r.status === 'absent') absent++;
    else if (r.status === 'no_class') noClass++;
  }

  return { present, absent, noClass };
}

export function getAllHolidays(): HolidayRow[] {
  return readStore()
    .holidays.filter((h) => h.deletedAt === null)
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function getHolidayForDate(date: string): HolidayRow | undefined {
  return readStore().holidays.find(
    (h) => h.date === date && h.deletedAt === null
  );
}

export function insertHoliday(date: string, reason: string): HolidayRow {
  const store = readStore();
  const now = Date.now();
  const existing = store.holidays.find(
    (h) => h.date === date && h.deletedAt === null
  );
  if (existing) {
    existing.reason = reason;
    existing.updatedAt = now;
    enqueueOutboxInStore(
      store,
      'holiday',
      existing.clientId,
      'upsert',
      holidayToOutboxData(existing),
      now
    );
    writeStore(store);
    return existing;
  }
  const row: HolidayRow = {
    id: store.nextIds.holidays++,
    clientId: generateUuid(),
    date,
    reason,
    updatedAt: now,
    deletedAt: null,
  };
  store.holidays.push(row);
  enqueueOutboxInStore(
    store,
    'holiday',
    row.clientId,
    'upsert',
    holidayToOutboxData(row),
    now
  );
  writeStore(store);
  return row;
}

export function deleteHoliday(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.holidays = store.holidays.map((h) => {
    if (h.id === id && h.deletedAt === null) {
      const tombstoned = { ...h, deletedAt: now, updatedAt: now };
      enqueueOutboxInStore(
        store,
        'holiday',
        tombstoned.clientId,
        'delete',
        holidayToOutboxData(tombstoned),
        now
      );
      return tombstoned;
    }
    return h;
  });
  writeStore(store);
}

export function markDateRangeAsHoliday(
  start: string,
  end: string,
  reason: string
): void {
  const store = readStore();
  const dates = getDateRange(start, end);
  const now = Date.now();

  for (const dateStr of dates) {
    const existing = store.holidays.find(
      (h) => h.date === dateStr && h.deletedAt === null
    );
    if (!existing) {
      const created: HolidayRow = {
        id: store.nextIds.holidays++,
        clientId: generateUuid(),
        date: dateStr,
        reason,
        updatedAt: now,
        deletedAt: null,
      };
      store.holidays.push(created);
      enqueueOutboxInStore(
        store,
        'holiday',
        created.clientId,
        'upsert',
        holidayToOutboxData(created),
        now
      );
    } else if (reason && existing.reason !== reason) {
      existing.reason = reason;
      existing.updatedAt = now;
      enqueueOutboxInStore(
        store,
        'holiday',
        existing.clientId,
        'upsert',
        holidayToOutboxData(existing),
        now
      );
    }
  }
  writeStore(store);
}

export function purgeAckedTombstones(options?: {
  now?: number;
  maxAgeMs?: number;
  unackedClientIds?: Set<string>;
}): number {
  const store = readStore();
  const now = options?.now ?? Date.now();
  const cutoff = now - (options?.maxAgeMs ?? TOMBSTONE_RETENTION_MS);
  const unacked = options?.unackedClientIds ?? getUnackedOutboxClientIds();
  let purged = 0;

  const isExpiredAndAcked = (row: { deletedAt: number | null; clientId: string }) =>
    row.deletedAt !== null && row.deletedAt <= cutoff && !unacked.has(row.clientId);

  const keptRecords = store.attendanceRecords.filter((r) => {
    if (isExpiredAndAcked(r)) {
      purged += 1;
      return false;
    }
    return true;
  });

  const remainingSlotClients = new Set(
    keptRecords
      .map((r) => r.slotClientId)
      .filter((x): x is string => typeof x === 'string')
  );

  const keptSlots = store.classSlots.filter((sl) => {
    if (isExpiredAndAcked(sl) && !remainingSlotClients.has(sl.clientId)) {
      purged += 1;
      return false;
    }
    return true;
  });

  const remainingSubjectClients = new Set<string>();
  for (const sl of keptSlots) remainingSubjectClients.add(sl.subjectClientId);
  for (const r of keptRecords) remainingSubjectClients.add(r.subjectClientId);

  const keptSubjects = store.subjects.filter((s) => {
    if (isExpiredAndAcked(s) && !remainingSubjectClients.has(s.clientId)) {
      purged += 1;
      return false;
    }
    return true;
  });

  const keptHolidays = store.holidays.filter((h) => {
    if (isExpiredAndAcked(h)) {
      purged += 1;
      return false;
    }
    return true;
  });

  if (purged > 0) {
    store.attendanceRecords = keptRecords;
    store.classSlots = keptSlots;
    store.subjects = keptSubjects;
    store.holidays = keptHolidays;
    writeStore(store);
  }

  return purged;
}

export interface DatabaseBackupPayload {
  version: number;
  exportedAt: string;
  subjects: LegacySubjectInput[];
  classSlots: LegacyClassSlotInput[];
  attendanceRecords: LegacyAttendanceRecordInput[];
  holidays: LegacyHolidayInput[];
}

export function exportAllData(): DatabaseBackupPayload {
  const store = readStore();
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    subjects: store.subjects.filter((s) => s.deletedAt === null),
    classSlots: store.classSlots.filter((sl) => sl.deletedAt === null),
    attendanceRecords: store.attendanceRecords.filter((r) => r.deletedAt === null),
    holidays: store.holidays.filter((h) => h.deletedAt === null),
  };
}

export function restoreAllData(
  payload: DatabaseBackupPayload,
  options?: { enqueueOutbox?: boolean }
): void {
  const normalized = backfillSnapshotToV2(payload);
  const store: WebStoreData = {
    schemaVersion: 2,
    nextIds: computeNextIds(normalized),
    ...normalized,
    syncOutbox: options?.enqueueOutbox ? [] : readStore().syncOutbox,
  };
  if (options?.enqueueOutbox) {
    for (const s of store.subjects) {
      if (s.deletedAt === null) {
        enqueueOutboxInStore(store, 'subject', s.clientId, 'upsert', subjectToOutboxData(s), s.updatedAt);
      }
    }
    for (const sl of store.classSlots) {
      if (sl.deletedAt === null) {
        enqueueOutboxInStore(store, 'class_slot', sl.clientId, 'upsert', slotToOutboxData(sl), sl.updatedAt);
      }
    }
    for (const r of store.attendanceRecords) {
      if (r.deletedAt === null) {
        enqueueOutboxInStore(store, 'attendance_record', r.clientId, 'upsert', recordToOutboxData(r), r.updatedAt);
      }
    }
    for (const h of store.holidays) {
      if (h.deletedAt === null) {
        enqueueOutboxInStore(store, 'holiday', h.clientId, 'upsert', holidayToOutboxData(h), h.updatedAt);
      }
    }
  }
  writeStore(store);
}

export interface IncomingSyncChange {
  entity: SyncEntityType;
  clientId: string;
  op: SyncOpType;
  serverSeq: number;
  data: Record<string, unknown>;
}

export interface AppliedSyncChangesResult {
  subjectsChanged: boolean;
  slotsChanged: boolean;
  holidaysChanged: boolean;
  affectedSubjectClientIds: string[];
}

const SYNC_ENTITY_ORDER: Record<SyncEntityType, number> = {
  subject: 0,
  class_slot: 1,
  attendance_record: 2,
  holiday: 3,
};

function shouldApplyIncomingOverLocal(
  incomingOp: SyncOpType,
  incomingUpdatedAt: number,
  localRow: { updatedAt: number; deletedAt: number | null } | undefined,
  pendingOutbox: SyncOutboxItem | undefined
): boolean {
  if (pendingOutbox && pendingOutbox.updatedAt >= incomingUpdatedAt) {
    return false;
  }
  if (!localRow) return true;
  if (incomingUpdatedAt > localRow.updatedAt) return true;
  if (incomingUpdatedAt < localRow.updatedAt) return false;
  if (incomingOp === 'delete' && localRow.deletedAt === null) return false;
  if (incomingOp === 'upsert' && localRow.deletedAt !== null) return true;
  return false;
}

export function applyIncomingChanges(
  changes: IncomingSyncChange[]
): AppliedSyncChangesResult {
  const result: AppliedSyncChangesResult = {
    subjectsChanged: false,
    slotsChanged: false,
    holidaysChanged: false,
    affectedSubjectClientIds: [],
  };
  if (changes.length === 0) return result;

  const store = readStore();
  const affectedSet = new Set<string>();
  const pendingByClientId = new Map<string, SyncOutboxItem>(
    store.syncOutbox.map((item) => [item.clientId, item])
  );

  const ordered = [...changes].sort(
    (a, b) =>
      SYNC_ENTITY_ORDER[a.entity] - SYNC_ENTITY_ORDER[b.entity] ||
      a.serverSeq - b.serverSeq
  );

  let dirty = false;

  for (const change of ordered) {
    const data = change.data ?? {};
    const incomingUpdatedAt =
      typeof data.updatedAt === 'number' && Number.isFinite(data.updatedAt)
        ? data.updatedAt
        : Date.now();
    const incomingDeletedAt =
      change.op === 'delete'
        ? typeof data.deletedAt === 'number' && Number.isFinite(data.deletedAt)
          ? data.deletedAt
          : incomingUpdatedAt
        : null;
    const pending = pendingByClientId.get(change.clientId);

    if (change.entity === 'subject') {
      const idx = store.subjects.findIndex((s) => s.clientId === change.clientId);
      const local = idx >= 0 ? store.subjects[idx] : undefined;
      if (
        !shouldApplyIncomingOverLocal(change.op, incomingUpdatedAt, local, pending)
      ) {
        continue;
      }
      if (pending && incomingUpdatedAt > pending.updatedAt) {
        store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== pending.opId);
        pendingByClientId.delete(change.clientId);
      }
      if (local) {
        store.subjects[idx] = {
          ...local,
          name: typeof data.name === 'string' ? data.name : local.name,
          color: typeof data.color === 'string' ? data.color : local.color,
          colorTint:
            typeof data.colorTint === 'string' ? data.colorTint : local.colorTint,
          teacher: typeof data.teacher === 'string' ? data.teacher : local.teacher,
          room: typeof data.room === 'string' ? data.room : local.room,
          target: typeof data.target === 'number' ? data.target : local.target,
          type:
            data.type === 'lecture' ||
            data.type === 'lab' ||
            data.type === 'tutorial'
              ? data.type
              : local.type,
          initialPresent:
            typeof data.initialPresent === 'number'
              ? data.initialPresent
              : local.initialPresent,
          initialAbsent:
            typeof data.initialAbsent === 'number'
              ? data.initialAbsent
              : local.initialAbsent,
          startDate:
            data.startDate === null || typeof data.startDate === 'string'
              ? data.startDate
              : local.startDate,
          archived:
            typeof data.archived === 'boolean' ? data.archived : local.archived,
          createdAt:
            typeof data.createdAt === 'string' ? data.createdAt : local.createdAt,
          updatedAt: incomingUpdatedAt,
          deletedAt: incomingDeletedAt,
        };
      } else {
        store.subjects.push({
          id: store.nextIds.subjects++,
          clientId: change.clientId,
          name: typeof data.name === 'string' ? data.name : 'Subject',
          color: typeof data.color === 'string' ? data.color : '#8B67D6',
          colorTint:
            typeof data.colorTint === 'string' ? data.colorTint : '#EDE6FB',
          teacher: typeof data.teacher === 'string' ? data.teacher : '',
          room: typeof data.room === 'string' ? data.room : '',
          target: typeof data.target === 'number' ? data.target : 75,
          type:
            data.type === 'lecture' ||
            data.type === 'lab' ||
            data.type === 'tutorial'
              ? data.type
              : 'lecture',
          initialPresent:
            typeof data.initialPresent === 'number' ? data.initialPresent : 0,
          initialAbsent:
            typeof data.initialAbsent === 'number' ? data.initialAbsent : 0,
          startDate:
            data.startDate === null || typeof data.startDate === 'string'
              ? data.startDate
              : null,
          archived: Boolean(data.archived),
          createdAt: typeof data.createdAt === 'string' ? data.createdAt : '',
          updatedAt: incomingUpdatedAt,
          deletedAt: incomingDeletedAt,
        });
      }
      dirty = true;
      result.subjectsChanged = true;
      affectedSet.add(change.clientId);
    } else if (change.entity === 'class_slot') {
      const subjectClientId =
        typeof data.subjectClientId === 'string' ? data.subjectClientId : '';
      if (!subjectClientId) continue;
      const parentSubject = store.subjects.find(
        (s) => s.clientId === subjectClientId
      );
      if (!parentSubject) continue;

      const idx = store.classSlots.findIndex(
        (sl) => sl.clientId === change.clientId
      );
      const local = idx >= 0 ? store.classSlots[idx] : undefined;
      if (
        !shouldApplyIncomingOverLocal(change.op, incomingUpdatedAt, local, pending)
      ) {
        continue;
      }
      if (pending && incomingUpdatedAt > pending.updatedAt) {
        store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== pending.opId);
        pendingByClientId.delete(change.clientId);
      }
      if (local) {
        store.classSlots[idx] = {
          ...local,
          subjectId: parentSubject.id,
          subjectClientId,
          weekday: typeof data.weekday === 'number' ? data.weekday : local.weekday,
          startTime:
            typeof data.startTime === 'string' ? data.startTime : local.startTime,
          endTime: typeof data.endTime === 'string' ? data.endTime : local.endTime,
          updatedAt: incomingUpdatedAt,
          deletedAt: incomingDeletedAt,
        };
      } else {
        store.classSlots.push({
          id: store.nextIds.classSlots++,
          clientId: change.clientId,
          subjectId: parentSubject.id,
          subjectClientId,
          weekday: typeof data.weekday === 'number' ? data.weekday : 0,
          startTime:
            typeof data.startTime === 'string' ? data.startTime : '08:00',
          endTime: typeof data.endTime === 'string' ? data.endTime : '09:00',
          updatedAt: incomingUpdatedAt,
          deletedAt: incomingDeletedAt,
        });
      }
      dirty = true;
      result.slotsChanged = true;
      affectedSet.add(subjectClientId);
    } else if (change.entity === 'attendance_record') {
      const subjectClientId =
        typeof data.subjectClientId === 'string' ? data.subjectClientId : '';
      if (!subjectClientId) continue;
      const parentSubject = store.subjects.find(
        (s) => s.clientId === subjectClientId
      );
      if (!parentSubject) continue;

      const slotClientId =
        typeof data.slotClientId === 'string' ? data.slotClientId : null;
      const parentSlot = slotClientId
        ? store.classSlots.find((sl) => sl.clientId === slotClientId)
        : undefined;

      const idx = store.attendanceRecords.findIndex(
        (r) => r.clientId === change.clientId
      );
      const local = idx >= 0 ? store.attendanceRecords[idx] : undefined;
      if (
        !shouldApplyIncomingOverLocal(change.op, incomingUpdatedAt, local, pending)
      ) {
        continue;
      }
      if (pending && incomingUpdatedAt > pending.updatedAt) {
        store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== pending.opId);
        pendingByClientId.delete(change.clientId);
      }

      const dateVal = typeof data.date === 'string' ? data.date : local?.date ?? '';
      let resolvedUpdatedAt = incomingUpdatedAt;
      let resolvedDeletedAt = incomingDeletedAt;

      if (resolvedDeletedAt === null && slotClientId !== null) {
        const dupIdx = store.attendanceRecords.findIndex(
          (r) =>
            r.deletedAt === null &&
            r.clientId !== change.clientId &&
            r.subjectClientId === subjectClientId &&
            r.slotClientId === slotClientId &&
            r.date === dateVal
        );
        if (dupIdx >= 0) {
          const dup = store.attendanceRecords[dupIdx];
          const incomingBeatsDup =
            incomingUpdatedAt > dup.updatedAt ||
            (incomingUpdatedAt === dup.updatedAt && change.clientId > dup.clientId);
          if (!incomingBeatsDup) {
            resolvedUpdatedAt = dup.updatedAt;
            resolvedDeletedAt = dup.updatedAt;
          } else {
            store.attendanceRecords[dupIdx] = {
              ...dup,
              deletedAt: incomingUpdatedAt,
              updatedAt: incomingUpdatedAt,
            };
            const dupPending = pendingByClientId.get(dup.clientId);
            if (dupPending && dupPending.updatedAt <= incomingUpdatedAt) {
              store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== dupPending.opId);
              pendingByClientId.delete(dup.clientId);
            }
          }
        }
      }

      if (local) {
        store.attendanceRecords[idx] = {
          ...local,
          subjectId: parentSubject.id,
          subjectClientId,
          slotId: parentSlot?.id ?? null,
          slotClientId,
          date: dateVal,
          status:
            data.status === 'present' ||
            data.status === 'absent' ||
            data.status === 'no_class'
              ? data.status
              : local.status,
          isExtra:
            typeof data.isExtra === 'boolean' ? data.isExtra : local.isExtra,
          note: typeof data.note === 'string' ? data.note : local.note,
          updatedAt: resolvedUpdatedAt,
          deletedAt: resolvedDeletedAt,
        };
      } else {
        store.attendanceRecords.push({
          id: store.nextIds.attendanceRecords++,
          clientId: change.clientId,
          subjectId: parentSubject.id,
          subjectClientId,
          slotId: parentSlot?.id ?? null,
          slotClientId,
          date: dateVal,
          status:
            data.status === 'present' ||
            data.status === 'absent' ||
            data.status === 'no_class'
              ? data.status
              : 'present',
          isExtra: Boolean(data.isExtra),
          note: typeof data.note === 'string' ? data.note : '',
          updatedAt: resolvedUpdatedAt,
          deletedAt: resolvedDeletedAt,
        });
      }
      dirty = true;
      affectedSet.add(subjectClientId);
    } else if (change.entity === 'holiday') {
      const idx = store.holidays.findIndex((h) => h.clientId === change.clientId);
      const local = idx >= 0 ? store.holidays[idx] : undefined;
      if (
        !shouldApplyIncomingOverLocal(change.op, incomingUpdatedAt, local, pending)
      ) {
        continue;
      }
      if (pending && incomingUpdatedAt > pending.updatedAt) {
        store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== pending.opId);
        pendingByClientId.delete(change.clientId);
      }

      const dateVal = typeof data.date === 'string' ? data.date : local?.date ?? '';
      let resolvedUpdatedAt = incomingUpdatedAt;
      let resolvedDeletedAt = incomingDeletedAt;

      if (resolvedDeletedAt === null && dateVal) {
        const dupIdx = store.holidays.findIndex(
          (h) =>
            h.deletedAt === null &&
            h.clientId !== change.clientId &&
            h.date === dateVal
        );
        if (dupIdx >= 0) {
          const dup = store.holidays[dupIdx];
          const incomingBeatsDup =
            incomingUpdatedAt > dup.updatedAt ||
            (incomingUpdatedAt === dup.updatedAt && change.clientId > dup.clientId);
          if (!incomingBeatsDup) {
            resolvedUpdatedAt = dup.updatedAt;
            resolvedDeletedAt = dup.updatedAt;
          } else {
            store.holidays[dupIdx] = {
              ...dup,
              deletedAt: incomingUpdatedAt,
              updatedAt: incomingUpdatedAt,
            };
            const dupPending = pendingByClientId.get(dup.clientId);
            if (dupPending && dupPending.updatedAt <= incomingUpdatedAt) {
              store.syncOutbox = store.syncOutbox.filter((o) => o.opId !== dupPending.opId);
              pendingByClientId.delete(dup.clientId);
            }
          }
        }
      }

      if (local) {
        store.holidays[idx] = {
          ...local,
          date: dateVal,
          reason: typeof data.reason === 'string' ? data.reason : local.reason,
          updatedAt: resolvedUpdatedAt,
          deletedAt: resolvedDeletedAt,
        };
      } else {
        store.holidays.push({
          id: store.nextIds.holidays++,
          clientId: change.clientId,
          date: dateVal,
          reason: typeof data.reason === 'string' ? data.reason : '',
          updatedAt: resolvedUpdatedAt,
          deletedAt: resolvedDeletedAt,
        });
      }
      dirty = true;
      result.holidaysChanged = true;
    }
  }

  if (dirty) {
    writeStore(store);
  }
  result.affectedSubjectClientIds = Array.from(affectedSet);
  return result;
}

export function clearAllData(): void {
  writeStore(emptyStore());
}
