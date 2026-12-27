import React, { useState, useEffect } from 'react';
import {
  Users,
  Shield,
  KeyRound,
  UserX,
  Edit3,
  CheckCircle2,
  X,
  Save,
  Eye,
  EyeOff,
  UserPlus,
  RotateCcw,
} from 'lucide-react';
import { orgService } from '../../services/api';
import { useToast } from '../../components/ToastProvider';
import { PermissionGate, usePermissions } from '../../hooks/usePermissions';

const PERM_LABELS = [
  { key: 'can_create_bill', label: 'Create Dispatch Bills' },
  { key: 'can_edit_bill', label: 'Edit Dispatch Bills' },
  { key: 'can_delete_bill', label: 'Delete Dispatch Bills' },
  { key: 'can_receive_payment', label: 'Receive Payments & Party Ledger' },
  { key: 'can_edit_stock', label: 'Inventory & Warehouse Stock' },
  { key: 'can_manage_shipments', label: 'Purchase Shipments & Damaged' },
  { key: 'can_view_reports', label: 'View Parties & Financial Reports' },
  { key: 'can_manage_staff', label: 'Manage Team & Staff' },
  { key: 'can_manage_billing', label: 'Manage Plan & Billing' },
];

const ROLE_PRESETS = {
  admin: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: true,
    can_receive_payment: true,
    can_edit_stock: true,
    can_manage_shipments: true,
    can_view_reports: true,
    can_manage_staff: true,
    can_manage_billing: true,
  },
  manager: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: false,
    can_receive_payment: true,
    can_edit_stock: true,
    can_manage_shipments: true,
    can_view_reports: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  cashier: {
    can_create_bill: false,
    can_edit_bill: false,
    can_delete_bill: false,
    can_receive_payment: true,
    can_edit_stock: false,
    can_manage_shipments: false,
    can_view_reports: true,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  dispatcher: {
    can_create_bill: true,
    can_edit_bill: true,
    can_delete_bill: false,
    can_receive_payment: false,
    can_edit_stock: false,
    can_manage_shipments: true,
    can_view_reports: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  warehouse: {
    can_create_bill: false,
    can_edit_bill: false,
    can_delete_bill: false,
    can_receive_payment: false,
    can_edit_stock: true,
    can_manage_shipments: true,
    can_view_reports: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
  staff: {
    can_create_bill: true,
    can_edit_bill: false,
    can_delete_bill: false,
    can_receive_payment: false,
    can_edit_stock: true,
    can_manage_shipments: false,
    can_view_reports: false,
    can_manage_staff: false,
    can_manage_billing: false,
  },
};

const TeamSettingsPage = ({ onOpenPinModal }) => {
  const { showToast } = useToast();
  const { activeStaff, switchToStaff, hasPermission } = usePermissions();
  const [members, setMembers] = useState([]);
  const [seatLimit, setSeatLimit] = useState(5);
  const [seatsUsed, setSeatsUsed] = useState(1);
  const [loading, setLoading] = useState(true);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingMember, setEditingMember] = useState(null);
  const [saving, setSaving] = useState(false);
  const [modalError, setModalError] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [form, setForm] = useState({
    full_name: '',
    email: '',
    phone: '',
    password: '',
    role: 'staff',
    designation: '',
    quick_pin: '',
    custom_permissions: { ...ROLE_PRESETS.staff },
  });

  const fetchMembers = async () => {
    setLoading(true);
    try {
      const res = await orgService.getMembers();
      if (res.data?.success) {
        setMembers(res.data.members || []);
        setSeatLimit(res.data.seatLimit || 5);
        setSeatsUsed(res.data.seatsUsed || 1);
      }
    } catch (err) {
      showToast('Failed to load team members', 'error');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchMembers();
  }, []);

  const openAddModal = () => {
    setEditingMember(null);
    setModalError('');
    setShowPassword(false);
    setForm({
      full_name: '',
      email: '',
      phone: '',
      password: '',
      role: 'staff',
      designation: '',
      quick_pin: '',
      custom_permissions: { ...ROLE_PRESETS.staff },
    });
    setModalOpen(true);
  };

  const openEditModal = (m) => {
    setEditingMember(m);
    setModalError('');
    setForm({
      full_name: m.full_name,
      email: m.email || '',
      phone: m.phone || '',
      password: '',
      role: m.role,
      designation: m.designation || '',
      quick_pin: '',
      custom_permissions: { ...ROLE_PRESETS.staff, ...(m.custom_permissions || {}) },
    });
    setModalOpen(true);
  };

  const handleRoleChange = (newRole) => {
    setForm((prev) => ({
      ...prev,
      role: newRole,
      custom_permissions: { ...(ROLE_PRESETS[newRole] || ROLE_PRESETS.staff) },
    }));
  };

  const handleSaveMember = async (e) => {
    e.preventDefault();
    setModalError('');
    setSaving(true);
    try {
      if (editingMember) {
        const payload = {
          full_name: form.full_name,
          phone: form.phone,
          role: form.role,
          designation: form.designation,
          custom_permissions: form.custom_permissions,
          ...(form.quick_pin ? { quick_pin: form.quick_pin } : {}),
        };
        const res = await orgService.updateMember(editingMember._id, payload);
        if (res.data?.success) {
          showToast('Staff permissions updated', 'success');
          setModalOpen(false);
          fetchMembers();
        }
      } else {
        const res = await orgService.addMember(form);
        if (res.data?.success) {
          showToast(`Staff account created! ${res.data.member?.email ? `Login: ${res.data.member.email}` : ''}`, 'success');
          setModalOpen(false);
          fetchMembers();
        }
      }
    } catch (err) {
      const msg = err.response?.data?.message || err.message || 'Error saving staff member';
      setModalError(msg);
      showToast(msg, 'error');
    } finally {
      setSaving(false);
    }
  };

  const handleToggleActive = async (m) => {
    try {
      await orgService.updateMember(m._id, { is_active: !m.is_active });
      showToast(`${m.full_name} ${!m.is_active ? 'activated' : 'deactivated'}`, 'info');
      fetchMembers();
    } catch (err) {
      showToast('Failed to update status', 'error');
    }
  };

  const handleRevoke = async (m) => {
    try {
      await orgService.revokeMember(m._id);
      showToast(`Access revoked for ${m.full_name}`, 'info');
      fetchMembers();
    } catch (err) {
      showToast('Failed to revoke access', 'error');
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Users className="w-6 h-6 text-indigo-500" />
            <span>Team & Staff Access Control</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Manage factory staff seats, granular RBAC permissions, and 4-digit Quick Switch PINs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {onOpenPinModal && (
            <button
              type="button"
              onClick={onOpenPinModal}
              className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-600 dark:text-amber-300 border border-amber-500/30 text-xs font-bold transition cursor-pointer"
            >
              <KeyRound className="w-4 h-4" />
              <span>Quick Switch PIN</span>
            </button>
          )}

          <PermissionGate permission="can_manage_staff">
            <button
              type="button"
              onClick={openAddModal}
              disabled={seatsUsed >= seatLimit}
              title={
                seatsUsed >= seatLimit
                  ? `Seat limit reached (${seatsUsed}/${seatLimit}). Activate or upgrade your plan in Billing & Plans.`
                  : 'Add a new staff member'
              }
              className="inline-flex items-center gap-1.5 justify-center px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black shadow-lg shadow-indigo-600/25 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
            >
              <UserPlus className="w-4 h-4" />
              <span>{seatsUsed >= seatLimit ? `Seat Limit Reached (${seatsUsed}/${seatLimit})` : 'Add Staff Member'}</span>
            </button>
          </PermissionGate>
        </div>
      </div>

      {/* Staff PIN Shift Notice */}
      {activeStaff && (
        <div className="bg-amber-500/10 border border-amber-500/30 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <p className="text-xs font-black text-amber-700 dark:text-amber-300">
              Currently in Staff Shift View: {activeStaff.full_name} ({String(activeStaff.role || 'STAFF').toUpperCase()})
            </p>
            <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
              Staff accounts only see permitted modules. Switch back to Owner to add or edit staff members.
            </p>
          </div>
          <button
            type="button"
            onClick={() => {
              switchToStaff(null);
              showToast('Switched back to Organization Owner session', 'info');
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-slate-900 text-white text-xs font-bold cursor-pointer shrink-0"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Switch Back to Owner</span>
          </button>
        </div>
      )}

      {/* Seat Limit Meter */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center shrink-0">
            <Shield className="w-5 h-5" />
          </div>
          <div>
            <p className="text-xs font-black text-slate-900 dark:text-white">
              Staff Seat Usage: {seatsUsed} / {seatLimit} Active Seats
            </p>
            <p className="text-[11px] text-slate-500">
              {seatLimit <= 1
                ? 'Activate an eligible plan in Billing & Plans to unlock up to 5 users.'
                : 'Upgrade your plan or add extra staff seats in Billing & Plans.'}
            </p>
          </div>
        </div>
        <div className="w-full sm:w-64 h-2.5 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${
              seatsUsed >= seatLimit ? 'bg-rose-500' : 'bg-indigo-500'
            }`}
            style={{ width: `${Math.min(100, Math.round((seatsUsed / Math.max(seatLimit, 1)) * 100))}%` }}
          />
        </div>
      </div>

      {/* Staff Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Staff Name & Contact</th>
                <th className="py-3 px-4">Role</th>
                <th className="py-3 px-4">Quick PIN</th>
                <th className="py-3 px-4">Last Active</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    Loading staff members...
                  </td>
                </tr>
              ) : members.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No staff members added yet.
                  </td>
                </tr>
              ) : (
                members.map((m) => (
                  <tr key={m._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4">
                      <p className="font-extrabold text-slate-900 dark:text-white">{m.full_name}</p>
                      <p className="text-[11px] text-slate-500 font-mono">
                        {m.email || m.phone || 'Counter Staff'}
                      </p>
                    </td>
                    <td className="py-3 px-4">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/30">
                          {m.role}
                        </span>
                        {m.designation && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                            {m.designation}
                          </span>
                        )}
                      </div>
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {m.has_pin ? (
                        <span className="text-emerald-600 dark:text-emerald-400 font-bold">PIN Set</span>
                      ) : (
                        <span className="text-slate-400">Not set</span>
                      )}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                      {m.last_login_at ? new Date(m.last_login_at).toLocaleString('en-IN') : 'Never'}
                    </td>
                    <td className="py-3 px-4">
                      <button
                        type="button"
                        disabled={m.role === 'owner'}
                        onClick={() => handleToggleActive(m)}
                        className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase cursor-pointer ${
                          m.is_active
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {m.is_active ? 'Active' : 'Deactivated'}
                      </button>
                    </td>
                    <td className="py-3 px-4 text-right">
                      {m.role !== 'owner' && hasPermission('can_manage_staff') && (
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => openEditModal(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold cursor-pointer"
                          >
                            <Edit3 className="w-3.5 h-3.5" />
                            <span>Edit Permissions</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => handleRevoke(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold cursor-pointer"
                            title="Force Logout / Revoke Access"
                          >
                            <UserX className="w-3.5 h-3.5" />
                            <span>Revoke</span>
                          </button>
                        </div>
                      )}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Add / Edit Staff Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
          <div className="w-full max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
            <div className="px-6 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">
                {editingMember ? `Edit ${editingMember.full_name}` : 'Add Staff Member'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveMember} className="p-6 space-y-4 max-h-[82vh] overflow-y-auto custom-scrollbar">
              {modalError && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-bold">
                  {modalError}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Full Name *</label>
                  <input
                    required
                    value={form.full_name}
                    onChange={(e) => setForm({ ...form, full_name: e.target.value })}
                    placeholder="e.g. Murari Kumar"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Phone</label>
                  <input
                    value={form.phone}
                    onChange={(e) => setForm({ ...form, phone: e.target.value })}
                    placeholder="+91 98765 43210"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>

                {!editingMember && (
                  <>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        Login Email / Username *
                      </label>
                      <input
                        required
                        value={form.email}
                        onChange={(e) => setForm({ ...form, email: e.target.value })}
                        placeholder="murari or murari@sahajo.com"
                        className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] font-bold text-slate-500 mb-1">
                        Login Password *
                      </label>
                      <div className="relative">
                        <input
                          required
                          type={showPassword ? 'text' : 'password'}
                          minLength={4}
                          value={form.password}
                          onChange={(e) => setForm({ ...form, password: e.target.value })}
                          placeholder="Min 4 chars"
                          className="w-full h-10 pl-3 pr-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                        />
                        <button
                          type="button"
                          onClick={() => setShowPassword((p) => !p)}
                          className="absolute right-2.5 top-2.5 text-slate-400 hover:text-slate-600 dark:hover:text-white cursor-pointer"
                        >
                          {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                        </button>
                      </div>
                    </div>
                  </>
                )}

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Designation</label>
                  <input
                    value={form.designation}
                    onChange={(e) => setForm({ ...form, designation: e.target.value })}
                    placeholder="e.g. Accountant, Dispatch Lead, Store Keeper"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">Role Preset</label>
                  <select
                    value={form.role}
                    onChange={(e) => handleRoleChange(e.target.value)}
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
                  >
                    <option value="admin">Admin (Full Access)</option>
                    <option value="manager">Manager</option>
                    <option value="cashier">Cashier / Accounts</option>
                    <option value="dispatcher">Dispatcher</option>
                    <option value="warehouse">Warehouse / Stock Keeper</option>
                    <option value="staff">General Staff</option>
                  </select>
                </div>
                <div>
                  <label className="block text-[11px] font-bold text-slate-500 mb-1">
                    4-Digit Quick PIN {editingMember ? '(Leave blank to keep)' : '(Optional)'}
                  </label>
                  <input
                    type="password"
                    inputMode="numeric"
                    maxLength={4}
                    value={form.quick_pin}
                    onChange={(e) => setForm({ ...form, quick_pin: e.target.value.replace(/\D/g, '').slice(0, 4) })}
                    placeholder="e.g. 4521"
                    className="w-full h-10 px-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-mono"
                  />
                </div>
              </div>

              <div>
                <p className="text-[11px] font-bold text-slate-500 mb-2">Granular Permissions</p>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {PERM_LABELS.map((p, idx) => (
                    <label
                      key={p.key}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-800/40 cursor-pointer text-xs ${
                        idx === PERM_LABELS.length - 1 && PERM_LABELS.length % 2 === 1 ? 'sm:col-span-2' : ''
                      }`}
                    >
                      <input
                        type="checkbox"
                        checked={Boolean(form.custom_permissions[p.key])}
                        onChange={(e) =>
                          setForm((prev) => ({
                            ...prev,
                            custom_permissions: {
                              ...prev.custom_permissions,
                              [p.key]: e.target.checked,
                            },
                          }))
                        }
                        className="rounded text-indigo-600 shrink-0"
                      />
                      <span className="font-semibold text-slate-700 dark:text-slate-200">{p.label}</span>
                    </label>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={saving}
                className="w-full py-3 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg cursor-pointer"
              >
                <Save className="w-4 h-4" />
                <span>{saving ? 'Creating Account...' : editingMember ? 'Save Changes' : 'Create Staff Account'}</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default TeamSettingsPage;
