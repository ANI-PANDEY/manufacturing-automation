const mongoose = require('mongoose');

const approvalRequestSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    entity_type: {
      type: String,
      enum: ['PAYMENT', 'DISPATCH_ORDER', 'invoice', 'inventory'],
      required: true,
      index: true,
    },
    entity_id: {
      type: String,
      required: true,
      index: true,
    },
    action_type: {
      type: String,
      default: 'APPROVAL',
    },
    requested_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    requested_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    requested_by_name: {
      type: String,
      default: 'Staff',
    },
    requested_by_role: {
      type: String,
      default: 'staff',
    },
    amount_or_value: {
      type: Number,
      default: 0,
    },
    summary: {
      type: String,
      default: '',
    },
    payload: {
      type: mongoose.Schema.Types.Mixed,
      default: {},
    },
    status: {
      type: String,
      enum: ['PENDING', 'APPROVED', 'REJECTED', 'pending', 'approved', 'rejected'],
      default: 'PENDING',
      index: true,
    },
    reviewed_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    reviewed_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    reviewed_by_name: {
      type: String,
      default: '',
    },
    rejection_reason: {
      type: String,
      trim: true,
      default: null,
    },
    reviewed_at: {
      type: Date,
      default: null,
    },
    created_at: {
      type: Date,
      default: Date.now,
    },
  },
  { timestamps: false }
);

approvalRequestSchema.index({ tenant_id: 1, status: 1, created_at: -1 });

module.exports = mongoose.model('ApprovalRequest', approvalRequestSchema);
