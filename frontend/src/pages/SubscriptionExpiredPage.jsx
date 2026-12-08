import React from 'react';
import { Lock, AlertTriangle, Phone, Mail, Calendar, LogOut, ShieldAlert, CreditCard } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const SubscriptionExpiredPage = () => {
  const { user, logout } = useAuth();
  const tenant = user?.tenant || {};
  const sub = user?.subscription || {};
  const plan = sub?.plan_id || sub?.plan || {};
  const isSuspended = user?.subscriptionStatus === 'suspended' || tenant?.status === 'suspended';

  const expiryDate = sub?.renewal_date
    ? new Date(sub.renewal_date).toLocaleDateString('en-IN', {
        day: '2-digit',
        month: 'short',
        year: 'numeric',
      })
    : 'N/A';

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center p-4">
      <div className="max-w-lg w-full bg-slate-900 border border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
        {/* Top Accent Banner */}
        <div
          className={`p-6 text-center border-b ${
            isSuspended
              ? 'bg-rose-950/50 border-rose-500/30'
              : 'bg-amber-950/40 border-amber-500/30'
          }`}
        >
          <div
            className={`w-16 h-16 rounded-2xl mx-auto flex items-center justify-center mb-4 ${
              isSuspended
                ? 'bg-rose-500/20 text-rose-400 border border-rose-500/40'
                : 'bg-amber-500/20 text-amber-400 border border-amber-500/40'
            }`}
          >
            {isSuspended ? <ShieldAlert className="w-8 h-8" /> : <Lock className="w-8 h-8" />}
          </div>
          <h1 className="text-xl font-black text-white tracking-tight">
            {isSuspended ? 'Account Suspended' : 'Subscription Expired'}
          </h1>
          <p className="text-xs text-slate-300 mt-1.5 max-w-sm mx-auto leading-relaxed">
            {isSuspended
              ? 'Your factory ERP workspace has been temporarily suspended by the platform administrator.'
              : 'Your active manufacturing plan has expired past its grace period. Renew now to restore full access to your factory operations and Bahi-Khata ledger.'}
          </p>
        </div>

        {/* Plan & Account Details */}
        <div className="p-6 space-y-5">
          <div className="bg-slate-950/80 border border-slate-800 rounded-2xl p-4 space-y-3">
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-semibold">Organization</span>
              <span className="font-bold text-white">{tenant.company_name || user?.companyName || 'Your Enterprise'}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                <CreditCard className="w-3.5 h-3.5 text-sky-400" />
                Current Plan
              </span>
              <span className="font-bold text-sky-400">
                {plan.name || 'Standard'} {plan.price ? `(₹${plan.price}/${plan.billing_cycle || 'mo'})` : ''}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-semibold flex items-center gap-1.5">
                <Calendar className="w-3.5 h-3.5 text-amber-400" />
                Expiry / Renewal Date
              </span>
              <span className="font-mono font-bold text-rose-400">{expiryDate}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-slate-400 font-semibold">Account Status</span>
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase bg-rose-500/15 text-rose-400 border border-rose-500/30">
                {isSuspended ? 'SUSPENDED' : 'EXPIRED'}
              </span>
            </div>
          </div>

          {/* Support Contact Card */}
          <div className="bg-indigo-950/30 border border-indigo-500/30 rounded-2xl p-4 space-y-2">
            <div className="flex items-center gap-2 text-xs font-extrabold text-indigo-300">
              <AlertTriangle className="w-4 h-4 text-amber-400" />
              <span>Need Immediate Renewal or Support?</span>
            </div>
            <p className="text-[11px] text-slate-300 leading-relaxed">
              Contact the StackPulse Billing & Support Team to renew your plan via UPI or Bank Transfer. Your manufacturing data is 100% safe and preserved.
            </p>
            <div className="flex flex-wrap gap-3 pt-1 text-xs font-bold text-white">
              <span className="inline-flex items-center gap-1.5 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700">
                <Phone className="w-3.5 h-3.5 text-emerald-400" />
                +91 98201 12345
              </span>
              <span className="inline-flex items-center gap-1.5 bg-slate-800 px-3 py-1.5 rounded-xl border border-slate-700">
                <Mail className="w-3.5 h-3.5 text-sky-400" />
                support@stackpulse.com
              </span>
            </div>
          </div>

          <button
            onClick={logout}
            className="w-full flex items-center justify-center gap-2 py-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 text-xs font-bold border border-slate-700 transition cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            <span>Sign Out & Switch Account</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default SubscriptionExpiredPage;
