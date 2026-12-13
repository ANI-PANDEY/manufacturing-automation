const mongoose = require('mongoose');

const approvalRequestSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    requested_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    requested_by_name: { type: String, default: 'Staff' },
    action_type: { type: String, required: true },
    entity_type: { type: String, required: true },
    entity_id: { type: String, default: '' },
    payload: { type: mongoose.Schema.Types.Mixed, default: {} },
    status: {
      type: String,
      enum: ['pending', 'approved', 'rejected'],
      default: 'pending',
      index: true,
    },
    reviewed_by: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'OrgMember',
      default: null,
    },
    reviewed_by_name: { type: String, default: '' },
    reviewed_at: { type: Date, default: null },
    created_at: { type: Date, default: Date.now },
  },
  { timestamps: false }
);

module.exports = mongoose.model('ApprovalRequest', approvalRequestSchema);
