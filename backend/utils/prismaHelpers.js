const UUID_REGEX = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * Validates whether a value is a valid RFC-4122 UUID string.
 * Replaces mongoose.Types.ObjectId.isValid across controllers and middleware.
 */
const isValidUuid = (val) => {
  if (typeof val !== 'string') return false;
  return UUID_REGEX.test(val.trim());
};

/**
 * Detects Prisma Decimal / Decimal.js instances without throwing if @prisma/client is unloaded.
 */
const isPrismaDecimal = (val) => {
  if (!val || typeof val !== 'object') return false;
  if (typeof val.toNumber === 'function' && ('d' in val || 's' in val || 'e' in val)) {
    return true;
  }
  return val.constructor && val.constructor.name === 'Decimal';
};

/**
 * Safely converts Prisma Decimal objects (or numeric strings) to plain JS numbers.
 */
const toNumber = (val, fallback = 0) => {
  if (val === null || val === undefined || val === '') return fallback;
  if (typeof val === 'number') return Number.isFinite(val) ? val : fallback;
  if (isPrismaDecimal(val)) {
    const n = val.toNumber();
    return Number.isFinite(n) ? n : fallback;
  }
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
};

/**
 * Maps frontend SubscriptionPaymentMode strings <-> Prisma enum keys.
 */
const toDbSubscriptionPaymentMode = (mode) => {
  if (!mode) return 'UPI';
  if (mode === 'Bank Transfer' || mode === 'Bank_Transfer') return 'Bank_Transfer';
  if (['UPI', 'Cash', 'Card', 'Other'].includes(mode)) return mode;
  return 'Other';
};

const fromDbSubscriptionPaymentMode = (mode) => {
  if (mode === 'Bank_Transfer') return 'Bank Transfer';
  return mode;
};

/**
 * Recursively maps a Prisma row (or array of rows) into an API-compatible plain object:
 * - Converts Decimal values to plain JS numbers
 * - Preserves `id` and adds `_id` for MongoDB/React compatibility
 * - Maps `Bank_Transfer` -> `Bank Transfer` for subscription payment_mode
 * - Recursively maps nested relations (party, vendor, items, allocations, plan, etc.)
 */
const mapRecord = (row, extra = {}) => {
  if (row === null || row === undefined) return row;
  if (row instanceof Date) return row;
  if (isPrismaDecimal(row)) return toNumber(row);
  if (Array.isArray(row)) {
    return row.map((item) => mapRecord(item));
  }
  if (typeof row !== 'object') return row;

  const out = {};
  for (const [key, value] of Object.entries(row)) {
    if (value === undefined) continue;
    if (key === 'payment_mode' && value === 'Bank_Transfer') {
      out[key] = 'Bank Transfer';
    } else if (value instanceof Date) {
      out[key] = value;
    } else if (isPrismaDecimal(value)) {
      out[key] = toNumber(value);
    } else if (Array.isArray(value)) {
      out[key] = value.map((item) => mapRecord(item));
    } else if (value && typeof value === 'object') {
      out[key] = mapRecord(value);
    } else {
      out[key] = value;
    }
  }

  if (out.id !== undefined && out._id === undefined) {
    out._id = out.id;
  }

  if (extra && typeof extra === 'object') {
    for (const [k, v] of Object.entries(extra)) {
      if (v !== undefined) {
        out[k] = mapRecord(v);
      }
    }
  }

  return out;
};

/**
 * Builds a Prisma `OR` array for case-insensitive substring matching across fields.
 * Replaces MongoDB `$regex` filters.
 */
const buildCaseInsensitiveSearch = (searchTerm, fields = []) => {
  const clean = typeof searchTerm === 'string' ? searchTerm.trim() : '';
  if (!clean || !Array.isArray(fields) || fields.length === 0) {
    return [];
  }
  return fields.map((field) => ({
    [field]: { contains: clean, mode: 'insensitive' },
  }));
};

/**
 * Builds a Prisma `where` clause enforcing multi-tenant isolation from `req`.
 * Replaces `req.userFilter` across migrated controllers.
 */
const buildTenantWhere = (req, extra = {}) => {
  const where = { ...(extra || {}) };

  if (!req) return where;

  const role = req.user?.role;
  const tenantId = req.tenantId || req.user?.tenant_id || req.user?.tenantId || null;
  const userId = req.userId || req.user?.id || null;

  if (role === 'super_admin' && !tenantId) {
    return where;
  }

  if (isValidUuid(tenantId)) {
    where.tenant_id = String(tenantId).trim();
    return where;
  }

  if (isValidUuid(userId)) {
    const cleanUserId = String(userId).trim();
    if (req.isDemoAdmin) {
      const demoOr = [{ userId: cleanUserId }, { userId: null }];
      if (where.OR) {
        const existingOr = where.OR;
        delete where.OR;
        where.AND = [...(Array.isArray(where.AND) ? where.AND : where.AND ? [where.AND] : []), { OR: existingOr }, { OR: demoOr }];
      } else {
        where.OR = demoOr;
      }
    } else {
      where.userId = cleanUserId;
    }
    return where;
  }

  return where;
};

module.exports = {
  isValidUuid,
  isPrismaDecimal,
  toNumber,
  toDbSubscriptionPaymentMode,
  fromDbSubscriptionPaymentMode,
  mapRecord,
  buildCaseInsensitiveSearch,
  buildTenantWhere,
};
