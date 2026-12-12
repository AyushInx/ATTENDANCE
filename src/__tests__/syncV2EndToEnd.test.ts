/// <reference types="jest" />
import type { SQLiteBindValue } from 'expo-sqlite';
import { backfillSnapshotToV2, PRE_V2_BACKUP_KEY } from '../db/migration';
import { migrateSqliteDatabase, type SqliteExecutor } from '../db/index';
import type { StorageLike } from '../db/queries.web';
import {
  processDeltaPull,
  processDeltaPush,
} from '../../server/src/services/syncV2';
import { createInMemoryServerPrisma } from './helpers/inMemoryPrisma';

jest.mock('react-native', () => ({ Platform: { OS: 'web' } }));
jest.mock('expo-crypto', () => {
  let c = 0;
  return {
    randomUUID: () => `11111111-1111-4111-8111-${String(++c).padStart(12, '0')}`,
  };
});
jest.mock('expo-sqlite', () => ({
  openDatabaseSync: jest.fn(),
}));
jest.mock('@react-native-async-storage/async-storage', () => ({
  getItem: jest.fn(async () => null),
  setItem: jest.fn(async () => undefined),
  removeItem: jest.fn(async () => undefined),
}));

function createMemoryStorage(initial?: Record<string, string>): StorageLike {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key: string) => map.get(key) ?? null,
    setItem: (key: string, value: string) => {
      map.set(key, value);
    },
  };
}

function loadIsolatedWebDb(storage: StorageLike, platformOs: 'web' = 'web') {
  let mod!: typeof import('../db/queries.web');
  jest.isolateModules(() => {
    jest.doMock('react-native', () => ({ Platform: { OS: platformOs } }));
    jest.doMock('expo-crypto', () => {
      let c = 0;
      return {
        randomUUID: () => `11111111-1111-4111-8111-${String(++c).padStart(12, '0')}`,
      };
    });
    mod = jest.requireActual<typeof import('../db/queries.web')>('../db/queries.web');
    mod.setWebStorageForTesting(storage);
  });
  return mod;
}

function syncDeviceWithServer(
  queries: typeof import('../db/queries.web'),
  prisma: ReturnType<typeof createInMemoryServerPrisma>['prisma'],
  userId: string,
  cursorState: { cursor: number }
) {
  return async () => {
    const outbox = queries.getOutboxItems(200);
    if (outbox.length > 0) {
      const pushRes = await processDeltaPush(
        userId,
        {
          cursor: cursorState.cursor,
          ops: outbox.map((o) => ({
            opId: o.opId,
            entity: o.entity,
            clientId: o.clientId,
            op: o.op,
            updatedAt: o.updatedAt,
            data: o.data,
          })),
        },
        prisma
      );
      queries.removeOutboxOpsByIds(pushRes.ackedOpIds);
      if (pushRes.changes.length > 0) {
        queries.applyIncomingChanges(pushRes.changes);
      }
      cursorState.cursor = pushRes.newCursor;
    }

    let hasMore = true;
    while (hasMore) {
      const pullRes = await processDeltaPull(
        userId,
        { cursor: cursorState.cursor, limit: 500 },
        prisma
      );
      if (pullRes.changes.length > 0) {
        queries.applyIncomingChanges(pullRes.changes);
      }
      cursorState.cursor = pullRes.newCursor;
      hasMore = pullRes.hasMore;
    }
  };
}

describe('syncV2 two-device convergence and migrations', () => {
  afterEach(() => {
    delete (globalThis as unknown as { window?: unknown }).window;
    jest.restoreAllMocks();
  });

  it('merges offline edits from two devices without clobbering either device', async () => {
    const { prisma } = createInMemoryServerPrisma();
    const deviceA = loadIsolatedWebDb(createMemoryStorage());
    const deviceB = loadIsolatedWebDb(createMemoryStorage());
    const cursorA = { cursor: 0 };
    const cursorB = { cursor: 0 };
    const syncA = syncDeviceWithServer(deviceA, prisma, 'u1', cursorA);
    const syncB = syncDeviceWithServer(deviceB, prisma, 'u1', cursorB);

    const subA = deviceA.insertSubject({
      clientId: 'sub-shared-uuid',
      name: 'Anatomy',
      color: '#8BB8E0',
      colorTint: '#DDEEF7',
      teacher: '',
      room: '',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-12-01',
      updatedAt: 100,
    });
    const slot1 = deviceA.insertSlot({
      clientId: 'slot-1-uuid',
      subjectId: subA.id,
      weekday: 1,
      startTime: '08:00',
      endTime: '09:00',
      updatedAt: 100,
    });
    const slot2 = deviceA.insertSlot({
      clientId: 'slot-2-uuid',
      subjectId: subA.id,
      weekday: 2,
      startTime: '10:00',
      endTime: '11:00',
      updatedAt: 100,
    });

    await syncA();
    await syncB();

    const subB = deviceB.getAllSubjects(true)[0];
    const slot2OnB = deviceB
      .getSlotsForSubject(subB.id)
      .find((s) => s.clientId === slot2.clientId)!;

    deviceA.upsertRecord({
      slotId: slot1.id,
      subjectId: subA.id,
      date: '2026-12-01',
      status: 'present',
      isExtra: false,
      note: '',
      updatedAt: 200,
    });
    deviceB.upsertRecord({
      slotId: slot2OnB.id,
      subjectId: subB.id,
      date: '2026-12-02',
      status: 'absent',
      isExtra: false,
      note: '',
      updatedAt: 210,
    });

    await syncA();
    await syncB();
    await syncA();

    const countsA = deviceA.getAttendanceCounts(subA.id);
    const countsB = deviceB.getAttendanceCounts(subB.id);
    expect(countsA).toEqual({ present: 1, absent: 1, noClass: 0 });
    expect(countsB).toEqual({ present: 1, absent: 1, noClass: 0 });
  });

  it('prevents deletes from resurrecting on older edit, restores when edit is newer than delete, and avoids duplicate on rename', async () => {
    const { prisma } = createInMemoryServerPrisma();
    const deviceA = loadIsolatedWebDb(createMemoryStorage());
    const deviceB = loadIsolatedWebDb(createMemoryStorage());
    const syncA = syncDeviceWithServer(deviceA, prisma, 'u1', { cursor: 0 });
    const syncB = syncDeviceWithServer(deviceB, prisma, 'u1', { cursor: 0 });

    jest.spyOn(Date, 'now').mockReturnValue(100);
    const subA = deviceA.insertSubject({
      clientId: 'sub-med-uuid',
      name: 'Medicine',
      color: '#8BB8E0',
      colorTint: '#DDEEF7',
      teacher: '',
      room: '',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-12-01',
      updatedAt: 100,
    });
    const slotA = deviceA.insertSlot({
      clientId: 'slot-med-uuid',
      subjectId: subA.id,
      weekday: 1,
      startTime: '08:00',
      endTime: '09:00',
      updatedAt: 100,
    });
    deviceA.insertHoliday('2026-12-20', 'Break');

    await syncA();
    await syncB();

    const subB = deviceB.getAllSubjects(true)[0];
    const holB = deviceB.getAllHolidays()[0];

    jest.spyOn(Date, 'now').mockReturnValue(200);
    deviceB.updateSubject(subB.id, { name: 'Internal Medicine' });

    jest.spyOn(Date, 'now').mockReturnValue(300);
    deviceA.deleteHoliday(deviceA.getAllHolidays()[0].id);

    jest.spyOn(Date, 'now').mockReturnValue(250);
    deviceB.markDateRangeAsHoliday('2026-12-20', '2026-12-20', 'Winter Break');

    await syncA();
    await syncB();
    await syncA();

    expect(deviceA.getAllHolidays()).toHaveLength(0);
    expect(deviceB.getAllHolidays()).toHaveLength(0);
    expect(holB.clientId).toBeTruthy();

    jest.spyOn(Date, 'now').mockReturnValue(320);
    const recToRestoreA = deviceA.upsertRecord({
      clientId: 'rec-restore-uuid',
      slotId: slotA.id,
      subjectId: subA.id,
      date: '2026-11-10',
      status: 'absent',
      isExtra: false,
      note: '',
      updatedAt: 320,
    });
    await syncA();
    await syncB();

    const recToRestoreB = deviceB
      .getRecordsForSubject(subB.id)
      .find((r) => r.clientId === recToRestoreA.clientId)!;

    jest.spyOn(Date, 'now').mockReturnValue(340);
    deviceA.deleteRecord(recToRestoreA.id);

    jest.spyOn(Date, 'now').mockReturnValue(380);
    deviceB.updateRecordById(recToRestoreB.id, 'present');

    await syncA();
    await syncB();
    await syncA();

    expect(deviceA.getRecordsForDate('2026-11-10')).toHaveLength(1);
    expect(deviceA.getRecordsForDate('2026-11-10')[0].status).toBe('present');
    expect(deviceB.getRecordsForDate('2026-11-10')).toHaveLength(1);
    expect(deviceB.getRecordsForDate('2026-11-10')[0].status).toBe('present');
    deviceA.deleteRecord(deviceA.getRecordsForDate('2026-11-10')[0].id);
    await syncA();
    await syncB();

    deviceB.upsertRecord({
      slotId: deviceB.getSlotsForSubject(subB.id)[0].id,
      subjectId: subB.id,
      date: '2026-12-01',
      status: 'present',
      isExtra: false,
      note: '',
      updatedAt: 400,
    });
    jest.spyOn(Date, 'now').mockReturnValue(410);
    deviceA.updateSubject(subA.id, { name: 'Medicine Renamed' });
    expect(slotA.id).toBe(1);

    await syncA();
    await syncB();
    await syncA();

    expect(deviceA.getAllSubjects(true)).toHaveLength(1);
    expect(deviceB.getAllSubjects(true)).toHaveLength(1);
    expect(deviceA.getAllSubjects(true)[0].name).toBe('Medicine Renamed');
    expect(deviceB.getAllSubjects(true)[0].name).toBe('Medicine Renamed');
    expect(deviceA.getAttendanceCounts(subA.id)).toEqual({
      present: 1,
      absent: 0,
      noClass: 0,
    });
  });

  it('converges on a single winning row when two devices mark the same slot/date concurrently', async () => {
    const { prisma } = createInMemoryServerPrisma();
    const deviceA = loadIsolatedWebDb(createMemoryStorage());
    const deviceB = loadIsolatedWebDb(createMemoryStorage());
    const syncA = syncDeviceWithServer(deviceA, prisma, 'u1', { cursor: 0 });
    const syncB = syncDeviceWithServer(deviceB, prisma, 'u1', { cursor: 0 });

    const subA = deviceA.insertSubject({
      clientId: 'sub-1',
      name: 'Surgery',
      color: '#F0B88A',
      colorTint: '#FBE9D8',
      teacher: '',
      room: '',
      target: 75,
      type: 'lecture',
      initialPresent: 0,
      initialAbsent: 0,
      startDate: null,
      archived: false,
      createdAt: '2026-12-01',
      updatedAt: 100,
    });
    const slotA = deviceA.insertSlot({
      clientId: 'slot-1',
      subjectId: subA.id,
      weekday: 1,
      startTime: '08:00',
      endTime: '09:00',
      updatedAt: 100,
    });
    await syncA();
    await syncB();

    const subB = deviceB.getAllSubjects(true)[0];
    const slotB = deviceB.getSlotsForSubject(subB.id)[0];

    deviceA.upsertRecord({
      clientId: 'rec-from-A',
      slotId: slotA.id,
      subjectId: subA.id,
      date: '2026-12-05',
      status: 'absent',
      isExtra: false,
      note: '',
      updatedAt: 500,
    });
    deviceB.upsertRecord({
      clientId: 'rec-from-B',
      slotId: slotB.id,
      subjectId: subB.id,
      date: '2026-12-05',
      status: 'present',
      isExtra: false,
      note: '',
      updatedAt: 900,
    });

    await syncA();
    await syncB();
    await syncA();

    expect(deviceA.getRecordsForDate('2026-12-05')).toHaveLength(1);
    expect(deviceB.getRecordsForDate('2026-12-05')).toHaveLength(1);
    expect(deviceA.getRecordsForDate('2026-12-05')[0].status).toBe('present');
    expect(deviceB.getRecordsForDate('2026-12-05')[0].status).toBe('present');
    expect(deviceA.getAttendanceCounts(subA.id)).toEqual({
      present: 1,
      absent: 0,
      noClass: 0,
    });
  });

  it('purges tombstones older than 60 days only after outbox ack', () => {
    const storage3 = createMemoryStorage();
    const db = loadIsolatedWebDb(storage3);
    const t0 = 1_700_000_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(t0);

    const h1 = db.insertHoliday('2026-01-01', 'Acked Old');
    const h2 = db.insertHoliday('2026-01-02', 'Unacked Old');
    const h3 = db.insertHoliday('2026-01-03', 'Recent');

    db.deleteHoliday(h1.id);
    db.deleteHoliday(h2.id);

    const ops = db.getOutboxItems();
    const h1Op = ops.find((o) => o.clientId === h1.clientId)!;
    db.removeOutboxOpsByIds([h1Op.opId]);

    jest.spyOn(Date, 'now').mockReturnValue(t0 + 61 * 24 * 60 * 60 * 1000);
    db.deleteHoliday(h3.id);

    const purged = db.purgeAckedTombstones({ now: t0 + 61 * 24 * 60 * 60 * 1000 });
    expect(purged).toBe(1);
    const exportedRaw = JSON.parse(
      storage3.getItem('attendance_web_db_v2')!
    ) as { holidays: { clientId: string }[] };
    const remainingIds = exportedRaw.holidays.map((h) => h.clientId);
    expect(remainingIds).not.toContain(h1.clientId);
    expect(remainingIds).toContain(h2.clientId);
    expect(remainingIds).toContain(h3.clientId);
  });

  it('migrates pre-v2 web localStorage and mobile SQLite fixtures idempotently with pre-migration backup', () => {
    const v1WebPayload = {
      nextIds: { subjects: 2, classSlots: 2, attendanceRecords: 3, holidays: 2 },
      subjects: [
        {
          id: 1,
          name: 'Pharmacology',
          color: '#B79CED',
          colorTint: '#EDE6FB',
          teacher: '',
          room: 'LH 2',
          target: 75,
          type: 'lecture',
          initialPresent: 0,
          initialAbsent: 0,
          startDate: null,
          archived: false,
          createdAt: '2026-11-30',
        },
      ],
      classSlots: [
        { id: 1, subjectId: 1, weekday: 2, startTime: '08:00', endTime: '09:00' },
      ],
      attendanceRecords: [
        { id: 1, slotId: 1, subjectId: 1, date: '2026-12-01', status: 'present', isExtra: false, note: '' },
        { id: 2, slotId: 999, subjectId: 1, date: '2026-12-02', status: 'absent', isExtra: false, note: '' },
      ],
      holidays: [{ id: 1, date: '2026-12-25', reason: 'Xmas' }],
    };

    const webStorage = createMemoryStorage({
      attendance_web_db_v1: JSON.stringify(v1WebPayload),
    });
    const webDb = loadIsolatedWebDb(webStorage);
    const subs = webDb.getAllSubjects(true);
    const slots = webDb.getAllSlots();
    const recs = webDb.getRecordsForSubject(1);
    const hols = webDb.getAllHolidays();

    expect(subs).toHaveLength(1);
    expect(subs[0].clientId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(slots[0].subjectClientId).toBe(subs[0].clientId);
    expect(recs.find((r) => r.id === 1)?.slotClientId).toBe(slots[0].clientId);
    expect(recs.find((r) => r.id === 2)?.slotClientId).toBeNull();
    expect(hols[0].clientId).toMatch(/^[0-9a-f-]{36}$/i);
    expect(webStorage.getItem(PRE_V2_BACKUP_KEY)).toBe(JSON.stringify(v1WebPayload));

    const onceMore = backfillSnapshotToV2({
      subjects: subs,
      classSlots: slots,
      attendanceRecords: recs,
      holidays: hols,
    });
    expect(onceMore.subjects[0].clientId).toBe(subs[0].clientId);

    const insertedBackups: unknown[] = [];
    const insertedSubjectsV2: unknown[][] = [];
    const insertedSlotsV2: unknown[][] = [];
    const insertedRecordsV2: unknown[][] = [];
    const insertedHolidaysV2: unknown[][] = [];
    const fakeSqlite: SqliteExecutor = {
      execSync: jest.fn(),
      getFirstSync: <T>(sql: string): T | null => {
        if (sql.includes('sqlite_master')) {
          return { name: 'exists' } as unknown as T;
        }
        if (sql.includes('PRAGMA user_version')) {
          return { user_version: 0 } as unknown as T;
        }
        return null;
      },
      getAllSync: <T>(sql: string): T[] => {
        if (sql === 'PRAGMA table_info(subjects)') {
          return [{ name: 'id' }, { name: 'name' }] as unknown as T[];
        }
        if (sql === 'SELECT * FROM subjects') {
          return [
            {
              id: 1,
              name: 'Pharmacology',
              color: '#B79CED',
              color_tint: '#EDE6FB',
              teacher: '',
              room: 'LH 2',
              target: 75,
              type: 'lecture',
              initial_present: 0,
              initial_absent: 0,
              start_date: null,
              archived: 0,
              created_at: '2026-11-30',
            },
          ] as unknown as T[];
        }
        if (sql === 'SELECT * FROM class_slots') {
          return [
            { id: 1, subject_id: 1, weekday: 2, start_time: '08:00', end_time: '09:00' },
          ] as unknown as T[];
        }
        if (sql === 'SELECT * FROM attendance_records') {
          return [
            { id: 1, slot_id: 1, subject_id: 1, date: '2026-12-01', status: 'present', is_extra: 0, note: '' },
          ] as unknown as T[];
        }
        if (sql === 'SELECT * FROM holidays') {
          return [{ id: 1, date: '2026-12-25', reason: 'Xmas' }] as unknown as T[];
        }
        return [];
      },
      runSync: (sql: string, ...params: SQLiteBindValue[]) => {
        if (sql.includes('INSERT OR IGNORE INTO migration_backups')) {
          insertedBackups.push(params);
        } else if (sql.includes('INSERT INTO subjects_v2')) {
          insertedSubjectsV2.push(params);
        } else if (sql.includes('INSERT INTO class_slots_v2')) {
          insertedSlotsV2.push(params);
        } else if (sql.includes('INSERT INTO attendance_records_v2')) {
          insertedRecordsV2.push(params);
        } else if (sql.includes('INSERT INTO holidays_v2')) {
          insertedHolidaysV2.push(params);
        }
        return {};
      },
      withTransactionSync: (task: () => void) => {
        task();
      },
    };

    let sqlCounter = 0;
    const backupJson = migrateSqliteDatabase(fakeSqlite, {
      now: 123456,
      uuidFn: () => `uuid-${++sqlCounter}`,
    });

    expect(backupJson).toBeTruthy();
    expect(insertedBackups).toHaveLength(1);
    expect(insertedSubjectsV2[0][1]).toBe('uuid-1');
    expect(insertedSlotsV2[0][3]).toBe('uuid-1');
    expect(insertedRecordsV2[0][3]).toBe('uuid-2');
    expect(insertedRecordsV2[0][5]).toBe('uuid-1');
    expect(insertedHolidaysV2[0][1]).toBe('uuid-4');
  });
});
