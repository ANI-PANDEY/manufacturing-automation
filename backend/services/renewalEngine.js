const { controlPrisma, invalidateTenantClusterCache } = require('../config/clusterManager');
const { sanitizeTenantForResponse } = require('../utils/cryptoUtils');
const { isValidUuid, mapRecord, toNumber } = require('../utils/prismaHelpers');

/**
 * Automated Renewal Status Engine (Control-Plane)
 * Evaluates all active/trial/expiring_soon subscriptions:
 * - If 0 <= (renewal_date - today) <= 7 days -> tenant.status = 'expiring_soon'
 * - If today > renewal_date -> tenant.status = 'expired', subscription.payment_status = 'overdue'
 */
const evaluateSubscriptions = async () => {
  const now = new Date();
  const msPerDay = 86400000;
  let updatedCount = 0;

  try {
    const tenants = await controlPrisma.tenant.findMany({
      where: { status: { not: 'suspended' } },
    });

    for (const tenant of tenants) {
      const latestSub = await controlPrisma.subscription.findFirst({
        where: { tenant_id: tenant.id },
        orderBy: { renewal_date: 'desc' },
      });
      if (!latestSub || !latestSub.renewal_date) continue;

      const renewalDate = new Date(latestSub.renewal_date);
      const daysRemaining = Math.ceil((renewalDate.getTime() - now.getTime()) / msPerDay);

      if (daysRemaining < 0) {
        const ops = [];
        if (tenant.status !== 'expired') {
          ops.push(
            controlPrisma.tenant.update({
              where: { id: tenant.id },
              data: { status: 'expired' },
            })
          );
          updatedCount++;
        }
        if (latestSub.payment_status !== 'overdue') {
          ops.push(
            controlPrisma.subscription.update({
              where: { id: latestSub.id },
              data: { payment_status: 'overdue' },
            })
          );
        }
        if (ops.length > 0) {
          await controlPrisma.$transaction(ops);
          await invalidateTenantClusterCache(tenant.id);
        }
      } else if (daysRemaining >= 0 && daysRemaining <= 7) {
        if (tenant.status !== 'expiring_soon') {
          await controlPrisma.tenant.update({
            where: { id: tenant.id },
            data: { status: 'expiring_soon' },
          });
          await invalidateTenantClusterCache(tenant.id);
          updatedCount++;
        }
      } else if (daysRemaining > 7 && tenant.status === 'expiring_soon') {
        const nextStatus = toNumber(latestSub.amount_paid) > 0 ? 'active' : 'trial';
        await controlPrisma.tenant.update({
          where: { id: tenant.id },
          data: { status: nextStatus },
        });
        await invalidateTenantClusterCache(tenant.id);
        updatedCount++;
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
 * Evaluate a single tenant's subscription status on login / auth check (Control-Plane)
 */
const checkTenantAccessStatus = async (tenantId) => {
  if (!tenantId || !isValidUuid(String(tenantId))) {
    return { allowed: true, status: 'active' };
  }

  const now = new Date();
  const msPerDay = 86400000;

  let tenant = await controlPrisma.tenant.findUnique({
    where: { id: String(tenantId) },
  });

  if (!tenant) {
    return { allowed: true, status: 'active' };
  }

  const sub = await controlPrisma.subscription.findFirst({
    where: { tenant_id: tenant.id },
    orderBy: { renewal_date: 'desc' },
    include: { plan: true },
  });

  const mappedSub = sub
    ? mapRecord(sub, {
        plan_id: sub.plan ? mapRecord(sub.plan) : sub.plan_id,
      })
    : null;

  if (tenant.status === 'suspended') {
    return {
      allowed: false,
      status: 'suspended',
      tenant: sanitizeTenantForResponse(mapRecord(tenant)),
      subscription: mappedSub,
    };
  }

  if (sub && sub.renewal_date) {
    const renewalDate = new Date(sub.renewal_date);
    const graceDays = Number(sub.grace_period_days ?? 3);
    const graceDeadline = new Date(renewalDate.getTime() + graceDays * msPerDay);
    const daysRemaining = Math.ceil((renewalDate.getTime() - now.getTime()) / msPerDay);

    if (now > graceDeadline || tenant.status === 'expired') {
      if (now > graceDeadline && tenant.status !== 'expired') {
        await controlPrisma.$transaction([
          controlPrisma.tenant.update({
            where: { id: tenant.id },
            data: { status: 'expired' },
          }),
          controlPrisma.subscription.update({
            where: { id: sub.id },
            data: { payment_status: 'overdue' },
          }),
        ]);
        await invalidateTenantClusterCache(tenant.id);
      }
      return {
        allowed: false,
        status: 'expired',
        tenant: sanitizeTenantForResponse(mapRecord(tenant, { status: 'expired' })),
        subscription: mappedSub,
        daysRemaining,
      };
    }

    if (daysRemaining >= 0 && daysRemaining <= 7 && tenant.status !== 'expiring_soon') {
      tenant = await controlPrisma.tenant.update({
        where: { id: tenant.id },
        data: { status: 'expiring_soon' },
      });
      await invalidateTenantClusterCache(tenant.id);
    }

    return {
      allowed: true,
      status: tenant.status,
      tenant: sanitizeTenantForResponse(mapRecord(tenant)),
      subscription: mappedSub,
      daysRemaining,
    };
  }

  return {
    allowed: true,
    status: tenant.status,
    tenant: sanitizeTenantForResponse(mapRecord(tenant)),
    subscription: mappedSub,
  };
};

let renewalTimer = null;
const startRenewalCron = () => {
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
