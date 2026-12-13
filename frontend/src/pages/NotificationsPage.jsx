import React, { useState, useEffect } from 'react';
import { Bell, CheckCheck, ShieldAlert, Check, X } from 'lucide-react';
import { orgService } from '../services/api';
import { useToast } from '../components/ToastProvider';
import { PermissionGate } from '../hooks/usePermissions';

const NotificationsPage = () => {
  const { showToast } = useToast();
  const [notifications, setNotifications] = useState([]);
  const [approvals, setApprovals] = useState([]);
  const [tab, setTab] = useState('all');
  const [loading, setLoading] = useState(true);

  const fetchAll = async () => {
    setLoading(true);
    try {
      const [nRes, aRes] = await Promise.all([orgService.getNotifications(), orgService.getApprovals()]);
      if (nRes.data?.success) setNotifications(nRes.data.notifications || []);
      if (aRes.data?.success) setApprovals(aRes.data.approvals || []);
    } catch (_) {}
    setLoading(false);
  };

  useEffect(() => {
    fetchAll();
  }, []);

  const handleMarkAll = async () => {
    await orgService.markAllNotificationsRead();
    setNotifications((prev) => prev.map((n) => ({ ...n, is_read: true })));
    showToast('All notifications marked as read', 'success');
  };

  const handleApprove = async (id) => {
    try {
      await orgService.approveRequest(id);
      showToast('Request approved and executed', 'success');
      fetchAll();
    } catch {
      showToast('Approval failed', 'error');
    }
  };

  const handleReject = async (id) => {
    try {
      await orgService.rejectRequest(id);
      showToast('Request rejected', 'info');
      fetchAll();
    } catch {
      showToast('Rejection failed', 'error');
    }
  };

  const pendingApprovals = approvals.filter((a) => a.status === 'pending');

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white flex items-center gap-2">
            <Bell className="w-6 h-6 text-indigo-500" />
            <span>Notification Center & Maker-Checker Approvals</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Real-time alerts for billing, team security, stock thresholds, and pending staff approvals.
          </p>
        </div>

        <button
          type="button"
          onClick={handleMarkAll}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
        >
          <CheckCheck className="w-4 h-4 text-emerald-500" />
          <span>Mark all as read</span>
        </button>
      </div>

      {/* Pending Maker-Checker Approvals Section */}
      {pendingApprovals.length > 0 && (
        <div className="bg-amber-50/70 dark:bg-amber-950/20 border border-amber-300/60 dark:border-amber-500/30 rounded-2xl p-5 space-y-3">
          <div className="flex items-center gap-2 text-sm font-black text-amber-800 dark:text-amber-300">
            <ShieldAlert className="w-5 h-5" />
            <span>Pending Maker-Checker Approvals ({pendingApprovals.length})</span>
          </div>

          <div className="space-y-2.5">
            {pendingApprovals.map((a) => (
              <div
                key={a._id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-xl p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="text-xs">
                  <p className="font-extrabold text-slate-900 dark:text-white">
                    {a.action_type} ({a.entity_type})
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Requested by <strong>{a.requested_by_name}</strong> • {new Date(a.created_at).toLocaleString('en-IN')}
                  </p>
                </div>

                <PermissionGate permission="can_delete_bill">
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleApprove(a._id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
                    >
                      <Check className="w-3.5 h-3.5" />
                      <span>Approve</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleReject(a._id)}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold cursor-pointer"
                    >
                      <X className="w-3.5 h-3.5" />
                      <span>Reject</span>
                    </button>
                  </div>
                </PermissionGate>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="flex flex-wrap gap-1.5">
        {[
          { id: 'all', label: 'All' },
          { id: 'billing', label: 'Billing & Plans' },
          { id: 'team', label: 'Team & Security' },
          { id: 'approval', label: 'Approvals' },
          { id: 'inventory', label: 'Alerts' },
        ].map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 rounded-xl text-xs font-bold cursor-pointer ${
              tab === t.id
                ? 'bg-indigo-600 text-white'
                : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {/* Notifications List */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl divide-y divide-slate-100 dark:divide-slate-800 overflow-hidden shadow-sm">
        {loading ? (
          <p className="py-10 text-center text-xs text-slate-400">Loading notifications...</p>
        ) : (
          notifications
            .filter((n) => tab === 'all' || n.category === tab)
            .map((n) => (
              <div
                key={n._id}
                className={`p-4 flex items-start justify-between gap-4 ${
                  !n.is_read ? 'bg-indigo-50/40 dark:bg-indigo-950/20' : ''
                }`}
              >
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-black text-slate-900 dark:text-white">{n.title}</span>
                    <span className="text-[10px] uppercase font-bold px-2 py-0.5 rounded-full bg-slate-100 dark:bg-slate-800 text-slate-500">
                      {n.category}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-300">{n.message}</p>
                </div>
                <span className="text-[10px] font-mono text-slate-400 whitespace-nowrap">
                  {new Date(n.created_at).toLocaleString('en-IN')}
                </span>
              </div>
            ))
        )}
      </div>
    </div>
  );
};

export default NotificationsPage;
