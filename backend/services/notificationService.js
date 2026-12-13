const mongoose = require('mongoose');
const Notification = require('../models/Notification');
const store = require('../utils/inMemoryStore');

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;

/**
 * Reusable helper to create real-time in-app notifications for an organization.
 */
const createNotification = async ({
  orgId,
  recipientMemberId = null,
  category = 'system',
  priority = 'medium',
  title,
  message,
  actionUrl = '/dashboard',
}) => {
  try {
    if (!orgId) return null;
    const entry = {
      tenant_id: mongoose.Types.ObjectId.isValid(orgId) ? new mongoose.Types.ObjectId(orgId) : orgId,
      recipient_member_id:
        recipientMemberId && mongoose.Types.ObjectId.isValid(recipientMemberId) ? recipientMemberId : null,
      category,
      priority,
      title,
      message,
      action_url: actionUrl,
      is_read: false,
      created_at: new Date(),
    };

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      return await Notification.create(entry);
    } else {
      store.notifications = store.notifications || [];
      const memEntry = { _id: `notif_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`, ...entry, tenant_id: String(orgId) };
      store.notifications.unshift(memEntry);
      return memEntry;
    }
  } catch (err) {
    console.warn('[Notification Warning]:', err.message);
    return null;
  }
};

module.exports = { createNotification };
