const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  buildCaseInsensitiveSearch,
  buildTenantWhere,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');
const { generatePartyLedger } = require('../utils/ledgerEngine');

const VALID_PAYMENT_MODES = ['BANK_TRANSFER', 'CHEQUE', 'CASH', 'UPI'];

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const resolveActorIds = (req) => ({
  tenant_id: isValidUuid(req.tenantId) ? String(req.tenantId).trim() : null,
  userId: isValidUuid(req.userId) ? String(req.userId).trim() : null,
});

const parseOptionalDate = (val, fallback = new Date()) => {
  if (!val || !String(val).trim()) return fallback;
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? fallback : parsed;
};

const normalizePaymentMode = (mode, fallback = 'BANK_TRANSFER') => {
  if (!mode || !String(mode).trim()) return fallback;
  const cleaned = String(mode).trim().toUpperCase().replace(/\s+/g, '_');
  return VALID_PAYMENT_MODES.includes(cleaned) ? cleaned : fallback;
};

const formatPaymentOutput = (row) => {
  if (!row) return row;
  const mapped = mapRecord(row);
  if (Array.isArray(row.allocations)) {
    mapped.allocations = row.allocations.map((a) => mapRecord(a, { order: a.orderId }));
  }
  return mapped;
};

/**
 * Allocates `totalAmount` across a party's unpaid/partial orders (specific order first, then FIFO).
 * Returns allocation rows ready for PaymentAllocation.create.
 */
const allocatePaymentToOrders = async (
  tx,
  req,
  partyId,
  totalAmount,
  { allocationType = 'FIFO', targetOrderId = null, preferredOrderIds = [] } = {}
) => {
  let unallocatedAmount = round2(totalAmount);
  const allocations = [];
  const touchedOrderIds = new Set();

  const applyToOrder = async (ord) => {
    if (!ord || unallocatedAmount <= 0) return;
    if (touchedOrderIds.has(ord.id)) return;

    const currentDue = round2(toNumber(ord.balanceDue, 0));
    if (currentDue <= 0) return;

    const allocAmount = round2(Math.min(unallocatedAmount, currentDue));
    if (allocAmount <= 0) return;

    const newPaid = round2(toNumber(ord.paidAmount, 0) + allocAmount);
    const newDue = round2(Math.max(0, toNumber(ord.totalAmount, 0) - newPaid));
    const newStatus = newDue <= 0 ? 'PAID' : 'PARTIAL';

    await tx.order.update({
      where: { id: ord.id },
      data: {
        paidAmount: newPaid,
        balanceDue: newDue,
        paymentStatus: newStatus,
      },
    });

    touchedOrderIds.add(ord.id);
    allocations.push({
      orderId: ord.id,
      orderNumber: ord.orderNumber,
      amountAllocated: allocAmount,
    });
    unallocatedAmount = round2(unallocatedAmount - allocAmount);
  };

  if (allocationType === 'SPECIFIC_ORDER' && targetOrderId) {
    if (!isValidUuid(targetOrderId)) {
      throw new HttpError(404, 'Target order not found');
    }
    const targetOrder = await tx.order.findFirst({
      where: buildTenantWhere(req, {
        id: String(targetOrderId).trim(),
        partyId,
      }),
    });
    if (!targetOrder) {
      throw new HttpError(404, 'Target order not found for this party');
    }
    await applyToOrder(targetOrder);
  }

  // Prioritize previously targeted orders during payment edits before general FIFO
  if (unallocatedAmount > 0 && Array.isArray(preferredOrderIds) && preferredOrderIds.length > 0) {
    const cleanPreferred = preferredOrderIds.filter((oid) => isValidUuid(oid));
    if (cleanPreferred.length > 0) {
      const prefOrders = await tx.order.findMany({
        where: buildTenantWhere(req, {
          id: { in: cleanPreferred },
          partyId,
          paymentStatus: { not: 'PAID' },
        }),
        orderBy: [{ orderDate: 'asc' }, { createdAt: 'asc' }],
      });
      for (const ord of prefOrders) {
        if (unallocatedAmount <= 0) break;
        await applyToOrder(ord);
      }
    }
  }

  if (unallocatedAmount > 0) {
    const unpaidOrders = await tx.order.findMany({
      where: buildTenantWhere(req, {
        partyId,
        paymentStatus: { in: ['UNPAID', 'PARTIAL'] },
      }),
      orderBy: [{ orderDate: 'asc' }, { createdAt: 'asc' }],
    });

    for (const ord of unpaidOrders) {
      if (unallocatedAmount <= 0) break;
      await applyToOrder(ord);
    }
  }

  return allocations;
};

/**
 * Atomically reverses PaymentAllocation rows on their linked Orders.
 */
const reverseOrderAllocations = async (tx, req, allocations = []) => {
  if (!Array.isArray(allocations) || allocations.length === 0) return;

  const groupedByOrder = new Map();
  for (const alloc of allocations) {
    if (!alloc.orderId || !isValidUuid(alloc.orderId)) continue;
    const prev = groupedByOrder.get(alloc.orderId) || 0;
    groupedByOrder.set(alloc.orderId, round2(prev + toNumber(alloc.amountAllocated, 0)));
  }

  for (const [orderId, revertAllocAmt] of groupedByOrder.entries()) {
    if (revertAllocAmt <= 0) continue;
    const ord = await tx.order.findFirst({
      where: buildTenantWhere(req, { id: orderId }),
    });
    if (!ord) continue;

    const totalAmt = round2(toNumber(ord.totalAmount, 0));
    const currentPaid = round2(toNumber(ord.paidAmount, 0));
    const newPaid = round2(Math.max(0, currentPaid - revertAllocAmt));
    const newDue = round2(Math.max(0, totalAmt - newPaid));
    const newStatus = newDue <= 0 && totalAmt > 0 ? 'PAID' : newPaid > 0 ? 'PARTIAL' : 'UNPAID';

    await tx.order.update({
      where: { id: ord.id },
      data: {
        paidAmount: newPaid,
        balanceDue: newDue,
        paymentStatus: newStatus,
      },
    });
  }
};

/**
 * Syncs HistoricalBill when a receipt references RCP-<billNumber>.
 */
const syncHistoricalBillFromReceipt = async (tx, req, effectiveRef, newPaidAmount) => {
  if (!effectiveRef || !String(effectiveRef).startsWith('RCP-')) return;
  const billNoCandidate = String(effectiveRef).replace(/^RCP-/, '').trim();
  if (!billNoCandidate) return;

  const histBill = await tx.historicalBill.findFirst({
    where: buildTenantWhere(req, {
      billNumber: { equals: billNoCandidate, mode: 'insensitive' },
    }),
  });
  if (!histBill) return;

  const subTotal = round2(toNumber(histBill.subTotal, 0));
  const clampedPaid = round2(Math.max(0, Math.min(newPaidAmount, subTotal)));
  const newBalanceDue = round2(Math.max(0, subTotal - clampedPaid));
  const newStatus = newBalanceDue <= 0 ? 'PAID' : clampedPaid > 0 ? 'PARTIAL' : 'UNPAID';

  await tx.historicalBill.update({
    where: { id: histBill.id },
    data: {
      paymentReceived: clampedPaid,
      balanceDue: newBalanceDue,
      paymentStatus: newStatus,
    },
  });
};

/**
 * Tenant-scoped lookup for PaymentTransaction + linked Transaction by UUID or receiptNumber/reference.
 */
const findPaymentAndLinkedTx = async (tx, req, cleanId) => {
  let paymentDoc = null;
  let txDoc = null;
  const txUuidCandidate = cleanId.startsWith('TX-') ? cleanId.slice(3) : cleanId;

  if (isValidUuid(cleanId)) {
    paymentDoc = await tx.paymentTransaction.findFirst({
      where: buildTenantWhere(req, { id: cleanId }),
      include: { party: true, allocations: true },
    });
  }
  if (!paymentDoc) {
    paymentDoc = await tx.paymentTransaction.findFirst({
      where: buildTenantWhere(req, {
        OR: [
          { receiptNumber: { equals: cleanId, mode: 'insensitive' } },
          { referenceNo: { equals: cleanId, mode: 'insensitive' } },
        ],
      }),
      include: { party: true, allocations: true },
    });
  }

  if (paymentDoc) {
    const refs = [paymentDoc.receiptNumber, paymentDoc.referenceNo].filter((r) => r && String(r).trim() !== '');
    if (refs.length > 0) {
      txDoc = await tx.transaction.findFirst({
        where: buildTenantWhere(req, {
          partyId: paymentDoc.partyId,
          type: 'PAYMENT_RECEIVED',
          OR: refs.map((ref) => ({ referenceId: { equals: ref, mode: 'insensitive' } })),
        }),
        include: { party: true },
      });
    }
  } else {
    const txOr = [{ referenceId: { equals: cleanId, mode: 'insensitive' } }];
    if (isValidUuid(txUuidCandidate)) {
      txOr.unshift({ id: txUuidCandidate });
    }
    txDoc = await tx.transaction.findFirst({
      where: buildTenantWhere(req, { OR: txOr }),
      include: { party: true },
    });

    if (txDoc && txDoc.referenceId) {
      paymentDoc = await tx.paymentTransaction.findFirst({
        where: buildTenantWhere(req, {
          partyId: txDoc.partyId,
          OR: [
            { receiptNumber: { equals: txDoc.referenceId, mode: 'insensitive' } },
            { referenceNo: { equals: txDoc.referenceId, mode: 'insensitive' } },
          ],
        }),
        include: { party: true, allocations: true },
      });
    }
  }

  return { paymentDoc, txDoc };
};

/**
 * @desc Receive date-wise partial payment and reconcile ledger (FIFO or Specific Order)
 * @route POST /api/payments/receive
 */
const receivePayment = async (req, res) => {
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
      orderId,
      notes,
    } = req.body;

    const rawAmt = amountPaid !== undefined ? amountPaid : amount;
    const parsedAmountPaid = round2(Number(rawAmt));
    const finalPaymentDate = parseOptionalDate(paymentDate || date, new Date());
    const rawRef = referenceNo !== undefined && String(referenceNo).trim() !== '' ? referenceNo : referenceId;
    const cleanRefNo = rawRef ? String(rawRef).trim() : '';
    const cleanNotes = notes ? String(notes).trim() : 'Partial payment received';
    const cleanMode = normalizePaymentMode(paymentMode, 'BANK_TRANSFER');
    const cleanAllocType = String(allocationType).toUpperCase() === 'SPECIFIC_ORDER' ? 'SPECIFIC_ORDER' : 'FIFO';
    const resolvedTargetOrderId = targetOrderId || orderId || null;

    if (!partyId || !String(partyId).trim() || isNaN(parsedAmountPaid) || parsedAmountPaid <= 0) {
      return res.status(400).json({
        success: false,
        message: 'Valid Party ID and Payment Amount (> ₹0) are required',
      });
    }

    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const cleanPartyId = String(partyId).trim();
    const { tenant_id, userId } = resolveActorIds(req);
    const receiptNumber = `RCP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const createdPayment = await basePrisma.$transaction(async (tx) => {
      const party = await tx.party.findFirst({
        where: buildTenantWhere(req, { id: cleanPartyId }),
      });

      if (!party) {
        throw new HttpError(404, 'Party not found');
      }

      const allocations = await allocatePaymentToOrders(tx, req, party.id, parsedAmountPaid, {
        allocationType: cleanAllocType,
        targetOrderId: resolvedTargetOrderId && String(resolvedTargetOrderId).trim() !== '' ? resolvedTargetOrderId : null,
      });

      const created = await tx.paymentTransaction.create({
        data: {
          userId,
          tenant_id,
          receiptNumber,
          partyId: party.id,
          paymentDate: finalPaymentDate,
          entryDate: new Date(),
          amountPaid: parsedAmountPaid,
          paymentMode: cleanMode,
          referenceNo: cleanRefNo,
          allocationType: cleanAllocType,
          notes: cleanNotes,
          ...(allocations.length > 0 ? { allocations: { create: allocations } } : {}),
        },
        include: {
          party: { select: { id: true, name: true, gstin: true } },
          allocations: true,
        },
      });

      await tx.transaction.create({
        data: {
          userId,
          tenant_id,
          partyId: party.id,
          date: finalPaymentDate,
          type: 'PAYMENT_RECEIVED',
          debit: 0,
          credit: parsedAmountPaid,
          paymentMode: cleanMode,
          referenceId: receiptNumber,
          notes: notes ? String(notes).trim() : 'Payment received',
        },
      });

      await tx.party.update({
        where: { id: party.id },
        data: {
          currentBalance: { decrement: parsedAmountPaid },
        },
      });

      return created;
    });

    const updatedLedger = await generatePartyLedger(cleanPartyId, null, null, buildTenantWhere(req));

    return res.status(201).json({
      success: true,
      message: 'Payment received & reconciled successfully',
      transaction: formatPaymentOutput(createdPayment),
      ledgerSummary: updatedLedger,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Error in receivePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get payment transaction history for a party
 * @route GET /api/payments/party/:partyId
 */
const getPartyPayments = async (req, res) => {
  try {
    const { partyId } = req.params;
    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const { paymentMode, startDate, endDate, search } = req.query || {};
    const extra = { partyId: String(partyId).trim() };

    if (paymentMode && String(paymentMode).trim() && String(paymentMode).toUpperCase() !== 'ALL') {
      const normalizedMode = normalizePaymentMode(paymentMode, null);
      if (normalizedMode) extra.paymentMode = normalizedMode;
    }

    if ((startDate && String(startDate).trim()) || (endDate && String(endDate).trim())) {
      const dateFilter = {};
      if (startDate && String(startDate).trim()) {
        const s = new Date(startDate);
        if (!isNaN(s.getTime())) dateFilter.gte = s;
      }
      if (endDate && String(endDate).trim()) {
        const e = new Date(endDate);
        if (!isNaN(e.getTime())) {
          e.setHours(23, 59, 59, 999);
          dateFilter.lte = e;
        }
      }
      if (Object.keys(dateFilter).length > 0) extra.paymentDate = dateFilter;
    }

    if (search && String(search).trim()) {
      extra.OR = buildCaseInsensitiveSearch(search, ['receiptNumber', 'referenceNo', 'notes']);
    }

    const payments = await basePrisma.paymentTransaction.findMany({
      where: buildTenantWhere(req, extra),
      include: {
        party: { select: { id: true, name: true, gstin: true } },
        allocations: true,
      },
      orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
    });

    const formatted = payments.map(formatPaymentOutput);
    return res.json({ success: true, count: formatted.length, payments: formatted });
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
    const { partyId, paymentMode, startDate, endDate, search } = req.query || {};
    const extra = {};

    if (partyId && String(partyId).trim() !== '') {
      if (!isValidUuid(partyId)) {
        return res.json({ success: true, count: 0, totalAmountPaid: 0, payments: [] });
      }
      extra.partyId = String(partyId).trim();
    }

    if (paymentMode && String(paymentMode).trim() && String(paymentMode).toUpperCase() !== 'ALL') {
      const normalizedMode = normalizePaymentMode(paymentMode, null);
      if (normalizedMode) extra.paymentMode = normalizedMode;
    }

    if ((startDate && String(startDate).trim()) || (endDate && String(endDate).trim())) {
      const dateFilter = {};
      if (startDate && String(startDate).trim()) {
        const s = new Date(startDate);
        if (!isNaN(s.getTime())) dateFilter.gte = s;
      }
      if (endDate && String(endDate).trim()) {
        const e = new Date(endDate);
        if (!isNaN(e.getTime())) {
          e.setHours(23, 59, 59, 999);
          dateFilter.lte = e;
        }
      }
      if (Object.keys(dateFilter).length > 0) extra.paymentDate = dateFilter;
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      extra.OR = [
        ...buildCaseInsensitiveSearch(q, ['receiptNumber', 'referenceNo', 'notes']),
        { party: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const where = buildTenantWhere(req, extra);
    const [payments, agg] = await Promise.all([
      basePrisma.paymentTransaction.findMany({
        where,
        include: {
          party: { select: { id: true, name: true, gstin: true } },
          allocations: true,
        },
        orderBy: [{ paymentDate: 'desc' }, { createdAt: 'desc' }],
      }),
      basePrisma.paymentTransaction.aggregate({
        where,
        _sum: { amountPaid: true },
      }),
    ]);

    const formatted = payments.map(formatPaymentOutput);
    const totalAmountPaid = round2(toNumber(agg?._sum?.amountPaid, 0));

    return res.json({
      success: true,
      count: formatted.length,
      totalAmountPaid,
      payments: formatted,
    });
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
    const cleanId = String(req.params.id || '').trim();
    if (!cleanId) {
      return res.status(404).json({ success: false, message: 'Payment not found' });
    }

    const { paymentDoc, txDoc } = await findPaymentAndLinkedTx(basePrisma, req, cleanId);

    if (paymentDoc) {
      return res.json({ success: true, payment: formatPaymentOutput(paymentDoc) });
    }

    if (txDoc) {
      const mappedTx = {
        id: txDoc.id,
        _id: txDoc.id,
        receiptNumber: txDoc.referenceId || `RCP-${txDoc.id}`,
        partyId: txDoc.partyId,
        party: txDoc.party ? mapRecord(txDoc.party) : undefined,
        paymentDate: txDoc.date,
        amountPaid: round2(toNumber(txDoc.credit, 0)),
        paymentMode: txDoc.paymentMode,
        referenceNo: txDoc.referenceId,
        notes: txDoc.notes,
      };
      return res.json({ success: true, payment: mappedTx });
    }

    return res.status(404).json({ success: false, message: 'Payment not found' });
  } catch (error) {
    console.error('Error in getPaymentById:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Update / Edit an existing payment transaction and sync Bahi-Khata ledger, orders & party balance
 * @route PUT /api/payments/:id
 */
const updatePayment = async (req, res) => {
  const cleanId = String(req.params.id || '').trim();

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
    const hasAmountUpdate = rawAmt !== undefined && String(rawAmt).trim() !== '';
    const parsedAmountPaid = hasAmountUpdate ? round2(Number(rawAmt)) : undefined;

    if (parsedAmountPaid !== undefined && (isNaN(parsedAmountPaid) || parsedAmountPaid <= 0)) {
      return res.status(400).json({
        success: false,
        message: 'Valid payment amount greater than ₹0 is required',
      });
    }

    const result = await basePrisma.$transaction(async (tx) => {
      const { paymentDoc, txDoc } = await findPaymentAndLinkedTx(tx, req, cleanId);
      if (!paymentDoc && !txDoc) {
        throw new HttpError(404, 'Payment record not found to edit');
      }

      const partyId = paymentDoc?.partyId || txDoc?.partyId;
      const oldAmount = round2(
        paymentDoc
          ? toNumber(paymentDoc.amountPaid, 0)
          : toNumber(txDoc?.credit, 0)
      );
      const newAmount = parsedAmountPaid !== undefined ? parsedAmountPaid : oldAmount;
      const deltaAmount = round2(newAmount - oldAmount);

      const newPaymentDate =
        (paymentDate && String(paymentDate).trim()) || (date && String(date).trim())
          ? parseOptionalDate(paymentDate || date, null)
          : null;
      const newMode = paymentMode && String(paymentMode).trim() ? normalizePaymentMode(paymentMode, null) : null;
      const rawRef = referenceNo !== undefined ? referenceNo : referenceId;
      const newRef = rawRef !== undefined && String(rawRef).trim() !== '' ? String(rawRef).trim() : undefined;

      let updatedBalance;
      if (partyId && isValidUuid(partyId) && deltaAmount !== 0) {
        const party = await tx.party.findFirst({
          where: buildTenantWhere(req, { id: partyId }),
        });
        if (party) {
          const updatedParty = await tx.party.update({
            where: { id: party.id },
            data: { currentBalance: { decrement: deltaAmount } },
          });
          updatedBalance = round2(toNumber(updatedParty.currentBalance, 0));
        }
      } else if (partyId && isValidUuid(partyId)) {
        const party = await tx.party.findFirst({
          where: buildTenantWhere(req, { id: partyId }),
        });
        if (party) updatedBalance = round2(toNumber(party.currentBalance, 0));
      }

      let updatedPayment = null;
      if (paymentDoc) {
        let nextAllocations = null;
        if (deltaAmount !== 0 && Array.isArray(paymentDoc.allocations) && paymentDoc.allocations.length > 0) {
          const priorOrderIds = paymentDoc.allocations.map((a) => a.orderId).filter(Boolean);
          await reverseOrderAllocations(tx, req, paymentDoc.allocations);
          await tx.paymentAllocation.deleteMany({
            where: { paymentTransactionId: paymentDoc.id },
          });
          nextAllocations = await allocatePaymentToOrders(tx, req, paymentDoc.partyId, newAmount, {
            allocationType: paymentDoc.allocationType || 'FIFO',
            preferredOrderIds: priorOrderIds,
          });
        }

        updatedPayment = await tx.paymentTransaction.update({
          where: { id: paymentDoc.id },
          data: {
            amountPaid: newAmount,
            ...(newPaymentDate ? { paymentDate: newPaymentDate } : {}),
            ...(newMode ? { paymentMode: newMode } : {}),
            ...(newRef !== undefined ? { referenceNo: newRef } : {}),
            ...(notes !== undefined ? { notes: String(notes) } : {}),
            ...(nextAllocations && nextAllocations.length > 0
              ? { allocations: { create: nextAllocations } }
              : {}),
          },
          include: {
            party: { select: { id: true, name: true, gstin: true } },
            allocations: true,
          },
        });
      }

      let updatedTx = null;
      if (txDoc) {
        updatedTx = await tx.transaction.update({
          where: { id: txDoc.id },
          data: {
            credit: newAmount,
            ...(newPaymentDate ? { date: newPaymentDate } : {}),
            ...(newMode ? { paymentMode: newMode } : {}),
            ...(newRef !== undefined ? { referenceId: newRef } : {}),
            ...(notes !== undefined ? { notes: String(notes) } : {}),
          },
          include: { party: { select: { id: true, name: true, gstin: true } } },
        });
      }

      const effectiveRef = paymentDoc?.receiptNumber || txDoc?.referenceId || cleanId;
      await syncHistoricalBillFromReceipt(tx, req, effectiveRef, newAmount);

      return {
        payment: updatedPayment ? formatPaymentOutput(updatedPayment) : mapRecord(updatedTx),
        partyBalance: updatedBalance,
      };
    });

    return res.json({
      success: true,
      message: 'Payment updated and ledger synchronized successfully',
      payment: result.payment,
      partyBalance: result.partyBalance,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Payment record not found to edit' });
    }
    console.error('Error in updatePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete payment transaction and atomically revert order allocations, ledger & party balance
 * @route DELETE /api/payments/:id
 */
const deletePayment = async (req, res) => {
  const cleanId = String(req.params.id || '').trim();

  try {
    const result = await basePrisma.$transaction(async (tx) => {
      const { paymentDoc, txDoc } = await findPaymentAndLinkedTx(tx, req, cleanId);
      if (!paymentDoc && !txDoc) {
        throw new HttpError(404, 'Payment record not found');
      }

      const partyId = paymentDoc?.partyId || txDoc?.partyId;
      const oldAmount = round2(
        paymentDoc
          ? toNumber(paymentDoc.amountPaid, 0)
          : toNumber(txDoc?.credit, 0)
      );

      // Reverse any order allocations back onto linked Orders
      if (paymentDoc && Array.isArray(paymentDoc.allocations) && paymentDoc.allocations.length > 0) {
        await reverseOrderAllocations(tx, req, paymentDoc.allocations);
      }

      // Revert party balance (add back the deleted payment)
      let updatedBalance;
      if (partyId && isValidUuid(partyId)) {
        const party = await tx.party.findFirst({
          where: buildTenantWhere(req, { id: partyId }),
        });
        if (party) {
          if (oldAmount > 0) {
            const updatedParty = await tx.party.update({
              where: { id: party.id },
              data: { currentBalance: { increment: oldAmount } },
            });
            updatedBalance = round2(toNumber(updatedParty.currentBalance, 0));
          } else {
            updatedBalance = round2(toNumber(party.currentBalance, 0));
          }
        }
      }

      // Revert HistoricalBill if payment was linked to a historical receipt (RCP-<billNumber>)
      const effectiveRef = paymentDoc?.receiptNumber || txDoc?.referenceId || cleanId;
      await syncHistoricalBillFromReceipt(tx, req, effectiveRef, 0);

      // Delete PaymentTransaction (PaymentAllocation cascades via schema) and linked Transaction
      if (paymentDoc) {
        await tx.paymentTransaction.delete({ where: { id: paymentDoc.id } });
      }
      if (txDoc) {
        await tx.transaction.delete({ where: { id: txDoc.id } });
      }

      return { partyBalance: updatedBalance };
    });

    return res.json({
      success: true,
      message: 'Payment deleted and party balance restored successfully',
      partyBalance: result.partyBalance,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Payment record not found' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete payment record because it is referenced by other financial records.',
      });
    }
    console.error('Error in deletePayment:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  receivePayment,
  getPartyPayments,
  getAllPayments,
  getPaymentById,
  updatePayment,
  deletePayment,
  allocatePaymentToOrders,
  normalizePaymentMode,
  resolveActorIds,
  parseOptionalDate,
};
