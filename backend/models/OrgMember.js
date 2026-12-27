const mongoose = require('mongoose');

const orgMemberSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    full_name: {
      type: String,
      required: [true, 'Full name is required'],
      trim: true,
    },
    email: {
      type: String,
      lowercase: true,
      trim: true,
      default: '',
    },
    phone: {
      type: String,
      trim: true,
      default: '',
    },
    role: {
      type: String,
      enum: ['owner', 'admin', 'manager', 'cashier', 'dispatcher', 'warehouse', 'staff'],
      default: 'staff',
    },
    designation: {
      type: String,
      trim: true,
      default: '',
    },
    custom_permissions: {
      can_create_bill: { type: Boolean, default: true },
      can_edit_bill: { type: Boolean, default: false },
      can_delete_bill: { type: Boolean, default: false },
      can_edit_stock: { type: Boolean, default: true },
      can_receive_payment: { type: Boolean, default: false },
      can_view_reports: { type: Boolean, default: false },
      can_manage_shipments: { type: Boolean, default: false },
      can_manage_staff: { type: Boolean, default: false },
      can_manage_billing: { type: Boolean, default: false },
    },
    quick_pin_hash: {
      type: String,
      default: '',
    },
    is_active: {
      type: Boolean,
      default: true,
    },
    last_login_at: {
      type: Date,
      default: null,
    },
  },
  { timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' } }
);

orgMemberSchema.index({ tenant_id: 1, is_active: 1 });

module.exports = mongoose.model('OrgMember', orgMemberSchema);
