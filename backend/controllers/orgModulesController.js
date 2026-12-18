const crypto = require('crypto');
const { tenantDb } = require('../config/db');
const {
  controlPrisma,
  hydrateControlUsers,
  invalidateTenantClusterCache,
} = require('../config/clusterManager');
const { sanitizeTenantForResponse } = require('../utils/cryptoUtils');
const {
  isValidUuid,
  toNumber,
  mapRecord,
  toDbSubscriptionPaymentMode,
} = require('../utils/prismaHelpers');
const { round2 } = require('../utils/mathUtils');
const { logAuditEvent } = require('../services/auditService');
const { createNotification } = require('../services/notificationService');

const VALID_MEMBER_ROLES = new Set(['owner', 'admin', 'manager', 'staff']);
const VALID_BILLING_CYCLES = new Set(['monthly', 'quarterly', 'yearly']);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

const hashPin = (pin) =>
  crypto.createHash('sha256').update(`sahajo_pin_${String(pin).trim()}`).digest('hex');
const hashPassword = (password, salt) =>
  crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
const generateSalt = () => crypto.randomBytes(16).toString('hex');

const ROLE_PRESETS = {
  owner: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: true,
    can_edit_stock: true,
    can_view_reports: true,
    can_manage_staff: true,
    can_manage_billing: true,
  },
  admin: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: true,
    can_edit_stock: true,
    can_view_reports: true,
    can_manage_staff: true,
    can_manage_billing: true,
  },
  manager: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: false,
    can_edit_stock: true,
    can_view_reports: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  staff: {
    can_create_bill: true,
    can_edit_bill: false,
    can_delete_bill: false,
    can_edit_stock: true,
    can_view_reports: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
};

const getActor = (req) => ({
  name: req.headers['x-staff-name'] || req.user?.name || req.user?.email || 'Owner',
  role: req.headers['x-staff-role'] || req.user?.role || 'owner',
  memberId: req.headers['x-staff-id'] || req.user?.memberId || null,
});

const sanitizeMember = (row) => {
  if (!row) return row;
  const mapped = mapRecord(row);
  const hasPin = Boolean(mapped.quick_pin_hash);
  delete mapped.quick_pin_hash;
  return { ...mapped, has_pin: hasPin };
};

const resolveOrgId = async (req) => {
  if (req.tenantId && isValidUuid(String(req.tenantId))) {
    return String(req.tenantId).trim();
  }
  if (req.userId && isValidUuid(String(req.userId))) {
    const dbUser = await controlPrisma.user.findUnique({
      where: { id: String(req.userId).trim() },
      select: { tenant_id: true },
    });
    if (dbUser?.tenant_id && isValidUuid(dbUser.tenant_id)) {
      return String(dbUser.tenant_id);
    }
  }
  if (req.isDemoAdmin) {
    const defaultTenant =
      (await controlPrisma.tenant.findFirst({ where: { email: 'admin@sahajo.com' }, select: { id: true } })) ||
      (await controlPrisma.tenant.findFirst({ select: { id: true } }));
    if (defaultTenant?.id) return String(defaultTenant.id);
  }
  return null;
};

// ============================================================================
// TEAM & STAFF RBAC + 4-DIGIT PIN QUICK SWITCH
// ============================================================================
exports.getMembers = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    let members = await tenantDb.orgMember.findMany({
      where: { tenant_id: orgId },
      orderBy: { created_at: 'asc' },
    });

    if (members.length === 0 && req.user) {
      const ownerMember = await tenantDb.orgMember.create({
        data: {
          tenant_id: orgId,
          user_id: req.user.id && isValidUuid(String(req.user.id)) ? String(req.user.id) : null,
          full_name: req.user.name || 'Owner',
          email: req.user.email || '',
          role: 'owner',
          custom_permissions: ROLE_PRESETS.owner,
          is_active: true,
          last_login_at: new Date(),
        },
      });
      members = [ownerMember];
    }

    const [latestSub, userMap] = await Promise.all([
      controlPrisma.subscription.findFirst({
        where: { tenant_id: orgId },
        orderBy: { renewal_date: 'desc' },
        include: { plan: true },
      }),
      hydrateControlUsers(members.map((m) => m.user_id)),
    ]);

    const seatLimit = latestSub
      ? (latestSub.plan?.max_users || 5) + (latestSub.addon_extra_seats || 0)
      : 5;

    const sanitized = members.map((m) => {
      const base = sanitizeMember(m);
      const ctrlUser = m.user_id ? userMap.get(String(m.user_id)) : null;
      if (!ctrlUser) return base;
      return {
        ...base,
        email: base.email || ctrlUser.email,
        phone: base.phone || ctrlUser.phone || '',
        last_login_at: base.last_login_at || ctrlUser.last_login_at || null,
      };
    });

    return res.json({
      success: true,
      members: sanitized,
      seatLimit,
      seatsUsed: sanitized.filter((m) => m.is_active).length,
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.addMember = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    const { full_name, email = '', phone = '', password = '', role = 'staff', custom_permissions, quick_pin } = req.body;
    if (!full_name || !String(full_name).trim()) {
      return res.status(400).json({ success: false, message: 'Staff full name is required.' });
    }
    if (quick_pin && !/^\d{4}$/.test(String(quick_pin))) {
      return res.status(400).json({ success: false, message: 'Quick PIN must be exactly 4 digits.' });
    }

    let cleanEmail = String(email || '').toLowerCase().trim();
    if (cleanEmail && !cleanEmail.includes('@')) {
      cleanEmail = `${cleanEmail}@sahajo.com`;
    }
    if (cleanEmail.endsWith('@stackpulse.com')) {
      return res.status(400).json({
        success: false,
        message: 'The @stackpulse.com domain has been retired. Please use @sahajo.com or a username.',
      });
    }
    if (cleanEmail && (!password || String(password).length < 4)) {
      return res.status(400).json({
        success: false,
        message: 'Please set a login password (min 4 characters) for this staff account.',
      });
    }

    const cleanRole = VALID_MEMBER_ROLES.has(role) ? role : 'staff';
    const perms = custom_permissions || ROLE_PRESETS[cleanRole] || ROLE_PRESETS.staff;

    const [latestSub, activeCount, tenantDoc] = await Promise.all([
      controlPrisma.subscription.findFirst({
        where: { tenant_id: orgId },
        orderBy: { renewal_date: 'desc' },
        include: { plan: true },
      }),
      tenantDb.orgMember.count({ where: { tenant_id: orgId, is_active: true } }),
      controlPrisma.tenant.findUnique({ where: { id: orgId } }),
    ]);

    const seatLimit = (latestSub?.plan?.max_users || 5) + (latestSub?.addon_extra_seats || 0);
    if (activeCount >= seatLimit) {
      throw new HttpError(
        403,
        `Seat limit reached (${activeCount}/${seatLimit}). Upgrade plan or buy extra staff seats in Billing.`
      );
    }

    let createdUserId = null;
    if (cleanEmail) {
      const existingUser = await controlPrisma.user.findUnique({ where: { email: cleanEmail } });
      if (existingUser) {
        throw new HttpError(
          400,
          `Login email ${cleanEmail} is already in use. Please choose another email or username.`
        );
      }

      const salt = generateSalt();
      const newUser = await controlPrisma.user.create({
        data: {
          name: String(full_name).trim(),
          email: cleanEmail,
          phone: phone ? String(phone).trim() : null,
          passwordHash: hashPassword(password, salt),
          salt,
          securityCodeHash: hashPassword(quick_pin ? String(quick_pin) : '1234', salt),
          role: 'staff',
          tenant_id: orgId,
          companyName: tenantDoc?.company_name || 'Sahajo Enterprise',
        },
      });
      createdUserId = newUser.id;
    }

    let created;
    try {
      created = await tenantDb.orgMember.create({
        data: {
          tenant_id: orgId,
          user_id: createdUserId,
          full_name: String(full_name).trim(),
          email: cleanEmail,
          phone: phone ? String(phone).trim() : '',
          role: cleanRole,
          custom_permissions: perms,
          quick_pin_hash: quick_pin ? hashPin(quick_pin) : '',
          is_active: true,
        },
      });
    } catch (memberErr) {
      if (createdUserId) {
        await controlPrisma.user.delete({ where: { id: createdUserId } }).catch(() => {});
      }
      throw memberErr;
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'CREATE',
      entityType: 'staff',
      entityId: created.id,
      summary: `Added staff member ${created.full_name} (${cleanRole})${cleanEmail ? ` with login ${cleanEmail}` : ''}`,
      newData: { full_name: created.full_name, email: cleanEmail, role: cleanRole, custom_permissions: perms },
      ipAddress: req.ip,
    });

    await createNotification({
      orgId,
      category: 'team',
      priority: 'low',
      title: 'New Staff Member Added',
      message: `${created.full_name} was added as ${cleanRole.toUpperCase()}${cleanEmail ? ` (${cleanEmail})` : ''}.`,
      actionUrl: '/dashboard/settings/team',
    });

    return res.status(201).json({ success: true, member: sanitizeMember(created) });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    if (err.code === 'P2002') {
      return res.status(400).json({ success: false, message: 'A user with this email already exists.' });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateMember = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    const { id } = req.params;
    if (!orgId || !isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }

    const { role, custom_permissions, is_active, quick_pin, full_name, phone } = req.body;
    if (quick_pin && !/^\d{4}$/.test(String(quick_pin))) {
      return res.status(400).json({ success: false, message: 'Quick PIN must be exactly 4 digits.' });
    }

    const existing = await tenantDb.orgMember.findFirst({
      where: { id: String(id).trim(), tenant_id: orgId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }

    const oldData = {
      role: existing.role,
      custom_permissions: existing.custom_permissions,
      is_active: existing.is_active,
    };

    const updateData = {};
    if (full_name !== undefined && String(full_name).trim() !== '') updateData.full_name = String(full_name).trim();
    if (phone !== undefined) updateData.phone = String(phone).trim();
    if (role !== undefined && VALID_MEMBER_ROLES.has(role)) updateData.role = role;
    if (custom_permissions !== undefined) updateData.custom_permissions = custom_permissions;
    if (is_active !== undefined) updateData.is_active = Boolean(is_active);
    if (quick_pin && /^\d{4}$/.test(String(quick_pin))) updateData.quick_pin_hash = hashPin(quick_pin);

    const updated = await tenantDb.orgMember.update({
      where: { id: existing.id },
      data: updateData,
    });

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'UPDATE',
      entityType: 'staff',
      entityId: updated.id,
      summary: `Updated permissions/status for ${updated.full_name}`,
      oldData,
      newData: {
        role: updated.role,
        custom_permissions: updated.custom_permissions,
        is_active: updated.is_active,
      },
      ipAddress: req.ip,
    });

    return res.json({ success: true, member: sanitizeMember(updated) });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Staff member not found' });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.revokeMember = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    const { id } = req.params;
    if (!orgId || !isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Member not found' });
    }

    const existing = await tenantDb.orgMember.findFirst({
      where: { id: String(id).trim(), tenant_id: orgId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Member not found' });
    }

    const updated = await tenantDb.orgMember.update({
      where: { id: existing.id },
      data: { is_active: false },
    });

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'REVOKE',
      entityType: 'staff',
      entityId: updated.id,
      summary: `Revoked access & forced logout for ${updated.full_name}`,
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Access revoked for ${updated.full_name}` });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.switchStaffPin = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    const { pin } = req.body;
    if (!pin || !/^\d{4}$/.test(String(pin))) {
      return res.status(400).json({ success: false, message: 'Enter a valid 4-digit PIN.' });
    }

    const targetHash = hashPin(pin);
    const found = await tenantDb.orgMember.findFirst({
      where: { tenant_id: orgId, quick_pin_hash: targetHash, is_active: true },
    });

    if (!found) {
      return res.status(401).json({ success: false, message: 'Invalid or inactive 4-digit Staff PIN.' });
    }

    if (found.user_id) {
      const userMap = await hydrateControlUsers([found.user_id]);
      if (!userMap.has(String(found.user_id))) {
        return res.status(401).json({ success: false, message: 'Invalid or inactive 4-digit Staff PIN.' });
      }
    }

    const member = await tenantDb.orgMember.update({
      where: { id: found.id },
      data: { last_login_at: new Date() },
    });

    await logAuditEvent({
      orgId,
      actor: { name: member.full_name, role: member.role, memberId: member.id },
      actionType: 'LOGIN',
      entityType: 'staff',
      entityId: member.id,
      summary: `${member.full_name} switched into terminal via 4-digit Quick PIN`,
      ipAddress: req.ip,
    });

    await createNotification({
      orgId,
      category: 'team',
      priority: 'low',
      title: 'Staff Shift Login',
      message: `${member.full_name} (${member.role}) logged in via Quick PIN.`,
      actionUrl: '/dashboard/settings/team',
    });

    return res.json({ success: true, activeStaff: sanitizeMember(member) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// BILLING, RENEWAL & GST AUTO-INVOICING
// ============================================================================
exports.getBillingOverview = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    const [tenant, rawSub, plans, invoices, seatsUsed, monthlyInvoicesUsed] = await Promise.all([
      controlPrisma.tenant.findUnique({ where: { id: orgId } }),
      controlPrisma.subscription.findFirst({
        where: { tenant_id: orgId },
        orderBy: { renewal_date: 'desc' },
        include: { plan: true },
      }),
      controlPrisma.plan.findMany({
        where: { is_active: true },
        orderBy: { price: 'asc' },
      }),
      controlPrisma.subscriptionInvoice.findMany({
        where: { tenant_id: orgId },
        orderBy: { issued_at: 'desc' },
      }),
      tenantDb.orgMember.count({ where: { tenant_id: orgId, is_active: true } }),
      tenantDb.order.count({ where: { tenant_id: orgId, createdAt: { gte: monthStart } } }),
    ]);

    const subscription = rawSub
      ? mapRecord(rawSub, {
          plan_id: rawSub.plan ? mapRecord(rawSub.plan) : rawSub.plan_id,
        })
      : null;

    const daysRemaining = subscription?.renewal_date
      ? Math.ceil((new Date(subscription.renewal_date).getTime() - Date.now()) / 86400000)
      : 0;

    return res.json({
      success: true,
      organization: sanitizeTenantForResponse(mapRecord(tenant)),
      subscription,
      plans: mapRecord(plans),
      invoices: mapRecord(invoices),
      usage: {
        seatsUsed: seatsUsed || 1,
        seatLimit: (subscription?.plan_id?.max_users || 5) + (subscription?.addon_extra_seats || 0),
        monthlyInvoicesUsed,
        monthlyInvoiceLimit:
          subscription?.plan_id?.name === 'Enterprise'
            ? 10000
            : subscription?.plan_id?.name === 'Growth'
            ? 2000
            : 500,
        daysRemaining,
      },
    });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.activateOrRenewPlan = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    const {
      plan_id,
      billing_cycle = 'monthly',
      addon_extra_seats = 0,
      payment_mode = 'UPI',
      payment_ref = `SHJ-PAY-${Date.now().toString().slice(-6)}`,
    } = req.body;

    const cleanCycle = VALID_BILLING_CYCLES.has(billing_cycle) ? billing_cycle : 'monthly';
    const extraSeats = Math.max(0, Number(addon_extra_seats) || 0);
    const dbPaymentMode = toDbSubscriptionPaymentMode(payment_mode);
    const cleanPaymentRef = payment_ref ? String(payment_ref).trim() : '';

    const SAHAJO_STATE_CODE = '27';
    const now = new Date();
    const durationDays = cleanCycle === 'yearly' ? 365 : cleanCycle === 'quarterly' ? 90 : 30;
    const extraSeatPrice = extraSeats * (cleanCycle === 'yearly' ? 1990 : 199);

    const { plan, newSub, invoice } = await controlPrisma.$transaction(async (tx) => {
      const tenant = await tx.tenant.findUnique({ where: { id: orgId } });
      const selectedPlan =
        plan_id && isValidUuid(String(plan_id))
          ? await tx.plan.findUnique({ where: { id: String(plan_id).trim() } })
          : await tx.plan.findFirst();

      if (!tenant || !selectedPlan) {
        throw new HttpError(404, 'Organization or Plan not found');
      }

      const planPrice = toNumber(selectedPlan.price, 0);
      const basePrice =
        cleanCycle === 'yearly'
          ? Math.round(planPrice * 10)
          : cleanCycle === 'quarterly'
          ? Math.round(planPrice * 3)
          : planPrice;

      const subtotal = round2(basePrice + extraSeatPrice);
      const orgStateCode = tenant.state_code || '27';
      const isSameState = orgStateCode === SAHAJO_STATE_CODE;
      const cgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const sgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const igst = !isSameState ? Math.round(subtotal * 0.18) : 0;
      const totalAmount = round2(subtotal + cgst + sgst + igst);

      const latestSub = await tx.subscription.findFirst({
        where: { tenant_id: orgId },
        orderBy: { renewal_date: 'desc' },
      });
      const baseDate =
        latestSub?.renewal_date && new Date(latestSub.renewal_date) > now
          ? new Date(latestSub.renewal_date)
          : now;
      const renewalDate = new Date(baseDate.getTime() + durationDays * 86400000);

      const createdSub = await tx.subscription.create({
        data: {
          tenant_id: orgId,
          plan_id: selectedPlan.id,
          amount_paid: totalAmount,
          start_date: now,
          renewal_date: renewalDate,
          grace_period_days: 3,
          addon_extra_seats: extraSeats,
          billing_cycle: cleanCycle,
          payment_status: 'paid',
          payment_mode: dbPaymentMode,
          transaction_ref: cleanPaymentRef,
          notes: `Self-serve ${cleanCycle} activation (${selectedPlan.name})`,
        },
        include: { plan: true },
      });

      await tx.tenant.update({
        where: { id: orgId },
        data: { status: 'active' },
      });

      const invCount = (await tx.subscriptionInvoice.count()) + 1;
      let invNumber = `SHJ-${now.getFullYear()}-${String(invCount).padStart(4, '0')}`;
      const invCollision = await tx.subscriptionInvoice.findUnique({ where: { invoice_number: invNumber } });
      if (invCollision) {
        invNumber = `SHJ-${now.getFullYear()}-${Date.now().toString().slice(-5)}${Math.floor(10 + Math.random() * 90)}`;
      }

      const createdInv = await tx.subscriptionInvoice.create({
        data: {
          invoice_number: invNumber,
          tenant_id: orgId,
          subscription_id: createdSub.id,
          plan_name: `${selectedPlan.name}${extraSeats > 0 ? ` + ${extraSeats} Seats` : ''}`,
          billing_cycle: cleanCycle,
          subtotal,
          cgst_amount: cgst,
          sgst_amount: sgst,
          igst_amount: igst,
          total_amount: totalAmount,
          gstin_customer: tenant.gst_number || '',
          state_code: orgStateCode,
          sac_code: '998314',
          payment_status: 'paid',
          payment_mode: payment_mode || 'UPI',
          payment_ref: cleanPaymentRef,
          issued_at: now,
        },
      });

      return { plan: selectedPlan, newSub: createdSub, invoice: createdInv };
    });

    await invalidateTenantClusterCache(orgId);

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'PLAN_CHANGE',
      entityType: 'subscription',
      entityId: newSub.id,
      summary: `Activated ${plan.name} (${cleanCycle}) — Invoice ${invoice.invoice_number}`,
      newData: {
        plan: plan.name,
        total_amount: toNumber(invoice.total_amount),
        invoice_number: invoice.invoice_number,
      },
      ipAddress: req.ip,
    });

    await createNotification({
      orgId,
      category: 'billing',
      priority: 'high',
      title: 'Subscription Renewed & GST Invoice Ready',
      message: `${plan.name} plan activated. GST Invoice ${invoice.invoice_number} (₹${toNumber(invoice.total_amount)}) is ready to download.`,
      actionUrl: '/dashboard/settings/billing',
    });

    return res.json({
      success: true,
      subscription: mapRecord(newSub, { plan_id: newSub.plan ? mapRecord(newSub.plan) : newSub.plan_id }),
      invoice: mapRecord(invoice),
    });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateOrgProfile = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }

    const { company_name, legal_name, gst_number, pan, address, state_code } = req.body;
    const data = {};
    if (company_name !== undefined && String(company_name).trim() !== '') data.company_name = String(company_name).trim();
    if (legal_name !== undefined) data.legal_name = String(legal_name).trim();
    if (gst_number !== undefined) data.gst_number = String(gst_number).trim();
    if (pan !== undefined) data.pan = String(pan).trim();
    if (address !== undefined) data.address = String(address).trim();
    if (state_code !== undefined && String(state_code).trim() !== '') data.state_code = String(state_code).trim();

    const updated = await controlPrisma.tenant.update({
      where: { id: orgId },
      data,
    });

    await invalidateTenantClusterCache(orgId);

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'UPDATE',
      entityType: 'settings',
      entityId: orgId,
      summary: 'Updated organization GSTIN & billing profile',
      newData: { company_name: updated.company_name, gst_number: updated.gst_number, state_code: updated.state_code },
      ipAddress: req.ip,
    });

    return res.json({ success: true, organization: sanitizeTenantForResponse(mapRecord(updated)) });
  } catch (err) {
    if (err.code === 'P2025') {
      return res.status(404).json({ success: false, message: 'Organization not found' });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// IMMUTABLE AUDIT LOGS
// ============================================================================
exports.getAuditLogs = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.json({ success: true, logs: [] });
    }

    const { entityType = 'all', actionType = 'all', actorName = '', startDate = '', endDate = '' } = req.query;
    const where = { tenant_id: orgId };

    if (entityType && entityType !== 'all') where.entity_type = entityType;
    if (actionType && actionType !== 'all') where.action_type = actionType;
    if (actorName && String(actorName).trim()) {
      where.actor_name = { contains: String(actorName).trim(), mode: 'insensitive' };
    }
    if ((startDate && String(startDate).trim()) || (endDate && String(endDate).trim())) {
      const createdAt = {};
      if (startDate && String(startDate).trim()) {
        const s = new Date(startDate);
        if (!isNaN(s.getTime())) createdAt.gte = s;
      }
      if (endDate && String(endDate).trim()) {
        const e = new Date(`${String(endDate).trim()}T23:59:59.999Z`);
        if (!isNaN(e.getTime())) createdAt.lte = e;
      }
      if (Object.keys(createdAt).length > 0) where.created_at = createdAt;
    }

    const logs = await tenantDb.auditLog.findMany({
      where,
      orderBy: { created_at: 'desc' },
      take: 300,
    });

    return res.json({ success: true, logs: mapRecord(logs) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// SMART NOTIFICATION CENTER
// ============================================================================
exports.getNotifications = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.json({ success: true, notifications: [], unreadCount: 0 });
    }

    const notifications = await tenantDb.notification.findMany({
      where: { tenant_id: orgId },
      orderBy: { created_at: 'desc' },
      take: 100,
    });

    const mapped = mapRecord(notifications);
    const unreadCount = mapped.filter((n) => !n.is_read).length;
    return res.json({ success: true, notifications: mapped, unreadCount });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.markNotificationRead = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    const { id } = req.params;
    if (!orgId || !isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    const result = await tenantDb.notification.updateMany({
      where: { id: String(id).trim(), tenant_id: orgId },
      data: { is_read: true },
    });
    if (result.count === 0) {
      return res.status(404).json({ success: false, message: 'Notification not found' });
    }

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.markAllNotificationsRead = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.json({ success: true });
    }

    await tenantDb.notification.updateMany({
      where: { tenant_id: orgId, is_read: false },
      data: { is_read: true },
    });

    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// MAKER-CHECKER APPROVAL WORKFLOW
// ============================================================================
exports.getApprovals = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.json({ success: true, approvals: [] });
    }

    const approvals = await tenantDb.approvalRequest.findMany({
      where: { tenant_id: orgId },
      orderBy: { created_at: 'desc' },
      take: 100,
    });

    return res.json({ success: true, approvals: mapRecord(approvals) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createApprovalRequest = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    if (!orgId) {
      return res.status(400).json({ success: false, message: 'Organization context required.' });
    }

    const { action_type, entity_type, entity_id = '', payload = {}, requested_by_name } = req.body;
    if (!action_type || !entity_type) {
      return res.status(400).json({ success: false, message: 'action_type and entity_type are required.' });
    }

    const actor = getActor(req);
    const approval = await tenantDb.approvalRequest.create({
      data: {
        tenant_id: orgId,
        requested_by: actor.memberId && isValidUuid(String(actor.memberId)) ? String(actor.memberId).trim() : null,
        requested_by_name: requested_by_name || actor.name,
        action_type: String(action_type),
        entity_type: String(entity_type),
        entity_id: entity_id ? String(entity_id) : '',
        payload: payload && typeof payload === 'object' ? payload : {},
        status: 'pending',
      },
    });

    await createNotification({
      orgId,
      category: 'approval',
      priority: 'high',
      title: 'Approval Required (Maker-Checker)',
      message: `${approval.requested_by_name} requested ${action_type} on ${entity_type}. Review & approve.`,
      actionUrl: '/dashboard/notifications',
    });

    return res.status(201).json({ success: true, approval: mapRecord(approval) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.approveRequest = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    const { id } = req.params;
    if (!orgId || !isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Approval request not found' });
    }

    const actor = getActor(req);

    const approval = await tenantDb.$transaction(async (tx) => {
      const existing = await tx.approvalRequest.findFirst({
        where: { id: String(id).trim(), tenant_id: orgId },
      });
      if (!existing) {
        throw new HttpError(404, 'Approval request not found');
      }
      if (String(existing.status).toLowerCase() !== 'pending') {
        throw new HttpError(400, 'Approval request has already been processed');
      }

      const claim = await tx.approvalRequest.updateMany({
        where: { id: existing.id, tenant_id: orgId, status: 'pending' },
        data: {
          status: 'approved',
          reviewed_by: actor.memberId && isValidUuid(String(actor.memberId)) ? String(actor.memberId).trim() : null,
          reviewed_by_name: actor.name,
          reviewed_at: new Date(),
        },
      });
      if (claim.count === 0) {
        throw new HttpError(400, 'Approval request has already been processed');
      }

      if (existing.action_type === 'DELETE_INVOICE' && isValidUuid(existing.entity_id)) {
        const order = await tx.order.findFirst({
          where: { id: existing.entity_id, tenant_id: orgId },
          include: { items: true },
        });
        if (order) {
          const allocCount = await tx.paymentAllocation.count({ where: { orderId: order.id } });
          if (allocCount > 0) {
            throw new HttpError(
              400,
              'Cannot delete invoice with linked payment allocations. Reverse payment receipt first.'
            );
          }

          for (const item of order.items || []) {
            if (item.productId && isValidUuid(item.productId)) {
              const qty = toNumber(item.quantity, 0);
              if (qty > 0) {
                await tx.product.updateMany({
                  where: { id: item.productId, tenant_id: orgId },
                  data: { stockQuantity: { increment: qty } },
                });
              }
            }
          }

          const balDue = round2(toNumber(order.balanceDue, 0));
          if (balDue > 0 && isValidUuid(order.partyId)) {
            await tx.party.updateMany({
              where: { id: order.partyId, tenant_id: orgId },
              data: { currentBalance: { decrement: balDue } },
            });
          }

          await tx.transaction.deleteMany({
            where: {
              tenant_id: orgId,
              partyId: order.partyId,
              referenceId: { in: [order.orderNumber, `SETTLE-${order.orderNumber}`] },
            },
          });

          await tx.order.delete({ where: { id: order.id } });
        }
      }

      return tx.approvalRequest.findUnique({ where: { id: existing.id } });
    });

    await logAuditEvent({
      orgId,
      actor,
      actionType: 'APPROVAL',
      entityType: approval.entity_type === 'invoice' ? 'invoice' : 'settings',
      entityId: approval.entity_id,
      summary: `Approved ${approval.action_type} requested by ${approval.requested_by_name}`,
      newData: approval.payload,
      ipAddress: req.ip,
    });

    return res.json({ success: true, approval: mapRecord(approval) });
  } catch (err) {
    if (err instanceof HttpError) {
      return res.status(err.status).json({ success: false, message: err.message });
    }
    if (err.code === 'P2003') {
      return res.status(400).json({ success: false, message: 'Referenced record cannot be deleted cleanly.' });
    }
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.rejectRequest = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    const { id } = req.params;
    if (!orgId || !isValidUuid(id)) {
      return res.status(404).json({ success: false, message: 'Approval request not found' });
    }

    const actor = getActor(req);
    const existing = await tenantDb.approvalRequest.findFirst({
      where: { id: String(id).trim(), tenant_id: orgId },
    });
    if (!existing) {
      return res.status(404).json({ success: false, message: 'Approval request not found' });
    }
    if (String(existing.status).toLowerCase() !== 'pending') {
      return res.status(400).json({ success: false, message: 'Approval request has already been processed' });
    }

    const approval = await tenantDb.approvalRequest.update({
      where: { id: existing.id },
      data: {
        status: 'rejected',
        reviewed_by: actor.memberId && isValidUuid(String(actor.memberId)) ? String(actor.memberId).trim() : null,
        reviewed_by_name: actor.name,
        reviewed_at: new Date(),
      },
    });

    await logAuditEvent({
      orgId,
      actor,
      actionType: 'APPROVAL',
      entityType: 'settings',
      entityId: approval.entity_id,
      summary: `Rejected ${approval.action_type} requested by ${approval.requested_by_name}`,
      ipAddress: req.ip,
    });

    return res.json({ success: true, approval: mapRecord(approval) });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
