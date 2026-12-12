import AsyncStorage from '@react-native-async-storage/async-storage';
import { drizzle } from 'drizzle-orm/expo-sqlite';
import {
  openDatabaseSync,
  type SQLiteBindValue,
  type SQLiteDatabase,
} from 'expo-sqlite';
import * as schema from './schema';
import {
  backfillSnapshotToV2,
  PRE_V2_BACKUP_KEY,
  type LegacyAttendanceRecordInput,
  type LegacyClassSlotInput,
  type LegacyDatabaseSnapshot,
  type LegacyHolidayInput,
  type LegacySubjectInput,
} from './migration';

const DB_NAME = 'attendance.db';

export interface SqliteExecutor {
  execSync: (source: string) => void;
  getAllSync: <T = Record<string, unknown>>(
    source: string,
    ...params: SQLiteBindValue[]
  ) => T[];
  getFirstSync: <T = Record<string, unknown>>(
    source: string,
    ...params: SQLiteBindValue[]
  ) => T | null;
  runSync: (source: string, ...params: SQLiteBindValue[]) => unknown;
  withTransactionSync: (task: () => void) => void;
}

let sqliteInstance: SQLiteDatabase | null = null;
let dbInstance: ReturnType<typeof drizzle<typeof schema>> | null = null;
let isInitialized = false;

export function getSqlite(): SQLiteDatabase {
  if (!sqliteInstance) {
    sqliteInstance = openDatabaseSync(DB_NAME);
    sqliteInstance.execSync('PRAGMA foreign_keys = ON;');
  }
  return sqliteInstance;
}

export function getDb() {
  if (!dbInstance) {
    dbInstance = drizzle(getSqlite(), { schema });
  }
  return dbInstance;
}

function createV2TablesSql(suffix = ''): string {
  return `
    CREATE TABLE IF NOT EXISTS subjects${suffix} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL,
      color TEXT NOT NULL,
      color_tint TEXT NOT NULL,
      teacher TEXT NOT NULL DEFAULT '',
      room TEXT NOT NULL DEFAULT '',
      target REAL NOT NULL DEFAULT 75,
      type TEXT NOT NULL DEFAULT 'lecture' CHECK(type IN ('lecture', 'lab', 'tutorial')),
      initial_present INTEGER NOT NULL DEFAULT 0,
      initial_absent INTEGER NOT NULL DEFAULT 0,
      start_date TEXT,
      archived INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS class_slots${suffix} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL UNIQUE,
      subject_id INTEGER NOT NULL,
      subject_client_id TEXT NOT NULL REFERENCES subjects${suffix}(client_id) ON DELETE CASCADE,
      weekday INTEGER NOT NULL,
      start_time TEXT NOT NULL,
      end_time TEXT NOT NULL,
      updated_at INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS attendance_records${suffix} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL UNIQUE,
      slot_id INTEGER,
      slot_client_id TEXT REFERENCES class_slots${suffix}(client_id) ON DELETE SET NULL,
      subject_id INTEGER NOT NULL,
      subject_client_id TEXT NOT NULL REFERENCES subjects${suffix}(client_id) ON DELETE CASCADE,
      date TEXT NOT NULL,
      status TEXT NOT NULL CHECK(status IN ('present', 'absent', 'no_class')),
      is_extra INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );

    CREATE TABLE IF NOT EXISTS holidays${suffix} (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      client_id TEXT NOT NULL UNIQUE,
      date TEXT NOT NULL,
      reason TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL DEFAULT 0,
      deleted_at INTEGER
    );
  `;
}

function createOutboxTableSql(): string {
  return `
    CREATE TABLE IF NOT EXISTS sync_outbox (
      op_id TEXT PRIMARY KEY NOT NULL,
      entity TEXT NOT NULL CHECK(entity IN ('subject', 'class_slot', 'attendance_record', 'holiday')),
      client_id TEXT NOT NULL UNIQUE,
      op TEXT NOT NULL CHECK(op IN ('upsert', 'delete')),
      data TEXT NOT NULL,
      updated_at INTEGER NOT NULL
    );
  `;
}

function createV2Indexes(sqlite: SqliteExecutor): void {
  sqlite.execSync(`
    CREATE UNIQUE INDEX IF NOT EXISTS idx_attendance_active_slot_date
      ON attendance_records(subject_client_id, slot_client_id, date)
      WHERE deleted_at IS NULL AND slot_client_id IS NOT NULL;
    CREATE UNIQUE INDEX IF NOT EXISTS idx_holidays_active_date
      ON holidays(date)
      WHERE deleted_at IS NULL;
    ${createOutboxTableSql()}
  `);
}

function readLegacySnapshot(sqlite: SqliteExecutor): LegacyDatabaseSnapshot {
  const rawSubjects = sqlite.getAllSync<{
    id: number;
    client_id?: string | null;
    name: string;
    color: string;
    color_tint: string;
    teacher: string;
    room: string;
    target: number;
    type: 'lecture' | 'lab' | 'tutorial';
    initial_present: number;
    initial_absent: number;
    start_date: string | null;
    archived: number;
    created_at: string;
    updated_at?: number | null;
    deleted_at?: number | null;
  }>('SELECT * FROM subjects');

  const tableExists = (name: string) =>
    Boolean(
      sqlite.getFirstSync<{ name: string }>(
        "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?",
        name
      )
    );

  const rawSlots = tableExists('class_slots')
    ? sqlite.getAllSync<{
        id: number;
        client_id?: string | null;
        subject_id: number;
        subject_client_id?: string | null;
        weekday: number;
        start_time: string;
        end_time: string;
        updated_at?: number | null;
        deleted_at?: number | null;
      }>('SELECT * FROM class_slots')
    : [];

  const rawRecords = tableExists('attendance_records')
    ? sqlite.getAllSync<{
        id: number;
        client_id?: string | null;
        slot_id: number | null;
        slot_client_id?: string | null;
        subject_id: number;
        subject_client_id?: string | null;
        date: string;
        status: 'present' | 'absent' | 'no_class';
        is_extra: number;
        note: string;
        updated_at?: number | null;
        deleted_at?: number | null;
      }>('SELECT * FROM attendance_records')
    : [];

  const rawHolidays = tableExists('holidays')
    ? sqlite.getAllSync<{
        id: number;
        client_id?: string | null;
        date: string;
        reason: string;
        updated_at?: number | null;
        deleted_at?: number | null;
      }>('SELECT * FROM holidays')
    : [];

  const subjectsList: LegacySubjectInput[] = rawSubjects.map((r) => ({
    id: r.id,
    clientId: r.client_id ?? null,
    name: r.name,
    color: r.color,
    colorTint: r.color_tint,
    teacher: r.teacher,
    room: r.room,
    target: r.target,
    type: r.type,
    initialPresent: r.initial_present,
    initialAbsent: r.initial_absent,
    startDate: r.start_date,
    archived: r.archived,
    createdAt: r.created_at,
    updatedAt: r.updated_at ?? null,
    deletedAt: r.deleted_at ?? null,
  }));

  const classSlotsList: LegacyClassSlotInput[] = rawSlots.map((r) => ({
    id: r.id,
    clientId: r.client_id ?? null,
    subjectId: r.subject_id,
    subjectClientId: r.subject_client_id ?? null,
    weekday: r.weekday,
    startTime: r.start_time,
    endTime: r.end_time,
    updatedAt: r.updated_at ?? null,
    deletedAt: r.deleted_at ?? null,
  }));

  const attendanceRecordsList: LegacyAttendanceRecordInput[] = rawRecords.map((r) => ({
    id: r.id,
    clientId: r.client_id ?? null,
    slotId: r.slot_id,
    slotClientId: r.slot_client_id ?? null,
    subjectId: r.subject_id,
    subjectClientId: r.subject_client_id ?? null,
    date: r.date,
    status: r.status,
    isExtra: r.is_extra,
    note: r.note,
    updatedAt: r.updated_at ?? null,
    deletedAt: r.deleted_at ?? null,
  }));

  const holidaysList: LegacyHolidayInput[] = rawHolidays.map((r) => ({
    id: r.id,
    clientId: r.client_id ?? null,
    date: r.date,
    reason: r.reason,
    updatedAt: r.updated_at ?? null,
    deletedAt: r.deleted_at ?? null,
  }));

  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    subjects: subjectsList,
    classSlots: classSlotsList,
    attendanceRecords: attendanceRecordsList,
    holidays: holidaysList,
  };
}

export function migrateSqliteDatabase(
  sqlite: SqliteExecutor,
  options?: { now?: number; uuidFn?: () => string }
): string | null {
  let backupJsonToPersist: string | null = null;

  sqlite.execSync(`
    CREATE TABLE IF NOT EXISTS migration_backups (
      key TEXT PRIMARY KEY,
      payload TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );
  `);

  const hasSubjects = Boolean(
    sqlite.getFirstSync<{ name: string }>(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'subjects'"
    )
  );

  if (!hasSubjects) {
    sqlite.withTransactionSync(() => {
      sqlite.execSync('PRAGMA foreign_keys = ON;');
      sqlite.execSync(createV2TablesSql());
      createV2Indexes(sqlite);
      sqlite.execSync('PRAGMA user_version = 2;');
    });
    return null;
  }

  const cols = sqlite.getAllSync<{ name: string }>('PRAGMA table_info(subjects)');
  const hasClientId = cols.some((c) => c.name === 'client_id');
  const versionRow = sqlite.getFirstSync<{ user_version: number }>('PRAGMA user_version;');
  const currentVersion = versionRow?.user_version ?? 0;

  if (!hasClientId || currentVersion < 2) {
    sqlite.withTransactionSync(() => {
      const legacySnapshot = readLegacySnapshot(sqlite);
      const now = options?.now ?? Date.now();
      backupJsonToPersist = JSON.stringify(legacySnapshot);

      sqlite.runSync(
        'INSERT OR IGNORE INTO migration_backups (key, payload, created_at) VALUES (?, ?, ?)',
        PRE_V2_BACKUP_KEY,
        backupJsonToPersist,
        now
      );

      const normalized = backfillSnapshotToV2(legacySnapshot, {
        now,
        uuidFn: options?.uuidFn,
      });

      sqlite.execSync('PRAGMA foreign_keys = OFF;');
      sqlite.execSync(`
        DROP TABLE IF EXISTS attendance_records_v2;
        DROP TABLE IF EXISTS class_slots_v2;
        DROP TABLE IF EXISTS subjects_v2;
        DROP TABLE IF EXISTS holidays_v2;
      `);
      sqlite.execSync(createV2TablesSql('_v2'));

      for (const s of normalized.subjects) {
        sqlite.runSync(
          `INSERT INTO subjects_v2 (
            id, client_id, name, color, color_tint, teacher, room, target, type,
            initial_present, initial_absent, start_date, archived, created_at, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          s.id,
          s.clientId,
          s.name,
          s.color,
          s.colorTint,
          s.teacher,
          s.room,
          s.target,
          s.type,
          s.initialPresent,
          s.initialAbsent,
          s.startDate,
          s.archived ? 1 : 0,
          s.createdAt,
          s.updatedAt,
          s.deletedAt
        );
      }

      for (const sl of normalized.classSlots) {
        sqlite.runSync(
          `INSERT INTO class_slots_v2 (
            id, client_id, subject_id, subject_client_id, weekday, start_time, end_time, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          sl.id,
          sl.clientId,
          sl.subjectId,
          sl.subjectClientId,
          sl.weekday,
          sl.startTime,
          sl.endTime,
          sl.updatedAt,
          sl.deletedAt
        );
      }

      for (const rec of normalized.attendanceRecords) {
        sqlite.runSync(
          `INSERT INTO attendance_records_v2 (
            id, client_id, slot_id, slot_client_id, subject_id, subject_client_id, date,
            status, is_extra, note, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          rec.id,
          rec.clientId,
          rec.slotId,
          rec.slotClientId,
          rec.subjectId,
          rec.subjectClientId,
          rec.date,
          rec.status,
          rec.isExtra ? 1 : 0,
          rec.note,
          rec.updatedAt,
          rec.deletedAt
        );
      }

      for (const h of normalized.holidays) {
        sqlite.runSync(
          `INSERT INTO holidays_v2 (
            id, client_id, date, reason, updated_at, deleted_at
          ) VALUES (?, ?, ?, ?, ?, ?)`,
          h.id,
          h.clientId,
          h.date,
          h.reason,
          h.updatedAt,
          h.deletedAt
        );
      }

      sqlite.execSync(`
        DROP TABLE IF EXISTS attendance_records;
        DROP TABLE IF EXISTS class_slots;
        DROP TABLE IF EXISTS subjects;
        DROP TABLE IF EXISTS holidays;
        ALTER TABLE subjects_v2 RENAME TO subjects;
        ALTER TABLE class_slots_v2 RENAME TO class_slots;
        ALTER TABLE attendance_records_v2 RENAME TO attendance_records;
        ALTER TABLE holidays_v2 RENAME TO holidays;
      `);

      createV2Indexes(sqlite);
      sqlite.execSync('PRAGMA user_version = 2;');
      sqlite.execSync('PRAGMA foreign_keys = ON;');
    });
  } else {
    sqlite.withTransactionSync(() => {
      sqlite.execSync('PRAGMA foreign_keys = ON;');
      createV2Indexes(sqlite);
    });
  }

  return backupJsonToPersist;
}

export async function initializeDb() {
  const sqlite = getSqlite();

  if (!isInitialized) {
    const backupJson = migrateSqliteDatabase(sqlite);
    if (backupJson) {
      AsyncStorage.setItem(PRE_V2_BACKUP_KEY, backupJson).catch(() => {});
    }
    isInitialized = true;
  }

  return getDb();
}

export { schema };
