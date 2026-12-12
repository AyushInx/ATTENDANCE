import { sql } from 'drizzle-orm';
import {
  integer,
  real,
  sqliteTable,
  text,
  uniqueIndex,
} from 'drizzle-orm/sqlite-core';

export const subjects = sqliteTable('subjects', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clientId: text('client_id').notNull().unique(),
  name: text('name').notNull(),
  color: text('color').notNull(),
  colorTint: text('color_tint').notNull(),
  teacher: text('teacher').notNull().default(''),
  room: text('room').notNull().default(''),
  target: real('target').notNull().default(75),
  type: text('type', { enum: ['lecture', 'lab', 'tutorial'] })
    .notNull()
    .default('lecture'),
  initialPresent: integer('initial_present').notNull().default(0),
  initialAbsent: integer('initial_absent').notNull().default(0),
  startDate: text('start_date'),
  archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
  createdAt: text('created_at').notNull().default(''),
  updatedAt: integer('updated_at').notNull().default(0),
  deletedAt: integer('deleted_at'),
});

export const classSlots = sqliteTable('class_slots', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  clientId: text('client_id').notNull().unique(),
  subjectId: integer('subject_id').notNull(),
  subjectClientId: text('subject_client_id')
    .notNull()
    .references(() => subjects.clientId, { onDelete: 'cascade' }),
  weekday: integer('weekday').notNull(),
  startTime: text('start_time').notNull(),
  endTime: text('end_time').notNull(),
  updatedAt: integer('updated_at').notNull().default(0),
  deletedAt: integer('deleted_at'),
});

export const attendanceRecords = sqliteTable(
  'attendance_records',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clientId: text('client_id').notNull().unique(),
    slotId: integer('slot_id'),
    slotClientId: text('slot_client_id').references(() => classSlots.clientId, {
      onDelete: 'set null',
    }),
    subjectId: integer('subject_id').notNull(),
    subjectClientId: text('subject_client_id')
      .notNull()
      .references(() => subjects.clientId, { onDelete: 'cascade' }),
    date: text('date').notNull(),
    status: text('status', { enum: ['present', 'absent', 'no_class'] }).notNull(),
    isExtra: integer('is_extra', { mode: 'boolean' }).notNull().default(false),
    note: text('note').notNull().default(''),
    updatedAt: integer('updated_at').notNull().default(0),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    uniqueIndex('idx_attendance_active_slot_date')
      .on(table.subjectClientId, table.slotClientId, table.date)
      .where(sql`${table.deletedAt} IS NULL AND ${table.slotClientId} IS NOT NULL`),
  ]
);

export const holidays = sqliteTable(
  'holidays',
  {
    id: integer('id').primaryKey({ autoIncrement: true }),
    clientId: text('client_id').notNull().unique(),
    date: text('date').notNull(),
    reason: text('reason').notNull().default(''),
    updatedAt: integer('updated_at').notNull().default(0),
    deletedAt: integer('deleted_at'),
  },
  (table) => [
    uniqueIndex('idx_holidays_active_date')
      .on(table.date)
      .where(sql`${table.deletedAt} IS NULL`),
  ]
);

export const syncOutbox = sqliteTable('sync_outbox', {
  opId: text('op_id').primaryKey(),
  entity: text('entity', {
    enum: ['subject', 'class_slot', 'attendance_record', 'holiday'],
  }).notNull(),
  clientId: text('client_id').notNull().unique(),
  op: text('op', { enum: ['upsert', 'delete'] }).notNull(),
  data: text('data').notNull(),
  updatedAt: integer('updated_at').notNull(),
});

export type SubjectRow = typeof subjects.$inferSelect;
export type SubjectInsert = typeof subjects.$inferInsert;
export type ClassSlotRow = typeof classSlots.$inferSelect;
export type ClassSlotInsert = typeof classSlots.$inferInsert;
export type AttendanceRecordRow = typeof attendanceRecords.$inferSelect;
export type AttendanceRecordInsert = typeof attendanceRecords.$inferInsert;
export type HolidayRow = typeof holidays.$inferSelect;
export type HolidayInsert = typeof holidays.$inferInsert;
export type SyncOutboxRow = typeof syncOutbox.$inferSelect;
export type SyncEntityType = 'subject' | 'class_slot' | 'attendance_record' | 'holiday';
export type SyncOpType = 'upsert' | 'delete';

export interface SyncOutboxItem {
  opId: string;
  entity: SyncEntityType;
  clientId: string;
  op: SyncOpType;
  data: Record<string, unknown>;
  updatedAt: number;
}
