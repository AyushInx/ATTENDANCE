import { Router, Request, Response } from 'express';
import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { z } from 'zod';
import { sendOtpEmail } from '../services/email';

const prisma = new PrismaClient();
const router = Router();

const JWT_SECRET = process.env.JWT_SECRET || 'fallback-secret';
const JWT_EXPIRES_IN = (process.env.JWT_EXPIRES_IN || '30d') as jwt.SignOptions['expiresIn'];

// ── Validation schemas ─────────────────────────────────────

const signupBody = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(8),
});

const loginBody = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

const forgotPasswordBody = z.object({
  email: z.string().email(),
});

const verifyOtpBody = z.object({
  email: z.string().email(),
  otp: z.string().length(6),
});

const resetPasswordBody = z.object({
  email: z.string().email(),
  otp: z.string().length(6),
  password: z.string().min(8),
});

const updateProfileBody = z.object({
  name: z.string().trim().min(1, 'name is required').max(100, 'name is too long'),
});

// ── Helpers ────────────────────────────────────────────────

function generateToken(userId: string): string {
  return jwt.sign({ userId }, JWT_SECRET, { expiresIn: JWT_EXPIRES_IN });
}

function generateOtp(): string {
  return String(Math.floor(100000 + Math.random() * 900000));
}

// ── Signup ─────────────────────────────────────────────────

router.post('/signup', async (req: Request, res: Response) => {
  try {
    const body = signupBody.parse(req.body);

    // Check if email exists
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) {
      res.status(409).json({ message: 'an account with this email already exists' });
      return;
    }

    // Hash password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(body.password, salt);

    // Create user
    const user = await prisma.user.create({
      data: {
        name: body.name,
        email: body.email,
        passwordHash,
      },
    });

    const token = generateToken(user.id);

    res.status(201).json({
      message: 'account created successfully',
      user: { id: user.id, name: user.name, email: user.email },
      token,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Signup error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

// ── Login ──────────────────────────────────────────────────

router.post('/login', async (req: Request, res: Response) => {
  try {
    const body = loginBody.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      res.status(401).json({ message: 'invalid email or password' });
      return;
    }

    const passwordMatch = await bcrypt.compare(body.password, user.passwordHash);
    if (!passwordMatch) {
      res.status(401).json({ message: 'invalid email or password' });
      return;
    }

    const token = generateToken(user.id);

    res.json({
      message: 'logged in successfully',
      user: { id: user.id, name: user.name, email: user.email },
      token,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Login error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

// ── Forgot Password ───────────────────────────────────────

router.post('/forgot-password', async (req: Request, res: Response) => {
  try {
    const body = forgotPasswordBody.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      // Don't reveal if email exists
      res.json({ message: 'if that email exists, we sent a reset code' });
      return;
    }

    // Generate OTP
    const code = generateOtp();
    const expiresAt = new Date(Date.now() + 10 * 60 * 1000); // 10 minutes

    // Invalidate old OTPs
    await prisma.otp.updateMany({
      where: { userId: user.id, used: false },
      data: { used: true },
    });

    // Save new OTP
    await prisma.otp.create({
      data: {
        userId: user.id,
        code,
        expiresAt,
      },
    });

    // Send email
    await sendOtpEmail(user.email, user.name, code);

    res.json({ message: 'if that email exists, we sent a reset code' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Forgot password error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

// ── Verify OTP ────────────────────────────────────────────

router.post('/verify-otp', async (req: Request, res: Response) => {
  try {
    const body = verifyOtpBody.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      res.status(400).json({ message: 'invalid email or OTP' });
      return;
    }

    const otp = await prisma.otp.findFirst({
      where: {
        userId: user.id,
        code: body.otp,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) {
      res.status(400).json({ message: 'invalid or expired OTP' });
      return;
    }

    res.json({ message: 'OTP verified', valid: true });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Verify OTP error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

// ── Reset Password ────────────────────────────────────────

router.post('/reset-password', async (req: Request, res: Response) => {
  try {
    const body = resetPasswordBody.parse(req.body);

    const user = await prisma.user.findUnique({ where: { email: body.email } });
    if (!user) {
      res.status(400).json({ message: 'invalid request' });
      return;
    }

    // Verify OTP again
    const otp = await prisma.otp.findFirst({
      where: {
        userId: user.id,
        code: body.otp,
        used: false,
        expiresAt: { gt: new Date() },
      },
      orderBy: { createdAt: 'desc' },
    });

    if (!otp) {
      res.status(400).json({ message: 'invalid or expired OTP' });
      return;
    }

    // Hash new password
    const salt = await bcrypt.genSalt(12);
    const passwordHash = await bcrypt.hash(body.password, salt);

    // Update password and mark OTP as used
    await prisma.$transaction([
      prisma.user.update({
        where: { id: user.id },
        data: { passwordHash },
      }),
      prisma.otp.update({
        where: { id: otp.id },
        data: { used: true },
      }),
    ]);

    res.json({ message: 'password reset successfully' });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Reset password error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

// ── Profile (Get / Update Name) ───────────────────────────

function getUserIdFromAuthHeader(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return null;
  }
  const token = authHeader.slice(7).trim();
  try {
    const payload = jwt.verify(token, JWT_SECRET) as { userId: string };
    return payload.userId;
  } catch {
    return null;
  }
}

router.get('/me', async (req: Request, res: Response) => {
  try {
    const userId = getUserIdFromAuthHeader(req);
    if (!userId) {
      res.status(401).json({ message: 'unauthorized' });
      return;
    }

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, name: true, email: true },
    });

    if (!user) {
      res.status(404).json({ message: 'user not found' });
      return;
    }

    res.json({ user });
  } catch (err) {
    console.error('Get profile error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

router.patch('/profile', async (req: Request, res: Response) => {
  try {
    const userId = getUserIdFromAuthHeader(req);
    if (!userId) {
      res.status(401).json({ message: 'unauthorized' });
      return;
    }

    const body = updateProfileBody.parse(req.body);

    const updated = await prisma.user.update({
      where: { id: userId },
      data: { name: body.name },
      select: { id: true, name: true, email: true },
    });

    res.json({
      message: 'name updated successfully',
      user: updated,
    });
  } catch (err) {
    if (err instanceof z.ZodError) {
      res.status(400).json({ message: err.errors[0].message });
      return;
    }
    console.error('Update profile error:', err);
    res.status(500).json({ message: 'something went wrong' });
  }
});

export { router as authRouter };
