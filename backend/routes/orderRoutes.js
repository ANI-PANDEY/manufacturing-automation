const express = require('express');
const router = express.Router();
const { attachApprovalPolicy } = require('../middleware/approvalMiddleware');
const {
  createOrder,
  updateOrder,
  dispatchOrder,
  getLastBookedPrices,
  bulkImportOrders,
  getOrders,
  getOrderById,
  deleteOrder,
} = require('../controllers/orderController');

router.get('/last-prices', getLastBookedPrices);
router.post('/', attachApprovalPolicy, createOrder);
router.post('/:id/dispatch', dispatchOrder);
router.put('/:id', updateOrder);
router.patch('/:id', updateOrder);
router.post('/bulk-import', bulkImportOrders);
router.get('/', getOrders);
router.get('/:id', getOrderById);
router.delete('/:id', deleteOrder);

module.exports = router;
