const { tenantDb } = require('../config/db');
const { getCurrentTenantPrisma } = require('../utils/tenantContext');
const { isValidUuid, mapRecord } = require('../utils/prismaHelpers');

const VALID_ACTION_TYPES = new Set([
  'CREATE',
  'UPDATE',
  'DELETE',
  'LOGIN',
  'REVOKE',
  'PLAN_CHANGE',
  'APPROVAL',
]);

const VALID_ENTITY_TYPES = new Set([
  'invoice',
  'inventory',
  'staff',
  'subscription',
  'settings',
]);

/**
 * Reusable server-side helper to write audit log events into PostgreSQL.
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
  tx = null,
}) => {
  try {
    if (!orgId || !isValidUuid(String(orgId))) return null;

    const cleanAction = VALID_ACTION_TYPES.has(actionType) ? actionType : 'UPDATE';
    const cleanEntity = VALID_ENTITY_TYPES.has(entityType) ? entityType : 'settings';
    const client = tx || getCurrentTenantPrisma() || tenantDb;

    const created = await client.auditLog.create({
      data: {
        tenant_id: String(orgId).trim(),
        actor_member_id:
          actor.memberId && isValidUuid(String(actor.memberId)) ? String(actor.memberId).trim() : null,
        actor_name: actor.name || actor.email || 'System',
        actor_role: actor.role || 'owner',
        action_type: cleanAction,
        entity_type: cleanEntity,
        entity_id: entityId ? String(entityId) : '',
        summary: summary || `${cleanAction} on ${cleanEntity}`,
        old_data: oldData ?? undefined,
        new_data: newData ?? undefined,
        ip_address: ipAddress || '',
      },
    });

    return mapRecord(created);
  } catch (err) {
    console.warn('[AuditLog Warning]:', err.message);
    return null;
  }
};

module.exports = { logAuditEvent };
