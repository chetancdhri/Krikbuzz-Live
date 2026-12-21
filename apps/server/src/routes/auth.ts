import { Router } from 'express';
import bcrypt from 'bcryptjs';
import { z } from 'zod';
import { prisma } from '../lib/prisma';
import { signToken } from '../lib/auth';
import { AppError, conflict, unauthorized } from '../lib/errors';
import { asyncHandler, parse, requireAuth } from '../middleware';

const router = Router();

const signupSchema = z.object({
  email: z.string().trim().toLowerCase().email('A valid email is required').max(254),
  password: z
    .string()
    .min(8, 'Password must be at least 8 characters')
    .max(128)
    .regex(/[A-Za-z]/, 'Password must contain a letter')
    .regex(/\d/, 'Password must contain a number'),
  name: z.string().trim().min(2, 'Name must be at least 2 characters').max(40).regex(/^[\p{L}\p{N} ._'-]+$/u, 'Name contains invalid characters'),
});
const loginSchema = z.object({ email: z.string().trim().toLowerCase().email().max(254), password: z.string().min(1).max(128) });

// Pre-computed hash so failed lookups take as long as real comparisons.
const DUMMY_HASH = bcrypt.hashSync('dummy-password-for-timing', 10);

const userView = (u: { id: string; name: string; email: string; role: 'fan' | 'admin' }) => ({ id: u.id, name: u.name, email: u.email, role: u.role });

router.post(
  '/signup',
  asyncHandler(async (req, res) => {
    const body = parse(signupSchema, req.body);
    const existing = await prisma.user.findUnique({ where: { email: body.email } });
    if (existing) throw conflict('An account with this email already exists', 'EMAIL_TAKEN');
    const passwordHash = await bcrypt.hash(body.password, 12);
    // Public signup can only ever create fans; admins are provisioned via seed/env.
    const user = await prisma.user.create({ data: { email: body.email, name: body.name, passwordHash, role: 'fan' } });
    res.status(201).json({ token: signToken(user), user: userView(user) });
  }),
);

router.post(
  '/login',
  asyncHandler(async (req, res) => {
    const r = loginSchema.safeParse(req.body);
    if (!r.success) throw new AppError(400, 'VALIDATION_ERROR', 'email and password are required');
    const user = await prisma.user.findUnique({ where: { email: r.data.email } });
    const ok = await bcrypt.compare(r.data.password, user?.passwordHash ?? DUMMY_HASH);
    if (!user || !ok) throw unauthorized('Invalid email or password');
    res.json({ token: signToken(user), user: userView(user) });
  }),
);

router.get(
  '/me',
  requireAuth,
  asyncHandler(async (req, res) => {
    const user = await prisma.user.findUnique({ where: { id: req.user!.id } });
    if (!user) throw unauthorized('Account no longer exists');
    res.json({ user: userView(user) });
  }),
);

export default router;
