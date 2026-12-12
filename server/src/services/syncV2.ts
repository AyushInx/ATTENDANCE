import { z } from 'zod';
import { Prisma } from '@prisma/client';
import { prisma as defaultPrisma } from '../prisma';

export const MAX_DELTA_OPS_PER_REQUEST = 200;
export const DEFAULT_PULL_LIMIT = 500;
export const MAX_PULL_LIMIT = 500;
export const PROCESSED_OP_TTL_MS = 14 * 24 * 60 * 60 * 1000;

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
    const syncState = await tx.userSyncState.upsert({
      where: { userId },
      create: { userId, seq: 0n },
      update: {},
    });

    let seq = syncState.seq;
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

      const updatedAtBig = BigInt(Math.trunc(op.updatedAt));
      const deletedAtRaw =
        op.op === 'delete'
          ? typeof op.data.deletedAt === 'number'
            ? op.data.deletedAt
            : op.updatedAt
          : null;
      const deletedAtBig = deletedAtRaw !== null ? BigInt(Math.trunc(deletedAtRaw)) : null;

      if (op.entity === 'subject') {
        const existing = await tx.subject.findUnique({
          where: { userId_clientId: { userId, clientId: op.clientId } },
        });
        if (!shouldIncomingWin(op.op, op.updatedAt, op.opId, existing)) {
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
        if (!shouldIncomingWin(op.op, op.updatedAt, op.opId, existing)) {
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
        if (!shouldIncomingWin(op.op, op.updatedAt, op.opId, existing)) {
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
              op.updatedAt > conflictingTs ||
              (op.updatedAt === conflictingTs && op.clientId > conflicting.clientId);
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
        if (!shouldIncomingWin(op.op, op.updatedAt, op.opId, existing)) {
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
            op.updatedAt > conflictingTs ||
            (op.updatedAt === conflictingTs && op.clientId > conflicting.clientId);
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

    if (seq !== syncState.seq) {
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
