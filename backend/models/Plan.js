const mongoose = require('mongoose');

const planSchema = new mongoose.Schema(
  {
    name: {
      type: String,
      required: [true, 'Plan name is required'],
      unique: true,
      trim: true,
    },
    plan_code: {
      type: String,
      enum: ['TRIAL', 'BASIC', 'STANDARD', 'CUSTOM'],
      default: 'BASIC',
      index: true,
    },
    price: {
      type: Number,
      required: [true, 'Plan price (INR) is required'],
      min: 0,
    },
    is_custom_pricing: {
      type: Boolean,
      default: false,
    },
    is_popular: {
      type: Boolean,
      default: false,
    },
    duration_days: {
      type: Number,
      default: 30,
      min: 1,
    },
    billing_cycle: {
      type: String,
      enum: ['monthly', 'quarterly', 'yearly'],
      default: 'monthly',
    },
    max_users: {
      type: Number,
      default: 5,
      min: 1,
    },
    enabled_features: {
      type: [String],
      default: [],
    },
    features: {
      type: [String],
      default: [],
    },
    is_active: {
      type: Boolean,
      default: true,
    },
  },
  {
    timestamps: true,
  }
);

module.exports = mongoose.model('Plan', planSchema);
