import React, { useState, useEffect, useCallback } from 'react';
import {
  ClipboardCheck,
  ShieldCheck,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  Package,
  Building2,
  Camera,
  Plus,
  X,
  Eye,
  Loader2,
  CheckSquare,
  Square,
  Printer,
} from 'lucide-react';
import { qcService, API_ORIGIN } from '../services/api';
import { useToast } from '../components/ToastProvider';
import QcPassedBillModal from '../components/QcPassedBillModal';

const WASTE_REASONS = [
  { value: 'TRANSIT_DAMAGE', label: 'Transit Damage' },
  { value: 'EXPIRED', label: 'Expired / Shelf-Life Over' },
  { value: 'CUSTOMER_DAMAGE', label: 'Customer Damage' },
  { value: 'PACKAGING_DEFECT', label: 'Packaging Defect' },
  { value: 'OTHER', label: 'Other' },
];

const QcPassPage = ({ refreshTrigger }) => {
  const { showToast } = useToast();

  const [activeWorkflow, setActiveWorkflow] = useState('PRE_DISPATCH'); // 'PRE_DISPATCH' | 'RETURN'
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Shared metadata
  const [branches, setBranches] = useState([]);
  const [products, setProducts] = useState([]);
  const [ordersRef, setOrdersRef] = useState([]);
  const [selectedBranchFilter, setSelectedBranchFilter] = useState('');

  // Pre-Dispatch state
  const [pendingOrders, setPendingOrders] = useState([]);
  const [preDispatchHistory, setPreDispatchHistory] = useState([]);
  const [pendingPreCount, setPendingPreCount] = useState(0);
  const [checklists, setChecklists] = useState({}); // { [orderId]: { quantity_verified, packaging_ok, expiry_ok, notes } }

  // Return QC state
  const [returnList, setReturnList] = useState([]);
  const [pendingReturnCount, setPendingReturnCount] = useState(0);
  const [returnSummary, setReturnSummary] = useState({ total_returned: 0, total_good: 0, total_wasted: 0 });

  // Return Inspection Drawer / Bottom Sheet
  const [inspectTarget, setInspectTarget] = useState(null);
  const [inspectForm, setInspectForm] = useState({
    branch_id: '',
    good_qty: '',
    wasted_qty: '',
    waste_reason: 'TRANSIT_DAMAGE',
    notes: '',
    proof_photo_url: '',
    signed_proof_url: '',
    local_preview_url: '',
  });
  const [uploadingProof, setUploadingProof] = useState(false);

  // Initiate Return Drawer / Bottom Sheet
  const [initiateOpen, setInitiateOpen] = useState(false);
  const [initiateForm, setInitiateForm] = useState({
    dispatch_order_id: '',
    branch_id: '',
    product_id: '',
    product_name: '',
    total_qty: '',
    notes: '',
  });

  // Proof Image Preview Modal
  const [zoomProofUrl, setZoomProofUrl] = useState('');
  const [qcBillModalData, setQcBillModalData] = useState(null);

  const loadAllQcData = useCallback(async () => {
    try {
      setLoading(true);
      const [preRes, retRes, sumRes] = await Promise.all([
        qcService.getPreDispatchPending(selectedBranchFilter ? { branchId: selectedBranchFilter } : {}),
        qcService.getReturns(selectedBranchFilter ? { branchId: selectedBranchFilter } : {}),
        qcService.getReturnsSummary(selectedBranchFilter ? { branchId: selectedBranchFilter } : {}),
      ]);

      if (preRes.data?.success) {
        setPendingOrders(preRes.data.orders || []);
        setPreDispatchHistory(preRes.data.history || []);
        setPendingPreCount(preRes.data.pendingPreDispatchCount ?? (preRes.data.orders || []).length);
        if (preRes.data.branches?.length) setBranches(preRes.data.branches);
      }

      if (retRes.data?.success) {
        setReturnList(retRes.data.returns || []);
        setPendingReturnCount(retRes.data.pendingReturnCount ?? 0);
        if (retRes.data.branches?.length) setBranches(retRes.data.branches);
        if (retRes.data.products?.length) setProducts(retRes.data.products);
        if (retRes.data.orders?.length) setOrdersRef(retRes.data.orders);
      }

      if (sumRes.data?.success && sumRes.data.summary) {
        setReturnSummary(sumRes.data.summary);
      }
    } catch (err) {
      console.error('Failed to load QC data:', err);
      showToast(err.response?.data?.message || 'Failed to load QC records', 'error');
    } finally {
      setLoading(false);
    }
  }, [selectedBranchFilter, showToast]);

  useEffect(() => {
    loadAllQcData();
  }, [loadAllQcData, refreshTrigger]);

  // Checklist helpers
  const getChecklist = (orderId) =>
    checklists[orderId] || { quantity_verified: false, packaging_ok: false, expiry_ok: false, notes: '' };

  const toggleCheck = (orderId, field) => {
    setChecklists((prev) => {
      const cur = prev[orderId] || { quantity_verified: false, packaging_ok: false, expiry_ok: false, notes: '' };
      return { ...prev, [orderId]: { ...cur, [field]: !cur[field] } };
    });
  };

  const setCheckNotes = (orderId, notes) => {
    setChecklists((prev) => {
      const cur = prev[orderId] || { quantity_verified: false, packaging_ok: false, expiry_ok: false, notes: '' };
      return { ...prev, [orderId]: { ...cur, notes } };
    });
  };

  const handleSubmitPreDispatch = async (order, status) => {
    const cl = getChecklist(order._id);
    if (status === 'PASSED' && (!cl.quantity_verified || !cl.packaging_ok || !cl.expiry_ok)) {
      showToast('Please verify all 3 checklist points before passing QC.', 'error');
      return;
    }
    if (status === 'FAILED' && !String(cl.notes || '').trim()) {
      showToast('Please enter failure notes before marking QC as Failed.', 'error');
      return;
    }

    try {
      setSubmitting(true);
      const res = await qcService.submitPreDispatch(order._id, {
        status,
        checklist: {
          quantity_verified: cl.quantity_verified,
          packaging_ok: cl.packaging_ok,
          expiry_ok: cl.expiry_ok,
        },
        notes: cl.notes,
        branch_id: order.dispatchBranchId || null,
      });
      if (res.data?.success) {
        showToast(res.data.message || `Pre-Dispatch QC ${status}`, status === 'PASSED' ? 'success' : 'info');
        if (status === 'PASSED' && res.data.qc) {
          setQcBillModalData(res.data.qc);
        }
        loadAllQcData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit Pre-Dispatch QC', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  // Open Inspect Return drawer/sheet
  const openInspectSheet = (qc) => {
    const defaultBranchId = qc.branch_id || branches.find((b) => b.isDefault)?._id || branches[0]?._id || '';
    setInspectTarget(qc);
    setInspectForm({
      branch_id: defaultBranchId,
      good_qty: String(qc.total_qty ?? ''),
      wasted_qty: '0',
      waste_reason: 'TRANSIT_DAMAGE',
      notes: qc.notes || '',
      proof_photo_url: '',
      signed_proof_url: '',
      local_preview_url: '',
    });
  };

  const handleProofUpload = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('Photo must be under 5 MB.', 'error');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const localDataUrl = reader.result;
      setInspectForm((prev) => ({ ...prev, local_preview_url: localDataUrl }));
      try {
        setUploadingProof(true);
        const res = await qcService.uploadProof({
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          dataBase64: localDataUrl,
        });
        if (res.data?.success) {
          setInspectForm((prev) => ({
            ...prev,
            proof_photo_url: res.data.proof_attachment_url,
            signed_proof_url: res.data.signed_proof_url,
          }));
          showToast('Damage proof photo uploaded.', 'success');
        }
      } catch (err) {
        showToast(err.response?.data?.message || 'Failed to upload photo', 'error');
      } finally {
        setUploadingProof(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const totalReturnedNum = Number(inspectTarget?.total_qty || 0);
  const goodNum = Number(inspectForm.good_qty || 0);
  const wastedNum = Number(inspectForm.wasted_qty || 0);
  const isQtyExactMatch =
    inspectTarget &&
    !isNaN(goodNum) &&
    !isNaN(wastedNum) &&
    goodNum >= 0 &&
    wastedNum >= 0 &&
    Math.abs(goodNum + wastedNum - totalReturnedNum) < 0.0001;

  const handleSubmitReturnInspect = async (e) => {
    e.preventDefault();
    if (!inspectTarget) return;
    if (!inspectForm.branch_id) {
      showToast('Please select which branch received this return.', 'error');
      return;
    }
    if (!isQtyExactMatch) {
      showToast(`Good (${goodNum}) + Wasted (${wastedNum}) must equal Total Returned (${totalReturnedNum}).`, 'error');
      return;
    }
    if (wastedNum > 0 && !inspectForm.waste_reason) {
      showToast('Please select a Waste Reason.', 'error');
      return;
    }

    try {
      setSubmitting(true);
      const res = await qcService.inspectReturn(inspectTarget._id, {
        branch_id: inspectForm.branch_id,
        good_qty: goodNum,
        wasted_qty: wastedNum,
        waste_reason: wastedNum > 0 ? inspectForm.waste_reason : '',
        notes: inspectForm.notes,
        proof_photo_url: inspectForm.proof_photo_url,
      });
      if (res.data?.success) {
        showToast(res.data.message || 'Return QC completed.', 'success');
        setInspectTarget(null);
        loadAllQcData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to submit Return QC', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const handleInitiateReturn = async (e) => {
    e.preventDefault();
    const qty = Number(initiateForm.total_qty);
    if (!qty || qty <= 0) {
      showToast('Please enter a valid returned quantity.', 'error');
      return;
    }
    try {
      setSubmitting(true);
      const res = await qcService.initiateReturn({
        dispatch_order_id: initiateForm.dispatch_order_id || null,
        branch_id: initiateForm.branch_id || null,
        product_id: initiateForm.product_id || null,
        product_name: initiateForm.product_name,
        total_qty: qty,
        notes: initiateForm.notes,
      });
      if (res.data?.success) {
        showToast(res.data.message || 'Return queued for inspection.', 'success');
        setInitiateOpen(false);
        setInitiateForm({
          dispatch_order_id: '',
          branch_id: '',
          product_id: '',
          product_name: '',
          total_qty: '',
          notes: '',
        });
        loadAllQcData();
      }
    } catch (err) {
      showToast(err.response?.data?.message || 'Failed to queue return', 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const resolveProofSrc = (url) => {
    if (!url) return '';
    return url.startsWith('http') ? url : `${API_ORIGIN}${url}`;
  };

  return (
    <div className="space-y-5 pb-20 md:pb-6">
      {/* Header & Prominent Dual-Workflow Toggle */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/70 to-slate-900 border border-indigo-500/25 rounded-3xl p-5 sm:p-6 shadow-xl space-y-5">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <div className="flex items-center gap-2 mb-1">
              <span className="px-2.5 py-0.5 rounded-full text-[10px] font-black uppercase tracking-wider bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                Quality Gate & Reverse Logistics
              </span>
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white flex items-center gap-2">
              <ClipboardCheck className="w-6 h-6 text-emerald-400 shrink-0" />
              <span>QC Pass & Return Inspection</span>
            </h2>
            <p className="text-xs text-slate-300 mt-0.5">
              Enforce Pre-Dispatch quality checks before shipment and segregate good vs. wasted returned stock per branch.
            </p>
          </div>

          <div className="flex items-center gap-2">
            <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
            <select
              value={selectedBranchFilter}
              onChange={(e) => setSelectedBranchFilter(e.target.value)}
              className="min-h-[44px] bg-slate-800/90 border border-slate-700 text-white text-xs font-bold rounded-xl px-3 py-2 focus:outline-none focus:ring-2 focus:ring-indigo-500"
            >
              <option value="">All Branches / Warehouses</option>
              {branches.map((b) => (
                <option key={b._id} value={b._id}>
                  {b.name}
                </option>
              ))}
            </select>
          </div>
        </div>

        {/* Two Prominent Toggle Action Buttons */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setActiveWorkflow('PRE_DISPATCH')}
            className={`min-h-[54px] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-left transition cursor-pointer active:scale-[0.99] ${
              activeWorkflow === 'PRE_DISPATCH'
                ? 'bg-gradient-to-r from-emerald-600 to-teal-600 border-emerald-400/50 text-white shadow-lg shadow-emerald-600/30'
                : 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-black truncate">Before Shipment</p>
                <p className="text-[11px] opacity-85 truncate">Pre-Dispatch QC Checklist</p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-black shrink-0 ${
                pendingPreCount > 0
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white/20 text-white'
              }`}
            >
              {pendingPreCount} Pending
            </span>
          </button>

          <button
            type="button"
            onClick={() => setActiveWorkflow('RETURN')}
            className={`min-h-[54px] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl border text-left transition cursor-pointer active:scale-[0.99] ${
              activeWorkflow === 'RETURN'
                ? 'bg-gradient-to-r from-rose-600 to-orange-600 border-rose-400/50 text-white shadow-lg shadow-rose-600/30'
                : 'bg-slate-800/70 hover:bg-slate-800 border-slate-700 text-slate-200'
            }`}
          >
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl bg-white/15 flex items-center justify-center shrink-0">
                <RotateCcw className="w-5 h-5" />
              </div>
              <div className="min-w-0">
                <p className="text-sm font-black truncate">After Shipment / Return</p>
                <p className="text-[11px] opacity-85 truncate">Damage & Return QC</p>
              </div>
            </div>
            <span
              className={`px-2.5 py-1 rounded-full text-xs font-black shrink-0 ${
                pendingReturnCount > 0
                  ? 'bg-amber-400 text-slate-950'
                  : 'bg-white/20 text-white'
              }`}
            >
              {pendingReturnCount} Pending
            </span>
          </button>
        </div>
      </div>

      {loading && (
        <div className="flex items-center justify-center py-8 text-xs font-bold text-slate-500 dark:text-slate-400 gap-2">
          <Loader2 className="w-4 h-4 animate-spin" />
          <span>Syncing QC queue...</span>
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 1: BEFORE SHIPMENT (PRE-DISPATCH QC)                           */}
      {/* ================================================================== */}
      {activeWorkflow === 'PRE_DISPATCH' && (
        <div className="space-y-6">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">
              Orders Awaiting Pre-Dispatch QC ({pendingOrders.length})
            </h3>
          </div>

          {pendingOrders.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center space-y-2">
              <CheckCircle2 className="w-10 h-10 text-emerald-500 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-white">All dispatch orders are QC cleared!</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                New dispatch orders will appear here for Pre-Dispatch QC before gate pass generation.
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
              {pendingOrders.map((ord) => {
                const cl = getChecklist(ord._id);
                const allChecked = cl.quantity_verified && cl.packaging_ok && cl.expiry_ok;
                const totalUnits = (ord.items || []).reduce((s, it) => s + (Number(it.quantity) || 0), 0);

                return (
                  <div
                    key={ord._id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 shadow-sm flex flex-col justify-between space-y-4"
                  >
                    <div className="space-y-3">
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <span className="font-mono text-xs font-black text-sky-600 dark:text-sky-400">
                            {ord.orderNumber}
                          </span>
                          <h4 className="text-sm font-extrabold text-slate-900 dark:text-white mt-0.5">
                            {ord.party?.name || 'Customer'}
                          </h4>
                        </div>
                        <span className="px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30 shrink-0">
                          QC Pending
                        </span>
                      </div>

                      <div className="bg-slate-50 dark:bg-slate-950/70 rounded-2xl p-3 text-xs space-y-1 border border-slate-100 dark:border-slate-800">
                        <div className="flex justify-between">
                          <span className="text-slate-500">Branch:</span>
                          <span className="font-bold text-slate-800 dark:text-slate-200">
                            {ord.dispatchBranch || 'Main Plant'}
                          </span>
                        </div>
                        <div className="flex justify-between">
                          <span className="text-slate-500">Total Qty:</span>
                          <span className="font-mono font-bold text-slate-800 dark:text-slate-200">
                            {totalUnits} ({ord.items?.length || 0} items)
                          </span>
                        </div>
                      </div>

                      {/* 3-Point QC Checklist (44px tap targets) */}
                      <div className="space-y-2">
                        {[
                          { key: 'quantity_verified', label: 'Quantity Verified' },
                          { key: 'packaging_ok', label: 'Packaging OK' },
                          { key: 'expiry_ok', label: 'Batch / Expiry OK' },
                        ].map((item) => {
                          const checked = Boolean(cl[item.key]);
                          return (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => toggleCheck(ord._id, item.key)}
                              className={`w-full min-h-[44px] flex items-center gap-3 px-3 py-2 rounded-xl border text-xs font-bold transition cursor-pointer ${
                                checked
                                  ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-400/50 text-emerald-700 dark:text-emerald-300'
                                  : 'bg-slate-50 dark:bg-slate-800/50 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                              }`}
                            >
                              {checked ? (
                                <CheckSquare className="w-4 h-4 text-emerald-500 shrink-0" />
                              ) : (
                                <Square className="w-4 h-4 text-slate-400 shrink-0" />
                              )}
                              <span>{item.label}</span>
                            </button>
                          );
                        })}
                      </div>

                      <input
                        type="text"
                        placeholder="QC notes (required if failing)..."
                        value={cl.notes}
                        onChange={(e) => setCheckNotes(ord._id, e.target.value)}
                        className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-indigo-500"
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-2 pt-1">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitPreDispatch(ord, 'FAILED')}
                        className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-rose-50 hover:bg-rose-100 dark:bg-rose-950/40 dark:hover:bg-rose-900/50 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-800/60 text-xs font-extrabold transition cursor-pointer disabled:opacity-50"
                      >
                        <XCircle className="w-4 h-4" />
                        <span>Fail QC</span>
                      </button>

                      <button
                        type="button"
                        disabled={submitting || !allChecked}
                        onClick={() => handleSubmitPreDispatch(ord, 'PASSED')}
                        className="min-h-[44px] flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-md shadow-emerald-600/20 transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                      >
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Pass QC</span>
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {/* Pre-Dispatch QC History */}
          {preDispatchHistory.length > 0 && (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-5 space-y-3">
              <h4 className="text-xs font-black uppercase tracking-wider text-slate-500 dark:text-slate-400">
                Recent Pre-Dispatch QC Logs
              </h4>
              {/* Mobile Cards (< 768px) */}
              <div className="md:hidden space-y-2.5">
                {preDispatchHistory.slice(0, 10).map((log) => (
                  <div
                    key={log._id}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 space-y-1.5 text-xs"
                  >
                    <div className="flex items-center justify-between">
                      <span className="font-mono font-bold text-sky-600 dark:text-sky-400">{log.order_number}</span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                          log.status === 'PASSED'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {log.status}
                      </span>
                    </div>
                    <div className="text-slate-500 dark:text-slate-400 flex justify-between">
                      <span>{log.branch_name || 'Main Plant'}</span>
                      <span>By {log.checked_by_name || 'Staff'}</span>
                    </div>
                    {log.notes && <p className="text-slate-600 dark:text-slate-300 italic">"{log.notes}"</p>}
                    {log.status === 'PASSED' && (
                      <button
                        type="button"
                        onClick={() => setQcBillModalData(log)}
                        className="mt-1 min-h-[38px] w-full inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                      >
                        <Printer className="w-3.5 h-3.5" />
                        <span>View / Print QC Bill {log.qc_certificate_number ? `(${log.qc_certificate_number})` : ''}</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
              {/* Desktop Table (>= 768px) */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left text-xs">
                  <thead>
                    <tr className="text-slate-500 border-b border-slate-200 dark:border-slate-800">
                      <th className="py-2.5 px-3">Order #</th>
                      <th className="py-2.5 px-3">Branch</th>
                      <th className="py-2.5 px-3">Qty</th>
                      <th className="py-2.5 px-3">Status</th>
                      <th className="py-2.5 px-3">Checked By</th>
                      <th className="py-2.5 px-3">Notes</th>
                      <th className="py-2.5 px-3 text-center">QC Bill</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {preDispatchHistory.slice(0, 15).map((log) => (
                      <tr key={log._id}>
                        <td className="py-2.5 px-3 font-mono font-bold text-sky-600 dark:text-sky-400">{log.order_number}</td>
                        <td className="py-2.5 px-3">{log.branch_name || 'Main Plant'}</td>
                        <td className="py-2.5 px-3 font-mono">{log.total_qty}</td>
                        <td className="py-2.5 px-3">
                          <span
                            className={`px-2 py-0.5 rounded-full text-[10px] font-black ${
                              log.status === 'PASSED'
                                ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {log.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-3">{log.checked_by_name || 'Staff'}</td>
                        <td className="py-2.5 px-3 text-slate-500">{log.notes || '—'}</td>
                        <td className="py-2.5 px-3 text-center">
                          {log.status === 'PASSED' ? (
                            <button
                              type="button"
                              onClick={() => setQcBillModalData(log)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-emerald-50 hover:bg-emerald-100 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800/50 text-[11px] font-bold cursor-pointer"
                            >
                              <Printer className="w-3.5 h-3.5" />
                              <span>{log.qc_certificate_number || 'QC Bill'}</span>
                            </button>
                          ) : (
                            <span className="text-slate-400">—</span>
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* TAB 2: AFTER SHIPMENT / RETURN (DAMAGE & RETURN QC)                */}
      {/* ================================================================== */}
      {activeWorkflow === 'RETURN' && (
        <div className="space-y-5">
          {/* Compact Branch Return Summary Strip */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Total Returned</p>
                <p className="text-xl font-black text-slate-900 dark:text-white font-mono mt-0.5">
                  {returnSummary.total_returned || 0}
                </p>
              </div>
              <Package className="w-6 h-6 text-indigo-500" />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-emerald-200 dark:border-emerald-900/50 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                  Good Stock
                </p>
                <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 font-mono mt-0.5">
                  {returnSummary.total_good || 0}
                </p>
              </div>
              <CheckCircle2 className="w-6 h-6 text-emerald-500" />
            </div>
            <div className="bg-white dark:bg-slate-900 border border-rose-200 dark:border-rose-900/50 rounded-2xl p-4 flex items-center justify-between">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-wider text-rose-600 dark:text-rose-400">
                  Wasted / Damaged
                </p>
                <p className="text-xl font-black text-rose-600 dark:text-rose-400 font-mono mt-0.5">
                  {returnSummary.total_wasted || 0}
                </p>
              </div>
              <AlertTriangle className="w-6 h-6 text-rose-500" />
            </div>
          </div>

          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <h3 className="text-sm font-black text-slate-800 dark:text-white uppercase tracking-wider">
              Return Inspection Queue ({returnList.length})
            </h3>
            <button
              type="button"
              onClick={() => setInitiateOpen(true)}
              className="min-h-[44px] inline-flex items-center justify-center gap-2 bg-gradient-to-r from-rose-600 to-orange-600 hover:from-rose-500 hover:to-orange-500 text-white text-xs font-extrabold px-4 py-2.5 rounded-2xl shadow-lg shadow-rose-600/25 transition cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              <span>Log Return for QC</span>
            </button>
          </div>

          {returnList.length === 0 ? (
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-10 text-center space-y-2">
              <RotateCcw className="w-10 h-10 text-slate-400 mx-auto" />
              <p className="text-sm font-bold text-slate-800 dark:text-white">No returned shipments in queue</p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Use "Log Return for QC" when returned goods arrive at a branch so they can be inspected before restocking.
              </p>
            </div>
          ) : (
            <>
              {/* Mobile Cards (< 768px) */}
              <div className="md:hidden grid grid-cols-1 gap-3">
                {returnList.map((qc) => (
                  <div
                    key={qc._id}
                    className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl p-4 space-y-3 shadow-sm"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div>
                        <p className="text-sm font-black text-slate-900 dark:text-white">{qc.product_name || 'Returned Goods'}</p>
                        <p className="text-[11px] font-mono text-slate-500">
                          {qc.order_number ? `Order ${qc.order_number} • ` : ''}
                          {qc.branch_name || 'Branch Pending'}
                        </p>
                      </div>
                      <span
                        className={`px-2.5 py-1 rounded-full text-[10px] font-black shrink-0 ${
                          qc.status === 'PENDING'
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                            : qc.status === 'PASSED'
                            ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                            : qc.status === 'PARTIAL'
                            ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                            : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {qc.status}
                      </span>
                    </div>

                    <div className="grid grid-cols-3 gap-2 text-center bg-slate-50 dark:bg-slate-950/70 rounded-2xl p-2.5 text-xs">
                      <div>
                        <span className="text-[10px] text-slate-400 block">Returned</span>
                        <span className="font-mono font-black">{qc.total_qty}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-emerald-500 block">Safe / Good</span>
                        <span className="font-mono font-black text-emerald-600 dark:text-emerald-400">{qc.good_qty}</span>
                      </div>
                      <div>
                        <span className="text-[10px] text-rose-500 block">Damaged</span>
                        <span className="font-mono font-black text-rose-600 dark:text-rose-400">{qc.wasted_qty}</span>
                      </div>
                    </div>

                    {qc.status !== 'PENDING' && (
                      <div className="text-[11px] text-slate-500 dark:text-slate-400 flex items-center justify-between px-1">
                        <span>Checked by: <strong className="text-slate-700 dark:text-slate-200">{qc.checked_by_name || 'Staff'}</strong></span>
                        {qc.waste_reason && <span>{qc.waste_reason}</span>}
                      </div>
                    )}

                    <div className="flex items-center gap-2">
                      {qc.status === 'PENDING' ? (
                        <button
                          type="button"
                          onClick={() => openInspectSheet(qc)}
                          className="flex-1 min-h-[44px] bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold rounded-xl transition cursor-pointer"
                        >
                          Inspect Return
                        </button>
                      ) : (
                        qc.signed_proof_url && (
                          <button
                            type="button"
                            onClick={() => setZoomProofUrl(resolveProofSrc(qc.signed_proof_url))}
                            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800 text-xs font-bold rounded-xl"
                          >
                            <Eye className="w-4 h-4" />
                            <span>View Damage Photo</span>
                          </button>
                        )
                      )}
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop Table (>= 768px) */}
              <div className="hidden md:block bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-xs">
                    <thead>
                      <tr className="bg-slate-50 dark:bg-slate-800/80 text-slate-600 dark:text-slate-300 font-extrabold border-b border-slate-200 dark:border-slate-800">
                        <th className="py-3.5 px-4">Product</th>
                        <th className="py-3.5 px-4">Order Ref</th>
                        <th className="py-3.5 px-4">Branch</th>
                        <th className="py-3.5 px-4 text-right">Returned</th>
                        <th className="py-3.5 px-4 text-right">Safe / Good</th>
                        <th className="py-3.5 px-4 text-right">Damaged / Wasted</th>
                        <th className="py-3.5 px-4">Waste Reason</th>
                        <th className="py-3.5 px-4">Checked By</th>
                        <th className="py-3.5 px-4">Status</th>
                        <th className="py-3.5 px-4 text-center">Action</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                      {returnList.map((qc) => (
                        <tr key={qc._id} className="hover:bg-slate-50 dark:hover:bg-slate-800/40">
                          <td className="py-3.5 px-4 font-bold text-slate-900 dark:text-white">
                            {qc.product_name || 'Returned Goods'}
                          </td>
                          <td className="py-3.5 px-4 font-mono text-sky-600 dark:text-sky-400">
                            {qc.order_number || '—'}
                          </td>
                          <td className="py-3.5 px-4">{qc.branch_name || 'Unassigned'}</td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold">{qc.total_qty}</td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            {qc.good_qty}
                          </td>
                          <td className="py-3.5 px-4 text-right font-mono font-bold text-rose-600 dark:text-rose-400">
                            {qc.wasted_qty}
                          </td>
                          <td className="py-3.5 px-4 text-slate-500">{qc.waste_reason || '—'}</td>
                          <td className="py-3.5 px-4 font-semibold text-slate-700 dark:text-slate-300">
                            {qc.checked_by_name || '—'}
                          </td>
                          <td className="py-3.5 px-4">
                            <span
                              className={`px-2.5 py-1 rounded-full text-[10px] font-black ${
                                qc.status === 'PENDING'
                                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400'
                                  : qc.status === 'PASSED'
                                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                                  : qc.status === 'PARTIAL'
                                  ? 'bg-indigo-500/15 text-indigo-600 dark:text-indigo-400'
                                  : 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                              }`}
                            >
                              {qc.status}
                            </span>
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            {qc.status === 'PENDING' ? (
                              <button
                                type="button"
                                onClick={() => openInspectSheet(qc)}
                                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white font-bold text-xs cursor-pointer"
                              >
                                Inspect Return
                              </button>
                            ) : qc.signed_proof_url ? (
                              <button
                                type="button"
                                onClick={() => setZoomProofUrl(resolveProofSrc(qc.signed_proof_url))}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold cursor-pointer"
                              >
                                <Eye className="w-3.5 h-3.5" />
                                <span>Photo</span>
                              </button>
                            ) : (
                              <span className="text-slate-400">—</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* ================================================================== */}
      {/* SLIDE-OVER DRAWER / MOBILE BOTTOM SHEET: INSPECT RETURN            */}
      {/* ================================================================== */}
      {inspectTarget && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end md:items-stretch md:justify-end"
          onClick={() => setInspectTarget(null)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-white dark:bg-slate-900 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 rounded-t-3xl md:rounded-none shadow-2xl flex flex-col max-h-[90vh] md:max-h-screen"
          >
            {/* Header */}
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800 shrink-0">
              <div>
                <h3 className="text-base font-black text-slate-900 dark:text-white">Inspect Returned Goods</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  {inspectTarget.product_name} {inspectTarget.order_number ? `• ${inspectTarget.order_number}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <form id="inspect-return-form" onSubmit={handleSubmitReturnInspect} className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Which branch received this return? *
                </label>
                <select
                  required
                  value={inspectForm.branch_id}
                  onChange={(e) => setInspectForm((p) => ({ ...p, branch_id: e.target.value }))}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                >
                  <option value="">Select Branch / Warehouse</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div className="bg-slate-100 dark:bg-slate-950 rounded-2xl p-3.5 flex items-center justify-between border border-slate-200 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-600 dark:text-slate-400">Total Returned Qty</span>
                <span className="text-lg font-black font-mono text-slate-900 dark:text-white">
                  {inspectTarget.total_qty} {inspectTarget.unit || 'Units'}
                </span>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-emerald-600 dark:text-emerald-400 mb-1.5">
                    Good / Resellable Qty *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    required
                    value={inspectForm.good_qty}
                    onChange={(e) => {
                      const g = e.target.value;
                      const gNum = Number(g);
                      const autoW = !isNaN(gNum) && g !== '' ? Math.max(0, totalReturnedNum - gNum) : inspectForm.wasted_qty;
                      setInspectForm((p) => ({ ...p, good_qty: g, wasted_qty: String(autoW) }));
                    }}
                    className="w-full min-h-[44px] bg-emerald-50/50 dark:bg-emerald-950/20 border border-emerald-400/50 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white"
                  />
                </div>
                <div>
                  <label className="block text-xs font-bold text-rose-600 dark:text-rose-400 mb-1.5">
                    Wasted / Damaged Qty *
                  </label>
                  <input
                    type="number"
                    step="any"
                    min="0"
                    inputMode="decimal"
                    required
                    value={inspectForm.wasted_qty}
                    onChange={(e) => {
                      const w = e.target.value;
                      const wNum = Number(w);
                      const autoG = !isNaN(wNum) && w !== '' ? Math.max(0, totalReturnedNum - wNum) : inspectForm.good_qty;
                      setInspectForm((p) => ({ ...p, wasted_qty: w, good_qty: String(autoG) }));
                    }}
                    className="w-full min-h-[44px] bg-rose-50/50 dark:bg-rose-950/20 border border-rose-400/50 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              {/* Real-Time Strict Match Indicator */}
              <div
                className={`rounded-xl px-3.5 py-2.5 text-xs font-bold flex items-center justify-between border ${
                  isQtyExactMatch
                    ? 'bg-emerald-50 dark:bg-emerald-950/30 border-emerald-300 dark:border-emerald-800 text-emerald-700 dark:text-emerald-300'
                    : 'bg-rose-50 dark:bg-rose-950/30 border-rose-300 dark:border-rose-800 text-rose-700 dark:text-rose-300'
                }`}
              >
                <span>Good + Wasted = {goodNum + wastedNum}</span>
                <span>{isQtyExactMatch ? 'Matches Total ✓' : `Must equal ${totalReturnedNum}`}</span>
              </div>

              {/* Waste Reason & Camera Upload revealed when Wasted Qty > 0 */}
              {wastedNum > 0 && (
                <div className="space-y-4 pt-1 border-t border-slate-200 dark:border-slate-800">
                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      Waste Reason *
                    </label>
                    <select
                      required
                      value={inspectForm.waste_reason}
                      onChange={(e) => setInspectForm((p) => ({ ...p, waste_reason: e.target.value }))}
                      className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs font-bold text-slate-900 dark:text-white"
                    >
                      {WASTE_REASONS.map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                      Damage Photo (Camera / Upload)
                    </label>
                    <label className="min-h-[54px] flex items-center justify-center gap-2 border-2 border-dashed border-slate-300 dark:border-slate-700 rounded-2xl p-3 text-xs font-bold text-slate-600 dark:text-slate-300 cursor-pointer hover:border-indigo-500 transition">
                      {uploadingProof ? (
                        <Loader2 className="w-4 h-4 animate-spin" />
                      ) : (
                        <Camera className="w-4 h-4 text-indigo-500" />
                      )}
                      <span>{inspectForm.signed_proof_url ? 'Photo Attached (Tap to replace)' : 'Take Photo or Choose Image'}</span>
                      <input
                        type="file"
                        accept="image/*"
                        capture="environment"
                        onChange={handleProofUpload}
                        className="hidden"
                      />
                    </label>
                    {(inspectForm.local_preview_url || inspectForm.signed_proof_url) && (
                      <img
                        src={inspectForm.local_preview_url || resolveProofSrc(inspectForm.signed_proof_url)}
                        alt="Damage proof"
                        className="mt-2 h-24 w-24 object-cover rounded-xl border border-slate-200 dark:border-slate-700"
                      />
                    )}
                  </div>
                </div>
              )}

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Notes</label>
                <textarea
                  rows={2}
                  value={inspectForm.notes}
                  onChange={(e) => setInspectForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Inspection remarks..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </form>

            {/* Sticky Bottom Submit Bar */}
            <div className="p-4 border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={() => setInspectTarget(null)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-600 dark:text-slate-300"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="inspect-return-form"
                disabled={submitting || !isQtyExactMatch || !inspectForm.branch_id}
                className="flex-1 min-h-[44px] rounded-xl bg-gradient-to-r from-indigo-600 to-blue-600 hover:from-indigo-500 hover:to-blue-500 text-white text-xs font-extrabold shadow-lg disabled:opacity-40 disabled:cursor-not-allowed cursor-pointer"
              >
                {submitting ? 'Saving...' : 'Complete Return QC'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ================================================================== */}
      {/* SLIDE-OVER DRAWER / MOBILE BOTTOM SHEET: LOG NEW RETURN            */}
      {/* ================================================================== */}
      {initiateOpen && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex items-end md:items-stretch md:justify-end"
          onClick={() => setInitiateOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full md:max-w-md bg-white dark:bg-slate-900 border-t md:border-t-0 md:border-l border-slate-200 dark:border-slate-800 rounded-t-3xl md:rounded-none shadow-2xl flex flex-col max-h-[90vh] md:max-h-screen"
          >
            <div className="flex items-center justify-between px-5 py-4 border-b border-slate-200 dark:border-slate-800">
              <h3 className="text-base font-black text-slate-900 dark:text-white">Log Returned Shipment</h3>
              <button
                type="button"
                onClick={() => setInitiateOpen(false)}
                className="min-w-[44px] min-h-[44px] flex items-center justify-center rounded-xl text-slate-400"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form id="initiate-return-form" onSubmit={handleInitiateReturn} className="flex-1 overflow-y-auto p-5 space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Linked Dispatch Order (Optional)
                </label>
                <select
                  value={initiateForm.dispatch_order_id}
                  onChange={(e) => setInitiateForm((p) => ({ ...p, dispatch_order_id: e.target.value }))}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="">-- Optional Order Reference --</option>
                  {ordersRef.map((o) => (
                    <option key={o._id} value={o._id}>
                      {o.orderNumber} {o.party?.name ? `(${o.party.name})` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Receiving Branch / Warehouse
                </label>
                <select
                  value={initiateForm.branch_id}
                  onChange={(e) => setInitiateForm((p) => ({ ...p, branch_id: e.target.value }))}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="">Select Branch (or assign during inspection)</option>
                  {branches.map((b) => (
                    <option key={b._id} value={b._id}>
                      {b.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Product *</label>
                <select
                  required
                  value={initiateForm.product_id}
                  onChange={(e) => {
                    const prod = products.find((x) => x._id === e.target.value);
                    setInitiateForm((p) => ({
                      ...p,
                      product_id: e.target.value,
                      product_name: prod?.productName || '',
                    }));
                  }}
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                >
                  <option value="">Select Returned Product</option>
                  {products.map((prod) => (
                    <option key={prod._id} value={prod._id}>
                      {prod.productName} ({prod.unit || 'Units'})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">
                  Returned Quantity *
                </label>
                <input
                  type="number"
                  step="any"
                  min="0.001"
                  inputMode="decimal"
                  required
                  value={initiateForm.total_qty}
                  onChange={(e) => setInitiateForm((p) => ({ ...p, total_qty: e.target.value }))}
                  placeholder="Enter returned quantity"
                  className="w-full min-h-[44px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-sm font-mono font-bold text-slate-900 dark:text-white"
                />
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 dark:text-slate-300 mb-1.5">Notes</label>
                <textarea
                  rows={2}
                  value={initiateForm.notes}
                  onChange={(e) => setInitiateForm((p) => ({ ...p, notes: e.target.value }))}
                  placeholder="Reason or transporter details..."
                  className="w-full bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 text-xs text-slate-900 dark:text-white"
                />
              </div>
            </form>

            <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center gap-3">
              <button
                type="button"
                onClick={() => setInitiateOpen(false)}
                className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="submit"
                form="initiate-return-form"
                disabled={submitting}
                className="flex-1 min-h-[44px] rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold cursor-pointer disabled:opacity-40"
              >
                {submitting ? 'Queuing...' : 'Add to Inspection Queue'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Proof Zoom Modal */}
      {zoomProofUrl && (
        <div
          className="fixed inset-0 z-50 bg-slate-950/90 flex items-center justify-center p-4"
          onClick={() => setZoomProofUrl('')}
        >
          <div className="relative max-w-2xl w-full" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              onClick={() => setZoomProofUrl('')}
              className="absolute -top-12 right-0 min-w-[44px] min-h-[44px] bg-white/10 text-white rounded-full flex items-center justify-center"
            >
              <X className="w-5 h-5" />
            </button>
            <img src={zoomProofUrl} alt="Damage proof full" className="w-full max-h-[80vh] object-contain rounded-2xl" />
          </div>
        </div>
      )}
      {/* QC Passed Certificate / Bill Modal */}
      <QcPassedBillModal
        isOpen={Boolean(qcBillModalData)}
        onClose={() => setQcBillModalData(null)}
        orderOrQc={qcBillModalData}
      />
    </div>
  );
};

export default QcPassPage;
