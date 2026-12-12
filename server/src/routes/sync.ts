import { Router, Request, Response } from 'express';
import { Prisma } from '@prisma/client';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { prisma } from '../prisma';
import {
  buildLegacyBlobFromNormalized,
  cleanupExpiredProcessedOps,
  deltaPushBodySchema,
  isServerSyncV2Enabled,
  processDeltaPull,
  processDeltaPush,
  pullQuerySchema,
  upsertLegacyBlobToNormalized,
  type LegacyBlobPayload,
} from '../services/syncV2';

const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';

const syncPayloadSchema = z.object({
  version: z.number().int().nonnegative(),
  exportedAt: z.string().min(1),
  subjects: z.array(
    z.object({
      id: z.number().int(),
      clientId: z.string().optional(),
      name: z.string(),
      color: z.string(),
      colorTint: z.string(),
      teacher: z.string(),
      room: z.string(),
      target: z.number().min(0).max(100),
      type: z.enum(['lecture', 'lab', 'tutorial']),
      initialPresent: z.number().int().min(0),
      initialAbsent: z.number().int().min(0),
      startDate: z.string().nullable(),
      archived: z.boolean(),
      createdAt: z.string(),
      updatedAt: z.number().finite().nonnegative().optional(),
    })
  ),
  classSlots: z.array(
    z.object({
      id: z.number().int(),
      clientId: z.string().optional(),
      subjectId: z.number().int(),
      subjectClientId: z.string().optional(),
      weekday: z.number().int().min(0).max(6),
      startTime: z.string(),
      endTime: z.string(),
      updatedAt: z.number().finite().nonnegative().optional(),
    })
  ),
  attendanceRecords: z.array(
    z.object({
      id: z.number().int(),
      clientId: z.string().optional(),
      slotId: z.number().int().nullable(),
      slotClientId: z.string().nullable().optional(),
      subjectId: z.number().int(),
      subjectClientId: z.string().optional(),
      date: z.string(),
      status: z.enum(['present', 'absent', 'no_class']),
      isExtra: z.boolean(),
      note: z.string(),
      updatedAt: z.number().finite().nonnegative().optional(),
    })
  ),
  holidays: z.array(
    z.object({
      id: z.number().int(),
      clientId: z.string().optional(),
      date: z.string(),
      reason: z.string(),
      updatedAt: z.number().finite().nonnegative().optional(),
    })
  ),
});

const syncBodySchema = z.object({
  payload: syncPayloadSchema,
  baseVersion: z.number().int().nonnegative().optional(),
});

interface AuthRequest extends Request {
  userId?: string;
}

function authMiddleware(req: AuthRequest, res: Response, next: () => void) {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ message: 'unauthorized' });
    return;
  }
  const token = authHeader.split(' ')[1];
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { userId: string };
    req.userId = payload.userId;
    next();
  } catch {
    res.status(401).json({ message: 'invalid or expired token' });
  }
}

router.get('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    if (isServerSyncV2Enabled()) {
      const result = await buildLegacyBlobFromNormalized(req.userId!);
      res.json(result);
      return;
    }

    const record = await prisma.userData.findUnique({
      where: { userId: req.userId! },
    });
    res.json({
      payload: record?.payload ?? null,
      version: record?.version ?? 0,
      updatedAt: record?.updatedAt ?? null,
    });
  } catch (err) {
    console.error('Fetch sync error:', err);
    res.status(500).json({ message: 'could not fetch user data' });
  }
});

router.post('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const parsed = syncBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: parsed.error.errors[0]?.message ?? 'invalid payload format',
      });
      return;
    }

    if (isServerSyncV2Enabled()) {
      const normalizedResult = await upsertLegacyBlobToNormalized(req.userId!, {
        payload: parsed.data.payload as LegacyBlobPayload,
        baseVersion: parsed.data.baseVersion,
      });

      if (normalizedResult.conflict) {
        res.status(409).json({
          message: 'version conflict',
          version: normalizedResult.version,
          payload: normalizedResult.payload,
          updatedAt: normalizedResult.updatedAt,
        });
        return;
      }

      res.json({
        message: 'data synced successfully',
        version: normalizedResult.version,
        updatedAt: normalizedResult.updatedAt,
      });
      return;
    }

    const { payload, baseVersion } = parsed.data;
    const jsonPayload = payload as unknown as Prisma.InputJsonValue;

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.userData.findUnique({
        where: { userId: req.userId! },
      });

      if (!existing) {
        if (baseVersion !== undefined && baseVersion !== 0) {
          return {
            conflict: true as const,
            version: 0,
            payload: null,
            updatedAt: null,
          };
        }
        const created = await tx.userData.create({
          data: {
            userId: req.userId!,
            payload: jsonPayload,
            version: 1,
          },
        });
        return {
          conflict: false as const,
          version: created.version,
          updatedAt: created.updatedAt,
        };
      }

      if (baseVersion !== undefined && existing.version !== baseVersion) {
        return {
          conflict: true as const,
          version: existing.version,
          payload: existing.payload,
          updatedAt: existing.updatedAt,
        };
      }

      const updated = await tx.userData.update({
        where: { userId: req.userId! },
        data: {
          payload: jsonPayload,
          version: { increment: 1 },
        },
      });
      return {
        conflict: false as const,
        version: updated.version,
        updatedAt: updated.updatedAt,
      };
    });

    if (result.conflict) {
      res.status(409).json({
        message: 'version conflict',
        version: result.version,
        payload: result.payload,
        updatedAt: result.updatedAt,
      });
      return;
    }

    res.json({
      message: 'data synced successfully',
      version: result.version,
      updatedAt: result.updatedAt,
    });
  } catch (err) {
    console.error('Save sync error:', err);
    res.status(500).json({ message: 'could not save user data' });
  }
});

router.post('/delta', authMiddleware, async (req: AuthRequest, res: Response) => {
  if (!isServerSyncV2Enabled()) {
    res.status(503).json({
      message: 'delta sync disabled',
      syncV2Disabled: true,
    });
    return;
  }

  try {
    const parsed = deltaPushBodySchema.safeParse(req.body);
    if (!parsed.success) {
      res.status(400).json({
        message: parsed.error.errors[0]?.message ?? 'invalid delta payload',
      });
      return;
    }

    const result = await processDeltaPush(req.userId!, parsed.data);
    cleanupExpiredProcessedOps().catch(() => {});
    res.json(result);
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({
        message: err.errors[0]?.message ?? 'invalid delta op data',
      });
      return;
    }
    console.error('Delta push error:', err);
    res.status(500).json({ message: 'could not process delta sync' });
  }
});

router.get('/pull', authMiddleware, async (req: AuthRequest, res: Response) => {
  if (!isServerSyncV2Enabled()) {
    res.status(503).json({
      message: 'delta sync disabled',
      syncV2Disabled: true,
    });
    return;
  }

  try {
    const parsed = pullQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      res.status(400).json({
        message: parsed.error.errors[0]?.message ?? 'invalid pull query',
      });
      return;
    }

    const result = await processDeltaPull(req.userId!, parsed.data);
    res.json(result);
  } catch (err) {
    console.error('Delta pull error:', err);
    res.status(500).json({ message: 'could not pull sync changes' });
  }
});

export const syncRouter = router;
