import type {
  AttendanceRecordInsert,
  AttendanceRecordRow,
  ClassSlotInsert,
  ClassSlotRow,
  HolidayRow,
  SubjectInsert,
  SubjectRow,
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
  };
}

let cachedStore: WebStoreData | null = null;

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
      };
      if (parsed.schemaVersion !== 2) {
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

function readStore(): WebStoreData {
  if (cachedStore !== null) {
    return cachedStore;
  }
  if (typeof window === 'undefined' || !window.localStorage) {
    cachedStore = emptyStore();
    return cachedStore;
  }
  cachedStore = migrateWebStorageData(window.localStorage);
  return cachedStore;
}

function writeStore(data: WebStoreData): void {
  cachedStore = data;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY_V2, JSON.stringify(data));
    } catch {
    }
  }
}

export function resetWebStoreCache(): void {
  cachedStore = null;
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
  store.subjects[idx] = {
    ...store.subjects[idx],
    ...data,
    updatedAt: data.updatedAt ?? Date.now(),
  };
  writeStore(store);
  return store.subjects[idx];
}

export function deleteSubject(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.subjects = store.subjects.map((s) =>
    s.id === id && s.deletedAt === null
      ? { ...s, deletedAt: now, updatedAt: now }
      : s
  );
  store.classSlots = store.classSlots.map((sl) =>
    sl.subjectId === id && sl.deletedAt === null
      ? { ...sl, deletedAt: now, updatedAt: now }
      : sl
  );
  store.attendanceRecords = store.attendanceRecords.map((r) =>
    r.subjectId === id && r.deletedAt === null
      ? { ...r, deletedAt: now, updatedAt: now }
      : r
  );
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
  store.subjects = store.subjects.map((s) =>
    s.deletedAt === null && !s.archived
      ? { ...s, archived: true, updatedAt: now }
      : s
  );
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
  writeStore(store);
  return row;
}

export function deleteSlot(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.classSlots = store.classSlots.map((s) =>
    s.id === id && s.deletedAt === null
      ? { ...s, deletedAt: now, updatedAt: now }
      : s
  );
  writeStore(store);
}

export function deleteSlotsForSubject(subjectId: number): void {
  const store = readStore();
  const now = Date.now();
  store.classSlots = store.classSlots.map((s) =>
    s.subjectId === subjectId && s.deletedAt === null
      ? { ...s, deletedAt: now, updatedAt: now }
      : s
  );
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
    return { ...s, deletedAt: now, updatedAt: now };
  });

  const seenNew = new Set<string>();
  for (const slot of nextSlots) {
    const k = slotKey(slot);
    if (keptExistingKeys.has(k) || seenNew.has(k)) continue;
    seenNew.add(k);
    store.classSlots.push({
      id: store.nextIds.classSlots++,
      clientId: generateUuid(),
      subjectId,
      subjectClientId: subjectRow.clientId,
      weekday: slot.weekday,
      startTime: slot.startTime,
      endTime: slot.endTime,
      updatedAt: now,
      deletedAt: null,
    });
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
    store.attendanceRecords[idx] = {
      ...store.attendanceRecords[idx],
      status: data.status,
      note: data.note ?? store.attendanceRecords[idx].note ?? '',
      updatedAt: now,
      deletedAt: null,
    };
    writeStore(store);
    return store.attendanceRecords[idx];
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
  store.attendanceRecords[idx] = {
    ...store.attendanceRecords[idx],
    status,
    ...(note !== undefined ? { note } : {}),
    updatedAt: Date.now(),
  };
  writeStore(store);
  return store.attendanceRecords[idx];
}

export function deleteRecord(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.attendanceRecords = store.attendanceRecords.map((r) =>
    r.id === id && r.deletedAt === null
      ? { ...r, deletedAt: now, updatedAt: now }
      : r
  );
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
  writeStore(store);
  return row;
}

export function deleteHoliday(id: number): void {
  const store = readStore();
  const now = Date.now();
  store.holidays = store.holidays.map((h) =>
    h.id === id && h.deletedAt === null
      ? { ...h, deletedAt: now, updatedAt: now }
      : h
  );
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
      store.holidays.push({
        id: store.nextIds.holidays++,
        clientId: generateUuid(),
        date: dateStr,
        reason,
        updatedAt: now,
        deletedAt: null,
      });
    } else if (reason && existing.reason !== reason) {
      existing.reason = reason;
      existing.updatedAt = now;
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
  const unacked = options?.unackedClientIds ?? new Set<string>();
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

export function restoreAllData(payload: DatabaseBackupPayload): void {
  const normalized = backfillSnapshotToV2(payload);
  writeStore({
    schemaVersion: 2,
    nextIds: computeNextIds(normalized),
    ...normalized,
  });
}

export function clearAllData(): void {
  writeStore(emptyStore());
}
