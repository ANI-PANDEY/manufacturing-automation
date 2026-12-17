const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  buildCaseInsensitiveSearch,
  buildTenantWhere,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');

const VENDOR_SELECT = {
  id: true,
  name: true,
  phone: true,
  email: true,
  gstin: true,
};

const resolveActorIds = (req) => ({
  tenant_id: isValidUuid(req.tenantId) ? String(req.tenantId).trim() : null,
  userId: isValidUuid(req.userId) ? String(req.userId).trim() : null,
});

/**
 * @desc Inward raw material from vendor
 * @route POST /api/inventory/raw-materials/inward
 */
const inwardRawMaterial = async (req, res) => {
  try {
    const {
      materialName,
      category,
      vendorId,
      batchNumber,
      unit,
      quantityInStock,
      unitPrice,
      receivedDate,
      expiryDate,
      notes,
    } = req.body;

    if (
      !materialName ||
      !vendorId ||
      !batchNumber ||
      quantityInStock === undefined ||
      quantityInStock === null ||
      String(quantityInStock).trim() === '' ||
      unitPrice === undefined ||
      unitPrice === null ||
      String(unitPrice).trim() === ''
    ) {
      return res.status(400).json({
        success: false,
        message: 'Material name, Vendor, Batch number, Quantity, and Unit Price are required',
      });
    }

    const qtyNum = Number(quantityInStock);
    const priceNum = Number(unitPrice);
    if (isNaN(qtyNum) || qtyNum < 0 || isNaN(priceNum) || priceNum < 0) {
      return res.status(400).json({
        success: false,
        message: 'Quantity and Unit Price must be non-negative numbers',
      });
    }

    if (!isValidUuid(vendorId)) {
      return res.status(404).json({ success: false, message: 'Vendor party not found' });
    }

    const vendor = await basePrisma.party.findFirst({
      where: buildTenantWhere(req, { id: String(vendorId).trim() }),
    });

    if (!vendor) {
      return res.status(404).json({ success: false, message: 'Vendor party not found' });
    }

    const { tenant_id, userId } = resolveActorIds(req);
    const cleanReceivedDate =
      receivedDate && String(receivedDate).trim() && !isNaN(new Date(receivedDate).getTime())
        ? new Date(receivedDate)
        : new Date();
    const cleanExpiryDate =
      expiryDate && String(expiryDate).trim() && !isNaN(new Date(expiryDate).getTime())
        ? new Date(expiryDate)
        : null;

    const rawMaterial = await basePrisma.rawMaterial.create({
      data: {
        userId,
        tenant_id,
        materialName: String(materialName).trim(),
        category: category && String(category).trim() ? String(category).trim() : 'Steel & Metals',
        vendorId: vendor.id,
        batchNumber: String(batchNumber).trim(),
        unit: unit && String(unit).trim() ? String(unit).trim() : 'Kg',
        quantityInStock: round2(qtyNum),
        unitPrice: round2(priceNum),
        receivedDate: cleanReceivedDate,
        expiryDate: cleanExpiryDate,
        notes: notes ? String(notes).trim() : '',
      },
      include: {
        vendor: { select: VENDOR_SELECT },
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Raw material inward recorded successfully',
      rawMaterial: mapRecord(rawMaterial),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc List all raw materials for the authenticated user
 * @route GET /api/inventory/raw-materials
 */
const getRawMaterials = async (req, res) => {
  try {
    const { search, category } = req.query || {};
    const extra = {};

    if (category && String(category).toUpperCase() !== 'ALL') {
      extra.category = String(category).trim();
    }

    const searchOr = buildCaseInsensitiveSearch(search, ['materialName', 'batchNumber', 'category']);
    if (searchOr.length > 0) {
      extra.OR = searchOr;
    }

    const rawMaterials = await basePrisma.rawMaterial.findMany({
      where: buildTenantWhere(req, extra),
      include: {
        vendor: { select: VENDOR_SELECT },
      },
      orderBy: { createdAt: 'desc' },
    });

    const mapped = mapRecord(rawMaterials);
    return res.json({ success: true, count: mapped.length, rawMaterials: mapped });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Get all finished products for the authenticated user
 * @route GET /api/inventory/products
 */
const getProducts = async (req, res) => {
  try {
    const { search, category, lowStock } = req.query || {};
    const extra = {};

    if (category && String(category).toUpperCase() !== 'ALL') {
      extra.category = String(category).trim();
    }

    const searchOr = buildCaseInsensitiveSearch(search, ['productName', 'sku', 'category']);
    if (searchOr.length > 0) {
      extra.OR = searchOr;
    }

    const products = await basePrisma.product.findMany({
      where: buildTenantWhere(req, extra),
      orderBy: { productName: 'asc' },
    });

    let mapped = mapRecord(products);
    if (String(lowStock).toLowerCase() === 'true') {
      mapped = mapped.filter((p) => p.stockQuantity <= p.minStockLevel);
    }

    return res.json({ success: true, count: mapped.length, products: mapped });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Create new product catalog item or add stock for the user
 * @route POST /api/inventory/products
 */
const createProduct = async (req, res) => {
  try {
    const { productName, sku, category, unit, stockQuantity, unitPrice, minStockLevel } = req.body;

    if (
      !productName ||
      !sku ||
      unitPrice === undefined ||
      unitPrice === null ||
      String(unitPrice).trim() === '' ||
      isNaN(Number(unitPrice))
    ) {
      return res.status(400).json({ success: false, message: 'Product name, SKU code, and Unit Price are required' });
    }

    const qtyNum =
      stockQuantity !== undefined && stockQuantity !== null && String(stockQuantity).trim() !== ''
        ? Number(stockQuantity)
        : 0;
    const priceNum = Number(unitPrice);
    const minStockNum =
      minStockLevel !== undefined &&
      minStockLevel !== null &&
      String(minStockLevel).trim() !== '' &&
      !isNaN(Number(minStockLevel))
        ? Number(minStockLevel)
        : 10;

    if (isNaN(qtyNum) || qtyNum < 0 || priceNum < 0 || minStockNum < 0) {
      return res.status(400).json({ success: false, message: 'Stock quantity and Unit Price cannot be negative' });
    }

    const skuUpper = String(sku).trim().toUpperCase();
    const { tenant_id, userId } = resolveActorIds(req);

    const existing = await basePrisma.product.findFirst({
      where: buildTenantWhere(req, { sku: skuUpper }),
    });

    if (existing) {
      const updated = await basePrisma.$transaction((tx) =>
        tx.product.update({
          where: { id: existing.id },
          data: {
            stockQuantity: { increment: round2(qtyNum) },
            unitPrice: round2(priceNum),
          },
        })
      );
      return res.json({ success: true, message: 'Product stock updated', product: mapRecord(updated) });
    }

    const product = await basePrisma.product.create({
      data: {
        userId,
        tenant_id,
        productName: String(productName).trim(),
        sku: skuUpper,
        category: category && String(category).trim() ? String(category).trim() : 'Finished Goods',
        unit: unit && String(unit).trim() ? String(unit).trim() : 'Pieces',
        stockQuantity: round2(qtyNum),
        unitPrice: round2(priceNum),
        minStockLevel: minStockNum,
      },
    });

    return res.status(201).json({
      success: true,
      message: 'Product created successfully',
      product: mapRecord(product),
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Restock or adjust existing product stock atomically
 * @route POST /api/inventory/products/restock
 */
const restockProduct = async (req, res) => {
  try {
    const { productId, quantityToAdd, adjustment, unitPrice } = req.body;
    const rawDelta = quantityToAdd !== undefined && quantityToAdd !== null ? quantityToAdd : adjustment;

    if (!productId || rawDelta === undefined || rawDelta === null) {
      return res.status(400).json({ success: false, message: 'Product ID and quantity to add are required' });
    }

    const qtyNum = Number(rawDelta);
    if (isNaN(qtyNum) || qtyNum === 0) {
      return res.status(400).json({ success: false, message: 'Quantity to add must be greater than 0' });
    }

    if (quantityToAdd !== undefined && qtyNum <= 0) {
      return res.status(400).json({ success: false, message: 'Quantity to add must be greater than 0' });
    }

    if (!isValidUuid(productId)) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const outcome = await basePrisma.$transaction(async (tx) => {
      const product = await tx.product.findFirst({
        where: buildTenantWhere(req, { id: String(productId).trim() }),
      });

      if (!product) {
        return { notFound: true };
      }

      const currentStock = toNumber(product.stockQuantity);
      if (currentStock + qtyNum < 0) {
        return { negativeStock: true };
      }

      const stockOp = qtyNum >= 0 ? { increment: round2(qtyNum) } : { decrement: round2(Math.abs(qtyNum)) };
      const updateData = { stockQuantity: stockOp };
      if (unitPrice && Number(unitPrice) > 0) {
        updateData.unitPrice = round2(unitPrice);
      }

      const updated = await tx.product.update({
        where: { id: product.id },
        data: updateData,
      });

      return { product: updated };
    });

    if (outcome.notFound) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }
    if (outcome.negativeStock) {
      return res.status(400).json({ success: false, message: 'Stock adjustment cannot result in negative stock' });
    }

    const mapped = mapRecord(outcome.product);
    return res.json({
      success: true,
      message: `Successfully restocked +${qtyNum} ${mapped.unit || 'units'} of ${mapped.productName}`,
      product: mapped,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Restock or adjust existing raw material batch atomically
 * @route POST /api/inventory/raw-materials/restock
 */
const restockRawMaterial = async (req, res) => {
  try {
    const { rawMaterialId, materialId, quantityToAdd, adjustment, unitPrice } = req.body;
    const targetId = rawMaterialId || materialId;
    const rawDelta = quantityToAdd !== undefined && quantityToAdd !== null ? quantityToAdd : adjustment;

    if (!targetId || rawDelta === undefined || rawDelta === null) {
      return res.status(400).json({ success: false, message: 'Raw material ID and quantity to add are required' });
    }

    const qtyNum = Number(rawDelta);
    if (isNaN(qtyNum) || qtyNum === 0) {
      return res.status(400).json({ success: false, message: 'Quantity to add must be greater than 0' });
    }

    if (quantityToAdd !== undefined && qtyNum <= 0) {
      return res.status(400).json({ success: false, message: 'Quantity to add must be greater than 0' });
    }

    if (!isValidUuid(targetId)) {
      return res.status(404).json({ success: false, message: 'Raw material batch not found' });
    }

    const outcome = await basePrisma.$transaction(async (tx) => {
      const rm = await tx.rawMaterial.findFirst({
        where: buildTenantWhere(req, { id: String(targetId).trim() }),
      });

      if (!rm) {
        return { notFound: true };
      }

      const currentStock = toNumber(rm.quantityInStock);
      if (currentStock + qtyNum < 0) {
        return { negativeStock: true };
      }

      const stockOp = qtyNum >= 0 ? { increment: round2(qtyNum) } : { decrement: round2(Math.abs(qtyNum)) };
      const updateData = { quantityInStock: stockOp };
      if (unitPrice && Number(unitPrice) > 0) {
        updateData.unitPrice = round2(unitPrice);
      }

      const updated = await tx.rawMaterial.update({
        where: { id: rm.id },
        data: updateData,
        include: {
          vendor: { select: VENDOR_SELECT },
        },
      });

      return { rawMaterial: updated };
    });

    if (outcome.notFound) {
      return res.status(404).json({ success: false, message: 'Raw material batch not found' });
    }
    if (outcome.negativeStock) {
      return res.status(400).json({ success: false, message: 'Stock adjustment cannot result in negative stock' });
    }

    const mapped = mapRecord(outcome.rawMaterial);
    return res.json({
      success: true,
      message: `Successfully added +${qtyNum} ${mapped.unit || 'Kg'} to ${mapped.materialName}`,
      rawMaterial: mapped,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete a product from catalog
 * @route DELETE /api/inventory/products/:id
 */
const deleteProduct = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    const result = await basePrisma.product.deleteMany({
      where: buildTenantWhere(req, { id: String(id).trim() }),
    });

    if (result.count === 0) {
      return res.status(404).json({ success: false, message: 'Product not found' });
    }

    return res.json({ success: true, message: 'Product deleted successfully' });
  } catch (error) {
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete product because it is referenced by existing records.',
      });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Delete a raw material batch
 * @route DELETE /api/inventory/raw-materials/:id
 */
const deleteRawMaterial = async (req, res) => {
  try {
    const { id } = req.params;
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Raw material batch not found' });
    }

    const result = await basePrisma.rawMaterial.deleteMany({
      where: buildTenantWhere(req, { id: String(id).trim() }),
    });

    if (result.count === 0) {
      return res.status(404).json({ success: false, message: 'Raw material batch not found' });
    }

    return res.json({ success: true, message: 'Raw material batch deleted successfully' });
  } catch (error) {
    if (error.code === 'P2003') {
      return res.status(400).json({
        success: false,
        message: 'Cannot delete raw material because it is referenced by existing records.',
      });
    }
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Bulk upload products for the user
 * @route POST /api/inventory/products/bulk-upload
 */
const bulkUploadProducts = async (req, res) => {
  try {
    const { products, updateStock = true } = req.body;
    const { tenant_id, userId } = resolveActorIds(req);

    if (!Array.isArray(products) || products.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No product records found to upload. Please supply an array of products.',
      });
    }

    let createdCount = 0;
    let updatedCount = 0;
    let failedCount = 0;
    const errors = [];
    const processedItems = [];

    for (let i = 0; i < products.length; i++) {
      const item = products[i];
      const rawName = item.productName || item.name || item.title;
      const rawPrice = item.unitPrice !== undefined ? item.unitPrice : item.price || item.rate;

      if (!rawName || rawPrice === undefined || isNaN(Number(rawPrice))) {
        failedCount++;
        errors.push({
          row: i + 1,
          item,
          reason: 'Missing product name or valid unit price / rate',
        });
        continue;
      }

      const productName = String(rawName).trim();
      const sku =
        item.sku && String(item.sku).trim()
          ? String(item.sku).trim().toUpperCase()
          : `SKU-${productName.replace(/[^a-zA-Z0-9]/g, '').slice(0, 4).toUpperCase() || 'PROD'}-${Math.floor(1000 + Math.random() * 9000)}`;
      const unitPrice = round2(Number(rawPrice));
      const category = item.category ? String(item.category).trim() : 'Finished Goods';
      const unit = item.unit ? String(item.unit).trim() : 'Pieces';
      const stockQuantity =
        item.stockQuantity !== undefined && !isNaN(Number(item.stockQuantity))
          ? round2(Math.max(0, Number(item.stockQuantity)))
          : 0;
      const minStockLevel =
        item.minStockLevel !== undefined && !isNaN(Number(item.minStockLevel)) ? Number(item.minStockLevel) : 10;

      const outcome = await basePrisma.$transaction(async (tx) => {
        const existing = await tx.product.findFirst({
          where: buildTenantWhere(req, {
            OR: [{ sku }, { productName: { equals: productName, mode: 'insensitive' } }],
          }),
        });

        if (existing) {
          const updateData = { unitPrice };
          if (category && category !== 'Finished Goods') updateData.category = category;
          if (unit && unit !== 'Pieces') updateData.unit = unit;
          if (updateStock && stockQuantity > 0) {
            updateData.stockQuantity = { increment: stockQuantity };
          }
          const updated = await tx.product.update({
            where: { id: existing.id },
            data: updateData,
          });
          return { action: 'UPDATED', product: updated };
        }

        const created = await tx.product.create({
          data: {
            userId,
            tenant_id,
            productName,
            sku,
            category,
            unit,
            unitPrice,
            stockQuantity,
            minStockLevel,
          },
        });
        return { action: 'CREATED', product: created };
      });

      if (outcome.action === 'UPDATED') {
        updatedCount++;
      } else {
        createdCount++;
      }
      processedItems.push({ action: outcome.action, product: mapRecord(outcome.product) });
    }

    return res.status(200).json({
      success: true,
      message: `Bulk processing complete: ${createdCount} created, ${updatedCount} updated, ${failedCount} errors.`,
      stats: {
        totalReceived: products.length,
        created: createdCount,
        updated: updatedCount,
        failed: failedCount,
      },
      errors,
      items: processedItems,
    });
  } catch (error) {
    console.error('Error in bulkUploadProducts:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

/**
 * @desc Bulk import raw materials stock from Excel / Manual sheet
 * @route POST /api/inventory/raw-materials/bulk-import
 */
const bulkImportRawMaterials = async (req, res) => {
  try {
    const { rawMaterials = [] } = req.body;
    const { tenant_id, userId } = resolveActorIds(req);

    if (!Array.isArray(rawMaterials) || rawMaterials.length === 0) {
      return res.status(400).json({
        success: false,
        message: 'No raw material records provided for import. Please supply an array of raw materials.',
      });
    }

    let createdCount = 0;
    let failedCount = 0;
    const errors = [];
    const processedMaterials = [];

    for (let i = 0; i < rawMaterials.length; i++) {
      const row = rawMaterials[i];
      const rawName = row.materialName || row.name || row.item || row.title;
      const rawQty =
        row.quantityInStock !== undefined ? row.quantityInStock : row.quantity || row.qty || row.stock;
      const rawPrice = row.unitPrice !== undefined ? row.unitPrice : row.price || row.cost || row.rate;

      if (!rawName || rawQty === undefined || isNaN(Number(rawQty))) {
        failedCount++;
        errors.push({
          row: i + 1,
          item: row,
          reason: 'Raw material name and valid quantity in stock are required',
        });
        continue;
      }

      const materialName = String(rawName).trim();
      const quantityInStock = round2(Math.max(0, Number(rawQty)));
      const unitPrice = round2(Math.max(0, Number(rawPrice) || 0));
      const category = row.category ? String(row.category).trim() : 'Steel & Metals';
      const unit = row.unit ? String(row.unit).trim() : 'Kg';
      const batchNumber =
        row.batchNumber && String(row.batchNumber).trim()
          ? String(row.batchNumber).trim().toUpperCase()
          : `BATCH-OLD-${Date.now().toString().slice(-4)}-${Math.floor(100 + Math.random() * 900)}`;
      const receivedDate = row.receivedDate ? new Date(row.receivedDate) : new Date();
      const notes = row.notes ? String(row.notes).trim() : 'Imported from historical register / Excel';

      const newRm = await basePrisma.$transaction(async (tx) => {
        let vendor = null;
        const rawVendor = row.vendorName || row.vendor || row.supplier || row.vendorId;
        if (rawVendor) {
          const vendorStr = String(rawVendor).trim();
          if (isValidUuid(vendorStr)) {
            vendor = await tx.party.findFirst({
              where: buildTenantWhere(req, { id: vendorStr }),
            });
          }
          if (!vendor) {
            vendor = await tx.party.findFirst({
              where: buildTenantWhere(req, {
                name: { equals: vendorStr, mode: 'insensitive' },
              }),
            });
          }
          if (!vendor) {
            vendor = await tx.party.create({
              data: {
                userId,
                tenant_id,
                name: vendorStr,
                type: 'VENDOR',
                currentBalance: 0,
                status: 'ACTIVE',
              },
            });
          }
        }

        if (!vendor) {
          vendor = await tx.party.findFirst({
            where: buildTenantWhere(req, { type: { in: ['VENDOR', 'BOTH'] } }),
          });
          if (!vendor) {
            vendor = await tx.party.create({
              data: {
                userId,
                tenant_id,
                name: 'General Material Vendor',
                type: 'VENDOR',
                currentBalance: 0,
                status: 'ACTIVE',
              },
            });
          }
        }

        return tx.rawMaterial.create({
          data: {
            userId,
            tenant_id,
            materialName,
            category,
            vendorId: vendor.id,
            batchNumber,
            unit,
            quantityInStock,
            unitPrice,
            receivedDate,
            notes,
          },
          include: {
            vendor: { select: VENDOR_SELECT },
          },
        });
      });

      processedMaterials.push(mapRecord(newRm));
      createdCount++;
    }

    return res.status(200).json({
      success: true,
      message: `Successfully imported ${createdCount} raw material stocks (${failedCount} skipped).`,
      stats: {
        total: rawMaterials.length,
        created: createdCount,
        failed: failedCount,
      },
      errors,
      rawMaterials: processedMaterials,
    });
  } catch (error) {
    console.error('Error in bulkImportRawMaterials:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  inwardRawMaterial,
  getRawMaterials,
  getProducts,
  createProduct,
  restockProduct,
  restockRawMaterial,
  deleteProduct,
  deleteRawMaterial,
  bulkUploadProducts,
  bulkImportRawMaterials,
};
