const mongoose = require('mongoose');

const warehouseSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    name: { type: String, required: [true, 'Warehouse / Branch name is required'], trim: true },
    code: { type: String, trim: true, uppercase: true, default: '' },
    city: { type: String, trim: true, default: '' },
    address: { type: String, trim: true, default: '' },
    isDefault: { type: Boolean, default: false },
    isActive: { type: Boolean, default: true },
  },
  { timestamps: true }
);

warehouseSchema.index({ tenant_id: 1, name: 1 });

module.exports = mongoose.model('Warehouse', warehouseSchema);
