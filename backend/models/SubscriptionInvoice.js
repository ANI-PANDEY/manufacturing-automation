const mongoose = require('mongoose');

const subscriptionInvoiceSchema = new mongoose.Schema(
  {
    invoice_number: {
      type: String,
      required: true,
      unique: true,
    },
    tenant_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Tenant',
      required: true,
      index: true,
    },
    subscription_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Subscription',
      default: null,
    },
    plan_name: {
      type: String,
      required: true,
    },
    billing_cycle: {
      type: String,
      enum: ['monthly', 'quarterly', 'yearly'],
      default: 'monthly',
    },
    subtotal: { type: Number, required: true, default: 0 },
    cgst_amount: { type: Number, default: 0 },
    sgst_amount: { type: Number, default: 0 },
    igst_amount: { type: Number, default: 0 },
    total_amount: { type: Number, required: true, default: 0 },
    gstin_customer: { type: String, default: '' },
    state_code: { type: String, default: '27' },
    sac_code: { type: String, default: '998314' },
    payment_status: {
      type: String,
      enum: ['paid', 'pending', 'failed'],
      default: 'paid',
    },
    payment_mode: { type: String, default: 'UPI' },
    payment_ref: { type: String, default: '' },
    issued_at: { type: Date, default: Date.now },
  },
  { timestamps: true }
);

module.exports = mongoose.model('SubscriptionInvoice', subscriptionInvoiceSchema);
