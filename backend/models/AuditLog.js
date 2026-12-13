const mongoose = require('mongoose');

const auditLogSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    actor_member_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    actor_name: { type: String, required: true },
    actor_role: { type: String, required: true },
    action_type: {
      type: String,
      enum: ['CREATE', 'UPDATE', 'DELETE', 'LOGIN', 'REVOKE', 'PLAN_CHANGE', 'APPROVAL'],
      required: true,
    },
    entity_type: {
      type: String,
      enum: ['invoice', 'inventory', 'staff', 'subscription', 'settings'],
      required: true,
    },
    entity_id: { type: String, default: '' },
    summary: { type: String, required: true },
    old_data: { type: mongoose.Schema.Types.Mixed, default: null },
    new_data: { type: mongoose.Schema.Types.Mixed, default: null },
    ip_address: { type: String, default: '' },
    created_at: { type: Date, default: Date.now, index: true },
  },
  { timestamps: false }
);

// Enforce immutability at ORM level
const blockMutation = function (next) {
  next(new Error('Audit logs are immutable and cannot be modified or deleted.'));
};
auditLogSchema.pre('updateOne', blockMutation);
auditLogSchema.pre('findOneAndUpdate', blockMutation);
auditLogSchema.pre('deleteOne', blockMutation);
auditLogSchema.pre('deleteMany', blockMutation);

module.exports = mongoose.model('AuditLog', auditLogSchema);
