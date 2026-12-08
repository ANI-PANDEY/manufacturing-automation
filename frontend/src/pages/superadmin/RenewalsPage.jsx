import React, { useState, useEffect } from 'react';
import { RefreshCw, AlertTriangle, CheckCircle2, Calendar, Settings2 } from 'lucide-react';
import { superAdminService } from '../../services/api';
import { supabaseSuperAdminService } from '../../services/supabaseSuperAdminService';
import { isSupabaseConfigured } from '../../lib/supabaseClient';
import { formatCurrency } from '../../utils/exportUtils';
import TenantDrawerModal from '../../components/superadmin/TenantDrawerModal';
import { useAuth } from '../../context/AuthContext';
import { useNavigate } from 'react-router-dom';

const RenewalsPage = () => {
  const navigate = useNavigate();
  const { startImpersonation } = useAuth();
  const [tenants, setTenants] = useState([]);
  const [plans, setPlans] = useState([]);
  const [loading, setLoading] = useState(true);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [selectedTenant, setSelectedTenant] = useState(null);

  const fetchData = async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        const data = await supabaseSuperAdminService.fetchOverview();
        const sorted = [...(data.tenants || [])].sort((a, b) => {
          const da = a.daysRemaining ?? 9999;
          const db = b.daysRemaining ?? 9999;
          return da - db;
        });
        setTenants(sorted);
        setPlans(data.plans || []);
      } else {
        const res = await superAdminService.getOverview();
        if (res.data?.success) {
          const sorted = [...(res.data.tenants || [])].sort((a, b) => {
            const da = a.daysRemaining ?? 9999;
            const db = b.daysRemaining ?? 9999;
            return da - db;
          });
          setTenants(sorted);
          setPlans(res.data.plans || []);
        }
      }
    } catch (err) {
      console.error('Error loading renewals:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, []);

  const handleRunCron = async () => {
    setLoading(true);
    try {
      if (isSupabaseConfigured) {
        await supabaseSuperAdminService.runRenewalCheck();
      } else {
        await superAdminService.runRenewalCheck();
      }
      await fetchData();
    } catch (err) {
      console.error('Renewal check failed:', err);
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white">
            Renewals & Billing Queue
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Sorted by urgency—expired and upcoming renewals due within 7 days appear at the top.
          </p>
        </div>

        <button
          onClick={handleRunCron}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-amber-500 hover:bg-amber-400 text-slate-950 text-xs font-black shadow-md transition cursor-pointer"
        >
          <RefreshCw className={`w-4 h-4 ${loading ? 'animate-spin' : ''}`} />
          <span>Run Renewal Status Check</span>
        </button>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Manufacturer</th>
                <th className="py-3 px-4">Plan</th>
                <th className="py-3 px-4">Last Paid</th>
                <th className="py-3 px-4">Renewal Date</th>
                <th className="py-3 px-4">Urgency</th>
                <th className="py-3 px-4">Payment Status</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {tenants.map((t) => {
                const sub = t.latestSubscription;
                const isUrgent = t.daysRemaining !== null && t.daysRemaining <= 7;
                return (
                  <tr
                    key={t._id}
                    className={
                      isUrgent
                        ? 'bg-amber-50/40 dark:bg-amber-950/10 hover:bg-amber-50/80 dark:hover:bg-amber-950/20'
                        : 'hover:bg-slate-50/70 dark:hover:bg-slate-800/40'
                    }
                  >
                    <td className="py-3 px-4">
                      <p className="font-extrabold text-slate-900 dark:text-white">{t.company_name}</p>
                      <p className="text-[11px] text-slate-500">{t.owner_name} • {t.phone}</p>
                    </td>
                    <td className="py-3 px-4 font-bold text-indigo-600 dark:text-indigo-400">
                      {t.plan?.name || 'N/A'}
                    </td>
                    <td className="py-3 px-4 font-mono font-bold">
                      {sub ? formatCurrency(sub.amount_paid) : '-'}
                    </td>
                    <td className="py-3 px-4 font-mono">
                      <span className="inline-flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        {sub?.renewal_date ? new Date(sub.renewal_date).toLocaleDateString('en-IN') : '-'}
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      {t.daysRemaining !== null && t.daysRemaining < 0 ? (
                        <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400 font-black">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          Expired {Math.abs(t.daysRemaining)}d ago
                        </span>
                      ) : t.daysRemaining !== null && t.daysRemaining <= 7 ? (
                        <span className="inline-flex items-center gap-1 text-amber-600 dark:text-amber-400 font-black">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          {t.daysRemaining}d remaining
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {t.daysRemaining ?? '-'}d remaining
                        </span>
                      )}
                    </td>
                    <td className="py-3 px-4 uppercase font-black text-[10px]">
                      <span
                        className={`px-2 py-0.5 rounded-full ${
                          sub?.payment_status === 'paid'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : sub?.payment_status === 'overdue'
                              ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              : 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                        }`}
                      >
                        {sub?.payment_status || 'pending'}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        onClick={() => {
                          setSelectedTenant(t);
                          setDrawerOpen(true);
                        }}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-600 hover:bg-indigo-500 text-white text-[11px] font-bold cursor-pointer"
                      >
                        <Settings2 className="w-3.5 h-3.5" />
                        <span>Record Renewal</span>
                      </button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <TenantDrawerModal
        isOpen={drawerOpen}
        onClose={() => setDrawerOpen(false)}
        mode="manage"
        tenant={selectedTenant}
        plans={plans}
        onSuccess={fetchData}
        onImpersonate={(ten) => {
          startImpersonation(ten);
          navigate('/dashboard');
        }}
      />
    </div>
  );
};

export default RenewalsPage;
