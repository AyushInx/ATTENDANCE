/**
 * Subjects store – manages subjects, slots, holidays, and attendance data.
 */

import { create } from 'zustand';
import type {
  AttendanceRecord,
  AttendanceStatus,
  ClassSlot,
  Holiday,
  Subject,
  SubjectWithStats,
} from '../types';
import * as queries from '../db/queries';
import type { SubjectRow } from '../db/schema';
import { calcPercentage } from '../utils/percentage';
import { toDateString } from '../utils/date';
import { syncScheduledNotifications } from '../utils/notifications';
import { useSettingsStore } from './settingsStore';
import { syncNow, syncOutboxChanged } from '../services/cloudSync';

interface UndoAction {
  type: 'attendance';
  recordId: number;
  previousStatus: AttendanceStatus | null;
  subjectId: number;
  slotId: number | null;
  date: string;
  wasExtra: boolean;
  note: string;
}

interface SubjectsState {
  subjects: SubjectWithStats[];
  archivedSubjects: SubjectWithStats[];
  holidays: Holiday[];
  isLoading: boolean;
  lastUndo: UndoAction | null;

  loadSubjects: () => void;
  loadHolidays: () => void;
  refreshSyncedSlices: (applied: {
    subjectsChanged: boolean;
    slotsChanged: boolean;
    holidaysChanged: boolean;
    affectedSubjectClientIds: string[];
  }) => Promise<void>;
  addSubject: (data: {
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
    slots: { weekday: number; startTime: string; endTime: string }[];
  }) => Subject;
  updateSubject: (
    id: number,
    data: Partial<{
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
    }>
  ) => void;
  archiveSubject: (id: number) => void;
  unarchiveSubject: (id: number) => void;
  archiveAllSubjects: () => void;
  deleteSubject: (id: number) => void;
  updateSlots: (
    subjectId: number,
    slots: { weekday: number; startTime: string; endTime: string }[]
  ) => void;
  markAttendance: (
    subjectId: number,
    slotId: number | null,
    date: string,
    status: AttendanceStatus,
    isExtra?: boolean
  ) => void;
  updateRecordStatus: (recordId: number, status: AttendanceStatus) => void;
  deleteRecord: (recordId: number) => void;
  undoLastAction: () => void;
  addExtraClass: (
    subjectId: number,
    date: string,
    startTime: string,
    endTime: string,
    status?: AttendanceStatus
  ) => void;
  markHolidayRange: (start: string, end: string, reason: string) => void;
  deleteHoliday: (id: number) => void;
  getSubjectById: (id: number) => SubjectWithStats | undefined;
  getTodayClasses: () => {
    slot: ClassSlot;
    subject: Subject;
    record: AttendanceRecord | null;
    isExtra: boolean;
  }[];
  getRecordsForDate: (date: string) => AttendanceRecord[];
  getRecordsForSubject: (subjectId: number) => AttendanceRecord[];
  resyncNotifications: () => Promise<void>;
}

function enrichSubject(sub: SubjectRow): SubjectWithStats {
  const counts = queries.getAttendanceCounts(sub.id);
  const slots = queries.getSlotsForSubject(sub.id) as ClassSlot[];
  const percentage = calcPercentage({
    initialPresent: sub.initialPresent,
    initialAbsent: sub.initialAbsent,
    present: counts.present,
    absent: counts.absent,
  });

  return {
    ...sub,
    archived: Boolean(sub.archived),
    present: counts.present,
    absent: counts.absent,
    noClass: counts.noClass,
    percentage,
    slots,
  };
}

function scheduleDeferredPush() {
  syncOutboxChanged();
  syncNow().catch(() => {});
}

function triggerNotificationResync() {
  const { notificationsEnabled, reminderLeadMinutes } = useSettingsStore.getState();
  syncScheduledNotifications(notificationsEnabled, reminderLeadMinutes).catch(() => {});
  scheduleDeferredPush();
}

function withUpdatedCounts(sub: SubjectWithStats): SubjectWithStats {
  const counts = queries.getAttendanceCounts(sub.id);
  const percentage = calcPercentage({
    initialPresent: sub.initialPresent,
    initialAbsent: sub.initialAbsent,
    present: counts.present,
    absent: counts.absent,
  });
  return {
    ...sub,
    present: counts.present,
    absent: counts.absent,
    noClass: counts.noClass,
    percentage,
  };
}

function mapUpdatedSubject(
  list: SubjectWithStats[],
  subjectId: number
): SubjectWithStats[] {
  return list.map((s) => (s.id === subjectId ? withUpdatedCounts(s) : s));
}

export const useSubjectsStore = create<SubjectsState>((set, get) => ({
  subjects: [],
  archivedSubjects: [],
  holidays: [],
  isLoading: false,
  lastUndo: null,

  loadSubjects: () => {
    const all = queries.getAllSubjects(true);
    const enriched = all.map(enrichSubject);
    set({
      subjects: enriched.filter((s) => !s.archived),
      archivedSubjects: enriched.filter((s) => s.archived),
    });
  },

  loadHolidays: () => {
    const h = queries.getAllHolidays();
    set({ holidays: h });
  },

  refreshSyncedSlices: async (applied) => {
    if (applied.holidaysChanged) {
      get().loadHolidays();
    }

    if (applied.subjectsChanged) {
      get().loadSubjects();
    } else if (applied.affectedSubjectClientIds.length > 0) {
      const affectedSet = new Set(applied.affectedSubjectClientIds);
      const dbSubjects = queries
        .getAllSubjects(true)
        .filter((s) => affectedSet.has(s.clientId));
      const refreshedByClient = new Map<string, SubjectWithStats>(
        dbSubjects.map((s) => [s.clientId, enrichSubject(s)])
      );

      set((state) => {
        const nextActive = state.subjects
          .filter((s) => !affectedSet.has(s.clientId))
          .concat(
            Array.from(refreshedByClient.values()).filter((s) => !s.archived)
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        const nextArchived = state.archivedSubjects
          .filter((s) => !affectedSet.has(s.clientId))
          .concat(
            Array.from(refreshedByClient.values()).filter((s) => s.archived)
          )
          .sort((a, b) => a.name.localeCompare(b.name));
        return { subjects: nextActive, archivedSubjects: nextArchived };
      });
    }

    if (applied.subjectsChanged || applied.slotsChanged) {
      await get().resyncNotifications();
    }
  },

  addSubject: (data) => {
    const inserted = queries.insertSubject({
      name: data.name,
      color: data.color,
      colorTint: data.colorTint,
      teacher: data.teacher,
      room: data.room,
      target: data.target,
      type: data.type,
      initialPresent: data.initialPresent,
      initialAbsent: data.initialAbsent,
      startDate: data.startDate,
      createdAt: toDateString(new Date()),
    });

    for (const slot of data.slots) {
      queries.insertSlot({
        subjectId: inserted.id,
        weekday: slot.weekday,
        startTime: slot.startTime,
        endTime: slot.endTime,
      });
    }

    get().loadSubjects();
    triggerNotificationResync();
    return { ...inserted, archived: Boolean(inserted.archived) };
  },

  updateSubject: (id, data) => {
    queries.updateSubject(id, data);
    get().loadSubjects();
    triggerNotificationResync();
  },

  archiveSubject: (id) => {
    queries.archiveSubject(id);
    get().loadSubjects();
    triggerNotificationResync();
  },

  unarchiveSubject: (id) => {
    queries.unarchiveSubject(id);
    get().loadSubjects();
    triggerNotificationResync();
  },

  archiveAllSubjects: () => {
    queries.archiveAllSubjects();
    get().loadSubjects();
    triggerNotificationResync();
  },

  deleteSubject: (id) => {
    queries.deleteSubject(id);
    get().loadSubjects();
    triggerNotificationResync();
  },

  updateSlots: (subjectId, slots) => {
    queries.replaceSlotsForSubject(subjectId, slots);
    get().loadSubjects();
    triggerNotificationResync();
  },

  markAttendance: (subjectId, slotId, date, status, isExtra = false) => {
    let previousStatus: AttendanceStatus | null = null;
    if (slotId) {
      const existing = queries.getRecordForSlotAndDate(slotId, date);
      previousStatus = existing?.status ?? null;
    }

    const record = queries.upsertRecord({
      slotId,
      subjectId,
      date,
      status,
      isExtra,
      note: '',
    });

    set({
      lastUndo: {
        type: 'attendance',
        recordId: record.id,
        previousStatus,
        subjectId,
        slotId,
        date,
        wasExtra: isExtra,
        note: record.note,
      },
    });

    set((state) => ({
      subjects: mapUpdatedSubject(state.subjects, subjectId),
      archivedSubjects: mapUpdatedSubject(state.archivedSubjects, subjectId),
    }));
    scheduleDeferredPush();
  },

  updateRecordStatus: (recordId, status) => {
    const updated = queries.updateRecordById(recordId, status);
    if (updated) {
      set((state) => ({
        subjects: mapUpdatedSubject(state.subjects, updated.subjectId),
        archivedSubjects: mapUpdatedSubject(state.archivedSubjects, updated.subjectId),
      }));
    } else {
      get().loadSubjects();
    }
    scheduleDeferredPush();
  },

  deleteRecord: (recordId) => {
    queries.deleteRecord(recordId);
    get().loadSubjects();
    scheduleDeferredPush();
  },

  undoLastAction: () => {
    const undo = get().lastUndo;
    if (!undo) return;

    if (undo.type === 'attendance') {
      if (undo.previousStatus === null) {
        queries.deleteRecord(undo.recordId);
      } else {
        queries.upsertRecord({
          slotId: undo.slotId,
          subjectId: undo.subjectId,
          date: undo.date,
          status: undo.previousStatus,
          isExtra: undo.wasExtra,
          note: undo.note,
        });
      }
    }

    set({ lastUndo: null });
    get().loadSubjects();
    scheduleDeferredPush();
  },

  addExtraClass: (subjectId, date, startTime, endTime, status = 'present') => {
    const record = queries.upsertRecord({
      slotId: null,
      subjectId,
      date,
      status,
      isExtra: true,
      note: `Extra class ${startTime}-${endTime}`,
    });

    set((state) => ({
      lastUndo: {
        type: 'attendance',
        recordId: record.id,
        previousStatus: null,
        subjectId,
        slotId: null,
        date,
        wasExtra: true,
        note: record.note,
      },
      subjects: mapUpdatedSubject(state.subjects, subjectId),
      archivedSubjects: mapUpdatedSubject(state.archivedSubjects, subjectId),
    }));
    scheduleDeferredPush();
  },

  markHolidayRange: (start, end, reason) => {
    queries.markDateRangeAsHoliday(start, end, reason);
    get().loadHolidays();
    scheduleDeferredPush();
  },

  deleteHoliday: (id) => {
    queries.deleteHoliday(id);
    get().loadHolidays();
    scheduleDeferredPush();
  },

  getSubjectById: (id) => {
    return (
      get().subjects.find((s) => s.id === id) ??
      get().archivedSubjects.find((s) => s.id === id)
    );
  },

  getTodayClasses: () => {
    const today = new Date();
    const weekday = today.getDay();
    const dateStr = toDateString(today);
    const holiday = queries.getHolidayForDate(dateStr);
    if (holiday) return [];

    const slots = queries.getSlotsForWeekday(weekday) as ClassSlot[];
    const records = queries.getRecordsForDate(dateStr);
    const activeSubjects = get().subjects;

    const scheduledItems = slots
      .map((slot) => {
        const subject = activeSubjects.find((s) => s.id === slot.subjectId);
        if (!subject || subject.archived) return null;
        if (subject.startDate && dateStr < subject.startDate) return null;
        const record =
          records.find((r) => r.slotId === slot.id && r.date === dateStr) ?? null;
        return { slot, subject, record, isExtra: false };
      })
      .filter((x): x is NonNullable<typeof x> => x !== null);

    // Include today's extra classes as well
    const extraRecords = records.filter((r) => r.isExtra || r.slotId === null);
    for (const extra of extraRecords) {
      const subject = activeSubjects.find((s) => s.id === extra.subjectId);
      if (!subject) continue;
      const timeMatch = extra.note.match(/(\d{1,2}:\d{2})\s*-\s*(\d{1,2}:\d{2})/);
      const syntheticSlot: ClassSlot = {
        id: -extra.id,
        clientId: extra.clientId,
        subjectId: subject.id,
        subjectClientId: subject.clientId,
        weekday: weekday as ClassSlot['weekday'],
        startTime: timeMatch?.[1] ?? '00:00',
        endTime: timeMatch?.[2] ?? '00:00',
        updatedAt: extra.updatedAt,
        deletedAt: extra.deletedAt,
      };
      scheduledItems.push({
        slot: syntheticSlot,
        subject,
        record: extra,
        isExtra: true,
      });
    }

    return scheduledItems.sort((a, b) =>
      a.slot.startTime.localeCompare(b.slot.startTime)
    );
  },

  getRecordsForDate: (date) => queries.getRecordsForDate(date),
  getRecordsForSubject: (subjectId) => queries.getRecordsForSubject(subjectId),

  resyncNotifications: async () => {
    const { notificationsEnabled, reminderLeadMinutes } = useSettingsStore.getState();
    await syncScheduledNotifications(notificationsEnabled, reminderLeadMinutes);
  },
}));
