/** Provision / rotate the admin account from ADMIN_EMAIL + ADMIN_PASSWORD. */
import bcrypt from 'bcryptjs';
import { config } from '../config';
import { prisma } from '../lib/prisma';

export async function ensureAdmin() {
  if (!config.ADMIN_EMAIL || !config.ADMIN_PASSWORD) {
    console.warn('ADMIN_EMAIL / ADMIN_PASSWORD not set: no admin provisioned');
    return null;
  }
  const passwordHash = await bcrypt.hash(config.ADMIN_PASSWORD, 12);
  return prisma.user.upsert({
    where: { email: config.ADMIN_EMAIL.toLowerCase() },
    create: { email: config.ADMIN_EMAIL.toLowerCase(), name: config.ADMIN_NAME, passwordHash, role: 'admin' },
    update: { passwordHash, role: 'admin' },
  });
}

if (require.main === module) {
  ensureAdmin()
    .then((u) => console.log(u ? `admin ready: ${u.email}` : 'skipped'))
    .finally(() => prisma.$disconnect());
}
