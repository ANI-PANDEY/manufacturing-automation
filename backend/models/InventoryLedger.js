const mongoose = require('mongoose');

const inventoryLedgerSchema = new mongoose.Schema(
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
    change_type: {
      type: String,
      enum: ['PRE_DISPATCH_QC', 'RETURN_GOOD', 'RETURN_WASTE'],
      required: true,
      index: true,
    },
    bucket: {
      type: String,
      enum: ['available_stock', 'damaged_stock', 'none'],
      default: 'available_stock',
    },
    quantity_delta: {
      type: Number,
      required: true,
    },
    reference_id: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    performed_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    performed_by_name: {
      type: String,
      trim: true,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
    timestamp: {
      type: Date,
      default: Date.now,
      index: true,
    },
  },
  { timestamps: false }
);

inventoryLedgerSchema.index({ tenant_id: 1, branch_id: 1, timestamp: -1 });

module.exports = mongoose.model('InventoryLedger', inventoryLedgerSchema);
