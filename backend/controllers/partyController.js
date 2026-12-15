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

// Helper to normalize phone numbers to exactly 10 digits (removing +91, 0, or extra prefix)
const format10DigitPhone = (raw) => {
  if (!raw) return '';
  let digits = String(raw).replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) {
    digits = digits.slice(2);
  } else if (digits.length === 11 && digits.startsWith('0')) {
    digits = digits.slice(1);
  }
  return digits.slice(-10);
};

const resolveActorIds = (req) => ({
  tenant_id: isValidUuid(req.tenantId) ? String(req.tenantId).trim() : null,
  userId: isValidUuid(req.userId) ? String(req.userId).trim() : null,
});

/**
 * @desc Get all parties for the authenticated user
 * @route GET /api/parties
 */
const getParties = async (req, res) => {
  try {
    const { type, status, search } = req.query;
    const extra = {};

    if (type && String(type).toUpperCase() !== 'ALL') {
      const cleanType = String(type).toUpperCase();
      if (['CUSTOMER', 'VENDOR', 'BOTH'].includes(cleanType)) {
        extra.type = cleanType;
      }
    }

    if (status && String(status).toUpperCase() !== 'ALL') {
      const cleanStatus = String(status).toUpperCase();
      if (['ACTIVE', 'INACTIVE'].includes(cleanStatus)) {
        extra.status = cleanStatus;
      }
    }

    const searchOr = buildCaseInsensitiveSearch(search, ['name', 'phone', 'email', 'gstin', 'address']);
    if (searchOr.length > 0) {
      extra.OR = searchOr;
    }

    const where = buildTenantWhere(req, extra);
    const parties = await basePrisma.party.findMany({
      where,
      orderBy: { name: 'asc' },
    });

    const mapped = mapRecord(parties);
    return res.json({ success: true, count: mapped.length, parties: mapped });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Create new party for the authenticated user
 * @route POST /api/parties
 */
const createParty = async (req, res) => {
  try {
    const {
      name,
      type,
      phone,
      email,
      address,
      city,
      gstin,
      creditLimit,
      openingBalance = 0,
      openingBalanceType = 'RECEIVABLE',
      openingBalanceDate,
    } = req.body;

    if (!name || !String(name).trim()) {
      return res.status(400).json({ success: false, message: 'Party name is required' });
    }

    const { tenant_id, userId } = resolveActorIds(req);
    const openBal = round2(Number(openingBalance) || 0);
    const rawOpenType = String(openingBalanceType || '').toUpperCase();
    const openType =
      rawOpenType === 'PAYABLE'
        ? 'PAYABLE'
        : rawOpenType === 'TO_PAY'
          ? 'TO_PAY'
          : rawOpenType === 'TO_RECEIVE'
            ? 'TO_RECEIVE'
            : 'RECEIVABLE';
    const isPayable = openType === 'PAYABLE' || openType === 'TO_PAY';
    const openDate =
      openingBalanceDate && String(openingBalanceDate).trim() && !isNaN(new Date(openingBalanceDate).getTime())
        ? new Date(openingBalanceDate)
        : new Date();
    const initialBalance = isPayable ? -openBal : openBal;
    const cleanPhone = format10DigitPhone(phone);
    const rawPartyType = String(type || 'CUSTOMER').toUpperCase();
    const partyType = ['CUSTOMER', 'VENDOR', 'BOTH'].includes(rawPartyType) ? rawPartyType : 'CUSTOMER';
    const cleanAddress = address ? String(address).trim() : city ? String(city).trim() : '';
    const cleanCreditLimit =
      creditLimit !== undefined && creditLimit !== null && String(creditLimit).trim() !== '' && !isNaN(Number(creditLimit))
        ? round2(Number(creditLimit))
        : 500000;

    const party = await basePrisma.party.create({
      data: {
        userId,
        tenant_id,
        name: String(name).trim(),
        type: partyType,
        phone: cleanPhone,
        email: email ? String(email).trim().toLowerCase() : '',
        address: cleanAddress,
        gstin: gstin ? String(gstin).trim().toUpperCase() : '',
        creditLimit: cleanCreditLimit,
        openingBalance: openBal,
        openingBalanceType: openType,
        openingBalanceDate: openDate,
        currentBalance: initialBalance,
        status: 'ACTIVE',
      },
    });

    return res.status(201).json({ success: true, party: mapRecord(party) });
  } catch (error) {
    console.error('Error creating party:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Bulk import parties with opening balances from Excel / Manual sheet
 * @route POST /api/parties/bulk-import
 */
const bulkImportParties = async (req, res) => {
  try {
    const { parties = [] } = req.body;
    const { tenant_id, userId } = resolveActorIds(req);

    if (!Array.isArray(parties) || parties.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No party records provided for import. Please supply an array of parties.',
      });
    }

    let createdCount = 0;
    let updatedCount = 0;
    let failedCount = 0;
    const errors = [];
    const processedParties = [];

    for (let i = 0; i < parties.length; i++) {
      const row = parties[i];
      const rawName = row.name || row.partyName || row.customerName || row.clientName;
      if (!rawName || !String(rawName).trim()) {
        failedCount++;
        errors.push({ row: i + 1, item: row, reason: 'Party / Customer name is missing' });
        continue;
      }

      const partyName = String(rawName).trim();
      const rawType = String(row.type || 'CUSTOMER').toUpperCase();
      const partyType = ['CUSTOMER', 'VENDOR', 'BOTH'].includes(rawType) ? rawType : 'CUSTOMER';
      const phone = format10DigitPhone(row.phone);
      const email = row.email ? String(row.email).trim().toLowerCase() : '';
      const address = row.address ? String(row.address).trim() : '';
      const gstin = row.gstin ? String(row.gstin).trim().toUpperCase() : '';
      const creditLimit = round2(Number(row.creditLimit) || 500000);

      const openBal = round2(
        Number(row.openingBalance !== undefined ? row.openingBalance : row.balance || row.bakaya) || 0
      );
      const rawBalType = String(row.openingBalanceType || row.balanceType || '').toUpperCase();
      const isPayable = rawBalType.includes('PAY') || rawBalType.includes('CREDIT') || rawBalType.includes('DENA');
      const openingBalanceType = isPayable ? 'PAYABLE' : 'RECEIVABLE';
      const initialBalance = isPayable ? -openBal : openBal;
      const openingBalanceDate = row.openingBalanceDate ? new Date(row.openingBalanceDate) : new Date();

      const matchWhere = buildTenantWhere(req, {
        OR: [
          { name: { equals: partyName, mode: 'insensitive' } },
          ...(gstin ? [{ gstin: { equals: gstin, mode: 'insensitive' } }] : []),
        ],
      });

      const saved = await basePrisma.$transaction(async (tx) => {
        const existing = await tx.party.findFirst({ where: matchWhere });
        if (existing) {
          const updateData = {};
          if (phone) updateData.phone = phone;
          if (email) updateData.email = email;
          if (address) updateData.address = address;
          if (gstin) updateData.gstin = gstin;
          if (openBal > 0) {
            updateData.openingBalance = openBal;
            updateData.openingBalanceType = openingBalanceType;
            updateData.openingBalanceDate = openingBalanceDate;
            updateData.currentBalance = initialBalance;
          }

          const updatedParty = await tx.party.update({
            where: { id: existing.id },
            data: updateData,
          });

          if (openBal > 0) {
            await tx.transaction.deleteMany({
              where: buildTenantWhere(req, {
                partyId: existing.id,
                type: 'OPENING_BALANCE',
              }),
            });
            await tx.transaction.create({
              data: {
                userId,
                tenant_id,
                partyId: existing.id,
                date: openingBalanceDate,
                type: 'OPENING_BALANCE',
                debit: isPayable ? 0 : openBal,
                credit: isPayable ? openBal : 0,
                paymentMode: 'CASH',
                referenceId: 'OPEN-BAL',
                notes: `Opening Balance (${openingBalanceType}) migrated from ledger`,
              },
            });
          }

          return { party: updatedParty, action: 'updated' };
        }

        const newParty = await tx.party.create({
          data: {
            userId,
            tenant_id,
            name: partyName,
            type: partyType,
            phone,
            email,
            address,
            gstin,
            creditLimit,
            openingBalance: openBal,
            openingBalanceType,
            openingBalanceDate,
            currentBalance: initialBalance,
            status: 'ACTIVE',
          },
        });

        if (openBal > 0) {
          await tx.transaction.create({
            data: {
              userId,
              tenant_id,
              partyId: newParty.id,
              date: openingBalanceDate,
              type: 'OPENING_BALANCE',
              debit: isPayable ? 0 : openBal,
              credit: isPayable ? openBal : 0,
              paymentMode: 'CASH',
              referenceId: 'OPEN-BAL',
              notes: `Opening Balance (${openingBalanceType}) migrated from ledger`,
            },
          });
        }

        return { party: newParty, action: 'created' };
      });

      if (saved.action === 'updated') {
        updatedCount++;
      } else {
        createdCount++;
      }
      processedParties.push(mapRecord(saved.party));
    }

    return res.status(200).json({
      success: true,
      message: `Successfully processed ${parties.length} party records: ${createdCount} created, ${updatedCount} updated, ${failedCount} skipped.`,
      stats: {
        total: parties.length,
        created: createdCount,
        updated: updatedCount,
        failed: failedCount,
      },
      errors,
      parties: processedParties,
    });
  } catch (error) {
    console.error('Error in bulkImportParties:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get single party details
 * @route GET /api/parties/:id
 */
const getPartyById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const party = await basePrisma.party.findFirst({
      where: buildTenantWhere(req, { id }),
    });

    if (!party) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }
    return res.json({ success: true, party: mapRecord(party) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get Date-wise Party Ledger Passbook
 * @route GET /api/parties/:id/ledger
 */
const getPartyLedger = async (req, res) => {
  try {
    const { id } = req.params;
    const { startDate, endDate } = req.query || {};

    const ledgerData = await generatePartyLedger(id, startDate, endDate, buildTenantWhere(req));
    return res.json({ success: true, data: ledgerData });
  } catch (error) {
    console.error('Error fetching party ledger:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete / Remove party
 * @route DELETE /api/parties/:id
 */
const deleteParty = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const existing = await basePrisma.party.findFirst({
      where: buildTenantWhere(req, { id }),
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const [orderCount, billCount, paymentCount, txCount, rmCount] = await Promise.all([
      basePrisma.order.count({ where: { partyId: existing.id } }),
      basePrisma.historicalBill.count({ where: { partyId: existing.id } }),
      basePrisma.paymentTransaction.count({ where: { partyId: existing.id } }),
      basePrisma.transaction.count({ where: { partyId: existing.id } }),
      basePrisma.rawMaterial.count({ where: { vendorId: existing.id } }),
    ]);

    if (orderCount > 0 || billCount > 0 || paymentCount > 0 || txCount > 0 || rmCount > 0) {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete party with linked orders, historical bills, payments, ledger transactions, or raw materials.',
      });
    }

    await basePrisma.party.deleteMany({
      where: buildTenantWhere(req, { id: existing.id }),
    });

    return res.json({
      success: true,
      message: 'Customer/Party account removed successfully',
      removedId: id,
    });
  } catch (error) {
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete party because it is referenced by existing records.',
      });
    }
    console.error('Error deleting party:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Bulk migrate parties from paper ledger & generate OPENING_BALANCE ledger transactions
 * @route POST /api/parties/migrate-bulk
 */
const migrateBulkParties = async (req, res) => {
  try {
    const rawList = Array.isArray(req.body) ? req.body : req.body.parties || [];
    const { tenant_id, userId } = resolveActorIds(req);

    if (!Array.isArray(rawList) || rawList.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No party records provided. Please supply an array of parties.',
      });
    }

    let createdCount = 0;
    let updatedCount = 0;
    let failedCount = 0;
    const errors = [];
    const processedParties = [];
    const processedTransactions = [];

    for (let i = 0; i < rawList.length; i++) {
      const row = rawList[i];
      const rawName = row.name || row.partyName || row.customerName || row.clientName;
      if (!rawName || !String(rawName).trim()) {
        failedCount++;
        errors.push({ row: i + 1, item: row, reason: 'Party/Customer name is required' });
        continue;
      }

      const partyName = String(rawName).trim();
      const rawType = String(row.type || 'CUSTOMER').toUpperCase();
      const partyType = ['CUSTOMER', 'VENDOR', 'BOTH'].includes(rawType) ? rawType : 'CUSTOMER';
      const phone = format10DigitPhone(row.phone);
      const email = row.email ? String(row.email).trim().toLowerCase() : '';
      const address = row.address ? String(row.address).trim() : '';
      const gstin = row.gstin ? String(row.gstin).trim().toUpperCase() : '';
      const creditLimit = round2(Number(row.creditLimit) || 0);

      const rawBal = row.openingBalance !== undefined ? row.openingBalance : row.balance || row.bakaya || 0;
      const openBal = round2(Math.abs(Number(rawBal) || 0));

      const rawBalType = String(row.openingBalanceType || row.balanceType || 'TO_RECEIVE').toUpperCase();
      const isPayable =
        rawBalType.includes('PAY') ||
        rawBalType.includes('CREDIT') ||
        rawBalType.includes('DENA') ||
        rawBalType === 'TO_PAY';
      const openingBalanceType = isPayable ? 'TO_PAY' : 'TO_RECEIVE';
      const initialBalance = isPayable ? -openBal : openBal;
      const openingBalanceDate = row.openingBalanceDate ? new Date(row.openingBalanceDate) : new Date();

      const matchWhere = buildTenantWhere(req, {
        OR: [
          { name: { equals: partyName, mode: 'insensitive' } },
          ...(phone ? [{ phone }] : []),
        ],
      });

      const result = await basePrisma.$transaction(async (tx) => {
        const existing = await tx.party.findFirst({ where: matchWhere });
        let savedParty = null;
        let action = 'created';

        if (existing) {
          const updateData = {
            openingBalance: openBal,
            openingBalanceType,
            openingBalanceDate,
            currentBalance: initialBalance,
          };
          if (phone) updateData.phone = phone;
          if (email) updateData.email = email;
          if (address) updateData.address = address;
          if (gstin) updateData.gstin = gstin;
          if (creditLimit > 0) updateData.creditLimit = creditLimit;

          savedParty = await tx.party.update({
            where: { id: existing.id },
            data: updateData,
          });
          action = 'updated';
        } else {
          savedParty = await tx.party.create({
            data: {
              userId,
              tenant_id,
              name: partyName,
              type: partyType,
              phone,
              email,
              address,
              gstin,
              creditLimit,
              openingBalance: openBal,
              openingBalanceType,
              openingBalanceDate,
              currentBalance: initialBalance,
              status: 'ACTIVE',
            },
          });
        }

        let createdTx = null;
        if (openBal > 0) {
          await tx.transaction.deleteMany({
            where: buildTenantWhere(req, {
              partyId: savedParty.id,
              type: 'OPENING_BALANCE',
            }),
          });

          createdTx = await tx.transaction.create({
            data: {
              userId,
              tenant_id,
              partyId: savedParty.id,
              date: openingBalanceDate,
              type: 'OPENING_BALANCE',
              debit: isPayable ? 0 : openBal,
              credit: isPayable ? openBal : 0,
              paymentMode: 'CASH',
              referenceId: 'OPEN-BAL',
              notes: `Pen-and-paper ledger opening balance (${isPayable ? 'To Pay (Dena)' : 'To Receive (Lena)'})`,
            },
          });
        }

        return { savedParty, createdTx, action };
      });

      if (result.action === 'updated') {
        updatedCount++;
      } else {
        createdCount++;
      }
      processedParties.push(mapRecord(result.savedParty));
      if (result.createdTx) {
        processedTransactions.push(mapRecord(result.createdTx));
      }
    }

    return res.status(200).json({
      success: true,
      message: `Successfully migrated ${createdCount + updatedCount} parties into ledger (${createdCount} added, ${updatedCount} updated, ${failedCount} skipped)`,
      stats: {
        total: rawList.length,
        created: createdCount,
        updated: updatedCount,
        failed: failedCount,
      },
      parties: processedParties,
      transactions: processedTransactions,
      errors,
    });
  } catch (error) {
    console.error('Error in migrateBulkParties:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get complete Bahi-Khata ledger summary with Total Payable, Total Received, Remaining Balance
 * @route GET /api/parties/:partyId/ledger-summary
 */
const getPartyLedgerSummary = async (req, res) => {
  try {
    const { partyId } = req.params;
    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const party = await basePrisma.party.findFirst({
      where: buildTenantWhere(req, { id: partyId }),
    });

    if (!party) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const [transactions, orders, payments] = await Promise.all([
      basePrisma.transaction.findMany({
        where: buildTenantWhere(req, { partyId: party.id }),
        orderBy: [{ date: 'asc' }, { createdAt: 'asc' }],
      }),
      basePrisma.order.findMany({
        where: buildTenantWhere(req, { partyId: party.id }),
        orderBy: { orderDate: 'asc' },
      }),
      basePrisma.paymentTransaction.findMany({
        where: buildTenantWhere(req, { partyId: party.id }),
        orderBy: { paymentDate: 'asc' },
      }),
    ]);

    const eventsMap = new Map();

    // 1. Existing Transaction rows
    transactions.forEach((tx) => {
      const key = `${tx.type}_${tx.referenceId || tx.id}`;
      eventsMap.set(key, {
        id: String(tx.id),
        transactionId: String(tx.id),
        date: new Date(tx.date || tx.createdAt),
        type: tx.type,
        debit: round2(toNumber(tx.debit)),
        credit: round2(toNumber(tx.credit)),
        paymentMode: tx.paymentMode || 'CASH',
        referenceId: tx.referenceId || '',
        referenceType: '',
        notes: tx.notes || '',
      });
    });

    // 2. Synthesize Opening Balance if not already in eventsMap
    const openBal = round2(toNumber(party.openingBalance));
    const hasOpeningTx = Array.from(eventsMap.values()).some((e) => e.type === 'OPENING_BALANCE');
    if (!hasOpeningTx && openBal > 0) {
      const isPayable = party.openingBalanceType === 'TO_PAY' || party.openingBalanceType === 'PAYABLE';
      eventsMap.set('OPENING_BALANCE_synth', {
        id: `open_${party.id}`,
        date: party.openingBalanceDate ? new Date(party.openingBalanceDate) : new Date(party.createdAt || Date.now()),
        type: 'OPENING_BALANCE',
        debit: isPayable ? 0 : openBal,
        credit: isPayable ? openBal : 0,
        paymentMode: 'CASH',
        referenceId: 'OPEN-BAL',
        notes: `Opening Balance (${isPayable ? 'To Pay' : 'To Receive'})`,
      });
    }

    // 3. Sync any orders not in eventsMap as INVOICE
    orders.forEach((ord) => {
      const invoiceKey = `INVOICE_${ord.orderNumber}`;
      if (!eventsMap.has(invoiceKey)) {
        eventsMap.set(invoiceKey, {
          id: String(ord.id),
          date: new Date(ord.orderDate || ord.createdAt),
          type: 'INVOICE',
          debit: round2(toNumber(ord.totalAmount)),
          credit: 0,
          paymentMode: 'N/A',
          referenceId: ord.orderNumber,
          notes: ord.dispatchNotes || `Sales Invoice #${ord.orderNumber}`,
        });
      }
    });

    // 4. Sync any paymentTransactions not in eventsMap as PAYMENT_RECEIVED
    payments.forEach((pay) => {
      const payKey = `PAYMENT_RECEIVED_${pay.receiptNumber}`;
      if (!eventsMap.has(payKey)) {
        eventsMap.set(payKey, {
          id: String(pay.id),
          date: new Date(pay.paymentDate || pay.entryDate || pay.createdAt),
          type: 'PAYMENT_RECEIVED',
          debit: 0,
          credit: round2(toNumber(pay.amountPaid)),
          paymentMode: pay.paymentMode || 'BANK_TRANSFER',
          referenceId: pay.receiptNumber,
          notes: pay.notes || `Payment received via ${pay.paymentMode}`,
        });
      }
    });

    // Sort chronologically by date
    const allEvents = Array.from(eventsMap.values()).sort((a, b) => {
      const timeDiff = a.date.getTime() - b.date.getTime();
      if (timeDiff !== 0) return timeDiff;
      if (a.type === 'OPENING_BALANCE') return -1;
      if (b.type === 'OPENING_BALANCE') return 1;
      return 0;
    });

    let runningBalance = 0;
    let totalPayable = 0;
    let totalReceived = 0;

    const ledger = allEvents.map((evt) => {
      runningBalance = round2(runningBalance + evt.debit - evt.credit);
      totalPayable = round2(totalPayable + evt.debit);
      totalReceived = round2(totalReceived + evt.credit);
      return {
        ...evt,
        runningBalance: round2(runningBalance),
      };
    });

    const remainingBalance = round2(totalPayable - totalReceived);

    let status = 'UNPAID';
    if (remainingBalance <= 0) {
      status = 'PAID';
    } else if (totalReceived > 0) {
      status = 'PARTIAL';
    }

    return res.json({
      success: true,
      data: {
        party: {
          id: party.id,
          _id: party.id,
          name: party.name,
          phone: party.phone,
          email: party.email,
          address: party.address,
          gstin: party.gstin,
          type: party.type,
          creditLimit: round2(toNumber(party.creditLimit)),
          openingBalance: round2(toNumber(party.openingBalance)),
          openingBalanceType: party.openingBalanceType || 'TO_RECEIVE',
          currentBalance: remainingBalance,
        },
        totalPayable: round2(totalPayable),
        totalReceived: round2(totalReceived),
        remainingBalance: round2(remainingBalance),
        status,
        ledger,
      },
    });
  } catch (error) {
    console.error('Error in getPartyLedgerSummary:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Update party profile and opening balance
 * @route PUT /api/parties/:id
 */
const updateParty = async (req, res) => {
  const { id } = req.params;

  try {
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const party = await basePrisma.party.findFirst({
      where: buildTenantWhere(req, { id }),
    });

    if (!party) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const {
      name,
      type,
      phone,
      email,
      address,
      city,
      gstin,
      creditLimit,
      openingBalance,
      openingBalanceType,
      status,
    } = req.body;

    const updateData = {};
    if (name && String(name).trim()) updateData.name = String(name).trim();
    if (type) {
      const cleanType = String(type).toUpperCase();
      if (['CUSTOMER', 'VENDOR', 'BOTH'].includes(cleanType)) {
        updateData.type = cleanType;
      }
    }
    if (status) {
      const cleanStatus = String(status).toUpperCase();
      if (['ACTIVE', 'INACTIVE'].includes(cleanStatus)) {
        updateData.status = cleanStatus;
      }
    }
    if (phone !== undefined) updateData.phone = format10DigitPhone(phone);
    if (email !== undefined) updateData.email = email ? String(email).trim().toLowerCase() : '';
    if (address !== undefined) {
      updateData.address = address ? String(address).trim() : '';
    } else if (city !== undefined) {
      updateData.address = city ? String(city).trim() : '';
    }
    if (gstin !== undefined) updateData.gstin = gstin ? String(gstin).trim().toUpperCase() : '';
    if (creditLimit !== undefined && creditLimit !== null && String(creditLimit).trim() !== '') {
      updateData.creditLimit = round2(Number(creditLimit) || 0);
    }

    if (openingBalance !== undefined && openingBalance !== null && String(openingBalance).trim() !== '') {
      const oldOpen = round2(toNumber(party.openingBalance));
      const newOpen = round2(Number(openingBalance) || 0);
      const rawOpenType = String(openingBalanceType || party.openingBalanceType || 'RECEIVABLE').toUpperCase();
      const openType = ['TO_RECEIVE', 'TO_PAY', 'RECEIVABLE', 'PAYABLE'].includes(rawOpenType)
        ? rawOpenType
        : 'RECEIVABLE';
      const delta = round2(newOpen - oldOpen);

      updateData.openingBalance = newOpen;
      updateData.openingBalanceType = openType;
      if (delta !== 0) {
        const currentBal = toNumber(party.currentBalance);
        if (openType === 'RECEIVABLE' || openType === 'TO_RECEIVE') {
          updateData.currentBalance = round2(currentBal + delta);
        } else {
          updateData.currentBalance = round2(currentBal - delta);
        }
      }
    }

    const updatedParty = await basePrisma.party.update({
      where: { id: party.id },
      data: updateData,
    });

    return res.json({
      success: true,
      message: 'Party updated successfully',
      party: mapRecord(updatedParty),
    });
  } catch (error) {
    console.error('Error in updateParty:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getParties,
  createParty,
  bulkImportParties,
  migrateBulkParties,
  getPartyById,
  updateParty,
  getPartyLedger,
  getPartyLedgerSummary,
  deleteParty,
};
