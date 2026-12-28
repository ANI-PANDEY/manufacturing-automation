const express = require('express');
const router = express.Router();
const { uploadPaymentProof } = require('../controllers/approvalController');
const {
  getPendingPreDispatch,
  submitPreDispatchQc,
  getReturnQcList,
  initiateReturnQc,
  inspectReturnQc,
  getReturnsSummary,
} = require('../controllers/qcController');

router.get('/pre-dispatch/pending', getPendingPreDispatch);
router.post('/pre-dispatch/:orderId/submit', submitPreDispatchQc);

router.get('/returns', getReturnQcList);
router.post('/returns/initiate', initiateReturnQc);
router.post('/returns/:qcId/inspect', inspectReturnQc);

router.get('/reports/returns-summary', getReturnsSummary);
router.post('/upload-proof', uploadPaymentProof);

module.exports = router;
