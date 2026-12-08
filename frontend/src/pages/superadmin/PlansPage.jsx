import React, { useState, useEffect } from 'react';
import { CreditCard, Plus, Check, Users, X } from 'lucide-react';
import { superAdminService } from '../../services/api';
import { supabaseSuperAdminService } from '../../services/supabaseSuperAdminService';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { formatCurrency } from '../../utils/exportUtils';

const PlansPage = () => {
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    name: '',
    price: '',
    billing_cycle: 'monthly',
    max_users: 10,
    featuresText: 'Inventory & Raw Materials\nDispatch Invoices\nParty Ledger (Bahi-Khata)',
  });

  const fetchPlans = async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        const data = await supabaseSuperAdminService.fetchPlans();
        setPlans(data || []);
      } else {
        const res = await superAdminService.getPlans();
        if (res.data?.success) setPlans(res.data.plans || []);
      }
    } catch (err) {
      console.error('Error fetching plans:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPlans();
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
        fetchPlans();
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
          fetchPlans();
        }
      }
    } catch (err) {
      console.error('Error creating plan:', err);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            Plans & Pricing Tiers
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Configure SaaS subscription tiers, billing cycles, and user seat limits.
          </p>
        </div>

        <button
          onClick={() => setShowCreate((prev) => !prev)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-lg transition cursor-pointer"
        >
          {showCreate ? <X className="w-4 h-4" /> : <Plus className="w-4 h-4" />}
          <span>{showCreate ? 'Cancel' : 'Create Plan'}</span>
        </button>
      </div>

      {showCreate && (
        <form
          onSubmit={handleCreatePlan}
          className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="grid grid-cols-1 sm:grid-cols-4 gap-3.5">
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

      {loading ? (
        <p className="text-xs text-slate-400">Loading plans...</p>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          {plans.map((p) => (
            <div
              key={p._id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-6 shadow-sm flex flex-col justify-between space-y-5"
            >
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <span className="inline-flex items-center gap-1.5 text-sm font-black text-slate-900 dark:text-white">
                    <CreditCard className="w-4 h-4 text-indigo-500" />
                    {p.name}
                  </span>
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {p.is_active ? 'Active' : 'Inactive'}
                  </span>
                </div>

                <div>
                  <span className="text-3xl font-black text-slate-900 dark:text-white">
                    {formatCurrency(p.price)}
                  </span>
                  <span className="text-xs text-slate-500"> / {p.billing_cycle}</span>
                </div>

                <div className="flex items-center gap-1.5 text-xs font-bold text-slate-600 dark:text-slate-300">
                  <Users className="w-3.5 h-3.5 text-sky-500" />
                  <span>Up to {p.max_users} Users</span>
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
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export default PlansPage;
