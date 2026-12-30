import React, { useState } from 'react';
import { X, ScanLine, Camera, CheckCircle2, Loader2, Plus, Trash2 } from 'lucide-react';
import { aiService } from '../services/api';
import { useToast } from './ToastProvider';

const AiBillOcrModal = ({ isOpen, onClose, onConfirmImport }) => {
  const { showToast } = useToast();
  const [scanning, setScanning] = useState(false);
  const [fileName, setFileName] = useState('');
  const [extracted, setExtracted] = useState(null);

  if (!isOpen) return null;

  const handleFileChange = (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) {
      showToast('File must be under 5 MB.', 'error');
      return;
    }
    setFileName(file.name);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        setScanning(true);
        const res = await aiService.scanBill({
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          dataBase64: reader.result,
        });
        if (res.data?.success && res.data.extracted) {
          setExtracted(res.data.extracted);
          showToast('Bill scanned! Please verify the extracted fields below.', 'success');
        }
      } catch (err) {
        showToast(err.response?.data?.message || 'Failed to scan bill', 'error');
      } finally {
        setScanning(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const updateItem = (idx, field, val) => {
    setExtracted((prev) => {
      const nextItems = [...(prev.items || [])];
      const item = { ...nextItems[idx], [field]: val };
      if (field === 'quantity' || field === 'unit_price') {
        item.total = Math.round((Number(item.quantity) || 0) * (Number(item.unit_price) || 0) * 100) / 100;
      }
      nextItems[idx] = item;
      return { ...prev, items: nextItems };
    });
  };

  const addRow = () => {
    setExtracted((prev) => ({
      ...prev,
      items: [...(prev.items || []), { name: '', quantity: 1, unit_price: 0, total: 0 }],
    }));
  };

  const removeRow = (idx) => {
    setExtracted((prev) => ({
      ...prev,
      items: (prev.items || []).filter((_, i) => i !== idx),
    }));
  };

  const handleConfirm = () => {
    if (!extracted) return;
    onConfirmImport && onConfirmImport(extracted);
    showToast('Verified OCR items imported!', 'success');
    onClose();
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/80 backdrop-blur-sm flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full sm:max-w-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-t-3xl sm:rounded-3xl shadow-2xl overflow-hidden max-h-[92vh] flex flex-col"
      >
        <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between bg-gradient-to-r from-indigo-500/10 via-cyan-500/10 to-emerald-500/10">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-xl bg-indigo-500/20 text-indigo-600 dark:text-indigo-400 flex items-center justify-center">
              <ScanLine className="w-5 h-5" />
            </div>
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white">AI Bill &amp; Voucher OCR</h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Upload or snap a supplier bill, verify items, then import safely.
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

        <div className="p-5 overflow-y-auto space-y-4 flex-1">
          <label className="min-h-[84px] flex flex-col items-center justify-center gap-2 border-2 border-dashed border-indigo-300 dark:border-indigo-700/60 rounded-2xl p-4 cursor-pointer hover:bg-indigo-50/40 dark:hover:bg-indigo-950/20 transition">
            {scanning ? (
              <>
                <Loader2 className="w-6 h-6 text-indigo-500 animate-spin" />
                <span className="text-xs font-bold text-indigo-600 dark:text-indigo-400">
                  Scanning {fileName} with Sahajo AI...
                </span>
              </>
            ) : (
              <>
                <Camera className="w-6 h-6 text-indigo-500" />
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 text-center">
                  {fileName ? `Uploaded: ${fileName} (Tap to rescan)` : 'Tap to Capture Bill Photo or Upload PDF / Image (Max 5MB)'}
                </span>
              </>
            )}
            <input
              type="file"
              accept="image/*,application/pdf"
              capture="environment"
              onChange={handleFileChange}
              className="hidden"
            />
          </label>

          {extracted && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                <div>
                  <label className="block font-bold text-slate-500 mb-1">Vendor Name</label>
                  <input
                    type="text"
                    value={extracted.vendor_name || ''}
                    onChange={(e) => setExtracted((p) => ({ ...p, vendor_name: e.target.value }))}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-500 mb-1">Bill Number</label>
                  <input
                    type="text"
                    value={extracted.bill_number || ''}
                    onChange={(e) => setExtracted((p) => ({ ...p, bill_number: e.target.value }))}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 font-mono font-bold"
                  />
                </div>
                <div>
                  <label className="block font-bold text-slate-500 mb-1">Bill Date</label>
                  <input
                    type="date"
                    value={extracted.bill_date || ''}
                    onChange={(e) => setExtracted((p) => ({ ...p, bill_date: e.target.value }))}
                    className="w-full min-h-[40px] bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-1.5 font-mono"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Editable Extracted Items
                  </span>
                  <button
                    type="button"
                    onClick={addRow}
                    className="inline-flex items-center gap-1 text-xs font-bold text-indigo-600 dark:text-indigo-400 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>Add Row</span>
                  </button>
                </div>

                <div className="space-y-2">
                  {(extracted.items || []).map((it, idx) => (
                    <div
                      key={idx}
                      className="grid grid-cols-1 sm:grid-cols-12 gap-2 p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 items-center text-xs"
                    >
                      <div className="sm:col-span-5">
                        <input
                          type="text"
                          placeholder="Item Name"
                          value={it.name || ''}
                          onChange={(e) => updateItem(idx, 'name', e.target.value)}
                          className="w-full min-h-[38px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 font-bold"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          placeholder="Qty"
                          value={it.quantity ?? ''}
                          onChange={(e) => updateItem(idx, 'quantity', e.target.value)}
                          className="w-full min-h-[38px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2">
                        <input
                          type="number"
                          inputMode="decimal"
                          placeholder="Rate"
                          value={it.unit_price ?? ''}
                          onChange={(e) => updateItem(idx, 'unit_price', e.target.value)}
                          className="w-full min-h-[38px] bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-xl px-2.5 font-mono"
                        />
                      </div>
                      <div className="sm:col-span-2 font-mono font-black text-right px-1">
                        ₹{Number(it.total || 0).toLocaleString('en-IN')}
                      </div>
                      <div className="sm:col-span-1 text-right">
                        <button
                          type="button"
                          onClick={() => removeRow(idx)}
                          className="p-1.5 text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 rounded-lg cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>

        <div className="p-4 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-3 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-slate-200 dark:border-slate-700 text-xs font-bold cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!extracted || scanning}
            onClick={handleConfirm}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-40 cursor-pointer"
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>Confirm &amp; Import</span>
          </button>
        </div>
      </div>
    </div>
  );
};

export default AiBillOcrModal;
