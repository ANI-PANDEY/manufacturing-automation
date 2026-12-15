const crypto = require('crypto');
const { basePrisma } = require('../config/db');
const {
  isValidUuid,
  mapRecord,
  toNumber,
  toDbSubscriptionPaymentMode,
} = require('../utils/prismaHelpers');
const { evaluateSubscriptions } = require('../services/renewalEngine');

const hashPassword = (password, salt) =>
  crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
const generateSalt = () => crypto.randomBytes(16).toString('hex');

const writeAuditLog = async ({ admin, tenantId, action, details, tx = null }) => {
  const client = tx || basePrisma;
  await client.adminAuditLog.create({
    data: {
      admin_id: admin?.id && isValidUuid(String(admin.id)) ? String(admin.id) : null,
      admin_email: admin?.email || 'superadmin@sahajo.com',
      tenant_id: tenantId && isValidUuid(String(tenantId)) ? String(tenantId) : null,
      action,
      details: details || {},
      timestamp: new Date(),
    },
  });
};

/**
 * Helper: Build enriched tenant rows with latest subscription, plan, and daysRemaining
 */
const buildEnrichedTenants = async () => {
  const now = new Date();
  const msPerDay = 86400000;

  const [rawTenants, rawSubs, rawPlans, rawUsers] = await Promise.all([
    basePrisma.tenant.findMany({ orderBy: { created_at: 'desc' } }),
    basePrisma.subscription.findMany({ orderBy: { renewal_date: 'desc' } }),
    basePrisma.plan.findMany(),
    basePrisma.user.findMany({
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        tenant_id: true,
        companyName: true,
        createdAt: true,
      },
    }),
  ]);

  const tenants = mapRecord(rawTenants);
  const subs = mapRecord(rawSubs);
  const plans = mapRecord(rawPlans);
  const users = mapRecord(rawUsers);

  const planMap = new Map(plans.map((p) => [String(p.id), p]));

  const enriched = tenants.map((t) => {
    const tenantSubs = subs.filter((s) => String(s.tenant_id) === String(t.id));
    const latestSub = tenantSubs[0] || null;
    const plan = latestSub ? planMap.get(String(latestSub.plan_id)) || null : null;
    const primaryUser =
      users.find(
        (u) => String(u.tenant_id) === String(t.id) && (u.role === 'tenant_admin' || u.role === 'ADMIN')
      ) ||
      users.find((u) => String(u.tenant_id) === String(t.id)) ||
      users.find((u) => u.email && t.email && u.email.toLowerCase() === t.email.toLowerCase()) ||
      null;

    let daysRemaining = null;
    if (latestSub && latestSub.renewal_date) {
      daysRemaining = Math.ceil((new Date(latestSub.renewal_date).getTime() - now.getTime()) / msPerDay);
    }

    const totalRevenueFromTenant = tenantSubs.reduce((sum, s) => sum + toNumber(s.amount_paid), 0);

    return {
      ...t,
      login_identifier: primaryUser?.email || t.email,
      auth_provider: 'email',
      user_role: primaryUser?.role || 'tenant_admin',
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

  return { enriched, subs, plans };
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

    const totalRevenue = subs.reduce((sum, s) => sum + toNumber(s.amount_paid), 0);

    // Monthly Recurring Revenue (MRR) from active / expiring_soon paid plans
    const mrr = enriched
      .filter((t) => (t.status === 'active' || t.status === 'expiring_soon') && t.plan)
      .reduce((sum, t) => {
        const price = toNumber(t.plan.price);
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
      filtered = filtered.filter((t) => t.plan && String(t.plan._id || t.plan.id) === String(planId));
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
    const existingUser = await basePrisma.user.findUnique({ where: { email: cleanEmail } });
    if (existingUser) {
      return res.status(400).json({
        success: false,
        message: `A user with email ${cleanEmail} already exists.`,
      });
    }

    const salt = generateSalt();
    const passwordHash = hashPassword(password, salt);
    const securityCodeHash = hashPassword('1234', salt);

    const startDate = new Date();
    const renewalDate = new Date(startDate.getTime() + (Number(duration_days) || 30) * 86400000);
    const dbPaymentMode = toDbSubscriptionPaymentMode(payment_mode);

    const { tenant, subscription } = await basePrisma.$transaction(async (tx) => {
      let selectedPlan = plan_id && isValidUuid(String(plan_id))
        ? await tx.plan.findUnique({ where: { id: String(plan_id) } })
        : null;
      if (!selectedPlan) {
        selectedPlan = await tx.plan.findFirst();
      }

      const createdTenant = await tx.tenant.create({
        data: {
          company_name: company_name.trim(),
          owner_name: owner_name.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          gst_number: gst_number.trim(),
          city_state: city_state.trim(),
          status,
        },
      });

      await tx.user.create({
        data: {
          name: owner_name.trim(),
          email: cleanEmail,
          passwordHash,
          salt,
          securityCodeHash,
          role: 'tenant_admin',
          tenant_id: createdTenant.id,
          companyName: company_name.trim(),
        },
      });

      let createdSub = null;
      if (selectedPlan) {
        createdSub = await tx.subscription.create({
          data: {
            tenant_id: createdTenant.id,
            plan_id: selectedPlan.id,
            amount_paid: Number(amount_paid) || 0,
            start_date: startDate,
            renewal_date: renewalDate,
            grace_period_days: 3,
            payment_status: Number(amount_paid) > 0 ? 'paid' : status === 'trial' ? 'pending' : 'paid',
            payment_mode: dbPaymentMode,
            transaction_ref,
            notes,
          },
        });
      }

      await writeAuditLog({
        admin: req.user,
        tenantId: createdTenant.id,
        action: 'TENANT_CREATED',
        details: { company_name: createdTenant.company_name, email: cleanEmail, status, duration_days },
        tx,
      });

      return { tenant: createdTenant, subscription: createdSub };
    });

    return res.status(201).json({
      success: true,
      message: `${tenant.company_name} onboarded successfully!`,
      tenant: mapRecord(tenant),
      subscription: subscription ? mapRecord(subscription) : null,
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
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Tenant not found' });
    }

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
    const dbPaymentMode = toDbSubscriptionPaymentMode(payment_mode);

    const result = await basePrisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id } });
      if (!tenant) return null;

      const latestSub = await tx.subscription.findFirst({
        where: { tenant_id: tenant.id },
        orderBy: { renewal_date: 'desc' },
      });

      const baseDate =
        latestSub && latestSub.renewal_date && new Date(latestSub.renewal_date) > now
          ? new Date(latestSub.renewal_date)
          : now;

      let newRenewalDate = renewal_date ? new Date(renewal_date) : null;
      if (!renewal_date && extend_days) {
        newRenewalDate = new Date(baseDate.getTime() + Number(extend_days) * 86400000);
      } else if (!newRenewalDate) {
        newRenewalDate = new Date(baseDate.getTime() + 30 * 86400000);
      }

      const targetPlanId = plan_id || (latestSub ? latestSub.plan_id : null);
      const plan =
        targetPlanId && isValidUuid(String(targetPlanId))
          ? await tx.plan.findUnique({ where: { id: String(targetPlanId) } })
          : await tx.plan.findFirst();

      if (!plan) {
        throw new Error('No subscription plan found');
      }

      const newSub = await tx.subscription.create({
        data: {
          tenant_id: tenant.id,
          plan_id: plan.id,
          amount_paid: Number(amount_paid) || 0,
          start_date: now,
          renewal_date: newRenewalDate,
          grace_period_days: Number(grace_period_days) || 3,
          payment_status: 'paid',
          payment_mode: dbPaymentMode,
          transaction_ref,
          notes,
        },
      });

      const daysLeft = Math.ceil((newRenewalDate.getTime() - now.getTime()) / 86400000);
      const nextStatus = daysLeft <= 7 && daysLeft >= 0 ? 'expiring_soon' : 'active';
      const updatedTenant = await tx.tenant.update({
        where: { id: tenant.id },
        data: { status: nextStatus },
      });

      const actionType = latestSub && String(latestSub.plan_id) !== String(plan.id) ? 'PLAN_CHANGED' : 'RENEWAL_EXTENDED';
      await writeAuditLog({
        admin: req.user,
        tenantId: tenant.id,
        action: actionType,
        details: {
          plan: plan.name,
          amount_paid: Number(amount_paid) || 0,
          payment_mode,
          renewal_date: newRenewalDate,
          transaction_ref,
        },
        tx,
      });

      return { tenant: updatedTenant, subscription: newSub };
    });

    if (!result) {
      return res.status(404).json({ success: false, message: 'Tenant not found' });
    }

    return res.json({
      success: true,
      message: 'Plan & renewal updated successfully',
      tenant: mapRecord(result.tenant),
      subscription: mapRecord(result.subscription),
    });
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
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Tenant not found' });
    }

    const updatedTenant = await basePrisma.$transaction(async (tx) => {
      const existing = await tx.tenant.findUnique({ where: { id } });
      if (!existing) return null;

      const prevStatus = existing.status;
      const tenant = await tx.tenant.update({
        where: { id },
        data: { status },
      });

      await writeAuditLog({
        admin: req.user,
        tenantId: tenant.id,
        action: 'STATUS_CHANGED',
        details: { from: prevStatus, to: status, company_name: tenant.company_name },
        tx,
      });

      return tenant;
    });

    if (!updatedTenant) {
      return res.status(404).json({ success: false, message: 'Tenant not found' });
    }

    return res.json({
      success: true,
      message: `Account status changed to ${status}`,
      tenant: mapRecord(updatedTenant),
    });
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
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Tenant not found' });
    }

    const tenant = await basePrisma.tenant.findUnique({ where: { id } });
    if (!tenant) return res.status(404).json({ success: false, message: 'Tenant not found' });

    await writeAuditLog({
      admin: req.user,
      tenantId: tenant.id,
      action: 'IMPERSONATED',
      details: { company_name: tenant.company_name },
    });

    return res.json({ success: true, tenant: mapRecord(tenant) });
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
    if (!isValidUuid(id)) {
      return res.json({ success: true, logs: [] });
    }

    const logs = await basePrisma.adminAuditLog.findMany({
      where: { tenant_id: id },
      orderBy: { timestamp: 'desc' },
      take: 100,
    });

    return res.json({ success: true, logs: mapRecord(logs) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

/**
 * GET /api/super-admin/logs
 */
exports.getAllAuditLogs = async (req, res) => {
  try {
    const rawLogs = await basePrisma.adminAuditLog.findMany({
      include: {
        tenant: {
          select: { id: true, company_name: true, owner_name: true },
        },
      },
      orderBy: { timestamp: 'desc' },
      take: 200,
    });

    const logs = rawLogs.map((l) => {
      const { tenant, ...rest } = l;
      return mapRecord(rest, {
        tenant_id: tenant ? mapRecord(tenant) : l.tenant_id,
      });
    });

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
    const plans = await basePrisma.plan.findMany({ orderBy: { price: 'asc' } });
    return res.json({ success: true, plans: mapRecord(plans) });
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

    const plan = await basePrisma.plan.create({
      data: {
        name,
        price: Number(price),
        billing_cycle,
        max_users: Number(max_users),
        features: Array.isArray(features) ? features : [],
        is_active: Boolean(is_active),
      },
    });

    return res.status(201).json({ success: true, plan: mapRecord(plan) });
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
    if (!isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Plan not found' });
    }

    const existing = await basePrisma.plan.findUnique({ where: { id } });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Plan not found' });
    }

    const { name, price, billing_cycle, max_users, features, is_active } = req.body;
    const data = {};
    if (name !== undefined) data.name = name;
    if (price !== undefined) data.price = Number(price);
    if (billing_cycle !== undefined) data.billing_cycle = billing_cycle;
    if (max_users !== undefined) data.max_users = Number(max_users);
    if (features !== undefined) data.features = Array.isArray(features) ? features : [];
    if (is_active !== undefined) data.is_active = Boolean(is_active);

    const plan = await basePrisma.plan.update({
      where: { id },
      data,
    });

    return res.json({ success: true, plan: mapRecord(plan) });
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
