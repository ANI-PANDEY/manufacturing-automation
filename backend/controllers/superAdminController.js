const crypto = require('crypto');
const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const Plan = require('../models/Plan');
const Subscription = require('../models/Subscription');
const AdminAuditLog = require('../models/AdminAuditLog');
const User = require('../models/User');
const store = require('../utils/inMemoryStore');
const { evaluateSubscriptions } = require('../services/renewalEngine');
const migrateToMultiTenant = require('../migrateToMultiTenant');

const hashPassword = (password, salt) =>
  crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
const generateSalt = () => crypto.randomBytes(16).toString('hex');

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;

const writeAuditLog = async ({ admin, tenantId, action, details }) => {
  const entry = {
    admin_id: admin?.id && mongoose.Types.ObjectId.isValid(admin.id) ? admin.id : undefined,
    admin_email: admin?.email || 'superadmin@sahajo.com',
    tenant_id: tenantId && mongoose.Types.ObjectId.isValid(tenantId) ? tenantId : undefined,
    action,
    details: details || {},
    timestamp: new Date(),
  };

  if (isDbReady()) {
    await AdminAuditLog.create(entry);
  } else {
    store.adminAuditLogs = store.adminAuditLogs || [];
    store.adminAuditLogs.unshift({
      _id: `log_${Date.now()}`,
      ...entry,
      tenant_id: tenantId ? String(tenantId) : null,
    });
  }
};

const SUPER_ADMIN_PLAN_ORDER = { TRIAL: 0, BASIC: 1, STANDARD: 2, CUSTOM: 3 };
const filterSuperAdminPlans = (plans = []) =>
  plans
    .filter((p) => ['TRIAL', 'BASIC', 'STANDARD', 'CUSTOM'].includes(p.plan_code) && p.is_active !== false)
    .sort((a, b) => (SUPER_ADMIN_PLAN_ORDER[a.plan_code] ?? 9) - (SUPER_ADMIN_PLAN_ORDER[b.plan_code] ?? 9));

/**
 * Helper: Build enriched tenant rows with latest subscription, plan, and daysRemaining
 */
const buildEnrichedTenants = async () => {
  const now = new Date();
  const msPerDay = 86400000;

  let tenants = [];
  let subs = [];
  let plans = [];
  let users = [];

  if (isDbReady()) {
    // Ensure any un-migrated legacy/existing users get their own Tenant & Subscription
    const unmigratedCount = await User.countDocuments({
      role: { $ne: 'super_admin' },
      $or: [{ tenant_id: null }, { tenant_id: { $exists: false } }],
    });
    if (unmigratedCount > 0) {
      await migrateToMultiTenant();
    }

    [tenants, subs, plans, users] = await Promise.all([
      Tenant.find({}).sort({ created_at: -1 }).lean(),
      Subscription.find({}).sort({ renewal_date: -1 }).lean(),
      Plan.find({}).lean(),
      User.find({}, 'name email role tenant_id companyName createdAt').lean(),
    ]);
  } else {
    tenants = [...(store.tenants || [])].sort((a, b) => new Date(b.created_at) - new Date(a.created_at));
    subs = [...(store.subscriptions || [])].sort((a, b) => new Date(b.renewal_date) - new Date(a.renewal_date));
    plans = [...(store.plans || [])];
    users = [...(store.users || [])];
  }

  const planMap = new Map(plans.map((p) => [String(p._id), p]));

  const enriched = tenants.map((t) => {
    const tenantSubs = subs.filter((s) => String(s.tenant_id) === String(t._id));
    const latestSub = tenantSubs[0] || null;
    const plan = latestSub ? planMap.get(String(latestSub.plan_id)) || null : null;
    const primaryUser =
      users.find((u) => String(u.tenant_id) === String(t._id) && u.role === 'tenant_admin') ||
      users.find((u) => String(u.tenant_id) === String(t._id)) ||
      users.find((u) => u.email && t.email && u.email.toLowerCase() === t.email.toLowerCase()) ||
      null;

    let daysRemaining = null;
    if (latestSub && latestSub.renewal_date) {
      daysRemaining = Math.ceil((new Date(latestSub.renewal_date).getTime() - now.getTime()) / msPerDay);
    }

    const totalRevenueFromTenant = tenantSubs.reduce((sum, s) => sum + (Number(s.amount_paid) || 0), 0);
    const tenantUsers = users.filter((u) => String(u.tenant_id) === String(t._id));

    return {
      ...t,
      login_identifier: primaryUser?.email || t.email,
      auth_provider: 'email',
      user_role: primaryUser?.role || 'tenant_admin',
      userCount: Math.max(tenantUsers.length, primaryUser ? 1 : 0),
      latestSubscription: latestSub
        ? {
            ...latestSub,
            plan,
          }
        : null,
      plan,
      daysRemaining,
      totalRevenueFromTenant,
    };
  });

  return { enriched, subs, plans: filterSuperAdminPlans(plans) };
};

/**
 * GET /api/super-admin/overview
 */
exports.getOverview = async (req, res) => {
  try {
    await evaluateSubscriptions();
    const { enriched, subs, plans } = await buildEnrichedTenants();

    const totalTenants = enriched.length;
    const activePaidClients = enriched.filter((t) => t.status === 'active' || t.status === 'expiring_soon').length;
    const trialClients = enriched.filter((t) => t.status === 'trial').length;
    const expiringSoonCount = enriched.filter(
      (t) => t.daysRemaining !== null && t.daysRemaining >= 0 && t.daysRemaining <= 7 && t.status !== 'suspended'
    ).length;
    const expiredCount = enriched.filter((t) => t.status === 'expired').length;
    const suspendedCount = enriched.filter((t) => t.status === 'suspended').length;

    const totalRevenue = subs.reduce((sum, s) => sum + (Number(s.amount_paid) || 0), 0);

    // Monthly Recurring Revenue (MRR) from active / expiring_soon paid plans
    const mrr = enriched
      .filter((t) => (t.status === 'active' || t.status === 'expiring_soon') && t.plan)
      .reduce((sum, t) => {
        const price = Number(t.plan.price) || 0;
        if (t.plan.billing_cycle === 'yearly') return sum + Math.round(price / 12);
        if (t.plan.billing_cycle === 'quarterly') return sum + Math.round(price / 3);
        return sum + price;
      }, 0);

    return res.json({
      success: true,
      kpis: {
        totalTenants,
        activePaidClients,
        trialClients,
        totalRevenue,
        mrr,
        expiringSoonCount,
        expiredCount,
        suspendedCount,
      },
      tenants: enriched,
      plans,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/super-admin/tenants
 */
exports.getTenants = async (req, res) => {
  try {
    const { search = '', status = 'all', planId = 'all' } = req.query;
    const { enriched } = await buildEnrichedTenants();

    let filtered = enriched;

    if (status && status !== 'all') {
      filtered = filtered.filter((t) => t.status === status);
    }

    if (planId && planId !== 'all') {
      filtered = filtered.filter((t) => t.plan && String(t.plan._id) === String(planId));
    }

    if (search && search.trim()) {
      const q = search.trim().toLowerCase();
      filtered = filtered.filter(
        (t) =>
          (t.company_name || '').toLowerCase().includes(q) ||
          (t.owner_name || '').toLowerCase().includes(q) ||
          (t.email || '').toLowerCase().includes(q) ||
          (t.phone || '').toLowerCase().includes(q)
      );
    }

    return res.json({ success: true, tenants: filtered });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/super-admin/tenants
 * Onboard New Manufacturer (Tenant + tenant_admin User + Initial Subscription + Audit Log)
 */
exports.createTenant = async (req, res) => {
  try {
    const {
      company_name,
      owner_name,
      email,
      phone,
      gst_number = '',
      city_state = '',
      password,
      plan_id,
      status = 'trial',
      amount_paid = 0,
      payment_mode = 'UPI',
      transaction_ref = '',
      duration_days = 14,
      notes = '',
    } = req.body;

    if (!company_name || !owner_name || !email || !phone || !password) {
      return res.status(400).json({
        success: false,
        message: 'Company name, owner name, email, phone, and initial password are required.',
      });
    }

    const cleanEmail = String(email).toLowerCase().trim();
    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);
    const securityCodeHash = hashPassword('1234', salt);

    const startDate = new Date();
    const renewalDate = new Date(startDate.getTime() + (Number(duration_days) || 30) * 86400000);

    let tenant = null;
    let subscription = null;

    if (isDbReady()) {
      const existingUser = await User.findOne({ email: cleanEmail });
      if (existingUser) {
        return res.status(400).json({
          success: false,
          message: `A user with email ${cleanEmail} already exists.`,
        });
      }

      let selectedPlan = plan_id ? await Plan.findById(plan_id) : null;
      if (!selectedPlan) selectedPlan = await Plan.findOne({});

      tenant = await Tenant.create({
        company_name: company_name.trim(),
        owner_name: owner_name.trim(),
        email: cleanEmail,
        phone: phone.trim(),
        gst_number: gst_number.trim(),
        city_state: city_state.trim(),
        status,
      });

      await User.create({
        name: owner_name.trim(),
        email: cleanEmail,
        passwordHash,
        salt,
        securityCodeHash,
        role: 'tenant_admin',
        tenant_id: tenant._id,
        companyName: company_name.trim(),
      });

      if (selectedPlan) {
        subscription = await Subscription.create({
          tenant_id: tenant._id,
          plan_id: selectedPlan._id,
          amount_paid: Number(amount_paid) || 0,
          start_date: startDate,
          renewal_date: renewalDate,
          grace_period_days: 3,
          payment_status: Number(amount_paid) > 0 ? 'paid' : status === 'trial' ? 'pending' : 'paid',
          payment_mode,
          transaction_ref,
          notes,
        });
      }
    } else {
      store.users = store.users || [];
      if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
        return res.status(400).json({
          success: false,
          message: `A user with email ${cleanEmail} already exists.`,
        });
      }

      const tenantId = `ten_${Date.now()}`;
      tenant = {
        _id: tenantId,
        company_name: company_name.trim(),
        owner_name: owner_name.trim(),
        email: cleanEmail,
        phone: phone.trim(),
        gst_number: gst_number.trim(),
        city_state: city_state.trim(),
        status,
        created_at: startDate,
      };
      store.tenants.unshift(tenant);

      store.users.push({
        _id: `usr_${Date.now()}`,
        name: owner_name.trim(),
        email: cleanEmail,
        passwordHash,
        salt,
        securityCodeHash,
        role: 'tenant_admin',
        tenant_id: tenantId,
        companyName: company_name.trim(),
      });

      const selectedPlan = (store.plans || []).find((p) => String(p._id) === String(plan_id)) || (store.plans || [])[0];
      if (selectedPlan) {
        subscription = {
          _id: `sub_${Date.now()}`,
          tenant_id: tenantId,
          plan_id: selectedPlan._id,
          amount_paid: Number(amount_paid) || 0,
          start_date: startDate,
          renewal_date: renewalDate,
          grace_period_days: 3,
          payment_status: Number(amount_paid) > 0 ? 'paid' : 'pending',
          payment_mode,
          transaction_ref,
          notes,
        };
        store.subscriptions.unshift(subscription);
      }
    }

    await writeAuditLog({
      admin: req.user,
      tenantId: tenant._id,
      action: 'TENANT_CREATED',
      details: { company_name: tenant.company_name, email: cleanEmail, status, duration_days },
    });

    return res.status(201).json({
      success: true,
      message: `${tenant.company_name} onboarded successfully!`,
      tenant,
      subscription,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * PUT /api/super-admin/tenants/:id/plan
 * Update Plan / Record Renewal
 */
exports.updateTenantPlanAndRenewal = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      plan_id,
      amount_paid = 0,
      payment_mode = 'UPI',
      transaction_ref = '',
      renewal_date,
      extend_days,
      notes = '',
      grace_period_days = 3,
    } = req.body;

    const now = new Date();
    let newRenewalDate = renewal_date ? new Date(renewal_date) : null;

    if (!newRenewalDate && extend_days) {
      newRenewalDate = new Date(now.getTime() + Number(extend_days) * 86400000);
    }

    if (isDbReady()) {
      const tenant = await Tenant.findById(id);
      if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });

      const latestSub = await Subscription.findOne({ tenant_id: tenant._id }).sort({ renewal_date: -1 });
      const baseDate =
        latestSub && latestSub.renewal_date && new Date(latestSub.renewal_date) > now
          ? new Date(latestSub.renewal_date)
          : now;

      if (!renewal_date && extend_days) {
        newRenewalDate = new Date(baseDate.getTime() + Number(extend_days) * 86400000);
      } else if (!newRenewalDate) {
        newRenewalDate = new Date(baseDate.getTime() + 30 * 86400000);
      }

      const targetPlanId = plan_id || (latestSub ? latestSub.plan_id : null);
      const plan = targetPlanId ? await Plan.findById(targetPlanId) : await Plan.findOne({});

      const newSub = await Subscription.create({
        tenant_id: tenant._id,
        plan_id: plan._id,
        amount_paid: Number(amount_paid) || 0,
        start_date: now,
        renewal_date: newRenewalDate,
        grace_period_days: Number(grace_period_days) || 3,
        payment_status: 'paid',
        payment_mode,
        transaction_ref,
        notes,
      });

      const daysLeft = Math.ceil((newRenewalDate.getTime() - now.getTime()) / 86400000);
      tenant.status = daysLeft <= 7 && daysLeft >= 0 ? 'expiring_soon' : 'active';
      await tenant.save();

      const actionType = latestSub && String(latestSub.plan_id) !== String(plan._id) ? 'PLAN_CHANGED' : 'RENEWAL_EXTENDED';
      await writeAuditLog({
        admin: req.user,
        tenantId: tenant._id,
        action: actionType,
        details: {
          plan: plan.name,
          amount_paid: Number(amount_paid) || 0,
          payment_mode,
          renewal_date: newRenewalDate,
          transaction_ref,
        },
      });

      return res.json({ success: true, message: 'Plan & renewal updated successfully', tenant, subscription: newSub });
    } else {
      const tenant = (store.tenants || []).find((t) => String(t._id) === String(id));
      if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });

      const subs = (store.subscriptions || [])
        .filter((s) => String(s.tenant_id) === String(id))
        .sort((a, b) => new Date(b.renewal_date) - new Date(a.renewal_date));
      const latestSub = subs[0];
      const baseDate =
        latestSub && latestSub.renewal_date && new Date(latestSub.renewal_date) > now
          ? new Date(latestSub.renewal_date)
          : now;

      if (!renewal_date && extend_days) {
        newRenewalDate = new Date(baseDate.getTime() + Number(extend_days) * 86400000);
      } else if (!newRenewalDate) {
        newRenewalDate = new Date(baseDate.getTime() + 30 * 86400000);
      }

      const plan =
        (store.plans || []).find((p) => String(p._id) === String(plan_id || latestSub?.plan_id)) || store.plans[0];

      const newSub = {
        _id: `sub_${Date.now()}`,
        tenant_id: tenant._id,
        plan_id: plan._id,
        amount_paid: Number(amount_paid) || 0,
        start_date: now,
        renewal_date: newRenewalDate,
        grace_period_days: Number(grace_period_days) || 3,
        payment_status: 'paid',
        payment_mode,
        transaction_ref,
        notes,
      };
      store.subscriptions.unshift(newSub);
      const daysLeft = Math.ceil((newRenewalDate.getTime() - now.getTime()) / 86400000);
      tenant.status = daysLeft <= 7 && daysLeft >= 0 ? 'expiring_soon' : 'active';

      await writeAuditLog({
        admin: req.user,
        tenantId: tenant._id,
        action: latestSub && String(latestSub.plan_id) !== String(plan._id) ? 'PLAN_CHANGED' : 'RENEWAL_EXTENDED',
        details: { plan: plan.name, amount_paid: Number(amount_paid) || 0, renewal_date: newRenewalDate },
      });

      return res.json({ success: true, message: 'Plan & renewal updated successfully', tenant, subscription: newSub });
    }
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * PATCH /api/super-admin/tenants/:id/status
 * Suspend or Activate Tenant Account
 */
exports.updateTenantStatus = async (req, res) => {
  try {
    const { id } = req.params;
    const { status } = req.body;
    const allowedStatuses = ['trial', 'active', 'expiring_soon', 'expired', 'suspended'];

    if (!allowedStatuses.includes(status)) {
      return res.status(400).json({ success: false, message: 'Invalid tenant status' });
    }

    let tenant = null;
    let prevStatus = null;

    if (isDbReady()) {
      tenant = await Tenant.findById(id);
      if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });
      prevStatus = tenant.status;
      tenant.status = status;
      await tenant.save();
    } else {
      tenant = (store.tenants || []).find((t) => String(t._id) === String(id));
      if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });
      prevStatus = tenant.status;
      tenant.status = status;
    }

    await writeAuditLog({
      admin: req.user,
      tenantId: tenant._id,
      action: 'STATUS_CHANGED',
      details: { from: prevStatus, to: status, company_name: tenant.company_name },
    });

    return res.json({ success: true, message: `Account status changed to ${status}`, tenant });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/super-admin/tenants/:id/impersonate
 */
exports.impersonateTenant = async (req, res) => {
  try {
    const { id } = req.params;
    let tenant = null;

    if (isDbReady()) {
      tenant = await Tenant.findById(id).lean();
    } else {
      tenant = (store.tenants || []).find((t) => String(t._id) === String(id));
    }

    if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });

    await writeAuditLog({
      admin: req.user,
      tenantId: tenant._id,
      action: 'IMPERSONATED',
      details: { company_name: tenant.company_name },
    });

    return res.json({ success: true, tenant });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/super-admin/tenants/:id/logs
 */
exports.getTenantAuditLogs = async (req, res) => {
  try {
    const { id } = req.params;
    let logs = [];

    if (isDbReady()) {
      logs = await AdminAuditLog.find({ tenant_id: id }).sort({ timestamp: -1 }).limit(100).lean();
    } else {
      logs = (store.adminAuditLogs || []).filter((l) => String(l.tenant_id) === String(id));
    }

    return res.json({ success: true, logs });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/super-admin/logs
 */
exports.getAllAuditLogs = async (req, res) => {
  try {
    let logs = [];
    if (isDbReady()) {
      logs = await AdminAuditLog.find({})
        .populate('tenant_id', 'company_name owner_name')
        .sort({ timestamp: -1 })
        .limit(200)
        .lean();
    } else {
      const tenantMap = new Map((store.tenants || []).map((t) => [String(t._id), t]));
      logs = (store.adminAuditLogs || []).map((l) => ({
        ...l,
        tenant_id: l.tenant_id ? tenantMap.get(String(l.tenant_id)) || { company_name: l.tenant_id } : null,
      }));
    }
    return res.json({ success: true, logs });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/super-admin/plans
 */
exports.getPlans = async (req, res) => {
  try {
    const rawPlans = isDbReady() ? await Plan.find({}).lean() : store.plans || [];
    const plans = filterSuperAdminPlans(rawPlans);
    return res.json({ success: true, plans });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/super-admin/plans
 */
exports.createPlan = async (req, res) => {
  try {
    const { name, price, billing_cycle = 'monthly', max_users = 5, features = [], is_active = true } = req.body;
    if (!name || price === undefined) {
      return res.status(400).json({ success: false, message: 'Plan name and price are required.' });
    }

    let plan = null;
    if (isDbReady()) {
      plan = await Plan.create({ name, price: Number(price), billing_cycle, max_users: Number(max_users), features, is_active });
    } else {
      plan = { _id: `plan_${Date.now()}`, name, price: Number(price), billing_cycle, max_users: Number(max_users), features, is_active };
      store.plans.push(plan);
    }

    return res.status(201).json({ success: true, plan });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * PUT /api/super-admin/plans/:id
 */
exports.updatePlan = async (req, res) => {
  try {
    const { id } = req.params;
    const updates = req.body;

    let plan = null;
    if (isDbReady()) {
      plan = await Plan.findByIdAndUpdate(id, updates, { new: true });
      if (!plan) return res.status(404).json({ success: false, message: 'Plan not found' });
    } else {
      const idx = (store.plans || []).findIndex((p) => String(p._id) === String(id));
      if (idx === -1) return res.status(404).json({ success: false, message: 'Plan not found' });
      store.plans[idx] = { ...store.plans[idx], ...updates };
      plan = store.plans[idx];
    }

    return res.json({ success: true, plan });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * POST /api/super-admin/run-renewal-check
 */
exports.runRenewalCheck = async (req, res) => {
  try {
    const updatedCount = await evaluateSubscriptions();
    return res.json({
      success: true,
      message: `Renewal check completed. ${updatedCount} tenant(s) updated.`,
      updatedCount,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * DELETE /api/super-admin/tenants/:id
 * Permanently remove a manufacturer/tenant and its associated users & subscriptions
 */
exports.deleteTenant = async (req, res) => {
  try {
    const { id } = req.params;

    if (isDbReady()) {
      const tenant = await Tenant.findById(id);
      if (!tenant) {
        return res.status(404).json({ success: false, message: 'Manufacturer not found' });
      }

      const deletedInfo = {
        company_name: tenant.company_name,
        owner_name: tenant.owner_name,
        email: tenant.email,
      };

      await Promise.all([
        User.deleteMany({ tenant_id: tenant._id, role: { $ne: 'super_admin' } }),
        Subscription.deleteMany({ tenant_id: tenant._id }),
        Tenant.findByIdAndDelete(tenant._id),
      ]);

      try {
        await writeAuditLog({
          admin: req.user,
          tenantId: tenant._id,
          action: 'TENANT_DELETED',
          details: deletedInfo,
        });
      } catch (auditErr) {
        console.warn('Audit log warning on deleteTenant:', auditErr.message);
      }

      return res.json({
        success: true,
        message: `${deletedInfo.company_name} and its users have been removed.`,
      });
    }

    const idx = (store.tenants || []).findIndex((t) => String(t._id) === String(id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Manufacturer not found' });
    }

    const removed = store.tenants[idx];
    store.tenants.splice(idx, 1);
    store.users = (store.users || []).filter(
      (u) => !(String(u.tenant_id) === String(id) && u.role !== 'super_admin')
    );
    store.subscriptions = (store.subscriptions || []).filter(
      (s) => String(s.tenant_id) !== String(id)
    );

    await writeAuditLog({
      admin: req.user,
      tenantId: id,
      action: 'TENANT_DELETED',
      details: {
        company_name: removed.company_name,
        owner_name: removed.owner_name,
        email: removed.email,
      },
    });

    return res.json({
      success: true,
      message: `${removed.company_name} and its users have been removed.`,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * PUT /api/super-admin/tenants/:id
 * Update manufacturer profile details (company name, owner name, email, phone, GST, city/state, address)
 */
exports.updateTenantDetails = async (req, res) => {
  try {
    const { id } = req.params;
    const {
      company_name,
      owner_name,
      email,
      phone,
      gst_number,
      city_state,
      address,
    } = req.body;

    if (!company_name || !owner_name) {
      return res.status(400).json({
        success: false,
        message: 'Company name and owner name are required.',
      });
    }

    const cleanCompany = String(company_name).trim();
    const cleanOwner = String(owner_name).trim();
    const cleanEmail = email ? String(email).toLowerCase().trim() : undefined;
    const cleanPhone = phone !== undefined ? String(phone).trim() : undefined;
    const cleanGst = gst_number !== undefined ? String(gst_number).trim().toUpperCase() : undefined;
    const cleanCityState = city_state !== undefined ? String(city_state).trim() : undefined;
    const cleanAddress = address !== undefined ? String(address).trim() : undefined;

    if (isDbReady()) {
      const tenant = await Tenant.findById(id);
      if (!tenant) {
        return res.status(404).json({ success: false, message: 'Manufacturer not found' });
      }

      if (cleanEmail && cleanEmail !== tenant.email) {
        const conflict = await User.findOne({ email: cleanEmail, tenant_id: { $ne: tenant._id } });
        if (conflict) {
          return res.status(400).json({
            success: false,
            message: `Another user with email ${cleanEmail} already exists.`,
          });
        }
      }

      const oldEmail = tenant.email;
      tenant.company_name = cleanCompany;
      tenant.owner_name = cleanOwner;
      if (cleanEmail) tenant.email = cleanEmail;
      if (cleanPhone !== undefined) tenant.phone = cleanPhone;
      if (cleanGst !== undefined) tenant.gst_number = cleanGst;
      if (cleanCityState !== undefined) tenant.city_state = cleanCityState;
      if (cleanAddress !== undefined) tenant.address = cleanAddress;
      await tenant.save();

      // Sync primary tenant_admin user name/company/email
      await User.updateMany(
        { tenant_id: tenant._id, role: 'tenant_admin' },
        {
          $set: {
            companyName: cleanCompany,
            name: cleanOwner,
            ...(cleanEmail && oldEmail !== cleanEmail ? { email: cleanEmail } : {}),
          },
        }
      );

      try {
        await writeAuditLog({
          admin: req.user,
          tenantId: tenant._id,
          action: 'TENANT_UPDATED',
          details: {
            company_name: cleanCompany,
            owner_name: cleanOwner,
            city_state: tenant.city_state,
            address: tenant.address,
          },
        });
      } catch (auditErr) {
        console.warn('Audit log warning on updateTenantDetails:', auditErr.message);
      }

      return res.json({ success: true, message: 'Client details updated successfully.', tenant });
    }

    const idx = (store.tenants || []).findIndex((t) => String(t._id) === String(id));
    if (idx === -1) {
      return res.status(404).json({ success: false, message: 'Manufacturer not found' });
    }

    store.tenants[idx] = {
      ...store.tenants[idx],
      company_name: cleanCompany,
      owner_name: cleanOwner,
      ...(cleanEmail ? { email: cleanEmail } : {}),
      ...(cleanPhone !== undefined ? { phone: cleanPhone } : {}),
      ...(cleanGst !== undefined ? { gst_number: cleanGst } : {}),
      ...(cleanCityState !== undefined ? { city_state: cleanCityState } : {}),
      ...(cleanAddress !== undefined ? { address: cleanAddress } : {}),
    };

    return res.json({ success: true, message: 'Client details updated successfully.', tenant: store.tenants[idx] });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
