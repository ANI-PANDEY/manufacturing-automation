const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Party = require('../models/Party');
const Transaction = require('../models/Transaction');
const store = require('../utils/inMemoryStore');
const { round2 } = require('../utils/mathUtils');

/**
 * Atomically apply an approved PaymentTransaction to Order(s), Party balance, and Transaction ledger.
 */
const executePaymentReconciliation = async ({
  paymentDoc,
  party,
  allocationType = 'FIFO',
  targetOrderId = null,
  userFilter = {},
  userId,
  session = null,
}) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
  let unallocatedAmount = round2(Number(paymentDoc.amountPaid) || 0);
  const allocations = [];

  if (allocationType === 'SPECIFIC_ORDER' && targetOrderId) {
    let targetOrder = null;
    if (isDbConnected && mongoose.Types.ObjectId.isValid(targetOrderId)) {
      targetOrder = await Order.findOne({ _id: targetOrderId, party: party._id, ...userFilter }).session(session || null);
    }
    if (!targetOrder) {
      targetOrder = store.orders.find((o) => String(o._id) === String(targetOrderId));
    }

    if (targetOrder) {
      const allocAmount = round2(Math.min(unallocatedAmount, targetOrder.balanceDue));
      targetOrder.paidAmount = round2(targetOrder.paidAmount + allocAmount);
      targetOrder.balanceDue = round2(targetOrder.balanceDue - allocAmount);
      targetOrder.paymentStatus = targetOrder.balanceDue <= 0 ? 'PAID' : 'PARTIAL';

      if (isDbConnected && typeof targetOrder.save === 'function') {
        await targetOrder.save({ session: session || null });
      }
      allocations.push({
        order: targetOrder._id,
        orderNumber: targetOrder.orderNumber,
        amountAllocated: allocAmount,
      });
      unallocatedAmount = round2(unallocatedAmount - allocAmount);
    }
  }

  if (unallocatedAmount > 0) {
    let openOrders = [];
    if (isDbConnected) {
      openOrders = await Order.find({
        party: party._id,
        paymentStatus: { $in: ['UNPAID', 'PARTIAL'] },
        approvalStatus: { $nin: ['PENDING_APPROVAL', 'REJECTED'] },
        ...userFilter,
      })
        .sort({ orderDate: 1 })
        .session(session || null);
    } else {
      openOrders = store.orders
        .filter(
          (o) =>
            String(o.party) === String(party._id) &&
            (o.paymentStatus === 'UNPAID' || o.paymentStatus === 'PARTIAL') &&
            o.approvalStatus !== 'PENDING_APPROVAL' &&
            o.approvalStatus !== 'REJECTED'
        )
        .sort((a, b) => new Date(a.orderDate) - new Date(b.orderDate));
    }

    for (const order of openOrders) {
      if (unallocatedAmount <= 0) break;
      const allocAmount = round2(Math.min(unallocatedAmount, order.balanceDue));
      if (allocAmount > 0) {
        order.paidAmount = round2(order.paidAmount + allocAmount);
        order.balanceDue = round2(order.balanceDue - allocAmount);
        order.paymentStatus = order.balanceDue <= 0 ? 'PAID' : 'PARTIAL';

        if (isDbConnected && typeof order.save === 'function') {
          await order.save({ session: session || null });
        }
        allocations.push({
          order: order._id,
          orderNumber: order.orderNumber,
          amountAllocated: allocAmount,
        });
        unallocatedAmount = round2(unallocatedAmount - allocAmount);
      }
    }
  }

  paymentDoc.allocations = allocations;

  const previousBalance = Number(party.currentBalance) || 0;
  const nextBalance = round2(previousBalance - Number(paymentDoc.amountPaid));
  party.currentBalance = nextBalance;
  if (isDbConnected && typeof party.save === 'function') {
    await party.save({ session: session || null });
  }

  const txPayload = {
    user: userId,
    tenant_id: paymentDoc.tenant_id || null,
    partyId: party._id,
    type: 'PAYMENT_RECEIVED',
    date: paymentDoc.paymentDate || new Date(),
    referenceId: paymentDoc.receiptNumber,
    paymentMode: paymentDoc.paymentMode || 'BANK_TRANSFER',
    debit: 0,
    credit: round2(paymentDoc.amountPaid),
    notes: paymentDoc.notes || 'Payment received (Owner Approved)',
  };

  if (isDbConnected) {
    const [createdTx] = await Transaction.create([txPayload], { session: session || undefined });
    return { allocations, nextBalance, transaction: createdTx };
  }

  const memTx = { _id: `tx_${Date.now()}`, ...txPayload };
  store.transactions.push(memTx);
  return { allocations, nextBalance, transaction: memTx };
};

/**
 * Atomically deduct inventory stock and update Party ledger for an approved Dispatch Order.
 */
const executeOrderDispatchEffects = async ({
  orderDoc,
  party,
  userFilter = {},
  userId,
  session = null,
}) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

  for (const item of orderDoc.items || []) {
    if (!item.product) continue;
    let product = null;
    if (isDbConnected && mongoose.Types.ObjectId.isValid(item.product)) {
      product = await Product.findOne({ _id: item.product, ...userFilter }).session(session || null);
    } else {
      product = store.products.find((p) => String(p._id) === String(item.product));
    }

    if (!product) {
      throw new Error(`Product not found: ${item.productName}`);
    }
    if (product.stockQuantity < item.quantity) {
      throw new Error(
        `Insufficient stock for '${product.productName}'. Available: ${product.stockQuantity}, Required: ${item.quantity}`
      );
    }

    product.stockQuantity = Math.round((product.stockQuantity - item.quantity + Number.EPSILON) * 10000) / 10000;
    if (isDbConnected && typeof product.save === 'function') {
      await product.save({ session: session || null });
    }
  }

  const previousBalance = Number(party.currentBalance) || 0;
  const nextBalance = round2(previousBalance + Number(orderDoc.totalAmount));
  party.currentBalance = nextBalance;
  if (isDbConnected && typeof party.save === 'function') {
    await party.save({ session: session || null });
  }

  const txPayload = {
    user: userId,
    tenant_id: orderDoc.tenant_id || null,
    partyId: party._id,
    type: 'INVOICE',
    date: orderDoc.orderDate || new Date(),
    referenceId: orderDoc.orderNumber,
    paymentMode: 'CASH',
    debit: round2(orderDoc.totalAmount),
    credit: 0,
    notes: orderDoc.dispatchNotes || `Invoice for order #${orderDoc.orderNumber} (${orderDoc.items?.length || 0} item(s))`,
  };

  if (isDbConnected) {
    const [createdTx] = await Transaction.create([txPayload], { session: session || undefined });
    return { nextBalance, transaction: createdTx };
  }

  const memTx = { _id: `tx_${Date.now()}`, ...txPayload };
  store.transactions.push(memTx);
  return { nextBalance, transaction: memTx };
};

module.exports = {
  executePaymentReconciliation,
  executeOrderDispatchEffects,
};
