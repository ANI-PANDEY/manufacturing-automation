const mongoose = require('mongoose');

const warehouseStockSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    warehouse_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', required: true, index: true },
    itemType: { type: String, enum: ['product', 'raw_material'], required: true },
    itemId: { type: mongoose.Schema.Types.ObjectId, required: true, index: true },
    quantity: { type: Number, default: 0, min: 0 },
    available_stock: { type: Number, default: 0, min: 0 },
    damaged_stock: { type: Number, default: 0, min: 0 },
  },
  { timestamps: true }
);

warehouseStockSchema.index({ tenant_id: 1, warehouse_id: 1, itemType: 1, itemId: 1 }, { unique: true });

module.exports = mongoose.model('WarehouseStock', warehouseStockSchema);
