const express = require('express');
const router = express.Router();
const { requireRole } = require('../middleware/approvalMiddleware');
const { requirePlanFeature } = require('../middleware/planMiddleware');
const {
  getApprovals,
  getApprovalSettings,
  updateApprovalSettings,
  approveRequest,
  rejectRequest,
  uploadPaymentProof,
} = require('../controllers/approvalController');

router.use(requirePlanFeature('APPROVALS'));

router.get('/', getApprovals);
router.get('/pending', getApprovals);
router.post('/upload-proof', uploadPaymentProof);
router.get('/settings', getApprovalSettings);
router.put('/settings', requireRole(['OWNER', 'ADMIN']), updateApprovalSettings);
router.post('/:id/approve', requireRole(['OWNER', 'ADMIN']), approveRequest);
router.post('/:id/reject', requireRole(['OWNER', 'ADMIN']), rejectRequest);

module.exports = router;
