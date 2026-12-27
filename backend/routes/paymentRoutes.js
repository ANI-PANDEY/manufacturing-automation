const express = require('express');
const router = express.Router();
const { attachApprovalPolicy, requireRole } = require('../middleware/approvalMiddleware');
const {
  receivePayment,
  getPartyPayments,
  getAllPayments,
  getPaymentById,
  updatePayment,
  deletePayment,
  getPendingPaymentApprovals,
  approvePaymentById,
  rejectPaymentById,
} = require('../controllers/paymentController');

router.get('/', getAllPayments);
router.get('/pending-approvals', requireRole(['OWNER', 'ADMIN']), getPendingPaymentApprovals);
router.post('/receive', attachApprovalPolicy, receivePayment);
router.post('/:id/approve', requireRole(['OWNER', 'ADMIN']), approvePaymentById);
router.post('/:id/reject', requireRole(['OWNER', 'ADMIN']), rejectPaymentById);
router.get('/party/:partyId', getPartyPayments);
router.get('/:id', getPaymentById);
router.put('/:id', updatePayment);
router.delete('/:id', deletePayment);

module.exports = router;

