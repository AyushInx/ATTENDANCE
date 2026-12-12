import type { processDeltaPush } from '../../../server/src/services/syncV2';

export type ServerPrismaLike = NonNullable<Parameters<typeof processDeltaPush>[2]>;

interface MemSubject {
  id: string;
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
}

interface MemSlot {
  id: string;
  userId: string;
  clientId: string;
  subjectClientId: string;
  weekday: number;
  startTime: string;
  endTime: string;
  updatedAt: bigint;
  serverSeq: bigint;
  deletedAt: bigint | null;
}

interface MemRecord {
  id: string;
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
}

interface MemHoliday {
  id: string;
  userId: string;
  clientId: string;
  date: string;
  reason: string;
  updatedAt: bigint;
  serverSeq: bigint;
  deletedAt: bigint | null;
}

export function createInMemoryServerPrisma() {
  let idSeq = 1;
  const nextId = () => `row-${idSeq++}`;

  const state = {
    subjects: [] as MemSubject[],
    classSlots: [] as MemSlot[],
    attendanceRecords: [] as MemRecord[],
    holidays: [] as MemHoliday[],
    userSyncStates: [] as { userId: string; seq: bigint; updatedAt: Date }[],
    processedOps: [] as { userId: string; opId: string; createdAt: Date }[],
    userData: [] as {
      id: string;
      userId: string;
      payload: unknown;
      version: number;
      updatedAt: Date;
    }[],
  };

  const applySeqFilter = <T extends { userId: string; serverSeq: bigint }>(
    rows: T[],
    where?: { userId?: string; serverSeq?: { gt?: bigint }; deletedAt?: null },
    take?: number,
    orderBy?: Record<string, 'asc' | 'desc'> | Record<string, 'asc' | 'desc'>[]
  ): T[] => {
    let res = rows.filter((r) => {
      if (where?.userId && r.userId !== where.userId) return false;
      if (where?.serverSeq?.gt !== undefined && r.serverSeq <= where.serverSeq.gt) {
        return false;
      }
      if (
        where &&
        'deletedAt' in where &&
        where.deletedAt === null &&
        (r as unknown as { deletedAt: bigint | null }).deletedAt !== null
      ) {
        return false;
      }
      return true;
    });
    const orderList = Array.isArray(orderBy)
      ? orderBy
      : orderBy
        ? [orderBy]
        : [{ serverSeq: 'asc' as const }];
    res = res.sort((a, b) => {
      for (const clause of orderList) {
        for (const [k, dir] of Object.entries(clause)) {
          const av = (a as Record<string, unknown>)[k];
          const bv = (b as Record<string, unknown>)[k];
          if (av === bv) continue;
          let cmp = 0;
          if (typeof av === 'bigint' && typeof bv === 'bigint') {
            cmp = av < bv ? -1 : 1;
          } else if (typeof av === 'number' && typeof bv === 'number') {
            cmp = av - bv;
          } else {
            cmp = String(av).localeCompare(String(bv));
          }
          if (cmp !== 0) return dir === 'desc' ? -cmp : cmp;
        }
      }
      return 0;
    });
    if (take !== undefined) res = res.slice(0, take);
    return res.map((x) => ({ ...x }));
  };

  const client = {
    userSyncState: {
      findUnique: async ({ where }: { where: { userId: string } }) => {
        const found = state.userSyncStates.find((s) => s.userId === where.userId);
        return found ? { ...found } : null;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId: string };
        create: { userId: string; seq: bigint };
        update: { seq?: bigint };
      }) => {
        const idx = state.userSyncStates.findIndex((s) => s.userId === where.userId);
        if (idx >= 0) {
          state.userSyncStates[idx] = {
            ...state.userSyncStates[idx],
            ...update,
            updatedAt: new Date(),
          };
          return { ...state.userSyncStates[idx] };
        }
        const created = {
          userId: create.userId,
          seq: create.seq,
          updatedAt: new Date(),
        };
        state.userSyncStates.push(created);
        return { ...created };
      },
      update: async ({
        where,
        data,
      }: {
        where: { userId: string };
        data: { seq: bigint };
      }) => {
        const idx = state.userSyncStates.findIndex((s) => s.userId === where.userId);
        state.userSyncStates[idx] = {
          ...state.userSyncStates[idx],
          seq: data.seq,
          updatedAt: new Date(),
        };
        return { ...state.userSyncStates[idx] };
      },
    },
    processedOp: {
      findMany: async ({
        where,
      }: {
        where: { userId: string; opId: { in: string[] } };
      }) => {
        const set = new Set(where.opId.in);
        return state.processedOps
          .filter((p) => p.userId === where.userId && set.has(p.opId))
          .map((p) => ({ opId: p.opId }));
      },
      createMany: async ({
        data,
        skipDuplicates,
      }: {
        data: { userId: string; opId: string }[];
        skipDuplicates?: boolean;
      }) => {
        let count = 0;
        for (const item of data) {
          const exists = state.processedOps.some(
            (p) => p.userId === item.userId && p.opId === item.opId
          );
          if (exists && skipDuplicates) continue;
          state.processedOps.push({ ...item, createdAt: new Date() });
          count += 1;
        }
        return { count };
      },
      deleteMany: async ({
        where,
      }: {
        where: { createdAt: { lt: Date } };
      }) => {
        const before = state.processedOps.length;
        state.processedOps = state.processedOps.filter(
          (p) => p.createdAt >= where.createdAt.lt
        );
        return { count: before - state.processedOps.length };
      },
    },
    subject: {
      count: async ({ where }: { where: { userId: string } }) =>
        state.subjects.filter((s) => s.userId === where.userId).length,
      findUnique: async ({
        where,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
      }) => {
        const found = state.subjects.find(
          (s) =>
            s.userId === where.userId_clientId.userId &&
            s.clientId === where.userId_clientId.clientId
        );
        return found ? { ...found } : null;
      },
      findMany: async ({
        where,
        take,
        orderBy,
      }: {
        where?: { userId?: string; serverSeq?: { gt?: bigint }; deletedAt?: null };
        take?: number;
        orderBy?: Record<string, 'asc' | 'desc'> | Record<string, 'asc' | 'desc'>[];
      }) => applySeqFilter(state.subjects, where, take, orderBy),
      create: async ({ data }: { data: Partial<MemSubject> & { userId: string; clientId: string; name: string; color: string; colorTint: string; updatedAt: bigint; serverSeq: bigint } }) => {
        const row: MemSubject = {
          id: nextId(),
          userId: data.userId,
          clientId: data.clientId,
          name: data.name,
          color: data.color,
          colorTint: data.colorTint,
          teacher: data.teacher ?? '',
          room: data.room ?? '',
          target: data.target ?? 75,
          type: data.type ?? 'lecture',
          initialPresent: data.initialPresent ?? 0,
          initialAbsent: data.initialAbsent ?? 0,
          startDate: data.startDate ?? null,
          archived: data.archived ?? false,
          createdAt: data.createdAt ?? '',
          updatedAt: data.updatedAt,
          serverSeq: data.serverSeq,
          deletedAt: data.deletedAt ?? null,
        };
        state.subjects.push(row);
        return { ...row };
      },
      createMany: async ({ data }: { data: Omit<MemSubject, 'id'>[] }) => {
        for (const item of data) {
          state.subjects.push({ ...item, id: nextId() });
        }
        return { count: data.length };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemSubject>;
      }) => {
        const idx = state.subjects.findIndex((s) => s.id === where.id);
        state.subjects[idx] = { ...state.subjects[idx], ...data };
        return { ...state.subjects[idx] };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
        create: Omit<MemSubject, 'id'>;
        update: Partial<MemSubject>;
      }) => {
        const idx = state.subjects.findIndex(
          (s) =>
            s.userId === where.userId_clientId.userId &&
            s.clientId === where.userId_clientId.clientId
        );
        if (idx >= 0) {
          state.subjects[idx] = { ...state.subjects[idx], ...update };
          return { ...state.subjects[idx] };
        }
        const row: MemSubject = { ...create, id: nextId() };
        state.subjects.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        const before = state.subjects.length;
        state.subjects = state.subjects.filter((s) => s.userId !== where.userId);
        return { count: before - state.subjects.length };
      },
    },
    classSlot: {
      findUnique: async ({
        where,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
      }) => {
        const found = state.classSlots.find(
          (s) =>
            s.userId === where.userId_clientId.userId &&
            s.clientId === where.userId_clientId.clientId
        );
        return found ? { ...found } : null;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: { userId?: string; serverSeq?: { gt?: bigint }; deletedAt?: null };
        take?: number;
      }) => applySeqFilter(state.classSlots, where, take),
      create: async ({ data }: { data: Omit<MemSlot, 'id'> }) => {
        const row: MemSlot = { ...data, id: nextId() };
        state.classSlots.push(row);
        return { ...row };
      },
      createMany: async ({ data }: { data: Omit<MemSlot, 'id'>[] }) => {
        for (const item of data) {
          state.classSlots.push({ ...item, id: nextId() });
        }
        return { count: data.length };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemSlot>;
      }) => {
        const idx = state.classSlots.findIndex((s) => s.id === where.id);
        state.classSlots[idx] = { ...state.classSlots[idx], ...data };
        return { ...state.classSlots[idx] };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
        create: Omit<MemSlot, 'id'>;
        update: Partial<MemSlot>;
      }) => {
        const idx = state.classSlots.findIndex(
          (s) =>
            s.userId === where.userId_clientId.userId &&
            s.clientId === where.userId_clientId.clientId
        );
        if (idx >= 0) {
          state.classSlots[idx] = { ...state.classSlots[idx], ...update };
          return { ...state.classSlots[idx] };
        }
        const row: MemSlot = { ...create, id: nextId() };
        state.classSlots.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        const before = state.classSlots.length;
        state.classSlots = state.classSlots.filter((s) => s.userId !== where.userId);
        return { count: before - state.classSlots.length };
      },
    },
    attendanceRecord: {
      findUnique: async ({
        where,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
      }) => {
        const found = state.attendanceRecords.find(
          (r) =>
            r.userId === where.userId_clientId.userId &&
            r.clientId === where.userId_clientId.clientId
        );
        return found ? { ...found } : null;
      },
      findFirst: async ({
        where,
      }: {
        where: {
          userId: string;
          subjectClientId: string;
          slotClientId: string | null;
          date: string;
          deletedAt: null;
          clientId: { not: string };
        };
      }) => {
        const found = state.attendanceRecords.find(
          (r) =>
            r.userId === where.userId &&
            r.subjectClientId === where.subjectClientId &&
            r.slotClientId === where.slotClientId &&
            r.date === where.date &&
            r.deletedAt === null &&
            r.clientId !== where.clientId.not
        );
        return found ? { ...found } : null;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: { userId?: string; serverSeq?: { gt?: bigint }; deletedAt?: null };
        take?: number;
      }) => applySeqFilter(state.attendanceRecords, where, take),
      create: async ({ data }: { data: Omit<MemRecord, 'id'> }) => {
        const row: MemRecord = { ...data, id: nextId() };
        state.attendanceRecords.push(row);
        return { ...row };
      },
      createMany: async ({ data }: { data: Omit<MemRecord, 'id'>[] }) => {
        for (const item of data) {
          state.attendanceRecords.push({ ...item, id: nextId() });
        }
        return { count: data.length };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemRecord>;
      }) => {
        const idx = state.attendanceRecords.findIndex((r) => r.id === where.id);
        state.attendanceRecords[idx] = { ...state.attendanceRecords[idx], ...data };
        return { ...state.attendanceRecords[idx] };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
        create: Omit<MemRecord, 'id'>;
        update: Partial<MemRecord>;
      }) => {
        const idx = state.attendanceRecords.findIndex(
          (r) =>
            r.userId === where.userId_clientId.userId &&
            r.clientId === where.userId_clientId.clientId
        );
        if (idx >= 0) {
          state.attendanceRecords[idx] = { ...state.attendanceRecords[idx], ...update };
          return { ...state.attendanceRecords[idx] };
        }
        const row: MemRecord = { ...create, id: nextId() };
        state.attendanceRecords.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        const before = state.attendanceRecords.length;
        state.attendanceRecords = state.attendanceRecords.filter(
          (r) => r.userId !== where.userId
        );
        return { count: before - state.attendanceRecords.length };
      },
    },
    holiday: {
      findUnique: async ({
        where,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
      }) => {
        const found = state.holidays.find(
          (h) =>
            h.userId === where.userId_clientId.userId &&
            h.clientId === where.userId_clientId.clientId
        );
        return found ? { ...found } : null;
      },
      findFirst: async ({
        where,
      }: {
        where: {
          userId: string;
          date: string;
          deletedAt: null;
          clientId: { not: string };
        };
      }) => {
        const found = state.holidays.find(
          (h) =>
            h.userId === where.userId &&
            h.date === where.date &&
            h.deletedAt === null &&
            h.clientId !== where.clientId.not
        );
        return found ? { ...found } : null;
      },
      findMany: async ({
        where,
        take,
      }: {
        where?: { userId?: string; serverSeq?: { gt?: bigint }; deletedAt?: null };
        take?: number;
      }) => applySeqFilter(state.holidays, where, take),
      create: async ({ data }: { data: Omit<MemHoliday, 'id'> }) => {
        const row: MemHoliday = { ...data, id: nextId() };
        state.holidays.push(row);
        return { ...row };
      },
      createMany: async ({ data }: { data: Omit<MemHoliday, 'id'>[] }) => {
        for (const item of data) {
          state.holidays.push({ ...item, id: nextId() });
        }
        return { count: data.length };
      },
      update: async ({
        where,
        data,
      }: {
        where: { id: string };
        data: Partial<MemHoliday>;
      }) => {
        const idx = state.holidays.findIndex((h) => h.id === where.id);
        state.holidays[idx] = { ...state.holidays[idx], ...data };
        return { ...state.holidays[idx] };
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId_clientId: { userId: string; clientId: string } };
        create: Omit<MemHoliday, 'id'>;
        update: Partial<MemHoliday>;
      }) => {
        const idx = state.holidays.findIndex(
          (h) =>
            h.userId === where.userId_clientId.userId &&
            h.clientId === where.userId_clientId.clientId
        );
        if (idx >= 0) {
          state.holidays[idx] = { ...state.holidays[idx], ...update };
          return { ...state.holidays[idx] };
        }
        const row: MemHoliday = { ...create, id: nextId() };
        state.holidays.push(row);
        return { ...row };
      },
      deleteMany: async ({ where }: { where: { userId: string } }) => {
        const before = state.holidays.length;
        state.holidays = state.holidays.filter((h) => h.userId !== where.userId);
        return { count: before - state.holidays.length };
      },
    },
    userData: {
      findMany: async () => state.userData.map((u) => ({ ...u })),
      findUnique: async ({ where }: { where: { userId: string } }) => {
        const found = state.userData.find((u) => u.userId === where.userId);
        return found ? { ...found } : null;
      },
      upsert: async ({
        where,
        create,
        update,
      }: {
        where: { userId: string };
        create: { userId: string; payload: unknown; version: number };
        update: { payload: unknown; version: number };
      }) => {
        const idx = state.userData.findIndex((u) => u.userId === where.userId);
        if (idx >= 0) {
          state.userData[idx] = {
            ...state.userData[idx],
            ...update,
            updatedAt: new Date(),
          };
          return { ...state.userData[idx] };
        }
        const created = {
          id: nextId(),
          userId: create.userId,
          payload: create.payload,
          version: create.version,
          updatedAt: new Date(),
        };
        state.userData.push(created);
        return { ...created };
      },
    },
    $transaction: async <T>(fn: (tx: ServerPrismaLike) => Promise<T>): Promise<T> => {
      return fn(client as unknown as ServerPrismaLike);
    },
  };

  return {
    prisma: client as unknown as ServerPrismaLike,
    state,
  };
}
