const mongoose = require('mongoose');

const orderItemSchema = new mongoose.Schema({
  product: {
    type: mongoose.Schema.Types.ObjectId,
    ref: 'Product',
    required: false,
  },
  productName: {
    type: String,
    required: true,
  },
  bags: {
    type: Number,
    default: 0,
  },
  qtyPerBag: {
    type: Number,
    default: 0,
  },
  quantity: {
    type: Number,
    required: true,
    min: [0.0001, 'Quantity must be greater than 0'],
  },
  unitPrice: {
    type: Number,
    required: true,
    min: 0,
  },
  unit: {
    type: String,
    default: 'Pieces',
    trim: true,
  },
  subtotal: {
    type: Number,
    required: true,
  },
});

const orderSchema = new mongoose.Schema(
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
    orderNumber: {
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
    orderDate: {
      type: Date,
      default: Date.now,
      required: true,
    },
    items: [orderItemSchema],
    subtotalAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    taxRate: {
      type: Number,
      default: 18, // 18% GST default
    },
    taxAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    totalAmount: {
      type: Number,
      required: true,
      default: 0,
    },
    paidAmount: {
      type: Number,
      default: 0,
      min: 0,
    },
    balanceDue: {
      type: Number,
      required: true,
      min: 0,
    },
    paymentStatus: {
      type: String,
      enum: ['UNPAID', 'PARTIAL', 'PAID'],
      default: 'UNPAID',
    },
    approvalStatus: {
      type: String,
      enum: ['DRAFT', 'PENDING_APPROVAL', 'APPROVED', 'REJECTED', 'DISPATCHED'],
      default: 'DISPATCHED',
      index: true,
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
    revision_number: {
      type: Number,
      default: 1,
      min: 1,
    },
    updated_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    dispatchBranch: {
      type: String,
      trim: true,
      default: 'Main Plant',
    },
    dispatchBranchId: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'Warehouse',
      default: null,
    },
    requires_qc: {
      type: Boolean,
      default: false,
      index: true,
    },
    pre_dispatch_qc_status: {
      type: String,
      enum: ['NOT_REQUIRED', 'PENDING', 'PASSED', 'FAILED'],
      default: 'NOT_REQUIRED',
      index: true,
    },
    qc_certificate_number: {
      type: String,
      trim: true,
      default: '',
      index: true,
    },
    qc_passed_at: {
      type: Date,
      default: null,
    },
    qc_passed_by_user_id: {
      type: mongoose.Schema.Types.ObjectId,
      ref: 'User',
      default: null,
    },
    pre_dispatch_qc_by: {
      type: String,
      trim: true,
      default: '',
    },
    pre_dispatch_qc_at: {
      type: Date,
      default: null,
    },
    pre_dispatch_qc_notes: {
      type: String,
      trim: true,
      default: '',
    },
    dispatched_status: {
      type: String,
      enum: ['READY', 'DISPATCHED'],
      default: 'READY',
    },
    gate_pass_at: {
      type: Date,
      default: null,
    },
    qc_override_by: {
      type: String,
      trim: true,
      default: '',
    },
    qc_override_at: {
      type: Date,
      default: null,
    },
    dispatchNotes: {
      type: String,
      trim: true,
    },
  },
  {
    timestamps: true,
  }
);

orderSchema.index({ user: 1, orderNumber: 1 });
orderSchema.index({ user: 1, party: 1 });
orderSchema.index({ user: 1, paymentStatus: 1 });
orderSchema.index({ user: 1, orderDate: -1 });
orderSchema.index({ tenant_id: 1, 'items.product': 1, createdAt: -1 });
orderSchema.index({ tenant_id: 1, party: 1, 'items.product': 1, createdAt: -1 });

module.exports = mongoose.model('Order', orderSchema);
