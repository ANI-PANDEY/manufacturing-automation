const mongoose = require('mongoose');

const adminAuditLogSchema = new mongoose.Schema(
  {
    admin_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      required: false,
    },
    admin_email: {
      type: String,
      default: '',
    },
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: false,
      index: true,
    },
    action: {
      type: String,
      enum: ['TENANT_CREATED', 'TENANT_UPDATED', 'PLAN_CHANGED', 'RENEWAL_EXTENDED', 'STATUS_CHANGED', 'IMPERSONATED', 'TENANT_DELETED'],
      required: true,
    },
    details: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  {
    timestamps: false,
  }
);

module.exports = mongoose.model('AdminAuditLog', adminAuditLogSchema);
