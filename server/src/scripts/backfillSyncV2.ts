import crypto from 'node:crypto';
import type { PrismaClient } from '@prisma/client';
import dotenv from 'dotenv';
import { prisma as defaultPrisma } from '../prisma';

dotenv.config();

interface RawLegacySubject {
  id: number;
  clientId?: string | null;
  name: string;
  color: string;
  colorTint: string;
  teacher?: string;
  room?: string;
  target?: number;
  type?: string;
  initialPresent?: number;
  initialAbsent?: number;
  startDate?: string | null;
  archived?: boolean;
  createdAt?: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

interface RawLegacySlot {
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

interface RawLegacyRecord {
  id: number;
  clientId?: string | null;
  slotId: number | null;
  slotClientId?: string | null;
  subjectId: number;
  subjectClientId?: string | null;
  date: string;
  status: string;
  isExtra?: boolean;
  note?: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

interface RawLegacyHoliday {
  id: number;
  clientId?: string | null;
  date: string;
  reason?: string;
  updatedAt?: number | null;
  deletedAt?: number | null;
}

export interface RawLegacyPayload {
  subjects?: RawLegacySubject[];
  classSlots?: RawLegacySlot[];
  attendanceRecords?: RawLegacyRecord[];
  holidays?: RawLegacyHoliday[];
}

export interface NormalizedBackfillBundle {
  subjects: {
    userId: string;
    clientId: string;
    name: string;
    color: string;
    colorTint: string;
    teacher: string;
    room: string;
    target: number;
    type: string;
    initialPresent: number;
    initialAbsent: number;
    startDate: string | null;
    archived: boolean;
    createdAt: string;
    updatedAt: bigint;
    serverSeq: bigint;
    deletedAt: bigint | null;
  }[];
  classSlots: {
    userId: string;
    clientId: string;
    subjectClientId: string;
    weekday: number;
    startTime: string;
    endTime: string;
    updatedAt: bigint;
    serverSeq: bigint;
    deletedAt: bigint | null;
  }[];
  attendanceRecords: {
    userId: string;
    clientId: string;
    subjectClientId: string;
    slotClientId: string | null;
    date: string;
    status: string;
    isExtra: boolean;
    note: string;
    updatedAt: bigint;
    serverSeq: bigint;
    deletedAt: bigint | null;
  }[];
  holidays: {
    userId: string;
    clientId: string;
    date: string;
    reason: string;
    updatedAt: bigint;
    serverSeq: bigint;
    deletedAt: bigint | null;
  }[];
  finalSeq: bigint;
}

export function buildNormalizedBackfillForUser(
  userId: string,
  payload: RawLegacyPayload,
  options?: { now?: number; startingSeq?: bigint; uuidFn?: () => string }
): NormalizedBackfillBundle {
  const now = options?.now ?? Date.now();
  const nextUuid = options?.uuidFn ?? (() => crypto.randomUUID());
  let seq = options?.startingSeq ?? 0n;

  const subjectByKey = new Map<string, NormalizedBackfillBundle['subjects'][number]>();
  const legacySubIdToClientId = new Map<number, string>();
  const rawSubClientToCanonical = new Map<string, string>();

  for (const s of payload.subjects ?? []) {
    if (s.deletedAt !== undefined && s.deletedAt !== null) continue;
    const key = `${s.name.trim().toLowerCase()}|${s.type ?? 'lecture'}`;
    const updatedAt = BigInt(
      typeof s.updatedAt === 'number' && s.updatedAt > 0 ? s.updatedAt : now
    );
    const existing = subjectByKey.get(key);
    if (existing) {
      legacySubIdToClientId.set(s.id, existing.clientId);
      if (s.clientId) rawSubClientToCanonical.set(s.clientId, existing.clientId);
      if (updatedAt > existing.updatedAt) {
        existing.color = s.color;
        existing.colorTint = s.colorTint;
        existing.teacher = s.teacher ?? '';
        existing.room = s.room ?? '';
        existing.target = s.target ?? 75;
        existing.initialPresent = s.initialPresent ?? 0;
        existing.initialAbsent = s.initialAbsent ?? 0;
        existing.startDate = s.startDate ?? null;
        existing.archived = Boolean(s.archived);
        existing.updatedAt = updatedAt;
      }
      continue;
    }

    const clientId =
      typeof s.clientId === 'string' && s.clientId.length > 0 ? s.clientId : nextUuid();
    seq += 1n;
    const row = {
      userId,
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
      serverSeq: seq,
      deletedAt: null,
    };
    subjectByKey.set(key, row);
    legacySubIdToClientId.set(s.id, clientId);
    if (s.clientId) rawSubClientToCanonical.set(s.clientId, clientId);
  }

  const slotByKey = new Map<string, NormalizedBackfillBundle['classSlots'][number]>();
  const legacySlotIdToClientId = new Map<number, string>();
  const rawSlotClientToCanonical = new Map<string, string>();

  for (const sl of payload.classSlots ?? []) {
    if (sl.deletedAt !== undefined && sl.deletedAt !== null) continue;
    const subjectClientId =
      (sl.subjectClientId ? rawSubClientToCanonical.get(sl.subjectClientId) : undefined) ??
      legacySubIdToClientId.get(sl.subjectId);
    if (!subjectClientId) continue;

    const key = `${subjectClientId}|${sl.weekday}|${sl.startTime}|${sl.endTime}`;
    const existing = slotByKey.get(key);
    if (existing) {
      legacySlotIdToClientId.set(sl.id, existing.clientId);
      if (sl.clientId) rawSlotClientToCanonical.set(sl.clientId, existing.clientId);
      continue;
    }

    const clientId =
      typeof sl.clientId === 'string' && sl.clientId.length > 0 ? sl.clientId : nextUuid();
    const updatedAt = BigInt(
      typeof sl.updatedAt === 'number' && sl.updatedAt > 0 ? sl.updatedAt : now
    );
    seq += 1n;
    const row = {
      userId,
      clientId,
      subjectClientId,
      weekday: sl.weekday,
      startTime: sl.startTime,
      endTime: sl.endTime,
      updatedAt,
      serverSeq: seq,
      deletedAt: null,
    };
    slotByKey.set(key, row);
    legacySlotIdToClientId.set(sl.id, clientId);
    if (sl.clientId) rawSlotClientToCanonical.set(sl.clientId, clientId);
  }

  const recordByKey = new Map<
    string,
    NormalizedBackfillBundle['attendanceRecords'][number]
  >();

  for (const r of payload.attendanceRecords ?? []) {
    if (r.deletedAt !== undefined && r.deletedAt !== null) continue;
    const subjectClientId =
      (r.subjectClientId ? rawSubClientToCanonical.get(r.subjectClientId) : undefined) ??
      legacySubIdToClientId.get(r.subjectId);
    if (!subjectClientId) continue;

    let slotClientId: string | null = null;
    if (r.slotClientId && rawSlotClientToCanonical.has(r.slotClientId)) {
      slotClientId = rawSlotClientToCanonical.get(r.slotClientId)!;
    } else if (r.slotId !== null && r.slotId !== undefined) {
      slotClientId = legacySlotIdToClientId.get(r.slotId) ?? null;
    }

    const note = r.note ?? '';
    const key =
      slotClientId !== null
        ? `slot|${subjectClientId}|${slotClientId}|${r.date}`
        : `extra|${subjectClientId}|${r.date}|${note}`;

    const updatedAt = BigInt(
      typeof r.updatedAt === 'number' && r.updatedAt > 0 ? r.updatedAt : now
    );
    const existing = recordByKey.get(key);
    if (existing) {
      if (updatedAt >= existing.updatedAt) {
        existing.status = r.status;
        existing.isExtra = Boolean(r.isExtra);
        existing.note = note;
        existing.updatedAt = updatedAt;
      }
      continue;
    }

    const clientId =
      typeof r.clientId === 'string' && r.clientId.length > 0 ? r.clientId : nextUuid();
    seq += 1n;
    recordByKey.set(key, {
      userId,
      clientId,
      subjectClientId,
      slotClientId,
      date: r.date,
      status: r.status,
      isExtra: Boolean(r.isExtra),
      note,
      updatedAt,
      serverSeq: seq,
      deletedAt: null,
    });
  }

  const holidayByDate = new Map<string, NormalizedBackfillBundle['holidays'][number]>();

  for (const h of payload.holidays ?? []) {
    if (h.deletedAt !== undefined && h.deletedAt !== null) continue;
    const updatedAt = BigInt(
      typeof h.updatedAt === 'number' && h.updatedAt > 0 ? h.updatedAt : now
    );
    const existing = holidayByDate.get(h.date);
    if (existing) {
      if (updatedAt >= existing.updatedAt) {
        existing.reason = h.reason ?? '';
        existing.updatedAt = updatedAt;
      }
      continue;
    }

    const clientId =
      typeof h.clientId === 'string' && h.clientId.length > 0 ? h.clientId : nextUuid();
    seq += 1n;
    holidayByDate.set(h.date, {
      userId,
      clientId,
      date: h.date,
      reason: h.reason ?? '',
      updatedAt,
      serverSeq: seq,
      deletedAt: null,
    });
  }

  return {
    subjects: Array.from(subjectByKey.values()),
    classSlots: Array.from(slotByKey.values()),
    attendanceRecords: Array.from(recordByKey.values()),
    holidays: Array.from(holidayByDate.values()),
    finalSeq: seq,
  };
}

export interface BackfillSummary {
  dryRun: boolean;
  usersScanned: number;
  usersSkippedAlreadyBackfilled: number;
  usersBackfilled: number;
  subjectsCount: number;
  classSlotsCount: number;
  attendanceRecordsCount: number;
  holidaysCount: number;
}

export async function runBackfill(options?: {
  dryRun?: boolean;
  force?: boolean;
  prismaClient?: PrismaClient;
}): Promise<BackfillSummary> {
  const dryRun = options?.dryRun ?? true;
  const force = options?.force ?? false;
  const prisma = options?.prismaClient ?? defaultPrisma;

  const userDataRows = await prisma.userData.findMany();
  const summary: BackfillSummary = {
    dryRun,
    usersScanned: userDataRows.length,
    usersSkippedAlreadyBackfilled: 0,
    usersBackfilled: 0,
    subjectsCount: 0,
    classSlotsCount: 0,
    attendanceRecordsCount: 0,
    holidaysCount: 0,
  };

  for (const row of userDataRows) {
    const existingCount = await prisma.subject.count({
      where: { userId: row.userId },
    });
    if (existingCount > 0 && !force) {
      summary.usersSkippedAlreadyBackfilled += 1;
      console.log(`[backfill] skip user=${row.userId} existingSubjects=${existingCount}`);
      continue;
    }

    const payload = (row.payload ?? {}) as RawLegacyPayload;
    const bundle = buildNormalizedBackfillForUser(row.userId, payload);

    summary.usersBackfilled += 1;
    summary.subjectsCount += bundle.subjects.length;
    summary.classSlotsCount += bundle.classSlots.length;
    summary.attendanceRecordsCount += bundle.attendanceRecords.length;
    summary.holidaysCount += bundle.holidays.length;

    console.log(
      `[backfill] ${dryRun ? 'DRY-RUN' : 'APPLY'} user=${row.userId} subjects=${bundle.subjects.length} slots=${bundle.classSlots.length} records=${bundle.attendanceRecords.length} holidays=${bundle.holidays.length} seq=${bundle.finalSeq}`
    );

    if (!dryRun) {
      await prisma.$transaction(async (tx) => {
        if (force) {
          await tx.attendanceRecord.deleteMany({ where: { userId: row.userId } });
          await tx.classSlot.deleteMany({ where: { userId: row.userId } });
          await tx.subject.deleteMany({ where: { userId: row.userId } });
          await tx.holiday.deleteMany({ where: { userId: row.userId } });
        }

        if (bundle.subjects.length > 0) {
          await tx.subject.createMany({ data: bundle.subjects, skipDuplicates: true });
        }
        if (bundle.classSlots.length > 0) {
          await tx.classSlot.createMany({ data: bundle.classSlots, skipDuplicates: true });
        }
        if (bundle.attendanceRecords.length > 0) {
          await tx.attendanceRecord.createMany({
            data: bundle.attendanceRecords,
            skipDuplicates: true,
          });
        }
        if (bundle.holidays.length > 0) {
          await tx.holiday.createMany({ data: bundle.holidays, skipDuplicates: true });
        }

        await tx.userSyncState.upsert({
          where: { userId: row.userId },
          create: { userId: row.userId, seq: bundle.finalSeq },
          update: { seq: bundle.finalSeq },
        });
      });
    }
  }

  console.log('[backfill] summary:', JSON.stringify(summary));
  return summary;
}

if (require.main === module) {
  const args = new Set(process.argv.slice(2));
  const apply = args.has('--apply');
  const force = args.has('--force');

  runBackfill({ dryRun: !apply, force })
    .then(async () => {
      await defaultPrisma.$disconnect();
    })
    .catch(async (err) => {
      console.error('Backfill failed:', err);
      await defaultPrisma.$disconnect();
      process.exit(1);
    });
}
