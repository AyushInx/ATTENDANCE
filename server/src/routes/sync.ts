import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import jwt from 'jsonwebtoken';

const prisma = new PrismaClient();
const router = Router();
const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';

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

// GET /api/sync - get latest user timetable & attendance data
router.get('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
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

// POST /api/sync - save or update user timetable & attendance data with optimistic concurrency
router.post('/', authMiddleware, async (req: AuthRequest, res: Response) => {
  try {
    const { payload, baseVersion } = req.body as {
      payload?: unknown;
      baseVersion?: unknown;
    };
    if (!payload || typeof payload !== 'object') {
      res.status(400).json({ message: 'invalid payload format' });
      return;
    }

    const expectedVersion =
      typeof baseVersion === 'number' && Number.isFinite(baseVersion)
        ? baseVersion
        : undefined;

    const result = await prisma.$transaction(async (tx) => {
      const existing = await tx.userData.findUnique({
        where: { userId: req.userId! },
      });

      if (!existing) {
        if (expectedVersion !== undefined && expectedVersion !== 0) {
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
            payload: payload as object,
            version: 1,
          },
        });
        return {
          conflict: false as const,
          version: created.version,
          updatedAt: created.updatedAt,
        };
      }

      if (expectedVersion !== undefined && existing.version !== expectedVersion) {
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
          payload: payload as object,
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

export const syncRouter = router;
