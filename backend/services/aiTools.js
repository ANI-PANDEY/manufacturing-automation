const mongoose = require('mongoose');
const Party = require('../models/Party');
const Order = require('../models/Order');
const Product = require('../models/Product');
const PaymentTransaction = require('../models/PaymentTransaction');
const WarehouseStock = require('../models/WarehouseStock');
const store = require('../utils/inMemoryStore');
const { round2 } = require('../utils/mathUtils');

const isDbConnected = () => mongoose.connection && mongoose.connection.readyState === 1;

/**
 * Safe Read-Only AI Tool 1: Top Outstanding Parties
 */
const get_top_outstanding_parties = async (scope, limit = 5) => {
  const safeLimit = Math.min(20, Math.max(1, Number(limit) || 5));
  if (!isDbConnected()) {
    const list = (store.parties || [])
      .filter((p) => Number(p.currentBalance) > 0)
      .sort((a, b) => Number(b.currentBalance) - Number(a.currentBalance))
      .slice(0, safeLimit)
      .map((p) => ({
        _id: p._id,
        name: p.name,
        phone: p.phone || '',
        outstanding: round2(Number(p.currentBalance) || 0),
        creditLimit: Number(p.creditLimit) || 0,
      }));
    return list;
  }

  const rows = await Party.find({ ...scope, currentBalance: { $gt: 0 } })
    .sort({ currentBalance: -1 })
    .limit(safeLimit)
    .select('name phone currentBalance creditLimit')
    .lean();

  return rows.map((p) => ({
    _id: p._id,
    name: p.name,
    phone: p.phone || '',
    outstanding: round2(Number(p.currentBalance) || 0),
    creditLimit: Number(p.creditLimit) || 0,
  }));
};

/**
 * Safe Read-Only AI Tool 2: Overdue Invoices
 */
const get_overdue_invoices = async (scope, min_days = 15) => {
  const minDays = Math.max(1, Number(min_days) || 15);
  const cutoff = new Date(Date.now() - minDays * 86400000);

  if (!isDbConnected()) {
    return (store.orders || [])
      .filter(
        (o) =>
          o.paymentStatus !== 'PAID' &&
          Number(o.balanceDue) > 0 &&
          new Date(o.orderDate || o.createdAt) <= cutoff
      )
      .sort((a, b) => Number(b.balanceDue) - Number(a.balanceDue))
      .slice(0, 15)
      .map((o) => {
        const days = Math.max(
          1,
          Math.floor((Date.now() - new Date(o.orderDate || o.createdAt).getTime()) / 86400000)
        );
        const partyObj = (store.parties || []).find((p) => String(p._id) === String(o.party));
        return {
          _id: o._id,
          orderNumber: o.orderNumber,
          partyId: o.party,
          partyName: partyObj?.name || 'Customer',
          balanceDue: round2(Number(o.balanceDue) || 0),
          daysOverdue: days,
          paymentStatus: o.paymentStatus,
        };
      });
  }

  const rows = await Order.find({
    ...scope,
    paymentStatus: { $in: ['UNPAID', 'PARTIAL'] },
    balanceDue: { $gt: 0 },
    orderDate: { $lte: cutoff },
    approvalStatus: { $nin: ['REJECTED', 'CANCELLED'] },
  })
    .populate('party', 'name phone')
    .sort({ balanceDue: -1 })
    .limit(20)
    .lean();

  return rows.map((o) => ({
    _id: o._id,
    orderNumber: o.orderNumber,
    partyId: o.party?._id || o.party,
    partyName: o.party?.name || 'Customer',
    balanceDue: round2(Number(o.balanceDue) || 0),
    daysOverdue: Math.max(1, Math.floor((Date.now() - new Date(o.orderDate || o.createdAt).getTime()) / 86400000)),
    paymentStatus: o.paymentStatus,
  }));
};

/**
 * Safe Read-Only AI Tool 3: Low Stock Alerts
 */
const get_low_stock_alerts = async (scope, branch_id = null) => {
  if (!isDbConnected()) {
    return (store.products || [])
      .filter((p) => Number(p.stockQuantity) <= Number(p.minStockAlert || 10))
      .slice(0, 15)
      .map((p) => ({
        _id: p._id,
        productName: p.productName,
        stockQuantity: Number(p.stockQuantity) || 0,
        minStockAlert: Number(p.minStockAlert || 10),
        unit: p.unit || 'Units',
      }));
  }

  if (branch_id && mongoose.Types.ObjectId.isValid(branch_id)) {
    const stockRows = await WarehouseStock.find({
      ...scope,
      warehouse_id: branch_id,
      itemType: 'product',
      quantity: { $lte: 15 },
    })
      .limit(15)
      .lean();
    const prodIds = stockRows.map((s) => s.itemId);
    const prods = await Product.find({ _id: { $in: prodIds } }).lean();
    const prodMap = new Map(prods.map((p) => [String(p._id), p]));
    return stockRows.map((s) => {
      const p = prodMap.get(String(s.itemId));
      return {
        _id: s.itemId,
        productName: p?.productName || 'Product',
        stockQuantity: Number(s.available_stock ?? s.quantity) || 0,
        minStockAlert: Number(p?.minStockAlert || 15),
        unit: p?.unit || 'Units',
      };
    });
  }

  const prods = await Product.find({
    ...scope,
    $expr: { $lte: ['$stockQuantity', { $ifNull: ['$minStockAlert', 10] }] },
  })
    .sort({ stockQuantity: 1 })
    .limit(15)
    .select('productName stockQuantity minStockAlert unit')
    .lean();

  return prods.map((p) => ({
    _id: p._id,
    productName: p.productName,
    stockQuantity: Number(p.stockQuantity) || 0,
    minStockAlert: Number(p.minStockAlert || 10),
    unit: p.unit || 'Units',
  }));
};

/**
 * Safe Read-Only AI Tool 4: Cashflow & Collection Forecast
 */
const get_collection_forecast = async (scope) => {
  const since30d = new Date(Date.now() - 30 * 86400000);
  if (!isDbConnected()) {
    const totalDue = (store.parties || []).reduce((s, p) => s + Math.max(0, Number(p.currentBalance) || 0), 0);
    const recentPaid = (store.paymentTransactions || []).reduce((s, t) => s + (Number(t.amount) || 0), 0);
    const expected7d = round2(Math.min(totalDue, Math.max(recentPaid * 0.25, totalDue * 0.22)));
    return {
      totalOutstanding: round2(totalDue),
      collectedLast30Days: round2(recentPaid),
      expectedCollection7Days: expected7d,
      expectedCollection30Days: round2(Math.min(totalDue, expected7d * 3.2)),
    };
  }

  const [parties, payments] = await Promise.all([
    Party.find({ ...scope, currentBalance: { $gt: 0 } }).select('currentBalance').lean(),
    PaymentTransaction.find({
      ...scope,
      paymentDate: { $gte: since30d },
      approvalStatus: { $in: ['COMPLETED', 'APPROVED'] },
    })
      .select('amount')
      .lean(),
  ]);

  const totalDue = parties.reduce((s, p) => s + (Number(p.currentBalance) || 0), 0);
  const collected30d = payments.reduce((s, t) => s + (Number(t.amount) || 0), 0);
  const weeklyVelocity = collected30d > 0 ? collected30d / 4 : totalDue * 0.18;
  const expected7d = round2(Math.min(totalDue, weeklyVelocity));

  return {
    totalOutstanding: round2(totalDue),
    collectedLast30Days: round2(collected30d),
    expectedCollection7Days: expected7d,
    expectedCollection30Days: round2(Math.min(totalDue, expected7d * 3.5)),
  };
};

/**
 * Safe Read-Only AI Tool 5: Draft WhatsApp Payment Reminder (Never auto-sends)
 */
const draft_whatsapp_reminder = async (scope, party_id = null, invoice_id = null, party_name = '') => {
  let party = null;
  let order = null;

  if (isDbConnected()) {
    if (party_id && mongoose.Types.ObjectId.isValid(party_id)) {
      party = await Party.findOne({ _id: party_id, ...scope }).lean();
    } else if (party_name) {
      const escaped = String(party_name).trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      party = await Party.findOne({ ...scope, name: { $regex: new RegExp(escaped, 'i') } }).lean();
    } else {
      const top = await Party.findOne({ ...scope, currentBalance: { $gt: 0 } }).sort({ currentBalance: -1 }).lean();
      party = top;
    }

    if (invoice_id && mongoose.Types.ObjectId.isValid(invoice_id)) {
      order = await Order.findOne({ _id: invoice_id, ...scope }).lean();
    } else if (party) {
      order = await Order.findOne({
        ...scope,
        party: party._id,
        paymentStatus: { $in: ['UNPAID', 'PARTIAL'] },
      })
        .sort({ orderDate: 1 })
        .lean();
    }
  } else {
    party = (store.parties || []).find((p) => Number(p.currentBalance) > 0) || (store.parties || [])[0];
  }

  const name = party?.name || 'Valued Partner';
  const dueAmt = round2(Number(order?.balanceDue || party?.currentBalance || 0));
  const invStr = order?.orderNumber ? ` against Invoice *${order.orderNumber}*` : '';

  const draftText = `Namaste ${name} ji,\n\nGentle payment reminder from Sahajo ERP: an outstanding balance of *₹${dueAmt.toLocaleString('en-IN')}*${invStr} is due.\n\nKindly arrange the payment at your earliest convenience and share the UTR/receipt.\n\nThank you!`;

  return {
    partyName: name,
    phone: party?.phone || '',
    amountDue: dueAmt,
    orderNumber: order?.orderNumber || '',
    draftText,
    requiresConfirmation: true,
  };
};

module.exports = {
  get_top_outstanding_parties,
  get_overdue_invoices,
  get_low_stock_alerts,
  get_collection_forecast,
  draft_whatsapp_reminder,
};
