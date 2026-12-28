const mongoose = require('mongoose');
const QualityCheck = require('../models/QualityCheck');
const InventoryLedger = require('../models/InventoryLedger');
const Order = require('../models/Order');
const Product = require('../models/Product');
const Warehouse = require('../models/Warehouse');
const WarehouseStock = require('../models/WarehouseStock');
const DamagedRecord = require('../models/DamagedRecord');
const store = require('../utils/inMemoryStore');
const { round2 } = require('../utils/mathUtils');
const { signProofUrl } = require('../utils/paymentProofUtils');
const { getEffectiveActorName } = require('../middleware/approvalMiddleware');

const isDbConnected = () => mongoose.connection && mongoose.connection.readyState === 1;

const VALID_WASTE_REASONS = new Set([
  'TRANSIT_DAMAGE',
  'EXPIRED',
  'CUSTOMER_DAMAGE',
  'PACKAGING_DEFECT',
  'OTHER',
]);

const mapQcReasonToDamagedReason = (qcReason) => {
  switch (String(qcReason || '').toUpperCase()) {
    case 'TRANSIT_DAMAGE':
      return 'Transit Damage';
    case 'EXPIRED':
      return 'Expired';
    case 'PACKAGING_DEFECT':
      return 'Manufacturing Defect';
    case 'CUSTOMER_DAMAGE':
      return 'Handling Loss';
    default:
      return 'Other';
  }
};

const getScopeFilter = (req) => {
  if (req.userFilter && Object.keys(req.userFilter).length > 0) return req.userFilter;
  if (req.tenantId) return { tenant_id: req.tenantId };
  return { user: req.userId || req.user?._id };
};

const getActorId = (req) => {
  const raw = req.userId || req.user?._id;
  return mongoose.Types.ObjectId.isValid(raw) ? new mongoose.Types.ObjectId(raw) : null;
};

const ensureBranches = async (req) => {
  if (!isDbConnected()) return store.warehouses || [{ _id: 'wh_main', name: 'Main Plant', isDefault: true }];
  const scope = getScopeFilter(req);
  let warehouses = await Warehouse.find(scope).sort({ isDefault: -1, createdAt: 1 }).lean();
  if (warehouses.length === 0) {
    const created = await Warehouse.create({
      ...scope,
      user: getActorId(req),
      name: 'Main Plant',
      code: 'WH-01',
      city: 'Primary Unit',
      isDefault: true,
    });
    warehouses = [created.toObject()];
  }
  return warehouses;
};

// ============================================================================
// 1. BEFORE SHIPMENT (PRE-DISPATCH QC)
// ============================================================================
exports.getPendingPreDispatch = async (req, res) => {
  try {
    const { branchId = '' } = req.query;
    const scope = getScopeFilter(req);
    const branches = await ensureBranches(req);

    if (!isDbConnected()) {
      const pendingOrders = (store.orders || []).filter(
        (o) => o.requires_qc === true && o.pre_dispatch_qc_status === 'PENDING' && o.approvalStatus !== 'REJECTED'
      );
      const history = (store.qualityChecks || []).filter((q) => q.qc_type === 'PRE_DISPATCH' && q.status !== 'PENDING');
      const returnPendingCount = (store.qualityChecks || []).filter(
        (q) => q.qc_type === 'RETURN' && q.status === 'PENDING'
      ).length;
      return res.json({
        success: true,
        orders: pendingOrders,
        history,
        branches,
        pendingPreDispatchCount: pendingOrders.length,
        pendingReturnCount: returnPendingCount,
      });
    }

    const orderFilter = {
      ...scope,
      requires_qc: true,
      pre_dispatch_qc_status: 'PENDING',
      approvalStatus: { $nin: ['REJECTED', 'CANCELLED'] },
    };

    if (branchId) {
      const matchedBranch = branches.find((b) => String(b._id) === String(branchId));
      if (matchedBranch) {
        orderFilter.$and = [
          {
            $or: [
              { dispatchBranchId: matchedBranch._id },
              { dispatchBranch: matchedBranch.name },
            ],
          },
        ];
      }
    }

    const [orders, history, returnPendingCount] = await Promise.all([
      Order.find(orderFilter)
        .populate('party', 'name phone city')
        .sort({ orderDate: -1, createdAt: -1 })
        .limit(100)
        .lean(),
      QualityCheck.find({ ...scope, qc_type: 'PRE_DISPATCH', status: { $in: ['PASSED', 'FAILED'] } })
        .populate({ path: 'dispatch_order_id', select: 'orderNumber party items dispatchBranch', populate: { path: 'party', select: 'name phone' } })
        .sort({ created_at: -1 })
        .limit(50)
        .lean(),
      QualityCheck.countDocuments({ ...scope, qc_type: 'RETURN', status: 'PENDING' }),
    ]);

    return res.json({
      success: true,
      orders,
      history,
      branches,
      pendingPreDispatchCount: orders.length,
      pendingReturnCount: returnPendingCount,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.submitPreDispatchQc = async (req, res) => {
  try {
    const { orderId } = req.params;
    const { status, checklist = {}, notes = '', branch_id = null } = req.body || {};
    const nextStatus = String(status || '').toUpperCase();

    if (!['PASSED', 'FAILED'].includes(nextStatus)) {
      return res.status(400).json({ success: false, message: 'Status must be PASSED or FAILED.' });
    }

    const checklistClean = {
      quantity_verified: Boolean(checklist.quantity_verified),
      packaging_ok: Boolean(checklist.packaging_ok),
      expiry_ok: Boolean(checklist.expiry_ok),
    };

    if (nextStatus === 'PASSED') {
      if (!checklistClean.quantity_verified || !checklistClean.packaging_ok || !checklistClean.expiry_ok) {
        return res.status(400).json({
          success: false,
          message: 'All 3 checklist points (Quantity Verified, Packaging OK, Batch/Expiry OK) must be checked to Pass QC.',
        });
      }
    } else if (!String(notes || '').trim()) {
      return res.status(400).json({
        success: false,
        message: 'Failure notes are mandatory when failing Pre-Dispatch QC.',
      });
    }

    const actorName = getEffectiveActorName(req.user, req);
    const actorId = getActorId(req);
    const scope = getScopeFilter(req);

    if (!isDbConnected()) {
      const order = (store.orders || []).find((o) => String(o._id) === String(orderId));
      if (!order) return res.status(404).json({ success: false, message: 'Dispatch order not found.' });
      const certNo =
        nextStatus === 'PASSED'
          ? `QC-${new Date().getFullYear()}-${String((store.qualityChecks || []).filter((q) => q.qc_certificate_number).length + 1).padStart(4, '0')}`
          : '';
      order.requires_qc = true;
      order.pre_dispatch_qc_status = nextStatus;
      order.pre_dispatch_qc_by = actorName;
      order.pre_dispatch_qc_at = new Date();
      order.pre_dispatch_qc_notes = String(notes || '').trim();
      if (nextStatus === 'PASSED') {
        order.qc_certificate_number = certNo;
        order.qc_passed_at = new Date();
      }
      const totalQty = (order.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);
      const qc = {
        _id: `qc_${Date.now()}`,
        qc_type: 'PRE_DISPATCH',
        dispatch_order_id: order._id,
        order_number: order.orderNumber,
        branch_id: branch_id || null,
        branch_name: order.dispatchBranch || 'Main Plant',
        total_qty: totalQty,
        good_qty: nextStatus === 'PASSED' ? totalQty : 0,
        wasted_qty: nextStatus === 'FAILED' ? totalQty : 0,
        status: nextStatus,
        qc_certificate_number: certNo,
        checklist_json: checklistClean,
        notes: String(notes || '').trim(),
        checked_by_name: actorName,
        inspected_at: new Date(),
        created_at: new Date(),
      };
      store.qualityChecks.unshift(qc);
      store.inventoryLedger.unshift({
        _id: `led_${Date.now()}`,
        change_type: 'PRE_DISPATCH_QC',
        bucket: 'none',
        quantity_delta: 0,
        reference_id: String(qc._id),
        performed_by_name: actorName,
        notes: `Pre-Dispatch QC ${nextStatus} for ${order.orderNumber}${certNo ? ` (${certNo})` : ''}`,
        timestamp: new Date(),
      });
      return res.json({ success: true, message: `Pre-Dispatch QC marked ${nextStatus}.`, qc, order, qc_certificate_number: certNo });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID.' });
    }

    const runPreDispatchSubmit = async (session = null) => {
      const order = await Order.findOne({ _id: orderId, ...scope }).populate('party', 'name phone').session(session);
      if (!order) {
        throw Object.assign(new Error('Dispatch order not found.'), { statusCode: 404 });
      }

      let branchDoc = null;
      if (branch_id && mongoose.Types.ObjectId.isValid(branch_id)) {
        branchDoc = await Warehouse.findOne({ _id: branch_id, ...scope }).session(session).lean();
      } else if (order.dispatchBranchId) {
        branchDoc = await Warehouse.findOne({ _id: order.dispatchBranchId, ...scope }).session(session).lean();
      }

      const now = new Date();
      let certNo = order.qc_certificate_number || '';
      if (nextStatus === 'PASSED' && !certNo) {
        const year = now.getFullYear();
        const existingCount = await Order.countDocuments({
          ...scope,
          qc_certificate_number: { $regex: `^QC-${year}-` },
        }).session(session);
        certNo = `QC-${year}-${String(existingCount + 1).padStart(4, '0')}`;
      }

      order.requires_qc = true;
      order.pre_dispatch_qc_status = nextStatus;
      order.pre_dispatch_qc_by = actorName;
      order.pre_dispatch_qc_at = now;
      order.pre_dispatch_qc_notes = String(notes || '').trim();
      if (nextStatus === 'PASSED') {
        order.qc_certificate_number = certNo;
        order.qc_passed_at = now;
        order.qc_passed_by_user_id = actorId;
      }
      await order.save({ session });

      const totalQty = round2((order.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0));
      const firstItem = (order.items || [])[0] || {};

      // Update existing PENDING Pre-Dispatch QC record if one exists, otherwise create
      let qc = await QualityCheck.findOne({
        ...scope,
        qc_type: 'PRE_DISPATCH',
        dispatch_order_id: order._id,
        status: 'PENDING',
      }).session(session);

      if (qc) {
        qc.branch_id = branchDoc?._id || order.dispatchBranchId || qc.branch_id;
        qc.branch_name = branchDoc?.name || order.dispatchBranch || qc.branch_name || 'Main Plant';
        qc.total_qty = totalQty;
        qc.good_qty = nextStatus === 'PASSED' ? totalQty : 0;
        qc.wasted_qty = nextStatus === 'FAILED' ? totalQty : 0;
        qc.status = nextStatus;
        qc.qc_certificate_number = certNo;
        qc.checklist_json = checklistClean;
        qc.notes = String(notes || '').trim();
        qc.checked_by_user_id = actorId;
        qc.checked_by_name = actorName;
        qc.inspected_at = now;
        await qc.save({ session });
      } else {
        const [createdQc] = await QualityCheck.create(
          [
            {
              ...scope,
              user: actorId,
              qc_type: 'PRE_DISPATCH',
              dispatch_order_id: order._id,
              order_number: order.orderNumber,
              branch_id: branchDoc?._id || order.dispatchBranchId || null,
              branch_name: branchDoc?.name || order.dispatchBranch || 'Main Plant',
              product_id: firstItem.product || null,
              product_name:
                order.items?.length > 1
                  ? `${firstItem.productName || 'Item'} (+${order.items.length - 1} more)`
                  : firstItem.productName || '',
              unit: firstItem.unit || 'Units',
              total_qty: totalQty,
              good_qty: nextStatus === 'PASSED' ? totalQty : 0,
              wasted_qty: nextStatus === 'FAILED' ? totalQty : 0,
              status: nextStatus,
              qc_certificate_number: certNo,
              checklist_json: checklistClean,
              notes: String(notes || '').trim(),
              checked_by_user_id: actorId,
              checked_by_name: actorName,
              inspected_at: now,
            },
          ],
          { session }
        );
        qc = createdQc;
      }

      await InventoryLedger.create(
        [
          {
            ...scope,
            user: actorId,
            branch_id: qc.branch_id,
            branch_name: qc.branch_name,
            product_id: qc.product_id,
            product_name: qc.product_name,
            change_type: 'PRE_DISPATCH_QC',
            bucket: 'none',
            quantity_delta: 0,
            reference_id: String(qc._id),
            performed_by_user_id: actorId,
            performed_by_name: actorName,
            notes: `Pre-Dispatch QC ${nextStatus} for ${order.orderNumber}${certNo ? ` (${certNo})` : ''}${notes ? `: ${notes.trim()}` : ''}`,
            timestamp: now,
          },
        ],
        { session }
      );

      return { qc, order, certNo };
    };

    let result = null;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        result = await runPreDispatchSubmit(session);
      });
    } catch (txErr) {
      const msg = String(txErr?.message || '');
      if (msg.includes('Transaction numbers are only allowed') || msg.includes('replica set')) {
        result = await runPreDispatchSubmit(null);
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    return res.json({
      success: true,
      message:
        nextStatus === 'PASSED'
          ? `Pre-Dispatch QC Passed! Certificate ${result.certNo} generated.`
          : `Pre-Dispatch QC failed for #${result.order.orderNumber}.`,
      qc: result.qc,
      order: result.order,
      qc_certificate_number: result.certNo,
    });
  } catch (err) {
    return res.status(err.statusCode || 500).json({ success: false, message: err.message });
  }
};

exports.togglePreDispatchQc = async (req, res) => {
  try {
    const { orderId } = req.params;
    const requiresQc = Boolean(req.body?.requires_qc);
    const scope = getScopeFilter(req);
    const actorId = getActorId(req);
    const actorName = getEffectiveActorName(req.user, req);

    if (!isDbConnected()) {
      const order = (store.orders || []).find((o) => String(o._id) === String(orderId));
      if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });
      order.requires_qc = requiresQc;
      order.pre_dispatch_qc_status = requiresQc ? 'PENDING' : 'NOT_REQUIRED';
      return res.json({
        success: true,
        message: requiresQc ? 'Order sent to Pre-Dispatch QC queue.' : 'QC marked Not Required for this order.',
        order,
      });
    }

    if (!mongoose.Types.ObjectId.isValid(orderId)) {
      return res.status(400).json({ success: false, message: 'Invalid order ID.' });
    }

    const order = await Order.findOne({ _id: orderId, ...scope });
    if (!order) return res.status(404).json({ success: false, message: 'Order not found.' });

    if (order.dispatched_status === 'DISPATCHED') {
      return res.status(400).json({ success: false, message: 'Order is already dispatched.' });
    }

    order.requires_qc = requiresQc;
    order.pre_dispatch_qc_status = requiresQc ? 'PENDING' : 'NOT_REQUIRED';
    await order.save();

    if (requiresQc) {
      const existingPending = await QualityCheck.findOne({
        ...scope,
        qc_type: 'PRE_DISPATCH',
        dispatch_order_id: order._id,
        status: 'PENDING',
      });
      if (!existingPending) {
        const totalQty = round2((order.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0));
        const firstItem = (order.items || [])[0] || {};
        await QualityCheck.create({
          ...scope,
          user: actorId,
          qc_type: 'PRE_DISPATCH',
          dispatch_order_id: order._id,
          order_number: order.orderNumber,
          branch_id: order.dispatchBranchId || null,
          branch_name: order.dispatchBranch || 'Main Plant',
          product_id: firstItem.product || null,
          product_name: firstItem.productName || '',
          unit: firstItem.unit || 'Units',
          total_qty: totalQty,
          status: 'PENDING',
          checked_by_name: actorName,
        });
      }
    }

    return res.json({
      success: true,
      message: requiresQc ? 'Order queued for Pre-Dispatch QC.' : 'Pre-Dispatch QC set to Not Required.',
      order,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// 2. AFTER SHIPMENT / RETURN (REVERSE QC)
// ============================================================================
exports.getReturnQcList = async (req, res) => {
  try {
    const { status = '', branchId = '' } = req.query;
    const scope = getScopeFilter(req);
    const branches = await ensureBranches(req);

    if (!isDbConnected()) {
      let rows = (store.qualityChecks || []).filter((q) => q.qc_type === 'RETURN');
      if (status) rows = rows.filter((q) => q.status === status.toUpperCase());
      if (branchId) rows = rows.filter((q) => String(q.branch_id) === String(branchId));
      return res.json({
        success: true,
        returns: rows,
        branches,
        pendingReturnCount: (store.qualityChecks || []).filter((q) => q.qc_type === 'RETURN' && q.status === 'PENDING').length,
      });
    }

    const filter = { ...scope, qc_type: 'RETURN' };
    if (status && status.toUpperCase() !== 'ALL') filter.status = status.toUpperCase();
    if (branchId && mongoose.Types.ObjectId.isValid(branchId)) filter.branch_id = branchId;

    const [returns, pendingReturnCount, products, orders] = await Promise.all([
      QualityCheck.find(filter)
        .sort({ status: -1, created_at: -1 })
        .limit(100)
        .lean(),
      QualityCheck.countDocuments({ ...scope, qc_type: 'RETURN', status: 'PENDING' }),
      Product.find(scope).select('productName sku unit stockQuantity').sort({ productName: 1 }).lean(),
      Order.find(scope).select('orderNumber party items dispatchBranch').populate('party', 'name').sort({ createdAt: -1 }).limit(50).lean(),
    ]);

    const enriched = returns.map((r) => ({
      ...r,
      signed_proof_url: r.proof_photo_url ? signProofUrl(r.proof_photo_url, req.tenantId || '') : '',
    }));

    return res.json({
      success: true,
      returns: enriched,
      branches,
      products,
      orders,
      pendingReturnCount,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.initiateReturnQc = async (req, res) => {
  try {
    const {
      dispatch_order_id = null,
      branch_id = null,
      product_id = null,
      product_name = '',
      unit = 'Units',
      total_qty,
      notes = '',
    } = req.body || {};

    const qty = Number(total_qty);
    if (!qty || isNaN(qty) || qty <= 0) {
      return res.status(400).json({ success: false, message: 'total_qty must be greater than 0.' });
    }

    const scope = getScopeFilter(req);
    const actorId = getActorId(req);
    const actorName = getEffectiveActorName(req.user, req);

    if (!isDbConnected()) {
      const qc = {
        _id: `qc_ret_${Date.now()}`,
        qc_type: 'RETURN',
        dispatch_order_id,
        branch_id,
        product_id,
        product_name: product_name || 'Returned Product',
        unit,
        total_qty: qty,
        good_qty: 0,
        wasted_qty: 0,
        status: 'PENDING',
        notes: String(notes || '').trim(),
        checked_by_name: actorName,
        created_at: new Date(),
      };
      store.qualityChecks.unshift(qc);
      return res.status(201).json({
        success: true,
        message: 'Return added to Damage / Return Inspection queue (stock not added until inspected).',
        qc,
      });
    }

    let orderDoc = null;
    if (dispatch_order_id && mongoose.Types.ObjectId.isValid(dispatch_order_id)) {
      orderDoc = await Order.findOne({ _id: dispatch_order_id, ...scope }).lean();
    }

    let productDoc = null;
    if (product_id && mongoose.Types.ObjectId.isValid(product_id)) {
      productDoc = await Product.findOne({ _id: product_id, ...scope }).lean();
    }

    let branchDoc = null;
    if (branch_id && mongoose.Types.ObjectId.isValid(branch_id)) {
      branchDoc = await Warehouse.findOne({ _id: branch_id, ...scope }).lean();
    }

    const qc = await QualityCheck.create({
      ...scope,
      user: actorId,
      qc_type: 'RETURN',
      dispatch_order_id: orderDoc?._id || null,
      order_number: orderDoc?.orderNumber || '',
      branch_id: branchDoc?._id || null,
      branch_name: branchDoc?.name || orderDoc?.dispatchBranch || '',
      product_id: productDoc?._id || null,
      product_name: productDoc?.productName || product_name || 'Returned Product',
      unit: productDoc?.unit || unit || 'Units',
      total_qty: qty,
      good_qty: 0,
      wasted_qty: 0,
      status: 'PENDING',
      notes: String(notes || '').trim(),
      checked_by_user_id: actorId,
      checked_by_name: actorName,
    });

    return res.status(201).json({
      success: true,
      message: 'Return queued for Reverse QC inspection. Stock will update only after inspection.',
      qc,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.inspectReturnQc = async (req, res) => {
  const { qcId } = req.params;
  const {
    branch_id,
    good_qty,
    wasted_qty,
    waste_reason = '',
    notes = '',
    proof_photo_url = '',
  } = req.body || {};

  const good = Number(good_qty);
  const wasted = Number(wasted_qty);

  if (!branch_id) {
    return res.status(400).json({ success: false, message: 'branch_id (receiving branch) is required.' });
  }
  if (isNaN(good) || isNaN(wasted) || good < 0 || wasted < 0) {
    return res.status(400).json({ success: false, message: 'good_qty and wasted_qty must be valid non-negative numbers.' });
  }
  if (wasted > 0) {
    const cleanReason = String(waste_reason || '').toUpperCase().trim();
    if (!VALID_WASTE_REASONS.has(cleanReason)) {
      return res.status(400).json({
        success: false,
        message: 'Valid waste_reason is required when wasted_qty > 0 (TRANSIT_DAMAGE, EXPIRED, CUSTOMER_DAMAGE, PACKAGING_DEFECT, OTHER).',
      });
    }
  }

  const scope = getScopeFilter(req);
  const actorId = getActorId(req);
  const actorName = getEffectiveActorName(req.user, req);

  // In-Memory fallback
  if (!isDbConnected()) {
    const qc = (store.qualityChecks || []).find((q) => String(q._id) === String(qcId) && q.qc_type === 'RETURN');
    if (!qc) return res.status(404).json({ success: false, message: 'Return QC record not found.' });
    if (qc.status !== 'PENDING') {
      return res.status(409).json({ success: false, message: 'This return has already been inspected.' });
    }
    if (Math.abs(good + wasted - Number(qc.total_qty)) > 0.0001) {
      return res.status(400).json({
        success: false,
        message: `Quantity mismatch: Good (${good}) + Wasted (${wasted}) must equal Total Returned (${qc.total_qty}).`,
      });
    }
    const nextStatus = wasted === 0 ? 'PASSED' : good === 0 ? 'FAILED' : 'PARTIAL';
    qc.branch_id = branch_id;
    qc.good_qty = good;
    qc.wasted_qty = wasted;
    qc.status = nextStatus;
    qc.waste_reason = wasted > 0 ? String(waste_reason).toUpperCase().trim() : '';
    qc.notes = String(notes || qc.notes || '').trim();
    qc.proof_photo_url = proof_photo_url || '';
    qc.checked_by_name = actorName;
    qc.inspected_at = new Date();
    if (wasted > 0) {
      store.damagedRecords = store.damagedRecords || [];
      store.damagedRecords.unshift({
        _id: `dmg_${Date.now()}`,
        itemType: 'product',
        itemId: qc.product_id || null,
        itemName: qc.product_name || 'Returned Product',
        warehouseId: branch_id,
        warehouseName: qc.branch_name || 'Main Plant',
        quantity: wasted,
        unit: qc.unit || 'Units',
        reason: mapQcReasonToDamagedReason(qc.waste_reason),
        estimatedLoss: 0,
        deductedFromStock: false,
        notes: `Return QC (${qc.waste_reason})${qc.order_number ? ` • Order ${qc.order_number}` : ''}${qc.notes ? ` — ${qc.notes}` : ''}`,
        reportedDate: new Date(),
      });
    }
    return res.json({ success: true, message: `Return QC completed (${nextStatus}).`, qc });
  }

  if (!mongoose.Types.ObjectId.isValid(qcId) || !mongoose.Types.ObjectId.isValid(branch_id)) {
    return res.status(400).json({ success: false, message: 'Invalid QC ID or branch ID.' });
  }

  const runInspection = async (session = null) => {
    const branch = await Warehouse.findOne({ _id: branch_id, ...scope }).session(session).lean();
    if (!branch) {
      throw Object.assign(new Error('Selected branch / warehouse not found.'), { statusCode: 404 });
    }

    const existingQc = await QualityCheck.findOne({ _id: qcId, ...scope, qc_type: 'RETURN' }).session(session);
    if (!existingQc) {
      throw Object.assign(new Error('Return QC record not found.'), { statusCode: 404 });
    }
    if (existingQc.status !== 'PENDING') {
      throw Object.assign(new Error('This return has already been inspected and cannot be re-submitted.'), { statusCode: 409 });
    }

    if (Math.abs(good + wasted - Number(existingQc.total_qty)) > 0.0001) {
      throw Object.assign(
        new Error(
          `Strict quantity mismatch: Good (${good}) + Wasted (${wasted}) must equal Total Returned (${existingQc.total_qty}).`
        ),
        { statusCode: 400 }
      );
    }

    const nextStatus = wasted === 0 ? 'PASSED' : good === 0 ? 'FAILED' : 'PARTIAL';
    const cleanReason = wasted > 0 ? String(waste_reason).toUpperCase().trim() : '';

    // Atomic conditional update to guarantee no double submission
    const updatedQc = await QualityCheck.findOneAndUpdate(
      { _id: qcId, ...scope, status: 'PENDING' },
      {
        $set: {
          branch_id: branch._id,
          branch_name: branch.name,
          good_qty: good,
          wasted_qty: wasted,
          status: nextStatus,
          waste_reason: cleanReason,
          notes: String(notes || existingQc.notes || '').trim(),
          proof_photo_url: String(proof_photo_url || existingQc.proof_photo_url || '').trim(),
          checked_by_user_id: actorId,
          checked_by_name: actorName,
          inspected_at: new Date(),
        },
      },
      { new: true, session }
    );

    if (!updatedQc) {
      throw Object.assign(new Error('Return QC was already processed concurrently.'), { statusCode: 409 });
    }

    // Update branch-wise inventory buckets if product_id is linked
    if (updatedQc.product_id) {
      const stockFilter = {
        tenant_id: updatedQc.tenant_id || null,
        warehouse_id: branch._id,
        itemType: 'product',
        itemId: updatedQc.product_id,
      };
      let stockRow = await WarehouseStock.findOne(stockFilter).session(session);
      if (!stockRow) {
        stockRow = new WarehouseStock({
          ...stockFilter,
          user: actorId,
          quantity: 0,
          available_stock: 0,
          damaged_stock: 0,
        });
      }
      // Keep available_stock & quantity synced for backward compatibility
      const currentAvail = Number(stockRow.available_stock || stockRow.quantity || 0);
      const currentDamaged = Number(stockRow.damaged_stock || 0);
      stockRow.available_stock = round2(currentAvail + good);
      stockRow.quantity = stockRow.available_stock;
      stockRow.damaged_stock = round2(currentDamaged + wasted);
      await stockRow.save({ session });

      if (good > 0) {
        await Product.findOneAndUpdate(
          { _id: updatedQc.product_id, ...scope },
          { $inc: { stockQuantity: good } },
          { session }
        );
      }
    }

    // Write immutable InventoryLedger entries
    const ledgerDocs = [];
    if (good > 0) {
      ledgerDocs.push({
        ...scope,
        user: actorId,
        branch_id: branch._id,
        branch_name: branch.name,
        product_id: updatedQc.product_id,
        product_name: updatedQc.product_name,
        change_type: 'RETURN_GOOD',
        bucket: 'available_stock',
        quantity_delta: good,
        reference_id: String(updatedQc._id),
        performed_by_user_id: actorId,
        performed_by_name: actorName,
        notes: `Return QC (${nextStatus}): +${good} resellable stock added to ${branch.name}`,
        timestamp: new Date(),
      });
    }
    if (wasted > 0) {
      ledgerDocs.push({
        ...scope,
        user: actorId,
        branch_id: branch._id,
        branch_name: branch.name,
        product_id: updatedQc.product_id,
        product_name: updatedQc.product_name,
        change_type: 'RETURN_WASTE',
        bucket: 'damaged_stock',
        quantity_delta: wasted,
        reference_id: String(updatedQc._id),
        performed_by_user_id: actorId,
        performed_by_name: actorName,
        notes: `Return QC (${cleanReason}): +${wasted} quarantined in damaged_stock at ${branch.name}`,
        timestamp: new Date(),
      });
    }
    if (ledgerDocs.length > 0) {
      await InventoryLedger.insertMany(ledgerDocs, { session });
    }

    // Automatically push damaged/wasted items into Damaged Products section with reason
    if (wasted > 0) {
      const prodDoc = updatedQc.product_id
        ? await Product.findOne({ _id: updatedQc.product_id, ...scope }).select('sku unitPrice').session(session).lean()
        : null;
      const estimatedLoss = round2(wasted * (Number(prodDoc?.unitPrice) || 0));
      await DamagedRecord.create(
        [
          {
            ...scope,
            user: actorId,
            itemType: 'product',
            itemId: updatedQc.product_id || null,
            itemName: updatedQc.product_name || 'Returned Product',
            sku: prodDoc?.sku || '',
            warehouseId: branch._id,
            warehouseName: branch.name,
            quantity: wasted,
            unit: updatedQc.unit || 'Units',
            reason: mapQcReasonToDamagedReason(cleanReason),
            estimatedLoss,
            deductedFromStock: false,
            notes: `Return QC (${cleanReason})${updatedQc.order_number ? ` • Order ${updatedQc.order_number}` : ''}${updatedQc.notes ? ` — ${updatedQc.notes}` : ''}`,
            reportedDate: new Date(),
          },
        ],
        { session }
      );
    }

    return updatedQc;
  };

  try {
    let updatedQc = null;
    const session = await mongoose.startSession();
    try {
      await session.withTransaction(async () => {
        updatedQc = await runInspection(session);
      });
    } catch (txErr) {
      // Fallback for standalone MongoDB without replica set transactions
      const msg = String(txErr?.message || '');
      if (msg.includes('Transaction numbers are only allowed') || msg.includes('replica set')) {
        updatedQc = await runInspection(null);
      } else {
        throw txErr;
      }
    } finally {
      await session.endSession();
    }

    return res.json({
      success: true,
      message: `Return QC completed (${updatedQc.status}). Branch inventory & ledger updated.`,
      qc: {
        ...updatedQc.toObject(),
        signed_proof_url: updatedQc.proof_photo_url
          ? signProofUrl(updatedQc.proof_photo_url, req.tenantId || '')
          : '',
      },
    });
  } catch (err) {
    const status = err.statusCode || 500;
    return res.status(status).json({ success: false, message: err.message });
  }
};

// ============================================================================
// 3. BRANCH-WISE RETURN SUMMARY & REPORTS
// ============================================================================
exports.getReturnsSummary = async (req, res) => {
  try {
    const { branchId = '', startDate = '', endDate = '' } = req.query;
    const scope = getScopeFilter(req);

    if (!isDbConnected()) {
      const rows = (store.qualityChecks || []).filter((q) => q.qc_type === 'RETURN' && q.status !== 'PENDING');
      const total_returned = rows.reduce((s, r) => s + (Number(r.total_qty) || 0), 0);
      const total_good = rows.reduce((s, r) => s + (Number(r.good_qty) || 0), 0);
      const total_wasted = rows.reduce((s, r) => s + (Number(r.wasted_qty) || 0), 0);
      return res.json({
        success: true,
        summary: { total_returned, total_good, total_wasted, by_waste_reason: [], by_branch: [] },
      });
    }

    const match = {
      ...scope,
      qc_type: 'RETURN',
      status: { $in: ['PASSED', 'PARTIAL', 'FAILED'] },
    };

    if (branchId && mongoose.Types.ObjectId.isValid(branchId)) {
      match.branch_id = new mongoose.Types.ObjectId(branchId);
    }
    if (startDate || endDate) {
      match.inspected_at = {};
      if (startDate) match.inspected_at.$gte = new Date(startDate);
      if (endDate) match.inspected_at.$lte = new Date(endDate);
    }

    const rows = await QualityCheck.find(match).lean();
    let total_returned = 0;
    let total_good = 0;
    let total_wasted = 0;
    const reasonMap = new Map();
    const branchMap = new Map();

    for (const r of rows) {
      const t = Number(r.total_qty) || 0;
      const g = Number(r.good_qty) || 0;
      const w = Number(r.wasted_qty) || 0;
      total_returned += t;
      total_good += g;
      total_wasted += w;

      if (w > 0) {
        const reason = r.waste_reason || 'OTHER';
        reasonMap.set(reason, (reasonMap.get(reason) || 0) + w);
      }

      const bKey = String(r.branch_id || 'unassigned');
      const prev = branchMap.get(bKey) || {
        branch_id: r.branch_id,
        branch_name: r.branch_name || 'Main Plant',
        total_returned: 0,
        total_good: 0,
        total_wasted: 0,
      };
      prev.total_returned += t;
      prev.total_good += g;
      prev.total_wasted += w;
      branchMap.set(bKey, prev);
    }

    return res.json({
      success: true,
      summary: {
        total_returned: round2(total_returned),
        total_good: round2(total_good),
        total_wasted: round2(total_wasted),
        by_waste_reason: Array.from(reasonMap.entries()).map(([waste_reason, wasted_qty]) => ({
          waste_reason,
          wasted_qty: round2(wasted_qty),
        })),
        by_branch: Array.from(branchMap.values()),
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
