const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  buildTenantWhere,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');
const { normalizePaymentMode, resolveActorIds, parseOptionalDate } = require('./paymentController');

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const PARTY_BILL_SELECT = {
  id: true,
  name: true,
  phone: true,
  address: true,
  gstin: true,
  currentBalance: true,
};

const formatHistoricalBill = (row) => {
  if (!row) return row;
  const partyMapped = row.party ? mapRecord(row.party) : undefined;
  return mapRecord(row, {
    ...(partyMapped ? { party: partyMapped, partyId: partyMapped, partyName: partyMapped.name || '' } : {}),
  });
};

const computeBillLineItems = (rawItems = []) => {
  const processedItems = [];
  let calculatedSubtotal = 0;
  let totalBags = 0;
  let totalBillWeight = 0;

  for (const it of rawItems) {
    const desc = it.description || it.particulars || it.productName || it.name || 'Goods Invoiced';
    const bags = Number(it.bags) || 0;
    const qtyPerBag = round2(Number(it.qtyPerBag) || 0);

    let totalWeight = 0;
    if (bags > 0 && qtyPerBag > 0) {
      totalWeight = round2(bags * qtyPerBag);
    } else if (it.totalWeight !== undefined && Number(it.totalWeight) > 0) {
      totalWeight = round2(Number(it.totalWeight));
    } else if (bags > 0) {
      totalWeight = round2(bags);
    } else {
      totalWeight = 1;
    }

    const rawRate = it.rate !== undefined && it.rate !== '' ? it.rate : it.unitPrice !== undefined ? it.unitPrice : it.price;
    const rate = round2(Number(rawRate) || 0);
    let amount =
      it.amount !== undefined && it.amount !== '' && !isNaN(Number(it.amount))
        ? round2(Number(it.amount))
        : round2(totalWeight * rate);

    if (amount === 0 && rate > 0) {
      amount = round2(totalWeight * rate);
    }

    totalBags += bags;
    totalBillWeight = round2(totalBillWeight + totalWeight);
    calculatedSubtotal = round2(calculatedSubtotal + amount);

    processedItems.push({
      description: String(desc).trim(),
      bags,
      qtyPerBag,
      totalWeight,
      rate,
      amount,
    });
  }

  return { processedItems, calculatedSubtotal, totalBags, totalBillWeight };
};

const findBillTxOrOrder = async (tx, req, cleanId) => {
  let bill = null;
  let ledgerTx = null;
  const txUuidCandidate = cleanId.startsWith('TX-') ? cleanId.slice(3) : cleanId;

  if (isValidUuid(cleanId)) {
    bill = await tx.historicalBill.findFirst({
      where: buildTenantWhere(req, { id: cleanId }),
      include: { party: true, items: true },
    });
  }
  if (!bill) {
    bill = await tx.historicalBill.findFirst({
      where: buildTenantWhere(req, {
        billNumber: { equals: cleanId, mode: 'insensitive' },
      }),
      include: { party: true, items: true },
    });
  }

  if (!bill) {
    const txOr = [{ referenceId: { equals: cleanId, mode: 'insensitive' } }];
    if (isValidUuid(txUuidCandidate)) txOr.unshift({ id: txUuidCandidate });
    ledgerTx = await tx.transaction.findFirst({
      where: buildTenantWhere(req, { OR: txOr }),
      include: { party: true },
    });

    if (ledgerTx && ledgerTx.referenceId) {
      bill = await tx.historicalBill.findFirst({
        where: buildTenantWhere(req, {
          billNumber: { equals: ledgerTx.referenceId, mode: 'insensitive' },
        }),
        include: { party: true, items: true },
      });
    }
  }

  return { bill, ledgerTx };
};

const findOrderFallback = async (tx, req, cleanId, ledgerTx) => {
  const refToSearch = ledgerTx && ledgerTx.referenceId ? ledgerTx.referenceId : cleanId;
  const orderOr = [{ orderNumber: { equals: refToSearch, mode: 'insensitive' } }];
  if (isValidUuid(refToSearch)) {
    orderOr.unshift({ id: refToSearch });
  }
  return tx.order.findFirst({
    where: buildTenantWhere(req, { OR: orderOr }),
    include: { party: true, items: { include: { product: true } } },
  });
};

/**
 * @desc Create / Migrate itemized historical bills and sync Bahi-Khata ledger
 * @route POST /api/historical-bills & POST /api/migration/historical-bills
 */
const createHistoricalBills = async (req, res) => {
  try {
    let rawBills = [];
    const defaultPartyId = req.body.partyId || null;

    if (Array.isArray(req.body)) {
      rawBills = req.body;
    } else if (Array.isArray(req.body.bills)) {
      rawBills = req.body.bills;
    } else if (req.body && typeof req.body === 'object' && Array.isArray(req.body.items)) {
      rawBills = [req.body];
    }

    if (!Array.isArray(rawBills) || rawBills.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No bills provided. Please supply an array of historical bills or line items.',
      });
    }

    const { tenant_id, userId } = resolveActorIds(req);
    const savedBills = [];
    const createdTransactions = [];
    const errors = [];

    for (let i = 0; i < rawBills.length; i++) {
      const b = rawBills[i];
      const targetPartyId = b.partyId || defaultPartyId;
      const rawPartyName = b.partyName || b.customerName;

      if (targetPartyId && !isValidUuid(targetPartyId) && (!rawPartyName || !String(rawPartyName).trim())) {
        errors.push({
          row: i + 1,
          bill: b,
          reason: 'Party / Customer could not be determined. Please provide a valid partyId or partyName.',
        });
        continue;
      }

      const rawItems = Array.isArray(b.items) && b.items.length > 0 ? b.items : [b];
      const { processedItems, calculatedSubtotal, totalBags, totalBillWeight } = computeBillLineItems(rawItems);

      const finalSubTotal =
        calculatedSubtotal > 0
          ? calculatedSubtotal
          : round2(Number(b.subTotal || b.totalAmount || 0));
      const rawPay = b.paymentReceived !== undefined && String(b.paymentReceived).trim() !== ''
        ? b.paymentReceived
        : b.paidAmount !== undefined && String(b.paidAmount).trim() !== ''
        ? b.paidAmount
        : b.paid || 0;
      const paymentReceived = round2(Math.max(0, Math.min(Number(rawPay) || 0, finalSubTotal)));
      const balanceDue = round2(Math.max(0, finalSubTotal - paymentReceived));

      let paymentStatus = 'UNPAID';
      if (balanceDue <= 0) {
        paymentStatus = 'PAID';
      } else if (paymentReceived > 0) {
        paymentStatus = 'PARTIAL';
      }

      const billDate = parseOptionalDate(b.date || b.billDate, new Date());
      const rawRef = b.billNumber || b.invoiceNumber || b.refNo;
      const billNumber =
        rawRef && String(rawRef).trim()
          ? String(rawRef).trim().toUpperCase()
          : `HB-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

      const billOutcome = await basePrisma.$transaction(async (tx) => {
        let party = null;
        if (targetPartyId && isValidUuid(targetPartyId)) {
          party = await tx.party.findFirst({
            where: buildTenantWhere(req, { id: String(targetPartyId).trim() }),
          });
        }
        if (!party && rawPartyName && String(rawPartyName).trim()) {
          const cleanName = String(rawPartyName).trim();
          party = await tx.party.findFirst({
            where: buildTenantWhere(req, {
              name: { equals: cleanName, mode: 'insensitive' },
            }),
          });
          if (!party) {
            party = await tx.party.create({
              data: {
                userId,
                tenant_id,
                name: cleanName,
                phone: b.phone ? String(b.phone).trim() : '',
                type: 'CUSTOMER',
                currentBalance: 0,
                status: 'ACTIVE',
              },
            });
          }
        }

        if (!party) {
          return null;
        }

        const savedBill = await tx.historicalBill.create({
          data: {
            userId,
            tenant_id,
            billNumber,
            partyId: party.id,
            date: billDate,
            subTotal: finalSubTotal,
            paymentReceived,
            balanceDue,
            paymentStatus,
            notes:
              b.notes !== undefined && String(b.notes).trim() !== ''
                ? String(b.notes).trim()
                : `Migrated historical register bill (${totalBags} bags, ${totalBillWeight} kg)`,
            items: { create: processedItems },
          },
          include: {
            party: { select: PARTY_BILL_SELECT },
            items: true,
          },
        });

        const txsCreated = [];
        const invTx = await tx.transaction.create({
          data: {
            userId,
            tenant_id,
            partyId: party.id,
            date: billDate,
            type: 'INVOICE',
            debit: finalSubTotal,
            credit: 0,
            paymentMode: 'CASH',
            referenceId: billNumber,
            notes: `Historical bill #${billNumber} - ${processedItems.map((it) => it.description).join(', ')} (${totalBags} bags, ${totalBillWeight} kg)`,
          },
        });
        txsCreated.push(invTx);

        if (paymentReceived > 0) {
          const payTx = await tx.transaction.create({
            data: {
              userId,
              tenant_id,
              partyId: party.id,
              date: billDate,
              type: 'PAYMENT_RECEIVED',
              debit: 0,
              credit: paymentReceived,
              paymentMode: normalizePaymentMode(b.paymentMode, 'CASH'),
              referenceId: `RCP-${billNumber}`,
              notes: `Advance / past payment recorded at time of bill #${billNumber}`,
            },
          });
          txsCreated.push(payTx);
        }

        if (balanceDue > 0) {
          await tx.party.update({
            where: { id: party.id },
            data: { currentBalance: { increment: balanceDue } },
          });
        }

        return { savedBill, txsCreated };
      });

      if (!billOutcome) {
        errors.push({
          row: i + 1,
          bill: b,
          reason: 'Party / Customer could not be determined. Please provide a valid partyId or partyName.',
        });
        continue;
      }

      savedBills.push(formatHistoricalBill(billOutcome.savedBill));
      createdTransactions.push(...billOutcome.txsCreated.map((t) => mapRecord(t)));
    }

    return res.status(201).json({
      success: true,
      message: `Successfully migrated ${savedBills.length} historical itemized bill(s) with full ledger synchronization`,
      bills: savedBills,
      transactionsCount: createdTransactions.length,
      errors: errors.length > 0 ? errors : undefined,
    });
  } catch (error) {
    console.error('Error in createHistoricalBills:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get all itemized historical bills for a party sorted chronologically
 * @route GET /api/parties/:partyId/historical-bills & GET /api/historical-bills/party/:partyId
 */
const getPartyHistoricalBills = async (req, res) => {
  try {
    const { partyId } = req.params;
    if (!isValidUuid(partyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const bills = await basePrisma.historicalBill.findMany({
      where: buildTenantWhere(req, { partyId: String(partyId).trim() }),
      include: {
        party: { select: PARTY_BILL_SELECT },
        items: true,
      },
      orderBy: [{ date: 'desc' }, { createdAt: 'desc' }],
    });

    const formatted = bills.map(formatHistoricalBill);
    return res.json({
      success: true,
      count: formatted.length,
      bills: formatted,
    });
  } catch (error) {
    console.error('Error in getPartyHistoricalBills:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Return structured invoice data formatted for printing / PDF invoice generation
 * @route GET /api/historical-bills/:billId/print-data
 */
const getHistoricalBillPrintData = async (req, res) => {
  const cleanId = String(req.params.billId || '').trim();
  if (!cleanId) {
    return res.status(404).json({ success: false, message: 'Bill / Invoice not found' });
  }

  try {
    const { bill, ledgerTx } = await findBillTxOrOrder(basePrisma, req, cleanId);

    if (bill) {
      const party = bill.party || {};
      const items = bill.items || [];
      const totalBags = items.reduce((sum, it) => sum + toNumber(it.bags, 0), 0);
      const totalWeight = round2(items.reduce((sum, it) => sum + toNumber(it.totalWeight, 0), 0));
      const subTotal = round2(toNumber(bill.subTotal, 0));
      const paymentReceived = round2(toNumber(bill.paymentReceived, 0));
      const balanceDue = round2(toNumber(bill.balanceDue, 0));

      return res.json({
        success: true,
        data: {
          billId: bill.id,
          _id: bill.id,
          billNumber: bill.billNumber,
          invoiceNumber: bill.billNumber,
          date: bill.date,
          formattedDate: new Date(bill.date).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          party: {
            id: party.id,
            _id: party.id,
            name: party.name || 'Valued Customer',
            phone: party.phone || '',
            address: party.address || '',
            gstin: party.gstin || '',
            currentBalance: round2(toNumber(party.currentBalance, 0)),
          },
          items: items.map((it, idx) => ({
            srNo: idx + 1,
            description: it.description || 'Goods Invoiced',
            bags: toNumber(it.bags, 0),
            qtyPerBag: round2(toNumber(it.qtyPerBag, 0)),
            totalWeight: round2(toNumber(it.totalWeight, 0)),
            rate: round2(toNumber(it.rate, 0)),
            amount: round2(toNumber(it.amount, 0)),
          })),
          totalBags,
          totalWeight,
          subTotal,
          paymentReceived,
          balanceDue,
          paymentStatus:
            bill.paymentStatus || (balanceDue <= 0 ? 'PAID' : paymentReceived > 0 ? 'PARTIAL' : 'UNPAID'),
          notes: bill.notes || '',
        },
      });
    }

    const order = await findOrderFallback(basePrisma, req, cleanId, ledgerTx);
    if (order) {
      const party = order.party || {};
      const items = order.items || [];
      const totalBags = items.reduce((sum, it) => sum + toNumber(it.bags, 0), 0);
      const totalWeight = round2(items.reduce((sum, it) => sum + toNumber(it.quantity, 0), 0));
      const orderDate = order.orderDate || order.createdAt;
      const subTotal = round2(toNumber(order.totalAmount, toNumber(order.subtotalAmount, 0)));
      const paymentReceived = round2(toNumber(order.paidAmount, 0));
      const balanceDue = round2(toNumber(order.balanceDue, subTotal));

      return res.json({
        success: true,
        data: {
          billId: order.id,
          _id: order.id,
          billNumber: order.orderNumber,
          invoiceNumber: order.orderNumber,
          date: orderDate,
          formattedDate: new Date(orderDate).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          party: {
            id: party.id,
            _id: party.id,
            name: party.name || 'Valued Customer',
            phone: party.phone || '',
            address: party.address || '',
            gstin: party.gstin || '',
            currentBalance: round2(toNumber(party.currentBalance, 0)),
          },
          items: items.map((it, idx) => ({
            srNo: idx + 1,
            description: it.productName || it.product?.productName || 'Goods Invoiced',
            bags: toNumber(it.bags, 0),
            qtyPerBag: round2(toNumber(it.qtyPerBag, 0)),
            totalWeight: round2(toNumber(it.quantity, 0)),
            rate: round2(toNumber(it.unitPrice, 0)),
            amount: round2(toNumber(it.subtotal, 0)),
          })),
          totalBags,
          totalWeight,
          subTotal,
          paymentReceived,
          balanceDue,
          paymentStatus: order.paymentStatus || 'UNPAID',
          notes: order.dispatchNotes || '',
        },
      });
    }

    if (ledgerTx) {
      const party = ledgerTx.party || {};
      const amt = round2(toNumber(ledgerTx.debit, toNumber(ledgerTx.credit, 0)));
      return res.json({
        success: true,
        data: {
          billId: ledgerTx.id,
          _id: ledgerTx.id,
          billNumber: ledgerTx.referenceId || cleanId,
          invoiceNumber: ledgerTx.referenceId || cleanId,
          date: ledgerTx.date || ledgerTx.createdAt,
          formattedDate: new Date(ledgerTx.date || ledgerTx.createdAt).toLocaleDateString('en-IN', {
            day: '2-digit',
            month: 'short',
            year: 'numeric',
          }),
          party: {
            id: party.id,
            _id: party.id,
            name: party.name || 'Valued Customer',
            phone: party.phone || '',
            address: party.address || '',
            gstin: party.gstin || '',
            currentBalance: round2(toNumber(party.currentBalance, 0)),
          },
          items: [
            {
              srNo: 1,
              description: ledgerTx.notes || 'Invoiced Goods',
              bags: 0,
              qtyPerBag: 0,
              totalWeight: 1,
              rate: amt,
              amount: amt,
            },
          ],
          totalBags: 0,
          totalWeight: 1,
          subTotal: amt,
          paymentReceived: round2(toNumber(ledgerTx.credit, 0)),
          balanceDue: round2(toNumber(ledgerTx.debit, 0)),
          paymentStatus: toNumber(ledgerTx.credit, 0) > 0 ? 'PAID' : 'UNPAID',
          notes: ledgerTx.notes || '',
        },
      });
    }

    return res.status(404).json({ success: false, message: 'Bill / Invoice not found' });
  } catch (error) {
    console.error('Error in getHistoricalBillPrintData:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get single historical bill (with Order/Transaction fallback)
 * @route GET /api/historical-bills/:billId
 */
const getHistoricalBillById = async (req, res) => {
  const cleanId = String(req.params.billId || '').trim();
  if (!cleanId) {
    return res.status(404).json({ success: false, message: 'Historical bill not found' });
  }

  try {
    const { bill, ledgerTx } = await findBillTxOrOrder(basePrisma, req, cleanId);
    if (bill) {
      return res.json({ success: true, bill: formatHistoricalBill(bill) });
    }

    const order = await findOrderFallback(basePrisma, req, cleanId, ledgerTx);
    if (order) {
      const mappedParty = order.party ? mapRecord(order.party) : undefined;
      return res.json({
        success: true,
        bill: {
          id: order.id,
          _id: order.id,
          billNumber: order.orderNumber,
          date: order.orderDate || order.createdAt,
          billDate: order.orderDate || order.createdAt,
          partyId: mappedParty,
          party: mappedParty,
          partyName: mappedParty?.name || '',
          subTotal: round2(toNumber(order.totalAmount, toNumber(order.subtotalAmount, 0))),
          paymentReceived: round2(toNumber(order.paidAmount, 0)),
          balanceDue: round2(toNumber(order.balanceDue, 0)),
          paymentStatus: order.paymentStatus,
          notes: order.dispatchNotes || `Order #${order.orderNumber}`,
          items: (order.items || []).map((it) => ({
            id: it.id,
            _id: it.id,
            description: it.productName || it.product?.productName || 'Goods Invoiced',
            bags: toNumber(it.bags, 0),
            qtyPerBag: round2(toNumber(it.qtyPerBag, 0)),
            totalWeight: round2(toNumber(it.quantity, 1)),
            rate: round2(toNumber(it.unitPrice, 0)),
            amount: round2(toNumber(it.subtotal, 0)),
          })),
        },
      });
    }

    if (ledgerTx) {
      const mappedParty = ledgerTx.party ? mapRecord(ledgerTx.party) : undefined;
      const amt = round2(toNumber(ledgerTx.debit, toNumber(ledgerTx.credit, 0)));
      return res.json({
        success: true,
        bill: {
          id: ledgerTx.id,
          _id: ledgerTx.id,
          billNumber: ledgerTx.referenceId || `TX-${ledgerTx.id}`,
          date: ledgerTx.date || ledgerTx.createdAt,
          billDate: ledgerTx.date || ledgerTx.createdAt,
          partyId: mappedParty,
          party: mappedParty,
          partyName: mappedParty?.name || '',
          subTotal: amt,
          paymentReceived: round2(toNumber(ledgerTx.credit, 0)),
          balanceDue: round2(toNumber(ledgerTx.debit, 0)),
          notes: ledgerTx.notes || '',
          items: [
            {
              id: 1,
              description: ledgerTx.notes || 'Goods Invoiced',
              bags: '',
              qtyPerBag: '',
              totalWeight: 1,
              rate: amt,
              amount: amt,
            },
          ],
        },
      });
    }

    return res.status(404).json({ success: false, message: 'Historical bill not found' });
  } catch (error) {
    console.error('Error in getHistoricalBillById:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Update an existing historical bill (or Order/Transaction fallback) and sync Bahi-Khata ledger
 * @route PUT /api/historical-bills/:billId
 */
const updateHistoricalBill = async (req, res) => {
  const cleanId = String(req.params.billId || '').trim();
  if (!cleanId) {
    return res.status(404).json({ success: false, message: 'Historical bill not found to edit' });
  }

  try {
    const { tenant_id, userId } = resolveActorIds(req);
    const { billNumber, date, items, subTotal, paymentReceived, notes } = req.body;

    const outcome = await basePrisma.$transaction(async (tx) => {
      const { bill, ledgerTx } = await findBillTxOrOrder(tx, req, cleanId);

      if (bill) {
        const oldBillNumber = bill.billNumber;
        const oldBalanceDue = round2(toNumber(bill.balanceDue, 0));

        let processedItems = null;
        let calculatedSubtotal = 0;
        if (Array.isArray(items) && items.length > 0) {
          const computed = computeBillLineItems(items);
          processedItems = computed.processedItems;
          calculatedSubtotal = computed.calculatedSubtotal;
        }

        const finalSubTotal =
          calculatedSubtotal > 0
            ? calculatedSubtotal
            : subTotal !== undefined && String(subTotal).trim() !== '' && !isNaN(Number(subTotal))
            ? round2(Number(subTotal))
            : round2(toNumber(bill.subTotal, 0));

        const rawPay =
          paymentReceived !== undefined && String(paymentReceived).trim() !== ''
            ? paymentReceived
            : toNumber(bill.paymentReceived, 0);
        const finalPaymentReceived = round2(Math.max(0, Math.min(Number(rawPay) || 0, finalSubTotal)));
        const finalBalanceDue = round2(Math.max(0, finalSubTotal - finalPaymentReceived));
        const paymentStatus = finalBalanceDue <= 0 ? 'PAID' : finalPaymentReceived > 0 ? 'PARTIAL' : 'UNPAID';
        const newBillNumber =
          billNumber && String(billNumber).trim() ? String(billNumber).trim().toUpperCase() : oldBillNumber;
        const billDate = parseOptionalDate(date, bill.date);
        const deltaBalance = round2(finalBalanceDue - oldBalanceDue);

        let partyBalance;
        if (bill.partyId && isValidUuid(bill.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: bill.partyId }) });
          if (party) {
            if (deltaBalance !== 0) {
              const updatedParty = await tx.party.update({
                where: { id: party.id },
                data: { currentBalance: { increment: deltaBalance } },
              });
              partyBalance = round2(toNumber(updatedParty.currentBalance, 0));
            } else {
              partyBalance = round2(toNumber(party.currentBalance, 0));
            }
          }
        }

        if (processedItems) {
          await tx.historicalBillItem.deleteMany({ where: { historicalBillId: bill.id } });
        }

        const updatedBill = await tx.historicalBill.update({
          where: { id: bill.id },
          data: {
            billNumber: newBillNumber,
            date: billDate,
            subTotal: finalSubTotal,
            paymentReceived: finalPaymentReceived,
            balanceDue: finalBalanceDue,
            paymentStatus,
            ...(notes !== undefined ? { notes: String(notes) } : {}),
            ...(processedItems ? { items: { create: processedItems } } : {}),
          },
          include: { party: { select: PARTY_BILL_SELECT }, items: true },
        });

        const invTx = await tx.transaction.findFirst({
          where: buildTenantWhere(req, {
            partyId: bill.partyId,
            type: 'INVOICE',
            referenceId: { in: [oldBillNumber, newBillNumber] },
          }),
        });
        if (invTx) {
          await tx.transaction.update({
            where: { id: invTx.id },
            data: {
              referenceId: newBillNumber,
              debit: finalSubTotal,
              date: billDate,
              ...(notes !== undefined ? { notes: String(notes) } : {}),
            },
          });
        } else {
          await tx.transaction.create({
            data: {
              userId: bill.userId || userId,
              tenant_id: bill.tenant_id || tenant_id,
              partyId: bill.partyId,
              date: billDate,
              type: 'INVOICE',
              debit: finalSubTotal,
              credit: 0,
              paymentMode: 'CASH',
              referenceId: newBillNumber,
              notes: notes !== undefined ? String(notes) : `Historical bill #${newBillNumber}`,
            },
          });
        }

        const payTx = await tx.transaction.findFirst({
          where: buildTenantWhere(req, {
            partyId: bill.partyId,
            type: 'PAYMENT_RECEIVED',
            referenceId: { in: [`RCP-${oldBillNumber}`, `RCP-${newBillNumber}`] },
          }),
        });
        if (finalPaymentReceived > 0) {
          if (payTx) {
            await tx.transaction.update({
              where: { id: payTx.id },
              data: {
                referenceId: `RCP-${newBillNumber}`,
                credit: finalPaymentReceived,
                date: billDate,
              },
            });
          } else {
            await tx.transaction.create({
              data: {
                userId: bill.userId || userId,
                tenant_id: bill.tenant_id || tenant_id,
                partyId: bill.partyId,
                date: billDate,
                type: 'PAYMENT_RECEIVED',
                debit: 0,
                credit: finalPaymentReceived,
                paymentMode: 'CASH',
                referenceId: `RCP-${newBillNumber}`,
                notes: `Advance / past payment recorded at time of bill #${newBillNumber}`,
              },
            });
          }
        } else if (payTx) {
          await tx.transaction.delete({ where: { id: payTx.id } });
        }

        return {
          message: `Historical bill #${newBillNumber} updated and Bahi-Khata ledger synchronized successfully`,
          bill: formatHistoricalBill(updatedBill),
          partyBalance,
        };
      }

      // Order fallback
      const order = await findOrderFallback(tx, req, cleanId, ledgerTx);
      if (order) {
        const oldOrderNumber = order.orderNumber;
        const oldBalanceDue = round2(toNumber(order.balanceDue, 0));
        const newBillNumber = billNumber && String(billNumber).trim() ? String(billNumber).trim() : oldOrderNumber;

        let newItems = null;
        let calculatedSubtotal = 0;
        if (Array.isArray(items) && items.length > 0) {
          newItems = items.map((it) => {
            const desc = String(it.description || it.productName || 'Goods Invoiced').trim();
            const wt = Number(it.totalWeight) || Number(it.quantity) || 1;
            const rate = Number(it.rate) || Number(it.unitPrice) || 0;
            const amt =
              it.amount !== undefined && !isNaN(Number(it.amount)) && Number(it.amount) > 0
                ? round2(Number(it.amount))
                : round2(wt * rate);
            calculatedSubtotal = round2(calculatedSubtotal + amt);
            return {
              productName: desc,
              quantity: wt,
              unitPrice: rate,
              unit: 'Kg',
              subtotal: amt,
            };
          });
        }

        const finalSubTotal =
          subTotal !== undefined && !isNaN(Number(subTotal)) && Number(subTotal) > 0
            ? round2(Number(subTotal))
            : calculatedSubtotal > 0
            ? calculatedSubtotal
            : round2(toNumber(order.totalAmount, 0));

        const newPaidAmount =
          paymentReceived !== undefined && String(paymentReceived).trim() !== '' && !isNaN(Number(paymentReceived))
            ? round2(Math.min(Math.max(0, Number(paymentReceived)), finalSubTotal))
            : round2(toNumber(order.paidAmount, 0));
        const newBalanceDue = round2(Math.max(0, finalSubTotal - newPaidAmount));
        const newPaymentStatus = newBalanceDue <= 0 ? 'PAID' : newPaidAmount > 0 ? 'PARTIAL' : 'UNPAID';
        const deltaBalance = round2(newBalanceDue - oldBalanceDue);

        if (newItems) {
          await tx.orderItem.deleteMany({ where: { orderId: order.id } });
        }

        const updatedOrder = await tx.order.update({
          where: { id: order.id },
          data: {
            orderNumber: newBillNumber,
            totalAmount: finalSubTotal,
            subtotalAmount: finalSubTotal,
            paidAmount: newPaidAmount,
            balanceDue: newBalanceDue,
            paymentStatus: newPaymentStatus,
            ...(notes !== undefined ? { dispatchNotes: String(notes) } : {}),
            ...(date && String(date).trim() ? { orderDate: parseOptionalDate(date, order.orderDate) } : {}),
            ...(newItems ? { items: { create: newItems } } : {}),
          },
          include: { party: true, items: true },
        });

        let partyBalance;
        if (order.partyId && isValidUuid(order.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: order.partyId }) });
          if (party) {
            if (deltaBalance !== 0) {
              const up = await tx.party.update({
                where: { id: party.id },
                data: { currentBalance: { increment: deltaBalance } },
              });
              partyBalance = round2(toNumber(up.currentBalance, 0));
            } else {
              partyBalance = round2(toNumber(party.currentBalance, 0));
            }
          }
        }

        await tx.transaction.updateMany({
          where: buildTenantWhere(req, {
            partyId: order.partyId,
            type: 'INVOICE',
            referenceId: { in: [oldOrderNumber, newBillNumber] },
          }),
          data: {
            referenceId: newBillNumber,
            debit: finalSubTotal,
            ...(date && String(date).trim() ? { date: parseOptionalDate(date, order.orderDate) } : {}),
            ...(notes !== undefined ? { notes: String(notes) } : {}),
          },
        });

        return {
          message: `Invoice #${newBillNumber} updated and Bahi-Khata ledger synchronized successfully`,
          bill: mapRecord(updatedOrder),
          partyBalance,
        };
      }

      // Standalone Transaction fallback
      if (ledgerTx) {
        const oldDebit = round2(toNumber(ledgerTx.debit, 0));
        const oldRef = ledgerTx.referenceId || `TX-${ledgerTx.id}`;
        const newBillNumber = billNumber && String(billNumber).trim() ? String(billNumber).trim() : oldRef;
        const finalSubTotal =
          subTotal !== undefined && !isNaN(Number(subTotal)) && Number(subTotal) > 0
            ? round2(Number(subTotal))
            : oldDebit;
        const delta = round2(finalSubTotal - oldDebit);

        const updatedTx = await tx.transaction.update({
          where: { id: ledgerTx.id },
          data: {
            referenceId: newBillNumber,
            debit: finalSubTotal,
            ...(date && String(date).trim() ? { date: parseOptionalDate(date, ledgerTx.date) } : {}),
            ...(notes !== undefined ? { notes: String(notes) } : {}),
          },
        });

        let partyBalance;
        if (delta !== 0 && ledgerTx.partyId && isValidUuid(ledgerTx.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: ledgerTx.partyId }) });
          if (party) {
            const up = await tx.party.update({
              where: { id: party.id },
              data: { currentBalance: { increment: delta } },
            });
            partyBalance = round2(toNumber(up.currentBalance, 0));
          }
        }

        return {
          message: `Invoice #${newBillNumber} updated and Bahi-Khata ledger synchronized successfully`,
          bill: {
            id: updatedTx.id,
            _id: updatedTx.id,
            billNumber: newBillNumber,
            date: updatedTx.date,
            subTotal: finalSubTotal,
            partyId: updatedTx.partyId,
          },
          partyBalance,
        };
      }

      throw new HttpError(404, 'Historical bill not found to edit');
    });

    return res.json({
      success: true,
      message: outcome.message,
      bill: outcome.bill,
      partyBalance: outcome.partyBalance,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Historical bill not found to edit' });
    }
    console.error('Error in updateHistoricalBill:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete an existing historical bill (or Order/Transaction fallback), revert party balance & ledger
 * @route DELETE /api/historical-bills/:billId
 */
const deleteHistoricalBill = async (req, res) => {
  const cleanId = String(req.params.billId || '').trim();
  if (!cleanId) {
    return res.status(404).json({ success: false, message: 'Historical bill not found' });
  }

  try {
    const outcome = await basePrisma.$transaction(async (tx) => {
      const { bill, ledgerTx } = await findBillTxOrOrder(tx, req, cleanId);

      if (bill) {
        const targetBillNumber = bill.billNumber;
        const balanceDue = round2(toNumber(bill.balanceDue, 0));
        let updatedBalance;

        if (bill.partyId && isValidUuid(bill.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: bill.partyId }) });
          if (party) {
            if (balanceDue > 0) {
              const up = await tx.party.update({
                where: { id: party.id },
                data: { currentBalance: { decrement: balanceDue } },
              });
              updatedBalance = round2(toNumber(up.currentBalance, 0));
            } else {
              updatedBalance = round2(toNumber(party.currentBalance, 0));
            }
          }
        }

        await tx.historicalBill.delete({ where: { id: bill.id } });
        await tx.transaction.deleteMany({
          where: buildTenantWhere(req, {
            partyId: bill.partyId,
            OR: [
              { referenceId: { equals: targetBillNumber, mode: 'insensitive' } },
              { referenceId: { equals: `RCP-${targetBillNumber}`, mode: 'insensitive' } },
            ],
          }),
        });

        return {
          message: `Historical bill #${targetBillNumber} deleted and ledger restored successfully`,
          partyBalance: updatedBalance,
        };
      }

      const order = await findOrderFallback(tx, req, cleanId, ledgerTx);
      if (order) {
        const allocCount = await tx.paymentAllocation.count({ where: { orderId: order.id } });
        if (allocCount > 0) {
          throw new HttpError(
            400,
            'Cannot delete invoice with linked payment allocations. Reverse or delete the payment receipt first.'
          );
        }

        // Restore product stock for dispatch order items
        if (Array.isArray(order.items) && order.items.length > 0) {
          for (const item of order.items) {
            if (item.productId && isValidUuid(item.productId)) {
              const restoreQty = Math.round((toNumber(item.quantity, 0) + Number.EPSILON) * 10000) / 10000;
              if (restoreQty > 0) {
                await tx.product.updateMany({
                  where: buildTenantWhere(req, { id: item.productId }),
                  data: { stockQuantity: { increment: restoreQty } },
                });
              }
            }
          }
        }

        const revertAmount = round2(toNumber(order.balanceDue, 0));
        let updatedBalance;
        if (order.partyId && isValidUuid(order.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: order.partyId }) });
          if (party) {
            if (revertAmount > 0) {
              const up = await tx.party.update({
                where: { id: party.id },
                data: { currentBalance: { decrement: revertAmount } },
              });
              updatedBalance = round2(toNumber(up.currentBalance, 0));
            } else {
              updatedBalance = round2(toNumber(party.currentBalance, 0));
            }
          }
        }

        await tx.transaction.deleteMany({
          where: buildTenantWhere(req, {
            partyId: order.partyId,
            referenceId: { in: [order.orderNumber, `SETTLE-${order.orderNumber}`] },
          }),
        });
        await tx.order.delete({ where: { id: order.id } });

        return {
          message: `Order invoice #${order.orderNumber} deleted and ledger restored successfully`,
          partyBalance: updatedBalance,
        };
      }

      if (ledgerTx) {
        const debitAmount = round2(toNumber(ledgerTx.debit, 0));
        const creditAmount = round2(toNumber(ledgerTx.credit, 0));
        const netRevert = round2(creditAmount - debitAmount);
        let updatedBalance;

        if (ledgerTx.partyId && isValidUuid(ledgerTx.partyId)) {
          const party = await tx.party.findFirst({ where: buildTenantWhere(req, { id: ledgerTx.partyId }) });
          if (party) {
            if (netRevert !== 0) {
              const up = await tx.party.update({
                where: { id: party.id },
                data: { currentBalance: { increment: netRevert } },
              });
              updatedBalance = round2(toNumber(up.currentBalance, 0));
            } else {
              updatedBalance = round2(toNumber(party.currentBalance, 0));
            }
          }
        }

        await tx.transaction.delete({ where: { id: ledgerTx.id } });

        return {
          message: `Ledger entry #${ledgerTx.referenceId || ledgerTx.id} deleted and balance restored successfully`,
          partyBalance: updatedBalance,
        };
      }

      throw new HttpError(404, 'Historical bill not found');
    });

    return res.json({
      success: true,
      message: outcome.message,
      partyBalance: outcome.partyBalance,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Historical bill not found' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete record because it is referenced by existing payment records.',
      });
    }
    console.error('Error in deleteHistoricalBill:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createHistoricalBills,
  getPartyHistoricalBills,
  getHistoricalBillPrintData,
  getHistoricalBillById,
  updateHistoricalBill,
  deleteHistoricalBill,
};
