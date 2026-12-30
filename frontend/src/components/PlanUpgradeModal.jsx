import React, { useState } from 'react';
import { X, Lock, Sparkles, PhoneCall, Mail, MessageCircle, ShieldCheck } from 'lucide-react';

const PlanUpgradeModal = ({ isOpen, onClose, gateInfo, onGoToBilling }) => {
  const [showContactDetails, setShowContactDetails] = useState(false);
  if (!isOpen) return null;

  const isTrialExpired = gateInfo?.code === 'TRIAL_EXPIRED';
  const isTrialReminder = gateInfo?.code === 'TRIAL_ENDING_SOON';
  const requiredPlan = gateInfo?.required_plan || 'STANDARD';
  const customMode = gateInfo?.mode === 'CONTACT_AYOM';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden animate-fadeIn"
      >
        <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 bg-gradient-to-r from-amber-500/10 via-indigo-500/10 to-rose-500/10">
          <div className="flex items-center gap-2.5">
            <div className="w-10 h-10 rounded-2xl bg-amber-500/20 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
              {customMode ? <PhoneCall className="w-5 h-5" /> : <Lock className="w-5 h-5" />}
            </div>
            <div>
              <h3 className="text-base font-black text-slate-900 dark:text-white">
                {customMode
                  ? 'Contact Aevyom Sales Team'
                  : isTrialReminder
                  ? `Trial Ending Soon (${gateInfo?.daysRemaining || 3} Day${gateInfo?.daysRemaining === 1 ? '' : 's'} Left)`
                  : isTrialExpired
                  ? '15-Day Trial Pack Expired'
                  : `Unlock ${requiredPlan} Plan Feature`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {customMode
                  ? 'Custom ERP workflows & unlimited users'
                  : isTrialReminder
                  ? '15-Day Trial Pack Reminder'
                  : isTrialExpired
                  ? 'Read-only viewing is still active'
                  : `Requires ${requiredPlan} Plan or higher`}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs text-slate-600 dark:text-slate-300">
          <p className="leading-relaxed text-sm font-medium text-slate-800 dark:text-slate-200">
            {gateInfo?.message ||
              (isTrialExpired
                ? 'Your 15-day trial has ended. You can still view all your existing records, invoices, and ledgers. Upgrade to Basic (₹3,000) or Standard (₹5,000) to continue adding or updating data.'
                : `This feature requires the ${requiredPlan} plan. Upgrade now to unlock Approvals, Payment Proof Validation, QC Pass, Multi-Branch stock, and up to 5 users.`)}
          </p>

          {(showContactDetails || customMode) && (
            <div className="bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
              <p className="text-[11px] font-black uppercase tracking-wider text-indigo-600 dark:text-indigo-400">
                Aevyom / Sahajo Enterprise Desk
              </p>
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <MessageCircle className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>WhatsApp / Call: +91 98201 12345</span>
              </div>
              <div className="flex items-center gap-2 font-bold text-slate-800 dark:text-slate-200">
                <Mail className="w-4 h-4 text-sky-500 shrink-0" />
                <span>Email: sales@sahajo.com</span>
              </div>
              <p className="text-[11px] text-slate-500">
                Share your company name and requirements for instant activation or a Custom Build quote.
              </p>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            {!customMode && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onGoToBilling && onGoToBilling();
                }}
                className="min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white font-extrabold shadow-lg cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                <span>Upgrade to Basic / Standard</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setShowContactDetails(true)}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 rounded-2xl border font-extrabold cursor-pointer ${
                customMode
                  ? 'sm:col-span-2 bg-emerald-600 hover:bg-emerald-500 text-white border-emerald-500'
                  : 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700'
              }`}
            >
              <PhoneCall className="w-4 h-4" />
              <span>Contact Aevyom Team</span>
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] text-center text-xs font-bold text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
          >
            {isTrialReminder ? 'Dismiss & Continue Trial' : 'Dismiss & Continue Viewing (Read-Only)'}
          </button>
        </div>
      </div>
    </div>
  );
};

export default PlanUpgradeModal;
