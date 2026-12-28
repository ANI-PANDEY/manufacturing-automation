const mongoose = require('mongoose');

const qualityCheckSchema = new mongoose.Schema(
  {
    user: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      index: true,
    },
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      index: true,
      default: null,
    },
    qc_type: {
      type: String,
      enum: ['PRE_DISPATCH', 'RETURN'],
      required: true,
      index: true,
    },
    dispatch_order_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
      index: true,
    },
    order_number: {
      type: String,
      trim: true,
      default: '',
    },
    branch_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
      index: true,
    },
    branch_name: {
      type: String,
      trim: true,
      default: '',
    },
    product_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Product',
      default: null,
      index: true,
    },
    product_name: {
      type: String,
      trim: true,
      default: '',
    },
    unit: {
      type: String,
      trim: true,
      default: 'Units',
    },
    total_qty: {
      type: Number,
      default: 0,
      min: 0,
    },
    good_qty: {
      type: Number,
      default: 0,
      min: 0,
    },
    wasted_qty: {
      type: Number,
      default: 0,
      min: 0,
    },
    status: {
      type: String,
      enum: ['PENDING', 'PASSED', 'PARTIAL', 'FAILED'],
      default: 'PENDING',
      index: true,
    },
    waste_reason: {
      type: String,
      enum: ['TRANSIT_DAMAGE', 'EXPIRED', 'CUSTOMER_DAMAGE', 'PACKAGING_DEFECT', 'OTHER', ''],
      default: '',
    },
    checklist_json: {
      quantity_verified: { type: Boolean, default: false },
      packaging_ok: { type: Boolean, default: false },
      expiry_ok: { type: Boolean, default: false },
    },
    qc_certificate_number: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    proof_photo_url: {
      type: String,
      trim: true,
      default: '',
    },
    checked_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    checked_by_name: {
      type: String,
      trim: true,
      default: '',
    },
    inspected_at: {
      type: Date,
      default: null,
    },
  },
  {
    timestamps: { createdAt: 'created_at', updatedAt: 'updated_at' },
  }
);

qualityCheckSchema.index({ tenant_id: 1, qc_type: 1, status: 1, created_at: -1 });
qualityCheckSchema.index({ tenant_id: 1, branch_id: 1, created_at: -1 });

module.exports = mongoose.model('QualityCheck', qualityCheckSchema);
