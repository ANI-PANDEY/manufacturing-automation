const mongoose = require('mongoose');

const cartonPresetSchema = new mongoose.Schema(
  {
    user: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    tenant_id: { type: mongoose.Schema.Types.ObjectId, ref: 'Tenant', index: true, default: null },
    name: { type: String, required: [true, 'Carton name is required'], trim: true },
    lengthCm: { type: Number, required: true, min: 1 },
    widthCm: { type: Number, required: true, min: 1 },
    heightCm: { type: Number, required: true, min: 1 },
    maxWeightKg: { type: Number, required: true, min: 0.1 },
    tareWeightKg: { type: Number, default: 0.4, min: 0 },
  },
  { timestamps: true }
);

cartonPresetSchema.index({ tenant_id: 1, name: 1 });

module.exports = mongoose.model('CartonPreset', cartonPresetSchema);
