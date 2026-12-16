const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  buildCaseInsensitiveSearch,
  buildTenantWhere,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');

const PARTY_SUMMARY_SELECT = {
  id: true,
  name: true,
  phone: true,
  gstin: true,
  email: true,
  address: true,
};

const resolveActorIds = (req) => ({
  tenant_id: isValidUuid(req.tenantId) ? String(req.tenantId).trim() : null,
  userId: isValidUuid(req.userId) ? String(req.userId).trim() : null,
});

const parseOptionalDate = (val, fallback = new Date()) => {
  if (!val || !String(val).trim()) return fallback;
  const parsed = new Date(val);
  return isNaN(parsed.getTime()) ? fallback : parsed;
};

const parseOptionalNumber = (val, fallback = 0) => {
  if (val === undefined || val === null || String(val).trim() === '') return fallback;
  const num = Number(val);
  return isNaN(num) ? fallback : num;
};

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

/**
 * @desc Create new dispatch invoice & deduct stock for authenticated user
 * @route POST /api/orders
 */
const createOrder = async (req, res) => {
  try {
    const {
      partyId: rawPartyId,
      party: rawParty,
      orderDate,
      items,
      taxRate,
      gstRate,
      discount,
      dispatchNotes,
      notes,
      paidAmount,
    } = req.body;

    const resolvedPartyId = rawPartyId ?? rawParty;
    if (!resolvedPartyId || !Array.isArray(items) || items.length === 0) {
      return res.status(400).json({ success: false, message: 'Party ID and at least one order item are required' });
    }

    if (!isValidUuid(resolvedPartyId)) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    const resolvedTaxRate =
      taxRate !== undefined && taxRate !== null && String(taxRate).trim() !== '' ? taxRate : gstRate;
    const resolvedNotes =
      dispatchNotes !== undefined && dispatchNotes !== null && String(dispatchNotes).trim() !== ''
        ? dispatchNotes
        : notes;

    const cleanTaxRate = parseOptionalNumber(resolvedTaxRate, 18);
    const cleanDiscount = round2(Math.max(0, parseOptionalNumber(discount, 0)));
    if (cleanTaxRate < 0) {
      return res.status(400).json({ success: false, message: 'Tax rate cannot be negative' });
    }

    const { tenant_id, userId } = resolveActorIds(req);
    const parsedOrderDate = parseOptionalDate(orderDate, new Date());
    const cleanNotes = resolvedNotes ? String(resolvedNotes).trim() : '';

    const newOrderData = await basePrisma.$transaction(async (tx) => {
      const party = await tx.party.findFirst({
        where: buildTenantWhere(req, { id: String(resolvedPartyId).trim() }),
      });

      if (!party) {
        throw new HttpError(404, 'Party not found');
      }

      let subtotalAmount = 0;
      const processedItems = [];

      for (const item of items) {
        const itemProductId = item?.productId ?? item?.product;
        if (!itemProductId || !isValidUuid(itemProductId)) {
          throw new HttpError(404, `Product not found: ${itemProductId}`);
        }

        const product = await tx.product.findFirst({
          where: buildTenantWhere(req, { id: String(itemProductId).trim() }),
        });

        if (!product) {
          throw new HttpError(404, `Product not found: ${itemProductId}`);
        }

        const rawItemQty =
          item?.quantity !== undefined && item?.quantity !== null && String(item.quantity).trim() !== ''
            ? item.quantity
            : item?.qty;
        const reqQty = Math.round((Number(rawItemQty) + Number.EPSILON) * 10000) / 10000;
        if (isNaN(reqQty) || reqQty <= 0) {
          throw new HttpError(400, `Quantity must be greater than 0 for item '${product.productName}'`);
        }

        // Conditional atomic stock decrement prevents negative stock under concurrent requests
        const stockUpdate = await tx.product.updateMany({
          where: buildTenantWhere(req, {
            id: product.id,
            stockQuantity: { gte: reqQty },
          }),
          data: {
            stockQuantity: { decrement: reqQty },
          },
        });

        if (stockUpdate.count === 0) {
          const latestProduct = await tx.product.findFirst({
            where: buildTenantWhere(req, { id: product.id }),
          });
          const latestStock = latestProduct ? toNumber(latestProduct.stockQuantity) : 0;
          throw new HttpError(
            400,
            `Insufficient stock for product '${product.productName}'. Available: ${latestStock}, Requested: ${reqQty}`
          );
        }

        const rawUnitPrice =
          item?.unitPrice !== undefined && item?.unitPrice !== null && String(item.unitPrice).trim() !== ''
            ? item.unitPrice
            : item?.rate !== undefined && item?.rate !== null && String(item.rate).trim() !== ''
            ? item.rate
            : toNumber(product.unitPrice);
        const itemRate = round2(Number(rawUnitPrice) || 0);
        const itemSubtotal = round2(reqQty * itemRate);
        subtotalAmount = round2(subtotalAmount + itemSubtotal);

        const itemBags = parseOptionalNumber(item?.bags, 0);
        const itemQtyPerBag = round2(parseOptionalNumber(item?.qtyPerBag, 0));

        processedItems.push({
          productId: product.id,
          productName: product.productName,
          bags: itemBags,
          qtyPerBag: itemQtyPerBag,
          quantity: reqQty,
          unitPrice: itemRate,
          unit: product.unit || 'Kg',
          subtotal: itemSubtotal,
        });
      }

      const taxableAmount = round2(Math.max(subtotalAmount - cleanDiscount, 0));
      const taxAmount = round2((taxableAmount * cleanTaxRate) / 100);
      const totalAmount = round2(taxableAmount + taxAmount);

      const rawPaidAmount = round2(Math.max(0, parseOptionalNumber(paidAmount, 0)));
      const cleanPaidAmount = round2(Math.min(rawPaidAmount, totalAmount));
      const balanceDue = round2(Math.max(totalAmount - cleanPaidAmount, 0));
      let paymentStatus = 'UNPAID';
      if (cleanPaidAmount > 0 && balanceDue === 0) {
        paymentStatus = 'PAID';
      } else if (cleanPaidAmount > 0) {
        paymentStatus = 'PARTIAL';
      }

      const orderNumber = `INV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

      const createdOrder = await tx.order.create({
        data: {
          userId,
          tenant_id,
          orderNumber,
          partyId: party.id,
          orderDate: parsedOrderDate,
          subtotalAmount,
          taxRate: cleanTaxRate,
          taxAmount,
          totalAmount,
          paidAmount: cleanPaidAmount,
          balanceDue,
          paymentStatus,
          dispatchNotes: cleanNotes,
          items: {
            create: processedItems,
          },
        },
        include: {
          party: { select: PARTY_SUMMARY_SELECT },
          items: { include: { product: true } },
        },
      });

      // Atomically update Party Current Outstanding Balance
      if (balanceDue > 0) {
        await tx.party.update({
          where: { id: party.id },
          data: {
            currentBalance: { increment: balanceDue },
          },
        });
      }

      // Record in Bahi-Khata ledger as INVOICE transaction
      const totalBags = processedItems.reduce((acc, it) => acc + (it.bags || 0), 0);
      const totalQty = round2(processedItems.reduce((acc, it) => acc + (it.quantity || 0), 0));
      const itemsDesc = processedItems.map((it) => it.productName).join(', ');
      const autoNotes =
        totalBags > 0
          ? `Invoice for order #${orderNumber} - ${itemsDesc} (${totalBags} bags, ${totalQty} kg)`
          : `Invoice for order #${orderNumber} - ${itemsDesc} (${totalQty} kg)`;

      await tx.transaction.create({
        data: {
          userId,
          tenant_id,
          partyId: party.id,
          date: parsedOrderDate,
          type: 'INVOICE',
          debit: totalAmount,
          credit: 0,
          paymentMode: 'CASH',
          referenceId: orderNumber,
          notes: cleanNotes || autoNotes,
        },
      });

      if (cleanPaidAmount > 0) {
        await tx.transaction.create({
          data: {
            userId,
            tenant_id,
            partyId: party.id,
            date: parsedOrderDate,
            type: 'PAYMENT_RECEIVED',
            debit: 0,
            credit: cleanPaidAmount,
            paymentMode: 'CASH',
            referenceId: `SETTLE-${orderNumber}`,
            notes: `Initial payment received for invoice #${orderNumber}`,
          },
        });
      }

      return createdOrder;
    });

    return res.status(201).json({
      success: true,
      message: 'Dispatch Order & Invoice generated successfully',
      order: mapRecord(newOrderData),
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    console.error('Error in createOrder:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get list of orders for authenticated user
 * @route GET /api/orders
 */
const getOrders = async (req, res) => {
  try {
    const { partyId, paymentStatus, status, search, startDate, endDate } = req.query || {};
    const extra = {};

    if (partyId && String(partyId).trim() !== '') {
      if (!isValidUuid(partyId)) {
        return res.json({ success: true, count: 0, orders: [] });
      }
      extra.partyId = String(partyId).trim();
    }

    const statusInput = paymentStatus !== undefined && String(paymentStatus).trim() !== '' ? paymentStatus : status;
    if (statusInput && String(statusInput).toUpperCase() !== 'ALL' && String(statusInput).trim() !== '') {
      const cleanStatus = String(statusInput).toUpperCase().trim();
      if (['UNPAID', 'PARTIAL', 'PAID'].includes(cleanStatus)) {
        extra.paymentStatus = cleanStatus;
      }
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
      if (Object.keys(dateFilter).length > 0) {
        extra.orderDate = dateFilter;
      }
    }

    if (search && String(search).trim()) {
      const q = String(search).trim();
      extra.OR = [
        ...buildCaseInsensitiveSearch(q, ['orderNumber', 'dispatchNotes']),
        { party: { name: { contains: q, mode: 'insensitive' } } },
      ];
    }

    const orders = await basePrisma.order.findMany({
      where: buildTenantWhere(req, extra),
      include: {
        party: { select: PARTY_SUMMARY_SELECT },
        items: { include: { product: true } },
      },
      orderBy: { orderDate: 'desc' },
    });

    const mapped = mapRecord(orders);
    return res.json({ success: true, count: mapped.length, orders: mapped });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get single order by ID
 * @route GET /api/orders/:id
 */
const getOrderById = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Order invoice not found' });
    }

    const order = await basePrisma.order.findFirst({
      where: buildTenantWhere(req, { id: String(id).trim() }),
      include: {
        party: true,
        items: { include: { product: true } },
      },
    });

    if (!order) {
      return res.status(404).json({ success: false, message: 'Order invoice not found' });
    }

    return res.json({ success: true, order: mapRecord(order) });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Cancel & Delete dispatch order/invoice, restoring stock and party balance
 * @route DELETE /api/orders/:id
 */
const deleteOrder = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Order invoice not found' });
    }

    const orderNumber = await basePrisma.$transaction(async (tx) => {
      const targetOrder = await tx.order.findFirst({
        where: buildTenantWhere(req, { id: String(id).trim() }),
        include: { items: true },
      });

      if (!targetOrder) {
        throw new HttpError(404, 'Order invoice not found');
      }

      const allocCount = await tx.paymentAllocation.count({
        where: { orderId: targetOrder.id },
      });
      if (allocCount > 0) {
        throw new HttpError(
          400,
          'Cannot delete invoice with linked payment allocations. Reverse or delete the payment receipt first.'
        );
      }

      // Restore stock atomically for all line items
      if (Array.isArray(targetOrder.items) && targetOrder.items.length > 0) {
        for (const item of targetOrder.items) {
          if (item.productId && isValidUuid(item.productId)) {
            const product = await tx.product.findFirst({
              where: buildTenantWhere(req, { id: item.productId }),
            });
            if (product) {
              const restoreQty = Math.round((toNumber(item.quantity) + Number.EPSILON) * 10000) / 10000;
              if (restoreQty > 0) {
                await tx.product.update({
                  where: { id: product.id },
                  data: { stockQuantity: { increment: restoreQty } },
                });
              }
            }
          }
        }
      }

      // Atomically revert Party balance
      if (targetOrder.partyId && isValidUuid(targetOrder.partyId)) {
        const party = await tx.party.findFirst({
          where: buildTenantWhere(req, { id: targetOrder.partyId }),
        });
        if (party) {
          const revertAmt = round2(toNumber(targetOrder.balanceDue));
          if (revertAmt > 0) {
            await tx.party.update({
              where: { id: party.id },
              data: { currentBalance: { decrement: revertAmt } },
            });
          }
        }
      }

      // Remove matching Bahi-Khata ledger entries if present
      await tx.transaction.deleteMany({
        where: buildTenantWhere(req, {
          partyId: targetOrder.partyId,
          type: { in: ['INVOICE', 'PAYMENT_RECEIVED'] },
          referenceId: { in: [targetOrder.orderNumber, `SETTLE-${targetOrder.orderNumber}`] },
        }),
      });

      // Delete order (OrderItem rows cascade automatically via schema onDelete: Cascade)
      await tx.order.delete({
        where: { id: targetOrder.id },
      });

      return targetOrder.orderNumber;
    });

    return res.json({
      success: true,
      message: `Invoice #${orderNumber} successfully canceled and deleted. Stock and party balance restored.`,
    });
  } catch (error) {
    if (error instanceof HttpError) {
      return res.status(error.status).json({ success: false, message: error.message });
    }
    if (error.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Order invoice not found' });
    }
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete invoice because it is referenced by existing payment records.',
      });
    }
    console.error('Error in deleteOrder:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Bulk import past / historical sales orders and invoices from Excel / Manual sheet
 * @route POST /api/orders/bulk-import
 */
const bulkImportOrders = async (req, res) => {
  try {
    const { orders = [], adjustPartyBalance = true } = req.body;
    const { tenant_id, userId } = resolveActorIds(req);

    if (!Array.isArray(orders) || orders.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No order records provided. Please supply an array of historical orders.',
      });
    }

    let createdCount = 0;
    let failedCount = 0;
    const errors = [];
    const processedOrders = [];

    for (let i = 0; i < orders.length; i++) {
      const row = orders[i];
      const rawParty = row.partyName || row.party || row.customerName || row.clientName || row.partyId;
      const rawTotal = row.totalAmount !== undefined ? row.totalAmount : row.amount || row.billAmount || row.subtotalAmount;

      if (!rawParty || rawTotal === undefined || String(rawTotal).trim() === '' || isNaN(Number(rawTotal))) {
        failedCount++;
        errors.push({
          row: i + 1,
          item: row,
          reason: 'Customer/Party name and valid total bill amount are required',
        });
        continue;
      }

      const totalAmount = round2(Number(rawTotal));
      const rawPaid = row.paidAmount !== undefined ? row.paidAmount : row.receivedAmount || row.paid || 0;
      const paidAmount = round2(Math.min(Math.max(Number(rawPaid) || 0, 0), totalAmount));
      const balanceDue = round2(Math.max(totalAmount - paidAmount, 0));

      let paymentStatus = 'UNPAID';
      if (balanceDue <= 0) {
        paymentStatus = 'PAID';
      } else if (paidAmount > 0) {
        paymentStatus = 'PARTIAL';
      }

      const orderDate = parseOptionalDate(row.orderDate || row.date || row.billDate, new Date());
      const rawOrderNumber = row.orderNumber || row.invoiceNumber || row.billNo || row.invoiceNo;
      const orderNumber =
        rawOrderNumber && String(rawOrderNumber).trim()
          ? String(rawOrderNumber).trim().toUpperCase()
          : `HIST-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

      const partySearchStr = String(rawParty).trim();
      const notes = row.dispatchNotes || row.notes || 'Imported from historical register / Excel';

      let itemsData = [];
      if (Array.isArray(row.items) && row.items.length > 0) {
        itemsData = row.items.map((it) => {
          const q = Number(it.quantity) || 1;
          const up = round2(Number(it.unitPrice || it.rate || totalAmount));
          return {
            productName: it.productName || it.name || 'Goods Item',
            bags: parseOptionalNumber(it.bags, 0),
            qtyPerBag: round2(parseOptionalNumber(it.qtyPerBag, 0)),
            quantity: q,
            unitPrice: up,
            unit: it.unit || 'Pieces',
            subtotal: round2(Number(it.subtotal || q * up)),
          };
        });
      } else {
        const itemDesc = row.itemDescription || row.productName || row.description || 'Historical Dispatch Bill';
        itemsData = [
          {
            productName: String(itemDesc).trim(),
            bags: 0,
            qtyPerBag: 0,
            quantity: Number(row.quantity) || 1,
            unitPrice: totalAmount,
            unit: row.unit || 'Pieces',
            subtotal: totalAmount,
          },
        ];
      }

      const createdOrder = await basePrisma.$transaction(async (tx) => {
        let party = null;
        if (isValidUuid(partySearchStr)) {
          party = await tx.party.findFirst({
            where: buildTenantWhere(req, { id: partySearchStr }),
          });
        }
        if (!party) {
          party = await tx.party.findFirst({
            where: buildTenantWhere(req, {
              name: { equals: partySearchStr, mode: 'insensitive' },
            }),
          });
        }
        if (!party) {
          party = await tx.party.create({
            data: {
              userId,
              tenant_id,
              name: partySearchStr,
              type: 'CUSTOMER',
              phone: row.phone ? String(row.phone).trim() : '',
              gstin: row.gstin ? String(row.gstin).trim().toUpperCase() : '',
              currentBalance: 0,
              status: 'ACTIVE',
            },
          });
        }

        const newOrder = await tx.order.create({
          data: {
            userId,
            tenant_id,
            orderNumber,
            partyId: party.id,
            orderDate,
            subtotalAmount: totalAmount,
            taxRate: parseOptionalNumber(row.taxRate, 0),
            taxAmount: round2(parseOptionalNumber(row.taxAmount, 0)),
            totalAmount,
            paidAmount,
            balanceDue,
            paymentStatus,
            dispatchNotes: notes,
            items: {
              create: itemsData,
            },
          },
          include: {
            party: { select: PARTY_SUMMARY_SELECT },
            items: true,
          },
        });

        if (adjustPartyBalance && balanceDue > 0) {
          await tx.party.update({
            where: { id: party.id },
            data: { currentBalance: { increment: balanceDue } },
          });
        }

        await tx.transaction.create({
          data: {
            userId,
            tenant_id,
            partyId: party.id,
            date: orderDate,
            type: 'INVOICE',
            debit: totalAmount,
            credit: 0,
            paymentMode: 'CASH',
            referenceId: orderNumber,
            notes: notes || `Historical Invoice #${orderNumber}`,
          },
        });

        if (paidAmount > 0) {
          await tx.transaction.create({
            data: {
              userId,
              tenant_id,
              partyId: party.id,
              date: orderDate,
              type: 'PAYMENT_RECEIVED',
              debit: 0,
              credit: paidAmount,
              paymentMode: 'CASH',
              referenceId: `SETTLE-${orderNumber}`,
              notes: `Old payment received against #${orderNumber}`,
            },
          });
        }

        return newOrder;
      });

      processedOrders.push(mapRecord(createdOrder));
      createdCount++;
    }

    return res.status(200).json({
      success: true,
      message: `Successfully imported ${createdCount} historical orders/bills (${failedCount} skipped).`,
      stats: {
        total: orders.length,
        created: createdCount,
        failed: failedCount,
      },
      errors,
      orders: processedOrders,
    });
  } catch (error) {
    console.error('Error in bulkImportOrders:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createOrder,
  bulkImportOrders,
  getOrders,
  getOrderById,
  deleteOrder,
};
