const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const store = require('../utils/inMemoryStore');

// Helper to hash password with salt using native Node crypto
const hashPassword = (password, salt) => {
  return crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
};

// Helper to generate salt
const generateSalt = () => {
  return crypto.randomBytes(16).toString('hex');
};

// Helper to normalize username or email with @sahajo.com domain for new users
const normalizeEmail = (input) => {
  if (!input) return '';
  let clean = String(input).toLowerCase().trim();
  if (!clean.includes('@')) {
    clean = `${clean}@sahajo.com`;
  }
  return clean;
};

// Initialize in-memory users list on store if not present
if (!store.users) {
  const defaultSalt = 'defaultsalt123';
  store.users = [
    {
      _id: 'usr_admin_default',
      name: 'Sahajo Administrator',
      email: 'admin@sahajo.com',
      passwordHash: hashPassword('admin123', defaultSalt),
      salt: defaultSalt,
      securityCodeHash: hashPassword('1234', defaultSalt),
      role: 'ADMIN',
      companyName: 'Harsh Enterprise',
      createdAt: new Date(),
    },
  ];
}

// Generate simple secure session token
const generateSessionToken = (user) => {
  const userId = user._id || user.id || 'usr_admin_default';
  const normalizedRole =
    user.role === 'ADMIN'
      ? 'tenant_admin'
      : user.role === 'MANAGER' || user.role === 'OPERATOR'
        ? 'staff'
        : user.role || 'tenant_admin';
  const tenantId = user.tenant_id ? String(user.tenant_id) : null;
  const payload = `${userId}:${user.email}:${normalizedRole}:${tenantId || 'none'}:${Date.now()}`;
  return (
    crypto.createHmac('sha256', process.env.JWT_SECRET || 'erp_secret_key_2026').update(payload).digest('hex') +
    '.' +
    Buffer.from(
      JSON.stringify({
        id: userId,
        email: user.email,
        name: user.name,
        role: normalizedRole,
        tenant_id: tenantId,
        companyName: user.companyName || 'StackPulse Enterprise',
      })
    ).toString('base64')
  );
};

// Decode user payload from session token (supports 2-part Express token and 3-part Supabase JWT)
const getUserFromToken = (token) => {
  try {
    if (!token || !token.includes('.')) return null;
    const parts = token.split('.');
    // Base64URL safe decode
    const b64 = parts[1].replace(/-/g, '+').replace(/_/g, '/');
    const payloadJson = Buffer.from(b64, 'base64').toString('utf-8');
    const parsed = JSON.parse(payloadJson);

    // 3-part Supabase JWT
    if (parts.length === 3 && parsed.sub && !parsed.id) {
      return {
        id: parsed.sub,
        email: parsed.email || '',
        name: parsed.user_metadata?.full_name || parsed.email || 'User',
        role: parsed.user_metadata?.role || 'tenant_admin',
        tenant_id: parsed.user_metadata?.tenant_id || null,
        companyName: parsed.user_metadata?.company_name || 'Manufacturing Enterprise',
        isSupabaseJwt: true,
      };
    }

    return parsed;
  } catch (err) {
    return null;
  }
};

// Automatically seed default admin account if database is empty and assign unassociated records to admin
const ensureDefaultAdmin = async () => {
  try {
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;
    if (isDbConnected) {
      // Migrate any legacy manufacturer or @stackpulse.com accounts to @sahajo.com
      const legacyAdmin = await User.findOne({ email: 'admin@manufacturer.com' });
      const oldStackPulseAdmin = await User.findOne({ email: 'admin@stackpulse.com' });
      let admin = await User.findOne({ email: 'admin@sahajo.com' });

      if (oldStackPulseAdmin && !admin) {
        oldStackPulseAdmin.email = 'admin@sahajo.com';
        if (oldStackPulseAdmin.name === 'StackPulse Administrator') oldStackPulseAdmin.name = 'Sahajo Administrator';
        if (oldStackPulseAdmin.companyName === 'StackPulse Enterprise' || oldStackPulseAdmin.companyName === 'Sahajo Enterprise') oldStackPulseAdmin.companyName = 'Harsh Enterprise';
        await oldStackPulseAdmin.save();
        admin = oldStackPulseAdmin;
        console.log('[Auth]: Legacy admin@stackpulse.com migrated to admin@sahajo.com.');
      } else if (oldStackPulseAdmin && admin) {
        await User.deleteOne({ _id: oldStackPulseAdmin._id });
        console.log('[Auth]: Purged duplicate legacy admin@stackpulse.com.');
      }

      // Migrate any remaining @stackpulse.com users in DB to @sahajo.com
      const remainingLegacyUsers = await User.find({ email: /@stackpulse\.com$/i });
      for (const u of remainingLegacyUsers) {
        const nextEmail = u.email.replace(/@stackpulse\.com$/i, '@sahajo.com').toLowerCase();
        const conflict = await User.findOne({ email: nextEmail });
        if (!conflict) {
          u.email = nextEmail;
          await u.save();
          console.log(`[Auth]: Migrated user to ${u.email}.`);
        }
      }

      if (legacyAdmin && admin) {
        const Party = require('../models/Party');
        const Product = require('../models/Product');
        const RawMaterial = require('../models/RawMaterial');
        const Order = require('../models/Order');
        const PaymentTransaction = require('../models/PaymentTransaction');

        await Party.updateMany({ user: legacyAdmin._id }, { user: admin._id });
        await Product.updateMany({ user: legacyAdmin._id }, { user: admin._id });
        await RawMaterial.updateMany({ user: legacyAdmin._id }, { user: admin._id });
        await Order.updateMany({ user: legacyAdmin._id }, { user: admin._id });
        await PaymentTransaction.updateMany({ user: legacyAdmin._id }, { user: admin._id });

        await User.deleteMany({ email: 'admin@manufacturer.com' });
        console.log('[Auth]: Legacy admin@manufacturer.com purged from DB.');
      } else if (legacyAdmin && !admin) {
        legacyAdmin.email = 'admin@sahajo.com';
        legacyAdmin.name = 'Sahajo Administrator';
        legacyAdmin.companyName = 'Harsh Enterprise';
        await legacyAdmin.save();
        admin = legacyAdmin;
        console.log('[Auth]: Legacy admin@manufacturer.com converted to admin@sahajo.com.');
      }

      // Purge any other leftover @manufacturer.com accounts
      await User.deleteMany({ email: /@manufacturer\.com$/i });
      if (!admin) {
        console.log('[Auth]: No admin found in DB. Auto-seeding default Sahajo Admin account...');
        const salt = generateSalt();
        const passwordHash = hashPassword('admin123', salt);
        const securityCodeHash = hashPassword('1234', salt);
        admin = await User.create({
          name: 'Sahajo Administrator',
          email: 'admin@sahajo.com',
          passwordHash,
          salt,
          securityCodeHash,
          role: 'ADMIN',
          companyName: 'Harsh Enterprise',
        });
        console.log('[Auth]: Default Sahajo Admin user created in DB -> admin@sahajo.com');
      } else if (!admin.securityCodeHash) {
        admin.securityCodeHash = hashPassword('1234', admin.salt);
        await admin.save();
      }

      // Assign any legacy unassociated records to the default admin so new users get a clean 0 start
      if (admin) {
        const Party = require('../models/Party');
        const Product = require('../models/Product');
        const RawMaterial = require('../models/RawMaterial');
        const Order = require('../models/Order');
        const PaymentTransaction = require('../models/PaymentTransaction');

        const unassignedFilter = { $or: [{ user: { $exists: false } }, { user: null }] };
        await Party.updateMany(unassignedFilter, { user: admin._id });
        await Product.updateMany(unassignedFilter, { user: admin._id });
        await RawMaterial.updateMany(unassignedFilter, { user: admin._id });
        await Order.updateMany(unassignedFilter, { user: admin._id });
        await PaymentTransaction.updateMany(unassignedFilter, { user: admin._id });

        return admin;
      }
    }
    return null;
  } catch (err) {
    console.warn('[Auth Warning]: DB check skipped:', err.message);
    return null;
  }
};

const { checkTenantAccessStatus } = require('../services/renewalEngine');

const formatAuthRole = (role) => {
  if (role === 'ADMIN') return 'tenant_admin';
  if (role === 'MANAGER' || role === 'OPERATOR') return 'staff';
  return role || 'tenant_admin';
};

// Login Controller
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

    // Explicitly reject retired legacy domains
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

    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    let user = null;

    if (isDbConnected) {
      user = await User.findOne({ email: cleanEmail });
    }

    // Fallback to in-memory store if DB not connected or user not in DB
    if (!user && Array.isArray(store.users)) {
      user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    }

    // Direct check for default admin credentials if DB user was not loaded
    if (!user && cleanEmail === 'admin@sahajo.com' && password === 'admin123') {
      user = Array.isArray(store.users) ? store.users.find((u) => u.email === 'admin@sahajo.com') : null;
    }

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

    // If staff user logs in, verify their OrgMember active status and load custom_permissions
    let staffPermissions = null;
    let memberRole = null;
    let memberId = null;
    if (normalizedRole === 'staff' && tenantId) {
      let member = null;
      if (isDbConnected && mongoose.Types.ObjectId.isValid(tenantId)) {
        const OrgMember = require('../models/OrgMember');
        member = await OrgMember.findOne({
          tenant_id: tenantId,
          $or: [{ user_id: user._id }, { email: user.email }],
        });
        if (member) {
          if (!member.is_active) {
            return res.status(403).json({
              success: false,
              message: 'Your staff access has been deactivated by your organization admin.',
            });
          }
          member.last_login_at = new Date();
          await member.save();
          staffPermissions = member.custom_permissions;
          memberRole = member.role;
          memberId = String(member._id);
        }
      } else if (Array.isArray(store.orgMembers)) {
        member = store.orgMembers.find(
          (m) =>
            String(m.tenant_id) === tenantId &&
            (String(m.user_id) === String(user._id) || m.email === user.email)
        );
        if (member) {
          if (!member.is_active) {
            return res.status(403).json({
              success: false,
              message: 'Your staff access has been deactivated by your organization admin.',
            });
          }
          member.last_login_at = new Date();
          staffPermissions = member.custom_permissions;
          memberRole = member.role;
          memberId = String(member._id);
        }
      }
    }

    const token = generateSessionToken({ ...(user.toObject ? user.toObject() : user), role: normalizedRole, tenant_id: tenantId });

    let tenantAccess = { allowed: true, status: 'active', tenant: null, subscription: null };
    if (normalizedRole !== 'super_admin' && tenantId) {
      tenantAccess = await checkTenantAccessStatus(tenantId);
    }

    return res.json({
      success: true,
      message: 'Login successful',
      token,
      user: {
        id: user._id,
        name: user.name,
        email: user.email,
        role: normalizedRole,
        memberRole,
        memberId,
        custom_permissions: staffPermissions,
        tenant_id: tenantId,
        companyName: tenantAccess.tenant?.company_name || user.companyName,
        tenant: tenantAccess.tenant || null,
        subscription: tenantAccess.subscription || null,
        subscriptionAllowed: tenantAccess.allowed,
        subscriptionStatus: tenantAccess.status,
        plan_code: tenantAccess.plan_code || 'TRIAL',
        subscription_status: tenantAccess.subscription_status || 'TRIAL_ACTIVE',
        trial_ends_at: tenantAccess.trial_ends_at || null,
        max_users: tenantAccess.max_users || 1,
        enabled_features: tenantAccess.enabled_features || [],
        daysRemaining: tenantAccess.daysRemaining ?? 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Login server error' });
  }
};

// Register Controller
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
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    let existingUser = null;
    if (isDbConnected) {
      existingUser = await User.findOne({ email: cleanEmail });
    } else if (Array.isArray(store.users)) {
      existingUser = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    }

    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: `An account with ${cleanEmail} already exists. Please sign in.`,
      });
    }

    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);

    // Hash secret recovery code (defaults to '1234' if omitted)
    const cleanSecretCode = (secretCode && String(secretCode).trim()) ? String(secretCode).trim().toLowerCase() : '1234';
    const securityCodeHash = hashPassword(cleanSecretCode, salt);

    // Prevent self-registration as super_admin
    const normalizedRole = role === 'staff' || role === 'MANAGER' || role === 'OPERATOR' ? 'staff' : 'tenant_admin';
    const cleanCompany = (companyName && companyName.trim()) || 'Manufacturing Enterprise';
    const cleanPhone = (req.body.phone && String(req.body.phone).trim()) || 'N/A';
    const cleanAddress = (req.body.address && String(req.body.address).trim()) || '';
    const cleanCityState = ((req.body.cityState || req.body.city_state) && String(req.body.cityState || req.body.city_state).trim()) || '';
    const cleanGstin = ((req.body.gstNumber || req.body.gst_number || req.body.gstin) && String(req.body.gstNumber || req.body.gst_number || req.body.gstin).trim().toUpperCase()) || '';

    let newTenantId = null;
    let tenantObj = null;
    let subObj = null;

    if (isDbConnected) {
      const Tenant = require('../models/Tenant');
      const Plan = require('../models/Plan');
      const Subscription = require('../models/Subscription');
      const AdminAuditLog = require('../models/AdminAuditLog');

      const now = new Date();
      const trialEndsAt = new Date(now.getTime() + 15 * 86400000);
      const { getPlanDefaultsByCode } = require('../config/plansCatalog');
      const trialDefaults = getPlanDefaultsByCode('TRIAL');

      tenantObj = await Tenant.create({
        company_name: cleanCompany,
        owner_name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        address: cleanAddress,
        city_state: cleanCityState,
        gst_number: cleanGstin,
        status: 'trial',
        plan_code: 'TRIAL',
        subscription_status: 'TRIAL_ACTIVE',
        trial_started_at: now,
        trial_ends_at: trialEndsAt,
        max_users: trialDefaults.max_users,
        enabled_features: trialDefaults.enabled_features,
      });
      newTenantId = tenantObj._id;

      let trialPlan = (await Plan.findOne({ plan_code: 'TRIAL' })) || (await Plan.findOne({}));
      if (!trialPlan) {
        trialPlan = await Plan.create(trialDefaults);
      }
      if (trialPlan) {
        subObj = await Subscription.create({
          tenant_id: tenantObj._id,
          plan_id: trialPlan._id,
          plan_code: 'TRIAL',
          subscription_status: 'TRIAL_ACTIVE',
          max_users: trialDefaults.max_users,
          enabled_features: trialDefaults.enabled_features,
          amount_paid: 0,
          start_date: now,
          renewal_date: trialEndsAt,
          grace_period_days: 0,
          payment_status: 'pending',
          payment_mode: 'Other',
          notes: '15-day Trial Pack',
        });
        subObj = await Subscription.findById(subObj._id).populate('plan_id').lean();
      }

      await AdminAuditLog.create({
        admin_email: cleanEmail,
        tenant_id: tenantObj._id,
        action: 'TENANT_CREATED',
        details: {
          company_name: cleanCompany,
          owner_name: name.trim(),
          email: cleanEmail,
          source: 'self_registration',
        },
      });
    } else {
      newTenantId = `ten_${Date.now()}`;
      const now = new Date();
      const trialEndsAt = new Date(now.getTime() + 15 * 86400000);
      const { getPlanDefaultsByCode } = require('../config/plansCatalog');
      const trialDefaults = getPlanDefaultsByCode('TRIAL');
      tenantObj = {
        _id: newTenantId,
        company_name: cleanCompany,
        owner_name: name.trim(),
        email: cleanEmail,
        phone: cleanPhone,
        address: cleanAddress,
        city_state: cleanCityState,
        gst_number: cleanGstin,
        status: 'trial',
        plan_code: 'TRIAL',
        subscription_status: 'TRIAL_ACTIVE',
        trial_started_at: now,
        trial_ends_at: trialEndsAt,
        max_users: trialDefaults.max_users,
        enabled_features: trialDefaults.enabled_features,
        created_at: now,
      };
      if (Array.isArray(store.tenants)) store.tenants.push(tenantObj);
      const trialPlan = (store.plans || []).find((p) => p.plan_code === 'TRIAL') || (store.plans || [])[0] || null;
      if (trialPlan && Array.isArray(store.subscriptions)) {
        subObj = {
          _id: `sub_${Date.now()}`,
          tenant_id: newTenantId,
          plan_id: trialPlan._id,
          plan_code: 'TRIAL',
          subscription_status: 'TRIAL_ACTIVE',
          max_users: trialDefaults.max_users,
          enabled_features: trialDefaults.enabled_features,
          amount_paid: 0,
          start_date: now,
          renewal_date: trialEndsAt,
          grace_period_days: 0,
          payment_status: 'pending',
          payment_mode: 'Other',
          notes: '15-day Trial Pack',
        };
        store.subscriptions.push(subObj);
        subObj = { ...subObj, plan_id: trialPlan };
      }
    }

    const userPayload = {
      name: name.trim(),
      email: cleanEmail,
      passwordHash,
      salt,
      securityCodeHash,
      role: normalizedRole,
      tenant_id: newTenantId,
      companyName: cleanCompany,
    };

    let newUserObj = null;

    if (isDbConnected) {
      const createdUser = await User.create(userPayload);
      newUserObj = createdUser.toObject();
    } else {
      newUserObj = {
        _id: `usr_${Date.now()}`,
        ...userPayload,
        createdAt: new Date(),
      };
    }
    // Always keep in memory store updated as well
    if (Array.isArray(store.users)) {
      store.users.push(newUserObj);
    }

    const token = generateSessionToken(newUserObj);

    return res.status(201).json({
      success: true,
      message: 'User registered successfully',
      token,
      user: {
        id: newUserObj._id,
        name: newUserObj.name,
        email: newUserObj.email,
        role: normalizedRole,
        tenant_id: newTenantId ? String(newTenantId) : null,
        companyName: newUserObj.companyName,
        phone: cleanPhone,
        address: cleanAddress,
        cityState: cleanCityState,
        gstin: cleanGstin,
        tenant: tenantObj,
        subscription: subObj,
        subscriptionAllowed: true,
        subscriptionStatus: 'trial',
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Registration server error' });
  }
};

// Reset Password Controller with Secret Code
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

    // Reject retired legacy domains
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

    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    let user = null;

    if (isDbConnected) {
      user = await User.findOne({ email: cleanEmail });
    } else if (Array.isArray(store.users)) {
      user = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
    }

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
    } else if (user.securityCode && String(user.securityCode).toLowerCase().trim() === cleanSecretCode) {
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

    if (isDbConnected && typeof user.save === 'function') {
      user.salt = newSalt;
      user.passwordHash = newPasswordHash;
      user.securityCodeHash = newSecurityCodeHash;
      await user.save();
    }

    if (Array.isArray(store.users)) {
      const memUser = store.users.find((u) => u.email.toLowerCase() === cleanEmail);
      if (memUser) {
        memUser.salt = newSalt;
        memUser.passwordHash = newPasswordHash;
        memUser.securityCodeHash = newSecurityCodeHash;
      }
    }

    return res.json({
      success: true,
      message: 'Password reset successfully! You can now log in with your new password.',
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Error resetting password' });
  }
};

// Get Me Controller
exports.getMe = async (req, res, next) => {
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

    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    let user = null;
    if (isDbConnected) {
      user = await User.findById(decoded.id).select('-passwordHash -salt');
    }

    if (!user) {
      user = store.users.find((u) => u._id === decoded.id || u.email === decoded.email);
    }

    if (!user) {
      return res.json({
        success: true,
        user: {
          ...decoded,
          role: formatAuthRole(decoded.role),
        },
      });
    }

    const normalizedRole = formatAuthRole(user.role);
    const tenantId = user.tenant_id ? String(user.tenant_id) : null;
    let tenantAccess = { allowed: true, status: 'active', tenant: null, subscription: null };
    if (normalizedRole !== 'super_admin' && tenantId) {
      tenantAccess = await checkTenantAccessStatus(tenantId);
    }

    return res.json({
      success: true,
      user: {
        id: user._id || decoded.id,
        name: user.name,
        email: user.email,
        role: normalizedRole,
        tenant_id: tenantId,
        companyName: tenantAccess.tenant?.company_name || user.companyName,
        tenant: tenantAccess.tenant || null,
        subscription: tenantAccess.subscription || null,
        subscriptionAllowed: tenantAccess.allowed,
        subscriptionStatus: tenantAccess.status,
        plan_code: tenantAccess.plan_code || 'TRIAL',
        subscription_status: tenantAccess.subscription_status || 'TRIAL_ACTIVE',
        trial_ends_at: tenantAccess.trial_ends_at || null,
        max_users: tenantAccess.max_users || 1,
        enabled_features: tenantAccess.enabled_features || [],
        daysRemaining: tenantAccess.daysRemaining ?? 0,
      },
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message });
  }
};

// Update Profile / Company Name Controller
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
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    let user = null;
    if (isDbConnected) {
      user = await User.findById(decoded.id);
      if (user) {
        if (companyName !== undefined) user.companyName = companyName;
        if (name !== undefined) user.name = name;
        await user.save();
      }
    }

    // Update in-memory store as well
    const memUser = store.users.find((u) => u._id === decoded.id || u.email === decoded.email);
    if (memUser) {
      if (companyName !== undefined) memUser.companyName = companyName;
      if (name !== undefined) memUser.name = name;
    }

    const updatedUserObj = {
      id: user ? user._id : (memUser ? memUser._id : decoded.id),
      name: user ? user.name : (memUser ? memUser.name : (name || decoded.name)),
      email: user ? user.email : (memUser ? memUser.email : decoded.email),
      role: user ? user.role : (memUser ? memUser.role : decoded.role),
      companyName: user ? user.companyName : (memUser ? memUser.companyName : (companyName || 'Manufacturing ERP Enterprise')),
    };

    return res.json({
      success: true,
      message: 'Profile updated successfully',
      user: updatedUserObj,
    });
  } catch (error) {
    return res.status(500).json({ success: false, message: error.message || 'Error updating profile' });
  }
};

exports.ensureDefaultAdmin = ensureDefaultAdmin;
exports.getUserFromToken = getUserFromToken;

