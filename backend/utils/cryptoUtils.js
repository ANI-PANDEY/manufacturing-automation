const crypto = require('crypto');

const DEV_FALLBACK_KEY_MATERIAL = 'sahajo-dev-cluster-key-do-not-use-in-production';
const RESERVED_SCHEMA_NAMES = new Set([
  'public',
  'control_plane',
  'information_schema',
  'pg_catalog',
  'pg_toast',
]);
const TENANT_SCHEMA_REGEX = /^t_[a-z0-9_]{4,32}$/;

/**
 * Resolves the 32-byte AES-256 encryption key from process.env.CLUSTER_ENCRYPTION_KEY.
 * Fails closed in production if missing or invalid.
 */
const resolveEncryptionKey = () => {
  const raw = process.env.CLUSTER_ENCRYPTION_KEY ? String(process.env.CLUSTER_ENCRYPTION_KEY).trim() : '';

  if (!raw) {
    if (process.env.NODE_ENV === 'production') {
      throw new Error('FATAL: CLUSTER_ENCRYPTION_KEY must be configured in production.');
    }
    return crypto.createHash('sha256').update(DEV_FALLBACK_KEY_MATERIAL).digest();
  }

  // Accept 64-char hex or 32-byte base64
  if (/^[0-9a-f]{64}$/i.test(raw)) {
    return Buffer.from(raw, 'hex');
  }

  const b64Buf = Buffer.from(raw, 'base64');
  if (b64Buf.length === 32) {
    return b64Buf;
  }

  throw new Error('Invalid CLUSTER_ENCRYPTION_KEY: expected 64-char hex or 32-byte base64 key.');
};

/**
 * Encrypts a sensitive string (e.g. dedicated_db_url) with AES-256-GCM.
 * Returns format: v1:<ivHex>:<authTagHex>:<cipherHex>
 */
const encryptSecret = (plainText) => {
  if (typeof plainText !== 'string' || plainText.length === 0) {
    throw new TypeError('encryptSecret requires a non-empty string.');
  }

  const key = resolveEncryptionKey();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(plainText, 'utf8'), cipher.final()]);
  const authTag = cipher.getAuthTag();

  return `v1:${iv.toString('hex')}:${authTag.toString('hex')}:${encrypted.toString('hex')}`;
};

/**
 * Decrypts a v1 AES-256-GCM secret and throws on invalid format or tampered ciphertext.
 */
const decryptSecret = (cipherText) => {
  if (typeof cipherText !== 'string' || !cipherText.startsWith('v1:')) {
    throw new Error('Invalid encrypted secret format.');
  }

  const parts = cipherText.split(':');
  if (parts.length !== 4) {
    throw new Error('Malformed encrypted secret payload.');
  }

  const [, ivHex, tagHex, dataHex] = parts;
  if (!/^[0-9a-f]{24}$/i.test(ivHex) || !/^[0-9a-f]{32}$/i.test(tagHex) || !/^[0-9a-f]+$/i.test(dataHex)) {
    throw new Error('Corrupted encrypted secret components.');
  }

  const key = resolveEncryptionKey();
  const iv = Buffer.from(ivHex, 'hex');
  const authTag = Buffer.from(tagHex, 'hex');
  const encrypted = Buffer.from(dataHex, 'hex');

  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]);
  return decrypted.toString('utf8');
};

/**
 * Strips encrypted database connection credentials from tenant records before API serialization.
 */
const sanitizeTenantForResponse = (tenant) => {
  if (!tenant || typeof tenant !== 'object') {
    return null;
  }

  const hasDedicatedDb = Boolean(tenant.dedicated_db_url);
  const sanitized = { ...tenant };
  delete sanitized.dedicated_db_url;
  sanitized.has_dedicated_db = hasDedicatedDb;
  return sanitized;
};

/**
 * Strictly validates a PostgreSQL tenant schema identifier before any SQL or client usage.
 */
const validateSchemaName = (name) => {
  if (typeof name !== 'string') {
    throw new Error('Invalid tenant schema name: expected string.');
  }

  const normalized = name;
  const lower = normalized.toLowerCase();

  if (RESERVED_SCHEMA_NAMES.has(lower) || lower.startsWith('pg_')) {
    throw new Error(`Reserved PostgreSQL schema name rejected: "${normalized}"`);
  }

  if (!TENANT_SCHEMA_REGEX.test(normalized)) {
    throw new Error(
      `Invalid tenant schema name "${normalized}". Must match /^t_[a-z0-9_]{4,32}$/.`
    );
  }

  return normalized;
};

const isValidSchemaName = (name) => {
  try {
    validateSchemaName(name);
    return true;
  } catch (_) {
    return false;
  }
};

module.exports = {
  encryptSecret,
  decryptSecret,
  sanitizeTenantForResponse,
  validateSchemaName,
  isValidSchemaName,
};
