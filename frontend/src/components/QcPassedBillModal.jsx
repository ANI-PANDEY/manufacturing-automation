import React from 'react';
import { X, Printer, CheckCircle2, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';

const QcPassedBillModal = ({ isOpen, onClose, orderOrQc }) => {
  const { user } = useAuth();
  if (!isOpen || !orderOrQc) return null;

  // Support either an Order object or a QualityCheck log object
  const isOrderObj = Boolean(orderOrQc.orderNumber);
  const linkedOrder = isOrderObj ? orderOrQc : orderOrQc.dispatch_order_id || {};

  const orderNumber = isOrderObj
    ? orderOrQc.orderNumber
    : orderOrQc.order_number || linkedOrder?.orderNumber || '—';
  const partyName = linkedOrder?.party?.name || orderOrQc.partyName || 'Customer / B2B Party';
  const branchName = isOrderObj
    ? orderOrQc.dispatchBranch || 'Main Plant'
    : orderOrQc.branch_name || linkedOrder?.dispatchBranch || 'Main Plant';
  const certNumber = orderOrQc.qc_certificate_number || 'QC-PASSED';
  const passedAt = orderOrQc.qc_passed_at || orderOrQc.inspected_at || orderOrQc.updated_at || new Date();
  const checkedBy = orderOrQc.pre_dispatch_qc_by || orderOrQc.checked_by_name || 'Authorized QC Inspector';
  const notes = orderOrQc.pre_dispatch_qc_notes || orderOrQc.notes || '';
  const items = linkedOrder?.items || orderOrQc.items || [];
  const totalQty =
    items.length > 0
      ? items.reduce((s, it) => s + (Number(it.quantity) || 0), 0)
      : Number(orderOrQc.total_qty || 0);

  const checklist = orderOrQc.checklist_json || {
    quantity_verified: true,
    packaging_ok: true,
    expiry_ok: true,
  };

  const companyName = user?.companyName || user?.company_name || 'Sahajo Manufacturing ERP';

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-6 overflow-y-auto print:bg-white print:p-0"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden print:shadow-none print:border-0 print:rounded-none"
      >
        {/* Top Action Bar (hidden on print) */}
        <div className="flex items-center justify-between px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/60 print:hidden">
          <div className="flex items-center gap-2 text-emerald-600 dark:text-emerald-400 font-black text-xs uppercase tracking-wider">
            <ShieldCheck className="w-4 h-4" />
            <span>QC Passed Certificate / Bill</span>
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => window.print()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shadow-md cursor-pointer"
            >
              <Printer className="w-4 h-4" />
              <span>Print QC Bill</span>
            </button>
            <button
              type="button"
              onClick={onClose}
              className="min-w-[40px] min-h-[40px] flex items-center justify-center rounded-xl text-slate-400 hover:text-slate-700 dark:hover:text-white"
            >
              <X className="w-5 h-5" />
            </button>
          </div>
        </div>

        {/* Printable QC Certificate Body */}
        <div className="p-6 sm:p-8 space-y-6 text-slate-900 dark:text-slate-100 print:text-black">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-4 border-b-2 border-emerald-500 pb-4">
            <div>
              <p className="text-[10px] font-black uppercase tracking-widest text-emerald-600 dark:text-emerald-400">
                Pre-Dispatch Quality Clearance
              </p>
              <h2 className="text-xl sm:text-2xl font-black mt-0.5">{companyName}</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                Branch / Plant: <strong className="text-slate-800 dark:text-slate-200">{branchName}</strong>
              </p>
            </div>
            <div className="sm:text-right">
              <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 text-xs font-black">
                <CheckCircle2 className="w-4 h-4" />
                <span>QC PASSED</span>
              </div>
              <p className="font-mono text-sm font-black mt-2">{certNumber}</p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                {new Date(passedAt).toLocaleString('en-IN')}
              </p>
            </div>
          </div>

          {/* Shipment & Inspector Details */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 bg-slate-50 dark:bg-slate-950/60 p-4 rounded-2xl border border-slate-200 dark:border-slate-800 text-xs">
            <div className="space-y-1">
              <p className="text-slate-500">Dispatch Order #</p>
              <p className="font-mono font-black text-sm text-sky-600 dark:text-sky-400">{orderNumber}</p>
              <p className="text-slate-500 pt-1">Customer / Party</p>
              <p className="font-bold">{partyName}</p>
            </div>
            <div className="space-y-1">
              <p className="text-slate-500">Inspected & Cleared By</p>
              <p className="font-black text-sm">{checkedBy}</p>
              <p className="text-slate-500 pt-1">Total Cleared Quantity</p>
              <p className="font-mono font-black">{totalQty} Units</p>
            </div>
          </div>

          {/* 3-Point QC Checklist */}
          <div>
            <h3 className="text-xs font-black uppercase tracking-wider text-slate-500 mb-2">
              3-Point Inspection Checklist
            </h3>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 text-xs">
              {[
                { label: 'Quantity Verified', ok: checklist.quantity_verified !== false },
                { label: 'Packaging OK', ok: checklist.packaging_ok !== false },
                { label: 'Batch / Expiry OK', ok: checklist.expiry_ok !== false },
              ].map((c) => (
                <div
                  key={c.label}
                  className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-300 dark:border-emerald-800 text-emerald-800 dark:text-emerald-300 font-bold"
                >
                  <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
                  <span>{c.label}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Items Breakdown */}
          {items.length > 0 && (
            <div className="border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 font-extrabold">
                    <th className="py-2.5 px-3">#</th>
                    <th className="py-2.5 px-3">Product / Item</th>
                    <th className="py-2.5 px-3 text-right">Cleared Qty</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {items.map((it, i) => (
                    <tr key={i}>
                      <td className="py-2 px-3 font-mono text-slate-400">{i + 1}</td>
                      <td className="py-2 px-3 font-bold">{it.productName}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {it.quantity} {it.unit || 'Units'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}

          {notes && (
            <div className="text-xs bg-slate-50 dark:bg-slate-950/50 p-3 rounded-xl border border-slate-200 dark:border-slate-800">
              <span className="font-bold text-slate-500">QC Remarks: </span>
              <span>{notes}</span>
            </div>
          )}

          {/* Signature Footer */}
          <div className="flex items-end justify-between pt-4 border-t border-slate-200 dark:border-slate-800 text-xs">
            <div>
              <p className="text-slate-500">Generated by Sahajo ERP Quality Gate</p>
              <p className="font-mono text-[11px] text-slate-400">{certNumber}</p>
            </div>
            <div className="text-right">
              <p className="font-black text-emerald-600 dark:text-emerald-400">PASSED FOR SHIPMENT</p>
              <p className="text-[11px] text-slate-500 mt-1">Inspector: {checkedBy}</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default QcPassedBillModal;
