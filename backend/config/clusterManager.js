require('dotenv').config();

const { PrismaClient: ControlPrismaClient } = require('../node_modules/@prisma/control-client');
const { PrismaClient: TenantPrismaClient } = require('../node_modules/@prisma/tenant-client');
const { decryptSecret, validateSchemaName } = require('../utils/cryptoUtils');
const { isValidUuid } = require('../utils/prismaHelpers');

const MAX_CACHED_TENANT_CLIENTS = Math.max(
  1,
  parseInt(process.env.TENANT_LRU_MAX_CLIENTS || '15', 10) || 15
);
const TENANT_LRU_IDLE_TTL_MS = Math.max(
  1000,
  parseInt(process.env.TENANT_LRU_IDLE_TTL_MS || String(10 * 60 * 1000), 10) || 10 * 60 * 1000
);
const TENANT_POOL_CONNECTION_LIMIT = Math.max(
  1,
  parseInt(process.env.TENANT_POOL_CONNECTION_LIMIT || '2', 10) || 2
);
const TENANT_POOL_TIMEOUT = Math.max(
  1,
  parseInt(process.env.TENANT_POOL_TIMEOUT || '10', 10) || 10
);
const TENANT_METADATA_TTL_MS = Math.max(
  1000,
  parseInt(process.env.TENANT_METADATA_TTL_MS || String(60 * 1000), 10) || 60 * 1000
);

const getControlDbUrl = () => process.env.CONTROL_DATABASE_URL || process.env.DATABASE_URL;
const getDefaultTenantDbUrl = () => process.env.TENANT_DATABASE_URL || process.env.DATABASE_URL;

const getMaxCachedTenantClients = (overrideLimit) => {
  if (Number.isInteger(overrideLimit) && overrideLimit > 0) {
    return overrideLimit;
  }
  return Math.max(1, parseInt(process.env.TENANT_LRU_MAX_CLIENTS || String(MAX_CACHED_TENANT_CLIENTS), 10) || 15);
};

// Control-plane singleton (users, tenants, plans, subscriptions, admin audit logs)
if (!globalThis.__controlPrisma) {
  const controlUrl = getControlDbUrl();
  globalThis.__controlPrisma = new ControlPrismaClient({
    ...(controlUrl ? { datasources: { db: { url: controlUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}
const controlPrisma = globalThis.__controlPrisma;

// Default shared tenant client (public schema fallback for SHARED cluster mode)
if (!globalThis.__defaultTenantPrisma) {
  const tenantUrl = getDefaultTenantDbUrl();
  globalThis.__defaultTenantPrisma = new TenantPrismaClient({
    ...(tenantUrl ? { datasources: { db: { url: tenantUrl } } } : {}),
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });
}
const defaultTenantPrisma = globalThis.__defaultTenantPrisma;

// Short-lived routing metadata cache (tenantId -> { meta, expiresAt })
const tenantMetadataCache = new Map();

// Bounded LRU client cache (cacheKey -> { tenantId, client, lastUsedAt })
const tenantClientLru = new Map();

// Track async disconnects triggered by eviction so disconnectAllClusters can await them
const pendingDisconnects = new Set();

const safeDisconnectClient = (client) => {
  if (!client || typeof client.$disconnect !== 'function') return Promise.resolve();
  const p = client
    .$disconnect()
    .catch(() => {})
    .finally(() => {
      pendingDisconnects.delete(p);
    });
  pendingDisconnects.add(p);
  return p;
};

const evictIdleTenantClients = () => {
  const now = Date.now();
  for (const [key, entry] of tenantClientLru.entries()) {
    if (now - entry.lastUsedAt >= TENANT_LRU_IDLE_TTL_MS) {
      tenantClientLru.delete(key);
      safeDisconnectClient(entry.client);
    }
  }
};

// Background idle sweep (unref'd so it never keeps Node alive on exit)
const idleSweepTimer = setInterval(evictIdleTenantClients, Math.min(60 * 1000, TENANT_LRU_IDLE_TTL_MS));
if (typeof idleSweepTimer.unref === 'function') {
  idleSweepTimer.unref();
}

/**
 * Builds a bounded per-tenant PostgreSQL connection URL using the Node URL API.
 * Never logs the resulting URL or credentials.
 */
const buildTenantConnectionUrl = (tenantMeta) => {
  const mode = String(tenantMeta.cluster_mode || 'SCHEMA_PER_TENANT').toUpperCase();

  if (mode === 'DEDICATED_DB') {
    if (!tenantMeta.dedicated_db_url) {
      throw new Error(`Tenant ${tenantMeta.id} is configured for DEDICATED_DB without dedicated_db_url.`);
    }
    const decryptedUrl = decryptSecret(tenantMeta.dedicated_db_url);
    const parsed = new URL(decryptedUrl);
    if (!parsed.searchParams.get('schema')) {
      parsed.searchParams.set('schema', 'public');
    }
    parsed.searchParams.set('connection_limit', String(TENANT_POOL_CONNECTION_LIMIT));
    parsed.searchParams.set('pool_timeout', String(TENANT_POOL_TIMEOUT));
    return parsed.toString();
  }

  const baseUrl = getDefaultTenantDbUrl();
  if (!baseUrl) {
    throw new Error('TENANT_DATABASE_URL (or DATABASE_URL) is not configured.');
  }

  const safeSchema = validateSchemaName(tenantMeta.schema_name);
  const parsed = new URL(baseUrl);
  parsed.searchParams.set('schema', safeSchema);
  parsed.searchParams.set('connection_limit', String(TENANT_POOL_CONNECTION_LIMIT));
  parsed.searchParams.set('pool_timeout', String(TENANT_POOL_TIMEOUT));
  return parsed.toString();
};

/**
 * Fetches authoritative tenant routing metadata from controlPrisma (cached briefly in memory).
 * Never trusts schema_name from client/JWT inputs.
 */
const resolveAuthoritativeTenantMeta = async (tenantId) => {
  const now = Date.now();
  const cached = tenantMetadataCache.get(tenantId);
  if (cached && cached.expiresAt > now) {
    return cached.meta;
  }

  const tenant = await controlPrisma.tenant.findUnique({
    where: { id: tenantId },
    select: {
      id: true,
      cluster_mode: true,
      schema_name: true,
      dedicated_db_url: true,
      status: true,
    },
  });

  if (!tenant) {
    throw new Error(`Tenant routing metadata not found for id: ${tenantId}`);
  }

  tenantMetadataCache.set(tenantId, {
    meta: tenant,
    expiresAt: now + TENANT_METADATA_TTL_MS,
  });

  return tenant;
};

/**
 * Invalidates cached routing metadata and disconnects any cached Prisma client for a tenant.
 * Call after cluster migration, dedicated DB rotation, or schema updates.
 */
const invalidateTenantClusterCache = async (tenantId) => {
  if (!tenantId) return;
  const cleanId = String(tenantId);
  tenantMetadataCache.delete(cleanId);

  const disconnects = [];
  for (const [key, entry] of tenantClientLru.entries()) {
    if (entry.tenantId === cleanId) {
      tenantClientLru.delete(key);
      disconnects.push(safeDisconnectClient(entry.client));
    }
  }
  await Promise.allSettled(disconnects);
};

/**
 * Resolves the isolated @prisma/tenant-client for a tenant using authoritative control_plane metadata.
 * Accepts a tenant UUID string or an object containing { id } (schema_name on input is ignored).
 */
const getTenantPrisma = async (tenantOrId, options = {}) => {
  if (options && options.role === 'super_admin' && !options.impersonateTenantId) {
    throw new Error('Super Admin access requires an explicit impersonated tenantId.');
  }

  const rawId =
    typeof tenantOrId === 'string'
      ? tenantOrId
      : tenantOrId && typeof tenantOrId === 'object'
        ? tenantOrId.id || tenantOrId._id || tenantOrId.tenant_id || tenantOrId.tenantId
        : null;

  const tenantId = rawId ? String(rawId).trim() : '';
  if (!isValidUuid(tenantId)) {
    throw new Error('Valid tenant UUID is required to resolve tenant cluster client.');
  }

  const meta = await resolveAuthoritativeTenantMeta(tenantId);
  const mode = String(meta.cluster_mode || 'SCHEMA_PER_TENANT').toUpperCase();

  if (mode === 'SHARED' || (meta.schema_name === 'public' && mode !== 'DEDICATED_DB')) {
    return defaultTenantPrisma;
  }

  evictIdleTenantClients();

  const cacheKey = `${meta.id}:${mode}:${meta.schema_name}`;
  const existing = tenantClientLru.get(cacheKey);
  if (existing) {
    // Refresh LRU order (delete + re-insert moves key to most-recently-used tail)
    tenantClientLru.delete(cacheKey);
    existing.lastUsedAt = Date.now();
    tenantClientLru.set(cacheKey, existing);
    return existing.client;
  }

  const maxClients = getMaxCachedTenantClients(options.maxCachedClients);
  while (tenantClientLru.size >= maxClients) {
    const oldestKey = tenantClientLru.keys().next().value;
    if (!oldestKey) break;
    const evicted = tenantClientLru.get(oldestKey);
    tenantClientLru.delete(oldestKey);
    if (evicted && evicted.client) {
      await safeDisconnectClient(evicted.client);
    }
  }

  const tenantUrl = buildTenantConnectionUrl(meta);
  const client = new TenantPrismaClient({
    datasources: { db: { url: tenantUrl } },
    log: process.env.NODE_ENV === 'development' ? ['warn', 'error'] : ['error'],
  });

  tenantClientLru.set(cacheKey, {
    tenantId: meta.id,
    client,
    lastUsedAt: Date.now(),
  });

  return client;
};

/**
 * Batch-fetches user identities from control_plane to avoid broken cross-schema joins.
 * Returns Map<userId, { id, name, email, role, phone, last_login_at }>.
 */
const hydrateControlUsers = async (userIds = []) => {
  const uniqueIds = Array.from(
    new Set(
      (Array.isArray(userIds) ? userIds : [])
        .map((id) => (id ? String(id).trim() : ''))
        .filter((id) => isValidUuid(id))
    )
  );

  const userMap = new Map();
  if (uniqueIds.length === 0) {
    return userMap;
  }

  const users = await controlPrisma.user.findMany({
    where: { id: { in: uniqueIds } },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      phone: true,
      last_login_at: true,
    },
  });

  for (const user of users) {
    userMap.set(String(user.id), user);
  }

  return userMap;
};

/**
 * Disconnects controlPrisma, defaultTenantPrisma, and every cached tenant client cleanly.
 */
const disconnectAllClusters = async () => {
  clearInterval(idleSweepTimer);
  tenantMetadataCache.clear();

  const tasks = [];
  for (const entry of tenantClientLru.values()) {
    tasks.push(safeDisconnectClient(entry.client));
  }
  tenantClientLru.clear();

  if (pendingDisconnects.size > 0) {
    tasks.push(...Array.from(pendingDisconnects));
  }

  tasks.push(controlPrisma.$disconnect().catch(() => {}));
  tasks.push(defaultTenantPrisma.$disconnect().catch(() => {}));

  await Promise.allSettled(tasks);
};

const getClusterStats = () => ({
  cachedClients: tenantClientLru.size,
  maxCachedClients: getMaxCachedTenantClients(),
  metadataCacheSize: tenantMetadataCache.size,
});

module.exports = {
  MAX_CACHED_TENANT_CLIENTS,
  TENANT_LRU_IDLE_TTL_MS,
  TENANT_POOL_CONNECTION_LIMIT,
  TENANT_POOL_TIMEOUT,
  controlPrisma,
  defaultTenantPrisma,
  getTenantPrisma,
  invalidateTenantClusterCache,
  hydrateControlUsers,
  disconnectAllClusters,
  getClusterStats,
};
