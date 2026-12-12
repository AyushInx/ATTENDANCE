import { eq, and, desc, asc, gte, lte, isNull } from 'drizzle-orm';
import { getDb, getSqlite } from './index';
import { subjects, classSlots, attendanceRecords, holidays } from './schema';
import type {
  SubjectInsert,
  ClassSlotInsert,
  AttendanceRecordInsert,
  SubjectRow,
  ClassSlotRow,
  AttendanceRecordRow,
  HolidayRow,
} from './schema';
import {
  backfillSnapshotToV2,
  type LegacyAttendanceRecordInput,
  type LegacyClassSlotInput,
  type LegacyHolidayInput,
  type LegacySubjectInput,
} from './migration';
import { getDateRange } from '../utils/date';
import { generateUuid } from '../utils/uuid';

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

export function getAllSubjects(includeArchived = false): SubjectRow[] {
  const db = getDb();
  if (includeArchived) {
    return db.select().from(subjects).orderBy(asc(subjects.name)).all();
  }
  return db
    .select()
    .from(subjects)
    .where(eq(subjects.archived, false))
    .orderBy(asc(subjects.name))
    .all();
}

export function getSubjectById(id: number): SubjectRow | undefined {
  const db = getDb();
  return db.select().from(subjects).where(eq(subjects.id, id)).get();
}

export function insertSubject(data: CreateSubjectInput): SubjectRow {
  const db = getDb();
  const now = data.updatedAt ?? Date.now();
  return db
    .insert(subjects)
    .values({
      ...data,
      clientId: data.clientId ?? generateUuid(),
      updatedAt: now,
      deletedAt: data.deletedAt ?? null,
    })
    .returning()
    .get();
}

export function updateSubject(
  id: number,
  data: Partial<SubjectInsert>
): SubjectRow | undefined {
  const db = getDb();
  return db
    .update(subjects)
    .set({
      ...data,
      updatedAt: data.updatedAt ?? Date.now(),
    })
    .where(eq(subjects.id, id))
    .returning()
    .get();
}

export function deleteSubject(id: number): void {
  const db = getDb();
  db.delete(subjects).where(eq(subjects.id, id)).run();
}

export function archiveSubject(id: number): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: true, updatedAt: Date.now() })
    .where(eq(subjects.id, id))
    .run();
}

export function unarchiveSubject(id: number): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: false, updatedAt: Date.now() })
    .where(eq(subjects.id, id))
    .run();
}

export function archiveAllSubjects(): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: true, updatedAt: Date.now() })
    .where(eq(subjects.archived, false))
    .run();
}

export function getSlotsForSubject(subjectId: number): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .where(eq(classSlots.subjectId, subjectId))
    .orderBy(asc(classSlots.weekday), asc(classSlots.startTime))
    .all();
}

export function getAllSlots(): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .orderBy(asc(classSlots.weekday), asc(classSlots.startTime))
    .all();
}

export function getSlotsForWeekday(weekday: number): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .where(eq(classSlots.weekday, weekday))
    .orderBy(asc(classSlots.startTime))
    .all();
}

export function insertSlot(data: CreateSlotInput): ClassSlotRow {
  const db = getDb();
  const subjectRow = db
    .select()
    .from(subjects)
    .where(eq(subjects.id, data.subjectId))
    .get();
  const subjectClientId = data.subjectClientId ?? subjectRow?.clientId;
  if (!subjectClientId) {
    throw new Error(`Subject ${data.subjectId} not found`);
  }
  return db
    .insert(classSlots)
    .values({
      ...data,
      clientId: data.clientId ?? generateUuid(),
      subjectClientId,
      updatedAt: data.updatedAt ?? Date.now(),
      deletedAt: data.deletedAt ?? null,
    })
    .returning()
    .get();
}

export function deleteSlot(id: number): void {
  const db = getDb();
  db.delete(classSlots).where(eq(classSlots.id, id)).run();
}

export function deleteSlotsForSubject(subjectId: number): void {
  const db = getDb();
  db.delete(classSlots).where(eq(classSlots.subjectId, subjectId)).run();
}

export function getRecordsForSubject(subjectId: number): AttendanceRecordRow[] {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.subjectId, subjectId))
    .orderBy(desc(attendanceRecords.date), desc(attendanceRecords.id))
    .all();
}

export function getRecordsForDate(date: string): AttendanceRecordRow[] {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.date, date))
    .all();
}

export function getRecordForSlotAndDate(
  slotId: number,
  date: string
): AttendanceRecordRow | undefined {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.slotId, slotId),
        eq(attendanceRecords.date, date)
      )
    )
    .get();
}

export function getRecordsInRange(
  start: string,
  end: string
): AttendanceRecordRow[] {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        gte(attendanceRecords.date, start),
        lte(attendanceRecords.date, end)
      )
    )
    .orderBy(asc(attendanceRecords.date))
    .all();
}

export function upsertRecord(data: UpsertRecordInput): AttendanceRecordRow {
  const db = getDb();
  const noteValue = data.note ?? '';
  const now = data.updatedAt ?? Date.now();
  const existing = data.slotId
    ? db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            eq(attendanceRecords.slotId, data.slotId),
            eq(attendanceRecords.date, data.date)
          )
        )
        .get()
    : db
        .select()
        .from(attendanceRecords)
        .where(
          and(
            isNull(attendanceRecords.slotId),
            eq(attendanceRecords.subjectId, data.subjectId),
            eq(attendanceRecords.date, data.date),
            eq(attendanceRecords.note, noteValue)
          )
        )
        .get();

  if (existing) {
    return db
      .update(attendanceRecords)
      .set({
        status: data.status,
        note: data.note ?? existing.note ?? '',
        updatedAt: now,
        deletedAt: null,
      })
      .where(eq(attendanceRecords.id, existing.id))
      .returning()
      .get();
  }

  const subjectRow = db
    .select()
    .from(subjects)
    .where(eq(subjects.id, data.subjectId))
    .get();
  const subjectClientId = data.subjectClientId ?? subjectRow?.clientId;
  if (!subjectClientId) {
    throw new Error(`Subject ${data.subjectId} not found`);
  }

  let slotClientId: string | null = data.slotClientId ?? null;
  if (!slotClientId && data.slotId !== null && data.slotId !== undefined) {
    const slotRow = db
      .select()
      .from(classSlots)
      .where(eq(classSlots.id, data.slotId))
      .get();
    slotClientId = slotRow?.clientId ?? null;
  }

  return db
    .insert(attendanceRecords)
    .values({
      ...data,
      clientId: data.clientId ?? generateUuid(),
      subjectClientId,
      slotClientId,
      note: noteValue,
      updatedAt: now,
      deletedAt: data.deletedAt ?? null,
    })
    .returning()
    .get();
}

export function updateRecordById(
  id: number,
  status: 'present' | 'absent' | 'no_class',
  note?: string
): AttendanceRecordRow | undefined {
  const db = getDb();
  const patch: Partial<AttendanceRecordInsert> = {
    status,
    updatedAt: Date.now(),
  };
  if (note !== undefined) {
    patch.note = note;
  }
  return db
    .update(attendanceRecords)
    .set(patch)
    .where(eq(attendanceRecords.id, id))
    .returning()
    .get();
}

export function deleteRecord(id: number): void {
  const db = getDb();
  db.delete(attendanceRecords).where(eq(attendanceRecords.id, id)).run();
}

export function getAttendanceCounts(
  subjectId: number
): { present: number; absent: number; noClass: number } {
  const db = getDb();
  const records = db
    .select()
    .from(attendanceRecords)
    .where(eq(attendanceRecords.subjectId, subjectId))
    .all();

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
  const db = getDb();
  return db.select().from(holidays).orderBy(desc(holidays.date)).all();
}

export function getHolidayForDate(date: string): HolidayRow | undefined {
  const db = getDb();
  return db.select().from(holidays).where(eq(holidays.date, date)).get();
}

export function insertHoliday(date: string, reason: string): HolidayRow {
  const db = getDb();
  return db
    .insert(holidays)
    .values({
      clientId: generateUuid(),
      date,
      reason,
      updatedAt: Date.now(),
      deletedAt: null,
    })
    .returning()
    .get();
}

export function deleteHoliday(id: number): void {
  const db = getDb();
  db.delete(holidays).where(eq(holidays.id, id)).run();
}

export function markDateRangeAsHoliday(
  start: string,
  end: string,
  reason: string
): void {
  const db = getDb();
  const dates = getDateRange(start, end);
  const now = Date.now();

  for (const dateStr of dates) {
    const existing = db
      .select()
      .from(holidays)
      .where(eq(holidays.date, dateStr))
      .get();
    if (!existing) {
      db.insert(holidays)
        .values({
          clientId: generateUuid(),
          date: dateStr,
          reason,
          updatedAt: now,
          deletedAt: null,
        })
        .run();
    } else if (reason && existing.reason !== reason) {
      db.update(holidays)
        .set({ reason, updatedAt: now })
        .where(eq(holidays.id, existing.id))
        .run();
    }
  }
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
  const db = getDb();
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    subjects: db.select().from(subjects).all(),
    classSlots: db.select().from(classSlots).all(),
    attendanceRecords: db.select().from(attendanceRecords).all(),
    holidays: db.select().from(holidays).all(),
  };
}

export function restoreAllData(payload: DatabaseBackupPayload): void {
  const sqlite = getSqlite();
  const db = getDb();
  const normalized = backfillSnapshotToV2(payload);

  sqlite.withTransactionSync(() => {
    db.delete(attendanceRecords).run();
    db.delete(classSlots).run();
    db.delete(subjects).run();
    db.delete(holidays).run();

    for (const s of normalized.subjects) {
      db.insert(subjects).values(s).run();
    }

    for (const slot of normalized.classSlots) {
      db.insert(classSlots).values(slot).run();
    }

    for (const rec of normalized.attendanceRecords) {
      db.insert(attendanceRecords).values(rec).run();
    }

    for (const h of normalized.holidays) {
      db.insert(holidays).values(h).run();
    }
  });
}

export function clearAllData(): void {
  const sqlite = getSqlite();
  const db = getDb();

  sqlite.withTransactionSync(() => {
    db.delete(attendanceRecords).run();
    db.delete(classSlots).run();
    db.delete(subjects).run();
    db.delete(holidays).run();
  });
}
