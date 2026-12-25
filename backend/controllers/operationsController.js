const Warehouse = require('../models/Warehouse');
const WarehouseStock = require('../models/WarehouseStock');
const StockTransfer = require('../models/StockTransfer');
const PurchaseShipment = require('../models/PurchaseShipment');
const DamagedRecord = require('../models/DamagedRecord');
const CartonPreset = require('../models/CartonPreset');
const Product = require('../models/Product');
const RawMaterial = require('../models/RawMaterial');

const getScopeFilter = (req) => {
  if (req.user?.tenant_id) return { tenant_id: req.user.tenant_id };
  return { user: req.user?._id };
};

const ensureDefaultWarehouse = async (req) => {
  const scope = getScopeFilter(req);
  let warehouses = await Warehouse.find(scope).sort({ isDefault: -1, createdAt: 1 });
  if (warehouses.length === 0) {
    const created = await Warehouse.create({
      ...scope,
      user: req.user?._id,
      name: 'Main Plant',
      code: 'WH-01',
      city: 'Primary Unit',
      isDefault: true,
    });
    warehouses = [created];
  }
  return warehouses;
};

const syncParentItemTotalStock = async (scope, itemType, itemId) => {
  const allRows = await WarehouseStock.find({ ...scope, itemType, itemId });
  const totalQty = allRows.reduce((sum, r) => sum + (Number(r.quantity) || 0), 0);
  if (itemType === 'product') {
    await Product.findOneAndUpdate({ _id: itemId, ...scope }, { stockQuantity: totalQty });
  } else {
    await RawMaterial.findOneAndUpdate({ _id: itemId, ...scope }, { quantityInStock: totalQty });
  }
  return totalQty;
};

// ============================================================
// 1. WAREHOUSES (BRANCHES / GODOWNS) & MATRIX
// ============================================================
exports.getWarehouses = async (req, res) => {
  try {
    const warehouses = await ensureDefaultWarehouse(req);
    return res.json({ success: true, warehouses });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createWarehouse = async (req, res) => {
  try {
    const { name, code = '', city = '', address = '' } = req.body;
    if (!name || !name.trim()) {
      return res.status(400).json({ success: false, message: 'Warehouse / Godown name is required.' });
    }
    const scope = getScopeFilter(req);
    const existingCount = await Warehouse.countDocuments(scope);
    const warehouse = await Warehouse.create({
      ...scope,
      user: req.user?._id,
      name: name.trim(),
      code: code.trim().toUpperCase() || `WH-0${existingCount + 1}`,
      city: city.trim(),
      address: address.trim(),
      isDefault: existingCount === 0,
    });
    return res.status(201).json({ success: true, warehouse });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteWarehouse = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const wh = await Warehouse.findOne({ _id: req.params.id, ...scope });
    if (!wh) return res.status(404).json({ success: false, message: 'Warehouse not found' });
    if (wh.isDefault) {
      return res.status(400).json({ success: false, message: 'Cannot delete the default Main Plant warehouse.' });
    }
    await WarehouseStock.deleteMany({ ...scope, warehouse_id: wh._id });
    await Warehouse.findByIdAndDelete(wh._id);
    return res.json({ success: true, message: 'Warehouse removed.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.getInventoryMatrix = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const warehouses = await ensureDefaultWarehouse(req);
    const defaultWh = warehouses.find((w) => w.isDefault) || warehouses[0];

    const [products, rawMaterials, stockRows] = await Promise.all([
      Product.find(scope).sort({ productName: 1 }).lean(),
      RawMaterial.find(scope).sort({ materialName: 1 }).lean(),
      WarehouseStock.find(scope).lean(),
    ]);

    const stockMap = new Map();
    stockRows.forEach((row) => {
      stockMap.set(`${row.itemType}:${row.itemId}:${row.warehouse_id}`, Number(row.quantity) || 0);
    });

    const buildRow = (item, itemType) => {
      const name = itemType === 'product' ? item.productName : item.materialName;
      const sku = itemType === 'product' ? item.sku : item.batchNumber;
      const baseStock = Number(itemType === 'product' ? item.stockQuantity : item.quantityInStock) || 0;

      const hasAnyWarehouseEntry = warehouses.some((w) =>
        stockMap.has(`${itemType}:${item._id}:${w._id}`)
      );

      const stocks = {};
      let matrixTotal = 0;
      warehouses.forEach((w) => {
        let qty = 0;
        if (hasAnyWarehouseEntry) {
          qty = stockMap.get(`${itemType}:${item._id}:${w._id}`) ?? 0;
        } else if (String(w._id) === String(defaultWh._id)) {
          qty = baseStock;
        }
        stocks[String(w._id)] = qty;
        matrixTotal += qty;
      });

      return {
        itemId: String(item._id),
        itemType,
        name,
        sku: sku || '-',
        unit: item.unit || 'Units',
        category: item.category || 'General',
        unitPrice: Number(item.unitPrice) || 0,
        totalStock: matrixTotal,
        stocks,
      };
    };

    const items = [
      ...products.map((p) => buildRow(p, 'product')),
      ...rawMaterials.map((r) => buildRow(r, 'raw_material')),
    ];

    return res.json({ success: true, warehouses, items });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.saveInventoryMatrix = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const { updates = [] } = req.body; // [{ itemId, itemType, stocks: { [warehouseId]: qty } }]
    if (!Array.isArray(updates) || updates.length === 0) {
      return res.status(400).json({ success: false, message: 'No stock updates provided.' });
    }

    const bulkOps = [];
    const affectedItems = new Map();

    updates.forEach((u) => {
      if (!u.itemId || !u.itemType || !u.stocks) return;
      affectedItems.set(`${u.itemType}:${u.itemId}`, { itemType: u.itemType, itemId: u.itemId });
      Object.entries(u.stocks).forEach(([warehouseId, qty]) => {
        const cleanQty = Math.max(0, Number(qty) || 0);
        bulkOps.push({
          updateOne: {
            filter: { ...scope, warehouse_id: warehouseId, itemType: u.itemType, itemId: u.itemId },
            update: {
              $set: {
                ...scope,
                user: req.user?._id,
                warehouse_id: warehouseId,
                itemType: u.itemType,
                itemId: u.itemId,
                quantity: cleanQty,
              },
            },
            upsert: true,
          },
        });
      });
    });

    if (bulkOps.length > 0) {
      await WarehouseStock.bulkWrite(bulkOps);
    }

    await Promise.all(
      Array.from(affectedItems.values()).map((it) =>
        syncParentItemTotalStock(scope, it.itemType, it.itemId)
      )
    );

    return res.json({ success: true, message: 'Multi-warehouse stock updated successfully.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// 2. INVENTORY TRANSFERS BETWEEN WAREHOUSES
// ============================================================
exports.getTransfers = async (req, res) => {
  try {
    const transfers = await StockTransfer.find(getScopeFilter(req))
      .sort({ transferDate: -1 })
      .limit(100)
      .lean();
    return res.json({ success: true, transfers });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createTransfer = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const { itemType, itemId, fromWarehouseId, toWarehouseId, quantity, notes = '' } = req.body;
    const qty = Number(quantity);

    if (!itemType || !itemId || !fromWarehouseId || !toWarehouseId || !qty || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Item, source, destination, and positive quantity are required.' });
    }
    if (String(fromWarehouseId) === String(toWarehouseId)) {
      return res.status(400).json({ success: false, message: 'Source and destination warehouses must be different.' });
    }

    const [fromWh, toWh, itemDoc] = await Promise.all([
      Warehouse.findOne({ _id: fromWarehouseId, ...scope }),
      Warehouse.findOne({ _id: toWarehouseId, ...scope }),
      itemType === 'product'
        ? Product.findOne({ _id: itemId, ...scope })
        : RawMaterial.findOne({ _id: itemId, ...scope }),
    ]);

    if (!fromWh || !toWh) return res.status(404).json({ success: false, message: 'Warehouse not found.' });
    if (!itemDoc) return res.status(404).json({ success: false, message: 'Item not found.' });

    const existingFromRows = await WarehouseStock.find({ ...scope, itemType, itemId });
    let fromQty = 0;
    if (existingFromRows.length === 0 && fromWh.isDefault) {
      fromQty = Number(itemType === 'product' ? itemDoc.stockQuantity : itemDoc.quantityInStock) || 0;
    } else {
      const row = existingFromRows.find((r) => String(r.warehouse_id) === String(fromWarehouseId));
      fromQty = row ? Number(row.quantity) || 0 : 0;
    }

    if (fromQty < qty) {
      return res.status(400).json({
        success: false,
        message: `Insufficient stock in ${fromWh.name} (Available: ${fromQty}).`,
      });
    }

    const toRow = existingFromRows.find((r) => String(r.warehouse_id) === String(toWarehouseId));
    const toQty = toRow ? Number(toRow.quantity) || 0 : 0;

    await Promise.all([
      WarehouseStock.findOneAndUpdate(
        { ...scope, warehouse_id: fromWarehouseId, itemType, itemId },
        { $set: { ...scope, user: req.user?._id, quantity: fromQty - qty } },
        { upsert: true }
      ),
      WarehouseStock.findOneAndUpdate(
        { ...scope, warehouse_id: toWarehouseId, itemType, itemId },
        { $set: { ...scope, user: req.user?._id, quantity: toQty + qty } },
        { upsert: true }
      ),
    ]);

    await syncParentItemTotalStock(scope, itemType, itemId);

    const transfer = await StockTransfer.create({
      ...scope,
      user: req.user?._id,
      itemType,
      itemId,
      itemName: itemType === 'product' ? itemDoc.productName : itemDoc.materialName,
      unit: itemDoc.unit || 'Units',
      fromWarehouseId: fromWh._id,
      fromWarehouseName: fromWh.name,
      toWarehouseId: toWh._id,
      toWarehouseName: toWh.name,
      quantity: qty,
      notes: notes.trim(),
    });

    return res.status(201).json({ success: true, transfer });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// 3. PURCHASE SHIPMENTS
// ============================================================
exports.getShipments = async (req, res) => {
  try {
    const shipments = await PurchaseShipment.find(getScopeFilter(req))
      .sort({ shippedDate: -1 })
      .lean();
    return res.json({ success: true, shipments });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createShipment = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const {
      poNumber,
      trackingId = 'NO_TRACKING',
      courier = 'Direct / Transport',
      vendorId = null,
      vendorName,
      warehouseId = null,
      warehouseName = 'Main Plant',
      shipmentStatus = 'In Transit',
      poFulfillment = 'Pending',
      shippedDate,
      notes = '',
    } = req.body;

    if (!poNumber || !vendorName) {
      return res.status(400).json({ success: false, message: 'PO # and Vendor Name are required.' });
    }

    const shipment = await PurchaseShipment.create({
      ...scope,
      user: req.user?._id,
      poNumber: poNumber.trim().toUpperCase(),
      trackingId: trackingId.trim() || 'NO_TRACKING',
      courier: courier.trim() || 'Direct / Transport',
      vendorId: vendorId || null,
      vendorName: vendorName.trim(),
      warehouseId: warehouseId || null,
      warehouseName: warehouseName.trim() || 'Main Plant',
      shipmentStatus,
      poFulfillment: shipmentStatus === 'Received' ? 'Received' : poFulfillment,
      shippedDate: shippedDate ? new Date(shippedDate) : new Date(),
      receivedDate: shipmentStatus === 'Received' ? new Date() : null,
      notes: notes.trim(),
    });

    return res.status(201).json({ success: true, shipment });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateShipmentStatus = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const { shipmentStatus, poFulfillment } = req.body;
    const update = {
      ...(shipmentStatus ? { shipmentStatus } : {}),
      ...(poFulfillment ? { poFulfillment } : {}),
    };
    if (shipmentStatus === 'Received') {
      update.poFulfillment = 'Received';
      update.receivedDate = new Date();
    }
    const shipment = await PurchaseShipment.findOneAndUpdate(
      { _id: req.params.id, ...scope },
      update,
      { new: true }
    );
    if (!shipment) return res.status(404).json({ success: false, message: 'Shipment not found' });
    return res.json({ success: true, shipment });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteShipment = async (req, res) => {
  try {
    const removed = await PurchaseShipment.findOneAndDelete({ _id: req.params.id, ...getScopeFilter(req) });
    if (!removed) return res.status(404).json({ success: false, message: 'Shipment not found' });
    return res.json({ success: true, message: 'Shipment deleted.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// 4. DAMAGED PRODUCTS / SHRINKAGE RECORDS
// ============================================================
exports.getDamagedRecords = async (req, res) => {
  try {
    const records = await DamagedRecord.find(getScopeFilter(req))
      .sort({ reportedDate: -1 })
      .lean();
    return res.json({ success: true, records });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createDamagedRecord = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    const {
      itemType = 'product',
      itemId = null,
      itemName,
      sku = '',
      warehouseId = null,
      warehouseName = 'Main Plant',
      quantity,
      unit = 'Units',
      reason = 'Transit Damage',
      estimatedLoss = 0,
      deductFromStock = true,
      notes = '',
      reportedDate,
    } = req.body;

    const qty = Number(quantity);
    if (!itemName || !qty || qty <= 0) {
      return res.status(400).json({ success: false, message: 'Item name and positive damaged quantity are required.' });
    }

    if (deductFromStock && itemId && warehouseId) {
      const existingRow = await WarehouseStock.findOne({ ...scope, warehouse_id: warehouseId, itemType, itemId });
      if (existingRow) {
        existingRow.quantity = Math.max(0, (Number(existingRow.quantity) || 0) - qty);
        await existingRow.save();
        await syncParentItemTotalStock(scope, itemType, itemId);
      } else {
        const itemDoc =
          itemType === 'product'
            ? await Product.findOne({ _id: itemId, ...scope })
            : await RawMaterial.findOne({ _id: itemId, ...scope });
        if (itemDoc) {
          const current = Number(itemType === 'product' ? itemDoc.stockQuantity : itemDoc.quantityInStock) || 0;
          const nextQty = Math.max(0, current - qty);
          await WarehouseStock.create({
            ...scope,
            user: req.user?._id,
            warehouse_id: warehouseId,
            itemType,
            itemId,
            quantity: nextQty,
          });
          await syncParentItemTotalStock(scope, itemType, itemId);
        }
      }
    }

    const record = await DamagedRecord.create({
      ...scope,
      user: req.user?._id,
      itemType,
      itemId: itemId || null,
      itemName: itemName.trim(),
      sku: sku.trim(),
      warehouseId: warehouseId || null,
      warehouseName: warehouseName.trim() || 'Main Plant',
      quantity: qty,
      unit: unit.trim() || 'Units',
      reason,
      estimatedLoss: Number(estimatedLoss) || 0,
      deductedFromStock: Boolean(deductFromStock),
      notes: notes.trim(),
      reportedDate: reportedDate ? new Date(reportedDate) : new Date(),
    });

    return res.status(201).json({ success: true, record });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteDamagedRecord = async (req, res) => {
  try {
    const removed = await DamagedRecord.findOneAndDelete({ _id: req.params.id, ...getScopeFilter(req) });
    if (!removed) return res.status(404).json({ success: false, message: 'Record not found' });
    return res.json({ success: true, message: 'Damaged record deleted.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================
// 5. CARTON / BOX PRESETS FOR BOX FIT CALCULATOR
// ============================================================
exports.getCartonPresets = async (req, res) => {
  try {
    const scope = getScopeFilter(req);
    let presets = await CartonPreset.find(scope).sort({ createdAt: 1 }).lean();
    if (presets.length === 0) {
      const defaults = [
        { name: 'Small Box (30×20×15 cm)', lengthCm: 30, widthCm: 20, heightCm: 15, maxWeightKg: 10, tareWeightKg: 0.25 },
        { name: 'Medium Carton (45×35×25 cm)', lengthCm: 45, widthCm: 35, heightCm: 25, maxWeightKg: 20, tareWeightKg: 0.45 },
        { name: 'Master Industrial Carton (60×45×40 cm)', lengthCm: 60, widthCm: 45, heightCm: 40, maxWeightKg: 35, tareWeightKg: 0.8 },
      ];
      presets = await CartonPreset.insertMany(
        defaults.map((d) => ({ ...d, ...scope, user: req.user?._id }))
      );
    }
    return res.json({ success: true, presets });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createCartonPreset = async (req, res) => {
  try {
    const { name, lengthCm, widthCm, heightCm, maxWeightKg, tareWeightKg = 0.4 } = req.body;
    if (!name || !lengthCm || !widthCm || !heightCm || !maxWeightKg) {
      return res.status(400).json({ success: false, message: 'Name, dimensions (L×W×H), and max weight are required.' });
    }
    const preset = await CartonPreset.create({
      ...getScopeFilter(req),
      user: req.user?._id,
      name: name.trim(),
      lengthCm: Number(lengthCm),
      widthCm: Number(widthCm),
      heightCm: Number(heightCm),
      maxWeightKg: Number(maxWeightKg),
      tareWeightKg: Number(tareWeightKg) || 0,
    });
    return res.status(201).json({ success: true, preset });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.deleteCartonPreset = async (req, res) => {
  try {
    const removed = await CartonPreset.findOneAndDelete({ _id: req.params.id, ...getScopeFilter(req) });
    if (!removed) return res.status(404).json({ success: false, message: 'Carton preset not found' });
    return res.json({ success: true, message: 'Carton preset removed.' });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
