import React, { useState } from 'react';
import { X, KeyRound, UserCheck, RotateCcw } from 'lucide-react';
import { orgService } from '../services/api';
import { usePermissions } from '../hooks/usePermissions';
import { useToast } from './ToastProvider';

const StaffPinSwitchModal = ({ isOpen, onClose }) => {
  const { activeStaff, switchToStaff } = usePermissions();
  const { showToast } = useToast();
  const [pin, setPin] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  if (!isOpen) return null;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!/^\d{4}$/.test(pin.trim())) {
      setError('Please enter a 4-digit numeric PIN.');
      return;
    }
    setLoading(true);
    try {
      const res = await orgService.switchPin(pin.trim());
      if (res.data?.success && res.data?.activeStaff) {
        switchToStaff(res.data.activeStaff);
        showToast(`Switched to ${res.data.activeStaff.full_name} (${res.data.activeStaff.role})`, 'success');
        setPin('');
        onClose();
      } else {
        setError(res.data?.message || 'Invalid PIN');
      }
    } catch (err) {
      setError(err.response?.data?.message || 'Invalid or inactive 4-digit Staff PIN.');
    } finally {
      setLoading(false);
    }
  };

  const handleReturnToOwner = () => {
    switchToStaff(null);
    showToast('Switched back to Organization Owner session', 'info');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-slate-950/80 backdrop-blur-sm animate-fadeIn">
      <div className="w-full max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-slate-50 dark:bg-slate-950">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 text-indigo-500 flex items-center justify-center">
              <KeyRound className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Quick Staff Shift Switch</h3>
              <p className="text-[11px] text-slate-500">Enter 4-digit counter PIN</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-5 space-y-4">
          {activeStaff && (
            <div className="p-3 rounded-xl bg-indigo-500/10 border border-indigo-500/30 flex items-center justify-between text-xs">
              <div>
                <span className="text-[10px] font-bold uppercase text-indigo-500 block">Active Staff</span>
                <span className="font-extrabold text-slate-900 dark:text-white">
                  {activeStaff.full_name} ({activeStaff.role})
                </span>
              </div>
              <button
                type="button"
                onClick={handleReturnToOwner}
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-slate-900 text-white text-[10px] font-bold cursor-pointer"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Owner</span>
              </button>
            </div>
          )}

          {error && (
            <div className="p-2.5 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-500 text-xs font-bold">
              {error}
            </div>
          )}

          <div>
            <label className="block text-[11px] font-bold text-slate-500 mb-1.5">4-Digit Staff PIN</label>
            <input
              type="password"
              inputMode="numeric"
              maxLength={4}
              value={pin}
              onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
              placeholder="••••"
              autoFocus
              className="w-full text-center tracking-[0.6em] text-xl font-mono font-black py-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full py-2.5 rounded-xl bg-gradient-to-r from-indigo-600 to-cyan-600 hover:from-indigo-500 hover:to-cyan-500 text-white text-xs font-black flex items-center justify-center gap-2 shadow-lg cursor-pointer"
          >
            <UserCheck className="w-4 h-4" />
            <span>{loading ? 'Verifying PIN...' : 'Switch Staff Session'}</span>
          </button>
        </form>
      </div>
    </div>
  );
};

export default StaffPinSwitchModal;
