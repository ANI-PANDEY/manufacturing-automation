const mongoose = require('mongoose');
const ApprovalRequest = require('../models/ApprovalRequest');
const PaymentTransaction = require('../models/PaymentTransaction');
const Order = require('../models/Order');
const Party = require('../models/Party');
const Tenant = require('../models/Tenant');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const PaymentProof = require('../models/PaymentProof');
const { loadTenantThresholds, DEFAULT_THRESHOLDS } = require('../middleware/approvalMiddleware');
const {
  ALLOWED_MIME_TYPES,
  MAX_PROOF_BYTES,
  signProofUrl,
  verifyProofSignature,
} = require('../utils/paymentProofUtils');
const {
  executePaymentReconciliation,
  executeOrderDispatchEffects,
} = require('../services/approvalExecutionService');

const isDbConnected = () => mongoose.connection && mongoose.connection.readyState === 1;

/**
 * GET /api/approvals/pending (or /api/approvals)
 */
exports.getApprovals = async (req, res) => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId || !isDbConnected() || !mongoose.Types.ObjectId.isValid(tenantId)) {
      return res.json({ success: true, approvals: [], pendingCount: 0 });
    }

    const { status = 'PENDING', entity_type = 'ALL' } = req.query;
    const filter = { tenant_id: tenantId };

    if (status && status.toUpperCase() !== 'ALL') {
      const upper = status.toUpperCase();
      filter.status = { $in: [upper, upper.toLowerCase()] };
    }
    if (entity_type && entity_type.toUpperCase() !== 'ALL') {
      filter.entity_type = entity_type.toUpperCase();
    }

    const [approvals, pendingCount] = await Promise.all([
      ApprovalRequest.find(filter).sort({ created_at: -1 }).limit(100).lean(),
      ApprovalRequest.countDocuments({
        tenant_id: tenantId,
        status: { $in: ['PENDING', 'pending'] },
      }),
    ]);

    const enrichedApprovals = approvals.map((app) => {
      if (app.payload?.proof_attachment_url) {
        return {
          ...app,
          payload: {
            ...app.payload,
            signed_proof_url: signProofUrl(app.payload.proof_attachment_url, tenantId),
          },
        };
      }
      return app;
    });

    return res.json({ success: true, approvals: enrichedApprovals, pendingCount });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/approvals/settings
 */
exports.getApprovalSettings = async (req, res) => {
  try {
    const settings = await loadTenantThresholds(req.tenantId);
    return res.json({ success: true, settings });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * PUT /api/approvals/settings (Owner/Admin only)
 */
exports.updateApprovalSettings = async (req, res) => {
  try {
    const tenantId = req.tenantId;
    if (!tenantId || !isDbConnected() || !mongoose.Types.ObjectId.isValid(tenantId)) {
      return res.json({ success: true, settings: { ...DEFAULT_THRESHOLDS, ...req.body } });
    }

    const {
      require_approval_for_all_payments,
      payment_approval_threshold,
      large_dispatch_threshold,
      large_dispatch_qty_threshold,
    } = req.body;

    const update = {};
    if (require_approval_for_all_payments !== undefined) {
      update.require_approval_for_all_payments = Boolean(require_approval_for_all_payments);
    }
    if (payment_approval_threshold !== undefined) {
      update.payment_approval_threshold = Math.max(0, Number(payment_approval_threshold) || 0);
    }
    if (large_dispatch_threshold !== undefined) {
      update.large_dispatch_threshold = Math.max(0, Number(large_dispatch_threshold) || 0);
    }
    if (large_dispatch_qty_threshold !== undefined) {
      update.large_dispatch_qty_threshold = Math.max(0, Number(large_dispatch_qty_threshold) || 0);
    }

    const tenant = await Tenant.findByIdAndUpdate(tenantId, { $set: update }, { new: true }).lean();
    if (!tenant) return res.status(404).json({ success: false, message: 'Organization not found.' });

    return res.json({
      success: true,
      message: 'Approval thresholds updated.',
      settings: {
        require_approval_for_all_payments: Boolean(tenant.require_approval_for_all_payments),
        payment_approval_threshold: Number(tenant.payment_approval_threshold ?? 0),
        large_dispatch_threshold: Number(tenant.large_dispatch_threshold ?? 100000),
        large_dispatch_qty_threshold: Number(tenant.large_dispatch_qty_threshold ?? 500),
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/approvals/:id/approve (Owner/Admin only, executed inside DB transaction)
 */
exports.approveRequest = async (req, res) => {
  if (!isDbConnected()) {
    return res.status(503).json({ success: false, message: 'Database connection required for transactional approval.' });
  }

  let session = null;
  try {
    session = await mongoose.startSession();
    session.startTransaction();
  } catch (sErr) {
    session = null;
  }

  try {
    const approval = await ApprovalRequest.findOne({
      _id: req.params.id,
      tenant_id: req.tenantId,
    }).session(session || null);

    if (!approval) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(404).json({ success: false, message: 'Approval request not found.' });
    }

    if (String(approval.status).toUpperCase() !== 'PENDING') {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(400).json({ success: false, message: `Request is already ${approval.status}.` });
    }

    const userFilter = req.userFilter || {};
    const reviewerId = mongoose.Types.ObjectId.isValid(req.userId) ? new mongoose.Types.ObjectId(req.userId) : null;

    if (approval.entity_type === 'PAYMENT') {
      const paymentDoc = await PaymentTransaction.findOne({
        _id: approval.entity_id,
        ...userFilter,
      }).session(session || null);

      if (!paymentDoc) {
        throw new Error('Linked payment record not found.');
      }

      const party = await Party.findOne({ _id: paymentDoc.party, ...userFilter }).session(session || null);
      if (!party) {
        throw new Error('Linked party not found.');
      }

      await executePaymentReconciliation({
        paymentDoc,
        party,
        allocationType: paymentDoc.allocationType || 'FIFO',
        targetOrderId: paymentDoc.pendingTargetOrderId || null,
        userFilter,
        userId: paymentDoc.user || reviewerId,
        session,
      });

      paymentDoc.approvalStatus = 'COMPLETED';
      paymentDoc.approvedByUserId = reviewerId;
      paymentDoc.approvedAt = new Date();
      await paymentDoc.save({ session: session || null });
    } else if (approval.entity_type === 'DISPATCH_ORDER') {
      const orderDoc = await Order.findOne({
        _id: approval.entity_id,
        ...userFilter,
      }).session(session || null);

      if (!orderDoc) {
        throw new Error('Linked dispatch order not found.');
      }

      const party = await Party.findOne({ _id: orderDoc.party, ...userFilter }).session(session || null);
      if (!party) {
        throw new Error('Linked party not found.');
      }

      await executeOrderDispatchEffects({
        orderDoc,
        party,
        userFilter,
        userId: orderDoc.user || reviewerId,
        session,
      });

      const requiresQc = Boolean(req.body?.requires_qc);
      orderDoc.approvalStatus = 'DISPATCHED';
      orderDoc.approvedByUserId = reviewerId;
      orderDoc.approvedAt = new Date();
      orderDoc.requires_qc = requiresQc;
      orderDoc.pre_dispatch_qc_status = requiresQc ? 'PENDING' : 'NOT_REQUIRED';
      await orderDoc.save({ session: session || null });

      if (requiresQc) {
        const QualityCheck = require('../models/QualityCheck');
        const firstItem = (orderDoc.items || [])[0] || {};
        const totalQty = (orderDoc.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
        await QualityCheck.create(
          [
            {
              tenant_id: req.tenantId || orderDoc.tenant_id || null,
              user: orderDoc.user || reviewerId,
              qc_type: 'PRE_DISPATCH',
              dispatch_order_id: orderDoc._id,
              order_number: orderDoc.orderNumber,
              branch_id: orderDoc.dispatchBranchId || null,
              branch_name: orderDoc.dispatchBranch || 'Main Plant',
              product_id: firstItem.product || null,
              product_name: firstItem.productName || '',
              unit: firstItem.unit || 'Units',
              total_qty: totalQty,
              status: 'PENDING',
              checked_by_name: req.user?.name || req.user?.email || 'Owner',
            },
          ],
          { session: session || undefined }
        );
      }
    }

    approval.status = 'APPROVED';
    approval.reviewed_by_user_id = reviewerId;
    approval.reviewed_by_name = req.user?.name || req.user?.email || 'Owner';
    approval.reviewed_at = new Date();
    await approval.save({ session: session || null });

    await AuditLog.create(
      [
        {
          tenant_id: req.tenantId,
          actor_name: req.user?.name || req.user?.email || 'Owner',
          actor_role: req.user?.role || 'tenant_admin',
          action_type: 'APPROVAL',
          entity_type: approval.entity_type === 'PAYMENT' ? 'invoice' : 'inventory',
          entity_id: String(approval.entity_id),
          summary: `Approved ${approval.entity_type} (${approval.summary || approval.entity_id})`,
          new_data: { status: 'APPROVED', amount_or_value: approval.amount_or_value },
        },
      ],
      { session: session || undefined }
    );

    await Notification.create(
      [
        {
          tenant_id: req.tenantId,
          category: 'approval',
          priority: 'medium',
          title: `${approval.entity_type === 'PAYMENT' ? 'Payment' : 'Dispatch Order'} Approved`,
          message: `Approved by ${req.user?.name || 'Owner'}: ${approval.summary || ''}`,
          action_url: approval.entity_type === 'PAYMENT' ? 'ledger' : 'orders',
        },
      ],
      { session: session || undefined }
    );

    if (session) {
      await session.commitTransaction();
      session.endSession();
    }

    return res.json({
      success: true,
      message: 'Request approved and ledger/inventory updated atomically.',
      approval,
    });
  } catch (err) {
    if (session) {
      await session.abortTransaction();
      session.endSession();
    }
    return res.status(400).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/approvals/:id/reject (Owner/Admin only, mandatory rejection_reason)
 */
exports.rejectRequest = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return res.status(503).json({ success: false, message: 'Database connection required.' });
    }

    const reason = (req.body?.rejection_reason || req.body?.reason || '').trim();
    if (!reason) {
      return res.status(400).json({
        success: false,
        message: 'A rejection_reason is required when rejecting an approval request.',
      });
    }

    const approval = await ApprovalRequest.findOne({
      _id: req.params.id,
      tenant_id: req.tenantId,
    });

    if (!approval) {
      return res.status(404).json({ success: false, message: 'Approval request not found.' });
    }
    if (String(approval.status).toUpperCase() !== 'PENDING') {
      return res.status(400).json({ success: false, message: `Request is already ${approval.status}.` });
    }

    const reviewerId = mongoose.Types.ObjectId.isValid(req.userId) ? new mongoose.Types.ObjectId(req.userId) : null;
    const userFilter = req.userFilter || {};

    approval.status = 'REJECTED';
    approval.rejection_reason = reason;
    approval.reviewed_by_user_id = reviewerId;
    approval.reviewed_by_name = req.user?.name || req.user?.email || 'Owner';
    approval.reviewed_at = new Date();
    await approval.save();

    if (approval.entity_type === 'PAYMENT') {
      await PaymentTransaction.findOneAndUpdate(
        { _id: approval.entity_id, ...userFilter },
        { $set: { approvalStatus: 'REJECTED', rejectionReason: reason, approvedByUserId: reviewerId, approvedAt: new Date() } }
      );
    } else if (approval.entity_type === 'DISPATCH_ORDER') {
      await Order.findOneAndUpdate(
        { _id: approval.entity_id, ...userFilter },
        { $set: { approvalStatus: 'REJECTED', rejectionReason: reason, approvedByUserId: reviewerId, approvedAt: new Date() } }
      );
    }

    await AuditLog.create({
      tenant_id: req.tenantId,
      actor_name: req.user?.name || req.user?.email || 'Owner',
      actor_role: req.user?.role || 'tenant_admin',
      action_type: 'APPROVAL',
      entity_type: approval.entity_type === 'PAYMENT' ? 'invoice' : 'inventory',
      entity_id: String(approval.entity_id),
      summary: `Rejected ${approval.entity_type}: ${reason}`,
      new_data: { status: 'REJECTED', rejection_reason: reason },
    });

    await Notification.create({
      tenant_id: req.tenantId,
      category: 'approval',
      priority: 'high',
      title: `${approval.entity_type === 'PAYMENT' ? 'Payment' : 'Dispatch Order'} Rejected`,
      message: `Reason: ${reason}`,
      action_url: approval.entity_type === 'PAYMENT' ? 'ledger' : 'orders',
    });

    return res.json({
      success: true,
      message: 'Request rejected. Inventory and ledger remain untouched.',
      approval,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/approvals/upload-proof
 * Upload payment proof (JPG/PNG/WEBP/PDF, max 5MB) to private PaymentProof storage
 */
exports.uploadPaymentProof = async (req, res) => {
  try {
    if (!isDbConnected()) {
      return res.status(503).json({ success: false, message: 'Database required for private proof storage.' });
    }
    const { fileName, mimeType, dataBase64 } = req.body || {};
    if (!fileName || !mimeType || !dataBase64) {
      return res.status(400).json({ success: false, message: 'fileName, mimeType, and file data are required.' });
    }
    if (!ALLOWED_MIME_TYPES.has(mimeType)) {
      return res.status(400).json({
        success: false,
        message: 'Invalid file format. Allowed formats: JPG, PNG, WEBP, or PDF.',
      });
    }

    const base64Clean = String(dataBase64).replace(/^data:[^;]+;base64,/, '');
    const buffer = Buffer.from(base64Clean, 'base64');
    if (!buffer.length || buffer.length > MAX_PROOF_BYTES) {
      return res.status(400).json({
        success: false,
        message: 'File size must be between 1 byte and 5 MB.',
      });
    }

    const proof = await PaymentProof.create({
      tenant_id: req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId) ? req.tenantId : null,
      uploaded_by: req.userId && mongoose.Types.ObjectId.isValid(req.userId) ? req.userId : null,
      file_name: String(fileName).trim().slice(0, 120),
      mime_type: mimeType,
      size_bytes: buffer.length,
      data: buffer,
    });

    const proofPath = `/api/approvals/proof/${proof._id}`;
    const signedUrl = signProofUrl(proofPath, req.tenantId || '');

    return res.status(201).json({
      success: true,
      proof_attachment_url: proofPath,
      signed_proof_url: signedUrl,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/approvals/proof/:id
 * Serves private payment proof via short-lived HMAC signed URL
 */
exports.getSignedPaymentProof = async (req, res) => {
  try {
    const { id } = req.params;
    const { expires, tenant, sig } = req.query;

    if (!verifyProofSignature(id, expires, tenant || '', sig)) {
      return res.status(403).json({ success: false, message: 'Invalid or expired signed proof URL.' });
    }
    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(404).json({ success: false, message: 'Proof not found.' });
    }

    const proof = await PaymentProof.findById(id);
    if (!proof) {
      return res.status(404).json({ success: false, message: 'Proof not found.' });
    }
    if (tenant && proof.tenant_id && String(proof.tenant_id) !== String(tenant)) {
      return res.status(403).json({ success: false, message: 'Access denied.' });
    }

    res.setHeader('Content-Type', proof.mime_type);
    res.setHeader('Content-Disposition', `inline; filename="${proof.file_name.replace(/"/g, '')}"`);
    res.setHeader('Cache-Control', 'private, max-age=300');
    return res.send(proof.data);
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
