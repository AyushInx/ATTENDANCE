import crypto from 'node:crypto';
import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../prisma';

export const MAX_DELTA_OPS_PER_REQUEST = 200;
export const DEFAULT_PULL_LIMIT = 500;
export const MAX_PULL_LIMIT = 500;
export const PROCESSED_OP_TTL_MS = 14 * 24 * 60 * 60 * 1000;
export const MAX_FUTURE_CLOCK_SKEW_MS = 5 * 60 * 1000;

export function clampUpdatedAt(
  incomingUpdatedAt: number,
  serverNow = Date.now()
): number {
  return Math.min(incomingUpdatedAt, serverNow + MAX_FUTURE_CLOCK_SKEW_MS);
}

async function lockAndReadUserSeq(
  tx: Prisma.TransactionClient,
  userId: string
): Promise<bigint> {
  if (typeof tx.$executeRaw === 'function' && typeof tx.$queryRaw === 'function') {
    await tx.$executeRaw`INSERT INTO "user_sync_state" ("user_id", "seq", "updated_at") VALUES (${userId}, 0, NOW()) ON CONFLICT ("user_id") DO NOTHING`;
    const rows = await tx.$queryRaw<{ seq: bigint }[]>`SELECT "seq" FROM "user_sync_state" WHERE "user_id" = ${userId} FOR UPDATE`;
    return rows[0]?.seq ?? 0n;
  }
  const syncState = await tx.userSyncState.upsert({
    where: { userId },
    create: { userId, seq: 0n },
    update: {},
  });
  return syncState.seq;
}

export function isServerSyncV2Enabled(): boolean {
  return process.env.SYNC_V2_ENABLED !== 'false';
}

export const subjectDataSchema = z.object({
  clientId: z.string().min(1).max(128).optional(),
  name: z.string().min(1).max(200),
  color: z.string().min(1).max(64),
  colorTint: z.string().min(1).max(64),
  teacher: z.string().max(200).default(''),
  room: z.string().max(200).default(''),
  target: z.number().min(0).max(100).default(75),
  type: z.enum(['lecture', 'lab', 'tutorial']).default('lecture'),
  initialPresent: z.number().int().min(0).default(0),
  initialAbsent: z.number().int().min(0).default(0),
  startDate: z.string().nullable().default(null),
  archived: z.boolean().default(false),
  createdAt: z.string().default(''),
  updatedAt: z.number().finite().nonnegative().optional(),
  deletedAt: z.number().finite().nonnegative().nullable().optional(),
});

export const slotDataSchema = z.object({
  clientId: z.string().min(1).max(128).optional(),
  subjectClientId: z.string().min(1).max(128),
  weekday: z.number().int().min(0).max(6),
  startTime: z.string().min(1).max(20),
  endTime: z.string().min(1).max(20),
  updatedAt: z.number().finite().nonnegative().optional(),
  deletedAt: z.number().finite().nonnegative().nullable().optional(),
});

export const recordDataSchema = z.object({
  clientId: z.string().min(1).max(128).optional(),
  subjectClientId: z.string().min(1).max(128),
  slotClientId: z.string().min(1).max(128).nullable().default(null),
  date: z.string().min(1).max(32),
  status: z.enum(['present', 'absent', 'no_class']),
  isExtra: z.boolean().default(false),
  note: z.string().max(500).default(''),
  updatedAt: z.number().finite().nonnegative().optional(),
  deletedAt: z.number().finite().nonnegative().nullable().optional(),
});

export const holidayDataSchema = z.object({
  clientId: z.string().min(1).max(128).optional(),
  date: z.string().min(1).max(32),
  reason: z.string().max(500).default(''),
  updatedAt: z.number().finite().nonnegative().optional(),
  deletedAt: z.number().finite().nonnegative().nullable().optional(),
});

export const deltaOpSchema = z.object({
  opId: z.string().min(1).max(128),
  entity: z.enum(['subject', 'class_slot', 'attendance_record', 'holiday']),
  clientId: z.string().min(1).max(128),
  op: z.enum(['upsert', 'delete']),
  updatedAt: z.number().finite().nonnegative(),
  data: z.record(z.unknown()).default({}),
});

export const deltaPushBodySchema = z.object({
  cursor: z.number().int().nonnegative().default(0),
  ops: z.array(deltaOpSchema).max(MAX_DELTA_OPS_PER_REQUEST),
});

export const pullQuerySchema = z.object({
  cursor: z.coerce.number().int().nonnegative().default(0),
  limit: z.coerce.number().int().min(1).max(MAX_PULL_LIMIT).default(DEFAULT_PULL_LIMIT),
});

export type DeltaOpInput = z.infer<typeof deltaOpSchema>;

export interface SyncChangeDTO {
  entity: 'subject' | 'class_slot' | 'attendance_record' | 'holiday';
  clientId: string;
  op: 'upsert' | 'delete';
  serverSeq: number;
  data: Record<string, unknown>;
}

export interface DeltaPushResult {
  ackedOpIds: string[];
  newCursor: number;
  hasMore: boolean;
  changes: SyncChangeDTO[];
}

export interface DeltaPullResult {
  newCursor: number;
  hasMore: boolean;
  changes: SyncChangeDTO[];
}

const ENTITY_ORDER: Record<DeltaOpInput['entity'], number> = {
  subject: 0,
  class_slot: 1,
  attendance_record: 2,
  holiday: 3,
};

function serializeSubject(row: {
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
}): SyncChangeDTO {
  return {
    entity: 'subject',
    clientId: row.clientId,
    op: row.deletedAt !== null ? 'delete' : 'upsert',
    serverSeq: Number(row.serverSeq),
    data: {
      clientId: row.clientId,
      name: row.name,
      color: row.color,
      colorTint: row.colorTint,
      teacher: row.teacher,
      room: row.room,
      target: row.target,
      type: row.type,
      initialPresent: row.initialPresent,
      initialAbsent: row.initialAbsent,
      startDate: row.startDate,
      archived: row.archived,
      createdAt: row.createdAt,
      updatedAt: Number(row.updatedAt),
      deletedAt: row.deletedAt !== null ? Number(row.deletedAt) : null,
    },
  };
}

function serializeSlot(row: {
  clientId: string;
  subjectClientId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  updatedAt: bigint;
  serverSeq: bigint;
  deletedAt: bigint | null;
}): SyncChangeDTO {
  return {
    entity: 'class_slot',
    clientId: row.clientId,
    op: row.deletedAt !== null ? 'delete' : 'upsert',
    serverSeq: Number(row.serverSeq),
    data: {
      clientId: row.clientId,
      subjectClientId: row.subjectClientId,
      weekday: row.weekday,
      startTime: row.startTime,
      endTime: row.endTime,
      updatedAt: Number(row.updatedAt),
      deletedAt: row.deletedAt !== null ? Number(row.deletedAt) : null,
    },
  };
}

function serializeRecord(row: {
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
}): SyncChangeDTO {
  return {
    entity: 'attendance_record',
    clientId: row.clientId,
    op: row.deletedAt !== null ? 'delete' : 'upsert',
    serverSeq: Number(row.serverSeq),
    data: {
      clientId: row.clientId,
      subjectClientId: row.subjectClientId,
      slotClientId: row.slotClientId,
      date: row.date,
      status: row.status,
      isExtra: row.isExtra,
      note: row.note,
      updatedAt: Number(row.updatedAt),
      deletedAt: row.deletedAt !== null ? Number(row.deletedAt) : null,
    },
  };
}

function serializeHoliday(row: {
  clientId: string;
  date: string;
  reason: string;
  updatedAt: bigint;
  serverSeq: bigint;
  deletedAt: bigint | null;
}): SyncChangeDTO {
  return {
    entity: 'holiday',
    clientId: row.clientId,
    op: row.deletedAt !== null ? 'delete' : 'upsert',
    serverSeq: Number(row.serverSeq),
    data: {
      clientId: row.clientId,
      date: row.date,
      reason: row.reason,
      updatedAt: Number(row.updatedAt),
      deletedAt: row.deletedAt !== null ? Number(row.deletedAt) : null,
    },
  };
}

function shouldIncomingWin(
  incomingOp: 'upsert' | 'delete',
  incomingUpdatedAt: number,
  incomingOpId: string,
  existing: { updatedAt: bigint; deletedAt: bigint | null; clientId: string } | null
): boolean {
  if (!existing) return true;
  const existingTs = Number(existing.updatedAt);
  if (incomingUpdatedAt > existingTs) return true;
  if (incomingUpdatedAt < existingTs) return false;
  if (incomingOp === 'delete' && existing.deletedAt === null) {
    return false;
  }
  if (incomingOp === 'upsert' && existing.deletedAt !== null) {
    return true;
  }
  return incomingOpId >= existing.clientId;
}

async function fetchChangesAfterCursor(
  tx: Prisma.TransactionClient,
  userId: string,
  cursor: bigint,
  limit: number,
  excludeKeys?: Set<string>
): Promise<{ items: SyncChangeDTO[]; hasMore: boolean }> {
  const takeCount = excludeKeys ? limit + excludeKeys.size + 1 : limit + 1;

  const [subjectRows, slotRows, recordRows, holidayRows] = await Promise.all([
    tx.subject.findMany({
      where: { userId, serverSeq: { gt: cursor } },
      orderBy: { serverSeq: 'asc' },
      take: takeCount,
    }),
    tx.classSlot.findMany({
      where: { userId, serverSeq: { gt: cursor } },
      orderBy: { serverSeq: 'asc' },
      take: takeCount,
    }),
    tx.attendanceRecord.findMany({
      where: { userId, serverSeq: { gt: cursor } },
      orderBy: { serverSeq: 'asc' },
      take: takeCount,
    }),
    tx.holiday.findMany({
      where: { userId, serverSeq: { gt: cursor } },
      orderBy: { serverSeq: 'asc' },
      take: takeCount,
    }),
  ]);

  const combined: SyncChangeDTO[] = [
    ...subjectRows.map(serializeSubject),
    ...slotRows.map(serializeSlot),
    ...recordRows.map(serializeRecord),
    ...holidayRows.map(serializeHoliday),
  ];

  const filtered = excludeKeys
    ? combined.filter((item) => !excludeKeys.has(`${item.entity}:${item.clientId}`))
    : combined;

  filtered.sort((a, b) => a.serverSeq - b.serverSeq);
  const hasMore = filtered.length > limit;
  const items = hasMore ? filtered.slice(0, limit) : filtered;
  return { items, hasMore };
}

export async function processDeltaPush(
  userId: string,
  input: { cursor: number; ops: DeltaOpInput[] },
  prismaClient = defaultPrisma
): Promise<DeltaPushResult> {
  const cursorBig = BigInt(input.cursor);

  return prismaClient.$transaction(async (tx) => {
    const initialSeq = await lockAndReadUserSeq(tx, userId);
    const serverNow = Date.now();

    let seq = initialSeq;
    const ackedOpIds: string[] = [];
    const appliedKeys = new Set<string>();

    const opIds = input.ops.map((o) => o.opId);
    const existingProcessed =
      opIds.length > 0
        ? await tx.processedOp.findMany({
            where: { userId, opId: { in: opIds } },
            select: { opId: true },
          })
        : [];
    const processedSet = new Set(existingProcessed.map((p) => p.opId));

    const pendingOps = [...input.ops].sort(
      (a, b) =>
        ENTITY_ORDER[a.entity] - ENTITY_ORDER[b.entity] ||
        a.updatedAt - b.updatedAt ||
        a.opId.localeCompare(b.opId)
    );

    const newProcessedRows: { userId: string; opId: string }[] = [];

    for (const op of pendingOps) {
      if (processedSet.has(op.opId)) {
        ackedOpIds.push(op.opId);
        continue;
      }

      processedSet.add(op.opId);
      newProcessedRows.push({ userId, opId: op.opId });
      ackedOpIds.push(op.opId);

      const effectiveUpdatedAt = clampUpdatedAt(op.updatedAt, serverNow);
      const updatedAtBig = BigInt(Math.trunc(effectiveUpdatedAt));
      const deletedAtRaw =
        op.op === 'delete'
          ? typeof op.data.deletedAt === 'number'
            ? op.data.deletedAt
            : op.updatedAt
          : null;
      const effectiveDeletedAt =
        deletedAtRaw !== null ? clampUpdatedAt(deletedAtRaw, serverNow) : null;
      const deletedAtBig =
        effectiveDeletedAt !== null ? BigInt(Math.trunc(effectiveDeletedAt)) : null;

      if (op.entity === 'subject') {
        const existing = await tx.subject.findUnique({
          where: { userId_clientId: { userId, clientId: op.clientId } },
        });
        if (!shouldIncomingWin(op.op, effectiveUpdatedAt, op.opId, existing)) {
          continue;
        }
        if (op.op === 'delete') {
          if (existing) {
            seq += 1n;
            await tx.subject.update({
              where: { id: existing.id },
              data: { updatedAt: updatedAtBig, deletedAt: deletedAtBig, serverSeq: seq },
            });
            appliedKeys.add(`subject:${op.clientId}`);
          } else {
            seq += 1n;
            await tx.subject.create({
              data: {
                userId,
                clientId: op.clientId,
                name: typeof op.data.name === 'string' ? op.data.name : 'Deleted subject',
                color: typeof op.data.color === 'string' ? op.data.color : '#8B67D6',
                colorTint: typeof op.data.colorTint === 'string' ? op.data.colorTint : '#EDE6FB',
                updatedAt: updatedAtBig,
                deletedAt: deletedAtBig,
                serverSeq: seq,
              },
            });
            appliedKeys.add(`subject:${op.clientId}`);
          }
          continue;
        }

        const parsedData = subjectDataSchema.parse(op.data);
        seq += 1n;
        await tx.subject.upsert({
          where: { userId_clientId: { userId, clientId: op.clientId } },
          create: {
            userId,
            clientId: op.clientId,
            name: parsedData.name,
            color: parsedData.color,
            colorTint: parsedData.colorTint,
            teacher: parsedData.teacher,
            room: parsedData.room,
            target: parsedData.target,
            type: parsedData.type,
            initialPresent: parsedData.initialPresent,
            initialAbsent: parsedData.initialAbsent,
            startDate: parsedData.startDate,
            archived: parsedData.archived,
            createdAt: parsedData.createdAt,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
          update: {
            name: parsedData.name,
            color: parsedData.color,
            colorTint: parsedData.colorTint,
            teacher: parsedData.teacher,
            room: parsedData.room,
            target: parsedData.target,
            type: parsedData.type,
            initialPresent: parsedData.initialPresent,
            initialAbsent: parsedData.initialAbsent,
            startDate: parsedData.startDate,
            archived: parsedData.archived,
            createdAt: parsedData.createdAt,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
        });
        appliedKeys.add(`subject:${op.clientId}`);
      } else if (op.entity === 'class_slot') {
        const existing = await tx.classSlot.findUnique({
          where: { userId_clientId: { userId, clientId: op.clientId } },
        });
        if (!shouldIncomingWin(op.op, effectiveUpdatedAt, op.opId, existing)) {
          continue;
        }
        if (op.op === 'delete') {
          if (existing) {
            seq += 1n;
            await tx.classSlot.update({
              where: { id: existing.id },
              data: { updatedAt: updatedAtBig, deletedAt: deletedAtBig, serverSeq: seq },
            });
            appliedKeys.add(`class_slot:${op.clientId}`);
          } else {
            seq += 1n;
            await tx.classSlot.create({
              data: {
                userId,
                clientId: op.clientId,
                subjectClientId:
                  typeof op.data.subjectClientId === 'string' ? op.data.subjectClientId : '',
                weekday: typeof op.data.weekday === 'number' ? op.data.weekday : 0,
                startTime: typeof op.data.startTime === 'string' ? op.data.startTime : '00:00',
                endTime: typeof op.data.endTime === 'string' ? op.data.endTime : '00:00',
                updatedAt: updatedAtBig,
                deletedAt: deletedAtBig,
                serverSeq: seq,
              },
            });
            appliedKeys.add(`class_slot:${op.clientId}`);
          }
          continue;
        }

        const parsedData = slotDataSchema.parse(op.data);
        seq += 1n;
        await tx.classSlot.upsert({
          where: { userId_clientId: { userId, clientId: op.clientId } },
          create: {
            userId,
            clientId: op.clientId,
            subjectClientId: parsedData.subjectClientId,
            weekday: parsedData.weekday,
            startTime: parsedData.startTime,
            endTime: parsedData.endTime,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
          update: {
            subjectClientId: parsedData.subjectClientId,
            weekday: parsedData.weekday,
            startTime: parsedData.startTime,
            endTime: parsedData.endTime,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
        });
        appliedKeys.add(`class_slot:${op.clientId}`);
      } else if (op.entity === 'attendance_record') {
        const existing = await tx.attendanceRecord.findUnique({
          where: { userId_clientId: { userId, clientId: op.clientId } },
        });
        if (!shouldIncomingWin(op.op, effectiveUpdatedAt, op.opId, existing)) {
          continue;
        }
        if (op.op === 'delete') {
          if (existing) {
            seq += 1n;
            await tx.attendanceRecord.update({
              where: { id: existing.id },
              data: { updatedAt: updatedAtBig, deletedAt: deletedAtBig, serverSeq: seq },
            });
            appliedKeys.add(`attendance_record:${op.clientId}`);
          } else {
            seq += 1n;
            await tx.attendanceRecord.create({
              data: {
                userId,
                clientId: op.clientId,
                subjectClientId:
                  typeof op.data.subjectClientId === 'string' ? op.data.subjectClientId : '',
                slotClientId:
                  typeof op.data.slotClientId === 'string' ? op.data.slotClientId : null,
                date: typeof op.data.date === 'string' ? op.data.date : '',
                status: typeof op.data.status === 'string' ? op.data.status : 'present',
                isExtra: Boolean(op.data.isExtra),
                note: typeof op.data.note === 'string' ? op.data.note : '',
                updatedAt: updatedAtBig,
                deletedAt: deletedAtBig,
                serverSeq: seq,
              },
            });
            appliedKeys.add(`attendance_record:${op.clientId}`);
          }
          continue;
        }

        const parsedData = recordDataSchema.parse(op.data);
        if (parsedData.slotClientId !== null) {
          const conflicting = await tx.attendanceRecord.findFirst({
            where: {
              userId,
              subjectClientId: parsedData.subjectClientId,
              slotClientId: parsedData.slotClientId,
              date: parsedData.date,
              deletedAt: null,
              clientId: { not: op.clientId },
            },
          });
          if (conflicting) {
            const conflictingTs = Number(conflicting.updatedAt);
            const incomingBeatsConflicting =
              effectiveUpdatedAt > conflictingTs ||
              (effectiveUpdatedAt === conflictingTs && op.clientId > conflicting.clientId);
            if (!incomingBeatsConflicting) {
              seq += 1n;
              await tx.attendanceRecord.upsert({
                where: { userId_clientId: { userId, clientId: op.clientId } },
                create: {
                  userId,
                  clientId: op.clientId,
                  subjectClientId: parsedData.subjectClientId,
                  slotClientId: parsedData.slotClientId,
                  date: parsedData.date,
                  status: parsedData.status,
                  isExtra: parsedData.isExtra,
                  note: parsedData.note,
                  updatedAt: BigInt(conflictingTs),
                  deletedAt: BigInt(conflictingTs),
                  serverSeq: seq,
                },
                update: {
                  subjectClientId: parsedData.subjectClientId,
                  slotClientId: parsedData.slotClientId,
                  date: parsedData.date,
                  status: parsedData.status,
                  isExtra: parsedData.isExtra,
                  note: parsedData.note,
                  updatedAt: BigInt(conflictingTs),
                  deletedAt: BigInt(conflictingTs),
                  serverSeq: seq,
                },
              });
              continue;
            }
            seq += 1n;
            await tx.attendanceRecord.update({
              where: { id: conflicting.id },
              data: {
                deletedAt: updatedAtBig,
                updatedAt: updatedAtBig,
                serverSeq: seq,
              },
            });
          }
        }

        seq += 1n;
        await tx.attendanceRecord.upsert({
          where: { userId_clientId: { userId, clientId: op.clientId } },
          create: {
            userId,
            clientId: op.clientId,
            subjectClientId: parsedData.subjectClientId,
            slotClientId: parsedData.slotClientId,
            date: parsedData.date,
            status: parsedData.status,
            isExtra: parsedData.isExtra,
            note: parsedData.note,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
          update: {
            subjectClientId: parsedData.subjectClientId,
            slotClientId: parsedData.slotClientId,
            date: parsedData.date,
            status: parsedData.status,
            isExtra: parsedData.isExtra,
            note: parsedData.note,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
        });
        appliedKeys.add(`attendance_record:${op.clientId}`);
      } else if (op.entity === 'holiday') {
        const existing = await tx.holiday.findUnique({
          where: { userId_clientId: { userId, clientId: op.clientId } },
        });
        if (!shouldIncomingWin(op.op, effectiveUpdatedAt, op.opId, existing)) {
          continue;
        }
        if (op.op === 'delete') {
          if (existing) {
            seq += 1n;
            await tx.holiday.update({
              where: { id: existing.id },
              data: { updatedAt: updatedAtBig, deletedAt: deletedAtBig, serverSeq: seq },
            });
            appliedKeys.add(`holiday:${op.clientId}`);
          } else {
            seq += 1n;
            await tx.holiday.create({
              data: {
                userId,
                clientId: op.clientId,
                date: typeof op.data.date === 'string' ? op.data.date : '',
                reason: typeof op.data.reason === 'string' ? op.data.reason : '',
                updatedAt: updatedAtBig,
                deletedAt: deletedAtBig,
                serverSeq: seq,
              },
            });
            appliedKeys.add(`holiday:${op.clientId}`);
          }
          continue;
        }

        const parsedData = holidayDataSchema.parse(op.data);
        const conflicting = await tx.holiday.findFirst({
          where: {
            userId,
            date: parsedData.date,
            deletedAt: null,
            clientId: { not: op.clientId },
          },
        });
        if (conflicting) {
          const conflictingTs = Number(conflicting.updatedAt);
          const incomingBeatsConflicting =
            effectiveUpdatedAt > conflictingTs ||
            (effectiveUpdatedAt === conflictingTs && op.clientId > conflicting.clientId);
          if (!incomingBeatsConflicting) {
            seq += 1n;
            await tx.holiday.upsert({
              where: { userId_clientId: { userId, clientId: op.clientId } },
              create: {
                userId,
                clientId: op.clientId,
                date: parsedData.date,
                reason: parsedData.reason,
                updatedAt: BigInt(conflictingTs),
                deletedAt: BigInt(conflictingTs),
                serverSeq: seq,
              },
              update: {
                date: parsedData.date,
                reason: parsedData.reason,
                updatedAt: BigInt(conflictingTs),
                deletedAt: BigInt(conflictingTs),
                serverSeq: seq,
              },
            });
            continue;
          }
          seq += 1n;
          await tx.holiday.update({
            where: { id: conflicting.id },
            data: {
              deletedAt: updatedAtBig,
              updatedAt: updatedAtBig,
              serverSeq: seq,
            },
          });
        }

        seq += 1n;
        await tx.holiday.upsert({
          where: { userId_clientId: { userId, clientId: op.clientId } },
          create: {
            userId,
            clientId: op.clientId,
            date: parsedData.date,
            reason: parsedData.reason,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
          update: {
            date: parsedData.date,
            reason: parsedData.reason,
            updatedAt: updatedAtBig,
            deletedAt: null,
            serverSeq: seq,
          },
        });
        appliedKeys.add(`holiday:${op.clientId}`);
      }
    }

    if (newProcessedRows.length > 0) {
      await tx.processedOp.createMany({
        data: newProcessedRows,
        skipDuplicates: true,
      });
    }

    if (seq !== initialSeq) {
      await tx.userSyncState.update({
        where: { userId },
        data: { seq },
      });
    }

    const { items: changes, hasMore } = await fetchChangesAfterCursor(
      tx,
      userId,
      cursorBig,
      DEFAULT_PULL_LIMIT,
      appliedKeys
    );

    const newCursor = hasMore
      ? changes[changes.length - 1].serverSeq
      : Number(seq > cursorBig ? seq : cursorBig);

    return {
      ackedOpIds,
      newCursor,
      hasMore,
      changes,
    };
  });
}

export async function processDeltaPull(
  userId: string,
  input: { cursor: number; limit: number },
  prismaClient = defaultPrisma
): Promise<DeltaPullResult> {
  const cursorBig = BigInt(input.cursor);
  const state = await prismaClient.userSyncState.findUnique({
    where: { userId },
  });
  const currentSeq = state?.seq ?? 0n;

  const { items: changes, hasMore } = await fetchChangesAfterCursor(
    prismaClient as unknown as Prisma.TransactionClient,
    userId,
    cursorBig,
    input.limit
  );

  const newCursor = hasMore
    ? changes[changes.length - 1].serverSeq
    : Number(currentSeq > cursorBig ? currentSeq : cursorBig);

  return {
    newCursor,
    hasMore,
    changes,
  };
}

export async function cleanupExpiredProcessedOps(
  maxAgeMs = PROCESSED_OP_TTL_MS,
  prismaClient = defaultPrisma
): Promise<number> {
  const cutoff = new Date(Date.now() - maxAgeMs);
  const res = await prismaClient.processedOp.deleteMany({
    where: { createdAt: { lt: cutoff } },
  });
  return res.count;
}

export interface LegacyBlobPayload {
  version: number;
  exportedAt: string;
  subjects: {
    id: number;
    clientId?: string;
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
    archived: boolean;
    createdAt: string;
    updatedAt?: number;
    deletedAt?: null;
  }[];
  classSlots: {
    id: number;
    clientId?: string;
    subjectId: number;
    subjectClientId?: string;
    weekday: number;
    startTime: string;
    endTime: string;
    updatedAt?: number;
    deletedAt?: null;
  }[];
  attendanceRecords: {
    id: number;
    clientId?: string;
    slotId: number | null;
    slotClientId?: string | null;
    subjectId: number;
    subjectClientId?: string;
    date: string;
    status: 'present' | 'absent' | 'no_class';
    isExtra: boolean;
    note: string;
    updatedAt?: number;
    deletedAt?: null;
  }[];
  holidays: {
    id: number;
    clientId?: string;
    date: string;
    reason: string;
    updatedAt?: number;
    deletedAt?: null;
  }[];
}

export async function buildLegacyBlobFromNormalized(
  userId: string,
  prismaClient = defaultPrisma
): Promise<{ payload: LegacyBlobPayload | null; version: number; updatedAt: Date | null }> {
  const [syncState, subjectRows, slotRows, recordRows, holidayRows, legacyUserData] =
    await Promise.all([
      prismaClient.userSyncState.findUnique({ where: { userId } }),
      prismaClient.subject.findMany({
        where: { userId, deletedAt: null },
        orderBy: { name: 'asc' },
      }),
      prismaClient.classSlot.findMany({
        where: { userId, deletedAt: null },
        orderBy: [{ weekday: 'asc' }, { startTime: 'asc' }],
      }),
      prismaClient.attendanceRecord.findMany({
        where: { userId, deletedAt: null },
        orderBy: { date: 'asc' },
      }),
      prismaClient.holiday.findMany({
        where: { userId, deletedAt: null },
        orderBy: { date: 'desc' },
      }),
      prismaClient.userData.findUnique({ where: { userId } }),
    ]);

  const hasNormalizedState =
    syncState !== null ||
    subjectRows.length > 0 ||
    slotRows.length > 0 ||
    recordRows.length > 0 ||
    holidayRows.length > 0;

  if (!hasNormalizedState) {
    return {
      payload: (legacyUserData?.payload as unknown as LegacyBlobPayload) ?? null,
      version: legacyUserData?.version ?? 0,
      updatedAt: legacyUserData?.updatedAt ?? null,
    };
  }

  const subjectClientToInt = new Map<string, number>();
  const subjects: LegacyBlobPayload['subjects'] = subjectRows.map((s, idx) => {
    const id = idx + 1;
    subjectClientToInt.set(s.clientId, id);
    return {
      id,
      clientId: s.clientId,
      name: s.name,
      color: s.color,
      colorTint: s.colorTint,
      teacher: s.teacher,
      room: s.room,
      target: s.target,
      type:
        s.type === 'lecture' || s.type === 'lab' || s.type === 'tutorial'
          ? s.type
          : 'lecture',
      initialPresent: s.initialPresent,
      initialAbsent: s.initialAbsent,
      startDate: s.startDate,
      archived: s.archived,
      createdAt: s.createdAt,
      updatedAt: Number(s.updatedAt),
      deletedAt: null,
    };
  });

  const slotClientToInt = new Map<string, number>();
  const classSlots: LegacyBlobPayload['classSlots'] = [];
  for (const sl of slotRows) {
    const subjectId = subjectClientToInt.get(sl.subjectClientId);
    if (subjectId === undefined) continue;
    const id = classSlots.length + 1;
    slotClientToInt.set(sl.clientId, id);
    classSlots.push({
      id,
      clientId: sl.clientId,
      subjectId,
      subjectClientId: sl.subjectClientId,
      weekday: sl.weekday,
      startTime: sl.startTime,
      endTime: sl.endTime,
      updatedAt: Number(sl.updatedAt),
      deletedAt: null,
    });
  }

  const attendanceRecords: LegacyBlobPayload['attendanceRecords'] = [];
  for (const r of recordRows) {
    const subjectId = subjectClientToInt.get(r.subjectClientId);
    if (subjectId === undefined) continue;
    const slotId =
      r.slotClientId !== null ? (slotClientToInt.get(r.slotClientId) ?? null) : null;
    attendanceRecords.push({
      id: attendanceRecords.length + 1,
      clientId: r.clientId,
      slotId,
      slotClientId: r.slotClientId,
      subjectId,
      subjectClientId: r.subjectClientId,
      date: r.date,
      status:
        r.status === 'present' || r.status === 'absent' || r.status === 'no_class'
          ? r.status
          : 'present',
      isExtra: r.isExtra,
      note: r.note,
      updatedAt: Number(r.updatedAt),
      deletedAt: null,
    });
  }

  const holidays: LegacyBlobPayload['holidays'] = holidayRows.map((h, idx) => ({
    id: idx + 1,
    clientId: h.clientId,
    date: h.date,
    reason: h.reason,
    updatedAt: Number(h.updatedAt),
    deletedAt: null,
  }));

  const version = Number(syncState?.seq ?? BigInt(legacyUserData?.version ?? 1));
  return {
    payload: {
      version: 2,
      exportedAt: (syncState?.updatedAt ?? new Date()).toISOString(),
      subjects,
      classSlots,
      attendanceRecords,
      holidays,
    },
    version,
    updatedAt: syncState?.updatedAt ?? legacyUserData?.updatedAt ?? new Date(),
  };
}

export async function upsertLegacyBlobToNormalized(
  userId: string,
  input: {
    payload: LegacyBlobPayload;
    baseVersion?: number;
  },
  prismaClient = defaultPrisma
): Promise<
  | {
      conflict: true;
      version: number;
      payload: LegacyBlobPayload | null;
      updatedAt: Date | null;
    }
  | { conflict: false; version: number; updatedAt: Date }
> {
  const now = Date.now();
  const uuidFn = () => crypto.randomUUID();

  const txResult = await prismaClient.$transaction(async (tx) => {
    const initialSeq = await lockAndReadUserSeq(tx, userId);

    const currentVersion = Number(initialSeq);
    if (input.baseVersion !== undefined && currentVersion !== input.baseVersion) {
      return { conflict: true as const, currentVersion };
    }

    let seq = initialSeq;

    const existingSubjects = await tx.subject.findMany({ where: { userId } });
    const existingSubjectsByClient = new Map(
      existingSubjects.map((s) => [s.clientId, s])
    );
    const existingSubjectsByNatural = new Map(
      existingSubjects
        .filter((s) => s.deletedAt === null)
        .map((s) => [`${s.name.trim().toLowerCase()}|${s.type}`, s])
    );

    const legacySubIdToClient = new Map<number, string>();
    for (const s of input.payload.subjects) {
      const naturalKey = `${s.name.trim().toLowerCase()}|${s.type}`;
      const matched =
        (s.clientId ? existingSubjectsByClient.get(s.clientId) : undefined) ??
        existingSubjectsByNatural.get(naturalKey);

      const rawIncoming =
        typeof s.updatedAt === 'number' && s.updatedAt > 0 ? s.updatedAt : now;
      const incomingUpdatedAt = clampUpdatedAt(rawIncoming, now);

      if (matched) {
        legacySubIdToClient.set(s.id, matched.clientId);
        if (incomingUpdatedAt >= Number(matched.updatedAt) && matched.deletedAt === null) {
          seq += 1n;
          await tx.subject.update({
            where: { id: matched.id },
            data: {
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
              archived: s.archived,
              createdAt: s.createdAt,
              updatedAt: BigInt(incomingUpdatedAt),
              serverSeq: seq,
            },
          });
        }
      } else {
        const clientId =
          typeof s.clientId === 'string' && s.clientId.length > 0 ? s.clientId : uuidFn();
        legacySubIdToClient.set(s.id, clientId);
        seq += 1n;
        const created = await tx.subject.create({
          data: {
            userId,
            clientId,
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
            archived: s.archived,
            createdAt: s.createdAt,
            updatedAt: BigInt(incomingUpdatedAt),
            serverSeq: seq,
            deletedAt: null,
          },
        });
        existingSubjectsByClient.set(created.clientId, created);
        existingSubjectsByNatural.set(naturalKey, created);
      }
    }

    const existingSlots = await tx.classSlot.findMany({ where: { userId } });
    const existingSlotsByClient = new Map(existingSlots.map((sl) => [sl.clientId, sl]));
    const existingSlotsByNatural = new Map(
      existingSlots
        .filter((sl) => sl.deletedAt === null)
        .map((sl) => [`${sl.subjectClientId}|${sl.weekday}|${sl.startTime}|${sl.endTime}`, sl])
    );

    const legacySlotIdToClient = new Map<number, string>();
    for (const sl of input.payload.classSlots) {
      const subjectClientId =
        sl.subjectClientId ?? legacySubIdToClient.get(sl.subjectId);
      if (!subjectClientId) continue;

      const naturalKey = `${subjectClientId}|${sl.weekday}|${sl.startTime}|${sl.endTime}`;
      const matched =
        (sl.clientId ? existingSlotsByClient.get(sl.clientId) : undefined) ??
        existingSlotsByNatural.get(naturalKey);

      const incomingUpdatedAt = clampUpdatedAt(
        typeof sl.updatedAt === 'number' && sl.updatedAt > 0 ? sl.updatedAt : now,
        now
      );

      if (matched) {
        legacySlotIdToClient.set(sl.id, matched.clientId);
        if (incomingUpdatedAt >= Number(matched.updatedAt) && matched.deletedAt === null) {
          seq += 1n;
          await tx.classSlot.update({
            where: { id: matched.id },
            data: {
              subjectClientId,
              weekday: sl.weekday,
              startTime: sl.startTime,
              endTime: sl.endTime,
              updatedAt: BigInt(incomingUpdatedAt),
              serverSeq: seq,
            },
          });
        }
      } else {
        const clientId =
          typeof sl.clientId === 'string' && sl.clientId.length > 0 ? sl.clientId : uuidFn();
        legacySlotIdToClient.set(sl.id, clientId);
        seq += 1n;
        const created = await tx.classSlot.create({
          data: {
            userId,
            clientId,
            subjectClientId,
            weekday: sl.weekday,
            startTime: sl.startTime,
            endTime: sl.endTime,
            updatedAt: BigInt(incomingUpdatedAt),
            serverSeq: seq,
            deletedAt: null,
          },
        });
        existingSlotsByClient.set(created.clientId, created);
        existingSlotsByNatural.set(naturalKey, created);
      }
    }

    const existingRecords = await tx.attendanceRecord.findMany({ where: { userId } });
    const existingRecordsByClient = new Map(
      existingRecords.map((r) => [r.clientId, r])
    );
    const existingRecordsByNatural = new Map(
      existingRecords
        .filter((r) => r.deletedAt === null)
        .map((r) => [
          r.slotClientId !== null
            ? `slot|${r.subjectClientId}|${r.slotClientId}|${r.date}`
            : `extra|${r.subjectClientId}|${r.date}|${r.note}`,
          r,
        ])
    );

    for (const r of input.payload.attendanceRecords) {
      const subjectClientId =
        r.subjectClientId ?? legacySubIdToClient.get(r.subjectId);
      if (!subjectClientId) continue;

      const slotClientId =
        r.slotClientId !== undefined
          ? r.slotClientId
          : r.slotId !== null
            ? (legacySlotIdToClient.get(r.slotId) ?? null)
            : null;

      const naturalKey =
        slotClientId !== null
          ? `slot|${subjectClientId}|${slotClientId}|${r.date}`
          : `extra|${subjectClientId}|${r.date}|${r.note}`;

      const matched =
        (r.clientId ? existingRecordsByClient.get(r.clientId) : undefined) ??
        existingRecordsByNatural.get(naturalKey);

      const incomingUpdatedAt = clampUpdatedAt(
        typeof r.updatedAt === 'number' && r.updatedAt > 0 ? r.updatedAt : now,
        now
      );

      if (matched) {
        if (incomingUpdatedAt >= Number(matched.updatedAt) && matched.deletedAt === null) {
          seq += 1n;
          await tx.attendanceRecord.update({
            where: { id: matched.id },
            data: {
              subjectClientId,
              slotClientId,
              date: r.date,
              status: r.status,
              isExtra: r.isExtra,
              note: r.note,
              updatedAt: BigInt(incomingUpdatedAt),
              serverSeq: seq,
            },
          });
        }
      } else {
        const clientId =
          typeof r.clientId === 'string' && r.clientId.length > 0 ? r.clientId : uuidFn();
        seq += 1n;
        const created = await tx.attendanceRecord.create({
          data: {
            userId,
            clientId,
            subjectClientId,
            slotClientId,
            date: r.date,
            status: r.status,
            isExtra: r.isExtra,
            note: r.note,
            updatedAt: BigInt(incomingUpdatedAt),
            serverSeq: seq,
            deletedAt: null,
          },
        });
        existingRecordsByClient.set(created.clientId, created);
        existingRecordsByNatural.set(naturalKey, created);
      }
    }

    const existingHolidays = await tx.holiday.findMany({ where: { userId } });
    const existingHolidaysByClient = new Map(existingHolidays.map((h) => [h.clientId, h]));
    const existingHolidaysByDate = new Map(
      existingHolidays.filter((h) => h.deletedAt === null).map((h) => [h.date, h])
    );

    for (const h of input.payload.holidays) {
      const matched =
        (h.clientId ? existingHolidaysByClient.get(h.clientId) : undefined) ??
        existingHolidaysByDate.get(h.date);

      const incomingUpdatedAt = clampUpdatedAt(
        typeof h.updatedAt === 'number' && h.updatedAt > 0 ? h.updatedAt : now,
        now
      );

      if (matched) {
        if (incomingUpdatedAt >= Number(matched.updatedAt) && matched.deletedAt === null) {
          seq += 1n;
          await tx.holiday.update({
            where: { id: matched.id },
            data: {
              date: h.date,
              reason: h.reason,
              updatedAt: BigInt(incomingUpdatedAt),
              serverSeq: seq,
            },
          });
        }
      } else {
        const clientId =
          typeof h.clientId === 'string' && h.clientId.length > 0 ? h.clientId : uuidFn();
        seq += 1n;
        const created = await tx.holiday.create({
          data: {
            userId,
            clientId,
            date: h.date,
            reason: h.reason,
            updatedAt: BigInt(incomingUpdatedAt),
            serverSeq: seq,
            deletedAt: null,
          },
        });
        existingHolidaysByClient.set(created.clientId, created);
        existingHolidaysByDate.set(created.date, created);
      }
    }

    const updatedState = await tx.userSyncState.update({
      where: { userId },
      data: { seq },
    });

    await tx.userData.upsert({
      where: { userId },
      create: {
        userId,
        payload: input.payload as unknown as Prisma.InputJsonValue,
        version: Number(seq),
      },
      update: {
        payload: input.payload as unknown as Prisma.InputJsonValue,
        version: Number(seq),
      },
    });

    return {
      conflict: false as const,
      version: Number(seq),
      updatedAt: updatedState.updatedAt,
    };
  });

  if (txResult.conflict) {
    const current = await buildLegacyBlobFromNormalized(userId, prismaClient);
    return {
      conflict: true,
      version: current.version,
      payload: current.payload,
      updatedAt: current.updatedAt,
    };
  }

  return txResult;
}
