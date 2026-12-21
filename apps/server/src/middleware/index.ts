import type { NextFunction, Request, RequestHandler, Response } from 'express';
import { Prisma } from '@prisma/client';
import { ZodError, type ZodTypeAny, type z } from 'zod';
import { verifyToken, type AuthUser, type Role } from '../lib/auth';
import { AppError, forbidden, unauthorized } from '../lib/errors';
import { logger } from '../lib/logger';
import { metrics } from '../lib/metrics';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      user?: AuthUser;
    }
  }
}

export const asyncHandler =
  (fn: (req: Request, res: Response, next: NextFunction) => Promise<unknown>): RequestHandler =>
  (req, res, next) => {
    fn(req, res, next).catch(next);
  };

/** Attach req.user when a valid Bearer token is present (never rejects). */
export const optionalAuth: RequestHandler = (req, _res, next) => {
  const h = req.headers.authorization;
  if (h?.startsWith('Bearer ')) {
    const u = verifyToken(h.slice(7));
    if (u) req.user = u;
  }
  next();
};

export const requireAuth: RequestHandler = (req, _res, next) => {
  const h = req.headers.authorization;
  if (!h?.startsWith('Bearer ')) return next(unauthorized());
  const u = verifyToken(h.slice(7));
  if (!u) return next(unauthorized('Invalid or expired token'));
  req.user = u;
  next();
};

/** Server-side role authorization; always use after requireAuth. */
export const requireRole =
  (...roles: Role[]): RequestHandler =>
  (req, _res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden('Admin access required'));
    next();
  };

export function parse<T extends ZodTypeAny>(schema: T, data: unknown): z.infer<T> {
  const r = schema.safeParse(data);
  if (!r.success) {
    const first = r.error.issues[0];
    throw new AppError(400, 'VALIDATION_ERROR', first ? `${first.path.join('.') || 'body'}: ${first.message}` : 'Invalid request', r.error.flatten());
  }
  return r.data;
}

export const httpMetrics: RequestHandler = (req, res, next) => {
  const start = process.hrtime.bigint();
  res.on('finish', () => {
    const ms = Number(process.hrtime.bigint() - start) / 1e6;
    metrics.http.requests++;
    metrics.http.latency.observe(Math.round(ms * 10) / 10);
    if (res.statusCode >= 500) metrics.http.errors5xx++;
    else if (res.statusCode >= 400) metrics.http.errors4xx++;
    const route = `${req.method} ${req.route?.path ? req.baseUrl + req.route.path : req.path.replace(/\/[a-z0-9]{20,}/gi, '/:id')}`;
    metrics.http.byRoute.set(route, (metrics.http.byRoute.get(route) ?? 0) + 1);
  });
  next();
};

export function notFoundHandler(req: Request, res: Response) {
  res.status(404).json({ error: `Route ${req.method} ${req.path} not found`, code: 'NOT_FOUND' });
}

// eslint-disable-next-line @typescript-eslint/no-unused-vars
export function errorHandler(err: unknown, req: Request, res: Response, _next: NextFunction) {
  if (err instanceof AppError) {
    if (err.headers) res.set(err.headers);
    return res.status(err.status).json({ error: err.message, code: err.code, ...(err.details ? { details: err.details } : {}) });
  }
  if (err instanceof ZodError) return res.status(400).json({ error: 'Invalid request', code: 'VALIDATION_ERROR', details: err.flatten() });
  const e = err as { type?: string; status?: number };
  if (e?.type === 'entity.too.large') return res.status(413).json({ error: 'Payload too large', code: 'PAYLOAD_TOO_LARGE' });
  if (e?.type === 'entity.parse.failed') return res.status(400).json({ error: 'Malformed JSON body', code: 'INVALID_JSON' });
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    return res.status(409).json({ error: 'Resource already exists', code: 'CONFLICT' });
  }
  logger.error({ err, path: req.path }, 'unhandled error');
  res.status(500).json({ error: 'Internal server error', code: 'INTERNAL' });
}
