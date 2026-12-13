const mongoose = require('mongoose');
const AuditLog = require('../models/AuditLog');
const store = require('../utils/inMemoryStore');

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;

/**
 * Reusable server-side helper to write tamper-proof audit log events.
 */
const logAuditEvent = async ({
  orgId,
  actor = {},
  actionType,
  entityType,
  entityId = '',
  summary,
  oldData = null,
  newData = null,
  ipAddress = '',
}) => {
  try {
    if (!orgId) return null;
    const entry = {
      tenant_id: mongoose.Types.ObjectId.isValid(orgId) ? new mongoose.Types.ObjectId(orgId) : orgId,
      actor_member_id:
        actor.memberId && mongoose.Types.ObjectId.isValid(actor.memberId) ? actor.memberId : null,
      actor_name: actor.name || actor.email || 'System',
      actor_role: actor.role || 'owner',
      action_type: actionType,
      entity_type: entityType,
      entity_id: entityId ? String(entityId) : '',
      summary: summary || `${actionType} on ${entityType}`,
      old_data: oldData,
      new_data: newData,
      ip_address: ipAddress,
      created_at: new Date(),
    };

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      return await AuditLog.create(entry);
    } else {
      store.auditLogs = store.auditLogs || [];
      const memEntry = { _id: `alog_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ...entry, tenant_id: String(orgId) };
      store.auditLogs.unshift(memEntry);
      return memEntry;
    }
  } catch (err) {
    console.warn('[AuditLog Warning]:', err.message);
    return null;
  }
};

module.exports = { logAuditEvent };
