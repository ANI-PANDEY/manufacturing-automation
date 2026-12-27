const mongoose = require('mongoose');

const tenantSchema = new mongoose.Schema(
  {
    company_name: {
      type: String,
      required: [true, 'Company name is required'],
      trim: true,
    },
    owner_name: {
      type: String,
      required: [true, 'Owner name is required'],
      trim: true,
    },
    email: {
      type: String,
      required: [true, 'Email is required'],
      lowercase: true,
      trim: true,
    },
    phone: {
      type: String,
      required: [true, 'Phone is required'],
      trim: true,
    },
    gst_number: {
      type: String,
      trim: true,
      default: '',
    },
    legal_name: {
      type: String,
      trim: true,
      default: '',
    },
    pan: {
      type: String,
      trim: true,
      default: '',
    },
    address: {
      type: String,
      trim: true,
      default: '',
    },
    state_code: {
      type: String,
      trim: true,
      default: '27',
    },
    city_state: {
      type: String,
      trim: true,
      default: '',
    },
    status: {
      type: String,
      enum: ['trial', 'active', 'expiring_soon', 'expired', 'suspended'],
      default: 'trial',
    },
    require_approval_for_all_payments: {
      type: Boolean,
      default: false,
    },
    payment_approval_threshold: {
      type: Number,
      default: 50000,
      min: 0,
    },
    large_dispatch_threshold: {
      type: Number,
      default: 100000,
      min: 0,
    },
    large_dispatch_qty_threshold: {
      type: Number,
      default: 500,
      min: 0,
    },
    created_at: {
      type: Date,
      default: Date.now,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

tenantSchema.index({ status: 1 });
tenantSchema.index({ email: 1 });

module.exports = mongoose.model('Tenant', tenantSchema);
