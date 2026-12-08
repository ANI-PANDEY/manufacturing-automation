const mongoose = require('mongoose');
const Tenant = require('../models/Tenant');
const Subscription = require('../models/Subscription');
const store = require('../utils/inMemoryStore');

/**
 * Automated Renewal Status Engine (Step 5)
 * Evaluates all active/trial/expiring_soon subscriptions:
 * - If 0 <= (renewal_date - today) <= 7 days -> tenant.status = 'expiring_soon'
 * - If today > renewal_date (past grace period or past renewal_date) -> tenant.status = 'expired', subscription.payment_status = 'overdue'
 */
const evaluateSubscriptions = async () => {
  const now = new Date();
  const msPerDay = 86400000;
  let updatedCount = 0;

  try {
    const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

    if (isDbConnected) {
      const tenants = await Tenant.find({ status: { $ne: 'suspended' } });
      for (const tenant of tenants) {
        const latestSub = await Subscription.findOne({ tenant_id: tenant._id }).sort({ renewal_date: -1 });
        if (!latestSub || !latestSub.renewal_date) continue;

        const renewalDate = new Date(latestSub.renewal_date);
        const daysRemaining = Math.ceil((renewalDate.getTime() - now.getTime()) / msPerDay);

        if (daysRemaining < 0) {
          if (tenant.status !== 'expired') {
            tenant.status = 'expired';
            await tenant.save();
            updatedCount++;
          }
          if (latestSub.payment_status !== 'overdue') {
            latestSub.payment_status = 'overdue';
            await latestSub.save();
          }
        } else if (daysRemaining >= 0 && daysRemaining <= 7) {
          if (tenant.status !== 'expiring_soon') {
            tenant.status = 'expiring_soon';
            await tenant.save();
            updatedCount++;
          }
        } else if (daysRemaining > 7 && tenant.status === 'expiring_soon') {
          tenant.status = latestSub.amount_paid > 0 ? 'active' : 'trial';
          await tenant.save();
          updatedCount++;
        }
      }
    } else if (Array.isArray(store.tenants) && Array.isArray(store.subscriptions)) {
      for (const tenant of store.tenants) {
        if (tenant.status === 'suspended') continue;
        const subs = store.subscriptions
          .filter((s) => String(s.tenant_id) === String(tenant._id))
          .sort((a, b) => new Date(b.renewal_date) - new Date(a.renewal_date));
        const latestSub = subs[0];
        if (!latestSub || !latestSub.renewal_date) continue;

        const daysRemaining = Math.ceil((new Date(latestSub.renewal_date).getTime() - now.getTime()) / msPerDay);
        if (daysRemaining < 0) {
          if (tenant.status !== 'expired') {
            tenant.status = 'expired';
            updatedCount++;
          }
          latestSub.payment_status = 'overdue';
        } else if (daysRemaining >= 0 && daysRemaining <= 7) {
          if (tenant.status !== 'expiring_soon') {
            tenant.status = 'expiring_soon';
            updatedCount++;
          }
        }
      }
    }

    if (updatedCount > 0) {
      console.log(`[Renewal Engine]: Evaluated subscriptions and updated ${updatedCount} tenant statuses.`);
    }
    return updatedCount;
  } catch (err) {
    console.warn('[Renewal Engine Warning]:', err.message);
    return 0;
  }
};

/**
 * Evaluate a single tenant's subscription status on login / auth check
 */
const checkTenantAccessStatus = async (tenantId) => {
  if (!tenantId) return { allowed: true, status: 'active' };
  const now = new Date();
  const msPerDay = 86400000;
  const isDbConnected = mongoose.connection && mongoose.connection.readyState === 1;

  let tenant = null;
  let sub = null;

  if (isDbConnected && mongoose.Types.ObjectId.isValid(tenantId)) {
    tenant = await Tenant.findById(tenantId).lean();
    if (tenant) {
      sub = await Subscription.findOne({ tenant_id: tenant._id })
        .sort({ renewal_date: -1 })
        .populate('plan_id')
        .lean();
    }
  } else if (Array.isArray(store.tenants)) {
    tenant = store.tenants.find((t) => String(t._id) === String(tenantId));
    if (tenant) {
      const subs = (store.subscriptions || [])
        .filter((s) => String(s.tenant_id) === String(tenant._id))
        .sort((a, b) => new Date(b.renewal_date) - new Date(a.renewal_date));
      sub = subs[0] || null;
      if (sub && typeof sub.plan_id === 'string') {
        const plan = (store.plans || []).find((p) => String(p._id) === String(sub.plan_id));
        if (plan) sub = { ...sub, plan_id: plan };
      }
    }
  }

  if (!tenant) return { allowed: true, status: 'active' };

  if (tenant.status === 'suspended') {
    return { allowed: false, status: 'suspended', tenant, subscription: sub };
  }

  if (sub && sub.renewal_date) {
    const renewalDate = new Date(sub.renewal_date);
    const graceDays = Number(sub.grace_period_days ?? 3);
    const graceDeadline = new Date(renewalDate.getTime() + graceDays * msPerDay);
    const daysRemaining = Math.ceil((renewalDate.getTime() - now.getTime()) / msPerDay);

    if (now > graceDeadline || tenant.status === 'expired') {
      // Past grace period -> lock out
      if (now > graceDeadline && isDbConnected && tenant.status !== 'expired') {
        await Tenant.updateOne({ _id: tenant._id }, { status: 'expired' });
        await Subscription.updateOne({ _id: sub._id }, { payment_status: 'overdue' });
      }
      return {
        allowed: false,
        status: 'expired',
        tenant: { ...tenant, status: 'expired' },
        subscription: sub,
        daysRemaining,
      };
    }

    if (daysRemaining >= 0 && daysRemaining <= 7 && tenant.status !== 'expiring_soon') {
      if (isDbConnected) {
        await Tenant.updateOne({ _id: tenant._id }, { status: 'expiring_soon' });
      }
      tenant = { ...tenant, status: 'expiring_soon' };
    }

    return {
      allowed: true,
      status: tenant.status,
      tenant,
      subscription: sub,
      daysRemaining,
    };
  }

  return { allowed: true, status: tenant.status, tenant, subscription: sub };
};

let renewalTimer = null;
const startRenewalCron = () => {
  // Run immediately on startup, then every 24 hours (daily scheduled job)
  evaluateSubscriptions();
  if (!renewalTimer) {
    renewalTimer = setInterval(evaluateSubscriptions, 24 * 60 * 60 * 1000);
    if (renewalTimer.unref) renewalTimer.unref();
  }
};

module.exports = {
  evaluateSubscriptions,
  checkTenantAccessStatus,
  startRenewalCron,
};
