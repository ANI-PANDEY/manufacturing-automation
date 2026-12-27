const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');

const OWNER_ADMIN_ROLES = new Set(['OWNER', 'ADMIN', 'TENANT_ADMIN', 'SUPER_ADMIN']);

const getEffectiveRole = (user, req = null) => {
  const staffHeaderRole = req?.headers?.['x-staff-role'];
  if (staffHeaderRole && String(staffHeaderRole).trim()) {
    return String(staffHeaderRole).trim().toUpperCase();
  }
  if (!user) return 'STAFF';
  const raw = user.memberRole || user.role || '';
  return String(raw).trim().toUpperCase();
};

const getEffectiveActorName = (user, req = null) => {
  const staffHeaderName = req?.headers?.['x-staff-name'];
  if (staffHeaderName && String(staffHeaderName).trim()) {
    return String(staffHeaderName).trim();
  }
  return user?.name || user?.email || 'Staff';
};

const isOwnerOrAdmin = (user, req = null) => {
  if (!user) return false;
  // If a staff PIN shift is active, enforce that staff member's role!
  const staffHeaderRole = req?.headers?.['x-staff-role'];
  if (staffHeaderRole && String(staffHeaderRole).trim()) {
    return OWNER_ADMIN_ROLES.has(String(staffHeaderRole).trim().toUpperCase());
  }
  if (user.role === 'super_admin' || user.role === 'tenant_admin') {
    if (user.memberRole) {
      return OWNER_ADMIN_ROLES.has(String(user.memberRole).trim().toUpperCase());
    }
    return true;
  }
  return OWNER_ADMIN_ROLES.has(getEffectiveRole(user, req));
};

const requireRole = (allowedRoles = ['OWNER', 'ADMIN']) => {
  const normalized = allowedRoles.map((r) => String(r).toUpperCase());
  return (req, res, next) => {
    if (!req.user) {
      return res.status(401).json({ success: false, message: 'Authentication required.' });
    }
    const effRole = getEffectiveRole(req.user, req);
    const hasOwnerBypass =
      normalized.some((r) => OWNER_ADMIN_ROLES.has(r)) && isOwnerOrAdmin(req.user, req);

    if (hasOwnerBypass || normalized.includes(effRole)) {
      return next();
    }

    return res.status(403).json({
      success: false,
      code: 'APPROVAL_ROLE_REQUIRED',
      message: 'Only Organization Owners or Admins can perform this approval action.',
    });
  };
};

const DEFAULT_THRESHOLDS = {
  require_approval_for_all_payments: true,
  payment_approval_threshold: 0,
  large_dispatch_threshold: 100000,
  large_dispatch_qty_threshold: 500,
};

const loadTenantThresholds = async (tenantId) => {
  if (!tenantId || mongoose.connection?.readyState !== 1 || !mongoose.Types.ObjectId.isValid(tenantId)) {
    return { ...DEFAULT_THRESHOLDS };
  }
  const tenant = await Tenant.findById(tenantId)
    .select('require_approval_for_all_payments payment_approval_threshold large_dispatch_threshold large_dispatch_qty_threshold')
    .lean();
  if (!tenant) return { ...DEFAULT_THRESHOLDS };

  return {
    require_approval_for_all_payments:
      tenant.require_approval_for_all_payments !== undefined ? Boolean(tenant.require_approval_for_all_payments) : true,
    payment_approval_threshold:
      tenant.payment_approval_threshold !== undefined ? Number(tenant.payment_approval_threshold) : 0,
    large_dispatch_threshold:
      tenant.large_dispatch_threshold !== undefined ? Number(tenant.large_dispatch_threshold) : 100000,
    large_dispatch_qty_threshold:
      tenant.large_dispatch_qty_threshold !== undefined ? Number(tenant.large_dispatch_qty_threshold) : 500,
  };
};

/**
 * Middleware that evaluates and attaches approval context for Payments & Large Dispatches
 * and strips any client-supplied status/approvalStatus tampering fields.
 */
const attachApprovalPolicy = async (req, res, next) => {
  try {
    if (req.body && typeof req.body === 'object') {
      delete req.body.approvalStatus;
      delete req.body.selfApproved;
      delete req.body.approvedByUserId;
      delete req.body.approvedAt;
      if (req.body.status === 'APPROVED' || req.body.status === 'COMPLETED' || req.body.status === 'DISPATCHED') {
        delete req.body.status;
      }
    }

    const ownerOrAdmin = isOwnerOrAdmin(req.user, req);
    const thresholds = await loadTenantThresholds(req.tenantId);

    req.approvalContext = {
      isOwnerOrAdmin: ownerOrAdmin,
      effectiveRole: getEffectiveRole(req.user, req),
      actorName: getEffectiveActorName(req.user, req),
      thresholds,
    };
    return next();
  } catch (err) {
    return next(err);
  }
};

module.exports = {
  isOwnerOrAdmin,
  getEffectiveRole,
  getEffectiveActorName,
  requireRole,
  loadTenantThresholds,
  attachApprovalPolicy,
  DEFAULT_THRESHOLDS,
};
