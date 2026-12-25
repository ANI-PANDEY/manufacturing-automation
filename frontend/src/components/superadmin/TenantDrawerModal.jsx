import React, { useState, useEffect } from 'react';
import {
  X,
  Building2,
  CreditCard,
  History,
  ShieldAlert,
  CheckCircle2,
  Eye,
  Calendar,
  Save,
  UserPlus,
  KeyRound,
  Trash2,
  Edit3,
} from 'lucide-react';
import { superAdminService } from '../../services/api';
import { supabaseSuperAdminService } from '../../services/supabaseSuperAdminService';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { useAuth } from '../../context/AuthContext';

const TenantDrawerModal = ({
  isOpen,
  onClose,
  mode = 'create', // 'create' | 'manage'
  tenant = null,
  plans = [],
  onSuccess,
  onViewClient,
  onImpersonate,
}) => {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState('renewal');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [logs, setLogs] = useState([]);
  const [logsLoading, setLogsLoading] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);

  // Create Tenant Form
  const [createForm, setCreateForm] = useState({
    company_name: '',
    owner_name: '',
    email: '',
    phone: '',
    gst_number: '',
    city_state: '',
    password: '',
    plan_id: plans[0]?._id || '',
    status: 'trial',
    duration_days: 14,
    amount_paid: 0,
    payment_mode: 'UPI',
    transaction_ref: '',
  });

  // Renewal / Plan Update Form
  const [renewalForm, setRenewalForm] = useState({
    plan_id: '',
    amount_paid: '',
    payment_mode: 'UPI',
    transaction_ref: '',
    extend_days: 30,
    custom_date: '',
    notes: '',
  });

  // Edit Client Details Form
  const [editForm, setEditForm] = useState({
    company_name: '',
    owner_name: '',
    email: '',
    phone: '',
    gst_number: '',
    city_state: '',
    address: '',
  });

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setNotice('');
    setConfirmDelete(false);
    if (mode === 'create') {
      setCreateForm((prev) => ({
        ...prev,
        plan_id: prev.plan_id || plans[0]?._id || '',
      }));
    } else if (tenant) {
      setActiveTab('renewal');
      setEditForm({
        company_name: tenant.company_name || '',
        owner_name: tenant.owner_name || '',
        email: tenant.email || '',
        phone: tenant.phone || '',
        gst_number: tenant.gst_number || '',
        city_state: tenant.city_state || '',
        address: tenant.address || '',
      });
      setRenewalForm({
        plan_id: tenant.plan?._id || plans[0]?._id || '',
        amount_paid: tenant.plan?.price || '',
        payment_mode: 'UPI',
        transaction_ref: '',
        extend_days: 30,
        custom_date: '',
        notes: '',
      });
      fetchLogs(tenant._id);
    }
  }, [isOpen, mode, tenant, plans]);

  const fetchLogs = async (tenantId) => {
    setLogsLoading(true);
    try {
      if (isSupabaseConfigured) {
        const data = await supabaseSuperAdminService.fetchTenantLogs(tenantId);
        setLogs(data || []);
      } else {
        const res = await superAdminService.getTenantLogs(tenantId);
        if (res.data?.success) {
          setLogs(res.data.logs || []);
        }
      }
    } catch (err) {
      console.error('Error fetching tenant logs:', err);
    } finally {
      setLogsLoading(false);
    }
  };

  if (!isOpen) return null;

  const handleCreateSubmit = async (e) => {
    e.preventDefault();
    setError('');
    setLoading(true);
    try {
      const res = await superAdminService.createTenant(createForm);
      if (res.data?.success) {
        onSuccess && onSuccess();
        onClose();
      } else {
        setError(res.data?.message || 'Failed to onboard manufacturer.');
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Server error');
    } finally {
      setLoading(false);
    }
  };

  const handleRenewalSubmit = async (e) => {
    e.preventDefault();
    if (!tenant) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      const payload = {
        plan_id: renewalForm.plan_id,
        amount_paid: Number(renewalForm.amount_paid) || 0,
        payment_mode: renewalForm.payment_mode,
        transaction_ref: renewalForm.transaction_ref,
        notes: renewalForm.notes,
      };
      if (renewalForm.custom_date) {
        payload.renewal_date = renewalForm.custom_date;
      } else {
        payload.extend_days = Number(renewalForm.extend_days) || 30;
      }

      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.updateTenantPlanAndRenewal(tenant._id || tenant.id, payload, user?.id);
        onSuccess && onSuccess();
        onClose();
      } else {
        const res = await superAdminService.updateTenantPlan(tenant._id, payload);
        if (res.data?.success) {
          onSuccess && onSuccess();
          onClose();
        } else {
          setError(res.data?.message || 'Failed to update plan.');
        }
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Server error');
    } finally {
      setLoading(false);
    }
  };

  const handleToggleSuspend = async () => {
    if (!tenant) return;
    setLoading(true);
    setError('');
    setNotice('');
    try {
      const nextStatus = tenant.status === 'suspended' ? 'active' : 'suspended';
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.updateTenantStatus(tenant._id || tenant.id, nextStatus, user?.id);
        onSuccess && onSuccess();
        onClose();
      } else {
        const res = await superAdminService.updateTenantStatus(tenant._id, nextStatus);
        if (res.data?.success) {
          onSuccess && onSuccess();
          onClose();
        }
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleSendPasswordReset = async () => {
    if (!tenant?.email) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.sendPasswordReset(tenant.email);
        setNotice(`Password reset link sent to ${tenant.email}`);
      } else {
        setNotice(`Password reset link queued for ${tenant.email} (connect Supabase Auth to dispatch email).`);
      }
    } catch (err) {
      setError(err.message || 'Failed to dispatch reset email');
    } finally {
      setLoading(false);
    }
  };

  const handleEditDetailsSubmit = async (e) => {
    e.preventDefault();
    if (!tenant) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.updateTenantDetails(tenant._id || tenant.id, editForm, user?.id);
        setNotice('Client details updated successfully!');
        onSuccess && onSuccess();
      } else {
        const res = await superAdminService.updateTenant(tenant._id, editForm);
        if (res.data?.success) {
          setNotice('Client details updated successfully!');
          onSuccess && onSuccess();
        } else {
          setError(res.data?.message || 'Failed to update client details.');
        }
      }
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to update client details.');
    } finally {
      setLoading(false);
    }
  };

  const handleDeleteTenant = async () => {
    if (!tenant) return;
    setError('');
    setNotice('');
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.deleteTenant(tenant._id || tenant.id, user?.id);
      } else {
        const res = await superAdminService.deleteTenant(tenant._id);
        if (!res.data?.success) {
          throw new Error(res.data?.message || 'Failed to remove manufacturer.');
        }
      }
      setConfirmDelete(false);
      onSuccess && onSuccess();
      onClose();
    } catch (err) {
      setError(err.response?.data?.message || err.message || 'Failed to remove manufacturer.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-slate-950/75 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-xl bg-white dark:bg-slate-900 h-full shadow-2xl border-l border-slate-200 dark:border-slate-800 flex flex-col">
        {/* Drawer Header */}
        <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              {mode === 'create' ? <UserPlus className="w-5 h-5" /> : <Building2 className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {mode === 'create' ? 'Onboard New Manufacturer' : tenant?.company_name}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {mode === 'create'
                  ? 'Create tenant workspace, admin login & assign initial plan'
                  : `${tenant?.owner_name || ''} • ${tenant?.email || ''}`}
              </p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 rounded-xl bg-slate-200/70 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white transition cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 space-y-5 custom-scrollbar">
          {error && (
            <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-600 dark:text-rose-400 text-xs font-bold">
              {error}
            </div>
          )}
          {notice && (
            <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-600 dark:text-emerald-400 text-xs font-bold">
              {notice}
            </div>
          )}

          {mode === 'create' ? (
            <form onSubmit={handleCreateSubmit} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Company Name *</label>
                  <input
                    required
                    value={createForm.company_name}
                    onChange={(e) => setCreateForm({ ...createForm, company_name: e.target.value })}
                    placeholder="e.g. Apex Forgings Pvt Ltd"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Owner Name *</label>
                  <input
                    required
                    value={createForm.owner_name}
                    onChange={(e) => setCreateForm({ ...createForm, owner_name: e.target.value })}
                    placeholder="e.g. Vikram Mehta"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Admin Email *</label>
                  <input
                    type="email"
                    required
                    value={createForm.email}
                    onChange={(e) => setCreateForm({ ...createForm, email: e.target.value })}
                    placeholder="owner@company.com"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Phone *</label>
                  <input
                    required
                    value={createForm.phone}
                    onChange={(e) => setCreateForm({ ...createForm, phone: e.target.value })}
                    placeholder="+91 98201 12345"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">GST Number</label>
                  <input
                    value={createForm.gst_number}
                    onChange={(e) => setCreateForm({ ...createForm, gst_number: e.target.value })}
                    placeholder="27AAACA1234A1Z5"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">City / State</label>
                  <input
                    value={createForm.city_state}
                    onChange={(e) => setCreateForm({ ...createForm, city_state: e.target.value })}
                    placeholder="Pune, Maharashtra"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-bold text-slate-500 mb-1">Initial Login Password *</label>
                <input
                  type="text"
                  required
                  value={createForm.password}
                  onChange={(e) => setCreateForm({ ...createForm, password: e.target.value })}
                  placeholder="Set initial password for tenant_admin"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Assign Plan</label>
                  <select
                    value={createForm.plan_id}
                    onChange={(e) => setCreateForm({ ...createForm, plan_id: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    {plans.map((p) => (
                      <option key={p._id} value={p._id}>
                        {p.name} (₹{p.price})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Initial Status</label>
                  <select
                    value={createForm.status}
                    onChange={(e) => setCreateForm({ ...createForm, status: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value="trial">Trial (Free)</option>
                    <option value="active">Active (Paid)</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Duration (Days)</label>
                  <select
                    value={createForm.duration_days}
                    onChange={(e) => setCreateForm({ ...createForm, duration_days: Number(e.target.value) })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  >
                    <option value={14}>14 Days (Trial)</option>
                    <option value={30}>30 Days (1 Month)</option>
                    <option value={90}>90 Days (Quarter)</option>
                    <option value={365}>365 Days (1 Year)</option>
                  </select>
                </div>
              </div>

              {createForm.status === 'active' && (
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/20">
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Amount Paid (₹)</label>
                    <input
                      type="number"
                      value={createForm.amount_paid}
                      onChange={(e) => setCreateForm({ ...createForm, amount_paid: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Payment Mode</label>
                    <select
                      value={createForm.payment_mode}
                      onChange={(e) => setCreateForm({ ...createForm, payment_mode: e.target.value })}
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    >
                      <option value="UPI">UPI</option>
                      <option value="Bank Transfer">Bank Transfer</option>
                      <option value="Cash">Cash</option>
                      <option value="Card">Card</option>
                      <option value="Other">Other</option>
                    </select>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Txn Reference</label>
                    <input
                      value={createForm.transaction_ref}
                      onChange={(e) => setCreateForm({ ...createForm, transaction_ref: e.target.value })}
                      placeholder="UTR / UPI Ref"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800 text-xs"
                    />
                  </div>
                </div>
              )}

              <button
                type="submit"
                disabled={loading}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-black text-xs shadow-lg transition cursor-pointer"
              >
                {loading ? 'Creating Manufacturer Workspace...' : 'Onboard Manufacturer & Create Admin'}
              </button>
            </form>
          ) : (
            <>
              {/* Manage Mode Quick Actions Bar */}
              <div className="flex flex-wrap items-center gap-2">
                <button
                  onClick={() => (onViewClient ? onViewClient(tenant) : onImpersonate && onImpersonate(tenant))}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 border border-sky-500/30 text-xs font-bold transition cursor-pointer"
                >
                  <Eye className="w-3.5 h-3.5" />
                  <span>View Client</span>
                </button>

                <button
                  onClick={handleToggleSuspend}
                  disabled={loading}
                  className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    tenant?.status === 'suspended'
                      ? 'bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                      : 'bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border-rose-500/30'
                  }`}
                >
                  {tenant?.status === 'suspended' ? (
                    <>
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      <span>Activate Account</span>
                    </>
                  ) : (
                    <>
                      <ShieldAlert className="w-3.5 h-3.5" />
                      <span>Suspend Account</span>
                    </>
                  )}
                </button>

                <button
                  onClick={handleSendPasswordReset}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-400 border border-amber-500/30 text-xs font-bold transition cursor-pointer"
                >
                  <KeyRound className="w-3.5 h-3.5" />
                  <span>Send Password Reset Link</span>
                </button>

                <button
                  onClick={() => setConfirmDelete((prev) => !prev)}
                  disabled={loading}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-rose-600/10 hover:bg-rose-600/20 text-rose-600 dark:text-rose-400 border border-rose-500/40 text-xs font-bold transition cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>Remove User</span>
                </button>
              </div>

              {confirmDelete && (
                <div className="p-3.5 rounded-xl bg-rose-50 dark:bg-rose-950/30 border border-rose-300 dark:border-rose-500/40 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div>
                    <p className="text-xs font-black text-rose-700 dark:text-rose-300">
                      Permanently remove {tenant?.company_name}?
                    </p>
                    <p className="text-[11px] text-rose-600/80 dark:text-rose-400/80">
                      This will delete this manufacturer, its users, and subscription records.
                    </p>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => setConfirmDelete(false)}
                      disabled={loading}
                      className="px-3 py-1.5 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      onClick={handleDeleteTenant}
                      disabled={loading}
                      className="px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-xs font-black cursor-pointer"
                    >
                      {loading ? 'Removing...' : 'Confirm Remove'}
                    </button>
                  </div>
                </div>
              )}

              {/* Drawer Tabs */}
              <div className="flex flex-wrap border-b border-slate-200 dark:border-slate-800 gap-4 text-xs font-bold">
                <button
                  onClick={() => setActiveTab('renewal')}
                  className={`pb-2.5 border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    activeTab === 'renewal'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <CreditCard className="w-3.5 h-3.5" />
                  <span>Update Plan / Record Renewal</span>
                </button>
                <button
                  onClick={() => setActiveTab('details')}
                  className={`pb-2.5 border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    activeTab === 'details'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <Edit3 className="w-3.5 h-3.5" />
                  <span>Edit Client Details</span>
                </button>
                <button
                  onClick={() => setActiveTab('history')}
                  className={`pb-2.5 border-b-2 transition cursor-pointer flex items-center gap-1.5 ${
                    activeTab === 'history'
                      ? 'border-indigo-500 text-indigo-600 dark:text-indigo-400'
                      : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                  }`}
                >
                  <History className="w-3.5 h-3.5" />
                  <span>Audit History ({logs.length})</span>
                </button>
              </div>

              {activeTab === 'details' ? (
                <form onSubmit={handleEditDetailsSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Company Name *</label>
                      <input
                        required
                        value={editForm.company_name}
                        onChange={(e) => setEditForm({ ...editForm, company_name: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Owner Name *</label>
                      <input
                        required
                        value={editForm.owner_name}
                        onChange={(e) => setEditForm({ ...editForm, owner_name: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Email / Login ID *</label>
                      <input
                        type="email"
                        required
                        value={editForm.email}
                        onChange={(e) => setEditForm({ ...editForm, email: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Phone *</label>
                      <input
                        required
                        value={editForm.phone}
                        onChange={(e) => setEditForm({ ...editForm, phone: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">City &amp; State</label>
                      <input
                        value={editForm.city_state}
                        onChange={(e) => setEditForm({ ...editForm, city_state: e.target.value })}
                        placeholder="e.g. Kochi, Kerala"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">GST Number</label>
                      <input
                        value={editForm.gst_number}
                        onChange={(e) => setEditForm({ ...editForm, gst_number: e.target.value })}
                        placeholder="e.g. 32AAACA1234A1Z5"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs uppercase"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Full Factory / Office Address</label>
                    <textarea
                      rows={2}
                      value={editForm.address}
                      onChange={(e) => setEditForm({ ...editForm, address: e.target.value })}
                      placeholder="Plot No, Industrial Area, City, State, PIN Code"
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs resize-none"
                    />
                  </div>
                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white font-black text-xs shadow-lg transition cursor-pointer flex items-center justify-center gap-2"
                  >
                    <Save className="w-4 h-4" />
                    <span>{loading ? 'Saving...' : 'Save Updated Client Details'}</span>
                  </button>
                </form>
              ) : activeTab === 'renewal' ? (
                <form onSubmit={handleRenewalSubmit} className="space-y-4">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Subscription Plan</label>
                      <select
                        value={renewalForm.plan_id}
                        onChange={(e) => {
                          const p = plans.find((x) => x._id === e.target.value);
                          setRenewalForm({
                            ...renewalForm,
                            plan_id: e.target.value,
                            amount_paid: p ? p.price : renewalForm.amount_paid,
                          });
                        }}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        {plans.map((p) => (
                          <option key={p._id} value={p._id}>
                            {p.name} (₹{p.price}/{p.billing_cycle})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Amount Paid (₹)</label>
                      <input
                        type="number"
                        required
                        value={renewalForm.amount_paid}
                        onChange={(e) => setRenewalForm({ ...renewalForm, amount_paid: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1.5">
                      Extend Renewal Date (Quick Presets)
                    </label>
                    <div className="grid grid-cols-3 gap-2 mb-2.5">
                      {[
                        { label: '+30 Days', days: 30 },
                        { label: '+90 Days', days: 90 },
                        { label: '+365 Days', days: 365 },
                      ].map((opt) => (
                        <button
                          type="button"
                          key={opt.days}
                          onClick={() => setRenewalForm({ ...renewalForm, extend_days: opt.days, custom_date: '' })}
                          className={`py-2 rounded-xl text-xs font-bold border transition cursor-pointer ${
                            !renewalForm.custom_date && renewalForm.extend_days === opt.days
                              ? 'bg-indigo-600 text-white border-indigo-600'
                              : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                    <div className="flex items-center gap-2">
                      <Calendar className="w-4 h-4 text-slate-400 shrink-0" />
                      <input
                        type="date"
                        value={renewalForm.custom_date}
                        onChange={(e) => setRenewalForm({ ...renewalForm, custom_date: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <p className="text-[10px] text-slate-400 mt-1">
                      Leave custom date empty to use quick preset extension.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Payment Mode</label>
                      <select
                        value={renewalForm.payment_mode}
                        onChange={(e) => setRenewalForm({ ...renewalForm, payment_mode: e.target.value })}
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      >
                        <option value="UPI">UPI</option>
                        <option value="Bank Transfer">Bank Transfer</option>
                        <option value="Cash">Cash</option>
                        <option value="Card">Card</option>
                        <option value="Other">Other</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">Transaction Ref #</label>
                      <input
                        value={renewalForm.transaction_ref}
                        onChange={(e) => setRenewalForm({ ...renewalForm, transaction_ref: e.target.value })}
                        placeholder="UPI / NEFT Ref"
                        className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="block text-[11px] font-bold text-slate-500 mb-1">Notes</label>
                    <textarea
                      rows={2}
                      value={renewalForm.notes}
                      onChange={(e) => setRenewalForm({ ...renewalForm, notes: e.target.value })}
                      placeholder="Renewal payment remarks..."
                      className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="w-full py-3 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-black text-xs shadow-lg flex items-center justify-center gap-2 transition cursor-pointer"
                  >
                    <Save className="w-4 h-4" />
                    <span>{loading ? 'Saving Renewal...' : 'Save Plan & Record Renewal'}</span>
                  </button>
                </form>
              ) : (
                <div className="space-y-3">
                  {logsLoading ? (
                    <p className="text-xs text-slate-400">Loading audit history...</p>
                  ) : logs.length === 0 ? (
                    <p className="text-xs text-slate-400">No audit logs recorded yet for this client.</p>
                  ) : (
                    logs.map((log) => (
                      <div
                        key={log._id || log.id}
                        className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200 dark:border-slate-800 space-y-1"
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded bg-indigo-500/15 text-indigo-600 dark:text-indigo-400">
                            {log.action}
                          </span>
                          <span className="text-[10px] text-slate-400 font-mono">
                            {new Date(log.timestamp || log.created_at).toLocaleString('en-IN')}
                          </span>
                        </div>
                        <p className="text-[11px] text-slate-600 dark:text-slate-300 font-mono break-all">
                          {JSON.stringify(log.details)}
                        </p>
                      </div>
                    ))
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default TenantDrawerModal;
