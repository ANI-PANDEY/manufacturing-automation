const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  buildCaseInsensitiveSearch,
  buildTenantWhere,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');
const {
  updatePayment,
  deletePayment,
  getPaymentById,
  allocatePaymentToOrders,
  normalizePaymentMode,
  resolveActorIds,
  parseOptionalDate,
} = require('./paymentController');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @desc Record an incoming payment against a party and reflect in Bahi-Khata ledger
 * @route POST /api/transactions/receive-payment
 */
const receivePayment = async (req, res) => {
  try {
    const {
      partyId,
      amount,
      amountPaid,
      paymentMode = 'CASH',
      referenceId,
      referenceNo,
      allocationType = 'FIFO',
      targetOrderId,
      orderId,
      notes,
      date,
      paymentDate,
    } = req.body;

    const rawAmount = amount !== undefined ? amount : amountPaid;
    const parsedAmount = round2(Number(rawAmount));

    if (!partyId || !String(partyId).trim()) {
      return res.status(400).json({ success: false, message: 'Party ID is required' });
    }

    if (isNaN(parsedAmount) || parsedAmount <= 0) {
      return res.status(400).json({
        success: false,
        message: 'A valid payment amount greater than ₹0 is required',
      });
    }

    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party / Customer not found' });
    }

    const cleanPartyId = String(partyId).trim();
    const finalPaymentMode = normalizePaymentMode(paymentMode, 'CASH');
    const txDate = parseOptionalDate(date || paymentDate, new Date());
    const rawRef = referenceId !== undefined && String(referenceId).trim() !== '' ? referenceId : referenceNo;
    const refCode =
      rawRef && String(rawRef).trim()
        ? String(rawRef).trim()
        : `RCP-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;
    const txNotes = notes && String(notes).trim() ? String(notes).trim() : `Payment received via ${finalPaymentMode}`;
    const cleanAllocType = String(allocationType).toUpperCase() === 'SPECIFIC_ORDER' ? 'SPECIFIC_ORDER' : 'FIFO';
    const resolvedTargetOrderId = targetOrderId || orderId || null;
    const { tenant_id, userId } = resolveActorIds(req);

    const outcome = await basePrisma.$transaction(async (tx) => {
      const party = await tx.party.findFirst({
        where: buildTenantWhere(req, { id: cleanPartyId }),
      });

      if (!party) {
        throw new HttpError(404, 'Party / Customer not found');
      }

      const newTransaction = await tx.transaction.create({
        data: {
          userId,
          tenant_id,
          partyId: party.id,
          date: txDate,
          type: 'PAYMENT_RECEIVED',
          debit: 0,
          credit: parsedAmount,
          paymentMode: finalPaymentMode,
          referenceId: refCode,
          notes: txNotes,
        },
      });

      const updatedParty = await tx.party.update({
        where: { id: party.id },
        data: {
          currentBalance: { decrement: parsedAmount },
        },
      });

      const allocations = await allocatePaymentToOrders(tx, req, party.id, parsedAmount, {
        allocationType: cleanAllocType,
        targetOrderId:
          resolvedTargetOrderId && String(resolvedTargetOrderId).trim() !== ''
            ? resolvedTargetOrderId
            : null,
      });

      await tx.paymentTransaction.create({
        data: {
          userId,
          tenant_id,
          receiptNumber: refCode,
          partyId: party.id,
          paymentDate: txDate,
          entryDate: new Date(),
          amountPaid: parsedAmount,
          paymentMode: finalPaymentMode,
          referenceNo: refCode,
          allocationType: cleanAllocType,
          notes: txNotes,
          ...(allocations.length > 0 ? { allocations: { create: allocations } } : {}),
        },
      });

      return {
        newTransaction,
        updatedParty,
        allocations: allocations.map((a) => ({
          order: a.orderId,
          orderId: a.orderId,
          orderNumber: a.orderNumber,
          amountAllocated: a.amountAllocated,
        })),
      };
    });

    return res.status(201).json({
      success: true,
      message: `Payment of ₹${parsedAmount.toLocaleString('en-IN')} received successfully from ${outcome.updatedParty.name}`,
      transaction: mapRecord(outcome.newTransaction),
      party: {
        _id: outcome.updatedParty.id,
        id: outcome.updatedParty.id,
        name: outcome.updatedParty.name,
        currentBalance: round2(toNumber(outcome.updatedParty.currentBalance, 0)),
      },
      allocations: outcome.allocations,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Error in receivePayment (transactionController):', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get all transactions for a specific party
 * @route GET /api/transactions/party/:partyId
 */
const getPartyTransactions = async (req, res) => {
  try {
    const { partyId } = req.params;
    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const { type, paymentMode, startDate, endDate, search } = req.query || {};
    const extra = { partyId: String(partyId).trim() };

    if (type && String(type).trim() && String(type).toUpperCase() !== 'ALL') {
      const cleanType = String(type).trim().toUpperCase();
      if (['OPENING_BALANCE', 'INVOICE', 'PAYMENT_RECEIVED', 'PAYMENT_MADE'].includes(cleanType)) {
        extra.type = cleanType;
      }
    }

    if (paymentMode && String(paymentMode).trim() && String(paymentMode).toUpperCase() !== 'ALL') {
      const cleanMode = normalizePaymentMode(paymentMode, null);
      if (cleanMode) extra.paymentMode = cleanMode;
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
      if (Object.keys(dateFilter).length > 0) extra.date = dateFilter;
    }

    if (search && String(search).trim()) {
      extra.OR = buildCaseInsensitiveSearch(search, ['referenceId', 'notes']);
    }

    const where = buildTenantWhere(req, extra);
    const [transactions, agg] = await Promise.all([
      basePrisma.transaction.findMany({
        where,
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      basePrisma.transaction.aggregate({
        where,
        _sum: { debit: true, credit: true },
      }),
    ]);

    const totalDebit = round2(toNumber(agg?._sum?.debit, 0));
    const totalCredit = round2(toNumber(agg?._sum?.credit, 0));
    const mapped = mapRecord(transactions);

    return res.json({
      success: true,
      count: mapped.length,
      summary: {
        totalDebit,
        totalCredit,
        netBalance: round2(totalDebit - totalCredit),
      },
      transactions: mapped,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  receivePayment,
  getPartyTransactions,
  updateTransaction: updatePayment,
  deleteTransaction: deletePayment,
  getTransactionById: getPaymentById,
};
