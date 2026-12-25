const express = require('express');
const router = express.Router();
const {
  getOverview,
  getTenants,
  createTenant,
  updateTenantDetails,
  updateTenantPlanAndRenewal,
  updateTenantStatus,
  deleteTenant,
  impersonateTenant,
  getTenantAuditLogs,
  getAllAuditLogs,
  getPlans,
  createPlan,
  updatePlan,
  runRenewalCheck,
} = require('../controllers/superAdminController');

router.get('/overview', getOverview);
router.get('/tenants', getTenants);
router.post('/tenants', createTenant);
router.put('/tenants/:id', updateTenantDetails);
router.put('/tenants/:id/plan', updateTenantPlanAndRenewal);
router.patch('/tenants/:id/status', updateTenantStatus);
router.delete('/tenants/:id', deleteTenant);
router.post('/tenants/:id/impersonate', impersonateTenant);
router.get('/tenants/:id/logs', getTenantAuditLogs);
router.get('/logs', getAllAuditLogs);
router.get('/plans', getPlans);
router.post('/plans', createPlan);
router.put('/plans/:id', updatePlan);
router.post('/run-renewal-check', runRenewalCheck);

module.exports = router;
