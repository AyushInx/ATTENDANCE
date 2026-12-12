import assert from 'node:assert/strict';
import { PrismaClient } from '@prisma/client';
import {
  MAX_FUTURE_CLOCK_SKEW_MS,
  processDeltaPull,
  processDeltaPush,
} from '../services/syncV2';

async function main() {
  const url = process.env.POSTGRES_TEST_URL || process.env.DATABASE_URL;
  if (!url) {
    throw new Error('Set POSTGRES_TEST_URL or DATABASE_URL to run Postgres tests');
  }

  const prisma = new PrismaClient({
    datasources: { db: { url } },
  });

  try {
    await prisma.$connect();

    const indexes = await prisma.$queryRaw<{ indexname: string; indexdef: string }[]>`
      SELECT indexname, indexdef
      FROM pg_indexes
      WHERE schemaname = 'public'
        AND indexname IN (
          'attendance_records_active_slot_date_uidx',
          'holidays_active_date_uidx'
        )
    `;
    assert.equal(indexes.length, 2, 'Expected both partial unique indexes to exist');

    const user = await prisma.user.upsert({
      where: { email: 'pgtest@example.com' },
      create: {
        email: 'pgtest@example.com',
        name: 'PG Tester',
        passwordHash: 'hash',
      },
      update: {},
    });

    await prisma.processedOp.deleteMany({ where: { userId: user.id } });
    await prisma.attendanceRecord.deleteMany({ where: { userId: user.id } });
    await prisma.classSlot.deleteMany({ where: { userId: user.id } });
    await prisma.subject.deleteMany({ where: { userId: user.id } });
    await prisma.holiday.deleteMany({ where: { userId: user.id } });
    await prisma.userSyncState.deleteMany({ where: { userId: user.id } });

    const baseSeed = await processDeltaPush(
      user.id,
      {
        cursor: 0,
        ops: [
          {
            opId: 'pg-init-sub',
            entity: 'subject',
            clientId: 'pg-sub-1',
            op: 'upsert',
            updatedAt: Date.now() - 10000,
            data: { name: 'Pathology', color: '#E8D57E', colorTint: '#FBF4D6' },
          },
          {
            opId: 'pg-init-slot',
            entity: 'class_slot',
            clientId: 'pg-slot-1',
            op: 'upsert',
            updatedAt: Date.now() - 10000,
            data: {
              subjectClientId: 'pg-sub-1',
              weekday: 1,
              startTime: '08:00',
              endTime: '09:00',
            },
          },
        ],
      },
      prisma
    );
    assert.equal(baseSeed.newCursor, 2);

    const tA = Date.now() - 5000;
    const tB = Date.now() - 2000;

    const [resA, resB] = await Promise.all([
      processDeltaPush(
        user.id,
        {
          cursor: 2,
          ops: [
            {
              opId: 'pg-conc-sub-a',
              entity: 'subject',
              clientId: 'pg-sub-a',
              op: 'upsert',
              updatedAt: tA,
              data: { name: 'Anatomy', color: '#8BB8E0', colorTint: '#DDEEF7' },
            },
            {
              opId: 'pg-conc-rec-a',
              entity: 'attendance_record',
              clientId: 'pg-rec-a',
              op: 'upsert',
              updatedAt: tA,
              data: {
                subjectClientId: 'pg-sub-1',
                slotClientId: 'pg-slot-1',
                date: '2026-12-01',
                status: 'absent',
                isExtra: false,
                note: '',
              },
            },
          ],
        },
        prisma
      ),
      processDeltaPush(
        user.id,
        {
          cursor: 2,
          ops: [
            {
              opId: 'pg-conc-sub-b',
              entity: 'subject',
              clientId: 'pg-sub-b',
              op: 'upsert',
              updatedAt: tB,
              data: { name: 'Surgery', color: '#F0B88A', colorTint: '#FBE9D8' },
            },
            {
              opId: 'pg-conc-rec-b',
              entity: 'attendance_record',
              clientId: 'pg-rec-b',
              op: 'upsert',
              updatedAt: tB,
              data: {
                subjectClientId: 'pg-sub-1',
                slotClientId: 'pg-slot-1',
                date: '2026-12-01',
                status: 'present',
                isExtra: false,
                note: '',
              },
            },
          ],
        },
        prisma
      ),
    ]);

    assert.equal(resA.ackedOpIds.length, 2);
    assert.equal(resB.ackedOpIds.length, 2);

    const allSubjects = await prisma.subject.findMany({ where: { userId: user.id } });
    const allRecs = await prisma.attendanceRecord.findMany({
      where: { userId: user.id },
    });
    const activeRecs = allRecs.filter((r) => r.deletedAt === null);
    assert.equal(allSubjects.length, 3);
    assert.equal(activeRecs.length, 1);
    assert.equal(activeRecs[0].clientId, 'pg-rec-b');
    assert.equal(activeRecs[0].status, 'present');
    assert.equal(allRecs.filter((r) => r.deletedAt !== null).length, 1);

    const seqs = [...allSubjects, ...allRecs].map((r) => Number(r.serverSeq));
    const syncState = await prisma.userSyncState.findUnique({
      where: { userId: user.id },
    });
    assert.ok(syncState);
    assert.equal(new Set(seqs).size, seqs.length, 'serverSeq values must be distinct');
    const maxAssignedSeq = Math.max(...seqs);
    assert.equal(Number(syncState.seq), maxAssignedSeq);

    await prisma.holiday.create({
      data: {
        userId: user.id,
        clientId: 'hol-tomb-1',
        date: '2026-12-25',
        reason: 'Old1',
        updatedAt: 100n,
        serverSeq: 901n,
        deletedAt: 100n,
      },
    });
    await prisma.holiday.create({
      data: {
        userId: user.id,
        clientId: 'hol-tomb-2',
        date: '2026-12-25',
        reason: 'Old2',
        updatedAt: 200n,
        serverSeq: 902n,
        deletedAt: 200n,
      },
    });
    await prisma.holiday.create({
      data: {
        userId: user.id,
        clientId: 'hol-active-1',
        date: '2026-12-25',
        reason: 'Active',
        updatedAt: 300n,
        serverSeq: 903n,
        deletedAt: null,
      },
    });

    await assert.rejects(
      prisma.holiday.create({
        data: {
          userId: user.id,
          clientId: 'hol-active-dup',
          date: '2026-12-25',
          reason: 'Should Fail',
          updatedAt: 400n,
          serverSeq: 904n,
          deletedAt: null,
        },
      }),
      /Unique constraint|holidays_active_date_uidx|23505/i
    );

    const seqBeforeIdem = (await prisma.userSyncState.findUnique({ where: { userId: user.id } }))!.seq;
    const idem1 = await processDeltaPush(
      user.id,
      {
        cursor: Number(seqBeforeIdem),
        ops: [
          {
            opId: 'pg-conc-sub-a',
            entity: 'subject',
            clientId: 'pg-sub-a',
            op: 'upsert',
            updatedAt: Date.now(),
            data: { name: 'Should Not Overwrite', color: '#000', colorTint: '#111' },
          },
        ],
      },
      prisma
    );
    assert.deepEqual(idem1.ackedOpIds, ['pg-conc-sub-a']);
    const seqAfterIdem = (await prisma.userSyncState.findUnique({ where: { userId: user.id } }))!.seq;
    assert.equal(seqAfterIdem, seqBeforeIdem);
    const subA = await prisma.subject.findUnique({
      where: { userId_clientId: { userId: user.id, clientId: 'pg-sub-a' } },
    });
    assert.equal(subA?.name, 'Anatomy');

    const beforeClamp = Date.now();
    await processDeltaPush(
      user.id,
      {
        cursor: Number(seqAfterIdem),
        ops: [
          {
            opId: 'pg-clamp-op',
            entity: 'subject',
            clientId: 'pg-sub-clamp',
            op: 'upsert',
            updatedAt: beforeClamp + 86_400_000,
            data: { name: 'Clamped Subject', color: '#8BB8E0', colorTint: '#DDEEF7' },
          },
        ],
      },
      prisma
    );
    const afterClamp = Date.now();
    const clampedSub = await prisma.subject.findUnique({
      where: { userId_clientId: { userId: user.id, clientId: 'pg-sub-clamp' } },
    });
    assert.ok(clampedSub);
    assert.ok(
      Number(clampedSub.updatedAt) <= afterClamp + MAX_FUTURE_CLOCK_SKEW_MS,
      'updatedAt must be clamped to serverNow + 5 min'
    );

    const pulled = await processDeltaPull(user.id, { cursor: 0, limit: 500 }, prisma);
    assert.ok(pulled.changes.length >= 6);

    console.log(
      JSON.stringify({
        ok: true,
        partialUniqueIndexesVerified: indexes.map((i) => i.indexname),
        concurrentSeqAllocated: Number(syncState.seq),
        distinctSeqsAllocated: seqs.length,
        activeAttendanceAfterConcurrentConflict: activeRecs[0].clientId,
        idempotentOpSkippedSeqBump: Number(seqAfterIdem) === Number(seqBeforeIdem),
        clampedUpdatedAt: Number(clampedSub.updatedAt),
        pulledChangesCount: pulled.changes.length,
      })
    );
  } finally {
    await prisma.$disconnect();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
