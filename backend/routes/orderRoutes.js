const express = require('express');
const router = express.Router();
const { attachApprovalPolicy } = require('../middleware/approvalMiddleware');
const {
  createOrder,
  bulkImportOrders,
  getOrders,
  getOrderById,
  deleteOrder,
} = require('../controllers/orderController');

router.post('/', attachApprovalPolicy, createOrder);
router.post('/bulk-import', bulkImportOrders);
router.get('/', getOrders);
router.get('/:id', getOrderById);
router.delete('/:id', deleteOrder);

module.exports = router;
