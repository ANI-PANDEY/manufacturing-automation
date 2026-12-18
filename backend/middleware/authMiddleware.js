const { controlPrisma, getTenantPrisma } = require('../config/clusterManager');
const { sanitizeTenantForResponse } = require('../utils/cryptoUtils');
const { getUserFromToken } = require('../controllers/authController');
const { checkTenantAccessStatus } = require('../services/renewalEngine');
const { isValidUuid, mapRecord } = require('../utils/prismaHelpers');
const { runWithTenant } = require('../utils/tenantContext');

const normalizeRole = (role) => {
  if (!role) return 'tenant_admin';
  if (role === 'super_admin' || role === 'tenant_admin' || role === 'staff') return role;
  if (role === 'ADMIN') return 'tenant_admin';
  if (role === 'MANAGER' || role === 'OPERATOR') return 'staff';
  return 'tenant_admin';
};

/**
 * Authentication & Multi-Cluster Tenant Isolation Middleware.
 * Resolves user/tenant metadata strictly from control_plane and binds the tenant's isolated PrismaClient
 * into AsyncLocalStorage for downstream data-plane routes.
 */
const protect = async (req, res, next) => {
  try {
    if (process.env.NODE_ENV === 'production' && !(process.env.JWT_SECRET && String(process.env.JWT_SECRET).trim())) {
      return res.status(500).json({
        success: false,
        message: 'Server configuration error: JWT_SECRET is missing in production.',
      });
    }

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
    const allowOfflineTokens =
      process.env.NODE_ENV !== 'production' && process.env.ALLOW_OFFLINE_TOKENS === 'true';

    // Support offline fallback tokens only when explicitly enabled in non-production
    if (allowOfflineTokens && token === 'offline_token_admin_2026') {
      decoded = {
        id: 'usr_admin_default',
        _id: 'usr_admin_default',
        email: 'admin@sahajo.com',
        role: 'tenant_admin',
        tenant_id: 'ten_default_001',
        tenantId: 'ten_default_001',
        name: 'Sahajo Administrator',
        companyName: 'Sahajo Enterprise',
      };
    } else if (allowOfflineTokens && token === 'offline_token_super_admin_2026') {
      decoded = {
        id: 'usr_super_admin',
        _id: 'usr_super_admin',
        email: 'superadmin@sahajo.com',
        role: 'super_admin',
        tenant_id: null,
        tenantId: null,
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

    // Hydrate User strictly from control_plane (never trust schema_name in JWT)
    let dbUser = null;
    if (decoded.isSupabaseJwt && decoded.email) {
      dbUser = await controlPrisma.user.findUnique({
        where: { email: String(decoded.email).toLowerCase().trim() },
      });
    } else if (isValidUuid(String(decoded.id))) {
      dbUser = await controlPrisma.user.findUnique({
        where: { id: String(decoded.id) },
      });
    }

    if (dbUser) {
      decoded.id = String(dbUser.id);
      decoded._id = String(dbUser.id);
      decoded.role = dbUser.role;
      decoded.tenant_id = dbUser.tenant_id ? String(dbUser.tenant_id) : decoded.tenant_id || null;
      decoded.tenantId = decoded.tenant_id;
      decoded.name = dbUser.name || decoded.name;
      decoded.companyName = dbUser.companyName || decoded.companyName;
    }

    const role = normalizeRole(decoded.role);
    const decodedTenantId = decoded.tenant_id || decoded.tenantId || null;

    // Check for Super Admin Safe Impersonation Header
    const rawImpersonate = req.headers['x-impersonate-tenant'];
    const impersonateHeader = rawImpersonate ? String(rawImpersonate).trim() : '';
    const hasImpersonateValue = Boolean(
      impersonateHeader && impersonateHeader !== 'null' && impersonateHeader !== 'undefined'
    );
    let activeTenantId = decodedTenantId || null;

    if (role === 'super_admin' && hasImpersonateValue) {
      activeTenantId = impersonateHeader;
      req.isImpersonating = true;
    } else {
      req.isImpersonating = false;
    }

    const validTenantId = activeTenantId && isValidUuid(String(activeTenantId)) ? String(activeTenantId) : null;

    if (role === 'super_admin' && req.isImpersonating && !validTenantId) {
      return res.status(400).json({
        success: false,
        message: 'Invalid tenant ID format for impersonation.',
      });
    }

    let resolvedTenant = null;
    if (role === 'super_admin' && req.isImpersonating && validTenantId) {
      const impersonatedTenant = await controlPrisma.tenant.findUnique({ where: { id: validTenantId } });
      if (!impersonatedTenant) {
        return res.status(404).json({
          success: false,
          message: 'Impersonated tenant not found.',
        });
      }
      resolvedTenant = sanitizeTenantForResponse(mapRecord(impersonatedTenant));
    }

    // Super Admin accessing tenant data routes without explicit impersonation is rejected
    if (
      role === 'super_admin' &&
      !validTenantId &&
      !req.originalUrl.startsWith('/api/super-admin') &&
      !req.originalUrl.startsWith('/api/auth')
    ) {
      return res.status(400).json({
        success: false,
        message: 'Super Admin must impersonate a tenant to access tenant workspace data.',
      });
    }

    req.user = {
      ...decoded,
      id: String(decoded.id),
      _id: String(decoded.id),
      role,
      tenant_id: validTenantId,
      tenantId: validTenantId,
    };
    req.userId = String(decoded.id);
    req.tenantId = validTenantId;
    req.tenant = resolvedTenant;

    // Enforce subscription lock BEFORE resolving data-plane client for non-super-admin users
    if (role !== 'super_admin' && validTenantId && !req.originalUrl.startsWith('/api/auth')) {
      const access = await checkTenantAccessStatus(validTenantId);
      if (access.tenant) {
        req.tenant = sanitizeTenantForResponse(access.tenant);
      }
      if (!access.allowed) {
        return res.status(403).json({
          success: false,
          code: 'SUBSCRIPTION_LOCKED',
          status: access.status,
          message:
            access.status === 'suspended'
              ? 'Your organization account has been suspended. Please contact support.'
              : 'Your subscription has expired. Please renew your plan to continue.',
          tenant: req.tenant,
          subscription: access.subscription,
        });
      }
    } else if (validTenantId && !req.tenant) {
      const tenantRow = await controlPrisma.tenant.findUnique({ where: { id: validTenantId } });
      if (tenantRow) {
        req.tenant = sanitizeTenantForResponse(mapRecord(tenantRow));
      }
    }

    // Bind isolated @prisma/tenant-client for downstream tenant data-plane handlers
    let tenantPrisma = null;
    if (validTenantId) {
      tenantPrisma = await getTenantPrisma(validTenantId, {
        role,
        impersonateTenantId: req.isImpersonating ? validTenantId : null,
      });

      // Resolve OrgMember RBAC profile inside the tenant's isolated data-plane schema
      const orClauses = [];
      if (isValidUuid(String(decoded.id))) {
        orClauses.push({ user_id: String(decoded.id) });
      }
      if (decoded.email) {
        orClauses.push({ email: String(decoded.email).toLowerCase().trim() });
      }
      if (orClauses.length > 0) {
        const orgMember = await tenantPrisma.orgMember.findFirst({
          where: {
            tenant_id: validTenantId,
            OR: orClauses,
          },
        });

        if (role === 'staff' && orgMember && !orgMember.is_active) {
          return res.status(403).json({
            success: false,
            message: 'Your staff access has been deactivated by your organization admin.',
          });
        }

        if (orgMember) {
          req.user.memberId = String(orgMember.id);
          req.user.memberRole = orgMember.role;
          req.user.custom_permissions = orgMember.custom_permissions;
        }
      }
    }

    req.tenantPrisma = tenantPrisma;

    const isDemoAdmin =
      !req.isImpersonating &&
      (decoded.email === 'admin@sahajo.com' ||
        decoded.email === 'admin@stackpulse.com' ||
        decoded.id === 'usr_admin_default');
    req.isDemoAdmin = isDemoAdmin;

    if (role === 'super_admin' && !validTenantId) {
      req.userFilter = {};
    } else if (validTenantId) {
      req.userFilter = { tenant_id: validTenantId };
    } else {
      req.userFilter = { userId: String(decoded.id) };
    }

    return runWithTenant(validTenantId, tenantPrisma, () => next());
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
