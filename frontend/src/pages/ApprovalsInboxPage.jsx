import React, { useState, useEffect, useMemo } from 'react';
import {
  ShieldCheck,
  CheckCircle2,
  XCircle,
  Clock,
  CreditCard,
  Truck,
  Sliders,
  AlertCircle,
  X,
  RefreshCw,
  ZoomIn,
  ZoomOut,
  FileText,
  ExternalLink,
} from 'lucide-react';
import { approvalService, API_ORIGIN } from '../services/api';
import { formatCurrency } from '../utils/exportUtils';
import { useAuth } from '../context/AuthContext';
import { usePermissions } from '../hooks/usePermissions';

const ApprovalsInboxPage = ({ onApprovalsChanged }) => {
  const { user } = useAuth();
  const { activeStaff } = usePermissions();
  const activeRole = String(activeStaff?.role || user?.memberRole || user?.role || '').toUpperCase();
  const isOwnerOrAdmin = activeStaff
    ? ['OWNER', 'ADMIN'].includes(activeRole)
    : user?.role === 'super_admin' ||
      (user?.role === 'tenant_admin' && (!user?.memberRole || ['OWNER', 'ADMIN'].includes(activeRole))) ||
      ['OWNER', 'ADMIN'].includes(activeRole);

  const [approvals, setApprovals] = useState([]);
  const [pendingCount, setPendingCount] = useState(0);
  const [loading, setLoading] = useState(true);
  const [entityTab, setEntityTab] = useState('ALL'); // 'ALL' | 'PAYMENT' | 'DISPATCH_ORDER'
  const [statusFilter, setStatusFilter] = useState('PENDING'); // 'PENDING' | 'APPROVED' | 'REJECTED' | 'ALL'
  const [toast, setToast] = useState(null);
  const [actionId, setActionId] = useState(null);
  const [qcOptInMap, setQcOptInMap] = useState({}); // { [approvalId]: boolean }

  // Reject Modal
  const [rejectTarget, setRejectTarget] = useState(null);
  const [rejectionReason, setRejectionReason] = useState('');

  // Proof Zoom Inspector Modal
  const [proofModal, setProofModal] = useState(null);
  const [zoomScale, setZoomScale] = useState(1);

  // Threshold Settings
  const [showSettings, setShowSettings] = useState(false);
  const [settings, setSettings] = useState({
    require_approval_for_all_payments: true,
    payment_approval_threshold: 0,
    large_dispatch_threshold: 100000,
    large_dispatch_qty_threshold: 500,
  });
  const [savingSettings, setSavingSettings] = useState(false);

  const showNotice = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [appRes, setRes] = await Promise.all([
        approvalService.getAll({ status: statusFilter, entity_type: entityTab }),
        approvalService.getSettings().catch(() => null),
      ]);
      if (appRes.data?.success) {
        setApprovals(appRes.data.approvals || []);
        setPendingCount(appRes.data.pendingCount || 0);
      }
      if (setRes?.data?.success && setRes.data.settings) {
        setSettings(setRes.data.settings);
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to load approvals.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [statusFilter, entityTab]);

  const handleApprove = async (item) => {
    setActionId(item._id);
    try {
      const requiresQc = item.entity_type === 'DISPATCH_ORDER' ? Boolean(qcOptInMap[item._id]) : false;
      const res = await approvalService.approve(item._id, { requires_qc: requiresQc });
      if (res.data?.success) {
        showNotice('success', res.data.message || 'Approved successfully!');
        await loadData();
        onApprovalsChanged && onApprovalsChanged();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Approval failed.');
    } finally {
      setActionId(null);
    }
  };

  const handleRejectSubmit = async (e) => {
    e.preventDefault();
    if (!rejectTarget || !rejectionReason.trim()) return;
    setActionId(rejectTarget._id);
    try {
      const res = await approvalService.reject(rejectTarget._id, rejectionReason.trim());
      if (res.data?.success) {
        setRejectTarget(null);
        setRejectionReason('');
        showNotice('success', 'Request rejected.');
        await loadData();
        onApprovalsChanged && onApprovalsChanged();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Rejection failed.');
    } finally {
      setActionId(null);
    }
  };

  const handleSaveSettings = async (e) => {
    e.preventDefault();
    setSavingSettings(true);
    try {
      const res = await approvalService.updateSettings(settings);
      if (res.data?.success) {
        setSettings(res.data.settings);
        showNotice('success', 'Approval thresholds saved!');
        setShowSettings(false);
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to save settings.');
    } finally {
      setSavingSettings(false);
    }
  };

  const filteredList = useMemo(() => approvals, [approvals]);

  return (
    <div className="space-y-5">
      {toast && (
        <div
          className={`fixed bottom-20 md:bottom-6 right-6 z-50 flex items-center gap-2 px-4 py-3 rounded-xl shadow-xl text-xs font-bold border ${
            toast.type === 'success'
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-rose-600 text-white border-rose-500'
          }`}
        >
          {toast.type === 'success' ? <CheckCircle2 className="w-4 h-4" /> : <AlertCircle className="w-4 h-4" />}
          <span>{toast.message}</span>
        </div>
      )}

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <ShieldCheck className="w-6 h-6 text-amber-500" />
            <span>Approvals Inbox</span>
            {pendingCount > 0 && (
              <span className="text-xs font-black px-2.5 py-0.5 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
                {pendingCount} Pending
              </span>
            )}
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Maker-Checker control for Staff Payments and Large Dispatch Orders.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={loadData}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            <span>Refresh</span>
          </button>

          {isOwnerOrAdmin && (
            <button
              type="button"
              onClick={() => setShowSettings((prev) => !prev)}
              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md shadow-indigo-600/20 cursor-pointer"
            >
              <Sliders className="w-3.5 h-3.5" />
              <span>Thresholds</span>
            </button>
          )}
        </div>
      </div>

      {/* Threshold Settings Panel (Owner/Admin) */}
      {isOwnerOrAdmin && showSettings && (
        <form
          onSubmit={handleSaveSettings}
          className="bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-500/30 rounded-2xl p-5 space-y-4 shadow-sm"
        >
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-black text-slate-900 dark:text-white">
              Multi-Tenant Maker-Checker Thresholds
            </h2>
            <button type="button" onClick={() => setShowSettings(false)} className="text-slate-400 hover:text-slate-600">
              <X className="w-4 h-4" />
            </button>
          </div>

          <label className="flex items-center gap-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
            <input
              type="checkbox"
              checked={settings.require_approval_for_all_payments}
              onChange={(e) =>
                setSettings({ ...settings, require_approval_for_all_payments: e.target.checked })
              }
            />
            <span>Require Owner approval for ALL staff payments (regardless of amount)</span>
          </label>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div>
              <label className="block font-bold text-slate-500 mb-1">Payment Approval Threshold (₹)</label>
              <input
                type="number"
                min="0"
                disabled={settings.require_approval_for_all_payments}
                value={settings.payment_approval_threshold}
                onChange={(e) => setSettings({ ...settings, payment_approval_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 disabled:opacity-50 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-500 mb-1">Large Dispatch Value Threshold (₹)</label>
              <input
                type="number"
                min="0"
                value={settings.large_dispatch_threshold}
                onChange={(e) => setSettings({ ...settings, large_dispatch_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
              />
            </div>
            <div>
              <label className="block font-bold text-slate-500 mb-1">Large Dispatch Qty Threshold</label>
              <input
                type="number"
                min="0"
                value={settings.large_dispatch_qty_threshold}
                onChange={(e) => setSettings({ ...settings, large_dispatch_qty_threshold: Number(e.target.value) })}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 font-bold"
              />
            </div>
          </div>

          <div className="flex justify-end">
            <button
              type="submit"
              disabled={savingSettings}
              className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black cursor-pointer"
            >
              {savingSettings ? 'Saving...' : 'Save Thresholds'}
            </button>
          </div>
        </form>
      )}

      {/* Filter Bar */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2 text-xs font-bold">
          {[
            { id: 'ALL', label: 'All' },
            { id: 'PAYMENT', label: 'Payments' },
            { id: 'DISPATCH_ORDER', label: 'Large Dispatches' },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setEntityTab(tab.id)}
              className={`px-3.5 py-1.5 rounded-xl transition cursor-pointer ${
                entityTab === tab.id
                  ? 'bg-indigo-600 text-white shadow-sm'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        <div className="flex flex-wrap gap-1.5 text-xs font-bold">
          {['PENDING', 'APPROVED', 'REJECTED', 'ALL'].map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => setStatusFilter(st)}
              className={`px-3 py-1.5 rounded-xl transition cursor-pointer ${
                statusFilter === st
                  ? 'bg-amber-500 text-slate-950 font-black'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              {st}
            </button>
          ))}
        </div>
      </div>

      {/* Requests List */}
      <div className="space-y-3">
        {loading ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-400">
            Loading approval requests...
          </div>
        ) : filteredList.length === 0 ? (
          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center text-xs text-slate-400">
            No {statusFilter.toLowerCase()} approval requests found.
          </div>
        ) : (
          filteredList.map((reqItem) => {
            const isPayment = reqItem.entity_type === 'PAYMENT';
            const upperStatus = String(reqItem.status || 'PENDING').toUpperCase();
            return (
              <div
                key={reqItem._id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 sm:p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 shadow-sm"
              >
                <div className="space-y-1.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        isPayment
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                          : 'bg-sky-500/15 text-sky-600 dark:text-sky-400'
                      }`}
                    >
                      {isPayment ? <CreditCard className="w-3 h-3" /> : <Truck className="w-3 h-3" />}
                      <span>{isPayment ? 'Payment' : 'Large Dispatch'}</span>
                    </span>

                    <span
                      className={`px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase ${
                        upperStatus === 'PENDING'
                          ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30'
                          : upperStatus === 'APPROVED'
                          ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                          : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                      }`}
                    >
                      {upperStatus === 'PENDING' ? 'Pending Owner Approval' : upperStatus}
                    </span>

                    <span className="text-[11px] text-slate-400 flex items-center gap-1">
                      <Clock className="w-3 h-3" />
                      {new Date(reqItem.created_at).toLocaleString('en-IN')}
                    </span>
                  </div>

                  <p className="text-sm font-black text-slate-900 dark:text-white">
                    {reqItem.summary || `${reqItem.entity_type} #${reqItem.entity_id}`}
                  </p>

                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Requested by <strong className="text-slate-700 dark:text-slate-200">{reqItem.requested_by_name}</strong>{' '}
                    <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800">
                      {reqItem.requested_by_role || 'STAFF'}
                    </span>
                    {' · '}
                    Value: <strong className="text-slate-900 dark:text-white">{formatCurrency(reqItem.amount_or_value || 0)}</strong>
                  </p>

                  {reqItem.entity_type === 'PAYMENT' && (reqItem.payload?.payment_mode || reqItem.payload?.reference_number || reqItem.payload?.signed_proof_url) && (
                    <div className="flex flex-wrap items-center gap-3 pt-1">
                      {reqItem.payload?.payment_mode && (
                        <span className="text-[11px] font-bold px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                          Mode: {reqItem.payload.payment_mode}
                        </span>
                      )}
                      {reqItem.payload?.reference_number && (
                        <span className="text-[11px] font-mono font-bold px-2 py-0.5 rounded-lg bg-indigo-500/10 text-indigo-600 dark:text-indigo-300 border border-indigo-500/20">
                          UTR / Ref: {reqItem.payload.reference_number}
                        </span>
                      )}
                      {reqItem.payload?.signed_proof_url && (
                        <button
                          type="button"
                          onClick={() => {
                            setZoomScale(1);
                            setProofModal({
                              url: `${API_ORIGIN}${reqItem.payload.signed_proof_url}`,
                              title: reqItem.summary,
                              ref: reqItem.payload.reference_number,
                              mode: reqItem.payload.payment_mode || reqItem.payload.paymentMode,
                            });
                          }}
                          className="inline-flex items-center gap-2 px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold transition cursor-pointer"
                          title="Click to inspect full-screen payment proof"
                        >
                          <img
                            src={`${API_ORIGIN}${reqItem.payload.signed_proof_url}`}
                            alt="Proof"
                            onError={(e) => {
                              e.currentTarget.style.display = 'none';
                            }}
                            className="w-6 h-6 rounded object-cover border border-emerald-500/40"
                          />
                          <ZoomIn className="w-3.5 h-3.5" />
                          <span>Inspect Payment Proof</span>
                        </button>
                      )}
                    </div>
                  )}

                  {upperStatus === 'REJECTED' && reqItem.rejection_reason && (
                    <p className="text-xs text-rose-600 dark:text-rose-400 bg-rose-500/10 border border-rose-500/20 rounded-lg px-3 py-1.5 mt-1">
                      <strong>Rejection Reason:</strong> {reqItem.rejection_reason}
                    </p>
                  )}
                </div>

                {upperStatus === 'PENDING' && isOwnerOrAdmin && (
                  <div className="flex flex-col items-end gap-2 shrink-0">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={actionId === reqItem._id}
                        onClick={() => handleApprove(reqItem)}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-black shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-60"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>{actionId === reqItem._id ? 'Processing...' : 'Approve'}</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionId === reqItem._id}
                        onClick={() => {
                          setRejectTarget(reqItem);
                          setRejectionReason('');
                        }}
                        className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-md shadow-rose-600/20 transition cursor-pointer disabled:opacity-60"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Reject</span>
                      </button>
                    </div>

                    {reqItem.entity_type === 'DISPATCH_ORDER' && (
                      <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer select-none px-2.5 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200 dark:border-slate-700">
                        <input
                          type="checkbox"
                          checked={Boolean(qcOptInMap[reqItem._id])}
                          onChange={(e) =>
                            setQcOptInMap((prev) => ({ ...prev, [reqItem._id]: e.target.checked }))
                          }
                          className="w-3.5 h-3.5 rounded text-emerald-600 focus:ring-emerald-500"
                        />
                        <span>Send for QC before shipment</span>
                      </label>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>

      {/* Full-Screen Payment Proof Inspector Modal */}
      {proofModal && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-slate-950/90 backdrop-blur-md p-4"
          onClick={() => setProofModal(null)}
        >
          <div
            className="flex items-center justify-between gap-3 bg-slate-900/90 border border-slate-800 rounded-2xl px-4 py-3 mb-3 text-white"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="min-w-0">
              <p className="text-sm font-black truncate">{proofModal.title}</p>
              <p className="text-[11px] text-slate-400">
                {proofModal.mode ? `Mode: ${proofModal.mode}` : ''}{' '}
                {proofModal.ref ? `· UTR / Ref: ${proofModal.ref}` : ''}
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                title="Zoom Out"
              >
                <ZoomOut className="w-4 h-4" />
              </button>
              <span className="text-xs font-mono font-bold px-2">{Math.round(zoomScale * 100)}%</span>
              <button
                type="button"
                onClick={() => setZoomScale((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200 cursor-pointer"
                title="Zoom In"
              >
                <ZoomIn className="w-4 h-4" />
              </button>
              <a
                href={proofModal.url}
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-200"
                title="Open in New Tab"
              >
                <ExternalLink className="w-4 h-4" />
              </a>
              <button
                type="button"
                onClick={() => setProofModal(null)}
                className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          <div
            className="flex-1 overflow-auto flex items-center justify-center rounded-2xl border border-slate-800 bg-slate-950/60 p-4"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={proofModal.url}
              alt="Payment Proof"
              style={{ transform: `scale(${zoomScale})`, transformOrigin: 'center center' }}
              className="max-w-full max-h-full object-contain rounded-xl transition-transform duration-150 shadow-2xl"
              onError={(e) => {
                e.currentTarget.style.display = 'none';
              }}
            />
          </div>
        </div>
      )}

      {/* Mandatory Rejection Reason Modal */}
      {rejectTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Reject Request</h3>
              <button onClick={() => setRejectTarget(null)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleRejectSubmit} className="p-5 space-y-3 text-xs">
              <p className="text-slate-600 dark:text-slate-300">
                Provide a clear reason for rejecting <strong>{rejectTarget.summary}</strong> so staff can fix and resubmit:
              </p>
              <textarea
                rows={3}
                required
                value={rejectionReason}
                onChange={(e) => setRejectionReason(e.target.value)}
                placeholder="e.g. Incorrect party rate or missing payment proof..."
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 resize-none"
              />
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setRejectTarget(null)}
                  className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!rejectionReason.trim() || actionId === rejectTarget._id}
                  className="px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-black cursor-pointer disabled:opacity-60"
                >
                  Confirm Reject
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default ApprovalsInboxPage;
