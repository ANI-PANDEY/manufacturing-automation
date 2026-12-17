const { basePrisma } = require('../config/db');
const { isValidUuid, toNumber, mapRecord } = require('./prismaHelpers');
const { round2 } = require('./mathUtils');

/**
 * Builds a chronological Passbook Ledger for a given Party with 100% precision running balance
 */
const generatePartyLedger = async (partyId, startDate = null, endDate = null, tenantWhere = {}) => {
  if (!isValidUuid(partyId)) {
    throw new Error('Party not found');
  }

  const cleanPartyId = String(partyId).trim();
  const scopeWhere = tenantWhere && typeof tenantWhere === 'object' ? tenantWhere : {};

  const party = await basePrisma.party.findFirst({
    where: { ...scopeWhere, id: cleanPartyId },
  });

  if (!party) {
    throw new Error('Party not found');
  }

  const [rawOrders, rawPayments, rawTransactions] = await Promise.all([
    basePrisma.order.findMany({
      where: { ...scopeWhere, partyId: party.id },
      include: { items: true },
      orderBy: [{ orderDate: 'asc' }, { createdAt: 'asc' }],
    }),
    basePrisma.paymentTransaction.findMany({
      where: { ...scopeWhere, partyId: party.id },
      include: { allocations: true },
      orderBy: [{ paymentDate: 'asc' }, { createdAt: 'asc' }],
    }),
    basePrisma.transaction.findMany({
      where: { ...scopeWhere, partyId: party.id },
      orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
    }),
  ]);

  const rawEvents = [];

  // Include Historical / Manual Opening Balance if recorded for this party
  const openingBal = round2(toNumber(party.openingBalance, 0));
  if (openingBal > 0) {
    const openType = String(party.openingBalanceType || 'RECEIVABLE').toUpperCase();
    const isPayable = openType === 'PAYABLE' || openType === 'TO_PAY';
    let openDate = party.openingBalanceDate ? new Date(party.openingBalanceDate) : null;
    if (!openDate || isNaN(openDate.getTime())) {
      const earliestOrderTime =
        rawOrders.length > 0 ? new Date(rawOrders[0].orderDate).getTime() : Date.now();
      openDate = new Date(earliestOrderTime - 86400000);
    }

    rawEvents.push({
      id: `open_bal_${party.id}`,
      date: openDate,
      entryDate: openDate,
      type: 'OPENING_BALANCE',
      refNo: 'OPENING-BAL',
      debit: isPayable ? 0 : openingBal,
      credit: isPayable ? openingBal : 0,
      paymentStatus: 'RECONCILED',
      paidAmount: 0,
      balanceDue: isPayable ? 0 : openingBal,
      notes: `Historical Opening Balance (${isPayable ? 'Payable - We owe vendor' : 'Receivable - Party owes us'}) from manual register / Excel`,
      items: [],
    });
  }

  rawOrders.forEach((ord) => {
    const totalAmt = round2(toNumber(ord.totalAmount, 0));
    const paidAmt = round2(toNumber(ord.paidAmount, 0));
    const balDue = round2(toNumber(ord.balanceDue, 0));
    const items = Array.isArray(ord.items) ? mapRecord(ord.items) : [];

    rawEvents.push({
      id: ord.id,
      date: new Date(ord.orderDate),
      entryDate: new Date(ord.createdAt || ord.orderDate),
      type: 'DISPATCH',
      refNo: ord.orderNumber,
      debit: totalAmt,
      credit: 0,
      paymentStatus: !ord.paymentStatus || ord.paymentStatus === 'UNPAID' ? 'BILLED' : ord.paymentStatus,
      paidAmount: paidAmt,
      balanceDue: balDue,
      notes: ord.dispatchNotes || `Invoice for ${items.length} item(s)`,
      items,
    });
  });

  rawPayments.forEach((pay) => {
    const amtPaid = round2(toNumber(pay.amountPaid, 0));
    const allocs = Array.isArray(pay.allocations)
      ? pay.allocations.map((a) => mapRecord(a, { order: a.orderId }))
      : [];

    rawEvents.push({
      id: pay.id,
      date: new Date(pay.paymentDate),
      entryDate: new Date(pay.entryDate || pay.createdAt),
      type: 'PAYMENT',
      refNo: pay.receiptNumber,
      debit: 0,
      credit: amtPaid,
      paymentMode: pay.paymentMode,
      paymentStatus: 'RECONCILED',
      paidAmount: amtPaid,
      balanceDue: 0,
      referenceNo: pay.referenceNo || 'N/A',
      allocationType: pay.allocationType,
      allocations: allocs,
      notes: pay.notes
        ? `${pay.paymentMode} (${pay.referenceNo || 'Direct'}) - ${pay.notes}`
        : `${pay.paymentMode} (${pay.referenceNo || 'Direct'})`,
    });
  });

  // Include ledger Transaction entries (historical bills & bahi-khata receipts)
  const hasOpeningBalEvent = rawEvents.some((e) => e.type === 'OPENING_BALANCE');
  const existingEventKeys = new Set(
    rawEvents.map((e) => `${e.type === 'PAYMENT' ? 'PAYMENT' : 'DISPATCH'}:${e.refNo}`)
  );
  rawTransactions.forEach((tx) => {
    if (tx.type === 'OPENING_BALANCE' && hasOpeningBalEvent) return;
    const mappedType =
      tx.type === 'INVOICE'
        ? 'DISPATCH'
        : tx.type === 'PAYMENT_RECEIVED'
        ? 'PAYMENT'
        : tx.type;
    const refNo = tx.referenceId || `TX-${tx.id}`;
    const eventKey = `${mappedType === 'PAYMENT' ? 'PAYMENT' : 'DISPATCH'}:${refNo}`;
    if (!existingEventKeys.has(eventKey)) {
      existingEventKeys.add(eventKey);
      const debitVal = round2(toNumber(tx.debit, 0));
      const creditVal = round2(toNumber(tx.credit, 0));
      rawEvents.push({
        id: tx.id,
        date: new Date(tx.date || tx.createdAt),
        entryDate: new Date(tx.createdAt || tx.date),
        type: mappedType,
        refNo,
        debit: debitVal,
        credit: creditVal,
        paymentStatus: creditVal > 0 ? 'RECONCILED' : 'BILLED',
        paidAmount: creditVal,
        balanceDue: debitVal,
        notes: tx.notes || `${tx.type} entry`,
        items: [],
      });
    }
  });

  // Sort chronologically by Payment Date / Value Date with Opening Balance first
  rawEvents.sort((a, b) => {
    const timeA = a.date.getTime();
    const timeB = b.date.getTime();
    if (timeA !== timeB) return timeA - timeB;
    if (a.type === 'OPENING_BALANCE') return -1;
    if (b.type === 'OPENING_BALANCE') return 1;
    if (a.type !== b.type) return a.type === 'DISPATCH' ? -1 : 1;
    return a.entryDate.getTime() - b.entryDate.getTime();
  });

  // Compute running balance with 100% precision
  let accumulatedBalance = 0;
  const processedEvents = rawEvents.map((evt) => {
    accumulatedBalance = round2(accumulatedBalance + evt.debit - evt.credit);
    return {
      ...evt,
      remainingBalance: round2(accumulatedBalance),
    };
  });

  let openingBalance = 0;
  let finalEvents = processedEvents;

  if (startDate && String(startDate).trim()) {
    const sDate = new Date(startDate);
    if (!isNaN(sDate.getTime())) {
      const priorEvents = processedEvents.filter((e) => e.date < sDate);
      if (priorEvents.length > 0) {
        openingBalance = round2(priorEvents[priorEvents.length - 1].remainingBalance);
      }
      finalEvents = processedEvents.filter((e) => e.date >= sDate);
    }
  }

  if (endDate && String(endDate).trim()) {
    const eDate = new Date(endDate);
    if (!isNaN(eDate.getTime())) {
      eDate.setHours(23, 59, 59, 999);
      finalEvents = finalEvents.filter((e) => e.date <= eDate);
    }
  }

  const totalDebit = round2(finalEvents.reduce((acc, curr) => acc + curr.debit, 0));
  const totalCredit = round2(finalEvents.reduce((acc, curr) => acc + curr.credit, 0));
  const closingBalance = round2(accumulatedBalance);

  return {
    party: {
      id: party.id,
      _id: party.id,
      name: party.name,
      type: party.type,
      phone: party.phone,
      email: party.email,
      gstin: party.gstin,
      creditLimit: round2(toNumber(party.creditLimit, 0)),
      currentBalance: round2(toNumber(party.currentBalance, 0)),
      openingBalance: openingBal,
      openingBalanceType: party.openingBalanceType || 'RECEIVABLE',
      openingBalanceDate: party.openingBalanceDate || null,
    },
    openingBalance,
    closingBalance,
    totalDebit,
    totalCredit,
    ledger: finalEvents,
  };
};

module.exports = {
  generatePartyLedger,
};
