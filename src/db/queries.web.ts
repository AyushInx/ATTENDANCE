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
  const list = includeArchived
    ? store.subjects
    : store.subjects.filter((s) => !s.archived);
  return [...list].sort((a, b) => a.name.localeCompare(b.name));
}

export function getSubjectById(id: number): SubjectRow | undefined {
  return readStore().subjects.find((s) => s.id === id);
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
  const idx = store.subjects.findIndex((s) => s.id === id);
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
  store.subjects = store.subjects.filter((s) => s.id !== id);
  store.classSlots = store.classSlots.filter((sl) => sl.subjectId !== id);
  store.attendanceRecords = store.attendanceRecords.filter(
    (r) => r.subjectId !== id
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
    s.archived ? s : { ...s, archived: true, updatedAt: now }
  );
  writeStore(store);
}

export function getSlotsForSubject(subjectId: number): ClassSlotRow[] {
  return readStore()
    .classSlots.filter((s) => s.subjectId === subjectId)
    .sort((a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime));
}

export function getAllSlots(): ClassSlotRow[] {
  return [...readStore().classSlots].sort(
    (a, b) => a.weekday - b.weekday || a.startTime.localeCompare(b.startTime)
  );
}

export function getSlotsForWeekday(weekday: number): ClassSlotRow[] {
  return readStore()
    .classSlots.filter((s) => s.weekday === weekday)
    .sort((a, b) => a.startTime.localeCompare(b.startTime));
}

export function insertSlot(data: CreateSlotInput): ClassSlotRow {
  const store = readStore();
  const subjectRow = store.subjects.find((s) => s.id === data.subjectId);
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
  store.classSlots = store.classSlots.filter((s) => s.id !== id);
  writeStore(store);
}

export function deleteSlotsForSubject(subjectId: number): void {
  const store = readStore();
  store.classSlots = store.classSlots.filter((s) => s.subjectId !== subjectId);
  writeStore(store);
}

export function getRecordsForSubject(subjectId: number): AttendanceRecordRow[] {
  return readStore()
    .attendanceRecords.filter((r) => r.subjectId === subjectId)
    .sort((a, b) => b.date.localeCompare(a.date) || b.id - a.id);
}

export function getRecordsForDate(date: string): AttendanceRecordRow[] {
  return readStore().attendanceRecords.filter((r) => r.date === date);
}

export function getRecordForSlotAndDate(
  slotId: number,
  date: string
): AttendanceRecordRow | undefined {
  return readStore().attendanceRecords.find(
    (r) => r.slotId === slotId && r.date === date
  );
}

export function getRecordsInRange(
  start: string,
  end: string
): AttendanceRecordRow[] {
  return readStore()
    .attendanceRecords.filter((r) => r.date >= start && r.date <= end)
    .sort((a, b) => a.date.localeCompare(b.date));
}

export function upsertRecord(data: UpsertRecordInput): AttendanceRecordRow {
  const store = readStore();
  const noteValue = data.note ?? '';
  const now = data.updatedAt ?? Date.now();
  const idx = data.slotId
    ? store.attendanceRecords.findIndex(
        (r) => r.slotId === data.slotId && r.date === data.date
      )
    : store.attendanceRecords.findIndex(
        (r) =>
          r.slotId === null &&
          r.subjectId === data.subjectId &&
          r.date === data.date &&
          r.note === noteValue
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

  const subjectRow = store.subjects.find((s) => s.id === data.subjectId);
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
  const idx = store.attendanceRecords.findIndex((r) => r.id === id);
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
  store.attendanceRecords = store.attendanceRecords.filter((r) => r.id !== id);
  writeStore(store);
}

export function getAttendanceCounts(
  subjectId: number
): { present: number; absent: number; noClass: number } {
  const records = readStore().attendanceRecords.filter(
    (r) => r.subjectId === subjectId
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
  return [...readStore().holidays].sort((a, b) => b.date.localeCompare(a.date));
}

export function getHolidayForDate(date: string): HolidayRow | undefined {
  return readStore().holidays.find((h) => h.date === date);
}

export function insertHoliday(date: string, reason: string): HolidayRow {
  const store = readStore();
  const row: HolidayRow = {
    id: store.nextIds.holidays++,
    clientId: generateUuid(),
    date,
    reason,
    updatedAt: Date.now(),
    deletedAt: null,
  };
  store.holidays.push(row);
  writeStore(store);
  return row;
}

export function deleteHoliday(id: number): void {
  const store = readStore();
  store.holidays = store.holidays.filter((h) => h.id !== id);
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
    const existing = store.holidays.find((h) => h.date === dateStr);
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
    subjects: store.subjects,
    classSlots: store.classSlots,
    attendanceRecords: store.attendanceRecords,
    holidays: store.holidays,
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
