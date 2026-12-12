/**
 * Web database query helpers backed by window.localStorage.
 * Mirrors src/db/queries.ts so the exact same stores and screens run in browsers.
 */

import type {
  AttendanceRecordInsert,
  AttendanceRecordRow,
  ClassSlotInsert,
  ClassSlotRow,
  HolidayRow,
  SubjectInsert,
  SubjectRow,
} from './schema';
import { getDateRange } from '../utils/date';

const STORAGE_KEY = 'attendance_web_db_v1';

interface WebStoreData {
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

function emptyStore(): WebStoreData {
  return {
    nextIds: { subjects: 1, classSlots: 1, attendanceRecords: 1, holidays: 1 },
    subjects: [],
    classSlots: [],
    attendanceRecords: [],
    holidays: [],
  };
}

let cachedStore: WebStoreData | null = null;

function readStore(): WebStoreData {
  if (cachedStore !== null) {
    return cachedStore;
  }
  if (typeof window === 'undefined' || !window.localStorage) {
    cachedStore = emptyStore();
    return cachedStore;
  }
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    cachedStore = raw ? (JSON.parse(raw) as WebStoreData) : emptyStore();
  } catch {
    cachedStore = emptyStore();
  }
  return cachedStore;
}

function writeStore(data: WebStoreData): void {
  cachedStore = data;
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
    } catch {
      // Ignore storage quota errors
    }
  }
}

// ── Subjects ───────────────────────────────────────────────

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

export function insertSubject(data: SubjectInsert): SubjectRow {
  const store = readStore();
  const row: SubjectRow = {
    id: store.nextIds.subjects++,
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
  store.subjects[idx] = { ...store.subjects[idx], ...data };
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
  store.subjects = store.subjects.map((s) => ({ ...s, archived: true }));
  writeStore(store);
}

// ── Class Slots ────────────────────────────────────────────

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

export function insertSlot(data: ClassSlotInsert): ClassSlotRow {
  const store = readStore();
  const row: ClassSlotRow = {
    id: store.nextIds.classSlots++,
    subjectId: data.subjectId,
    weekday: data.weekday,
    startTime: data.startTime,
    endTime: data.endTime,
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

// ── Attendance Records ─────────────────────────────────────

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

export function upsertRecord(
  data: AttendanceRecordInsert
): AttendanceRecordRow {
  const store = readStore();
  const noteValue = data.note ?? '';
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
    };
    writeStore(store);
    return store.attendanceRecords[idx];
  }

  const row: AttendanceRecordRow = {
    id: store.nextIds.attendanceRecords++,
    slotId: data.slotId ?? null,
    subjectId: data.subjectId,
    date: data.date,
    status: data.status,
    isExtra: Boolean(data.isExtra),
    note: noteValue,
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

// ── Holidays ───────────────────────────────────────────────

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
    date,
    reason,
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

  for (const dateStr of dates) {
    const existing = store.holidays.find((h) => h.date === dateStr);
    if (!existing) {
      store.holidays.push({
        id: store.nextIds.holidays++,
        date: dateStr,
        reason,
      });
    } else if (reason && existing.reason !== reason) {
      existing.reason = reason;
    }
  }
  writeStore(store);
}

// ── Backup & Restore ──────────────────────────────────────

export interface DatabaseBackupPayload {
  version: number;
  exportedAt: string;
  subjects: SubjectRow[];
  classSlots: ClassSlotRow[];
  attendanceRecords: AttendanceRecordRow[];
  holidays: HolidayRow[];
}

export function exportAllData(): DatabaseBackupPayload {
  const store = readStore();
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    subjects: store.subjects,
    classSlots: store.classSlots,
    attendanceRecords: store.attendanceRecords,
    holidays: store.holidays,
  };
}

export function restoreAllData(payload: DatabaseBackupPayload): void {
  const maxId = (items: { id: number }[]) =>
    items.reduce((max, item) => Math.max(max, item.id), 0) + 1;

  writeStore({
    nextIds: {
      subjects: maxId(payload.subjects),
      classSlots: maxId(payload.classSlots),
      attendanceRecords: maxId(payload.attendanceRecords),
      holidays: maxId(payload.holidays),
    },
    subjects: payload.subjects,
    classSlots: payload.classSlots,
    attendanceRecords: payload.attendanceRecords,
    holidays: payload.holidays,
  });
}

export function clearAllData(): void {
  writeStore(emptyStore());
}
