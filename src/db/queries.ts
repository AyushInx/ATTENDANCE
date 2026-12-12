import { eq, and, desc, asc, gte, lte, isNull, isNotNull } from 'drizzle-orm';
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

export function getAllSubjects(includeArchived = false): SubjectRow[] {
  const db = getDb();
  if (includeArchived) {
    return db
      .select()
      .from(subjects)
      .where(isNull(subjects.deletedAt))
      .orderBy(asc(subjects.name))
      .all();
  }
  return db
    .select()
    .from(subjects)
    .where(and(isNull(subjects.deletedAt), eq(subjects.archived, false)))
    .orderBy(asc(subjects.name))
    .all();
}

export function getSubjectById(id: number): SubjectRow | undefined {
  const db = getDb();
  return db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
    .get();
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
    .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
    .returning()
    .get();
}

export function deleteSubject(id: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    db.update(attendanceRecords)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(attendanceRecords.subjectId, id),
          isNull(attendanceRecords.deletedAt)
        )
      )
      .run();
    db.update(classSlots)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(classSlots.subjectId, id), isNull(classSlots.deletedAt)))
      .run();
    db.update(subjects)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
      .run();
  });
}

export function archiveSubject(id: number): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: true, updatedAt: Date.now() })
    .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
    .run();
}

export function unarchiveSubject(id: number): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: false, updatedAt: Date.now() })
    .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
    .run();
}

export function archiveAllSubjects(): void {
  const db = getDb();
  db.update(subjects)
    .set({ archived: true, updatedAt: Date.now() })
    .where(and(eq(subjects.archived, false), isNull(subjects.deletedAt)))
    .run();
}

export function getSlotsForSubject(subjectId: number): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .where(
      and(eq(classSlots.subjectId, subjectId), isNull(classSlots.deletedAt))
    )
    .orderBy(asc(classSlots.weekday), asc(classSlots.startTime))
    .all();
}

export function getAllSlots(): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .where(isNull(classSlots.deletedAt))
    .orderBy(asc(classSlots.weekday), asc(classSlots.startTime))
    .all();
}

export function getSlotsForWeekday(weekday: number): ClassSlotRow[] {
  const db = getDb();
  return db
    .select()
    .from(classSlots)
    .where(and(eq(classSlots.weekday, weekday), isNull(classSlots.deletedAt)))
    .orderBy(asc(classSlots.startTime))
    .all();
}

export function insertSlot(data: CreateSlotInput): ClassSlotRow {
  const db = getDb();
  const subjectRow = db
    .select()
    .from(subjects)
    .where(and(eq(subjects.id, data.subjectId), isNull(subjects.deletedAt)))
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
  const now = Date.now();
  db.update(classSlots)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(classSlots.id, id), isNull(classSlots.deletedAt)))
    .run();
}

export function deleteSlotsForSubject(subjectId: number): void {
  const db = getDb();
  const now = Date.now();
  db.update(classSlots)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(classSlots.subjectId, subjectId), isNull(classSlots.deletedAt)))
    .run();
}

export function replaceSlotsForSubject(
  subjectId: number,
  nextSlots: { weekday: number; startTime: string; endTime: string }[]
): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();
  const slotKey = (s: { weekday: number; startTime: string; endTime: string }) =>
    `${s.weekday}|${s.startTime}|${s.endTime}`;

  sqlite.withTransactionSync(() => {
    const subjectRow = db
      .select()
      .from(subjects)
      .where(and(eq(subjects.id, subjectId), isNull(subjects.deletedAt)))
      .get();
    if (!subjectRow) {
      throw new Error(`Subject ${subjectId} not found`);
    }

    const existing = db
      .select()
      .from(classSlots)
      .where(and(eq(classSlots.subjectId, subjectId), isNull(classSlots.deletedAt)))
      .all();

    const remainingIncoming = new Set(nextSlots.map(slotKey));
    const keptExistingKeys = new Set<string>();

    for (const slot of existing) {
      const k = slotKey(slot);
      if (remainingIncoming.has(k) && !keptExistingKeys.has(k)) {
        keptExistingKeys.add(k);
      } else {
        db.update(classSlots)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(classSlots.id, slot.id))
          .run();
      }
    }

    const seenNew = new Set<string>();
    for (const slot of nextSlots) {
      const k = slotKey(slot);
      if (keptExistingKeys.has(k) || seenNew.has(k)) continue;
      seenNew.add(k);
      db.insert(classSlots)
        .values({
          clientId: generateUuid(),
          subjectId,
          subjectClientId: subjectRow.clientId,
          weekday: slot.weekday,
          startTime: slot.startTime,
          endTime: slot.endTime,
          updatedAt: now,
          deletedAt: null,
        })
        .run();
    }
  });
}

export function getRecordsForSubject(subjectId: number): AttendanceRecordRow[] {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.subjectId, subjectId),
        isNull(attendanceRecords.deletedAt)
      )
    )
    .orderBy(desc(attendanceRecords.date), desc(attendanceRecords.id))
    .all();
}

export function getRecordsForDate(date: string): AttendanceRecordRow[] {
  const db = getDb();
  return db
    .select()
    .from(attendanceRecords)
    .where(
      and(eq(attendanceRecords.date, date), isNull(attendanceRecords.deletedAt))
    )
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
        eq(attendanceRecords.date, date),
        isNull(attendanceRecords.deletedAt)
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
        lte(attendanceRecords.date, end),
        isNull(attendanceRecords.deletedAt)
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
            eq(attendanceRecords.date, data.date),
            isNull(attendanceRecords.deletedAt)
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
            eq(attendanceRecords.note, noteValue),
            isNull(attendanceRecords.deletedAt)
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
    .where(and(eq(subjects.id, data.subjectId), isNull(subjects.deletedAt)))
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
    .where(and(eq(attendanceRecords.id, id), isNull(attendanceRecords.deletedAt)))
    .returning()
    .get();
}

export function deleteRecord(id: number): void {
  const db = getDb();
  const now = Date.now();
  db.update(attendanceRecords)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(attendanceRecords.id, id), isNull(attendanceRecords.deletedAt)))
    .run();
}

export function getAttendanceCounts(
  subjectId: number
): { present: number; absent: number; noClass: number } {
  const db = getDb();
  const records = db
    .select()
    .from(attendanceRecords)
    .where(
      and(
        eq(attendanceRecords.subjectId, subjectId),
        isNull(attendanceRecords.deletedAt)
      )
    )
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
  return db
    .select()
    .from(holidays)
    .where(isNull(holidays.deletedAt))
    .orderBy(desc(holidays.date))
    .all();
}

export function getHolidayForDate(date: string): HolidayRow | undefined {
  const db = getDb();
  return db
    .select()
    .from(holidays)
    .where(and(eq(holidays.date, date), isNull(holidays.deletedAt)))
    .get();
}

export function insertHoliday(date: string, reason: string): HolidayRow {
  const db = getDb();
  const now = Date.now();
  const existing = db
    .select()
    .from(holidays)
    .where(and(eq(holidays.date, date), isNull(holidays.deletedAt)))
    .get();
  if (existing) {
    return db
      .update(holidays)
      .set({ reason, updatedAt: now })
      .where(eq(holidays.id, existing.id))
      .returning()
      .get();
  }
  return db
    .insert(holidays)
    .values({
      clientId: generateUuid(),
      date,
      reason,
      updatedAt: now,
      deletedAt: null,
    })
    .returning()
    .get();
}

export function deleteHoliday(id: number): void {
  const db = getDb();
  const now = Date.now();
  db.update(holidays)
    .set({ deletedAt: now, updatedAt: now })
    .where(and(eq(holidays.id, id), isNull(holidays.deletedAt)))
    .run();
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
      .where(and(eq(holidays.date, dateStr), isNull(holidays.deletedAt)))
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

export function purgeAckedTombstones(options?: {
  now?: number;
  maxAgeMs?: number;
  unackedClientIds?: Set<string>;
}): number {
  const sqlite = getSqlite();
  const db = getDb();
  const now = options?.now ?? Date.now();
  const cutoff = now - (options?.maxAgeMs ?? TOMBSTONE_RETENTION_MS);
  const unacked = options?.unackedClientIds ?? new Set<string>();
  let purged = 0;

  sqlite.withTransactionSync(() => {
    const expiredRecords = db
      .select()
      .from(attendanceRecords)
      .where(isNotNull(attendanceRecords.deletedAt))
      .all()
      .filter(
        (r) =>
          r.deletedAt !== null &&
          r.deletedAt <= cutoff &&
          !unacked.has(r.clientId)
      );

    for (const r of expiredRecords) {
      db.delete(attendanceRecords).where(eq(attendanceRecords.id, r.id)).run();
      purged += 1;
    }

    const remainingSlotClients = new Set(
      db
        .select({ slotClientId: attendanceRecords.slotClientId })
        .from(attendanceRecords)
        .all()
        .map((r) => r.slotClientId)
        .filter((x): x is string => typeof x === 'string')
    );

    const expiredSlots = db
      .select()
      .from(classSlots)
      .where(isNotNull(classSlots.deletedAt))
      .all()
      .filter(
        (sl) =>
          sl.deletedAt !== null &&
          sl.deletedAt <= cutoff &&
          !unacked.has(sl.clientId) &&
          !remainingSlotClients.has(sl.clientId)
      );

    for (const sl of expiredSlots) {
      db.delete(classSlots).where(eq(classSlots.id, sl.id)).run();
      purged += 1;
    }

    const remainingSubjectClients = new Set<string>();
    for (const sl of db
      .select({ subjectClientId: classSlots.subjectClientId })
      .from(classSlots)
      .all()) {
      remainingSubjectClients.add(sl.subjectClientId);
    }
    for (const r of db
      .select({ subjectClientId: attendanceRecords.subjectClientId })
      .from(attendanceRecords)
      .all()) {
      remainingSubjectClients.add(r.subjectClientId);
    }

    const expiredSubjects = db
      .select()
      .from(subjects)
      .where(isNotNull(subjects.deletedAt))
      .all()
      .filter(
        (s) =>
          s.deletedAt !== null &&
          s.deletedAt <= cutoff &&
          !unacked.has(s.clientId) &&
          !remainingSubjectClients.has(s.clientId)
      );

    for (const s of expiredSubjects) {
      db.delete(subjects).where(eq(subjects.id, s.id)).run();
      purged += 1;
    }

    const expiredHolidays = db
      .select()
      .from(holidays)
      .where(isNotNull(holidays.deletedAt))
      .all()
      .filter(
        (h) =>
          h.deletedAt !== null &&
          h.deletedAt <= cutoff &&
          !unacked.has(h.clientId)
      );

    for (const h of expiredHolidays) {
      db.delete(holidays).where(eq(holidays.id, h.id)).run();
      purged += 1;
    }
  });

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
  const db = getDb();
  return {
    version: 2,
    exportedAt: new Date().toISOString(),
    subjects: db.select().from(subjects).where(isNull(subjects.deletedAt)).all(),
    classSlots: db.select().from(classSlots).where(isNull(classSlots.deletedAt)).all(),
    attendanceRecords: db
      .select()
      .from(attendanceRecords)
      .where(isNull(attendanceRecords.deletedAt))
      .all(),
    holidays: db.select().from(holidays).where(isNull(holidays.deletedAt)).all(),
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
