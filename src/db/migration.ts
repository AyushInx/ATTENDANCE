import type {
  AttendanceRecordRow,
  ClassSlotRow,
  HolidayRow,
  SubjectRow,
} from './schema';
import { generateUuid } from '../utils/uuid';

export const PRE_V2_BACKUP_KEY = 'attendance_pre_v2_backup_v1';

export interface LegacySubjectInput {
  id: number;
  clientId?: string | null;
  name: string;
  color: string;
  colorTint: string;
  teacher: string;
  room: string;
  target: number;
  type: 'lecture' | 'lab' | 'tutorial';
  initialPresent: number;
  initialAbsent: number;
  startDate: string | null;
  archived: boolean | number;
  createdAt: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export interface LegacyClassSlotInput {
  id: number;
  clientId?: string | null;
  subjectId: number;
  subjectClientId?: string | null;
  weekday: number;
  startTime: string;
  endTime: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export interface LegacyAttendanceRecordInput {
  id: number;
  clientId?: string | null;
  slotId: number | null;
  slotClientId?: string | null;
  subjectId: number;
  subjectClientId?: string | null;
  date: string;
  status: 'present' | 'absent' | 'no_class';
  isExtra: boolean | number;
  note: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export interface LegacyHolidayInput {
  id: number;
  clientId?: string | null;
  date: string;
  reason: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export interface LegacyDatabaseSnapshot {
  version?: number;
  exportedAt?: string;
  subjects: LegacySubjectInput[];
  classSlots: LegacyClassSlotInput[];
  attendanceRecords: LegacyAttendanceRecordInput[];
  holidays: LegacyHolidayInput[];
}

export interface NormalizedV2Snapshot {
  subjects: SubjectRow[];
  classSlots: ClassSlotRow[];
  attendanceRecords: AttendanceRecordRow[];
  holidays: HolidayRow[];
}

export function backfillSnapshotToV2(
  input: LegacyDatabaseSnapshot,
  options?: { now?: number; uuidFn?: () => string }
): NormalizedV2Snapshot {
  const now = options?.now ?? Date.now();
  const nextUuid = options?.uuidFn ?? generateUuid;

  const subjectIdToClientId = new Map<number, string>();
  const validSubjectClientIds = new Set<string>();
  const subjects: SubjectRow[] = [];

  for (const s of input.subjects) {
    const clientId =
      typeof s.clientId === 'string' && s.clientId.length > 0
        ? s.clientId
        : nextUuid();
    const updatedAt =
      typeof s.updatedAt === 'number' && s.updatedAt > 0 ? s.updatedAt : now;
    const deletedAt = typeof s.deletedAt === 'number' ? s.deletedAt : null;

    subjectIdToClientId.set(s.id, clientId);
    validSubjectClientIds.add(clientId);

    subjects.push({
      id: s.id,
      clientId,
      name: s.name,
      color: s.color,
      colorTint: s.colorTint,
      teacher: s.teacher ?? '',
      room: s.room ?? '',
      target: s.target ?? 75,
      type: s.type ?? 'lecture',
      initialPresent: s.initialPresent ?? 0,
      initialAbsent: s.initialAbsent ?? 0,
      startDate: s.startDate ?? null,
      archived: Boolean(s.archived),
      createdAt: s.createdAt ?? '',
      updatedAt,
      deletedAt,
    });
  }

  const slotIdToClientId = new Map<number, string>();
  const validSlotClientIds = new Set<string>();
  const classSlots: ClassSlotRow[] = [];

  for (const sl of input.classSlots) {
    const subjectClientId =
      typeof sl.subjectClientId === 'string' &&
      validSubjectClientIds.has(sl.subjectClientId)
        ? sl.subjectClientId
        : subjectIdToClientId.get(sl.subjectId);

    if (!subjectClientId) continue;

    const clientId =
      typeof sl.clientId === 'string' && sl.clientId.length > 0
        ? sl.clientId
        : nextUuid();
    const updatedAt =
      typeof sl.updatedAt === 'number' && sl.updatedAt > 0 ? sl.updatedAt : now;
    const deletedAt = typeof sl.deletedAt === 'number' ? sl.deletedAt : null;

    slotIdToClientId.set(sl.id, clientId);
    validSlotClientIds.add(clientId);

    classSlots.push({
      id: sl.id,
      clientId,
      subjectId: sl.subjectId,
      subjectClientId,
      weekday: sl.weekday,
      startTime: sl.startTime,
      endTime: sl.endTime,
      updatedAt,
      deletedAt,
    });
  }

  const activeRecordSlotKeys = new Set<string>();
  const attendanceRecords: AttendanceRecordRow[] = [];
  const sortedRecords = [...input.attendanceRecords].sort((a, b) => b.id - a.id);

  for (const r of sortedRecords) {
    const subjectClientId =
      typeof r.subjectClientId === 'string' &&
      validSubjectClientIds.has(r.subjectClientId)
        ? r.subjectClientId
        : subjectIdToClientId.get(r.subjectId);

    if (!subjectClientId) continue;

    let slotClientId: string | null = null;
    if (typeof r.slotClientId === 'string' && validSlotClientIds.has(r.slotClientId)) {
      slotClientId = r.slotClientId;
    } else if (r.slotId !== null && r.slotId !== undefined) {
      slotClientId = slotIdToClientId.get(r.slotId) ?? null;
    }

    const clientId =
      typeof r.clientId === 'string' && r.clientId.length > 0
        ? r.clientId
        : nextUuid();
    const updatedAt =
      typeof r.updatedAt === 'number' && r.updatedAt > 0 ? r.updatedAt : now;
    let deletedAt = typeof r.deletedAt === 'number' ? r.deletedAt : null;

    if (deletedAt === null && slotClientId !== null) {
      const slotDateKey = `${subjectClientId}|${slotClientId}|${r.date}`;
      if (activeRecordSlotKeys.has(slotDateKey)) {
        deletedAt = now;
      } else {
        activeRecordSlotKeys.add(slotDateKey);
      }
    }

    attendanceRecords.push({
      id: r.id,
      clientId,
      slotId: r.slotId ?? null,
      slotClientId,
      subjectId: r.subjectId,
      subjectClientId,
      date: r.date,
      status: r.status,
      isExtra: Boolean(r.isExtra),
      note: r.note ?? '',
      updatedAt,
      deletedAt,
    });
  }

  attendanceRecords.sort((a, b) => a.id - b.id);

  const activeHolidayDates = new Set<string>();
  const holidays: HolidayRow[] = [];
  const sortedHolidays = [...input.holidays].sort((a, b) => b.id - a.id);

  for (const h of sortedHolidays) {
    const clientId =
      typeof h.clientId === 'string' && h.clientId.length > 0
        ? h.clientId
        : nextUuid();
    const updatedAt =
      typeof h.updatedAt === 'number' && h.updatedAt > 0 ? h.updatedAt : now;
    let deletedAt = typeof h.deletedAt === 'number' ? h.deletedAt : null;

    if (deletedAt === null) {
      if (activeHolidayDates.has(h.date)) {
        deletedAt = now;
      } else {
        activeHolidayDates.add(h.date);
      }
    }

    holidays.push({
      id: h.id,
      clientId,
      date: h.date,
      reason: h.reason ?? '',
      updatedAt,
      deletedAt,
    });
  }

  holidays.sort((a, b) => a.id - b.id);

  return { subjects, classSlots, attendanceRecords, holidays };
}
