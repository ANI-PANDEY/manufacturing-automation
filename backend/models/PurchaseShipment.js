const mongoose = require('mongoose');

const purchaseShipmentSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    poNumber: { type: String, required: [true, 'PO # is required'], trim: true, uppercase: true },
    trackingId: { type: String, trim: true, default: 'NO_TRACKING' },
    courier: { type: String, trim: true, default: 'Direct / Transport' },
    vendorId: { type: mongoose.Schema.Types.ObjectId, ref: 'Party', default: null },
    vendorName: { type: String, required: [true, 'Vendor name is required'], trim: true },
    warehouseId: { type: mongoose.Schema.Types.ObjectId, ref: 'Warehouse', default: null },
    warehouseName: { type: String, trim: true, default: 'Main Plant' },
    shipmentStatus: {
      type: String,
      enum: ['In Transit', 'Receiving', 'Received'],
      default: 'In Transit',
    },
    poFulfillment: {
      type: String,
      enum: ['Pending', 'Partial', 'Received'],
      default: 'Pending',
    },
    shippedDate: { type: Date, default: Date.now },
    receivedDate: { type: Date, default: null },
    notes: { type: String, trim: true, default: '' },
  },
  { timestamps: true }
);

purchaseShipmentSchema.index({ tenant_id: 1, shippedDate: -1 });

module.exports = mongoose.model('PurchaseShipment', purchaseShipmentSchema);
