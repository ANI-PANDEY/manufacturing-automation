const { AsyncLocalStorage } = require('async_hooks');

const tenantStorage = new AsyncLocalStorage();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const TENANT_SCOPED_MODELS = new Set([
  'User',
  'Subscription',
  'AdminAuditLog',
  'Party',
  'Product',
  'RawMaterial',
  'Order',
  'PaymentTransaction',
  'Transaction',
  'HistoricalBill',
  'OrgMember',
  'ApprovalRequest',
  'AuditLog',
  'Notification',
  'SubscriptionInvoice',
]);

const runWithTenant = (tenantId, fn) => {
  return tenantStorage.run({ tenantId: tenantId || null }, () => {
    const result = fn();
    if (result && typeof result.then === 'function') {
      return new Promise((resolve, reject) => {
        result.then(resolve, reject);
      });
    }
    return result;
  });
};

const getCurrentTenantId = () => {
  const store = tenantStorage.getStore();
  return store ? store.tenantId : null;
};

const isValidUuid = (value) => typeof value === 'string' && UUID_REGEX.test(value.trim());

/**
 * Prisma Client Extension backed by AsyncLocalStorage.
 * Automatically stamps tenant_id on writes and scopes multi-tenant queries
 * when an active tenant UUID is bound to the current request context.
 */
const createTenantPrismaExtension = () => {
  const { Prisma } = require('@prisma/client');

  return Prisma.defineExtension({
    name: 'tenantIsolation',
    query: {
      $allModels: {
        async $allOperations({ model, operation, args, query }) {
          if (!TENANT_SCOPED_MODELS.has(model)) {
            return query(args);
          }

          const rawTenant = getCurrentTenantId();
          if (!isValidUuid(rawTenant)) {
            return query(args);
          }
          const currentTenant = rawTenant.trim();

          const nextArgs = args ? { ...args } : {};

          if (operation === 'create') {
            if (nextArgs.data?.tenant === undefined) {
              nextArgs.data = {
                ...(nextArgs.data || {}),
                tenant_id: nextArgs.data?.tenant_id ?? currentTenant,
              };
            }
          } else if (operation === 'createMany' || operation === 'createManyAndReturn') {
            if (Array.isArray(nextArgs.data)) {
              nextArgs.data = nextArgs.data.map((row) =>
                row?.tenant === undefined
                  ? { ...row, tenant_id: row?.tenant_id ?? currentTenant }
                  : row
              );
            } else if (nextArgs.data && nextArgs.data.tenant === undefined) {
              nextArgs.data = {
                ...nextArgs.data,
                tenant_id: nextArgs.data?.tenant_id ?? currentTenant,
              };
            }
          } else if (operation === 'upsert') {
            if (nextArgs.create?.tenant === undefined) {
              nextArgs.create = {
                ...(nextArgs.create || {}),
                tenant_id: nextArgs.create?.tenant_id ?? currentTenant,
              };
            }
          } else if (
            operation === 'findMany' ||
            operation === 'findFirst' ||
            operation === 'findFirstOrThrow' ||
            operation === 'count' ||
            operation === 'aggregate' ||
            operation === 'groupBy' ||
            operation === 'updateMany' ||
            operation === 'deleteMany'
          ) {
            const where = nextArgs.where || {};
            if (where.tenant_id === undefined) {
              nextArgs.where = { ...where, tenant_id: currentTenant };
            }
          }

          return query(nextArgs);
        },
      },
    },
  });
};

module.exports = {
  runWithTenant,
  getCurrentTenantId,
  createTenantPrismaExtension,
};
