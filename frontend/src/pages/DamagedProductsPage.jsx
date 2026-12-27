import React, { useState, useEffect, useMemo } from 'react';
import {
  AlertOctagon,
  Plus,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
  Search,
} from 'lucide-react';
import { operationsService } from '../services/api';
import { formatCurrency } from '../utils/exportUtils';

const DamagedProductsPage = ({ refreshTrigger }) => {
  const [records, setRecords] = useState([]);
  const [items, setItems] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState('');
  const [toast, setToast] = useState(null);

  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    itemKey: '',
    warehouseId: '',
    quantity: '',
    reason: 'Transit Damage',
    estimatedLoss: '',
    deductFromStock: true,
    notes: '',
  });

  const showNotice = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [dmgRes, matrixRes] = await Promise.all([
        operationsService.getDamagedRecords(),
        operationsService.getInventoryMatrix(),
      ]);
      if (dmgRes.data?.success) setRecords(dmgRes.data.records || []);
      if (matrixRes.data?.success) {
        setItems(matrixRes.data.items || []);
        setWarehouses(matrixRes.data.warehouses || []);
      }
    } catch (err) {
      showNotice('error', 'Failed to load damaged records.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshTrigger]);

  const filteredRecords = useMemo(() => {
    if (!search.trim()) return records;
    const q = search.trim().toLowerCase();
    return records.filter(
      (r) =>
        (r.itemName || '').toLowerCase().includes(q) ||
        (r.warehouseName || '').toLowerCase().includes(q) ||
        (r.reason || '').toLowerCase().includes(q)
    );
  }, [records, search]);

  const totalLoss = useMemo(
    () => records.reduce((sum, r) => sum + (Number(r.estimatedLoss) || 0), 0),
    [records]
  );

  const handleCreate = async (e) => {
    e.preventDefault();
    const selectedItem = items.find((i) => `${i.itemType}:${i.itemId}` === form.itemKey);
    const selectedWh = warehouses.find((w) => String(w._id) === String(form.warehouseId));
    try {
      const res = await operationsService.createDamagedRecord({
        itemType: selectedItem?.itemType || 'product',
        itemId: selectedItem?.itemId || null,
        itemName: selectedItem?.name || 'Custom Item',
        sku: selectedItem?.sku || '',
        unit: selectedItem?.unit || 'Units',
        warehouseId: selectedWh?._id || null,
        warehouseName: selectedWh?.name || 'Main Plant',
        quantity: Number(form.quantity),
        reason: form.reason,
        estimatedLoss: Number(form.estimatedLoss) || 0,
        deductFromStock: form.deductFromStock,
        notes: form.notes,
      });
      if (res.data?.success) {
        setShowModal(false);
        showNotice('success', 'Damaged stock record logged.');
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to log damaged product.');
    }
  };

  const handleDelete = async (id) => {
    try {
      await operationsService.deleteDamagedRecord(id);
      showNotice('success', 'Record removed.');
      await loadData();
    } catch (err) {
      showNotice('error', 'Failed to delete record.');
    }
  };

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

      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <AlertOctagon className="w-6 h-6 text-rose-500" />
            <span>Damaged Products &amp; Shrinkage</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Record damaged, spoiled, or rejected stock per warehouse and automatically adjust available inventory.
          </p>
        </div>

        <button
          type="button"
          onClick={() => {
            setForm({
              itemKey: items[0] ? `${items[0].itemType}:${items[0].itemId}` : '',
              warehouseId: warehouses[0]?._id || '',
              quantity: '',
              reason: 'Transit Damage',
              estimatedLoss: '',
              deductFromStock: true,
              notes: '',
            });
            setShowModal(true);
          }}
          className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-black shadow-md shadow-rose-600/20 transition cursor-pointer"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>Report Damaged Stock</span>
        </button>
      </div>

      {/* Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Incidents</p>
          <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{records.length}</p>
        </div>
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4">
          <p className="text-[11px] font-bold uppercase text-slate-400">Total Estimated Loss</p>
          <p className="text-2xl font-black text-rose-600 dark:text-rose-400 mt-1">{formatCurrency(totalLoss)}</p>
        </div>
      </div>

      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800">
          <div className="relative max-w-xs">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search item, warehouse, or reason..."
              className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-rose-500"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">Date</th>
                <th className="py-3 px-4">Item</th>
                <th className="py-3 px-4">Warehouse</th>
                <th className="py-3 px-4">Damaged Qty</th>
                <th className="py-3 px-4">Reason</th>
                <th className="py-3 px-4 text-right">Est. Loss</th>
                <th className="py-3 px-4">Stock Deducted</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">Loading damaged records...</td>
                </tr>
              ) : filteredRecords.length === 0 ? (
                <tr>
                  <td colSpan={8} className="py-10 text-center text-slate-400">
                    No damaged product records found.
                  </td>
                </tr>
              ) : (
                filteredRecords.map((r) => (
                  <tr key={r._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                      {new Date(r.reportedDate).toLocaleDateString('en-IN')}
                    </td>
                    <td className="py-3 px-4">
                      <p className="font-bold text-slate-900 dark:text-white">{r.itemName}</p>
                      {r.sku && <p className="text-[10px] font-mono text-slate-400">{r.sku}</p>}
                    </td>
                    <td className="py-3 px-4 font-semibold text-indigo-600 dark:text-indigo-400">{r.warehouseName}</td>
                    <td className="py-3 px-4 font-black text-rose-600 dark:text-rose-400">
                      {r.quantity} {r.unit}
                    </td>
                    <td className="py-3 px-4">
                      <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-rose-500/10 text-rose-600 dark:text-rose-400">
                        {r.reason}
                      </span>
                    </td>
                    <td className="py-3 px-4 text-right font-mono font-bold">{formatCurrency(r.estimatedLoss || 0)}</td>
                    <td className="py-3 px-4">{r.deductedFromStock ? 'Yes' : 'No'}</td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(r._id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Report Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Report Damaged Stock</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Select Item *</label>
                <select
                  required
                  value={form.itemKey}
                  onChange={(e) => setForm({ ...form, itemKey: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {items.map((it) => (
                    <option key={`${it.itemType}:${it.itemId}`} value={`${it.itemType}:${it.itemId}`}>
                      {it.name} ({it.sku})
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Warehouse *</label>
                  <select
                    required
                    value={form.warehouseId}
                    onChange={(e) => setForm({ ...form, warehouseId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Damaged Quantity *</label>
                  <input
                    type="number"
                    min="0.01"
                    step="any"
                    required
                    value={form.quantity}
                    onChange={(e) => setForm({ ...form, quantity: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Reason</label>
                  <select
                    value={form.reason}
                    onChange={(e) => setForm({ ...form, reason: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="Transit Damage">Transit Damage</option>
                    <option value="Manufacturing Defect">Manufacturing Defect</option>
                    <option value="Moisture / Spoilage">Moisture / Spoilage</option>
                    <option value="Expired">Expired</option>
                    <option value="Handling Loss">Handling Loss</option>
                    <option value="Other">Other</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Estimated Loss (₹)</label>
                  <input
                    type="number"
                    min="0"
                    value={form.estimatedLoss}
                    onChange={(e) => setForm({ ...form, estimatedLoss: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <label className="flex items-center gap-2 font-bold text-slate-700 dark:text-slate-300 cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={form.deductFromStock}
                  onChange={(e) => setForm({ ...form, deductFromStock: e.target.checked })}
                />
                <span>Automatically deduct quantity from this warehouse&apos;s stock</span>
              </label>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-rose-600 text-white font-black cursor-pointer">
                  Save Record
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default DamagedProductsPage;
