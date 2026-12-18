const { AsyncLocalStorage } = require('async_hooks');

const tenantStorage = new AsyncLocalStorage();

const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const isValidUuid = (value) => typeof value === 'string' && UUID_REGEX.test(value.trim());

/**
 * Runs a callback inside an AsyncLocalStorage context bound to tenantId and its isolated tenantPrisma client.
 * Supports both runWithTenant(tenantId, fn) and runWithTenant(tenantId, tenantPrisma, fn).
 */
const runWithTenant = (tenantId, tenantPrismaOrFn, maybeFn) => {
  const hasExplicitClient = typeof tenantPrismaOrFn !== 'function';
  const tenantPrisma = hasExplicitClient ? tenantPrismaOrFn || null : null;
  const fn = hasExplicitClient ? maybeFn : tenantPrismaOrFn;

  if (typeof fn !== 'function') {
    throw new TypeError('runWithTenant requires a callback function.');
  }

  const normalizedTenantId =
    tenantId && isValidUuid(String(tenantId)) ? String(tenantId).trim() : null;

  return tenantStorage.run({ tenantId: normalizedTenantId, tenantPrisma }, () => {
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

const getCurrentTenantPrisma = () => {
  const store = tenantStorage.getStore();
  return store ? store.tenantPrisma : null;
};

module.exports = {
  runWithTenant,
  getCurrentTenantId,
  getCurrentTenantPrisma,
};
