import { PrismaClient } from '@prisma/client';

// Connection pooling is configured through DATABASE_URL (?connection_limit=N).
// Query errors (incl. expected unique-constraint conflicts) are handled and logged by our code.
export const prisma = new PrismaClient({ log: ['warn'] });
export type Tx = Parameters<Parameters<PrismaClient['$transaction']>[0]>[0];
