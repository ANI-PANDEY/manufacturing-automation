const crypto = require('crypto');
const { basePrisma } = require('../config/db');
const { isValidUuid, mapRecord } = require('../utils/prismaHelpers');
const { checkTenantAccessStatus } = require('../services/renewalEngine');

const hashPassword = (password, salt) => {
  return crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
};

const generateSalt = () => {
  return crypto.randomBytes(16).toString('hex');
};

const normalizeEmail = (input) => {
  if (!input) return '';
  let clean = String(input).toLowerCase().trim();
  if (!clean.includes('@')) {
    clean = `${clean}@sahajo.com`;
  }
  return clean;
};

const formatAuthRole = (role) => {
  if (role === 'ADMIN') return 'tenant_admin';
  if (role === 'MANAGER' || role === 'OPERATOR') return 'staff';
  return role || 'tenant_admin';
};

const getJwtSecret = () => {
  const secret = process.env.JWT_SECRET && String(process.env.JWT_SECRET).trim();
  if (process.env.NODE_ENV === 'production' && !secret) {
    throw new Error('FATAL: JWT_SECRET must be set in production.');
  }
  return secret || 'erp_secret_key_2026';
};

const generateSessionToken = (user) => {
  const userId = user.id || user._id;
  const normalizedRole = formatAuthRole(user.role);
  const tenantId = user.tenant_id ? String(user.tenant_id) : null;
  const nowSec = Math.floor(Date.now() / 1000);
  const payloadObj = {
    id: userId,
    _id: userId,
    email: user.email,
    name: user.name,
    role: normalizedRole,
    tenant_id: tenantId,
    tenantId,
    companyName: user.companyName || 'Sahajo Enterprise',
    iat: nowSec,
    exp: nowSec + 7 * 24 * 60 * 60,
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj)).toString('base64url');
  const signature = crypto.createHmac('sha256', getJwtSecret()).update(payloadB64).digest('hex');
  return `${signature}.${payloadB64}`;
};

const verifyTimingSafeHex = (providedHex, expectedHex) => {
  if (typeof providedHex !== 'string' || typeof expectedHex !== 'string') return false;
  if (!/^[0-9a-f]+$/i.test(providedHex) || providedHex.length !== expectedHex.length) return false;
  const providedBuf = Buffer.from(providedHex, 'hex');
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  return providedBuf.length === expectedBuf.length && crypto.timingSafeEqual(providedBuf, expectedBuf);
};

const getUserFromToken = (token) => {
  try {
    if (!token || typeof token !== 'string' || !token.includes('.')) return null;
    const parts = token.split('.');

    // 2-part Express HMAC-SHA256 session token
    if (parts.length === 2) {
      const [sigHex, payloadPart] = parts;
      if (!sigHex || !payloadPart) return null;

      const expectedHex = crypto.createHmac('sha256', getJwtSecret()).update(payloadPart).digest('hex');
      if (!verifyTimingSafeHex(sigHex, expectedHex)) return null;

      const b64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
      const parsed = JSON.parse(Buffer.from(b64, 'base64').toString('utf-8'));
      const nowSec = Math.floor(Date.now() / 1000);
      if (!parsed || typeof parsed.exp !== 'number' || nowSec >= parsed.exp) {
        return null;
      }

      if (parsed.id && !parsed._id) parsed._id = parsed.id;
      if (parsed.tenant_id && !parsed.tenantId) parsed.tenantId = parsed.tenant_id;
      return parsed;
    }

    // 3-part Supabase JWT (requires SUPABASE_JWT_SECRET for HS256 signature verification)
    if (parts.length === 3) {
      const supabaseSecret = process.env.SUPABASE_JWT_SECRET;
      if (!supabaseSecret) return null;

      const [headerPart, payloadPart, sigPart] = parts;
      const expectedSig = crypto
        .createHmac('sha256', supabaseSecret)
        .update(`${headerPart}.${payloadPart}`)
        .digest();
      const providedSig = Buffer.from(sigPart.replace(/-/g, '+').replace(/_/g, '/'), 'base64');
      if (providedSig.length !== expectedSig.length || !crypto.timingSafeEqual(providedSig, expectedSig)) {
        return null;
      }

      const b64 = payloadPart.replace(/-/g, '+').replace(/_/g, '/');
      const parsed = JSON.parse(Buffer.from(b64, 'base64').toString('utf-8'));
      const nowSec = Math.floor(Date.now() / 1000);
      if (!parsed || !parsed.sub || typeof parsed.exp !== 'number' || nowSec >= parsed.exp) {
        return null;
      }

      return {
        id: parsed.sub,
        _id: parsed.sub,
        email: parsed.email || '',
        name: parsed.user_metadata?.full_name || parsed.email || 'User',
        role: parsed.user_metadata?.role || 'tenant_admin',
        tenant_id: parsed.user_metadata?.tenant_id || null,
        tenantId: parsed.user_metadata?.tenant_id || null,
        companyName: parsed.user_metadata?.company_name || 'Manufacturing Enterprise',
        isSupabaseJwt: true,
      };
    }

    return null;
  } catch (err) {
    return null;
  }
};

const DEFAULT_PLANS = [
  {
    name: 'Starter',
    price: 1999,
    billing_cycle: 'monthly',
    max_users: 5,
    features: ['Inventory & Raw Materials', 'Dispatch Invoices', 'Party Ledger (Bahi-Khata)'],
    is_active: true,
  },
  {
    name: 'Growth',
    price: 4999,
    billing_cycle: 'monthly',
    max_users: 20,
    features: [
      'Everything in Starter',
      'Multi-User Staff RBAC & Quick PIN',
      'Maker-Checker Approvals',
      'Historical Bills Migration',
    ],
    is_active: true,
  },
  {
    name: 'Enterprise',
    price: 9999,
    billing_cycle: 'monthly',
    max_users: 100,
    features: [
      'Unlimited Parties & Invoices',
      'Multi-Branch Support',
      'Priority Dedicated Support',
      'Custom ERP Integrations',
    ],
    is_active: true,
  },
];

const ensureDefaultPlans = async () => {
  for (const planSpec of DEFAULT_PLANS) {
    const existing = await basePrisma.plan.findUnique({ where: { name: planSpec.name } });
    if (!existing) {
      await basePrisma.plan.create({ data: planSpec });
    }
  }
};

/**
 * Automatically seeds default plans, superadmin@sahajo.com, and admin@sahajo.com
 * (plus Sahajo Enterprise tenant & active subscription) in PostgreSQL.
 */
const ensureDefaultAdmin = async () => {
  try {
    await ensureDefaultPlans();

    const legacyAdmin = await basePrisma.user.findUnique({ where: { email: 'admin@manufacturer.com' } });
    const oldStackPulseAdmin = await basePrisma.user.findUnique({ where: { email: 'admin@stackpulse.com' } });
    let admin = await basePrisma.user.findUnique({ where: { email: 'admin@sahajo.com' } });

    if (oldStackPulseAdmin && !admin) {
      admin = await basePrisma.user.update({
        where: { id: oldStackPulseAdmin.id },
        data: {
          email: 'admin@sahajo.com',
          name:
            oldStackPulseAdmin.name === 'StackPulse Administrator'
              ? 'Sahajo Administrator'
              : oldStackPulseAdmin.name,
          companyName:
            oldStackPulseAdmin.companyName === 'StackPulse Enterprise'
              ? 'Sahajo Enterprise'
              : oldStackPulseAdmin.companyName,
        },
      });
      console.log('[Auth]: Legacy admin@stackpulse.com migrated to admin@sahajo.com.');
    } else if (oldStackPulseAdmin && admin) {
      await basePrisma.user.delete({ where: { id: oldStackPulseAdmin.id } });
      console.log('[Auth]: Purged duplicate legacy admin@stackpulse.com.');
    }

    const remainingLegacyUsers = await basePrisma.user.findMany({
      where: { email: { endsWith: '@stackpulse.com', mode: 'insensitive' } },
    });
    for (const u of remainingLegacyUsers) {
      const nextEmail = u.email.replace(/@stackpulse\.com$/i, '@sahajo.com').toLowerCase();
      const conflict = await basePrisma.user.findUnique({ where: { email: nextEmail } });
      if (!conflict) {
        await basePrisma.user.update({
          where: { id: u.id },
          data: { email: nextEmail },
        });
        console.log(`[Auth]: Migrated user to ${nextEmail}.`);
      }
    }

    if (legacyAdmin && admin) {
      await basePrisma.$transaction([
        basePrisma.party.updateMany({ where: { userId: legacyAdmin.id }, data: { userId: admin.id } }),
        basePrisma.product.updateMany({ where: { userId: legacyAdmin.id }, data: { userId: admin.id } }),
        basePrisma.rawMaterial.updateMany({ where: { userId: legacyAdmin.id }, data: { userId: admin.id } }),
        basePrisma.order.updateMany({ where: { userId: legacyAdmin.id }, data: { userId: admin.id } }),
        basePrisma.paymentTransaction.updateMany({ where: { userId: legacyAdmin.id }, data: { userId: admin.id } }),
        basePrisma.user.deleteMany({ where: { email: 'admin@manufacturer.com' } }),
      ]);
      console.log('[Auth]: Legacy admin@manufacturer.com purged from DB.');
    } else if (legacyAdmin && !admin) {
      admin = await basePrisma.user.update({
        where: { id: legacyAdmin.id },
        data: {
          email: 'admin@sahajo.com',
          name: 'Sahajo Administrator',
          companyName: 'Sahajo Enterprise',
        },
      });
      console.log('[Auth]: Legacy admin@manufacturer.com converted to admin@sahajo.com.');
    }

    await basePrisma.user.deleteMany({
      where: { email: { endsWith: '@manufacturer.com', mode: 'insensitive' } },
    });

    if (!admin) {
      console.log('[Auth]: No admin found in DB. Auto-seeding default Sahajo Admin account...');
      const salt = generateSalt();
      const passwordHash = hashPassword('admin123', salt);
      const securityCodeHash = hashPassword('1234', salt);
      admin = await basePrisma.user.create({
        data: {
          name: 'Sahajo Administrator',
          email: 'admin@sahajo.com',
          passwordHash,
          salt,
          securityCodeHash,
          role: 'ADMIN',
          companyName: 'Sahajo Enterprise',
        },
      });
      console.log('[Auth]: Default Sahajo Admin user created in DB -> admin@sahajo.com');
    } else if (!admin.securityCodeHash) {
      admin = await basePrisma.user.update({
        where: { id: admin.id },
        data: { securityCodeHash: hashPassword('1234', admin.salt) },
      });
    }

    // Ensure default Super Admin exists
    const existingSuperAdmin = await basePrisma.user.findUnique({ where: { email: 'superadmin@sahajo.com' } });
    if (!existingSuperAdmin) {
      const saSalt = generateSalt();
      await basePrisma.user.create({
        data: {
          name: 'Founder & Super Admin',
          email: 'superadmin@sahajo.com',
          passwordHash: hashPassword('superadmin123', saSalt),
          salt: saSalt,
          securityCodeHash: hashPassword('1234', saSalt),
          role: 'super_admin',
          tenant_id: null,
          companyName: 'Sahajo SaaS HQ',
        },
      });
      console.log('[Auth]: Default Super Admin created in DB -> superadmin@sahajo.com');
    }

    // Ensure default admin has a dedicated Tenant & active Subscription in PostgreSQL
    if (admin && !admin.tenant_id) {
      let defaultTenant = await basePrisma.tenant.findFirst({
        where: { email: 'admin@sahajo.com' },
      });

      if (!defaultTenant) {
        defaultTenant = await basePrisma.$transaction(async (tx) => {
          const tenant = await tx.tenant.create({
            data: {
              company_name: 'Sahajo Enterprise',
              owner_name: 'Sahajo Administrator',
              email: 'admin@sahajo.com',
              phone: '+91 98201 12345',
              gst_number: '27AAACS1234A1Z5',
              city_state: 'Mumbai, Maharashtra',
              status: 'active',
            },
          });

          const plan =
            (await tx.plan.findFirst({ where: { name: 'Enterprise' } })) ||
            (await tx.plan.findFirst());

          if (plan) {
            const renewalDate = new Date();
            renewalDate.setDate(renewalDate.getDate() + 365);

            await tx.subscription.create({
              data: {
                tenant_id: tenant.id,
                plan_id: plan.id,
                amount_paid: plan.price,
                start_date: new Date(),
                renewal_date: renewalDate,
                grace_period_days: 3,
                payment_status: 'paid',
                payment_mode: 'Bank_Transfer',
                transaction_ref: 'INIT-SAHAJO-2026',
                notes: 'Default Sahajo Enterprise subscription',
              },
            });
          }

          return tenant;
        });
      }

      admin = await basePrisma.user.update({
        where: { id: admin.id },
        data: { tenant_id: defaultTenant.id },
      });
    }

    if (admin) {
      await Promise.all([
        basePrisma.party.updateMany({ where: { userId: null }, data: { userId: admin.id } }),
        basePrisma.product.updateMany({ where: { userId: null }, data: { userId: admin.id } }),
        basePrisma.rawMaterial.updateMany({ where: { userId: null }, data: { userId: admin.id } }),
        basePrisma.order.updateMany({ where: { userId: null }, data: { userId: admin.id } }),
        basePrisma.paymentTransaction.updateMany({ where: { userId: null }, data: { userId: admin.id } }),
      ]);
      return admin;
    }

    return null;
  } catch (err) {
    console.warn('[Auth Warning]: DB check skipped:', err.message);
    return null;
  }
};

exports.login = async (req, res, next) => {
  try {
    const { email, password } = req.body;

    if (!email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Please provide both email/username and password',
      });
    }

    const cleanEmail = normalizeEmail(email);

    if (cleanEmail === 'admin@manufacturer.com' || cleanEmail.endsWith('@manufacturer.com')) {
      return res.status(401).json({
        success: false,
        message: 'The manufacturer account has been removed. Please log in with admin@sahajo.com (or username "admin").',
      });
    }

    if (cleanEmail.endsWith('@stackpulse.com')) {
      return res.status(401).json({
        success: false,
        code: 'LEGACY_DOMAIN_RETIRED',
        message: 'The @stackpulse.com domain has been retired. Please log in with your @sahajo.com account.',
      });
    }

    const user = await basePrisma.user.findUnique({ where: { email: cleanEmail } });

    if (!user) {
      return res.status(404).json({
        success: false,
        code: 'USER_NOT_FOUND',
        message: 'No user found with that email or username.',
      });
    }

    const computedHash = hashPassword(password, user.salt);
    if (computedHash !== user.passwordHash) {
      return res.status(401).json({
        success: false,
        code: 'INVALID_PASSWORD',
        message: 'Incorrect password. Please check your password and try again.',
      });
    }

    const normalizedRole = formatAuthRole(user.role);
    const tenantId = user.tenant_id ? String(user.tenant_id) : null;

    let staffPermissions = null;
    let memberRole = null;
    let memberId = null;
    if (normalizedRole === 'staff' && tenantId && isValidUuid(tenantId)) {
      const member = await basePrisma.orgMember.findFirst({
        where: {
          tenant_id: tenantId,
          OR: [{ user_id: user.id }, { email: user.email }],
        },
      });
      if (member) {
        if (!member.is_active) {
          return res.status(403).json({
            success: false,
            message: 'Your staff access has been deactivated by your organization admin.',
          });
        }
        await basePrisma.orgMember.update({
          where: { id: member.id },
          data: { last_login_at: new Date() },
        });
        staffPermissions = member.custom_permissions;
        memberRole = member.role;
        memberId = String(member.id);
      }
    }

    const token = generateSessionToken({ ...user, role: normalizedRole, tenant_id: tenantId });

    let tenantAccess = { allowed: true, status: 'active', tenant: null, subscription: null };
    if (normalizedRole !== 'super_admin' && tenantId) {
      tenantAccess = await checkTenantAccessStatus(tenantId);
    }

    return res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        _id: user.id,
        name: user.name,
        email: user.email,
        role: normalizedRole,
        memberRole,
        memberId,
        custom_permissions: staffPermissions,
        tenant_id: tenantId,
        tenantId,
        companyName: tenantAccess.tenant?.company_name || user.companyName,
        tenant: tenantAccess.tenant ? mapRecord(tenantAccess.tenant) : null,
        subscription: tenantAccess.subscription ? mapRecord(tenantAccess.subscription) : null,
        subscriptionAllowed: tenantAccess.allowed,
        subscriptionStatus: tenantAccess.status,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Login server error' });
  }
};

exports.register = async (req, res, next) => {
  try {
    const { name, email, password, role, companyName, secretCode } = req.body;

    if (!name || !email || !password) {
      return res.status(400).json({
        success: false,
        message: 'Name, email, and password are required',
      });
    }

    const cleanEmail = normalizeEmail(email);

    if (cleanEmail.endsWith('@stackpulse.com')) {
      return res.status(400).json({
        success: false,
        code: 'LEGACY_DOMAIN_RETIRED',
        message: 'The @stackpulse.com domain has been retired. Please register with an @sahajo.com or valid email.',
      });
    }

    const existingUser = await basePrisma.user.findUnique({ where: { email: cleanEmail } });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: `An account with ${cleanEmail} already exists. Please sign in.`,
      });
    }

    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);
    const cleanSecretCode = secretCode && String(secretCode).trim() ? String(secretCode).trim().toLowerCase() : '1234';
    const securityCodeHash = hashPassword(cleanSecretCode, salt);

    const normalizedRole = role === 'staff' || role === 'MANAGER' || role === 'OPERATOR' ? 'staff' : 'tenant_admin';
    const cleanCompany = (companyName && companyName.trim()) || 'Manufacturing Enterprise';

    const { tenantObj, subObj, newUserObj } = await basePrisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.create({
        data: {
          company_name: cleanCompany,
          owner_name: name.trim(),
          email: cleanEmail,
          phone: req.body.phone && String(req.body.phone).trim() ? String(req.body.phone).trim() : 'N/A',
          status: 'trial',
        },
      });

      let starterPlan = (await tx.plan.findFirst({ where: { name: 'Starter' } })) || (await tx.plan.findFirst());
      if (!starterPlan) {
        starterPlan = await tx.plan.create({
          data: DEFAULT_PLANS[0],
        });
      }

      let sub = null;
      if (starterPlan) {
        const renewalDate = new Date();
        renewalDate.setDate(renewalDate.getDate() + 14);
        sub = await tx.subscription.create({
          data: {
            tenant_id: tenant.id,
            plan_id: starterPlan.id,
            amount_paid: 0,
            start_date: new Date(),
            renewal_date: renewalDate,
            grace_period_days: 3,
            payment_status: 'pending',
            payment_mode: 'Other',
            notes: '14-day self-serve trial',
          },
          include: { plan: true },
        });
      }

      await tx.adminAuditLog.create({
        data: {
          admin_email: cleanEmail,
          tenant_id: tenant.id,
          action: 'TENANT_CREATED',
          details: {
            company_name: cleanCompany,
            owner_name: name.trim(),
            email: cleanEmail,
            source: 'self_registration',
          },
        },
      });

      const createdUser = await tx.user.create({
        data: {
          name: name.trim(),
          email: cleanEmail,
          passwordHash,
          salt,
          securityCodeHash,
          role: normalizedRole,
          tenant_id: tenant.id,
          companyName: cleanCompany,
        },
      });

      return { tenantObj: tenant, subObj: sub, newUserObj: createdUser };
    });

    const token = generateSessionToken(newUserObj);
    const mappedTenant = mapRecord(tenantObj);
    const mappedSub = subObj ? mapRecord(subObj, { plan_id: subObj.plan ? mapRecord(subObj.plan) : subObj.plan_id }) : null;

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      token,
      user: {
        id: newUserObj.id,
        _id: newUserObj.id,
        name: newUserObj.name,
        email: newUserObj.email,
        role: normalizedRole,
        tenant_id: String(tenantObj.id),
        tenantId: String(tenantObj.id),
        companyName: newUserObj.companyName,
        tenant: mappedTenant,
        subscription: mappedSub,
        subscriptionAllowed: true,
        subscriptionStatus: 'trial',
      },
    });
  } catch (error) {
    if (error.code === 'P2002') {
      return res.status(409).json({
        success: false,
        message: 'An account or organization with this email already exists.',
      });
    }
    return res.status(500).json({ success: false, message: error.message || 'Registration server error' });
  }
};

exports.resetPassword = async (req, res, next) => {
  try {
    const { email, secretCode, newPassword } = req.body;

    if (!email || !secretCode || !newPassword) {
      return res.status(400).json({
        success: false,
        message: 'Email, Secret Recovery Code, and New Password are required',
      });
    }

    if (newPassword.length < 4) {
      return res.status(400).json({
        success: false,
        message: 'New password must be at least 4 characters long',
      });
    }

    const cleanEmail = normalizeEmail(email);
    const cleanSecretCode = String(secretCode).trim().toLowerCase();

    if (cleanEmail === 'admin@manufacturer.com' || cleanEmail.endsWith('@manufacturer.com')) {
      return res.status(400).json({
        success: false,
        message: 'The manufacturer domain has been removed. Please reset password using admin@sahajo.com (or username "admin").',
      });
    }

    if (cleanEmail.endsWith('@stackpulse.com')) {
      return res.status(400).json({
        success: false,
        message: 'The @stackpulse.com domain has been retired. Please reset password using your @sahajo.com account.',
      });
    }

    const user = await basePrisma.user.findUnique({ where: { email: cleanEmail } });

    if (!user) {
      return res.status(404).json({
        success: false,
        message: `No account found with '${cleanEmail}'. Please verify your username/email.`,
      });
    }

    const computedSecretHash = hashPassword(cleanSecretCode, user.salt);

    let isSecretValid = false;
    if (user.securityCodeHash && user.securityCodeHash === computedSecretHash) {
      isSecretValid = true;
    } else if (!user.securityCodeHash && (cleanSecretCode === '1234' || cleanSecretCode === 'admin123')) {
      isSecretValid = true;
    }

    if (!isSecretValid) {
      return res.status(401).json({
        success: false,
        message: 'Invalid Secret Recovery Code. Please enter the correct code.',
      });
    }

    const newSalt = generateSalt();
    const newPasswordHash = hashPassword(newPassword, newSalt);
    const newSecurityCodeHash = hashPassword(cleanSecretCode, newSalt);

    await basePrisma.user.update({
      where: { id: user.id },
      data: {
        salt: newSalt,
        passwordHash: newPasswordHash,
        securityCodeHash: newSecurityCodeHash,
      },
    });

    return res.json({
      success: true,
      message: 'Password reset successfully! You can now log in with your new password.',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Error resetting password' });
  }
};

exports.getMe = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Unauthorized, no token provided' });
    }

    const token = authHeader.split(' ')[1];
    const allowOfflineTokens =
      process.env.NODE_ENV !== 'production' && process.env.ALLOW_OFFLINE_TOKENS === 'true';

    if (allowOfflineTokens && token === 'offline_token_admin_2026') {
      return res.json({
        success: true,
        user: {
          id: 'usr_admin_default',
          _id: 'usr_admin_default',
          name: 'Sahajo Administrator',
          email: 'admin@sahajo.com',
          role: 'tenant_admin',
          tenant_id: 'ten_default_001',
          tenantId: 'ten_default_001',
          companyName: 'Sahajo Enterprise',
          subscriptionAllowed: true,
          subscriptionStatus: 'active',
        },
      });
    }
    if (allowOfflineTokens && token === 'offline_token_super_admin_2026') {
      return res.json({
        success: true,
        user: {
          id: 'usr_super_admin',
          _id: 'usr_super_admin',
          name: 'Founder & Super Admin',
          email: 'superadmin@sahajo.com',
          role: 'super_admin',
          tenant_id: null,
          tenantId: null,
          companyName: 'Sahajo SaaS HQ',
        },
      });
    }

    const decoded = getUserFromToken(token);
    if (!decoded) {
      return res.status(401).json({ success: false, message: 'Invalid or expired session token' });
    }

    let user = null;
    if (decoded.id && isValidUuid(String(decoded.id))) {
      user = await basePrisma.user.findUnique({
        where: { id: String(decoded.id) },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          tenant_id: true,
          companyName: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    }

    if (!user && decoded.email) {
      user = await basePrisma.user.findUnique({
        where: { email: String(decoded.email).toLowerCase().trim() },
        select: {
          id: true,
          name: true,
          email: true,
          role: true,
          tenant_id: true,
          companyName: true,
          createdAt: true,
          updatedAt: true,
        },
      });
    }

    if (!user) {
      const fallbackTenantId = decoded.tenant_id || decoded.tenantId || null;
      return res.json({
        success: true,
        user: {
          ...decoded,
          id: decoded.id,
          _id: decoded.id,
          tenant_id: fallbackTenantId,
          tenantId: fallbackTenantId,
          role: formatAuthRole(decoded.role),
        },
      });
    }

    const normalizedRole = formatAuthRole(user.role);
    const tenantId = user.tenant_id ? String(user.tenant_id) : null;

    let staffPermissions = null;
    let memberRole = null;
    let memberId = null;
    if (normalizedRole === 'staff' && tenantId && isValidUuid(tenantId)) {
      const member = await basePrisma.orgMember.findFirst({
        where: {
          tenant_id: tenantId,
          OR: [{ user_id: user.id }, { email: user.email }],
        },
      });
      if (member) {
        staffPermissions = member.custom_permissions;
        memberRole = member.role;
        memberId = String(member.id);
      }
    }

    let tenantAccess = { allowed: true, status: 'active', tenant: null, subscription: null };
    if (normalizedRole !== 'super_admin' && tenantId) {
      tenantAccess = await checkTenantAccessStatus(tenantId);
    }

    return res.json({
      success: true,
      user: {
        id: user.id,
        _id: user.id,
        name: user.name,
        email: user.email,
        role: normalizedRole,
        memberRole,
        memberId,
        custom_permissions: staffPermissions,
        tenant_id: tenantId,
        tenantId,
        companyName: tenantAccess.tenant?.company_name || user.companyName,
        tenant: tenantAccess.tenant ? mapRecord(tenantAccess.tenant) : null,
        subscription: tenantAccess.subscription ? mapRecord(tenantAccess.subscription) : null,
        subscriptionAllowed: tenantAccess.allowed,
        subscriptionStatus: tenantAccess.status,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

exports.updateProfile = async (req, res, next) => {
  try {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
      return res.status(401).json({ success: false, message: 'Unauthorized, no token provided' });
    }

    const token = authHeader.split(' ')[1];
    const decoded = getUserFromToken(token);

    if (!decoded) {
      return res.status(401).json({ success: false, message: 'Invalid or expired session token' });
    }

    const { companyName, name } = req.body;
    const updateData = {};
    if (companyName !== undefined) updateData.companyName = companyName;
    if (name !== undefined) updateData.name = name;

    let user = null;
    if (decoded.id && isValidUuid(String(decoded.id))) {
      const existing = await basePrisma.user.findUnique({ where: { id: String(decoded.id) } });
      if (existing) {
        user = await basePrisma.user.update({
          where: { id: existing.id },
          data: updateData,
        });
      }
    } else if (decoded.email) {
      const existing = await basePrisma.user.findUnique({
        where: { email: String(decoded.email).toLowerCase().trim() },
      });
      if (existing) {
        user = await basePrisma.user.update({
          where: { id: existing.id },
          data: updateData,
        });
      }
    }

    const userId = user ? user.id : decoded.id;
    const tenantId = user?.tenant_id ? String(user.tenant_id) : decoded.tenant_id || null;

    return res.json({
      success: true,
      message: 'Profile updated successfully',
      user: {
        id: userId,
        _id: userId,
        name: user ? user.name : name || decoded.name,
        email: user ? user.email : decoded.email,
        role: user ? formatAuthRole(user.role) : formatAuthRole(decoded.role),
        tenant_id: tenantId,
        tenantId,
        companyName: user ? user.companyName : companyName || 'Manufacturing ERP Enterprise',
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Error updating profile' });
  }
};

exports.ensureDefaultAdmin = ensureDefaultAdmin;
exports.getUserFromToken = getUserFromToken;
