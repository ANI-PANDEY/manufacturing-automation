require('dotenv').config();
const { createTenantPrismaExtension } = require('../utils/tenantContext');

let basePrismaInstance = null;
let prismaInstance = null;

/**
 * Lazily initializes and returns the Prisma client singleton extended with
 * AsyncLocalStorage tenant isolation.
 */
const getPrismaClient = () => {
  if (prismaInstance) {
    return prismaInstance;
  }

  const { PrismaClient } = require('@prisma/client');

  if (!globalThis.__basePrisma) {
    globalThis.__basePrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
    });
  }

  basePrismaInstance = globalThis.__basePrisma;

  if (!globalThis.__tenantPrisma) {
    globalThis.__tenantPrisma = basePrismaInstance.$extends(createTenantPrismaExtension());
  }

  prismaInstance = globalThis.__tenantPrisma;
  return prismaInstance;
};

const connectPostgres = async () => {
  const client = getPrismaClient();
  await client.$connect();
  await client.$queryRaw`SELECT 1`;
  console.log('[PostgreSQL Connected]: Prisma Client verified via SELECT 1');
  return client;
};

const checkPostgresHealth = async () => {
  try {
    const client = getPrismaClient();
    await client.$queryRaw`SELECT 1`;
    return {
      connected: true,
      engine: 'PostgreSQL',
      orm: 'Prisma',
    };
  } catch (error) {
    return {
      connected: false,
      engine: 'PostgreSQL',
      orm: 'Prisma',
      error: error.message,
    };
  }
};

const disconnectPostgres = async () => {
  if (basePrismaInstance) {
    await basePrismaInstance.$disconnect();
  }
};

module.exports = {
  getPrismaClient,
  connectPostgres,
  checkPostgresHealth,
  disconnectPostgres,
};

Object.defineProperty(module.exports, 'prisma', {
  enumerable: true,
  get: () => getPrismaClient(),
});

Object.defineProperty(module.exports, 'basePrisma', {
  enumerable: true,
  get: () => {
    getPrismaClient();
    return basePrismaInstance;
  },
});
