const { tenantDb } = require('../config/db');
const { getCurrentTenantPrisma } = require('../utils/tenantContext');
const { isValidUuid, mapRecord } = require('../utils/prismaHelpers');

const VALID_CATEGORIES = new Set(['billing', 'team', 'inventory', 'approval', 'system']);
const VALID_PRIORITIES = new Set(['low', 'medium', 'high']);

/**
 * Reusable helper to create real-time in-app notifications in PostgreSQL.
 */
const createNotification = async ({
  orgId,
  recipientMemberId = null,
  category = 'system',
  priority = 'medium',
  title,
  message,
  actionUrl = '/dashboard',
  tx = null,
}) => {
  try {
    if (!orgId || !isValidUuid(String(orgId))) return null;

    const cleanCategory = VALID_CATEGORIES.has(category) ? category : 'system';
    const cleanPriority = VALID_PRIORITIES.has(priority) ? priority : 'medium';
    const client = tx || getCurrentTenantPrisma() || tenantDb;

    const created = await client.notification.create({
      data: {
        tenant_id: String(orgId).trim(),
        recipient_member_id:
          recipientMemberId && isValidUuid(String(recipientMemberId))
            ? String(recipientMemberId).trim()
            : null,
        category: cleanCategory,
        priority: cleanPriority,
        title: title || 'System Notification',
        message: message || '',
        action_url: actionUrl || '/dashboard',
        is_read: false,
      },
    });

    return mapRecord(created);
  } catch (err) {
    console.warn('[Notification Warning]:', err.message);
    return null;
  }
};

module.exports = { createNotification };
