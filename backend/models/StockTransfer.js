const mongoose = require('mongoose');

const stockTransferSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    itemType: { type: String, enum: ['product', 'raw_material'], required: true },
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true },
    itemName: { type: String, required: true, trim: true },
    unit: { type: String, default: 'Units', trim: true },
    fromWarehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
    fromWarehouseName: { type: String, default: '' },
    toWarehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true },
    toWarehouseName: { type: String, default: '' },
    quantity: { type: Number, required: true, min: 0.001 },
    notes: { type: String, trim: true, default: '' },
    transferDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

stockTransferSchema.index({ tenant_id: 1, transferDate: -1 });

module.exports = mongoose.model('StockTransfer', stockTransferSchema);
