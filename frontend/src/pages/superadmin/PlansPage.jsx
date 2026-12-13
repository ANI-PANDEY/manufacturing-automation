import React, { useState, useEffect, useMemo } from 'react';
import {
  CreditCard,
  Check,
  Users,
  X,
  TrendingUp,
  PieChart,
  BarChart3,
  Crown,
  Building2,
  Eye,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { superAdminService } from '../../services/api';
import { supabaseSuperAdminService } from '../../services/supabaseSuperAdminService';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { formatCurrency } from '../../utils/exportUtils';
import { useAuth } from '../../context/AuthContext';

const PLAN_COLORS = [
  { stroke: '#6366f1', bg: 'bg-indigo-500', soft: 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400' },
  { stroke: '#06b6d4', bg: 'bg-cyan-500', soft: 'bg-cyan-500/15 text-cyan-600 dark:text-cyan-400' },
  { stroke: '#10b981', bg: 'bg-emerald-500', soft: 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400' },
  { stroke: '#f59e0b', bg: 'bg-amber-500', soft: 'bg-amber-500/15 text-amber-600 dark:text-amber-400' },
  { stroke: '#ec4899', bg: 'bg-pink-500', soft: 'bg-pink-500/15 text-pink-600 dark:text-pink-400' },
];

const PlansPage = () => {
  const navigate = useNavigate();
  const { startImpersonation } = useAuth();

  const [plans, setPlans] = useState([]);
  const [tenants, setTenants] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [selectedPlanId, setSelectedPlanId] = useState('all');
  const [hoveredPlan, setHoveredPlan] = useState(null);

  const [form, setForm] = useState({
    name: '',
    price: '',
    billing_cycle: 'monthly',
    max_users: 10,
    featuresText: 'Inventory & Raw Materials\nDispatch Invoices\nParty Ledger (Bahi-Khata)',
  });

  const fetchData = async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        const data = await supabaseSuperAdminService.fetchOverview();
        setPlans(data.plans || []);
        setTenants(data.tenants || []);
      } else {
        const res = await superAdminService.getOverview();
        if (res.data?.success) {
          setPlans(res.data.plans || []);
          setTenants(res.data.tenants || []);
        }
      }
    } catch (err) {
      console.error('Error fetching plans & analytics:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleCreatePlan = async (e) => {
    e.preventDefault();
    try {
      const features = form.featuresText
        .split('\n')
        .map((f) => f.trim())
        .filter(Boolean);
      const payload = {
        name: form.name,
        price: Number(form.price),
        billing_cycle: form.billing_cycle,
        max_users: Number(form.max_users),
        features,
      };
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.createPlan(payload);
        setShowCreate(false);
        fetchData();
      } else {
        const res = await superAdminService.createPlan(payload);
        if (res.data?.success) {
          setShowCreate(false);
          setForm({
            name: '',
            price: '',
            billing_cycle: 'monthly',
            max_users: 10,
            featuresText: '',
          });
          fetchData();
        }
      }
    } catch (err) {
      console.error('Error creating plan:', err);
    }
  };

  const planAnalytics = useMemo(() => {
    const totalSubs = tenants.length || 0;
    return plans.map((plan, idx) => {
      const pid = String(plan._id || plan.id);
      const subscribers = tenants.filter((t) => t.plan && String(t.plan._id || t.plan.id) === pid);
      const activePaid = subscribers.filter((t) => t.status === 'active' || t.status === 'expiring_soon');

      const monthlyUnitPrice =
        plan.billing_cycle === 'yearly'
          ? Math.round((Number(plan.price) || 0) / 12)
          : plan.billing_cycle === 'quarterly'
            ? Math.round((Number(plan.price) || 0) / 3)
            : Number(plan.price) || 0;

      const planMrr = activePaid.length * monthlyUnitPrice;
      const sharePct = totalSubs > 0 ? Math.round((subscribers.length / totalSubs) * 100) : 0;
      const color = PLAN_COLORS[idx % PLAN_COLORS.length];

      return {
        ...plan,
        pid,
        subscribers,
        subscriberCount: subscribers.length,
        activePaidCount: activePaid.length,
        planMrr,
        sharePct,
        color,
      };
    });
  }, [plans, tenants]);

  const totalMrr = useMemo(
    () => planAnalytics.reduce((sum, p) => sum + p.planMrr, 0),
    [planAnalytics]
  );

  const maxMrrBar = useMemo(
    () => Math.max(...planAnalytics.map((p) => p.planMrr), 1000),
    [planAnalytics]
  );

  const mostPopularPlan = useMemo(() => {
    if (planAnalytics.length === 0) return null;
    return [...planAnalytics].sort((a, b) => b.subscriberCount - a.subscriberCount)[0];
  }, [planAnalytics]);

  const donutSegments = useMemo(() => {
    const total = tenants.length;
    if (total === 0) return [];
    const radius = 56;
    const circumference = 2 * Math.PI * radius;
    let cumulativeOffset = 0;

    return planAnalytics
      .filter((p) => p.subscriberCount > 0)
      .map((p) => {
        const fraction = p.subscriberCount / total;
        const dashLength = fraction * circumference;
        const seg = {
          ...p,
          radius,
          circumference,
          dashArray: `${dashLength} ${circumference - dashLength}`,
          dashOffset: -cumulativeOffset,
        };
        cumulativeOffset += dashLength;
        return seg;
      });
  }, [planAnalytics, tenants.length]);

  const visibleSubscribers = useMemo(() => {
    if (selectedPlanId === 'all') return tenants;
    return tenants.filter((t) => t.plan && String(t.plan._id || t.plan.id) === String(selectedPlanId));
  }, [tenants, selectedPlanId]);

  const handleImpersonate = (tenant) => {
    startImpersonation(tenant);
    navigate('/dashboard');
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            Plans, Pricing & Revenue Analytics
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Visual breakdown of subscription tiers, MRR contribution, and live client distribution.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setShowCreate((prev) => !prev)}
          className="inline-flex items-center justify-center gap-1.5 px-5 py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black shadow-lg shadow-indigo-600/25 transition cursor-pointer whitespace-nowrap self-start sm:self-auto"
        >
          {showCreate && <X className="w-4 h-4" />}
          <span>{showCreate ? 'Cancel' : 'Create New Plan'}</span>
        </button>
      </div>

      {/* Create Plan Form */}
      {showCreate && (
        <form
          onSubmit={handleCreatePlan}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3.5">
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Plan Name *</label>
              <input
                required
                value={form.name}
                onChange={(e) => setForm({ ...form, name: e.target.value })}
                placeholder="e.g. Enterprise Plus"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Price (INR) *</label>
              <input
                type="number"
                required
                value={form.price}
                onChange={(e) => setForm({ ...form, price: e.target.value })}
                placeholder="4999"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Billing Cycle</label>
              <select
                value={form.billing_cycle}
                onChange={(e) => setForm({ ...form, billing_cycle: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              >
                <option value="monthly">Monthly</option>
                <option value="quarterly">Quarterly</option>
                <option value="yearly">Yearly</option>
              </select>
            </div>
            <div>
              <label className="block text-[11px] font-bold text-slate-500 mb-1">Max Users</label>
              <input
                type="number"
                value={form.max_users}
                onChange={(e) => setForm({ ...form, max_users: e.target.value })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1">Features (one per line)</label>
            <textarea
              rows={3}
              value={form.featuresText}
              onChange={(e) => setForm({ ...form, featuresText: e.target.value })}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs"
            />
          </div>

          <button
            type="submit"
            className="px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
          >
            Save Plan
          </button>
        </form>
      )}

      {/* Top 4 KPI Summary Cards (Equal Height & Clean Alignment) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Active Tiers</span>
            <div className="w-8 h-8 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-slate-900 dark:text-white">{plans.length}</p>
            <p className="text-[11px] text-slate-500 mt-1">Configured pricing plans</p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Total Subscribers</span>
            <div className="w-8 h-8 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
              <Building2 className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-slate-900 dark:text-white">{tenants.length}</p>
            <p className="text-[11px] text-slate-500 mt-1">Manufacturers across all plans</p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Total Plan MRR</span>
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-500 flex items-center justify-center shrink-0">
              <TrendingUp className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-emerald-600 dark:text-emerald-400">{formatCurrency(totalMrr)}</p>
            <p className="text-[11px] text-slate-500 mt-1">Monthly recurring revenue</p>
          </div>
        </div>

        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between">
          <div className="flex items-center justify-between mb-3">
            <span className="text-[11px] font-bold uppercase text-slate-400">Top Plan</span>
            <div className="w-8 h-8 rounded-xl bg-amber-500/15 text-amber-500 flex items-center justify-center shrink-0">
              <Crown className="w-4 h-4" />
            </div>
          </div>
          <div>
            <p className="text-2xl font-black text-slate-900 dark:text-white">
              {mostPopularPlan ? mostPopularPlan.name : '-'}
            </p>
            <p className="text-[11px] text-amber-600 dark:text-amber-400 font-semibold mt-1">
              {mostPopularPlan ? `${mostPopularPlan.subscriberCount} subscriber(s)` : 'No data yet'}
            </p>
          </div>
        </div>
      </div>

      {/* Interactive Graphs Section */}
      {!loading && planAnalytics.length > 0 && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
          {/* Left: Revenue (MRR) & Subscribers Bar Chart */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center shrink-0">
                  <BarChart3 className="w-4 h-4" />
                </div>
                <div>
                  <h2 className="text-sm font-black text-slate-900 dark:text-white">
                    Monthly Revenue (MRR) by Plan
                  </h2>
                  <p className="text-[11px] text-slate-500">Click any bar to filter subscribers below</p>
                </div>
              </div>
              {hoveredPlan && (
                <span className="text-[11px] font-bold px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 shrink-0">
                  {hoveredPlan.name}: {formatCurrency(hoveredPlan.planMrr)}
                </span>
              )}
            </div>

            <div className="space-y-3 pt-1">
              {planAnalytics.map((p) => {
                const widthPct = Math.max(Math.round((p.planMrr / maxMrrBar) * 100), p.subscriberCount > 0 ? 6 : 2);
                const isSelected = selectedPlanId === p.pid;
                return (
                  <button
                    key={p.pid}
                    type="button"
                    onMouseEnter={() => setHoveredPlan(p)}
                    onMouseLeave={() => setHoveredPlan(null)}
                    onClick={() => setSelectedPlanId(isSelected ? 'all' : p.pid)}
                    className={`w-full text-left p-2.5 rounded-xl border transition cursor-pointer ${
                      isSelected
                        ? 'border-indigo-500 bg-indigo-500/5'
                        : 'border-transparent hover:bg-slate-50 dark:hover:bg-slate-800/50'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs mb-1.5 gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <span className={`w-2.5 h-2.5 rounded-full shrink-0 ${p.color.bg}`} />
                        <span className="font-extrabold text-slate-900 dark:text-white truncate">{p.name}</span>
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500 shrink-0">
                          {p.subscriberCount} client{p.subscriberCount === 1 ? '' : 's'}
                        </span>
                      </div>
                      <span className="font-mono font-black text-slate-800 dark:text-slate-200 shrink-0">
                        {formatCurrency(p.planMrr)} / mo
                      </span>
                    </div>
                    <div className="w-full h-3 bg-slate-100 dark:bg-slate-800 rounded-full overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${p.color.bg}`}
                        style={{ width: `${widthPct}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right: Plan Distribution Donut Chart */}
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between space-y-4">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl bg-cyan-500/15 text-cyan-500 flex items-center justify-center shrink-0">
                <PieChart className="w-4 h-4" />
              </div>
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">
                  Subscriber Distribution by Plan
                </h2>
                <p className="text-[11px] text-slate-500">Share of manufacturers across tiers</p>
              </div>
            </div>

            <div className="flex flex-col sm:flex-row items-center justify-around gap-6 py-2">
              <div className="relative w-40 h-40 shrink-0 flex items-center justify-center">
                <svg className="w-full h-full -rotate-90" viewBox="0 0 140 140">
                  <circle
                    cx="70"
                    cy="70"
                    r="56"
                    fill="transparent"
                    stroke="currentColor"
                    strokeWidth="18"
                    className="text-slate-100 dark:text-slate-800"
                  />
                  {donutSegments.map((seg) => (
                    <circle
                      key={seg.pid}
                      cx="70"
                      cy="70"
                      r={seg.radius}
                      fill="transparent"
                      stroke={seg.color.stroke}
                      strokeWidth="18"
                      strokeDasharray={seg.dashArray}
                      strokeDashoffset={seg.dashOffset}
                      strokeLinecap="butt"
                      className="transition-all duration-500 cursor-pointer hover:opacity-80"
                      onClick={() => setSelectedPlanId(selectedPlanId === seg.pid ? 'all' : seg.pid)}
                    />
                  ))}
                </svg>
                <div className="absolute inset-0 flex flex-col items-center justify-center text-center pointer-events-none">
                  <span className="text-2xl font-black text-slate-900 dark:text-white">{tenants.length}</span>
                  <span className="text-[10px] font-bold uppercase text-slate-400">Clients</span>
                </div>
              </div>

              <div className="flex-1 w-full space-y-2">
                {planAnalytics.map((p) => (
                  <div
                    key={p.pid}
                    onClick={() => setSelectedPlanId(selectedPlanId === p.pid ? 'all' : p.pid)}
                    className="flex items-center justify-between text-xs p-2 rounded-xl hover:bg-slate-50 dark:hover:bg-slate-800/50 cursor-pointer transition"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-3 h-3 rounded-sm shrink-0 ${p.color.bg}`} />
                      <span className="font-bold text-slate-800 dark:text-slate-200">{p.name}</span>
                    </div>
                    <div className="flex items-center gap-3 font-mono">
                      <span className="text-slate-500">{p.subscriberCount} clients</span>
                      <span className="font-black text-slate-900 dark:text-white w-10 text-right">
                        {p.sharePct}%
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Plan Cards Grid */}
      {loading ? (
        <p className="text-xs text-slate-400">Loading plans & analytics...</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5 items-stretch">
          {planAnalytics.map((p) => {
            const isSelected = selectedPlanId === p.pid;
            return (
              <div
                key={p.pid}
                className={`bg-white dark:bg-slate-900 border rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-5 transition h-full ${
                  isSelected
                    ? 'border-indigo-500 ring-2 ring-indigo-500/20'
                    : 'border-slate-200 dark:border-slate-800'
                }`}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                      <CreditCard className="w-4 h-4 text-indigo-500 shrink-0" />
                      <span>{p.name}</span>
                    </span>
                    <span className={`text-[10px] font-black uppercase px-2.5 py-0.5 rounded-full shrink-0 ${p.color.soft}`}>
                      {p.subscriberCount} Active
                    </span>
                  </div>

                  <div>
                    <span className="text-3xl font-black text-slate-900 dark:text-white">
                      {formatCurrency(p.price)}
                    </span>
                    <span className="text-xs text-slate-500"> / {p.billing_cycle}</span>
                  </div>

                  <div className="grid grid-cols-2 gap-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-100 dark:border-slate-800 text-[11px]">
                    <div>
                      <span className="text-slate-400 block">Plan MRR</span>
                      <span className="font-black text-emerald-600 dark:text-emerald-400">
                        {formatCurrency(p.planMrr)}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-400 block">Seat Limit</span>
                      <span className="font-bold text-slate-800 dark:text-slate-200 flex items-center gap-1">
                        <Users className="w-3 h-3 text-sky-500 shrink-0" /> {p.max_users} Users
                      </span>
                    </div>
                  </div>

                  <ul className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    {(p.features || []).map((feat, i) => (
                      <li key={i} className="flex items-start gap-2 text-xs text-slate-600 dark:text-slate-300">
                        <Check className="w-3.5 h-3.5 text-emerald-500 shrink-0 mt-0.5" />
                        <span>{feat}</span>
                      </li>
                    ))}
                  </ul>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedPlanId(isSelected ? 'all' : p.pid)}
                  className={`w-full py-2.5 rounded-xl text-xs font-bold border transition cursor-pointer ${
                    isSelected
                      ? 'bg-indigo-600 text-white border-indigo-600'
                      : 'bg-slate-50 dark:bg-slate-800 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-700'
                  }`}
                >
                  {isSelected ? 'Showing Subscribers (Reset)' : `View ${p.subscriberCount} Subscribers`}
                </button>
              </div>
            );
          })}
        </div>
      )}

      {/* Subscribers Detail Table */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-black text-slate-900 dark:text-white">
              {selectedPlanId === 'all'
                ? 'All Plan Subscribers'
                : `Subscribers on ${planAnalytics.find((p) => p.pid === selectedPlanId)?.name || 'Selected'} Plan`}
            </h3>
            <p className="text-[11px] text-slate-500">
              Showing {visibleSubscribers.length} manufacturer(s)
            </p>
          </div>
          {selectedPlanId !== 'all' && (
            <button
              type="button"
              onClick={() => setSelectedPlanId('all')}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:underline cursor-pointer"
            >
              Show All Plans
            </button>
          )}
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Manufacturer</th>
                <th className="py-3 px-4">Login Email</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Renewal Date</th>
                <th className="py-3 px-4">Status</th>
                <th className="py-3 px-4 text-right">Preview</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {visibleSubscribers.length === 0 ? (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-400">
                    No subscribers found for this plan.
                  </td>
                </tr>
              ) : (
                visibleSubscribers.map((t) => (
                  <tr key={t._id || t.id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">
                      {t.company_name}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                      {t.login_identifier || t.email}
                    </td>
                    <td className="py-3 px-4 font-bold text-indigo-600 dark:text-indigo-400">
                      {t.plan?.name || 'None'}
                    </td>
                    <td className="py-3 px-4 font-mono text-[11px]">
                      {t.latestSubscription?.renewal_date
                        ? new Date(t.latestSubscription.renewal_date).toLocaleDateString('en-IN')
                        : '-'}
                    </td>
                    <td className="py-3 px-4 uppercase font-black text-[10px]">
                      <span className="px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                        {t.status}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleImpersonate(t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-sky-500/10 hover:bg-sky-500/20 text-sky-600 dark:text-sky-400 text-[11px] font-bold cursor-pointer whitespace-nowrap"
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>View Client</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

export default PlansPage;
