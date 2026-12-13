const express = require('express');
const router = express.Router();
const {
  getMembers,
  addMember,
  updateMember,
  revokeMember,
  switchStaffPin,
  getBillingOverview,
  activateOrRenewPlan,
  updateOrgProfile,
  getAuditLogs,
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  getApprovals,
  createApprovalRequest,
  approveRequest,
  rejectRequest,
} = require('../controllers/orgModulesController');

// Team & Staff PIN
router.get('/team/members', getMembers);
router.post('/team/members', addMember);
router.put('/team/members/:id', updateMember);
router.post('/team/members/:id/revoke', revokeMember);
router.post('/team/switch-pin', switchStaffPin);

// Billing & GST Invoicing
router.get('/billing', getBillingOverview);
router.post('/billing/activate', activateOrRenewPlan);
router.put('/billing/org-profile', updateOrgProfile);

// Immutable Audit Logs
router.get('/audit-logs', getAuditLogs);

// Notifications
router.get('/notifications', getNotifications);
router.patch('/notifications/read-all', markAllNotificationsRead);
router.patch('/notifications/:id/read', markNotificationRead);

// Maker-Checker Approvals
router.get('/approvals', getApprovals);
router.post('/approvals', createApprovalRequest);
router.post('/approvals/:id/approve', approveRequest);
router.post('/approvals/:id/reject', rejectRequest);

module.exports = router;
