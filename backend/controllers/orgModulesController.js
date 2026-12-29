const crypto = require('crypto');
const mongoose = require('mongoose');
const User = require('../models/User');
const OrgMember = require('../models/OrgMember');
const Tenant = require('../models/Tenant');
const Plan = require('../models/Plan');
const Subscription = require('../models/Subscription');
const SubscriptionInvoice = require('../models/SubscriptionInvoice');
const AuditLog = require('../models/AuditLog');
const Notification = require('../models/Notification');
const ApprovalRequest = require('../models/ApprovalRequest');
const Order = require('../models/Order');
const store = require('../utils/inMemoryStore');
const { logAuditEvent } = require('../services/auditService');
const { createNotification } = require('../services/notificationService');

const isDbReady = () => mongoose.connection && mongoose.connection.readyState === 1;
const hashPin = (pin) => crypto.createHash('sha256').update(`sahajo_pin_${String(pin).trim()}`).digest('hex');
const hashPassword = (password, salt) =>
  crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
const generateSalt = () => crypto.randomBytes(16).toString('hex');

const ROLE_PRESETS = {
  owner: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: true,
    can_edit_stock: true,
    can_receive_payment: true,
    can_view_reports: true,
    can_manage_shipments: true,
    can_manage_staff: true,
    can_manage_billing: true,
  },
  admin: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: true,
    can_edit_stock: true,
    can_receive_payment: true,
    can_view_reports: true,
    can_manage_shipments: true,
    can_manage_staff: true,
    can_manage_billing: true,
  },
  manager: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: false,
    can_edit_stock: true,
    can_receive_payment: true,
    can_view_reports: true,
    can_manage_shipments: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  cashier: {
    can_create_bill: false,
    can_edit_bill: false,
    can_delete_bill: false,
    can_edit_stock: false,
    can_receive_payment: true,
    can_view_reports: true,
    can_manage_shipments: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  dispatcher: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: false,
    can_edit_stock: false,
    can_receive_payment: false,
    can_view_reports: false,
    can_manage_shipments: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  warehouse: {
    can_create_bill: false,
    can_edit_bill: false,
    can_delete_bill: false,
    can_edit_stock: true,
    can_receive_payment: false,
    can_view_reports: false,
    can_manage_shipments: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  staff: {
    can_create_bill: true,
    can_edit_bill: false,
    can_delete_bill: false,
    can_edit_stock: true,
    can_receive_payment: false,
    can_view_reports: false,
    can_manage_shipments: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
};

const getActor = (req) => ({
  name: req.headers['x-staff-name'] || req.user?.name || req.user?.email || 'Owner',
  role: req.headers['x-staff-role'] || req.user?.role || 'owner',
  memberId: req.headers['x-staff-id'] || null,
});

const resolveOrgId = async (req) => {
  if (req.tenantId) return req.tenantId;
  if (isDbReady()) {
    if (req.userId && mongoose.Types.ObjectId.isValid(req.userId)) {
      const dbUser = await User.findById(req.userId).select('tenant_id').lean();
      if (dbUser?.tenant_id) return String(dbUser.tenant_id);
    }
    const defaultTenant =
      (await Tenant.findOne({ email: 'admin@sahajo.com' }).select('_id').lean()) ||
      (await Tenant.findOne({}).select('_id').lean());
    if (defaultTenant?._id) return String(defaultTenant._id);
  }
  return 'ten_default_001';
};

const resolveEffectiveSeatLimit = async (orgId) => {
  if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
    const [tenant, latestSub] = await Promise.all([
      Tenant.findById(orgId).select('status plan_code subscription_status max_users').lean(),
      Subscription.findOne({ tenant_id: orgId }).sort({ renewal_date: -1 }).populate('plan_id').lean(),
    ]);
    const isTrialOrBlocked =
      !tenant ||
      tenant.plan_code === 'TRIAL' ||
      tenant.subscription_status === 'TRIAL_ACTIVE' ||
      tenant.subscription_status === 'TRIAL_EXPIRED' ||
      tenant.status === 'trial' ||
      tenant.status === 'expired' ||
      tenant.status === 'suspended';

    const isPaidActive =
      !isTrialOrBlocked &&
      latestSub &&
      latestSub.payment_status === 'paid';

    if (!isPaidActive) {
      return 1; // Unactivated / trial accounts are limited to 1 user (Owner) until an eligible plan is activated
    }
    const baseMax = latestSub.plan_id?.max_users || tenant.max_users || 2;
    return baseMax + (latestSub.addon_extra_seats || 0);
  }

  const tenant = (store.tenants || []).find((t) => String(t._id) === String(orgId));
  const subs = (store.subscriptions || []).filter((s) => String(s.tenant_id) === String(orgId));
  const latestSub = subs[0];
  const isTrialOrBlocked =
    !tenant ||
    tenant.plan_code === 'TRIAL' ||
    tenant.subscription_status === 'TRIAL_ACTIVE' ||
    tenant.subscription_status === 'TRIAL_EXPIRED' ||
    tenant.status === 'trial' ||
    tenant.status === 'expired' ||
    tenant.status === 'suspended';
  const isPaidActive = !isTrialOrBlocked && latestSub && latestSub.payment_status === 'paid';
  if (!isPaidActive) return 1;
  const plan = (store.plans || []).find((p) => String(p._id) === String(latestSub.plan_id));
  return (plan?.max_users || tenant.max_users || 2) + (latestSub.addon_extra_seats || 0);
};

// ============================================================================
// STAGE 3: TEAM & STAFF RBAC + 4-DIGIT PIN QUICK SWITCH
// ============================================================================
exports.getMembers = async (req, res) => {
  try {
    const orgId = await resolveOrgId(req);
    let members = [];
    const seatLimit = await resolveEffectiveSeatLimit(orgId);

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      members = await OrgMember.find({ tenant_id: orgId }).sort({ created_at: 1 }).lean();
      if (members.length === 0 && req.user) {
        const ownerMember = await OrgMember.create({
          tenant_id: orgId,
          user_id: mongoose.Types.ObjectId.isValid(req.user.id) ? req.user.id : null,
          full_name: req.user.name || 'Owner',
          email: req.user.email || '',
          role: 'owner',
          custom_permissions: ROLE_PRESETS.owner,
          is_active: true,
          last_login_at: new Date(),
        });
        members = [ownerMember.toObject()];
      }
    } else {
      members = (store.orgMembers || []).filter((m) => String(m.tenant_id) === String(orgId));
    }

    const sanitized = members.map(({ quick_pin_hash, ...rest }) => ({
      ...rest,
      has_pin: Boolean(quick_pin_hash),
    }));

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
    const { full_name, email = '', phone = '', password = '', role = 'staff', designation = '', custom_permissions, quick_pin } = req.body;
    if (!full_name || !full_name.trim()) {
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

    const perms = custom_permissions || ROLE_PRESETS[role] || ROLE_PRESETS.staff;
    let created = null;
    let createdUserId = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      const seatLimit = await resolveEffectiveSeatLimit(orgId);
      const activeCount = await OrgMember.countDocuments({ tenant_id: orgId, is_active: true });

      if (activeCount >= seatLimit) {
        return res.status(403).json({
          success: false,
          message:
            seatLimit <= 1
              ? 'Activate or upgrade to an eligible plan in Billing & Plans to unlock up to 5 users.'
              : `Seat limit reached (${activeCount}/${seatLimit}). Upgrade plan or buy extra staff seats in Billing.`,
        });
      }

      if (cleanEmail) {
        const existingUser = await User.findOne({ email: cleanEmail });
        if (existingUser) {
          return res.status(400).json({
            success: false,
            message: `Login email ${cleanEmail} is already in use. Please choose another email or username.`,
          });
        }
        const tenantDoc = await Tenant.findById(orgId).lean();
        const salt = generateSalt();
        const newUser = await User.create({
          name: full_name.trim(),
          email: cleanEmail,
          passwordHash: hashPassword(password, salt),
          salt,
          securityCodeHash: hashPassword(quick_pin || '1234', salt),
          role: 'staff',
          tenant_id: orgId,
          companyName: tenantDoc?.company_name || 'Sahajo Enterprise',
        });
        createdUserId = newUser._id;
      }

      try {
        created = await OrgMember.create({
          tenant_id: orgId,
          user_id: createdUserId,
          full_name: full_name.trim(),
          email: cleanEmail,
          phone: phone.trim(),
          role,
          designation: String(designation || '').trim(),
          custom_permissions: perms,
          quick_pin_hash: quick_pin ? hashPin(quick_pin) : '',
          is_active: true,
        });
        created = created.toObject();
      } catch (memberErr) {
        if (createdUserId) {
          await User.deleteOne({ _id: createdUserId }).catch(() => {});
        }
        throw memberErr;
      }
    } else {
      const seatLimit = await resolveEffectiveSeatLimit(orgId);
      const activeCount = (store.orgMembers || []).filter((m) => String(m.tenant_id) === String(orgId) && m.is_active).length;
      if (activeCount >= seatLimit) {
        return res.status(403).json({
          success: false,
          message:
            seatLimit <= 1
              ? 'Activate or upgrade to an eligible plan in Billing & Plans to unlock up to 5 users.'
              : `Seat limit reached (${activeCount}/${seatLimit}). Upgrade plan or buy extra staff seats in Billing.`,
        });
      }
      store.users = store.users || [];
      if (cleanEmail) {
        if (store.users.some((u) => u.email.toLowerCase() === cleanEmail)) {
          return res.status(400).json({
            success: false,
            message: `Login email ${cleanEmail} is already in use.`,
          });
        }
        const salt = generateSalt();
        const tenantDoc = (store.tenants || []).find((t) => String(t._id) === String(orgId));
        createdUserId = `usr_${Date.now()}`;
        store.users.push({
          _id: createdUserId,
          name: full_name.trim(),
          email: cleanEmail,
          passwordHash: hashPassword(password, salt),
          salt,
          securityCodeHash: hashPassword(quick_pin || '1234', salt),
          role: 'staff',
          tenant_id: String(orgId),
          companyName: tenantDoc?.company_name || 'Sahajo Enterprise',
        });
      }

      store.orgMembers = store.orgMembers || [];
      created = {
        _id: `mem_${Date.now()}`,
        tenant_id: String(orgId),
        user_id: createdUserId,
        full_name: full_name.trim(),
        email: cleanEmail,
        phone: phone.trim(),
        role,
        designation: String(designation || '').trim(),
        custom_permissions: perms,
        quick_pin_hash: quick_pin ? hashPin(quick_pin) : '',
        is_active: true,
        created_at: new Date(),
      };
      store.orgMembers.push(created);
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'CREATE',
      entityType: 'staff',
      entityId: created._id,
      summary: `Added staff member ${created.full_name} (${role})${cleanEmail ? ` with login ${cleanEmail}` : ''}`,
      newData: { full_name: created.full_name, email: cleanEmail, role, custom_permissions: perms },
      ipAddress: req.ip,
    });

    await createNotification({
      orgId,
      category: 'team',
      priority: 'low',
      title: 'New Staff Member Added',
      message: `${created.full_name} was added as ${role.toUpperCase()}${cleanEmail ? ` (${cleanEmail})` : ''}.`,
      actionUrl: '/dashboard/settings/team',
    });

    const { quick_pin_hash, ...safeMember } = created;
    return res.status(201).json({ success: true, member: { ...safeMember, has_pin: Boolean(quick_pin_hash) } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateMember = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { id } = req.params;
    const { role, designation, custom_permissions, is_active, quick_pin, full_name, phone } = req.body;

    let oldData = null;
    let updated = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(id)) {
      const existing = await OrgMember.findOne({ _id: id, tenant_id: orgId });
      if (!existing) return res.status(404).json({ success: false, message: 'Staff member not found' });
      oldData = { role: existing.role, custom_permissions: existing.custom_permissions, is_active: existing.is_active };

      if (full_name !== undefined) existing.full_name = full_name;
      if (phone !== undefined) existing.phone = phone;
      if (role !== undefined) existing.role = role;
      if (designation !== undefined) existing.designation = String(designation || '').trim();
      if (custom_permissions !== undefined) existing.custom_permissions = custom_permissions;
      if (is_active !== undefined) existing.is_active = is_active;
      if (quick_pin && /^\d{4}$/.test(String(quick_pin))) existing.quick_pin_hash = hashPin(quick_pin);

      await existing.save();
      updated = existing.toObject();
    } else {
      const idx = (store.orgMembers || []).findIndex((m) => String(m._id) === String(id));
      if (idx === -1) return res.status(404).json({ success: false, message: 'Staff member not found' });
      const existing = store.orgMembers[idx];
      oldData = { role: existing.role, custom_permissions: existing.custom_permissions, is_active: existing.is_active };
      store.orgMembers[idx] = {
        ...existing,
        ...(full_name !== undefined ? { full_name } : {}),
        ...(phone !== undefined ? { phone } : {}),
        ...(role !== undefined ? { role } : {}),
        ...(designation !== undefined ? { designation: String(designation || '').trim() } : {}),
        ...(custom_permissions !== undefined ? { custom_permissions } : {}),
        ...(is_active !== undefined ? { is_active } : {}),
        ...(quick_pin && /^\d{4}$/.test(String(quick_pin)) ? { quick_pin_hash: hashPin(quick_pin) } : {}),
      };
      updated = store.orgMembers[idx];
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'UPDATE',
      entityType: 'staff',
      entityId: id,
      summary: `Updated permissions/status for ${updated.full_name}`,
      oldData,
      newData: { role: updated.role, custom_permissions: updated.custom_permissions, is_active: updated.is_active },
      ipAddress: req.ip,
    });

    const { quick_pin_hash, ...safeMember } = updated;
    return res.json({ success: true, member: { ...safeMember, has_pin: Boolean(quick_pin_hash) } });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.revokeMember = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { id } = req.params;
    let memberName = 'Staff';

    if (isDbReady() && mongoose.Types.ObjectId.isValid(id)) {
      const m = await OrgMember.findOneAndUpdate({ _id: id, tenant_id: orgId }, { is_active: false }, { new: true });
      if (!m) return res.status(404).json({ success: false, message: 'Member not found' });
      memberName = m.full_name;
    } else {
      const m = (store.orgMembers || []).find((x) => String(x._id) === String(id));
      if (!m) return res.status(404).json({ success: false, message: 'Member not found' });
      m.is_active = false;
      memberName = m.full_name;
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'REVOKE',
      entityType: 'staff',
      entityId: id,
      summary: `Revoked access & forced logout for ${memberName}`,
      ipAddress: req.ip,
    });

    return res.json({ success: true, message: `Access revoked for ${memberName}` });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.switchStaffPin = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { pin } = req.body;
    if (!pin || !/^\d{4}$/.test(String(pin))) {
      return res.status(400).json({ success: false, message: 'Enter a valid 4-digit PIN.' });
    }
    const targetHash = hashPin(pin);
    let member = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      member = await OrgMember.findOne({ tenant_id: orgId, quick_pin_hash: targetHash, is_active: true });
      if (member) {
        member.last_login_at = new Date();
        await member.save();
        member = member.toObject();
      }
    } else {
      member = (store.orgMembers || []).find(
        (m) => String(m.tenant_id) === String(orgId) && m.quick_pin_hash === targetHash && m.is_active
      );
      if (member) member.last_login_at = new Date();
    }

    if (!member) {
      return res.status(401).json({ success: false, message: 'Invalid or inactive 4-digit Staff PIN.' });
    }

    await logAuditEvent({
      orgId,
      actor: { name: member.full_name, role: member.role, memberId: member._id },
      actionType: 'LOGIN',
      entityType: 'staff',
      entityId: member._id,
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

    const { quick_pin_hash, ...safeMember } = member;
    return res.json({ success: true, activeStaff: safeMember });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// STAGE 4: BILLING, RENEWAL & GST AUTO-INVOICING
// ============================================================================
exports.getBillingOverview = async (req, res) => {
  try {
    const orgId = req.tenantId;
    let tenant = null;
    let subscription = null;
    let plans = [];
    let invoices = [];
    let seatsUsed = 1;
    let monthlyInvoicesUsed = 0;

    const monthStart = new Date();
    monthStart.setDate(1);
    monthStart.setHours(0, 0, 0, 0);

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      [tenant, subscription, plans, invoices, seatsUsed, monthlyInvoicesUsed] = await Promise.all([
        Tenant.findById(orgId).lean(),
        Subscription.findOne({ tenant_id: orgId }).sort({ renewal_date: -1 }).populate('plan_id').lean(),
        Plan.find({ is_active: true, plan_code: { $in: ['TRIAL', 'BASIC', 'STANDARD', 'CUSTOM'] } }).lean(),
        SubscriptionInvoice.find({ tenant_id: orgId }).sort({ issued_at: -1 }).lean(),
        OrgMember.countDocuments({ tenant_id: orgId, is_active: true }),
        Order.countDocuments({ tenant_id: orgId, createdAt: { $gte: monthStart } }),
      ]);
      const orderMap = { TRIAL: 0, BASIC: 1, STANDARD: 2, CUSTOM: 3 };
      plans.sort((a, b) => (orderMap[a.plan_code] ?? 9) - (orderMap[b.plan_code] ?? 9));
    } else {
      tenant = (store.tenants || []).find((t) => String(t._id) === String(orgId)) || null;
      const subs = (store.subscriptions || [])
        .filter((s) => String(s.tenant_id) === String(orgId))
        .sort((a, b) => new Date(b.renewal_date) - new Date(a.renewal_date));
      subscription = subs[0] || null;
      plans = store.plans || [];
      if (subscription && typeof subscription.plan_id === 'string') {
        const p = plans.find((x) => String(x._id) === String(subscription.plan_id));
        subscription = { ...subscription, plan_id: p || null };
      }
      invoices = (store.subscriptionInvoices || []).filter((i) => String(i.tenant_id) === String(orgId));
      seatsUsed = (store.orgMembers || []).filter((m) => String(m.tenant_id) === String(orgId) && m.is_active).length || 1;
      monthlyInvoicesUsed = (store.orders || []).filter((o) => String(o.tenant_id) === String(orgId)).length;
    }

    const endTarget =
      tenant?.plan_code === 'TRIAL' && tenant?.trial_ends_at
        ? tenant.trial_ends_at
        : subscription?.renewal_date;
    const daysRemaining = endTarget
      ? Math.max(0, Math.ceil((new Date(endTarget).getTime() - Date.now()) / 86400000))
      : 0;

    return res.json({
      success: true,
      organization: tenant,
      subscription,
      plans,
      invoices,
      usage: {
        seatsUsed,
        seatLimit: await resolveEffectiveSeatLimit(orgId),
        monthlyInvoicesUsed,
        monthlyInvoiceLimit:
          subscription?.plan_id?.plan_code === 'CUSTOM'
            ? 10000
            : subscription?.plan_id?.plan_code === 'STANDARD'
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
    const orgId = req.tenantId;
    const {
      plan_id,
      billing_cycle = 'monthly',
      addon_extra_seats = 0,
      payment_mode = 'UPI',
      payment_ref = `SHJ-PAY-${Date.now().toString().slice(-6)}`,
    } = req.body;

    const SAHAJO_STATE_CODE = '27'; // Maharashtra
    const now = new Date();
    const durationDays = billing_cycle === 'yearly' ? 365 : billing_cycle === 'quarterly' ? 90 : 30;
    const extraSeatPrice = Number(addon_extra_seats) * (billing_cycle === 'yearly' ? 1990 : 199);

    let plan = null;
    let tenant = null;
    let newSub = null;
    let invoice = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      tenant = await Tenant.findById(orgId);
      plan = plan_id ? await Plan.findById(plan_id) : await Plan.findOne({ plan_code: 'STANDARD' });
      if (!tenant || !plan) return res.status(404).json({ success: false, message: 'Organization or Plan not found' });
      if (plan.plan_code === 'CUSTOM') {
        return res.status(400).json({ success: false, message: 'Custom Build plans are configured by Sales. Please contact the Aevyom Team.' });
      }
      if (plan.plan_code === 'TRIAL') {
        return res.status(400).json({ success: false, message: 'Please select Basic or Standard to upgrade your plan.' });
      }

      const basePrice =
        billing_cycle === 'yearly'
          ? Math.round(Number(plan.price) * 10) // 2 months free on yearly
          : billing_cycle === 'quarterly'
            ? Math.round(Number(plan.price) * 3)
            : Number(plan.price);

      const subtotal = basePrice + extraSeatPrice;
      const orgStateCode = tenant.state_code || '27';
      const isSameState = orgStateCode === SAHAJO_STATE_CODE;
      const cgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const sgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const igst = !isSameState ? Math.round(subtotal * 0.18) : 0;
      const totalAmount = subtotal + cgst + sgst + igst;

      const latestSub = await Subscription.findOne({ tenant_id: orgId }).sort({ renewal_date: -1 });
      const baseDate = latestSub?.renewal_date && new Date(latestSub.renewal_date) > now ? new Date(latestSub.renewal_date) : now;
      const renewalDate = new Date(baseDate.getTime() + durationDays * 86400000);

      newSub = await Subscription.create({
        tenant_id: orgId,
        plan_id: plan._id,
        plan_code: plan.plan_code || 'STANDARD',
        subscription_status: 'ACTIVE',
        max_users: (plan.max_users || 5) + (Number(addon_extra_seats) || 0),
        enabled_features: plan.enabled_features || [],
        amount_paid: totalAmount,
        start_date: now,
        renewal_date: renewalDate,
        grace_period_days: 3,
        addon_extra_seats: Number(addon_extra_seats) || 0,
        billing_cycle,
        payment_status: 'paid',
        payment_mode,
        transaction_ref: payment_ref,
        notes: `Self-serve ${billing_cycle} activation (${plan.name})`,
      });

      tenant.status = 'active';
      tenant.plan_code = plan.plan_code || 'STANDARD';
      tenant.subscription_status = 'ACTIVE';
      tenant.plan_activated_at = now;
      tenant.plan_expires_at = renewalDate;
      tenant.max_users = (plan.max_users || 5) + (Number(addon_extra_seats) || 0);
      tenant.enabled_features = plan.enabled_features || [];
      await tenant.save();

      const invCount = (await SubscriptionInvoice.countDocuments()) + 1;
      const invNumber = `SHJ-${now.getFullYear()}-${String(invCount).padStart(4, '0')}`;

      invoice = await SubscriptionInvoice.create({
        invoice_number: invNumber,
        tenant_id: orgId,
        subscription_id: newSub._id,
        plan_name: `${plan.name}${addon_extra_seats > 0 ? ` + ${addon_extra_seats} Seats` : ''}`,
        billing_cycle,
        subtotal,
        cgst_amount: cgst,
        sgst_amount: sgst,
        igst_amount: igst,
        total_amount: totalAmount,
        gstin_customer: tenant.gst_number || '',
        state_code: orgStateCode,
        sac_code: '998314',
        payment_status: 'paid',
        payment_mode,
        payment_ref,
        issued_at: now,
      });
    } else {
      tenant = (store.tenants || []).find((t) => String(t._id) === String(orgId));
      plan = (store.plans || []).find((p) => String(p._id) === String(plan_id)) || store.plans[1] || store.plans[0];
      if (plan?.plan_code === 'CUSTOM') {
        return res.status(400).json({ success: false, message: 'Custom Build plans are configured by Sales. Please contact the Aevyom Team.' });
      }
      if (plan?.plan_code === 'TRIAL') {
        return res.status(400).json({ success: false, message: 'Please select Basic or Standard to upgrade your plan.' });
      }
      const basePrice = billing_cycle === 'yearly' ? Math.round(Number(plan.price) * 10) : Number(plan.price);
      const subtotal = basePrice + extraSeatPrice;
      const isSameState = (tenant?.state_code || '27') === SAHAJO_STATE_CODE;
      const cgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const sgst = isSameState ? Math.round(subtotal * 0.09) : 0;
      const igst = !isSameState ? Math.round(subtotal * 0.18) : 0;
      const totalAmount = subtotal + cgst + sgst + igst;
      const renewalDate = new Date(now.getTime() + durationDays * 86400000);

      if (tenant) {
        tenant.status = 'active';
        tenant.plan_code = plan.plan_code || 'STANDARD';
        tenant.subscription_status = 'ACTIVE';
        tenant.plan_activated_at = now;
        tenant.plan_expires_at = renewalDate;
        tenant.max_users = (plan.max_users || 5) + (Number(addon_extra_seats) || 0);
        tenant.enabled_features = plan.enabled_features || [];
      }

      newSub = {
        _id: `sub_${Date.now()}`,
        tenant_id: String(orgId),
        plan_id: plan._id,
        plan_code: plan.plan_code || 'STANDARD',
        subscription_status: 'ACTIVE',
        max_users: (plan.max_users || 5) + (Number(addon_extra_seats) || 0),
        enabled_features: plan.enabled_features || [],
        amount_paid: totalAmount,
        start_date: now,
        renewal_date: renewalDate,
        grace_period_days: 3,
        addon_extra_seats: Number(addon_extra_seats) || 0,
        billing_cycle,
        payment_status: 'paid',
        payment_mode,
        transaction_ref: payment_ref,
      };
      store.subscriptions.unshift(newSub);
      if (tenant) tenant.status = 'active';

      const invCount = (store.subscriptionInvoices?.length || 0) + 1;
      invoice = {
        _id: `sinv_${Date.now()}`,
        invoice_number: `SHJ-${now.getFullYear()}-${String(invCount).padStart(4, '0')}`,
        tenant_id: String(orgId),
        subscription_id: newSub._id,
        plan_name: `${plan.name}${addon_extra_seats > 0 ? ` + ${addon_extra_seats} Seats` : ''}`,
        billing_cycle,
        subtotal,
        cgst_amount: cgst,
        sgst_amount: sgst,
        igst_amount: igst,
        total_amount: totalAmount,
        gstin_customer: tenant?.gst_number || '',
        state_code: tenant?.state_code || '27',
        sac_code: '998314',
        payment_status: 'paid',
        payment_mode,
        payment_ref,
        issued_at: now,
      };
      store.subscriptionInvoices.unshift(invoice);
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'PLAN_CHANGE',
      entityType: 'subscription',
      entityId: newSub._id,
      summary: `Activated ${plan.name} (${billing_cycle}) — Invoice ${invoice.invoice_number}`,
      newData: { plan: plan.name, total_amount: invoice.total_amount, invoice_number: invoice.invoice_number },
      ipAddress: req.ip,
    });

    await createNotification({
      orgId,
      category: 'billing',
      priority: 'high',
      title: 'Subscription Renewed & GST Invoice Ready',
      message: `${plan.name} plan activated. GST Invoice ${invoice.invoice_number} (₹${invoice.total_amount}) is ready to download.`,
      actionUrl: '/dashboard/settings/billing',
    });

    return res.json({ success: true, subscription: newSub, invoice });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.updateOrgProfile = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { company_name, legal_name, gst_number, pan, address, state_code } = req.body;

    let updated = null;
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      updated = await Tenant.findByIdAndUpdate(
        orgId,
        { company_name, legal_name, gst_number, pan, address, state_code },
        { new: true }
      ).lean();
    } else {
      const t = (store.tenants || []).find((x) => String(x._id) === String(orgId));
      if (t) {
        Object.assign(t, { company_name, legal_name, gst_number, pan, address, state_code });
        updated = t;
      }
    }

    await logAuditEvent({
      orgId,
      actor: getActor(req),
      actionType: 'UPDATE',
      entityType: 'settings',
      entityId: orgId,
      summary: 'Updated organization GSTIN & billing profile',
      newData: { company_name, gst_number, state_code },
      ipAddress: req.ip,
    });

    return res.json({ success: true, organization: updated });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// STAGE 5: IMMUTABLE AUDIT LOGS
// ============================================================================
exports.getAuditLogs = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { entityType = 'all', actionType = 'all', actorName = '', startDate = '', endDate = '' } = req.query;

    let logs = [];
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      const filter = { tenant_id: orgId };
      if (entityType !== 'all') filter.entity_type = entityType;
      if (actionType !== 'all') filter.action_type = actionType;
      if (actorName.trim()) filter.actor_name = { $regex: actorName.trim(), $options: 'i' };
      if (startDate || endDate) {
        filter.created_at = {};
        if (startDate) filter.created_at.$gte = new Date(startDate);
        if (endDate) filter.created_at.$lte = new Date(`${endDate}T23:59:59.999Z`);
      }
      logs = await AuditLog.find(filter).sort({ created_at: -1 }).limit(300).lean();
    } else {
      logs = (store.auditLogs || []).filter((l) => String(l.tenant_id) === String(orgId));
    }

    return res.json({ success: true, logs });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// STAGE 6: SMART NOTIFICATION CENTER
// ============================================================================
exports.getNotifications = async (req, res) => {
  try {
    const orgId = req.tenantId;
    let notifications = [];
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      notifications = await Notification.find({ tenant_id: orgId }).sort({ created_at: -1 }).limit(100).lean();
    } else {
      notifications = (store.notifications || []).filter((n) => String(n.tenant_id) === String(orgId));
    }
    const unreadCount = notifications.filter((n) => !n.is_read).length;
    return res.json({ success: true, notifications, unreadCount });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.markNotificationRead = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { id } = req.params;
    if (isDbReady() && mongoose.Types.ObjectId.isValid(id)) {
      await Notification.updateOne({ _id: id, tenant_id: orgId }, { is_read: true });
    } else {
      const n = (store.notifications || []).find((x) => String(x._id) === String(id));
      if (n) n.is_read = true;
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.markAllNotificationsRead = async (req, res) => {
  try {
    const orgId = req.tenantId;
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      await Notification.updateMany({ tenant_id: orgId, is_read: false }, { is_read: true });
    } else {
      (store.notifications || []).forEach((n) => {
        if (String(n.tenant_id) === String(orgId)) n.is_read = true;
      });
    }
    return res.json({ success: true });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

// ============================================================================
// STAGE 7: MAKER-CHECKER APPROVAL WORKFLOW
// ============================================================================
exports.getApprovals = async (req, res) => {
  try {
    const orgId = req.tenantId;
    let approvals = [];
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      approvals = await ApprovalRequest.find({ tenant_id: orgId }).sort({ created_at: -1 }).limit(100).lean();
    } else {
      approvals = (store.approvalRequests || []).filter((a) => String(a.tenant_id) === String(orgId));
    }
    return res.json({ success: true, approvals });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.createApprovalRequest = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { action_type, entity_type, entity_id = '', payload = {}, requested_by_name } = req.body;
    const actor = getActor(req);

    let approval = null;
    if (isDbReady() && mongoose.Types.ObjectId.isValid(orgId)) {
      approval = await ApprovalRequest.create({
        tenant_id: orgId,
        requested_by: actor.memberId && mongoose.Types.ObjectId.isValid(actor.memberId) ? actor.memberId : null,
        requested_by_name: requested_by_name || actor.name,
        action_type,
        entity_type,
        entity_id: String(entity_id),
        payload,
        status: 'pending',
      });
    } else {
      approval = {
        _id: `apr_${Date.now()}`,
        tenant_id: String(orgId),
        requested_by_name: requested_by_name || actor.name,
        action_type,
        entity_type,
        entity_id: String(entity_id),
        payload,
        status: 'pending',
        created_at: new Date(),
      };
      store.approvalRequests = store.approvalRequests || [];
      store.approvalRequests.unshift(approval);
    }

    await createNotification({
      orgId,
      category: 'approval',
      priority: 'high',
      title: 'Approval Required (Maker-Checker)',
      message: `${approval.requested_by_name} requested ${action_type} on ${entity_type}. Review & approve.`,
      actionUrl: '/dashboard/notifications',
    });

    return res.status(201).json({ success: true, approval });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.approveRequest = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { id } = req.params;
    const actor = getActor(req);
    let approval = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(id)) {
      approval = await ApprovalRequest.findOne({ _id: id, tenant_id: orgId });
      if (!approval) return res.status(404).json({ success: false, message: 'Approval request not found' });
      approval.status = 'approved';
      approval.reviewed_by_name = actor.name;
      approval.reviewed_at = new Date();
      await approval.save();

      // Execute queued sensitive action if applicable
      if (approval.action_type === 'DELETE_INVOICE' && mongoose.Types.ObjectId.isValid(approval.entity_id)) {
        await Order.deleteOne({ _id: approval.entity_id, tenant_id: orgId });
      }
    } else {
      approval = (store.approvalRequests || []).find((a) => String(a._id) === String(id));
      if (!approval) return res.status(404).json({ success: false, message: 'Approval request not found' });
      approval.status = 'approved';
      approval.reviewed_by_name = actor.name;
      approval.reviewed_at = new Date();
    }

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

    return res.json({ success: true, approval });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};

exports.rejectRequest = async (req, res) => {
  try {
    const orgId = req.tenantId;
    const { id } = req.params;
    const actor = getActor(req);
    let approval = null;

    if (isDbReady() && mongoose.Types.ObjectId.isValid(id)) {
      approval = await ApprovalRequest.findOneAndUpdate(
        { _id: id, tenant_id: orgId },
        { status: 'rejected', reviewed_by_name: actor.name, reviewed_at: new Date() },
        { new: true }
      );
    } else {
      approval = (store.approvalRequests || []).find((a) => String(a._id) === String(id));
      if (approval) {
        approval.status = 'rejected';
        approval.reviewed_by_name = actor.name;
        approval.reviewed_at = new Date();
      }
    }

    if (!approval) return res.status(404).json({ success: false, message: 'Approval request not found' });

    await logAuditEvent({
      orgId,
      actor,
      actionType: 'APPROVAL',
      entityType: 'settings',
      entityId: approval.entity_id,
      summary: `Rejected ${approval.action_type} requested by ${approval.requested_by_name}`,
      ipAddress: req.ip,
    });

    return res.json({ success: true, approval });
  } catch (err) {
    return res.status(500).json({ success: false, message: err.message });
  }
};
