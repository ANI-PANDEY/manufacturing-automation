const mongoose = require('mongoose');

const damagedRecordSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    itemType: { type: String, enum: ['product', 'raw_material'], default: 'product' },
    itemId: { type: mongoose.Schema.Types.ObjectId, default: null },
    itemName: { type: String, required: [true, 'Item name is required'], trim: true },
    sku: { type: String, trim: true, default: '' },
    warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
    warehouseName: { type: String, trim: true, default: 'Main Plant' },
    quantity: { type: Number, required: true, min: 0.001 },
    unit: { type: String, trim: true, default: 'Units' },
    reason: {
      type: String,
      enum: ['Transit Damage', 'Manufacturing Defect', 'Moisture / Spoilage', 'Expired', 'Handling Loss', 'Other'],
      default: 'Transit Damage',
    },
    estimatedLoss: { type: Number, default: 0, min: 0 },
    deductedFromStock: { type: Boolean, default: true },
    notes: { type: String, trim: true, default: '' },
    reportedDate: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

damagedRecordSchema.index({ tenant_id: 1, reportedDate: -1 });

module.exports = mongoose.model('DamagedRecord', damagedRecordSchema);
