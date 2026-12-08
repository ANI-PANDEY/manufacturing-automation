const { AsyncLocalStorage } = require('async_hooks');
const mongoose = require('mongoose');

const tenantStorage = new AsyncLocalStorage();

const runWithTenant = (tenantId, fn) => {
  return tenantStorage.run({ tenantId: tenantId || null }, fn);
};

const getCurrentTenantId = () => {
  const store = tenantStorage.getStore();
  return store ? store.tenantId : null;
};

/**
 * Global Mongoose plugin that automatically stamps tenant_id on new documents
 * created inside an authenticated request context.
 */
const tenantAutoStampPlugin = (schema) => {
  if (!schema.path('tenant_id')) return;

  schema.pre('save', function (next) {
    if (!this.tenant_id) {
      const currentTenant = getCurrentTenantId();
      if (currentTenant) {
        this.tenant_id = mongoose.Types.ObjectId.isValid(currentTenant)
          ? new mongoose.Types.ObjectId(currentTenant)
          : currentTenant;
      }
    }
    next();
  });

  schema.pre('insertMany', function (next, docs) {
    const currentTenant = getCurrentTenantId();
    if (currentTenant && Array.isArray(docs)) {
      const val = mongoose.Types.ObjectId.isValid(currentTenant)
        ? new mongoose.Types.ObjectId(currentTenant)
        : currentTenant;
      for (const doc of docs) {
        if (!doc.tenant_id) {
          doc.tenant_id = val;
        }
      }
    }
    next();
  });
};

module.exports = {
  runWithTenant,
  getCurrentTenantId,
  tenantAutoStampPlugin,
};
