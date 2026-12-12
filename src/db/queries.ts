/**
 * Database query helpers.
 */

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
import { getDateRange } from '../utils/date';

// ── Subjects ───────────────────────────────────────────────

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

export function insertSubject(data: SubjectInsert): SubjectRow {
  const db = getDb();
  return db.insert(subjects).values(data).returning().get();
}

export function updateSubject(
  id: number,
  data: Partial<SubjectInsert>
): SubjectRow | undefined {
  const db = getDb();
  return db
    .update(subjects)
    .set(data)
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
  db.update(subjects).set({ archived: true }).where(eq(subjects.id, id)).run();
}

export function unarchiveSubject(id: number): void {
  const db = getDb();
  db.update(subjects).set({ archived: false }).where(eq(subjects.id, id)).run();
}

export function archiveAllSubjects(): void {
  const db = getDb();
  db.update(subjects).set({ archived: true }).where(eq(subjects.archived, false)).run();
}

// ── Class Slots ────────────────────────────────────────────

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

export function insertSlot(data: ClassSlotInsert): ClassSlotRow {
  const db = getDb();
  return db.insert(classSlots).values(data).returning().get();
}

export function deleteSlot(id: number): void {
  const db = getDb();
  db.delete(classSlots).where(eq(classSlots.id, id)).run();
}

export function deleteSlotsForSubject(subjectId: number): void {
  const db = getDb();
  db.delete(classSlots).where(eq(classSlots.subjectId, subjectId)).run();
}

// ── Attendance Records ─────────────────────────────────────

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

export function upsertRecord(
  data: AttendanceRecordInsert
): AttendanceRecordRow {
  const db = getDb();
  const noteValue = data.note ?? '';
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
      .set({ status: data.status, note: data.note ?? existing.note ?? '' })
      .where(eq(attendanceRecords.id, existing.id))
      .returning()
      .get();
  }
  return db.insert(attendanceRecords).values(data).returning().get();
}

export function updateRecordById(
  id: number,
  status: 'present' | 'absent' | 'no_class',
  note?: string
): AttendanceRecordRow | undefined {
  const db = getDb();
  const patch: Partial<AttendanceRecordInsert> = { status };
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

// ── Holidays ───────────────────────────────────────────────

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
  return db.insert(holidays).values({ date, reason }).returning().get();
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

  for (const dateStr of dates) {
    const existing = db
      .select()
      .from(holidays)
      .where(eq(holidays.date, dateStr))
      .get();
    if (!existing) {
      db.insert(holidays).values({ date: dateStr, reason }).run();
    } else if (reason && existing.reason !== reason) {
      db.update(holidays)
        .set({ reason })
        .where(eq(holidays.id, existing.id))
        .run();
    }
  }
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
  const db = getDb();
  return {
    version: 1,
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

  sqlite.withTransactionSync(() => {
    db.delete(attendanceRecords).run();
    db.delete(classSlots).run();
    db.delete(subjects).run();
    db.delete(holidays).run();

    for (const s of payload.subjects) {
      db.insert(subjects)
        .values({
          id: s.id,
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
          archived: s.archived,
          createdAt: s.createdAt,
        })
        .run();
    }

    for (const slot of payload.classSlots) {
      db.insert(classSlots)
        .values({
          id: slot.id,
          subjectId: slot.subjectId,
          weekday: slot.weekday,
          startTime: slot.startTime,
          endTime: slot.endTime,
        })
        .run();
    }

    for (const rec of payload.attendanceRecords) {
      db.insert(attendanceRecords)
        .values({
          id: rec.id,
          slotId: rec.slotId,
          subjectId: rec.subjectId,
          date: rec.date,
          status: rec.status,
          isExtra: rec.isExtra,
          note: rec.note,
        })
        .run();
    }

    for (const h of payload.holidays) {
      db.insert(holidays)
        .values({
          id: h.id,
          date: h.date,
          reason: h.reason,
        })
        .run();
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
