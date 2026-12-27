const mongoose = require('mongoose');

const allocationSchema = new mongoose.Schema({
  order: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Order',
    required: true,
  },
  orderNumber: {
    type: String,
    required: true,
  },
  amountAllocated: {
    type: Number,
    required: true,
    min: 0,
  },
});

const paymentTransactionSchema = new mongoose.Schema(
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
    receiptNumber: {
      type: String,
      required: true,
      trim: true,
      uppercase: true,
    },
    party: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Party',
      required: true,
    },
    // Value Date (Date customer paid / bank credit date)
    paymentDate: {
      type: Date,
      required: true,
      default: Date.now,
    },
    // System Entry Date (System timestamp)
    entryDate: {
      type: Date,
      default: Date.now,
    },
    amountPaid: {
      type: Number,
      required: [true, 'Payment amount is required'],
      min: [0.01, 'Payment amount must be greater than 0'],
    },
    paymentMode: {
      type: String,
      enum: ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI'],
      default: 'BANK_TRANSFER',
    },
    referenceNo: {
      type: String,
      trim: true,
      default: '',
    },
    proof_attachment_url: {
      type: String,
      trim: true,
      default: '',
      immutable: (doc) => Boolean(doc.proof_attachment_url),
    },
    allocationType: {
      type: String,
      enum: ['SPECIFIC_ORDER', 'FIFO'],
      default: 'FIFO',
    },
    allocations: [allocationSchema],
    approvalStatus: {
      type: String,
      enum: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'COMPLETED'],
      default: 'COMPLETED',
      index: true,
    },
    pendingTargetOrderId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Order',
      default: null,
    },
    requestedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    requestedByRole: {
      type: String,
      default: '',
    },
    approvedByUserId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    approvedAt: {
      type: Date,
      default: null,
    },
    rejectionReason: {
      type: String,
      trim: true,
      default: '',
    },
    selfApproved: {
      type: Boolean,
      default: false,
    },
    notes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

paymentTransactionSchema.index({ user: 1, receiptNumber: 1 });
paymentTransactionSchema.index({ user: 1, party: 1 });
paymentTransactionSchema.index({ user: 1, paymentDate: -1 });
paymentTransactionSchema.index(
  { tenant_id: 1, referenceNo: 1 },
  {
    unique: true,
    partialFilterExpression: {
      referenceNo: { $type: 'string', $gt: '' },
      approvalStatus: { $in: ['PENDING_APPROVAL', 'APPROVED', 'COMPLETED'] },
    },
  }
);

module.exports = mongoose.model('PaymentTransaction', paymentTransactionSchema);
