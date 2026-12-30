import React from 'react';
import { AlertTriangle, Sparkles, PhoneCall } from 'lucide-react';

const TrialExpiredBanner = ({ onUpgradeClick, onContactClick, isReminder = false, daysRemaining = 0 }) => {
  return (
    <div
      className={`${
        isReminder
          ? 'bg-gradient-to-r from-amber-400 via-amber-500 to-orange-500'
          : 'bg-gradient-to-r from-amber-500 via-orange-500 to-rose-500'
      } text-slate-950 px-3 sm:px-6 py-2.5 shadow-md z-40`}
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <div className="flex items-start sm:items-center gap-2.5 text-xs font-extrabold">
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 sm:mt-0 text-slate-950" />
          <span className="leading-snug">
            {isReminder
              ? `Reminder: Only ${daysRemaining} day${daysRemaining === 1 ? '' : 's'} left in your 15-day Trial Pack! Upgrade your plan to continue without interruption, or contact the Aevyom team.`
              : 'Your 15-day Trial Pack has expired. Upgrade your plan to continue adding or updating data, or contact the Aevyom team.'}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onUpgradeClick}
            className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-slate-950 hover:bg-slate-800 text-white text-xs font-black shadow transition cursor-pointer"
          >
            <Sparkles className="w-3.5 h-3.5 text-amber-400" />
            <span>Upgrade Plan</span>
          </button>
          <button
            type="button"
            onClick={onContactClick}
            className="min-h-[44px] sm:min-h-[34px] inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-white/90 hover:bg-white text-slate-950 text-xs font-black shadow transition cursor-pointer"
          >
            <PhoneCall className="w-3.5 h-3.5 text-rose-600" />
            <span>Contact Aevyom Team</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default TrialExpiredBanner;
