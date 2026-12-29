const mongoose = require('mongoose');
const { getUserFromToken } = require('../controllers/authController');
const { checkTenantAccessStatus } = require('../services/renewalEngine');
const { runWithTenant } = require('../utils/tenantContext');

const normalizeRole = (role) => {
  if (!role) return 'tenant_admin';
  if (role === 'super_admin' || role === 'tenant_admin' || role === 'staff') return role;
  if (role === 'ADMIN') return 'tenant_admin';
  if (role === 'MANAGER' || role === 'OPERATOR') return 'staff';
  return 'tenant_admin';
};

/**
 * Authentication & Multi-Tenant Isolation Middleware
 * Validates JWT/session token, enforces tenant_id isolation, and supports Super Admin impersonation.
 */
const protect = async (req, res, next) => {
  try {
    let token = null;

    if (req.headers.authorization && req.headers.authorization.startsWith('Bearer ')) {
      token = req.headers.authorization.split(' ')[1];
    }

    if (!token) {
      return res.status(401).json({
        success: false,
        message: 'Authentication required. Please log in.',
      });
    }

    let decoded = null;

    // Support offline fallback tokens
    if (token === 'offline_token_admin_2026') {
      decoded = {
        id: 'usr_admin_default',
        email: 'admin@sahajo.com',
        role: 'tenant_admin',
        tenant_id: 'ten_default_001',
        name: 'Sahajo Administrator',
        companyName: 'Sahajo Enterprise',
      };
    } else if (token === 'offline_token_super_admin_2026') {
      decoded = {
        id: 'usr_super_admin',
        email: 'superadmin@sahajo.com',
        role: 'super_admin',
        tenant_id: null,
        name: 'Founder & Super Admin',
        companyName: 'Sahajo SaaS HQ',
      };
    } else {
      decoded = getUserFromToken(token);
    }

    if (!decoded || !decoded.id) {
      return res.status(401).json({
        success: false,
        message: 'Invalid or expired session. Please log in again.',
      });
    }

    // If authenticated via Supabase JWT, hydrate role & tenant_id from MongoDB User if present
    if (decoded.isSupabaseJwt && decoded.email && mongoose.connection?.readyState === 1) {
      const User = require('../models/User');
      const dbUser = await User.findOne({ email: String(decoded.email).toLowerCase() }).lean();
      if (dbUser) {
        decoded.id = String(dbUser._id);
        decoded.role = dbUser.role;
        decoded.tenant_id = dbUser.tenant_id ? String(dbUser.tenant_id) : decoded.tenant_id;
      }
    }

    const role = normalizeRole(decoded.role);
    req.user = { ...decoded, role };
    req.userId = decoded.id;

    // Check for Super Admin Safe Impersonation Header
    const impersonateHeader = req.headers['x-impersonate-tenant'];
    let activeTenantId = decoded.tenant_id || null;

    if (role === 'super_admin' && impersonateHeader) {
      activeTenantId = String(impersonateHeader).trim();
      req.isImpersonating = true;
    } else {
      req.isImpersonating = false;
    }

    req.tenantId = activeTenantId;

    // Enforce subscription lock & 15-day Trial Expiry soft-lock (allow /api/auth and GETs on TRIAL_EXPIRED)
    if (role !== 'super_admin' && activeTenantId && !req.originalUrl.startsWith('/api/auth')) {
      const access = await checkTenantAccessStatus(activeTenantId);
      req.tenantPlan = {
        plan_code: access.plan_code || 'TRIAL',
        subscription_status: access.subscription_status || 'TRIAL_ACTIVE',
        max_users: access.max_users || 1,
        enabled_features: access.enabled_features || [],
        trial_ends_at: access.trial_ends_at || null,
        daysRemaining: access.daysRemaining ?? 0,
      };

      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_LOCKED',
          status: access.status,
          message:
            access.status === 'suspended'
              ? 'Your organization account has been suspended. Please contact support.'
              : 'Your subscription has expired. Please renew your plan to continue.',
          tenant: access.tenant,
          subscription: access.subscription,
        });
      }

      // Soft-lock when 15-day Trial Pack has expired: allow GET (read-only) + billing upgrade, block mutating actions
      if (access.subscription_status === 'TRIAL_EXPIRED' && req.method !== 'GET') {
        if (!req.originalUrl.startsWith('/api/org/billing')) {
          return res.status(403).json({
            success: false,
            code: 'TRIAL_EXPIRED',
            subscription_status: 'TRIAL_EXPIRED',
            message: 'Your 15-day trial has ended. Please upgrade your plan or contact the Aevyom team.',
          });
        }
      }
    }

    const isDemoAdmin =
      !req.isImpersonating &&
      (decoded.email === 'admin@sahajo.com' ||
      decoded.id === 'usr_admin_default');
    req.isDemoAdmin = isDemoAdmin;

    if (role === 'super_admin' && !activeTenantId) {
      // Super admin without impersonation has global view
      req.userFilter = {};
    } else if (activeTenantId) {
      const tenantObjId = mongoose.Types.ObjectId.isValid(activeTenantId)
        ? new mongoose.Types.ObjectId(activeTenantId)
        : activeTenantId;

      req.userFilter = { tenant_id: tenantObjId };
    } else if (isDemoAdmin) {
      req.userFilter = {
        $or: [
          { user: decoded.id },
          ...(mongoose.Types.ObjectId.isValid(decoded.id) ? [{ user: new mongoose.Types.ObjectId(decoded.id) }] : []),
          { user: { $exists: false } },
          { user: null },
        ],
      };
    } else {
      req.userFilter = {
        user: mongoose.Types.ObjectId.isValid(decoded.id)
          ? new mongoose.Types.ObjectId(decoded.id)
          : decoded.id,
      };
    }

    return runWithTenant(activeTenantId, () => next());
  } catch (error) {
    console.error('[Auth Middleware Error]:', error);
    return res.status(401).json({
      success: false,
      message: 'Authentication failed: ' + error.message,
    });
  }
};

/**
 * Strict Super Admin Guard Middleware
 * Protects all /api/super-admin/* endpoints.
 */
const verifySuperAdmin = (req, res, next) => {
  if (!req.user || req.user.role !== 'super_admin') {
    return res.status(403).json({
      success: false,
      message: 'Access denied. Super Admin privileges required.',
    });
  }
  next();
};

module.exports = { protect, verifySuperAdmin, normalizeRole };
