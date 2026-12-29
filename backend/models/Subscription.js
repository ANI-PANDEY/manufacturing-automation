const mongoose = require('mongoose');

const subscriptionSchema = new mongoose.Schema(
  {
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    plan_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Plan',
      required: true,
    },
    plan_code: {
      type: String,
      enum: ['TRIAL', 'BASIC', 'STANDARD', 'CUSTOM'],
      default: 'BASIC',
    },
    subscription_status: {
      type: String,
      enum: ['TRIAL_ACTIVE', 'TRIAL_EXPIRED', 'ACTIVE', 'PAST_DUE', 'CANCELLED'],
      default: 'ACTIVE',
    },
    max_users: {
      type: Number,
      default: 2,
      min: 1,
    },
    enabled_features: {
      type: [String],
      default: [],
    },
    amount_paid: {
      type: Number,
      default: 0,
      min: 0,
    },
    start_date: {
      type: Date,
      default: Date.now,
    },
    renewal_date: {
      type: Date,
      required: true,
      index: true,
    },
    grace_period_days: {
      type: Number,
      default: 3,
      min: 0,
    },
    addon_extra_seats: {
      type: Number,
      default: 0,
      min: 0,
    },
    billing_cycle: {
      type: String,
      enum: ['monthly', 'quarterly', 'yearly'],
      default: 'monthly',
    },
    payment_status: {
      type: String,
      enum: ['paid', 'pending', 'overdue'],
      default: 'paid',
    },
    payment_mode: {
      type: String,
      enum: ['UPI', 'Bank Transfer', 'Cash', 'Card', 'Other'],
      default: 'UPI',
    },
    transaction_ref: {
      type: String,
      trim: true,
      default: '',
    },
    notes: {
      type: String,
      trim: true,
      default: '',
    },
  },
  {
    timestamps: true,
  }
);

subscriptionSchema.index({ tenant_id: 1, renewal_date: -1 });

module.exports = mongoose.model('Subscription', subscriptionSchema);
