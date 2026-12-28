const mongoose = require('mongoose');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Party = require('../models/Party');
const Transaction = require('../models/Transaction');
const ApprovalRequest = require('../models/ApprovalRequest');
const Notification = require('../models/Notification');
const AuditLog = require('../models/AuditLog');
const { isOwnerOrAdmin, getEffectiveRole, getEffectiveActorName, loadTenantThresholds } = require('../middleware/approvalMiddleware');
const store = require('../utils/inMemoryStore');
const { round2 } = require('../utils/mathUtils');

/**
 * @desc Create new dispatch invoice & deduct stock for authenticated user
 * @route POST /api/orders
 */
const createOrder = async (req, res) => {
  try {
    const { partyId, orderDate, items, taxRate = 18, dispatchBranch, dispatchNotes } = req.body;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    const userId = mongoose.Types.ObjectId.isValid(req.userId)
      ? new mongoose.Types.ObjectId(req.userId)
      : req.userId;

    if (!partyId || !items || !items.length) {
      return res.status(400).json({ success: false, message: 'Party ID and at least one order item are required' });
    }

    let party = null;
    const isValidPartyObjectId = isDbConnected && mongoose.Types.ObjectId.isValid(partyId);

    if (isValidPartyObjectId) {
      party = await Party.findOne({ _id: partyId, ...userFilter });
    }
    if (!party) {
      party = store.parties.find(
        (p) => (p._id === partyId || p._id?.toString() === partyId) && (req.isDemoAdmin || p.user === req.userId)
      );
    }

    if (!party) {
      return res.status(404).json({ success: false, message: 'Party not found' });
    }

    let subtotalAmount = 0;
    const processedItems = [];

    for (const item of items) {
      let product = null;
      if (isDbConnected && mongoose.Types.ObjectId.isValid(item.productId)) {
        product = await Product.findOne({ _id: item.productId, ...userFilter });
      }
      if (!product) {
        product = store.products.find(
          (p) => (p._id === item.productId || p._id?.toString() === item.productId) && (req.isDemoAdmin || p.user === req.userId)
        );
      }

      if (!product) {
        return res.status(404).json({ success: false, message: `Product not found: ${item.productId}` });
      }

      const reqQty = Math.round((Number(item.quantity) + Number.EPSILON) * 10000) / 10000;
      if (reqQty <= 0) {
        return res.status(400).json({
          success: false,
          message: `Quantity must be greater than 0 for item '${product.productName}'`,
        });
      }
      if (product.stockQuantity < reqQty) {
        return res.status(400).json({
          success: false,
          message: `Insufficient stock for product '${product.productName}'. Available: ${product.stockQuantity}, Requested: ${reqQty}`,
        });
      }

      const itemRate = round2(Number(item.unitPrice !== undefined ? item.unitPrice : product.unitPrice) || 0);
      const itemSubtotal = round2(reqQty * itemRate);
      subtotalAmount = round2(subtotalAmount + itemSubtotal);

      const itemBags = Number(item.bags) || 0;
      const itemQtyPerBag = round2(Number(item.qtyPerBag) || 0);

      processedItems.push({
        product: product._id,
        productName: product.productName,
        bags: itemBags,
        qtyPerBag: itemQtyPerBag,
        quantity: reqQty,
        unitPrice: itemRate,
        unit: product.unit || 'Kg',
        subtotal: itemSubtotal,
        _productDoc: product,
      });
    }

    const taxAmount = round2((subtotalAmount * Number(taxRate)) / 100);
    const totalAmount = round2(subtotalAmount + taxAmount);
    const totalOrderQty = round2(processedItems.reduce((sum, it) => sum + (it.quantity || 0), 0));

    // Enforce Maker-Checker Approval Policy for Large Dispatches
    const approvalCtx = req.approvalContext || {
      isOwnerOrAdmin: isOwnerOrAdmin(req.user, req),
      effectiveRole: getEffectiveRole(req.user, req),
      actorName: getEffectiveActorName(req.user, req),
      thresholds: await loadTenantThresholds(req.tenantId),
    };
    const needsApproval =
      !approvalCtx.isOwnerOrAdmin &&
      (totalAmount >= approvalCtx.thresholds.large_dispatch_threshold ||
        totalOrderQty >= approvalCtx.thresholds.large_dispatch_qty_threshold);

    const cleanItems = processedItems.map(({ _productDoc, ...rest }) => rest);

    if (!needsApproval) {
      for (const it of processedItems) {
        const prod = it._productDoc;
        prod.stockQuantity = Math.round((prod.stockQuantity - it.quantity + Number.EPSILON) * 10000) / 10000;
        if (isDbConnected && typeof prod.save === 'function') {
          await prod.save();
        }
      }
    }

    const orderNumber = `INV-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

    const orderPayload = {
      user: userId,
      tenant_id: req.tenantId || null,
      orderNumber,
      party: party._id || partyId,
      orderDate: orderDate ? new Date(orderDate) : new Date(),
      items: cleanItems,
      subtotalAmount,
      taxRate: Number(taxRate),
      taxAmount,
      totalAmount,
      paidAmount: 0,
      balanceDue: totalAmount,
      paymentStatus: 'UNPAID',
      approvalStatus: needsApproval ? 'PENDING_APPROVAL' : 'DISPATCHED',
      requestedByUserId: userId,
      requestedByRole: approvalCtx.effectiveRole,
      approvedByUserId: !needsApproval && approvalCtx.isOwnerOrAdmin ? userId : null,
      approvedAt: !needsApproval && approvalCtx.isOwnerOrAdmin ? new Date() : null,
      selfApproved: !needsApproval && approvalCtx.isOwnerOrAdmin,
      dispatchBranch: (dispatchBranch && String(dispatchBranch).trim()) || 'Main Plant',
      dispatchNotes: dispatchNotes || '',
    };

    let newOrderData = null;

    if (isValidPartyObjectId) {
      try {
        const newOrder = new Order(orderPayload);
        await newOrder.save();
        newOrderData = newOrder.toObject();
      } catch (orderErr) {
        console.warn('[Order DB Save Fallback]:', orderErr.message);
      }
    }

    if (!newOrderData) {
      newOrderData = {
        _id: `ord_${Date.now()}`,
        ...orderPayload,
        createdAt: new Date(),
      };
    }

    store.orders.unshift(newOrderData);

    if (needsApproval) {
      if (isDbConnected && req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId)) {
        await ApprovalRequest.create({
          tenant_id: req.tenantId,
          entity_type: 'DISPATCH_ORDER',
          entity_id: String(newOrderData._id),
          action_type: 'APPROVAL',
          requested_by_user_id: mongoose.Types.ObjectId.isValid(req.userId) ? req.userId : null,
          requested_by_name: approvalCtx.actorName || req.user?.name || req.user?.email || 'Staff',
          requested_by_role: approvalCtx.effectiveRole,
          amount_or_value: totalAmount,
          summary: `#${orderNumber} · ${party.name} · ₹${totalAmount.toLocaleString('en-IN')} (${totalOrderQty} qty)`,
          payload: {
            orderNumber,
            partyName: party.name,
            totalAmount,
            totalOrderQty,
            items: cleanItems,
            dispatchBranch: orderPayload.dispatchBranch,
          },
          status: 'PENDING',
        });

        await Notification.create({
          tenant_id: req.tenantId,
          category: 'approval',
          priority: 'high',
          title: 'Large Dispatch Approval Required',
          message: `${approvalCtx.actorName || 'Staff'} submitted #${orderNumber} (${party.name}, ₹${totalAmount.toLocaleString('en-IN')}) for approval.`,
          action_url: 'approvals',
        });
      }

      return res.status(202).json({
        success: true,
        pendingApproval: true,
        message: 'Large dispatch order submitted for Owner approval. Stock and gate pass are held until approved.',
        order: newOrderData,
      });
    }

    // Update Party Current Outstanding Balance
    party.currentBalance = round2((party.currentBalance || 0) + totalAmount);
    if (isDbConnected && typeof party.save === 'function') {
      await party.save();
    }

    // Keep store.parties synchronized
    const memParty = store.parties.find((p) => p._id === partyId || p._id?.toString() === partyId);
    if (memParty) {
      memParty.currentBalance = round2(party.currentBalance);
    }

    // Record in Bahi-Khata ledger as INVOICE transaction
    try {
      const totalBags = processedItems.reduce((acc, it) => acc + (it.bags || 0), 0);
      const totalQty = round2(processedItems.reduce((acc, it) => acc + (it.quantity || 0), 0));
      const itemsDesc = processedItems.map((it) => it.productName).join(', ');
      const autoNotes = totalBags > 0
        ? `Invoice for order #${orderNumber} - ${itemsDesc} (${totalBags} bags, ${totalQty} kg)`
        : `Invoice for order #${orderNumber} - ${itemsDesc} (${totalQty} kg)`;

      const invoiceTxPayload = {
        user: userId,
        partyId: party._id || partyId,
        date: orderPayload.orderDate,
        type: 'INVOICE',
        debit: round2(totalAmount),
        credit: 0,
        paymentMode: 'CASH',
        referenceId: orderNumber,
        notes: dispatchNotes || autoNotes,
      };

      if (isDbConnected) {
        await Transaction.create(invoiceTxPayload);
      } else {
        if (!Array.isArray(store.transactions)) store.transactions = [];
        store.transactions.unshift({
          _id: `tx_${Date.now()}`,
          ...invoiceTxPayload,
          createdAt: new Date(),
        });
      }
    } catch (txErr) {
      console.warn('[Transaction Save Warning]:', txErr.message);
    }

    return res.status(201).json({
      success: true,
      message: 'Dispatch Order & Invoice generated successfully',
      order: newOrderData,
    });
  } catch (error) {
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
    const { partyId, paymentStatus } = req.query;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};

    let orders = [];
    if (isDbConnected && (!partyId || mongoose.Types.ObjectId.isValid(partyId))) {
      const filter = { ...userFilter };
      if (partyId) filter.party = partyId;
      if (paymentStatus) filter.paymentStatus = paymentStatus;

      orders = await Order.find(filter)
        .populate('party', 'name phone gstin email')
        .sort({ orderDate: -1 });

      return res.json({ success: true, count: orders.length, orders });
    }

    // In-memory fallback
    orders = store.orders.filter((o) => {
      if (!req.isDemoAdmin && o.user !== req.userId) return false;
      let match = true;
      if (partyId && (o.party?._id || o.party)?.toString() !== partyId) match = false;
      if (paymentStatus && o.paymentStatus !== paymentStatus) match = false;
      return match;
    });

    // Populate party in memory
    orders = orders.map((o) => {
      const partyObj = store.parties.find((p) => p._id === (o.party?._id || o.party));
      return {
        ...o,
        party: partyObj || o.party,
      };
    });

    return res.json({ success: true, count: orders.length, orders });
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
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    let order = null;

    if (isDbConnected && mongoose.Types.ObjectId.isValid(req.params.id)) {
      order = await Order.findOne({ _id: req.params.id, ...userFilter })
        .populate('party')
        .populate('items.product');
    }

    if (!order) {
      order = store.orders.find(
        (o) => o._id === req.params.id && (req.isDemoAdmin || o.user === req.userId)
      );
      if (order) {
        const partyObj = store.parties.find((p) => p._id === (order.party?._id || order.party));
        order = { ...order, party: partyObj };
      }
    }

    return res.json({ success: true, order });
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
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};

    let targetOrder = null;

    if (isDbConnected && mongoose.Types.ObjectId.isValid(id)) {
      targetOrder = await Order.findOne({ _id: id, ...userFilter }).populate('party');
    }

    if (!targetOrder) {
      targetOrder = store.orders.find((o) => o._id === id && (req.isDemoAdmin || o.user === req.userId));
    }

    if (!targetOrder) {
      return res.status(404).json({ success: false, message: 'Order invoice not found' });
    }

    // Restore stock for all items
    if (targetOrder.items && targetOrder.items.length) {
      for (const item of targetOrder.items) {
        const prodId = item.product?._id || item.product;
        if (isDbConnected && mongoose.Types.ObjectId.isValid(prodId)) {
          const product = await Product.findOne({ _id: prodId, ...userFilter });
          if (product) {
            product.stockQuantity = Math.round(((product.stockQuantity || 0) + (Number(item.quantity) || 0) + Number.EPSILON) * 10000) / 10000;
            await product.save();
          }
        }
        const memProd = store.products.find((p) => (p._id === prodId || p._id?.toString() === prodId?.toString()));
        if (memProd) {
          memProd.stockQuantity = Math.round(((memProd.stockQuantity || 0) + (Number(item.quantity) || 0) + Number.EPSILON) * 10000) / 10000;
        }
      }
    }

    // Revert Party Balance
    const partyId = targetOrder.party?._id || targetOrder.party;
    if (partyId) {
      if (isDbConnected && mongoose.Types.ObjectId.isValid(partyId)) {
        const party = await Party.findOne({ _id: partyId, ...userFilter });
        if (party) {
          party.currentBalance = round2((party.currentBalance || 0) - (targetOrder.totalAmount || 0));
          await party.save();
        }
      }
      const memParty = store.parties.find((p) => p._id === partyId || p._id?.toString() === partyId?.toString());
      if (memParty) {
        memParty.currentBalance = round2((memParty.currentBalance || 0) - (targetOrder.totalAmount || 0));
      }
    }

    // Delete order
    if (isDbConnected && mongoose.Types.ObjectId.isValid(id)) {
      await Order.findOneAndDelete({ _id: id, ...userFilter });
    }
    store.orders = store.orders.filter((o) => o._id !== id);

    return res.json({
      success: true,
      message: `Invoice #${targetOrder.orderNumber} successfully canceled and deleted. Stock and party balance restored.`,
    });
  } catch (error) {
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
    const { orders = [], adjustStock = false, adjustPartyBalance = true } = req.body;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    const userId = mongoose.Types.ObjectId.isValid(req.userId)
      ? new mongoose.Types.ObjectId(req.userId)
      : req.userId;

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
      const rawTotal = row.totalAmount !== undefined ? row.totalAmount : (row.amount || row.billAmount || row.subtotalAmount);

      if (!rawParty || rawTotal === undefined || isNaN(Number(rawTotal))) {
        failedCount++;
        errors.push({
          row: i + 1,
          item: row,
          reason: 'Customer/Party name and valid total bill amount are required',
        });
        continue;
      }

      const totalAmount = round2(Number(rawTotal));
      const rawPaid = row.paidAmount !== undefined ? row.paidAmount : (row.receivedAmount || row.paid || 0);
      const paidAmount = round2(Math.min(Math.max(Number(rawPaid) || 0, 0), totalAmount));
      const balanceDue = round2(Math.max(totalAmount - paidAmount, 0));

      let paymentStatus = 'UNPAID';
      if (balanceDue <= 0) {
        paymentStatus = 'PAID';
      } else if (paidAmount > 0) {
        paymentStatus = 'PARTIAL';
      }

      const orderDate = row.orderDate || row.date || row.billDate ? new Date(row.orderDate || row.date || row.billDate) : new Date();
      const rawOrderNumber = row.orderNumber || row.invoiceNumber || row.billNo || row.invoiceNo;
      const orderNumber = rawOrderNumber && String(rawOrderNumber).trim()
        ? String(rawOrderNumber).trim().toUpperCase()
        : `HIST-${Date.now().toString().slice(-6)}-${Math.floor(100 + Math.random() * 900)}`;

      // Locate or auto-create Party
      let party = null;
      const partySearchStr = String(rawParty).trim();

      if (isDbConnected) {
        if (mongoose.Types.ObjectId.isValid(partySearchStr)) {
          party = await Party.findOne({ _id: partySearchStr, ...userFilter });
        }
        if (!party) {
          party = await Party.findOne({
            ...userFilter,
            name: { $regex: new RegExp(`^${partySearchStr.replace(/[-/\\^$*+?.()|[\]{}]/g, '\\$&')}$`, 'i') },
          });
        }
        if (!party) {
          // Auto create party if not found
          party = new Party({
            user: userId,
            name: partySearchStr,
            type: 'CUSTOMER',
            phone: row.phone || '',
            gstin: row.gstin || '',
            currentBalance: 0,
            status: 'ACTIVE',
          });
          await party.save();
        }
      } else {
        party = store.parties.find(
          (p) => (req.isDemoAdmin || p.user === req.userId) &&
                 (p._id === partySearchStr || p.name?.toLowerCase() === partySearchStr.toLowerCase())
        );
        if (!party) {
          party = {
            _id: `p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            user: userId,
            name: partySearchStr,
            type: 'CUSTOMER',
            phone: row.phone || '',
            gstin: row.gstin || '',
            currentBalance: 0,
            status: 'ACTIVE',
            createdAt: new Date(),
          };
          store.parties.push(party);
        }
      }

      // Line Items
      let items = [];
      if (Array.isArray(row.items) && row.items.length > 0) {
        items = row.items.map((it) => ({
          productName: it.productName || it.name || 'Goods Item',
          quantity: Number(it.quantity) || 1,
          unitPrice: round2(Number(it.unitPrice || it.rate || totalAmount)),
          unit: it.unit || 'Pieces',
          subtotal: round2(Number(it.subtotal || (Number(it.quantity || 1) * Number(it.unitPrice || totalAmount)))),
        }));
      } else {
        const itemDesc = row.itemDescription || row.productName || row.description || 'Historical Dispatch Bill';
        items = [
          {
            productName: String(itemDesc).trim(),
            quantity: Number(row.quantity) || 1,
            unitPrice: totalAmount,
            unit: row.unit || 'Pieces',
            subtotal: totalAmount,
          },
        ];
      }

      const orderPayload = {
        user: userId,
        orderNumber,
        party: party._id || party.id,
        orderDate,
        items,
        subtotalAmount: totalAmount,
        taxRate: Number(row.taxRate) || 0,
        taxAmount: round2(Number(row.taxAmount) || 0),
        totalAmount,
        paidAmount,
        balanceDue,
        paymentStatus,
        dispatchNotes: row.dispatchNotes || row.notes || 'Imported from historical register / Excel',
      };

      let newOrderData = null;

      if (isDbConnected) {
        try {
          const newOrder = new Order(orderPayload);
          await newOrder.save();
          newOrderData = newOrder.toObject();
        } catch (dbErr) {
          console.warn('[Historical Order Save DB Fallback]:', dbErr.message);
        }
      }

      if (!newOrderData) {
        newOrderData = {
          _id: `ord_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
          ...orderPayload,
          createdAt: orderDate,
        };
      }

      store.orders.unshift(newOrderData);

      // Optionally adjust party balance
      if (adjustPartyBalance && balanceDue > 0) {
        party.currentBalance = round2((party.currentBalance || 0) + balanceDue);
        if (isDbConnected && typeof party.save === 'function') {
          await party.save();
        }
        const memParty = store.parties.find((p) => p._id?.toString() === (party._id || party.id)?.toString());
        if (memParty) {
          memParty.currentBalance = round2(party.currentBalance);
        }
      }

      // Record in Bahi-Khata ledger
      try {
        const histInvoiceTx = {
          user: userId,
          partyId: party._id || party.id,
          date: orderDate,
          type: 'INVOICE',
          debit: totalAmount,
          credit: 0,
          paymentMode: 'CASH',
          referenceId: orderNumber,
          notes: orderPayload.dispatchNotes || `Historical Invoice #${orderNumber}`,
        };
        if (isDbConnected) {
          await Transaction.create(histInvoiceTx);
        } else {
          if (!Array.isArray(store.transactions)) store.transactions = [];
          store.transactions.unshift({
            _id: `tx_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
            ...histInvoiceTx,
            createdAt: orderDate,
          });
        }

        // If part of the bill was already paid historically, record payment received
        if (paidAmount > 0) {
          const histPayTx = {
            user: userId,
            partyId: party._id || party.id,
            date: orderDate,
            type: 'PAYMENT_RECEIVED',
            debit: 0,
            credit: paidAmount,
            paymentMode: 'CASH',
            referenceId: `SETTLE-${orderNumber}`,
            notes: `Old payment received against #${orderNumber}`,
          };
          if (isDbConnected) {
            await Transaction.create(histPayTx);
          } else {
            store.transactions.unshift({
              _id: `tx_p_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
              ...histPayTx,
              createdAt: orderDate,
            });
          }
        }
      } catch (txErr) {
        console.warn('[Historical Order Ledger Warning]:', txErr.message);
      }

      processedOrders.push(newOrderData);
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

/**
 * @desc Get last 3 booked prices for a product (customer-specific first, then general fallback)
 * @route GET /api/orders/last-prices?productId=<id>&customerId=<id>
 */
const getLastBookedPrices = async (req, res) => {
  try {
    const { productId, customerId } = req.query;
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};

    if (!productId || !isDbConnected || !mongoose.Types.ObjectId.isValid(productId)) {
      return res.json({ success: true, prices: [], customerLastPrices: [], generalLastPrices: [] });
    }

    const productObjId = new mongoose.Types.ObjectId(productId);
    const baseFilter = {
      ...userFilter,
      approvalStatus: { $nin: ['REJECTED', 'CANCELLED'] },
      'items.product': productObjId,
    };

    const extractPrices = (ordersList, scope) => {
      const results = [];
      for (const ord of ordersList) {
        const matchedItem = (ord.items || []).find(
          (it) => String(it.product) === String(productObjId)
        );
        if (matchedItem) {
          results.push({
            unit_price: Number(matchedItem.unitPrice) || 0,
            order_date: ord.orderDate || ord.createdAt,
            order_number: ord.orderNumber,
            quantity: Number(matchedItem.quantity) || 0,
            scope,
            order_id: String(ord._id),
          });
        }
        if (results.length >= 3) break;
      }
      return results;
    };

    let customerLastPrices = [];
    if (customerId && mongoose.Types.ObjectId.isValid(customerId)) {
      const custOrders = await Order.find({
        ...baseFilter,
        party: new mongoose.Types.ObjectId(customerId),
      })
        .sort({ createdAt: -1, orderDate: -1 })
        .limit(5)
        .select('orderNumber orderDate createdAt items')
        .lean();
      customerLastPrices = extractPrices(custOrders, 'CUSTOMER');
    }

    let generalLastPrices = [];
    if (customerLastPrices.length < 3) {
      const seenOrderIds = new Set(customerLastPrices.map((p) => p.order_id));
      const genOrders = await Order.find(baseFilter)
        .sort({ createdAt: -1, orderDate: -1 })
        .limit(8)
        .select('orderNumber orderDate createdAt items')
        .lean();
      generalLastPrices = extractPrices(
        genOrders.filter((o) => !seenOrderIds.has(String(o._id))),
        'GENERAL'
      ).slice(0, 3 - customerLastPrices.length);
    }

    const prices = customerLastPrices.length > 0 ? customerLastPrices : generalLastPrices;
    return res.json({
      success: true,
      prices,
      customerLastPrices,
      generalLastPrices,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Edit/update an existing dispatch order inside a DB transaction with RBAC & stock reconciliation
 * @route PUT/PATCH /api/orders/:id
 */
const updateOrder = async (req, res) => {
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
  const userFilter = req.userFilter || {};
  const { id } = req.params;

  if (!isDbConnected || !mongoose.Types.ObjectId.isValid(id)) {
    return res.status(400).json({ success: false, message: 'Valid order ID and database connection required.' });
  }

  let session = null;
  try {
    session = await mongoose.startSession();
    session.startTransaction();
  } catch (_) {
    session = null;
  }

  try {
    const { orderDate, items, taxRate, dispatchBranch, dispatchNotes } = req.body;
    const order = await Order.findOne({ _id: id, ...userFilter }).session(session || null);
    if (!order) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(404).json({ success: false, message: 'Dispatch order not found.' });
    }

    const ownerOrAdmin = isOwnerOrAdmin(req.user, req);
    const isFinalized = order.approvalStatus === 'DISPATCHED' || order.approvalStatus === 'APPROVED';

    // Staff cannot edit already APPROVED or DISPATCHED orders
    if (isFinalized && !ownerOrAdmin) {
      if (session) {
        await session.abortTransaction();
        session.endSession();
      }
      return res.status(403).json({
        success: false,
        message: 'Only Owners or Admins can edit an already approved or dispatched order.',
      });
    }

    const previousSnapshot = {
      items: order.items,
      totalAmount: order.totalAmount,
      dispatchBranch: order.dispatchBranch,
      revision_number: order.revision_number || 1,
      approvalStatus: order.approvalStatus,
    };

    const isDispatched = order.approvalStatus !== 'PENDING_APPROVAL' && order.approvalStatus !== 'REJECTED' && order.approvalStatus !== 'DRAFT';

    let nextItems = order.items;
    let subtotalAmount = order.subtotalAmount;

    if (Array.isArray(items) && items.length > 0) {
      if (isDispatched) {
        for (const oldItem of order.items || []) {
          if (!oldItem.product) continue;
          const oldProd = await Product.findOne({ _id: oldItem.product, ...userFilter }).session(session || null);
          if (oldProd) {
            oldProd.stockQuantity = Math.round((oldProd.stockQuantity + oldItem.quantity + Number.EPSILON) * 10000) / 10000;
            await oldProd.save({ session: session || null });
          }
        }
      }

      subtotalAmount = 0;
      const rebuilt = [];
      for (const item of items) {
        const product = await Product.findOne({ _id: item.productId || item.product, ...userFilter }).session(session || null);
        if (!product) {
          throw Object.assign(new Error(`Product not found: ${item.productId || item.product}`), { statusCode: 404 });
        }
        const reqQty = Math.round((Number(item.quantity) + Number.EPSILON) * 10000) / 10000;
        if (reqQty <= 0) {
          throw Object.assign(new Error(`Quantity must be > 0 for ${product.productName}`), { statusCode: 400 });
        }
        if (isDispatched && product.stockQuantity < reqQty) {
          throw Object.assign(
            new Error(`Insufficient stock for '${product.productName}'. Available: ${product.stockQuantity}, Requested: ${reqQty}`),
            { statusCode: 400 }
          );
        }
        if (isDispatched) {
          product.stockQuantity = Math.round((product.stockQuantity - reqQty + Number.EPSILON) * 10000) / 10000;
          await product.save({ session: session || null });
        }
        const itemRate = round2(Number(item.unitPrice !== undefined ? item.unitPrice : product.unitPrice) || 0);
        const itemSubtotal = round2(reqQty * itemRate);
        subtotalAmount = round2(subtotalAmount + itemSubtotal);

        rebuilt.push({
          product: product._id,
          productName: product.productName,
          bags: Number(item.bags) || 0,
          qtyPerBag: round2(Number(item.qtyPerBag) || 0),
          quantity: reqQty,
          unitPrice: itemRate,
          unit: product.unit || 'Kg',
          subtotal: itemSubtotal,
        });
      }
      nextItems = rebuilt;
    }

    const nextTaxRate = taxRate !== undefined ? Number(taxRate) : Number(order.taxRate || 0);
    const nextTaxAmount = round2((subtotalAmount * nextTaxRate) / 100);
    const nextTotalAmount = round2(subtotalAmount + nextTaxAmount);
    const oldTotalAmount = round2(order.totalAmount || 0);
    const totalDelta = round2(nextTotalAmount - oldTotalAmount);

    order.items = nextItems;
    order.subtotalAmount = subtotalAmount;
    order.taxRate = nextTaxRate;
    order.taxAmount = nextTaxAmount;
    order.totalAmount = nextTotalAmount;
    order.balanceDue = round2(Math.max(0, nextTotalAmount - (order.paidAmount || 0)));
    order.paymentStatus =
      order.balanceDue <= 0 ? 'PAID' : order.paidAmount > 0 ? 'PARTIAL' : 'UNPAID';
    if (orderDate) order.orderDate = new Date(orderDate);
    if (dispatchBranch !== undefined) order.dispatchBranch = String(dispatchBranch).trim() || 'Main Plant';
    if (dispatchNotes !== undefined) order.dispatchNotes = dispatchNotes;

    order.revision_number = (Number(order.revision_number) || 1) + 1;
    order.updated_by_user_id = mongoose.Types.ObjectId.isValid(req.userId) ? req.userId : null;

    // Allow staff to resubmit a REJECTED order back to PENDING_APPROVAL
    let resubmittedForApproval = false;
    if (order.approvalStatus === 'REJECTED' && !ownerOrAdmin) {
      order.approvalStatus = 'PENDING_APPROVAL';
      order.rejectionReason = '';
      resubmittedForApproval = true;
    }

    await order.save({ session: session || null });

    if (isDispatched && totalDelta !== 0) {
      const party = await Party.findOne({ _id: order.party, ...userFilter }).session(session || null);
      if (party) {
        party.currentBalance = round2((party.currentBalance || 0) + totalDelta);
        await party.save({ session: session || null });
      }
      await Transaction.findOneAndUpdate(
        { referenceId: order.orderNumber, type: 'INVOICE', ...userFilter },
        {
          $set: {
            debit: nextTotalAmount,
            date: order.orderDate,
            ...(dispatchNotes !== undefined ? { notes: dispatchNotes } : {}),
          },
        },
        { session: session || null }
      );
    } else if (resubmittedForApproval && req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId)) {
      await ApprovalRequest.create(
        [
          {
            tenant_id: req.tenantId,
            entity_type: 'DISPATCH_ORDER',
            entity_id: String(order._id),
            action_type: 'APPROVAL',
            requested_by_user_id: mongoose.Types.ObjectId.isValid(req.userId) ? req.userId : null,
            requested_by_name: getEffectiveActorName(req.user, req),
            requested_by_role: getEffectiveRole(req.user, req),
            amount_or_value: nextTotalAmount,
            summary: `#${order.orderNumber} (Rev ${order.revision_number}) · ₹${nextTotalAmount.toLocaleString('en-IN')}`,
            payload: { orderNumber: order.orderNumber, totalAmount: nextTotalAmount, items: nextItems },
            status: 'PENDING',
          },
        ],
        { session: session || undefined }
      );
    } else if (!isDispatched && order.approvalStatus === 'PENDING_APPROVAL') {
      await ApprovalRequest.findOneAndUpdate(
        { entity_type: 'DISPATCH_ORDER', entity_id: String(order._id), status: { $in: ['PENDING', 'pending'] } },
        {
          $set: {
            amount_or_value: nextTotalAmount,
            summary: `#${order.orderNumber} (Rev ${order.revision_number}) · ₹${nextTotalAmount.toLocaleString('en-IN')}`,
          },
        },
        { session: session || null }
      );
    }

    if (req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId)) {
      await AuditLog.create(
        [
          {
            tenant_id: req.tenantId,
            actor_name: getEffectiveActorName(req.user, req),
            actor_role: getEffectiveRole(req.user, req),
            action_type: 'UPDATE',
            entity_type: 'invoice',
            entity_id: String(order._id),
            summary: `Edited Dispatch #${order.orderNumber} (Rev ${order.revision_number})`,
            old_data: previousSnapshot,
            new_data: {
              items: nextItems,
              totalAmount: nextTotalAmount,
              dispatchBranch: order.dispatchBranch,
              revision_number: order.revision_number,
              approvalStatus: order.approvalStatus,
            },
          },
        ],
        { session: session || undefined }
      );
    }

    if (session) {
      await session.commitTransaction();
      session.endSession();
    }

    const populated = await Order.findById(order._id).populate('party', 'name phone email gstin address').lean();
    return res.json({
      success: true,
      message: resubmittedForApproval
        ? `Dispatch #${order.orderNumber} (Rev ${order.revision_number}) resubmitted for Owner approval.`
        : `Dispatch #${order.orderNumber} (Rev ${order.revision_number}) updated successfully.`,
      order: populated,
    });
  } catch (error) {
    if (session) {
      await session.abortTransaction();
      session.endSession();
    }
    return res.status(error.statusCode || 500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Mark order dispatched / Generate Gate Pass with Pre-Dispatch QC Hard Gate Lock
 * @route POST /api/orders/:id/dispatch
 */
const dispatchOrder = async (req, res) => {
  try {
    const { id } = req.params;
    const { override_qc = false, override_reason = '' } = req.body || {};
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    const userFilter = req.userFilter || {};
    const actorName = getEffectiveActorName(req.user, req);
    const ownerAdmin = isOwnerOrAdmin(req.user, req);

    if (!isDbConnected) {
      const order = store.orders.find((o) => String(o._id) === String(id));
      if (!order) return res.status(404).json({ success: false, message: 'Order not found' });
      if (order.requires_qc === true && order.pre_dispatch_qc_status !== 'PASSED') {
        if (!(ownerAdmin && override_qc)) {
          return res.status(400).json({
            success: false,
            message: 'QC Pass required before shipment',
          });
        }
        order.qc_override_by = actorName;
        order.qc_override_at = new Date();
      }
      order.dispatched_status = 'DISPATCHED';
      order.gate_pass_at = new Date();
      return res.json({ success: true, message: 'Gate Pass generated & order marked Dispatched.', order });
    }

    if (!mongoose.Types.ObjectId.isValid(id)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID' });
    }

    const order = await Order.findOne({ _id: id, ...userFilter });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found' });

    if (['PENDING_APPROVAL', 'REJECTED'].includes(order.approvalStatus)) {
      return res.status(400).json({
        success: false,
        message: 'Order must be approved before dispatching.',
      });
    }

    if (order.requires_qc === true && order.pre_dispatch_qc_status !== 'PASSED') {
      if (!(ownerAdmin && override_qc)) {
        return res.status(400).json({
          success: false,
          message: 'QC Pass required before shipment',
        });
      }
      order.qc_override_by = actorName;
      order.qc_override_at = new Date();
      if (req.tenantId && mongoose.Types.ObjectId.isValid(req.tenantId)) {
        await AuditLog.create({
          tenant_id: req.tenantId,
          actor_name: actorName,
          actor_role: getEffectiveRole(req.user, req),
          action: 'QC_GATE_OVERRIDE_DISPATCH',
          entity_type: 'order',
          entity_id: String(order._id),
          old_data: { pre_dispatch_qc_status: order.pre_dispatch_qc_status },
          new_data: { dispatched_status: 'DISPATCHED', override_reason: override_reason || 'Owner/Admin override' },
        });
      }
    }

    order.dispatched_status = 'DISPATCHED';
    order.gate_pass_at = new Date();
    await order.save();

    return res.json({
      success: true,
      message: `Gate Pass generated & #${order.orderNumber} marked Dispatched.`,
      order,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  createOrder,
  updateOrder,
  dispatchOrder,
  getLastBookedPrices,
  bulkImportOrders,
  getOrders,
  getOrderById,
  deleteOrder,
};
