const express = require('express');
const router = express.Router();
const { requirePlanFeature } = require('../middleware/planMiddleware');
const {
  chatWithCopilot,
  getAiInsights,
  scanBillOcr,
} = require('../controllers/aiController');

router.post('/chat', requirePlanFeature('AI_COPILOT'), chatWithCopilot);
router.get('/insights', requirePlanFeature('AI_COPILOT'), getAiInsights);
router.post('/ocr/scan-bill', requirePlanFeature('AI_OCR'), scanBillOcr);

module.exports = router;
