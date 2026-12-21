import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { prisma } from '../src/lib/prisma';
import { adminToken, api, boot, resetData, shutdown, signup } from './helpers';

beforeAll(boot);
afterAll(shutdown);
beforeEach(() => resetData());

describe('health', () => {
  it('GET /api/health returns exactly {"status":"ok"}', async () => {
    const res = await api().get('/api/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'ok' });
  });
});

describe('auth', () => {
  it('signup returns token + fan user and hashes the password', async () => {
    const res = await api().post('/api/auth/signup').send({ email: 'fan@example.com', password: 'SecurePassword123', name: 'Cricket Fan' });
    expect(res.status).toBe(201);
    expect(res.body.token).toEqual(expect.any(String));
    expect(res.body.user).toEqual({ id: expect.any(String), name: 'Cricket Fan', email: 'fan@example.com', role: 'fan' });
    const row = await prisma.user.findUnique({ where: { email: 'fan@example.com' } });
    expect(row!.passwordHash).not.toContain('SecurePassword123');
    expect(row!.passwordHash).toMatch(/^\$2[aby]\$/);
  });

  it('signup cannot escalate to admin', async () => {
    const res = await api().post('/api/auth/signup').send({ email: 'sneaky@example.com', password: 'SecurePassword123', name: 'Sneaky', role: 'admin' });
    expect(res.status).toBe(201);
    expect(res.body.user.role).toBe('fan');
  });

  it('login works with correct credentials', async () => {
    await api().post('/api/auth/signup').send({ email: 'fan2@example.com', password: 'SecurePassword123', name: 'Fan Two' });
    const res = await api().post('/api/auth/login').send({ email: 'FAN2@example.com', password: 'SecurePassword123' });
    expect(res.status).toBe(200);
    expect(res.body.user.email).toBe('fan2@example.com');
    const me = await api().get('/api/auth/me').set('Authorization', `Bearer ${res.body.token}`);
    expect(me.body.user.name).toBe('Fan Two');
  });

  it('duplicate signup is rejected with 409', async () => {
    const body = { email: 'dup@example.com', password: 'SecurePassword123', name: 'Dup' };
    expect((await api().post('/api/auth/signup').send(body)).status).toBe(201);
    const res = await api().post('/api/auth/signup').send(body);
    expect(res.status).toBe(409);
    expect(res.body.code).toBe('EMAIL_TAKEN');
  });

  it('invalid credentials return 401 without revealing which part was wrong', async () => {
    await api().post('/api/auth/signup').send({ email: 'x@example.com', password: 'SecurePassword123', name: 'X User' });
    const bad = await api().post('/api/auth/login').send({ email: 'x@example.com', password: 'WrongPassword1' });
    const none = await api().post('/api/auth/login').send({ email: 'nobody@example.com', password: 'WrongPassword1' });
    expect(bad.status).toBe(401);
    expect(none.status).toBe(401);
    expect(bad.body.error).toBe(none.body.error);
  });

  it('validates input', async () => {
    const res = await api().post('/api/auth/signup').send({ email: 'not-an-email', password: 'short', name: '' });
    expect(res.status).toBe(400);
    expect(res.body.code).toBe('VALIDATION_ERROR');
  });

  it('unauthenticated admin access is rejected with 401', async () => {
    expect((await api().post('/api/matches/demo/simulate').send({ action: 'step' })).status).toBe(401);
    expect((await api().get('/api/admin/overview')).status).toBe(401);
    expect((await api().get('/api/admin/overview').set('Authorization', 'Bearer forged.token.value')).status).toBe(401);
  });

  it('a fan attempting an admin action gets 403 and nothing changes', async () => {
    const { token } = await signup();
    const before = await prisma.match.findUnique({ where: { id: 'demo' } });
    const res = await api().post('/api/matches/demo/simulate').set('Authorization', `Bearer ${token}`).send({ action: 'start' });
    expect(res.status).toBe(403);
    expect((await api().get('/api/admin/moderation').set('Authorization', `Bearer ${token}`)).status).toBe(403);
    const after = await prisma.match.findUnique({ where: { id: 'demo' } });
    expect(after!.simStatus).toBe(before!.simStatus);
  });

  it('admin (provisioned from env) can control the simulator; action is audited', async () => {
    const token = await adminToken();
    const res = await api().post('/api/matches/demo/simulate').set('Authorization', `Bearer ${token}`).send({ action: 'step' });
    expect(res.status).toBe(200);
    expect(res.body.result.seq).toBe(1);
    const pause = await api().post('/api/matches/demo/simulate').set('Authorization', `Bearer ${token}`).send({ action: 'pause' });
    expect(pause.body.simStatus).toBe('PAUSED');
    expect(await prisma.adminAuditLog.count()).toBe(2);
    const ov = await api().get('/api/admin/overview').set('Authorization', `Bearer ${token}`);
    expect(ov.status).toBe(200);
    expect(ov.body.health.database).toBe('ok');
  });
});
