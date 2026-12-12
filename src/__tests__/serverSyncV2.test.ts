/// <reference types="jest" />
import {
  buildLegacyBlobFromNormalized,
  clampUpdatedAt,
  cleanupExpiredProcessedOps,
  isServerSyncV2Enabled,
  MAX_FUTURE_CLOCK_SKEW_MS,
  processDeltaPull,
  processDeltaPush,
  upsertLegacyBlobToNormalized,
} from '../../server/src/services/syncV2';
import {
  buildNormalizedBackfillForUser,
  runBackfill,
} from '../../server/src/scripts/backfillSyncV2';
import { createInMemoryServerPrisma } from './helpers/inMemoryPrisma';

describe('server syncV2 and backfill', () => {
  it('enforces idempotency via ProcessedOp on duplicate opId retries', async () => {
    const { prisma, state } = createInMemoryServerPrisma();

    const first = await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-1',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 1000,
            data: {
              name: 'Anatomy',
              color: '#8BB8E0',
              colorTint: '#DDEEF7',
              teacher: 'Dr. X',
              room: 'LH 1',
              target: 75,
              type: 'lecture',
              initialPresent: 0,
              initialAbsent: 0,
              startDate: null,
              archived: false,
              createdAt: '2026-12-01',
            },
          },
        ],
      },
      prisma
    );

    expect(first.ackedOpIds).toEqual(['op-1']);
    expect(first.newCursor).toBe(1);
    expect(first.changes).toEqual([]);

    const retry = await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-1',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 1000,
            data: {
              name: 'Changed Name Should Be Skipped',
              color: '#8BB8E0',
              colorTint: '#DDEEF7',
            },
          },
        ],
      },
      prisma
    );

    expect(retry.ackedOpIds).toEqual(['op-1']);
    expect(retry.newCursor).toBe(1);
    expect(state.subjects).toHaveLength(1);
    expect(state.subjects[0].name).toBe('Anatomy');
    expect(state.userSyncStates[0].seq).toBe(1n);
  });

  it('handles out-of-order ops in a batch and applies delete vs edit LWW rules', async () => {
    const { prisma, state } = createInMemoryServerPrisma();

    await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-rec-before-sub',
            entity: 'attendance_record',
            clientId: 'rec-1',
            op: 'upsert',
            updatedAt: 1000,
            data: {
              subjectClientId: 'sub-1',
              slotClientId: null,
              date: '2026-12-01',
              status: 'present',
              isExtra: true,
              note: 'Extra',
            },
          },
          {
            opId: 'op-sub',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 900,
            data: {
              name: 'Pathology',
              color: '#E8D57E',
              colorTint: '#FBF4D6',
            },
          },
        ],
      },
      prisma
    );

    expect(state.subjects).toHaveLength(1);
    expect(state.attendanceRecords).toHaveLength(1);

    await processDeltaPush(
      'user-1',
      {
        cursor: 2,
        ops: [
          {
            opId: 'op-del-sub',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'delete',
            updatedAt: 2000,
            data: { deletedAt: 2000 },
          },
        ],
      },
      prisma
    );

    await processDeltaPush(
      'user-1',
      {
        cursor: 3,
        ops: [
          {
            opId: 'op-stale-edit',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 1500,
            data: {
              name: 'Stale Rename',
              color: '#E8D57E',
              colorTint: '#FBF4D6',
            },
          },
        ],
      },
      prisma
    );

    expect(state.subjects[0].deletedAt).toBe(2000n);
    expect(state.subjects[0].name).toBe('Pathology');

    await processDeltaPush(
      'user-1',
      {
        cursor: 3,
        ops: [
          {
            opId: 'op-revive-edit',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 2500,
            data: {
              name: 'Restored Pathology',
              color: '#E8D57E',
              colorTint: '#FBF4D6',
            },
          },
        ],
      },
      prisma
    );

    expect(state.subjects[0].deletedAt).toBeNull();
    expect(state.subjects[0].name).toBe('Restored Pathology');
  });

  it('paginates pull changes in monotonic serverSeq order', async () => {
    const { prisma } = createInMemoryServerPrisma();

    await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-1',
            entity: 'holiday',
            clientId: 'hol-1',
            op: 'upsert',
            updatedAt: 100,
            data: { date: '2026-12-25', reason: 'Christmas' },
          },
          {
            opId: 'op-2',
            entity: 'holiday',
            clientId: 'hol-2',
            op: 'upsert',
            updatedAt: 200,
            data: { date: '2026-12-31', reason: 'NYE' },
          },
          {
            opId: 'op-3',
            entity: 'subject',
            clientId: 'sub-1',
            op: 'upsert',
            updatedAt: 300,
            data: { name: 'Med', color: '#8BB8E0', colorTint: '#DDEEF7' },
          },
        ],
      },
      prisma
    );

    const page1 = await processDeltaPull('user-1', { cursor: 0, limit: 2 }, prisma);
    expect(page1.hasMore).toBe(true);
    expect(page1.changes.map((c) => c.serverSeq)).toEqual([1, 2]);
    expect(page1.newCursor).toBe(2);

    const page2 = await processDeltaPull(
      'user-1',
      { cursor: page1.newCursor, limit: 2 },
      prisma
    );
    expect(page2.hasMore).toBe(false);
    expect(page2.changes.map((c) => c.serverSeq)).toEqual([3]);
    expect(page2.newCursor).toBe(3);
  });

  it('dedupes UserData payload on backfill while keeping UserData untouched', async () => {
    const { prisma, state } = createInMemoryServerPrisma();
    const legacyPayload = {
      subjects: [
        {
          id: 1,
          name: 'Medicine',
          color: '#8BB8E0',
          colorTint: '#DDEEF7',
          type: 'lecture',
          updatedAt: 100,
        },
        {
          id: 2,
          name: ' medicine ',
          color: '#8BB8E0',
          colorTint: '#DDEEF7',
          type: 'lecture',
          updatedAt: 200,
          room: 'New Hall',
        },
      ],
      classSlots: [
        { id: 10, subjectId: 1, weekday: 1, startTime: '08:00', endTime: '09:00' },
        { id: 11, subjectId: 2, weekday: 1, startTime: '08:00', endTime: '09:00' },
      ],
      attendanceRecords: [
        { id: 20, slotId: 10, subjectId: 1, date: '2026-12-01', status: 'absent', updatedAt: 100 },
        { id: 21, slotId: 11, subjectId: 2, date: '2026-12-01', status: 'present', updatedAt: 300 },
      ],
      holidays: [
        { id: 30, date: '2026-12-25', reason: 'Old', updatedAt: 100 },
        { id: 31, date: '2026-12-25', reason: 'Christmas', updatedAt: 200 },
      ],
    };

    const bundle = buildNormalizedBackfillForUser('user-1', legacyPayload, { now: 500 });
    expect(bundle.subjects).toHaveLength(1);
    expect(bundle.subjects[0].room).toBe('New Hall');
    expect(bundle.classSlots).toHaveLength(1);
    expect(bundle.classSlots[0].subjectClientId).toBe(bundle.subjects[0].clientId);
    expect(bundle.attendanceRecords).toHaveLength(1);
    expect(bundle.attendanceRecords[0].status).toBe('present');
    expect(bundle.holidays).toHaveLength(1);
    expect(bundle.holidays[0].reason).toBe('Christmas');

    state.userData.push({
      id: 'ud-1',
      userId: 'user-1',
      payload: legacyPayload,
      version: 1,
      updatedAt: new Date(),
    });

    const drySummary = await runBackfill({ dryRun: true, prismaClient: prisma });
    expect(drySummary.usersBackfilled).toBe(1);
    expect(state.subjects).toHaveLength(0);

    const applySummary = await runBackfill({ dryRun: false, prismaClient: prisma });
    expect(applySummary.usersBackfilled).toBe(1);
    expect(state.subjects).toHaveLength(1);
    expect(state.userData).toHaveLength(1);
  });

  it('derives legacy GET/POST /api/sync from normalized tables without deleting missing rows', async () => {
    const { prisma, state } = createInMemoryServerPrisma();

    await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-s1',
            entity: 'subject',
            clientId: 'sub-existing',
            op: 'upsert',
            updatedAt: 500,
            data: { name: 'Surgery', color: '#F0B88A', colorTint: '#FBE9D8', type: 'lecture' },
          },
          {
            opId: 'op-s2',
            entity: 'subject',
            clientId: 'sub-other-device',
            op: 'upsert',
            updatedAt: 500,
            data: { name: 'OBGY', color: '#E8A0B4', colorTint: '#FBE4EC', type: 'lecture' },
          },
        ],
      },
      prisma
    );

    const legacyGet = await buildLegacyBlobFromNormalized('user-1', prisma);
    expect(legacyGet.version).toBe(2);
    expect(legacyGet.payload?.subjects.map((s) => s.name)).toEqual(['OBGY', 'Surgery']);

    const legacyPost = await upsertLegacyBlobToNormalized(
      'user-1',
      {
        baseVersion: 2,
        payload: {
          version: 1,
          exportedAt: '2026-12-01T00:00:00.000Z',
          subjects: [
            {
              id: 1,
              name: 'Surgery',
              color: '#F0B88A',
              colorTint: '#FBE9D8',
              teacher: 'Dr. Updated',
              room: '',
              target: 80,
              type: 'lecture',
              initialPresent: 0,
              initialAbsent: 0,
              startDate: null,
              archived: false,
              createdAt: '2026-12-01',
              updatedAt: 800,
            },
          ],
          classSlots: [],
          attendanceRecords: [],
          holidays: [{ id: 1, date: '2026-12-26', reason: 'Boxing Day', updatedAt: 800 }],
        },
      },
      prisma
    );

    expect(legacyPost.conflict).toBe(false);
    expect(state.subjects.filter((s) => s.deletedAt === null)).toHaveLength(2);
    const obgy = state.subjects.find((s) => s.clientId === 'sub-other-device');
    const surgery = state.subjects.find((s) => s.clientId === 'sub-existing');
    expect(obgy?.deletedAt).toBeNull();
    expect(surgery?.teacher).toBe('Dr. Updated');
    expect(state.holidays).toHaveLength(1);
  });

  it('cleans up expired ProcessedOp rows and respects SYNC_V2_ENABLED kill switch', async () => {
    const { prisma, state } = createInMemoryServerPrisma();
    state.processedOps.push({
      userId: 'user-1',
      opId: 'old-op',
      createdAt: new Date(Date.now() - 20 * 24 * 60 * 60 * 1000),
    });
    state.processedOps.push({
      userId: 'user-1',
      opId: 'recent-op',
      createdAt: new Date(),
    });

    const deleted = await cleanupExpiredProcessedOps(14 * 24 * 60 * 60 * 1000, prisma);
    expect(deleted).toBe(1);
    expect(state.processedOps.map((p) => p.opId)).toEqual(['recent-op']);

    const prev = process.env.SYNC_V2_ENABLED;
    process.env.SYNC_V2_ENABLED = 'false';
    expect(isServerSyncV2Enabled()).toBe(false);
    process.env.SYNC_V2_ENABLED = prev;
  });

  it('clamps future client updatedAt timestamps to serverNow + 5 minutes', async () => {
    const { prisma, state } = createInMemoryServerPrisma();
    const fixedServerNow = 1_750_000_000_000;
    jest.spyOn(Date, 'now').mockReturnValue(fixedServerNow);

    const farFuture = fixedServerNow + 365 * 24 * 60 * 60 * 1000;
    expect(clampUpdatedAt(farFuture, fixedServerNow)).toBe(
      fixedServerNow + MAX_FUTURE_CLOCK_SKEW_MS
    );

    await processDeltaPush(
      'user-1',
      {
        cursor: 0,
        ops: [
          {
            opId: 'op-future-sub',
            entity: 'subject',
            clientId: 'sub-skew',
            op: 'upsert',
            updatedAt: farFuture,
            data: { name: 'Skewed', color: '#8BB8E0', colorTint: '#DDEEF7' },
          },
        ],
      },
      prisma
    );

    expect(state.subjects[0].updatedAt).toBe(
      BigInt(fixedServerNow + MAX_FUTURE_CLOCK_SKEW_MS)
    );

    jest.restoreAllMocks();
  });
});
