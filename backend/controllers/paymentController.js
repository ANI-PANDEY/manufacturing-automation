const mongoose = require('mongoose');
const PaymentTransaction = require('../models/PaymentTransaction');
const Transaction = require('../models/Transaction');
const Order = require('../models/Order');
const Party = require('../models/Party');
const ApprovalRequest = require('../models/ApprovalRequest');
const Notification = require('../models/Notification');
const { isOwnerOrAdmin, getEffectiveRole, getEffectiveActorName, loadTenantThresholds } = require('../middleware/approvalMiddleware');
const { validatePaymentProofAndDuplicateRef } = require('../utils/paymentProofUtils');
const store = require('../utils/inMemoryStore');
const { round2 } = require('../utils/mathUtils');
const { generatePartyLedger } = require('../utils/ledgerEngine');

/**
 * @desc Receive date-wise partial payment and reconcile ledger (FIFO or Specific Order)
 * @route POST /api/payments/receive
 */
const receivePayment = async (req, res) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
  const userFilter = req.userFilter || {};
  const userId = mongoose.Types.ObjectId.isValid(req.userId)
    ? new mongoose.Types.ObjectId(req.userId)
    : req.userId;

  let session = null;
  if (isDbConnected) {
    try {
      session = await mongoose.startSession();
      session.startTransaction();
    } catch (sErr) {
      session = null;
    }
  }

  try {
    const {
      partyId,
      paymentDate,
      date,
      amountPaid,
      amount,
      paymentMode,
      referenceNo,
      referenceId,
      allocationType = 'FIFO',
      targetOrderId,
      proof_attachment_url,
      notes,
    } = req.body;

    const rawAmt = amountPaid !== undefined ? amountPaid : amount;
    const parsedAmountPaid = round2(Number(rawAmt));
    const finalPaymentDate = paymentDate || date;
    const finalReferenceNo = referenceNo || referenceId || req.body.reference_number;
    const finalPaymentMode = paymentMode || req.body.payment_mode || 'BANK_TRANSFER';

    if (!partyId || !parsedAmountPaid || parsedAmountPaid <= 0) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(400).json({ success: false, message: 'Valid Party ID and Payment Amount (> ₹0) are required' });
    }

    let party = null;
    const isValidPartyObjectId = isDbConnected && mongoose.Types.ObjectId.isValid(partyId);

    if (isValidPartyObjectId) {
      party = await Party.findOne({ _id: partyId, ...userFilter }).session(session || null);
    }
    if (!party) {
      party = store.parties.find(
        (p) => (p._id === partyId || p._id?.toString() === partyId) && (req.isDemoAdmin || p.user === req.userId)
      );
    }

    if (!party) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const parsedPaymentDate = finalPaymentDate ? new Date(finalPaymentDate) : new Date();
    const receiptNumber = `RCP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    // Enforce Maker-Checker Approval Workflow
    const approvalCtx = req.approvalContext || {
      isOwnerOrAdmin: isOwnerOrAdmin(req.user, req),
      effectiveRole: getEffectiveRole(req.user, req),
      actorName: getEffectiveActorName(req.user, req),
      thresholds: await loadTenantThresholds(req.tenantId),
    };

    const proofCheck = await validatePaymentProofAndDuplicateRef({
      isOwnerOrAdmin: approvalCtx.isOwnerOrAdmin,
      paymentMode: finalPaymentMode,
      referenceNo: finalReferenceNo,
      proofAttachmentUrl: proof_attachment_url,
      userFilter,
      session,
    });
    if (!proofCheck.ok) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(proofCheck.status).json({ success: false, message: proofCheck.message });
    }

    const needsApproval =
      !approvalCtx.isOwnerOrAdmin &&
      (approvalCtx.thresholds.require_approval_for_all_payments ||
        parsedAmountPaid >= approvalCtx.thresholds.payment_approval_threshold);

    if (needsApproval && isValidPartyObjectId) {
      const pendingPayment = new PaymentTransaction({
        user: userId,
        tenant_id: req.tenantId || null,
        receiptNumber,
        party: party._id || partyId,
        paymentDate: parsedPaymentDate,
        entryDate: new Date(),
        amountPaid: parsedAmountPaid,
        paymentMode: finalPaymentMode,
        referenceNo: proofCheck.cleanRef,
        proof_attachment_url: proofCheck.cleanProof,
        allocationType,
        pendingTargetOrderId: targetOrderId || null,
        allocations: [],
        approvalStatus: 'PENDING_APPROVAL',
        requestedByUserId: userId,
        requestedByRole: approvalCtx.effectiveRole,
        selfApproved: false,
        notes: notes || 'Pending owner approval',
      });
      await pendingPayment.save({ session: session || null });

      if (req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId)) {
        await ApprovalRequest.create(
          [
            {
              tenant_id: req.tenantId,
              entity_type: 'PAYMENT',
              entity_id: String(pendingPayment._id),
              action_type: 'APPROVAL',
              requested_by_user_id: mongoose.Types.ObjectId.isValid(req.userId) ? req.userId : null,
              requested_by_name: approvalCtx.actorName || req.user?.name || req.user?.email || 'Staff',
              requested_by_role: approvalCtx.effectiveRole,
              amount_or_value: parsedAmountPaid,
              summary: `${party.name} · ₹${parsedAmountPaid.toLocaleString('en-IN')} (${finalPaymentMode})`,
              payload: {
                receiptNumber,
                partyName: party.name,
                amountPaid: parsedAmountPaid,
                paymentMode: finalPaymentMode,
                payment_mode: finalPaymentMode,
                reference_number: proofCheck.cleanRef,
                proof_attachment_url: proofCheck.cleanProof,
                notes: notes || '',
              },
              status: 'PENDING',
            },
          ],
          { session: session || undefined }
        );

        await Notification.create(
          [
            {
              tenant_id: req.tenantId,
              category: 'approval',
              priority: 'high',
              title: 'Payment Approval Required',
              message: `${approvalCtx.actorName || 'Staff'} submitted ₹${parsedAmountPaid.toLocaleString('en-IN')} from ${party.name} for approval.`,
              action_url: 'approvals',
            },
          ],
          { session: session || undefined }
        );
      }

      if (session) {
        await session.commitTransaction();
        session.endSession();
      }

      return res.status(202).json({
        success: true,
        pendingApproval: true,
        message: 'Payment submitted for Owner approval. Ledger will update once approved.',
        transaction: pendingPayment.toObject(),
      });
    }

    let unallocatedAmount = parsedAmountPaid;
    const allocations = [];

    // Specific Order Allocation
    if (allocationType === 'SPECIFIC_ORDER' && targetOrderId) {
      let targetOrder = null;
      if (isDbConnected && mongoose.Types.ObjectId.isValid(targetOrderId)) {
        targetOrder = await Order.findOne({ _id: targetOrderId, party: partyId, ...userFilter }).session(session || null);
      }
      if (!targetOrder) {
        targetOrder = store.orders.find((o) => o._id === targetOrderId && (req.isDemoAdmin || o.user === req.userId));
      }

      if (targetOrder) {
        const allocAmount = round2(Math.min(unallocatedAmount, targetOrder.balanceDue));
        targetOrder.paidAmount = round2(targetOrder.paidAmount + allocAmount);
        targetOrder.balanceDue = round2(targetOrder.balanceDue - allocAmount);
        targetOrder.paymentStatus = targetOrder.balanceDue <= 0 ? 'PAID' : 'PARTIAL';

        if (isDbConnected && typeof targetOrder.save === 'function') {
          await targetOrder.save({ session: session || null });
        }

        // Sync in-memory store
        const memOrd = store.orders.find((o) => o._id === targetOrderId);
        if (memOrd) {
          memOrd.paidAmount = round2(targetOrder.paidAmount);
          memOrd.balanceDue = round2(targetOrder.balanceDue);
          memOrd.paymentStatus = targetOrder.paymentStatus;
        }

        allocations.push({
          order: targetOrder._id,
          orderNumber: targetOrder.orderNumber,
          amountAllocated: allocAmount,
        });

        unallocatedAmount = round2(unallocatedAmount - allocAmount);
      }
    }

    // FIFO Waterfall Allocation
    if (unallocatedAmount > 0) {
      let unpaidOrders = [];

      if (isDbConnected && isValidPartyObjectId) {
        unpaidOrders = await Order.find({
          party: partyId,
          paymentStatus: { $ne: 'PAID' },
          ...userFilter,
        })
          .sort({ orderDate: 1, createdAt: 1 })
          .session(session || null);
      }

      if (!unpaidOrders || unpaidOrders.length === 0) {
        unpaidOrders = store.orders.filter(
          (o) =>
            (o.party?._id || o.party)?.toString() === partyId &&
            o.paymentStatus !== 'PAID' &&
            (req.isDemoAdmin || o.user === req.userId)
        );
        unpaidOrders.sort((a, b) => new Date(a.orderDate) - new Date(b.orderDate));
      }

      for (const ord of unpaidOrders) {
        if (unallocatedAmount <= 0) break;

        const ordIdStr = ord._id?.toString() || ord.id;
        const existingAlloc = allocations.find((a) => (a.order?.toString() || a.order) === ordIdStr);
        if (existingAlloc && ord.balanceDue <= 0) continue;

        const allocAmount = round2(Math.min(unallocatedAmount, ord.balanceDue));
        ord.paidAmount = round2(ord.paidAmount + allocAmount);
        ord.balanceDue = round2(ord.balanceDue - allocAmount);
        ord.paymentStatus = ord.balanceDue <= 0 ? 'PAID' : 'PARTIAL';

        if (isDbConnected && typeof ord.save === 'function') {
          await ord.save({ session: session || null });
        }

        // Keep in-memory store.orders in sync
        const memOrd = store.orders.find((o) => o._id?.toString() === ordIdStr);
        if (memOrd) {
          memOrd.paidAmount = round2(ord.paidAmount);
          memOrd.balanceDue = round2(ord.balanceDue);
          memOrd.paymentStatus = ord.paymentStatus;
        }

        if (existingAlloc) {
          existingAlloc.amountAllocated = round2(existingAlloc.amountAllocated + allocAmount);
        } else {
          allocations.push({
            order: ord._id,
            orderNumber: ord.orderNumber,
            amountAllocated: allocAmount,
          });
        }

        unallocatedAmount = round2(unallocatedAmount - allocAmount);
      }
    }

    // Record Payment Transaction with user association
    const transactionPayload = {
      user: userId,
      receiptNumber,
      party: party._id || partyId,
      paymentDate: parsedPaymentDate,
      entryDate: new Date(),
      amountPaid: parsedAmountPaid,
      paymentMode: finalPaymentMode,
      referenceNo: proofCheck.cleanRef,
      proof_attachment_url: proofCheck.cleanProof,
      allocationType,
      allocations,
      approvalStatus: 'COMPLETED',
      selfApproved: approvalCtx.isOwnerOrAdmin,
      requestedByUserId: userId,
      requestedByRole: approvalCtx.effectiveRole,
      approvedByUserId: approvalCtx.isOwnerOrAdmin ? userId : null,
      approvedAt: approvalCtx.isOwnerOrAdmin ? new Date() : null,
      notes: notes || 'Partial payment received',
    };

    let newTransactionData = null;

    if (isValidPartyObjectId) {
      try {
        const newTransaction = new PaymentTransaction(transactionPayload);
        await newTransaction.save({ session: session || null });
        newTransactionData = newTransaction.toObject();
      } catch (txSaveErr) {
        console.warn('[Payment Transaction Save Fallback]:', txSaveErr.message);
      }
    }

    if (!newTransactionData) {
      newTransactionData = {
        _id: `pay_${Date.now()}`,
        ...transactionPayload,
        createdAt: new Date(),
      };
    }

    store.payments.push(newTransactionData);

    // Mirror Transaction entry for double-entry ledger
    try {
      const mirrorTxPayload = {
        user: userId,
        partyId: party._id || partyId,
        date: parsedPaymentDate,
        type: 'PAYMENT_RECEIVED',
        debit: 0,
        credit: parsedAmountPaid,
        paymentMode: paymentMode || 'BANK_TRANSFER',
        referenceId: receiptNumber,
        notes: notes || 'Payment received',
      };
      if (isDbConnected && isValidPartyObjectId) {
        const mirrorTx = new Transaction(mirrorTxPayload);
        await mirrorTx.save({ session: session || null });
      }
      if (!Array.isArray(store.transactions)) store.transactions = [];
      store.transactions.unshift({
        _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
        ...mirrorTxPayload,
        createdAt: new Date(),
      });
    } catch (mErr) {
      console.warn('[Mirror Tx Warning]:', mErr.message);
    }

    // Update Party Balance
    party.currentBalance = round2((party.currentBalance || 0) - parsedAmountPaid);

    if (isDbConnected && typeof party.save === 'function') {
      await party.save({ session: session || null });
    }

    // Always synchronize in-memory party store
    const memParty = store.parties.find((p) => p._id === partyId || p._id?.toString() === partyId);
    if (memParty) {
      memParty.currentBalance = round2(party.currentBalance);
    }

    if (session) {
      await session.commitTransaction();
      session.endSession();
    }

    // Generate accurate updated ledger
    const updatedLedger = await generatePartyLedger(partyId, null, null, userFilter);

    return res.status(201).json({
      success: true,
      message: 'Payment received & reconciled successfully',
      transaction: newTransactionData,
      ledgerSummary: updatedLedger,
    });
  } catch (error) {
    if (session) {
      await session.abortTransaction().catch(() => {});
      session.endSession();
    }
    console.error('Error in receivePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get payment transaction history for party for the authenticated user
 * @route GET /api/payments/party/:partyId
 */
const getPartyPayments = async (req, res) => {
  try {
    const { partyId } = req.params;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};

    let payments = [];
    if (isDbConnected && mongoose.Types.ObjectId.isValid(partyId)) {
      payments = await PaymentTransaction.find({ party: partyId, ...userFilter })
        .populate('party', 'name gstin')
        .sort({ paymentDate: -1 });
      return res.json({ success: true, count: payments.length, payments });
    }

    payments = store.payments.filter(
      (p) => (p.party?._id || p.party)?.toString() === partyId && (req.isDemoAdmin || p.user === req.userId)
    );

    return res.json({ success: true, count: payments.length, payments });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get all payment transactions for the authenticated user
 * @route GET /api/payments
 */
const getAllPayments = async (req, res) => {
  try {
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};

    let payments = [];
    if (isDbConnected) {
      payments = await PaymentTransaction.find(userFilter)
        .populate('party', 'name gstin')
        .sort({ paymentDate: -1 });
      return res.json({ success: true, count: payments.length, payments });
    }

    payments = store.payments.filter(
      (p) => req.isDemoAdmin || p.user === req.userId
    );

    return res.json({ success: true, count: payments.length, payments });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get payment transaction by ID or receiptNumber
 * @route GET /api/payments/:id
 */
const getPaymentById = async (req, res) => {
  try {
    const { id } = req.params;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    const cleanId = String(id || '').trim();

    let payment = null;
    if (isDbConnected) {
      // 1. Try PaymentTransaction with userFilter
      if (mongoose.Types.ObjectId.isValid(cleanId)) {
        payment = await PaymentTransaction.findOne({ _id: cleanId, ...userFilter }).populate('party').lean();
      }
      if (!payment) {
        payment = await PaymentTransaction.findOne({
          receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          ...userFilter,
        }).populate('party').lean();
      }

      // 2. Fallback without userFilter if not found
      if (!payment && Object.keys(userFilter).length > 0) {
        if (mongoose.Types.ObjectId.isValid(cleanId)) {
          payment = await PaymentTransaction.findById(cleanId).populate('party').lean();
        }
        if (!payment) {
          payment = await PaymentTransaction.findOne({
            receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          }).populate('party').lean();
        }
      }

      // 3. Fallback to Transaction model by _id or referenceId
      if (!payment) {
        const txQuery = mongoose.Types.ObjectId.isValid(cleanId)
          ? {
              $or: [
                { _id: cleanId },
                { referenceId: cleanId },
                { referenceId: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } },
              ],
            }
          : { referenceId: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } };

        let tx = await Transaction.findOne({ ...txQuery, ...userFilter }).populate('partyId').lean();
        if (!tx && Object.keys(userFilter).length > 0) {
          tx = await Transaction.findOne(txQuery).populate('partyId').lean();
        }
        if (tx) {
          payment = {
            _id: tx._id,
            receiptNumber: tx.referenceId || `RCP-${tx._id}`,
            party: tx.partyId,
            paymentDate: tx.date,
            amountPaid: tx.credit,
            paymentMode: tx.paymentMode,
            referenceNo: tx.referenceId,
            notes: tx.notes,
          };
        }
      }
    }

    if (!payment) {
      payment = (store.payments || []).find(
        (p) =>
          p._id === cleanId ||
          p.receiptNumber?.toUpperCase() === cleanId.toUpperCase() ||
          p.referenceNo?.toUpperCase() === cleanId.toUpperCase()
      );
      if (!payment) {
        const tx = (store.transactions || []).find(
          (t) =>
            t._id === cleanId ||
            t.referenceId?.toUpperCase() === cleanId.toUpperCase()
        );
        if (tx) {
          payment = {
            _id: tx._id,
            receiptNumber: tx.referenceId,
            party: tx.partyId,
            paymentDate: tx.date,
            amountPaid: tx.credit,
            paymentMode: tx.paymentMode,
            referenceNo: tx.referenceId,
            notes: tx.notes,
          };
        }
      }
      if (payment && payment.party) {
        const pObj = store.parties.find(
          (p) => (p._id || p.id)?.toString() === (payment.party?._id || payment.party)?.toString()
        );
        payment = { ...payment, party: pObj || payment.party };
      }
    }

    if (!payment) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    return res.json({ success: true, payment });
  } catch (error) {
    console.error('Error in getPaymentById:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Update / Edit an existing payment transaction and sync Bahi-Khata ledger & party balance
 * @route PUT /api/payments/:id
 */
const updatePayment = async (req, res) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
  const userFilter = req.userFilter || {};
  const { id } = req.params;
  const cleanId = String(id || '').trim();

  try {
    const {
      amountPaid,
      amount,
      paymentDate,
      date,
      paymentMode,
      referenceNo,
      referenceId,
      notes,
    } = req.body;

    const rawAmt = amountPaid !== undefined ? amountPaid : amount;
    const parsedAmountPaid = rawAmt !== undefined ? round2(Number(rawAmt)) : undefined;

    if (parsedAmountPaid !== undefined && (isNaN(parsedAmountPaid) || parsedAmountPaid <= 0)) {
      return res.status(400).json({
        success: false,
        message: 'Valid payment amount greater than ₹0 is required',
      });
    }

    let paymentDoc = null;
    let txDoc = null;

    if (isDbConnected) {
      // 1. Try PaymentTransaction with userFilter
      if (mongoose.Types.ObjectId.isValid(cleanId)) {
        paymentDoc = await PaymentTransaction.findOne({ _id: cleanId, ...userFilter });
      }
      if (!paymentDoc) {
        paymentDoc = await PaymentTransaction.findOne({
          receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          ...userFilter,
        });
      }
      // Fallback without userFilter
      if (!paymentDoc && Object.keys(userFilter).length > 0) {
        if (mongoose.Types.ObjectId.isValid(cleanId)) {
          paymentDoc = await PaymentTransaction.findById(cleanId);
        }
        if (!paymentDoc) {
          paymentDoc = await PaymentTransaction.findOne({
            receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          });
        }
      }

      // 2. Find linked or direct Transaction
      const refToSearch = paymentDoc ? (paymentDoc.receiptNumber || paymentDoc.referenceNo) : cleanId;
      const txQuery = mongoose.Types.ObjectId.isValid(refToSearch)
        ? {
            $or: [
              { _id: refToSearch },
              { referenceId: refToSearch },
              { referenceId: { $regex: new RegExp(`^${String(refToSearch).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } },
            ],
          }
        : { referenceId: { $regex: new RegExp(`^${String(refToSearch).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } };

      txDoc = await Transaction.findOne({ ...txQuery, ...userFilter });
      if (!txDoc && Object.keys(userFilter).length > 0) {
        txDoc = await Transaction.findOne(txQuery);
      }

      // If txDoc found but paymentDoc was not, try finding paymentDoc from txDoc.referenceId
      if (!paymentDoc && txDoc && txDoc.referenceId) {
        paymentDoc = await PaymentTransaction.findOne({
          receiptNumber: { $regex: new RegExp(`^${txDoc.referenceId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
        });
      }
    }

    // In-memory lookup
    let memPayment = (store.payments || []).find(
      (p) =>
        p._id === cleanId ||
        p.receiptNumber?.toUpperCase() === cleanId.toUpperCase() ||
        p.referenceNo?.toUpperCase() === cleanId.toUpperCase()
    );
    let memTx = (store.transactions || []).find(
      (t) =>
        t._id === cleanId ||
        t.referenceId?.toUpperCase() === cleanId.toUpperCase() ||
        (memPayment && (t.referenceId === memPayment.receiptNumber || t.referenceId === memPayment.referenceNo))
    );

    if (!paymentDoc && !txDoc && !memPayment && !memTx) {
      return res.status(404).json({ success: false, message: 'Payment record not found to edit' });
    }

    const partyId =
      paymentDoc?.party ||
      txDoc?.partyId ||
      memPayment?.party?._id ||
      memPayment?.party ||
      memTx?.partyId?._id ||
      memTx?.partyId;

    let party = null;
    if (isDbConnected && mongoose.Types.ObjectId.isValid(partyId)) {
      party = (await Party.findOne({ _id: partyId, ...userFilter })) || (await Party.findById(partyId));
    }
    if (!party) {
      party = store.parties.find(
        (p) => (p._id || p.id)?.toString() === partyId?.toString()
      );
    }

    const oldAmount = round2(
      paymentDoc?.amountPaid !== undefined
        ? paymentDoc.amountPaid
        : txDoc?.credit !== undefined
        ? txDoc.credit
        : memPayment?.amountPaid !== undefined
        ? memPayment.amountPaid
        : memTx?.credit || 0
    );

    const newAmount = parsedAmountPaid !== undefined ? parsedAmountPaid : oldAmount;
    const deltaAmount = round2(newAmount - oldAmount);

    const newPaymentDate = paymentDate || date ? new Date(paymentDate || date) : null;
    const newMode = paymentMode ? String(paymentMode).toUpperCase() : null;
    const newRef = referenceNo || referenceId;

    // Update Party current balance:
    // When payment increases (delta > 0), customer owes LESS (-deltaAmount)
    // When payment decreases (delta < 0), customer owes MORE (-deltaAmount = +abs)
    if (party && deltaAmount !== 0) {
      party.currentBalance = round2((party.currentBalance || 0) - deltaAmount);
      if (isDbConnected && typeof party.save === 'function') {
        await party.save();
      }
      const memParty = store.parties.find(
        (p) => (p._id || p.id)?.toString() === (party._id || party.id)?.toString()
      );
      if (memParty) {
        memParty.currentBalance = round2(party.currentBalance);
      }
    }

    // Update PaymentTransaction
    if (paymentDoc) {
      paymentDoc.amountPaid = newAmount;
      if (newPaymentDate) paymentDoc.paymentDate = newPaymentDate;
      if (newMode) paymentDoc.paymentMode = newMode;
      if (newRef) paymentDoc.referenceNo = newRef;
      if (notes !== undefined) paymentDoc.notes = notes;
      await paymentDoc.save();
    }

    if (memPayment) {
      memPayment.amountPaid = newAmount;
      if (newPaymentDate) memPayment.paymentDate = newPaymentDate;
      if (newMode) memPayment.paymentMode = newMode;
      if (newRef) memPayment.referenceNo = newRef;
      if (notes !== undefined) memPayment.notes = notes;
    }

    // Update Transaction
    if (txDoc) {
      txDoc.credit = newAmount;
      if (newPaymentDate) txDoc.date = newPaymentDate;
      if (newMode) txDoc.paymentMode = newMode;
      if (newRef) txDoc.referenceId = newRef;
      if (notes !== undefined) txDoc.notes = notes;
      await txDoc.save();
    }

    if (memTx) {
      memTx.credit = newAmount;
      if (newPaymentDate) memTx.date = newPaymentDate;
      if (newMode) memTx.paymentMode = newMode;
      if (newRef) memTx.referenceId = newRef;
      if (notes !== undefined) memTx.notes = notes;
    }

    // If payment was recorded on a Historical Bill (e.g. RCP-HB-...), sync the Historical Bill
    const effectiveRef = paymentDoc?.receiptNumber || txDoc?.referenceId || cleanId;
    if (effectiveRef && effectiveRef.startsWith('RCP-')) {
      const billNoCandidate = effectiveRef.replace(/^RCP-/, '');
      const HistoricalBill = mongoose.models.HistoricalBill || require('../models/HistoricalBill');
      if (isDbConnected) {
        const histBill = await HistoricalBill.findOne({ billNumber: billNoCandidate });
        if (histBill) {
          histBill.paymentReceived = newAmount;
          histBill.balanceDue = round2(Math.max(0, (histBill.subTotal || 0) - newAmount));
          histBill.paymentStatus = histBill.balanceDue <= 0 ? 'PAID' : newAmount > 0 ? 'PARTIAL' : 'UNPAID';
          await histBill.save();
        }
      }
      const memHb = (store.historicalBills || []).find((b) => b.billNumber === billNoCandidate);
      if (memHb) {
        memHb.paymentReceived = newAmount;
        memHb.balanceDue = round2(Math.max(0, (memHb.subTotal || 0) - newAmount));
        memHb.paymentStatus = memHb.balanceDue <= 0 ? 'PAID' : newAmount > 0 ? 'PARTIAL' : 'UNPAID';
      }
    }

    return res.json({
      success: true,
      message: 'Payment updated and ledger synchronized successfully',
      payment: paymentDoc || memPayment || txDoc || memTx,
      partyBalance: party ? round2(party.currentBalance) : undefined,
    });
  } catch (error) {
    console.error('Error in updatePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete payment transaction and revert ledger & party balance
 * @route DELETE /api/payments/:id
 */
const deletePayment = async (req, res) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
  const userFilter = req.userFilter || {};
  const { id } = req.params;
  const cleanId = String(id || '').trim();

  try {
    let paymentDoc = null;
    let txDoc = null;

    if (isDbConnected) {
      // 1. Try PaymentTransaction with userFilter
      if (mongoose.Types.ObjectId.isValid(cleanId)) {
        paymentDoc = await PaymentTransaction.findOne({ _id: cleanId, ...userFilter });
      }
      if (!paymentDoc) {
        paymentDoc = await PaymentTransaction.findOne({
          receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          ...userFilter,
        });
      }
      // Fallback without userFilter
      if (!paymentDoc && Object.keys(userFilter).length > 0) {
        if (mongoose.Types.ObjectId.isValid(cleanId)) {
          paymentDoc = await PaymentTransaction.findById(cleanId);
        }
        if (!paymentDoc) {
          paymentDoc = await PaymentTransaction.findOne({
            receiptNumber: { $regex: new RegExp(`^${cleanId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          });
        }
      }

      // 2. Find linked or direct Transaction
      const refToSearch = paymentDoc ? (paymentDoc.receiptNumber || paymentDoc.referenceNo) : cleanId;
      const txQuery = mongoose.Types.ObjectId.isValid(refToSearch)
        ? {
            $or: [
              { _id: refToSearch },
              { referenceId: refToSearch },
              { referenceId: { $regex: new RegExp(`^${String(refToSearch).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } },
            ],
          }
        : { referenceId: { $regex: new RegExp(`^${String(refToSearch).replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') } };

      txDoc = await Transaction.findOne({ ...txQuery, ...userFilter });
      if (!txDoc && Object.keys(userFilter).length > 0) {
        txDoc = await Transaction.findOne(txQuery);
      }

      if (!paymentDoc && txDoc && txDoc.referenceId) {
        paymentDoc = await PaymentTransaction.findOne({
          receiptNumber: { $regex: new RegExp(`^${txDoc.referenceId.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
        });
      }
    }

    let memPayment = (store.payments || []).find(
      (p) =>
        p._id === cleanId ||
        p.receiptNumber?.toUpperCase() === cleanId.toUpperCase() ||
        p.referenceNo?.toUpperCase() === cleanId.toUpperCase()
    );
    let memTx = (store.transactions || []).find(
      (t) =>
        t._id === cleanId ||
        t.referenceId?.toUpperCase() === cleanId.toUpperCase() ||
        (memPayment && (t.referenceId === memPayment.receiptNumber || t.referenceId === memPayment.referenceNo))
    );

    if (!paymentDoc && !txDoc && !memPayment && !memTx) {
      return res.status(404).json({ success: false, message: 'Payment record not found' });
    }

    const partyId =
      paymentDoc?.party ||
      txDoc?.partyId ||
      memPayment?.party?._id ||
      memPayment?.party ||
      memTx?.partyId?._id ||
      memTx?.partyId;

    const oldAmount = round2(
      paymentDoc?.amountPaid !== undefined
        ? paymentDoc.amountPaid
        : txDoc?.credit !== undefined
        ? txDoc.credit
        : memPayment?.amountPaid !== undefined
        ? memPayment.amountPaid
        : memTx?.credit || 0
    );

    // Revert party balance: add back the deleted payment
    let party = null;
    if (isDbConnected && mongoose.Types.ObjectId.isValid(partyId)) {
      party = (await Party.findOne({ _id: partyId, ...userFilter })) || (await Party.findById(partyId));
    }
    if (!party) {
      party = store.parties.find(
        (p) => (p._id || p.id)?.toString() === partyId?.toString()
      );
    }

    if (party && oldAmount > 0) {
      party.currentBalance = round2((party.currentBalance || 0) + oldAmount);
      if (isDbConnected && typeof party.save === 'function') {
        await party.save();
      }
      const memParty = store.parties.find(
        (p) => (p._id || p.id)?.toString() === (party._id || party.id)?.toString()
      );
      if (memParty) {
        memParty.currentBalance = round2(party.currentBalance);
      }
    }

    // If payment was recorded on a Historical Bill (e.g. RCP-HB-...), revert HistoricalBill payment fields
    const effectiveRef = paymentDoc?.receiptNumber || txDoc?.referenceId || cleanId;
    if (effectiveRef && effectiveRef.startsWith('RCP-')) {
      const billNoCandidate = effectiveRef.replace(/^RCP-/, '');
      const HistoricalBill = mongoose.models.HistoricalBill || require('../models/HistoricalBill');
      if (isDbConnected) {
        const histBill = await HistoricalBill.findOne({ billNumber: billNoCandidate });
        if (histBill) {
          histBill.paymentReceived = 0;
          histBill.balanceDue = round2(histBill.subTotal || 0);
          histBill.paymentStatus = 'UNPAID';
          await histBill.save();
        }
      }
      const memHb = (store.historicalBills || []).find((b) => b.billNumber === billNoCandidate);
      if (memHb) {
        memHb.paymentReceived = 0;
        memHb.balanceDue = round2(memHb.subTotal || 0);
        memHb.paymentStatus = 'UNPAID';
      }
    }

    // Delete documents
    if (paymentDoc) {
      await PaymentTransaction.deleteOne({ _id: paymentDoc._id });
    }
    if (txDoc) {
      await Transaction.deleteOne({ _id: txDoc._id });
    }

    store.payments = (store.payments || []).filter(
      (p) =>
        p._id !== cleanId &&
        p.receiptNumber !== cleanId &&
        (memPayment ? p._id !== memPayment._id : true)
    );
    store.transactions = (store.transactions || []).filter(
      (t) =>
        t._id !== cleanId &&
        t.referenceId !== cleanId &&
        (txDoc ? t._id !== txDoc._id : true) &&
        (memPayment
          ? t.referenceId !== memPayment.receiptNumber && t.referenceId !== memPayment.referenceNo
          : true)
    );

    return res.json({
      success: true,
      message: 'Payment deleted and party balance restored successfully',
      partyBalance: party ? round2(party.currentBalance) : undefined,
    });
  } catch (error) {
    console.error('Error in deletePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

const getPendingPaymentApprovals = async (req, res) => {
  try {
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    if (!isDbConnected) {
      return res.json({ success: true, payments: [] });
    }
    const payments = await PaymentTransaction.find({
      ...userFilter,
      approvalStatus: 'PENDING_APPROVAL',
    })
      .populate('party', 'name phone')
      .sort({ createdAt: -1 })
      .lean();
    return res.json({ success: true, payments });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

const approvePaymentById = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
  }
  const approvalDoc = await ApprovalRequest.findOne({
    entity_type: 'PAYMENT',
    entity_id: String(id),
    tenant_id: req.tenantId,
  }).lean();
  if (approvalDoc) {
    req.params.id = String(approvalDoc._id);
    const { approveRequest } = require('./approvalController');
    return approveRequest(req, res);
  }
  return res.status(404).json({ success: false, message: 'Pending approval request not found for this payment.' });
};

const rejectPaymentById = async (req, res) => {
  const { id } = req.params;
  if (!mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Invalid payment ID.' });
  }
  const approvalDoc = await ApprovalRequest.findOne({
    entity_type: 'PAYMENT',
    entity_id: String(id),
    tenant_id: req.tenantId,
  }).lean();
  if (approvalDoc) {
    req.params.id = String(approvalDoc._id);
    const { rejectRequest } = require('./approvalController');
    return rejectRequest(req, res);
  }
  return res.status(404).json({ success: false, message: 'Pending approval request not found for this payment.' });
};

module.exports = {
  receivePayment,
  getPartyPayments,
  getAllPayments,
  getPaymentById,
  updatePayment,
  deletePayment,
  getPendingPaymentApprovals,
  approvePaymentById,
  rejectPaymentById,
};
