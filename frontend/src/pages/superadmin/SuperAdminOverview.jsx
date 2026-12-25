import React, { useState, useEffect, useMemo } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Building2,
  Users,
  IndianRupee,
  AlertTriangle,
  Search,
  Eye,
  Settings2,
  RefreshCw,
  Trash2,
  MapPin,
  CreditCard,
  X,
} from 'lucide-react';
import { superAdminService } from '../../services/api';
import { supabaseSuperAdminService } from '../../services/supabaseSuperAdminService';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { formatCurrency } from '../../utils/exportUtils';
import { useAuth } from '../../context/AuthContext';
import TenantDrawerModal from '../../components/superadmin/TenantDrawerModal';
import PaginationBar from '../../components/PaginationBar';
import IndiaGeoDistribution from '../../components/superadmin/IndiaGeoDistribution';

const SuperAdminOverview = () => {
  const navigate = useNavigate();
  const { startImpersonation, user } = useAuth();

  const [loading, setLoading] = useState(true);
  const [kpis, setKpis] = useState({
    totalTenants: 0,
    activePaidClients: 0,
    trialClients: 0,
    totalRevenue: 0,
    mrr: 0,
    expiringSoonCount: 0,
    expiredCount: 0,
    suspendedCount: 0,
  });
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);

  // Filters & Pagination
  const [search, setSearch] = useState('');
  const [planFilter, setPlanFilter] = useState('all');
  const [statusTab, setStatusTab] = useState('all');
  const [currentPage, setCurrentPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);

  // Drawer & Modals
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [drawerMode, setDrawerMode] = useState('create');
  const [selectedTenant, setSelectedTenant] = useState(null);
  const [viewClientTenant, setViewClientTenant] = useState(null);
  const [deleteTarget, setDeleteTarget] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const fetchOverview = async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        const data = await supabaseSuperAdminService.fetchOverview();
        setKpis(data.kpis);
        setTenants(data.tenants || []);
        setPlans(data.plans || []);
      } else {
        const res = await superAdminService.getOverview();
        if (res.data?.success) {
          setKpis(res.data.kpis);
          setTenants(res.data.tenants || []);
          setPlans(res.data.plans || []);
        }
      }
    } catch (err) {
      console.error('Error loading Super Admin overview:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchOverview();
    if (isSupabaseConfigured) {
      const unsubscribe = supabaseSuperAdminService.subscribeToRealtime(() => {
        fetchOverview();
      });
      return unsubscribe;
    } else {
      const interval = setInterval(fetchOverview, 15000);
      return () => clearInterval(interval);
    }
  }, []);

  const filteredTenants = useMemo(() => {
    return tenants.filter((t) => {
      if (statusTab !== 'all' && t.status !== statusTab) return false;
      if (planFilter !== 'all' && (!t.plan || String(t.plan._id) !== String(planFilter))) return false;
      if (search.trim()) {
        const q = search.trim().toLowerCase();
        const match =
          (t.company_name || '').toLowerCase().includes(q) ||
          (t.owner_name || '').toLowerCase().includes(q) ||
          (t.phone || '').toLowerCase().includes(q) ||
          (t.email || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [tenants, statusTab, planFilter, search]);

  useEffect(() => {
    setCurrentPage(1);
  }, [search, planFilter, statusTab]);

  const paginatedTenants = useMemo(() => {
    const start = (currentPage - 1) * pageSize;
    return filteredTenants.slice(start, start + pageSize);
  }, [filteredTenants, currentPage, pageSize]);

  const handleImpersonate = async (tenant) => {
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.logImpersonation(user?.id, tenant);
      } else {
        await superAdminService.impersonateTenant(tenant._id);
      }
    } catch (err) {
      console.warn('Impersonate audit warning:', err.message);
    }
    startImpersonation(tenant);
    navigate('/dashboard');
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.deleteTenant(deleteTarget._id || deleteTarget.id, user?.id);
      } else {
        await superAdminService.deleteTenant(deleteTarget._id);
      }
      setDeleteTarget(null);
      await fetchOverview();
    } catch (err) {
      console.error('Error removing manufacturer:', err);
    } finally {
      setDeleting(false);
    }
  };

  const renderDaysBadge = (days) => {
    if (days === null || days === undefined) return <span className="text-slate-400 text-xs">-</span>;
    if (days > 15) {
      return (
        <span className="inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
          {days} days left
        </span>
      );
    }
    if (days >= 0) {
      return (
        <span className="inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
          {days === 0 ? 'Expires today' : `${days} days left`}
        </span>
      );
    }
    return (
      <span className="inline-flex items-center whitespace-nowrap px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30">
        Expired {Math.abs(days)}d ago
      </span>
    );
  };

  const renderStatusBadge = (status) => {
    const map = {
      active: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30',
      trial: 'bg-sky-500/15 text-sky-600 dark:text-sky-400 border-sky-500/30',
      expiring_soon: 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30',
      expired: 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30',
      suspended: 'bg-slate-500/20 text-slate-600 dark:text-slate-400 border-slate-500/30',
    };
    return (
      <span className={`inline-flex items-center whitespace-nowrap px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase border ${map[status] || map.trial}`}>
        {String(status || 'trial').replace('_', ' ')}
      </span>
    );
  };

  return (
    <div className="space-y-6">
      {/* Header Row */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white">
            SaaS Control Overview
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Monitor all registered manufacturers, active plans, MRR, and subscription renewals.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            onClick={fetchOverview}
            className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Sync Renewals</span>
          </button>

          <button
            onClick={() => {
              setDrawerMode('create');
              setSelectedTenant(null);
              setDrawerOpen(true);
            }}
            className="inline-flex items-center justify-center px-4 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black shadow-lg shadow-indigo-600/25 transition cursor-pointer whitespace-nowrap"
          >
            <span>Onboard Manufacturer</span>
          </button>
        </div>
      </div>

      {/* Top 4 KPI Summary Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Total Manufacturers</span>
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white">{kpis.totalTenants}</p>
          <p className="text-[11px] text-slate-500 mt-1">Registered factory workspaces</p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Paid vs. Trial Clients</span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white">
            {kpis.activePaidClients}{' '}
            <span className="text-sm font-bold text-slate-400">/ {kpis.trialClients} Trial</span>
          </p>
          <p className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-1 font-semibold">
            Active paying subscribers
          </p>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Revenue & MRR</span>
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-500 flex items-center justify-center">
              <IndianRupee className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-slate-900 dark:text-white">{formatCurrency(kpis.totalRevenue)}</p>
          <p className="text-[11px] text-sky-600 dark:text-sky-400 mt-1 font-bold">
            MRR: {formatCurrency(kpis.mrr)} / mo
          </p>
        </div>

        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300/70 dark:border-amber-500/30 rounded-2xl p-5 shadow-sm">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-black uppercase text-amber-700 dark:text-amber-400">
              Renewals & Overdue
            </span>
            <div className="w-9 h-9 rounded-xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center">
              <AlertTriangle className="w-4 h-4" />
            </div>
          </div>
          <p className="text-2xl font-black text-amber-700 dark:text-amber-300">
            {kpis.expiringSoonCount}{' '}
            <span className="text-sm font-bold text-rose-600 dark:text-rose-400">
              + {kpis.expiredCount} Expired
            </span>
          </p>
          <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80 mt-1 font-semibold">
            Due within next 7 days
          </p>
        </div>
      </div>

      {/* Geographical Distribution (India Map + State Breakdown) */}
      <IndiaGeoDistribution tenants={tenants} />

      {/* Master Manufacturers & Renewals Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 sm:p-5 border-b border-slate-200 dark:border-slate-800 space-y-4">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
            <div className="relative flex-1 max-w-md">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-2.5" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search company, owner, phone, email..."
                className="w-full pl-10 pr-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-indigo-500"
              />
            </div>

            <select
              value={planFilter}
              onChange={(e) => setPlanFilter(e.target.value)}
              className="px-3.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
            >
              <option value="all">All Plans</option>
              {plans.map((p) => (
                <option key={p._id} value={p._id}>
                  {p.name} (₹{p.price})
                </option>
              ))}
            </select>
          </div>

          {/* Quick Status Filter Tabs */}
          <div className="flex flex-wrap gap-1.5">
            {[
              { id: 'all', label: 'All' },
              { id: 'active', label: 'Active' },
              { id: 'trial', label: 'Trial' },
              { id: 'expiring_soon', label: 'Expiring Soon' },
              { id: 'expired', label: 'Expired' },
              { id: 'suspended', label: 'Suspended' },
            ].map((tab) => (
              <button
                key={tab.id}
                onClick={() => setStatusTab(tab.id)}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition cursor-pointer ${
                  statusTab === tab.id
                    ? 'bg-indigo-600 text-white shadow-sm'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400 hover:bg-slate-200 dark:hover:bg-slate-700'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Company & Owner</th>
                <th className="py-3 px-4">Login Credential / Auth</th>
                <th className="py-3 px-4">Active Plan</th>
                <th className="py-3 px-4">Start Date</th>
                <th className="py-3 px-4">Renewal Date</th>
                <th className="py-3 px-4">Days Remaining</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {filteredTenants.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    {loading ? 'Loading manufacturers...' : 'No manufacturers match your filters.'}
                  </td>
                </tr>
              ) : (
                paginatedTenants.map((t) => {
                  const sub = t.latestSubscription;
                  return (
                    <tr key={t._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40 transition">
                      <td className="py-3 px-4">
                        <p className="font-extrabold text-slate-900 dark:text-white">{t.company_name}</p>
                        <p className="text-[11px] text-slate-500">
                          {t.owner_name}
                          {t.userCount > 0 && (
                            <span className="ml-1.5 text-[10px] font-bold px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                              {t.userCount} {t.userCount === 1 ? 'user' : 'users'}
                            </span>
                          )}
                        </p>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-mono text-[11px] font-semibold text-slate-800 dark:text-slate-200">
                          {t.login_identifier || t.email}
                        </p>
                        <div className="flex items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {t.auth_provider || 'email'}
                          </span>
                          <span className="text-[10px] text-slate-400">{t.phone}</span>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <p className="font-bold text-indigo-600 dark:text-indigo-400">{t.plan?.name || 'None'}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {t.plan ? `${formatCurrency(t.plan.price)} / ${t.plan.billing_cycle || 'mo'}` : '-'}
                        </p>
                        {sub && (
                          <p className="text-[10px] font-mono text-emerald-600 dark:text-emerald-400">
                            Paid: {formatCurrency(sub.amount_paid || 0)}
                          </p>
                        )}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {sub?.start_date ? new Date(sub.start_date).toLocaleDateString('en-IN') : '-'}
                      </td>
                      <td className="py-3 px-4 font-mono text-[11px] font-bold text-slate-800 dark:text-slate-200">
                        {sub?.renewal_date ? new Date(sub.renewal_date).toLocaleDateString('en-IN') : '-'}
                      </td>
                      <td className="py-3 px-4">{renderDaysBadge(t.daysRemaining)}</td>
                      <td className="py-3 px-4">{renderStatusBadge(t.status)}</td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setViewClientTenant(t)}
                            title="View Client Details"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            <Eye className="w-3.5 h-3.5 shrink-0" />
                            <span>View Client</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => {
                              setDrawerMode('manage');
                              setSelectedTenant(t);
                              setDrawerOpen(true);
                            }}
                            title="Manage Plan, Renewal & Audit History"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-500/10 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            <Settings2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Manage</span>
                          </button>

                          <button
                            type="button"
                            onClick={() => setDeleteTarget(t)}
                            title="Remove User / Manufacturer"
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-bold transition cursor-pointer whitespace-nowrap"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Remove</span>
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
        <PaginationBar
          totalItems={filteredTenants.length}
          currentPage={currentPage}
          pageSize={pageSize}
          onPageChange={setCurrentPage}
          onPageSizeChange={(sz) => {
            setPageSize(sz);
            setCurrentPage(1);
          }}
        />
      </div>

      {/* View Client Summary Modal (Plan, City, Users) */}
      {viewClientTenant && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">
                  {viewClientTenant.company_name}
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {viewClientTenant.owner_name}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setViewClientTenant(null)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 space-y-3">
              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
                  <CreditCard className="w-4 h-4 text-indigo-500" />
                  <span className="text-xs font-bold uppercase tracking-wider">Plan Name</span>
                </div>
                <span className="text-sm font-black text-indigo-600 dark:text-indigo-400">
                  {viewClientTenant.plan?.name || 'No Plan'}
                </span>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
                  <MapPin className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-bold uppercase tracking-wider">City / Location</span>
                </div>
                <span className="text-sm font-bold text-slate-900 dark:text-white text-right">
                  {viewClientTenant.city_state || viewClientTenant.address || 'Not specified'}
                </span>
              </div>

              <div className="flex items-center justify-between p-3.5 rounded-xl bg-slate-50 dark:bg-slate-800/60 border border-slate-200/70 dark:border-slate-800">
                <div className="flex items-center gap-2.5 text-slate-500 dark:text-slate-400">
                  <Users className="w-4 h-4 text-sky-500" />
                  <span className="text-xs font-bold uppercase tracking-wider">Total Users</span>
                </div>
                <span className="text-sm font-black text-slate-900 dark:text-white">
                  {viewClientTenant.userCount ?? 1}
                </span>
              </div>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex justify-end">
              <button
                type="button"
                onClick={() => setViewClientTenant(null)}
                className="px-4 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 hover:bg-slate-800 dark:hover:bg-slate-700 text-white text-xs font-bold cursor-pointer"
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Remove User / Manufacturer Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="p-5 space-y-3">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-base font-black text-slate-900 dark:text-white">
                    Remove {deleteTarget.company_name}?
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    {deleteTarget.owner_name} · {deleteTarget.email}
                  </p>
                </div>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                This will permanently remove this manufacturer, its user login(s), and subscription records from your software. This action cannot be undone.
              </p>
            </div>

            <div className="px-5 py-3.5 bg-slate-50 dark:bg-slate-950/60 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmDelete}
                disabled={deleting}
                className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-lg shadow-rose-600/25 cursor-pointer disabled:opacity-60"
              >
                {deleting ? 'Removing...' : 'Yes, Remove'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Slide-Over Management / Onboarding Drawer */}
      <TenantDrawerModal
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode={drawerMode}
        tenant={selectedTenant}
        plans={plans}
        onSuccess={fetchOverview}
        onViewClient={(t) => {
          setDrawerOpen(false);
          setViewClientTenant(t);
        }}
        onImpersonate={handleImpersonate}
      />
    </div>
  );
};

export default SuperAdminOverview;
