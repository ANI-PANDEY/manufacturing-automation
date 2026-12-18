require('dotenv').config();
const {
  controlPrisma,
  defaultTenantPrisma,
  getTenantPrisma,
  disconnectAllClusters,
} = require('./clusterManager');
const { getCurrentTenantPrisma } = require('../utils/tenantContext');

/**
 * Resolves the active isolated tenant PrismaClient from AsyncLocalStorage.
 * Fails closed if invoked inside a request context without a bound tenant client (e.g. un-impersonated super_admin).
 */
const resolveActiveTenantClient = () => {
  const scopedClient = getCurrentTenantPrisma();
  if (scopedClient) {
    return scopedClient;
  }
  throw new Error(
    'Tenant cluster client is not bound to the current request context. Ensure protect middleware or runWithTenant bound an isolated tenant client.'
  );
};

/**
 * Dynamic AsyncLocalStorage-backed proxy for Tenant Data-Plane models
 * (Party, Product, RawMaterial, Order, PaymentTransaction, Transaction, HistoricalBill, OrgMember, ApprovalRequest, AuditLog, Notification).
 */
const tenantDb = new Proxy(
  {},
  {
    get(_target, prop) {
      const client = resolveActiveTenantClient();
      const value = client[prop];
      return typeof value === 'function' ? value.bind(client) : value;
    },
  }
);

const connectPostgres = async () => {
  await controlPrisma.$connect();
  await controlPrisma.$queryRaw`SELECT 1`;
  await defaultTenantPrisma.$connect();
  await defaultTenantPrisma.$queryRaw`SELECT 1`;
  console.log('[PostgreSQL Connected]: Control-Plane & Tenant Data-Plane verified via SELECT 1');
  return controlPrisma;
};

const checkPostgresHealth = async () => {
  try {
    await Promise.all([
      controlPrisma.$queryRaw`SELECT 1`,
      defaultTenantPrisma.$queryRaw`SELECT 1`,
    ]);
    return {
      connected: true,
      engine: 'PostgreSQL',
      orm: 'Prisma (Multi-Cluster Split)',
    };
  } catch (error) {
    return {
      connected: false,
      engine: 'PostgreSQL',
      orm: 'Prisma (Multi-Cluster Split)',
      error: error.message,
    };
  }
};

const disconnectPostgres = async () => {
  await disconnectAllClusters();
};

module.exports = {
  controlPrisma,
  defaultTenantPrisma,
  tenantDb,
  getTenantPrisma,
  connectPostgres,
  checkPostgresHealth,
  disconnectPostgres,
  // Backward-compatible aliases during migration
  prisma: tenantDb,
  basePrisma: tenantDb,
};
