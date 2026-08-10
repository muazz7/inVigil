import { PrismaClient } from '@prisma/client';

export * from '@prisma/client';

/**
 * A single client per process. In dev, Next.js and ts-node hot reloads would
 * otherwise open a new pool on every file change until Postgres refuses
 * connections.
 */
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export function createPrismaClient(logQueries = false): PrismaClient {
  return new PrismaClient({
    log: logQueries ? ['query', 'warn', 'error'] : ['warn', 'error'],
  });
}

export const prisma: PrismaClient =
  globalForPrisma.prisma ?? createPrismaClient(process.env.LOG_LEVEL === 'trace');

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}
