const { basePrisma } = require('../config/db');
const { toNumber, buildTenantWhere } = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');
const { bulkImportParties } = require('./partyController');
const { bulkUploadProducts, bulkImportRawMaterials } = require('./inventoryController');
const { bulkImportOrders } = require('./orderController');

/**
 * @desc Get Data Migration & System Overview Stats
 * @route GET /api/migration/status
 */
const getMigrationStats = async (req, res) => {
  try {
    const where = buildTenantWhere(req);

    const [partiesCount, productsCount, rawMaterialsCount, ordersCount, parties] = await Promise.all([
      basePrisma.party.count({ where }),
      basePrisma.product.count({ where }),
      basePrisma.rawMaterial.count({ where }),
      basePrisma.order.count({ where }),
      basePrisma.party.findMany({
        where,
        select: {
          openingBalance: true,
          openingBalanceType: true,
          currentBalance: true,
        },
      }),
    ]);

    let totalOpeningBalance = 0;
    let totalReceivable = 0;
    let totalPayable = 0;

    for (const p of parties) {
      const ob = round2(toNumber(p.openingBalance, 0));
      const openType = String(p.openingBalanceType || 'RECEIVABLE').toUpperCase();
      if (openType === 'PAYABLE' || openType === 'TO_PAY') {
        totalPayable = round2(totalPayable + ob);
      } else {
        totalReceivable = round2(totalReceivable + ob);
      }
      totalOpeningBalance = round2(totalOpeningBalance + toNumber(p.currentBalance, 0));
    }

    return res.json({
      success: true,
      stats: {
        partiesCount,
        productsCount,
        rawMaterialsCount,
        ordersCount,
        totalOpeningBalance,
        totalReceivable,
        totalPayable,
      },
    });
  } catch (error) {
    console.error('Error in getMigrationStats:', error);
    return res.status(500).json({ success: false, message: error.message });
  }
};

module.exports = {
  getMigrationStats,
  bulkImportParties,
  bulkUploadProducts,
  bulkImportRawMaterials,
  bulkImportOrders,
};
