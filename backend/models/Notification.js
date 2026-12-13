const mongoose = require('mongoose');

const notificationSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    recipient_member_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    category: {
      type: String,
      enum: ['billing', 'team', 'inventory', 'approval', 'system'],
      default: 'system',
    },
    priority: {
      type: String,
      enum: ['low', 'medium', 'high'],
      default: 'medium',
    },
    title: { type: String, required: true },
    message: { type: String, required: true },
    action_url: { type: String, default: '/dashboard' },
    is_read: { type: Boolean, default: false, index: true },
    created_at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

module.exports = mongoose.model('Notification', notificationSchema);
