import { eq, and, desc, asc, gte, lte, isNull, isNotNull, inArray } from 'drizzle-orm';
import { getDb, getSqlite } from './index';
import {
  subjects,
  classSlots,
  attendanceRecords,
  holidays,
  syncOutbox,
  type SyncEntityType,
  type SyncOpType,
  type SyncOutboxItem,
  type SubjectInsert,
  type ClassSlotInsert,
  type AttendanceRecordInsert,
  type SubjectRow,
  type ClassSlotRow,
  type AttendanceRecordRow,
  type HolidayRow,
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

function enqueueOutboxOp(
  entity: SyncEntityType,
  clientId: string,
  op: SyncOpType,
  data: Record<string, unknown>,
  updatedAt: number
): void {
  const db = getDb();
  const existing = db
    .select()
    .from(syncOutbox)
    .where(eq(syncOutbox.clientId, clientId))
    .get();
  const nextOpId = generateUuid();
  const nextUpdatedAt = existing ? Math.max(existing.updatedAt, updatedAt) : updatedAt;
  const serialized = JSON.stringify(data);

  if (existing) {
    db.delete(syncOutbox).where(eq(syncOutbox.clientId, clientId)).run();
  }
  db.insert(syncOutbox)
    .values({
      opId: nextOpId,
      entity,
      clientId,
      op,
      data: serialized,
      updatedAt: nextUpdatedAt,
    })
    .run();
}

export function getOutboxItems(limit = 200): SyncOutboxItem[] {
  const db = getDb();
  const rows = db
    .select()
    .from(syncOutbox)
    .orderBy(asc(syncOutbox.updatedAt), asc(syncOutbox.opId))
    .limit(limit)
    .all();

  return rows.map((r) => ({
    opId: r.opId,
    entity: r.entity,
    clientId: r.clientId,
    op: r.op,
    data: JSON.parse(r.data) as Record<string, unknown>,
    updatedAt: r.updatedAt,
  }));
}

export function getOutboxCount(): number {
  const sqlite = getSqlite();
  const row = sqlite.getFirstSync<{ cnt: number }>('SELECT COUNT(*) as cnt FROM sync_outbox');
  return Number(row?.cnt ?? 0);
}

export function getUnackedOutboxClientIds(): Set<string> {
  const db = getDb();
  const rows = db.select({ clientId: syncOutbox.clientId }).from(syncOutbox).all();
  return new Set(rows.map((r) => r.clientId));
}

export function removeOutboxOpsByIds(opIds: string[]): void {
  if (opIds.length === 0) return;
  const db = getDb();
  db.delete(syncOutbox).where(inArray(syncOutbox.opId, opIds)).run();
}

export function clearOutbox(): void {
  const db = getDb();
  db.delete(syncOutbox).run();
}

export function enqueueAllActiveToOutbox(): void {
  const sqlite = getSqlite();
  const db = getDb();
  sqlite.withTransactionSync(() => {
    const allSubjects = db.select().from(subjects).where(isNull(subjects.deletedAt)).all();
    for (const s of allSubjects) {
      enqueueOutboxOp('subject', s.clientId, 'upsert', subjectToOutboxData(s), s.updatedAt);
    }
    const allSlots = db.select().from(classSlots).where(isNull(classSlots.deletedAt)).all();
    for (const sl of allSlots) {
      enqueueOutboxOp('class_slot', sl.clientId, 'upsert', slotToOutboxData(sl), sl.updatedAt);
    }
    const allRecords = db
      .select()
      .from(attendanceRecords)
      .where(isNull(attendanceRecords.deletedAt))
      .all();
    for (const r of allRecords) {
      enqueueOutboxOp(
        'attendance_record',
        r.clientId,
        'upsert',
        recordToOutboxData(r),
        r.updatedAt
      );
    }
    const allHolidays = db.select().from(holidays).where(isNull(holidays.deletedAt)).all();
    for (const h of allHolidays) {
      enqueueOutboxOp('holiday', h.clientId, 'upsert', holidayToOutboxData(h), h.updatedAt);
    }
  });
}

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
  const sqlite = getSqlite();
  const db = getDb();
  const now = data.updatedAt ?? Date.now();
  let inserted!: SubjectRow;

  sqlite.withTransactionSync(() => {
    inserted = db
      .insert(subjects)
      .values({
        ...data,
        clientId: data.clientId ?? generateUuid(),
        updatedAt: now,
        deletedAt: data.deletedAt ?? null,
      })
      .returning()
      .get();
    enqueueOutboxOp(
      'subject',
      inserted.clientId,
      'upsert',
      subjectToOutboxData(inserted),
      inserted.updatedAt
    );
  });

  return inserted;
}

export function updateSubject(
  id: number,
  data: Partial<SubjectInsert>
): SubjectRow | undefined {
  const sqlite = getSqlite();
  const db = getDb();
  const now = data.updatedAt ?? Date.now();
  let updated: SubjectRow | undefined;

  sqlite.withTransactionSync(() => {
    updated = db
      .update(subjects)
      .set({
        ...data,
        updatedAt: now,
      })
      .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
      .returning()
      .get();
    if (updated) {
      enqueueOutboxOp(
        'subject',
        updated.clientId,
        'upsert',
        subjectToOutboxData(updated),
        updated.updatedAt
      );
    }
  });

  return updated;
}

export function deleteSubject(id: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const recs = db
      .update(attendanceRecords)
      .set({ deletedAt: now, updatedAt: now })
      .where(
        and(
          eq(attendanceRecords.subjectId, id),
          isNull(attendanceRecords.deletedAt)
        )
      )
      .returning()
      .all();

    for (const r of recs) {
      enqueueOutboxOp(
        'attendance_record',
        r.clientId,
        'delete',
        recordToOutboxData(r),
        now
      );
    }

    const slots = db
      .update(classSlots)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(classSlots.subjectId, id), isNull(classSlots.deletedAt)))
      .returning()
      .all();

    for (const sl of slots) {
      enqueueOutboxOp('class_slot', sl.clientId, 'delete', slotToOutboxData(sl), now);
    }

    const deletedSubs = db
      .update(subjects)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(subjects.id, id), isNull(subjects.deletedAt)))
      .returning()
      .all();

    for (const s of deletedSubs) {
      enqueueOutboxOp('subject', s.clientId, 'delete', subjectToOutboxData(s), now);
    }
  });
}

export function archiveSubject(id: number): void {
  updateSubject(id, { archived: true });
}

export function unarchiveSubject(id: number): void {
  updateSubject(id, { archived: false });
}

export function archiveAllSubjects(): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const updated = db
      .update(subjects)
      .set({ archived: true, updatedAt: now })
      .where(and(eq(subjects.archived, false), isNull(subjects.deletedAt)))
      .returning()
      .all();

    for (const s of updated) {
      enqueueOutboxOp('subject', s.clientId, 'upsert', subjectToOutboxData(s), now);
    }
  });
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
  const sqlite = getSqlite();
  const db = getDb();
  const now = data.updatedAt ?? Date.now();
  let inserted!: ClassSlotRow;

  sqlite.withTransactionSync(() => {
    const subjectRow = db
      .select()
      .from(subjects)
      .where(and(eq(subjects.id, data.subjectId), isNull(subjects.deletedAt)))
      .get();
    const subjectClientId = data.subjectClientId ?? subjectRow?.clientId;
    if (!subjectClientId) {
      throw new Error(`Subject ${data.subjectId} not found`);
    }
    inserted = db
      .insert(classSlots)
      .values({
        ...data,
        clientId: data.clientId ?? generateUuid(),
        subjectClientId,
        updatedAt: now,
        deletedAt: data.deletedAt ?? null,
      })
      .returning()
      .get();
    enqueueOutboxOp(
      'class_slot',
      inserted.clientId,
      'upsert',
      slotToOutboxData(inserted),
      inserted.updatedAt
    );
  });

  return inserted;
}

export function deleteSlot(id: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const deleted = db
      .update(classSlots)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(classSlots.id, id), isNull(classSlots.deletedAt)))
      .returning()
      .all();
    for (const sl of deleted) {
      enqueueOutboxOp('class_slot', sl.clientId, 'delete', slotToOutboxData(sl), now);
    }
  });
}

export function deleteSlotsForSubject(subjectId: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const deleted = db
      .update(classSlots)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(classSlots.subjectId, subjectId), isNull(classSlots.deletedAt)))
      .returning()
      .all();
    for (const sl of deleted) {
      enqueueOutboxOp('class_slot', sl.clientId, 'delete', slotToOutboxData(sl), now);
    }
  });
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
        const tombstoned = db
          .update(classSlots)
          .set({ deletedAt: now, updatedAt: now })
          .where(eq(classSlots.id, slot.id))
          .returning()
          .get();
        if (tombstoned) {
          enqueueOutboxOp(
            'class_slot',
            tombstoned.clientId,
            'delete',
            slotToOutboxData(tombstoned),
            now
          );
        }
      }
    }

    const seenNew = new Set<string>();
    for (const slot of nextSlots) {
      const k = slotKey(slot);
      if (keptExistingKeys.has(k) || seenNew.has(k)) continue;
      seenNew.add(k);
      const created = db
        .insert(classSlots)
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
        .returning()
        .get();
      enqueueOutboxOp(
        'class_slot',
        created.clientId,
        'upsert',
        slotToOutboxData(created),
        now
      );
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
  const sqlite = getSqlite();
  const db = getDb();
  const noteValue = data.note ?? '';
  const now = data.updatedAt ?? Date.now();
  let saved!: AttendanceRecordRow;

  sqlite.withTransactionSync(() => {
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
      saved = db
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
    } else {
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

      saved = db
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

    enqueueOutboxOp(
      'attendance_record',
      saved.clientId,
      'upsert',
      recordToOutboxData(saved),
      saved.updatedAt
    );
  });

  return saved;
}

export function updateRecordById(
  id: number,
  status: 'present' | 'absent' | 'no_class',
  note?: string
): AttendanceRecordRow | undefined {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();
  const patch: Partial<AttendanceRecordInsert> = {
    status,
    updatedAt: now,
  };
  if (note !== undefined) {
    patch.note = note;
  }

  let updated: AttendanceRecordRow | undefined;
  sqlite.withTransactionSync(() => {
    updated = db
      .update(attendanceRecords)
      .set(patch)
      .where(and(eq(attendanceRecords.id, id), isNull(attendanceRecords.deletedAt)))
      .returning()
      .get();
    if (updated) {
      enqueueOutboxOp(
        'attendance_record',
        updated.clientId,
        'upsert',
        recordToOutboxData(updated),
        updated.updatedAt
      );
    }
  });

  return updated;
}

export function deleteRecord(id: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const deleted = db
      .update(attendanceRecords)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(attendanceRecords.id, id), isNull(attendanceRecords.deletedAt)))
      .returning()
      .all();
    for (const r of deleted) {
      enqueueOutboxOp(
        'attendance_record',
        r.clientId,
        'delete',
        recordToOutboxData(r),
        now
      );
    }
  });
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
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();
  let saved!: HolidayRow;

  sqlite.withTransactionSync(() => {
    const existing = db
      .select()
      .from(holidays)
      .where(and(eq(holidays.date, date), isNull(holidays.deletedAt)))
      .get();
    if (existing) {
      saved = db
        .update(holidays)
        .set({ reason, updatedAt: now })
        .where(eq(holidays.id, existing.id))
        .returning()
        .get();
    } else {
      saved = db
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
    enqueueOutboxOp('holiday', saved.clientId, 'upsert', holidayToOutboxData(saved), now);
  });

  return saved;
}

export function deleteHoliday(id: number): void {
  const sqlite = getSqlite();
  const db = getDb();
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    const deleted = db
      .update(holidays)
      .set({ deletedAt: now, updatedAt: now })
      .where(and(eq(holidays.id, id), isNull(holidays.deletedAt)))
      .returning()
      .all();
    for (const h of deleted) {
      enqueueOutboxOp('holiday', h.clientId, 'delete', holidayToOutboxData(h), now);
    }
  });
}

export function markDateRangeAsHoliday(
  start: string,
  end: string,
  reason: string
): void {
  const sqlite = getSqlite();
  const db = getDb();
  const dates = getDateRange(start, end);
  const now = Date.now();

  sqlite.withTransactionSync(() => {
    for (const dateStr of dates) {
      const existing = db
        .select()
        .from(holidays)
        .where(and(eq(holidays.date, dateStr), isNull(holidays.deletedAt)))
        .get();
      if (!existing) {
        const created = db
          .insert(holidays)
          .values({
            clientId: generateUuid(),
            date: dateStr,
            reason,
            updatedAt: now,
            deletedAt: null,
          })
          .returning()
          .get();
        enqueueOutboxOp(
          'holiday',
          created.clientId,
          'upsert',
          holidayToOutboxData(created),
          now
        );
      } else if (reason && existing.reason !== reason) {
        const updated = db
          .update(holidays)
          .set({ reason, updatedAt: now })
          .where(eq(holidays.id, existing.id))
          .returning()
          .get();
        enqueueOutboxOp(
          'holiday',
          updated.clientId,
          'upsert',
          holidayToOutboxData(updated),
          now
        );
      }
    }
  });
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
  const unacked = options?.unackedClientIds ?? getUnackedOutboxClientIds();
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

export function restoreAllData(
  payload: DatabaseBackupPayload,
  options?: { enqueueOutbox?: boolean }
): void {
  const sqlite = getSqlite();
  const db = getDb();
  const normalized = backfillSnapshotToV2(payload);

  sqlite.withTransactionSync(() => {
    db.delete(attendanceRecords).run();
    db.delete(classSlots).run();
    db.delete(subjects).run();
    db.delete(holidays).run();
    if (options?.enqueueOutbox) {
      db.delete(syncOutbox).run();
    }

    for (const s of normalized.subjects) {
      db.insert(subjects).values(s).run();
      if (options?.enqueueOutbox && s.deletedAt === null) {
        enqueueOutboxOp('subject', s.clientId, 'upsert', subjectToOutboxData(s), s.updatedAt);
      }
    }

    for (const slot of normalized.classSlots) {
      db.insert(classSlots).values(slot).run();
      if (options?.enqueueOutbox && slot.deletedAt === null) {
        enqueueOutboxOp(
          'class_slot',
          slot.clientId,
          'upsert',
          slotToOutboxData(slot),
          slot.updatedAt
        );
      }
    }

    for (const rec of normalized.attendanceRecords) {
      db.insert(attendanceRecords).values(rec).run();
      if (options?.enqueueOutbox && rec.deletedAt === null) {
        enqueueOutboxOp(
          'attendance_record',
          rec.clientId,
          'upsert',
          recordToOutboxData(rec),
          rec.updatedAt
        );
      }
    }

    for (const h of normalized.holidays) {
      db.insert(holidays).values(h).run();
      if (options?.enqueueOutbox && h.deletedAt === null) {
        enqueueOutboxOp('holiday', h.clientId, 'upsert', holidayToOutboxData(h), h.updatedAt);
      }
    }
  });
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

  const sqlite = getSqlite();
  const db = getDb();
  const affectedSet = new Set<string>();

  const ordered = [...changes].sort(
    (a, b) =>
      SYNC_ENTITY_ORDER[a.entity] - SYNC_ENTITY_ORDER[b.entity] ||
      a.serverSeq - b.serverSeq
  );

  sqlite.withTransactionSync(() => {
    const outboxRows = db.select().from(syncOutbox).all();
    const pendingByClientId = new Map<string, SyncOutboxItem>();
    for (const row of outboxRows) {
      pendingByClientId.set(row.clientId, {
        opId: row.opId,
        entity: row.entity,
        clientId: row.clientId,
        op: row.op,
        data: JSON.parse(row.data) as Record<string, unknown>,
        updatedAt: row.updatedAt,
      });
    }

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
        const local = db
          .select()
          .from(subjects)
          .where(eq(subjects.clientId, change.clientId))
          .get();
        if (
          !shouldApplyIncomingOverLocal(
            change.op,
            incomingUpdatedAt,
            local,
            pending
          )
        ) {
          continue;
        }
        if (pending && incomingUpdatedAt > pending.updatedAt) {
          db.delete(syncOutbox).where(eq(syncOutbox.opId, pending.opId)).run();
          pendingByClientId.delete(change.clientId);
        }
        if (local) {
          db.update(subjects)
            .set({
              name: typeof data.name === 'string' ? data.name : local.name,
              color: typeof data.color === 'string' ? data.color : local.color,
              colorTint:
                typeof data.colorTint === 'string'
                  ? data.colorTint
                  : local.colorTint,
              teacher:
                typeof data.teacher === 'string' ? data.teacher : local.teacher,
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
                typeof data.archived === 'boolean'
                  ? data.archived
                  : local.archived,
              createdAt:
                typeof data.createdAt === 'string'
                  ? data.createdAt
                  : local.createdAt,
              updatedAt: incomingUpdatedAt,
              deletedAt: incomingDeletedAt,
            })
            .where(eq(subjects.id, local.id))
            .run();
        } else {
          db.insert(subjects)
            .values({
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
            })
            .run();
        }
        result.subjectsChanged = true;
        affectedSet.add(change.clientId);
      } else if (change.entity === 'class_slot') {
        const subjectClientId =
          typeof data.subjectClientId === 'string' ? data.subjectClientId : '';
        if (!subjectClientId) continue;
        const parentSubject = db
          .select()
          .from(subjects)
          .where(eq(subjects.clientId, subjectClientId))
          .get();
        if (!parentSubject) continue;

        const local = db
          .select()
          .from(classSlots)
          .where(eq(classSlots.clientId, change.clientId))
          .get();
        if (
          !shouldApplyIncomingOverLocal(
            change.op,
            incomingUpdatedAt,
            local,
            pending
          )
        ) {
          continue;
        }
        if (pending && incomingUpdatedAt > pending.updatedAt) {
          db.delete(syncOutbox).where(eq(syncOutbox.opId, pending.opId)).run();
          pendingByClientId.delete(change.clientId);
        }
        if (local) {
          db.update(classSlots)
            .set({
              subjectId: parentSubject.id,
              subjectClientId,
              weekday:
                typeof data.weekday === 'number' ? data.weekday : local.weekday,
              startTime:
                typeof data.startTime === 'string'
                  ? data.startTime
                  : local.startTime,
              endTime:
                typeof data.endTime === 'string' ? data.endTime : local.endTime,
              updatedAt: incomingUpdatedAt,
              deletedAt: incomingDeletedAt,
            })
            .where(eq(classSlots.id, local.id))
            .run();
        } else {
          db.insert(classSlots)
            .values({
              clientId: change.clientId,
              subjectId: parentSubject.id,
              subjectClientId,
              weekday: typeof data.weekday === 'number' ? data.weekday : 0,
              startTime:
                typeof data.startTime === 'string' ? data.startTime : '08:00',
              endTime: typeof data.endTime === 'string' ? data.endTime : '09:00',
              updatedAt: incomingUpdatedAt,
              deletedAt: incomingDeletedAt,
            })
            .run();
        }
        result.slotsChanged = true;
        affectedSet.add(subjectClientId);
      } else if (change.entity === 'attendance_record') {
        const subjectClientId =
          typeof data.subjectClientId === 'string' ? data.subjectClientId : '';
        if (!subjectClientId) continue;
        const parentSubject = db
          .select()
          .from(subjects)
          .where(eq(subjects.clientId, subjectClientId))
          .get();
        if (!parentSubject) continue;

        const slotClientId =
          typeof data.slotClientId === 'string' ? data.slotClientId : null;
        const parentSlot = slotClientId
          ? db
              .select()
              .from(classSlots)
              .where(eq(classSlots.clientId, slotClientId))
              .get()
          : undefined;

        const local = db
          .select()
          .from(attendanceRecords)
          .where(eq(attendanceRecords.clientId, change.clientId))
          .get();
        if (
          !shouldApplyIncomingOverLocal(
            change.op,
            incomingUpdatedAt,
            local,
            pending
          )
        ) {
          continue;
        }
        if (pending && incomingUpdatedAt > pending.updatedAt) {
          db.delete(syncOutbox).where(eq(syncOutbox.opId, pending.opId)).run();
          pendingByClientId.delete(change.clientId);
        }

        const dateVal = typeof data.date === 'string' ? data.date : local?.date ?? '';
        let resolvedUpdatedAt = incomingUpdatedAt;
        let resolvedDeletedAt = incomingDeletedAt;

        if (resolvedDeletedAt === null && slotClientId !== null) {
          const dup = db
            .select()
            .from(attendanceRecords)
            .where(
              and(
                eq(attendanceRecords.subjectClientId, subjectClientId),
                eq(attendanceRecords.slotClientId, slotClientId),
                eq(attendanceRecords.date, dateVal),
                isNull(attendanceRecords.deletedAt)
              )
            )
            .get();
          if (dup && dup.clientId !== change.clientId) {
            const incomingBeatsDup =
              incomingUpdatedAt > dup.updatedAt ||
              (incomingUpdatedAt === dup.updatedAt && change.clientId > dup.clientId);
            if (!incomingBeatsDup) {
              resolvedUpdatedAt = dup.updatedAt;
              resolvedDeletedAt = dup.updatedAt;
            } else {
              db.update(attendanceRecords)
                .set({ deletedAt: incomingUpdatedAt, updatedAt: incomingUpdatedAt })
                .where(eq(attendanceRecords.id, dup.id))
                .run();
              const dupPending = pendingByClientId.get(dup.clientId);
              if (dupPending && dupPending.updatedAt <= incomingUpdatedAt) {
                db.delete(syncOutbox).where(eq(syncOutbox.opId, dupPending.opId)).run();
                pendingByClientId.delete(dup.clientId);
              }
            }
          }
        }

        if (local) {
          db.update(attendanceRecords)
            .set({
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
            })
            .where(eq(attendanceRecords.id, local.id))
            .run();
        } else {
          db.insert(attendanceRecords)
            .values({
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
            })
            .run();
        }
        affectedSet.add(subjectClientId);
      } else if (change.entity === 'holiday') {
        const local = db
          .select()
          .from(holidays)
          .where(eq(holidays.clientId, change.clientId))
          .get();
        if (
          !shouldApplyIncomingOverLocal(
            change.op,
            incomingUpdatedAt,
            local,
            pending
          )
        ) {
          continue;
        }
        if (pending && incomingUpdatedAt > pending.updatedAt) {
          db.delete(syncOutbox).where(eq(syncOutbox.opId, pending.opId)).run();
          pendingByClientId.delete(change.clientId);
        }

        const dateVal = typeof data.date === 'string' ? data.date : local?.date ?? '';
        let resolvedUpdatedAt = incomingUpdatedAt;
        let resolvedDeletedAt = incomingDeletedAt;

        if (resolvedDeletedAt === null && dateVal) {
          const dup = db
            .select()
            .from(holidays)
            .where(and(eq(holidays.date, dateVal), isNull(holidays.deletedAt)))
            .get();
          if (dup && dup.clientId !== change.clientId) {
            const incomingBeatsDup =
              incomingUpdatedAt > dup.updatedAt ||
              (incomingUpdatedAt === dup.updatedAt && change.clientId > dup.clientId);
            if (!incomingBeatsDup) {
              resolvedUpdatedAt = dup.updatedAt;
              resolvedDeletedAt = dup.updatedAt;
            } else {
              db.update(holidays)
                .set({ deletedAt: incomingUpdatedAt, updatedAt: incomingUpdatedAt })
                .where(eq(holidays.id, dup.id))
                .run();
              const dupPending = pendingByClientId.get(dup.clientId);
              if (dupPending && dupPending.updatedAt <= incomingUpdatedAt) {
                db.delete(syncOutbox).where(eq(syncOutbox.opId, dupPending.opId)).run();
                pendingByClientId.delete(dup.clientId);
              }
            }
          }
        }

        if (local) {
          db.update(holidays)
            .set({
              date: dateVal,
              reason: typeof data.reason === 'string' ? data.reason : local.reason,
              updatedAt: resolvedUpdatedAt,
              deletedAt: resolvedDeletedAt,
            })
            .where(eq(holidays.id, local.id))
            .run();
        } else {
          db.insert(holidays)
            .values({
              clientId: change.clientId,
              date: dateVal,
              reason: typeof data.reason === 'string' ? data.reason : '',
              updatedAt: resolvedUpdatedAt,
              deletedAt: resolvedDeletedAt,
            })
            .run();
        }
        result.holidaysChanged = true;
      }
    }
  });

  result.affectedSubjectClientIds = Array.from(affectedSet);
  return result;
}

export function clearAllData(): void {
  const sqlite = getSqlite();
  const db = getDb();

  sqlite.withTransactionSync(() => {
    db.delete(syncOutbox).run();
    db.delete(attendanceRecords).run();
    db.delete(classSlots).run();
    db.delete(subjects).run();
    db.delete(holidays).run();
  });
}
