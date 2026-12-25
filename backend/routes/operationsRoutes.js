const express = require('express');
const router = express.Router();
const {
  getWarehouses,
  createWarehouse,
  deleteWarehouse,
  getInventoryMatrix,
  saveInventoryMatrix,
  getTransfers,
  createTransfer,
  getShipments,
  createShipment,
  updateShipmentStatus,
  deleteShipment,
  getDamagedRecords,
  createDamagedRecord,
  deleteDamagedRecord,
  getCartonPresets,
  createCartonPreset,
  deleteCartonPreset,
} = require('../controllers/operationsController');

// Warehouses & Multi-Branch Stock Matrix
router.get('/warehouses', getWarehouses);
router.post('/warehouses', createWarehouse);
router.delete('/warehouses/:id', deleteWarehouse);
router.get('/inventory-matrix', getInventoryMatrix);
router.put('/inventory-matrix', saveInventoryMatrix);

// Inter-Warehouse Transfers
router.get('/transfers', getTransfers);
router.post('/transfers', createTransfer);

// Purchase Shipments
router.get('/shipments', getShipments);
router.post('/shipments', createShipment);
router.patch('/shipments/:id', updateShipmentStatus);
router.delete('/shipments/:id', deleteShipment);

// Damaged Products / Shrinkage Records
router.get('/damaged', getDamagedRecords);
router.post('/damaged', createDamagedRecord);
router.delete('/damaged/:id', deleteDamagedRecord);

// Carton Presets (Box Fit Calculator)
router.get('/cartons', getCartonPresets);
router.post('/cartons', createCartonPreset);
router.delete('/cartons/:id', deleteCartonPreset);

module.exports = router;
