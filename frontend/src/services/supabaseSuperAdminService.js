import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';

const computeDaysRemaining = (renewalDate) => {
  if (!renewalDate) return null;
  return Math.ceil((new Date(renewalDate).getTime() - Date.now()) / 86400000);
};

export const supabaseSuperAdminService = {
  isEnabled: () => isSupabaseConfigured,

  async fetchOverview() {
    if (!supabase) throw new Error('Supabase is not configured');

    const [tenantsRes, profilesRes, subsRes, plansRes] = await Promise.all([
      supabase.from('tenants').select('*').order('created_at', { ascending: false }),
      supabase.from('profiles').select('*').order('created_at', { ascending: false }),
      supabase.from('subscriptions').select('*').order('renewal_date', { ascending: false }),
      supabase.from('plans').select('*').order('price', { ascending: true }),
    ]);

    if (tenantsRes.error) throw tenantsRes.error;
    if (profilesRes.error) throw profilesRes.error;
    if (subsRes.error) throw subsRes.error;
    if (plansRes.error) throw plansRes.error;

    const tenants = tenantsRes.data || [];
    const profiles = profilesRes.data || [];
    const subs = subsRes.data || [];
    const plans = plansRes.data || [];

    const planMap = new Map(plans.map((p) => [p.id, p]));

    const enrichedTenants = tenants.map((t) => {
      const tenantSubs = subs.filter((s) => s.tenant_id === t.id);
      const latestSub = tenantSubs[0] || null;
      const plan = latestSub ? planMap.get(latestSub.plan_id) || null : null;
      const primaryProfile =
        profiles.find((p) => p.tenant_id === t.id && p.role === 'tenant_admin') ||
        profiles.find((p) => p.tenant_id === t.id) ||
        null;

      return {
        ...t,
        _id: t.id,
        profile: primaryProfile,
        login_identifier: primaryProfile?.login_identifier || t.email,
        auth_provider: primaryProfile?.auth_provider || 'email',
        email_confirmed_at: primaryProfile?.email_confirmed_at || null,
        last_sign_in_at: primaryProfile?.last_sign_in_at || null,
        latestSubscription: latestSub ? { ...latestSub, plan } : null,
        plan,
        daysRemaining: computeDaysRemaining(latestSub?.renewal_date),
      };
    });

    const totalTenants = enrichedTenants.length;
    const activePaidClients = enrichedTenants.filter(
      (t) => t.status === 'active' || t.status === 'expiring_soon'
    ).length;
    const trialClients = enrichedTenants.filter((t) => t.status === 'trial').length;
    const expiringSoonCount = enrichedTenants.filter(
      (t) => t.daysRemaining !== null && t.daysRemaining >= 0 && t.daysRemaining <= 7 && t.status !== 'suspended'
    ).length;
    const expiredCount = enrichedTenants.filter((t) => t.status === 'expired').length;
    const suspendedCount = enrichedTenants.filter((t) => t.status === 'suspended').length;
    const totalRevenue = subs.reduce((sum, s) => sum + (Number(s.amount_paid) || 0), 0);

    const mrr = enrichedTenants
      .filter((t) => (t.status === 'active' || t.status === 'expiring_soon') && t.plan)
      .reduce((sum, t) => {
        const price = Number(t.plan.price) || 0;
        if (t.plan.billing_cycle === 'yearly') return sum + Math.round(price / 12);
        if (t.plan.billing_cycle === 'quarterly') return sum + Math.round(price / 3);
        return sum + price;
      }, 0);

    return {
      kpis: {
        totalTenants,
        totalUsers: profiles.length,
        activePaidClients,
        trialClients,
        totalRevenue,
        mrr,
        expiringSoonCount,
        expiredCount,
        suspendedCount,
      },
      tenants: enrichedTenants,
      profiles,
      plans,
    };
  },

  subscribeToRealtime(onChange) {
    if (!supabase) return () => {};
    const channel = supabase
      .channel('super-admin-live-sync')
      .on('postgres_changes', { event: '*', schema: 'public', table: 'profiles' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'tenants' }, onChange)
      .on('postgres_changes', { event: '*', schema: 'public', table: 'subscriptions' }, onChange)
      .subscribe();

    return () => {
      supabase.removeChannel(channel);
    };
  },

  async updateTenantPlanAndRenewal(tenantId, payload, adminId) {
    if (!supabase) throw new Error('Supabase not configured');
    const now = new Date();
    let newRenewalDate = payload.renewal_date ? new Date(payload.renewal_date) : null;
    if (!newRenewalDate) {
      newRenewalDate = new Date(now.getTime() + (Number(payload.extend_days) || 30) * 86400000);
    }

    const { error: subErr } = await supabase.from('subscriptions').insert({
      tenant_id: tenantId,
      plan_id: payload.plan_id,
      amount_paid: Number(payload.amount_paid) || 0,
      start_date: now.toISOString(),
      renewal_date: newRenewalDate.toISOString(),
      payment_status: 'paid',
      payment_mode: payload.payment_mode || 'UPI',
      notes: payload.notes || '',
    });
    if (subErr) throw subErr;

    const daysLeft = computeDaysRemaining(newRenewalDate);
    const nextStatus = daysLeft !== null && daysLeft <= 7 && daysLeft >= 0 ? 'expiring_soon' : 'active';
    const { error: tenErr } = await supabase.from('tenants').update({ status: nextStatus }).eq('id', tenantId);
    if (tenErr) throw tenErr;

    await supabase.from('admin_audit_logs').insert({
      admin_id: adminId || null,
      tenant_id: tenantId,
      action: 'RENEWAL_EXTENDED',
      details: { ...payload, renewal_date: newRenewalDate.toISOString() },
    });
  },

  async updateTenantDetails(tenantId, payload, adminId) {
    if (!supabase) throw new Error('Supabase not configured');
    const { error } = await supabase
      .from('tenants')
      .update({
        company_name: payload.company_name,
        owner_name: payload.owner_name,
        email: payload.email,
        phone: payload.phone,
        gst_number: payload.gst_number || '',
        city_state: payload.city_state || '',
      })
      .eq('id', tenantId);
    if (error) throw error;

    await supabase.from('admin_audit_logs').insert({
      admin_id: adminId || null,
      tenant_id: tenantId,
      action: 'TENANT_UPDATED',
      details: payload,
    });
  },

  async updateTenantStatus(tenantId, status, adminId) {
    if (!supabase) throw new Error('Supabase not configured');
    const { error } = await supabase.from('tenants').update({ status }).eq('id', tenantId);
    if (error) throw error;

    await supabase.from('admin_audit_logs').insert({
      admin_id: adminId || null,
      tenant_id: tenantId,
      action: 'STATUS_CHANGED',
      details: { to: status },
    });
  },

  async deleteTenant(tenantId, adminId) {
    if (!supabase) throw new Error('Supabase not configured');
    await supabase.from('profiles').delete().eq('tenant_id', tenantId).neq('role', 'super_admin');
    await supabase.from('subscriptions').delete().eq('tenant_id', tenantId);
    const { error } = await supabase.from('tenants').delete().eq('id', tenantId);
    if (error) throw error;

    await supabase.from('admin_audit_logs').insert({
      admin_id: adminId || null,
      tenant_id: null,
      action: 'TENANT_DELETED',
      details: { deleted_tenant_id: tenantId },
    });
  },

  async sendPasswordReset(email) {
    if (!supabase) throw new Error('Supabase not configured');
    const { error } = await supabase.auth.resetPasswordForEmail(email, {
      redirectTo: `${window.location.origin}/login`,
    });
    if (error) throw error;
  },

  async logImpersonation(adminId, tenant) {
    if (!supabase) return;
    await supabase.from('admin_audit_logs').insert({
      admin_id: adminId || null,
      tenant_id: tenant.id || tenant._id,
      action: 'IMPERSONATED',
      details: { company_name: tenant.company_name },
    });
  },

  async fetchTenantLogs(tenantId) {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('*')
      .eq('tenant_id', tenantId)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) throw error;
    return data || [];
  },

  async fetchAllLogs() {
    if (!supabase) return [];
    const { data, error } = await supabase
      .from('admin_audit_logs')
      .select('*, tenant:tenants(company_name, owner_name)')
      .order('created_at', { ascending: false })
      .limit(200);
    if (error) throw error;
    return data || [];
  },

  async fetchPlans() {
    if (!supabase) return [];
    const { data, error } = await supabase.from('plans').select('*').order('price', { ascending: true });
    if (error) throw error;
    return data || [];
  },

  async createPlan(planPayload) {
    if (!supabase) throw new Error('Supabase not configured');
    const { data, error } = await supabase.from('plans').insert(planPayload).select().single();
    if (error) throw error;
    return data;
  },

  async runRenewalCheck() {
    if (!supabase) return 0;
    const { data, error } = await supabase.rpc('evaluate_subscription_renewals');
    if (error) throw error;
    return data || 0;
  },
};
