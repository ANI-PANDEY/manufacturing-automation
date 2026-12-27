import React, { useState, useEffect, useMemo } from 'react';
import {
  Warehouse,
  Plus,
  Save,
  Search,
  ArrowLeftRight,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Boxes,
  MapPin,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { operationsService } from '../services/api';

const WarehouseInventoryPage = ({ refreshTrigger }) => {
  const [activeSubTab, setActiveSubTab] = useState('matrix'); // 'matrix' | 'transfers' | 'warehouses'
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [warehouses, setWarehouses] = useState([]);
  const [items, setItems] = useState([]);
  const [transfers, setTransfers] = useState([]);
  const [editedStocks, setEditedStocks] = useState({}); // { `${itemType}:${itemId}`: { [whId]: qty } }
  const [dirtyKeys, setDirtyKeys] = useState(new Set());
  const [toast, setToast] = useState(null);

  // Filters
  const [warehouseFilter, setWarehouseFilter] = useState('ALL');
  const [typeFilter, setTypeFilter] = useState('ALL'); // 'ALL' | 'product' | 'raw_material'
  const [searchQuery, setSearchQuery] = useState('');

  // Add Warehouse Modal
  const [showAddWh, setShowAddWh] = useState(false);
  const [whForm, setWhForm] = useState({ name: '', code: '', city: '', address: '' });

  // Transfer Modal
  const [showTransferModal, setShowTransferModal] = useState(false);
  const [transferForm, setTransferForm] = useState({
    itemKey: '',
    fromWarehouseId: '',
    toWarehouseId: '',
    quantity: '',
    notes: '',
  });

  const showNotice = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [matrixRes, transferRes] = await Promise.all([
        operationsService.getInventoryMatrix(),
        operationsService.getTransfers(),
      ]);
      if (matrixRes.data?.success) {
        setWarehouses(matrixRes.data.warehouses || []);
        setItems(matrixRes.data.items || []);
        setEditedStocks({});
        setDirtyKeys(new Set());
      }
      if (transferRes.data?.success) {
        setTransfers(transferRes.data.transfers || []);
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to load multi-warehouse stock.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshTrigger]);

  const displayedWarehouses = useMemo(() => {
    if (warehouseFilter === 'ALL') return warehouses;
    return warehouses.filter((w) => String(w._id) === String(warehouseFilter));
  }, [warehouses, warehouseFilter]);

  const filteredItems = useMemo(() => {
    return items.filter((item) => {
      if (typeFilter !== 'ALL' && item.itemType !== typeFilter) return false;
      if (searchQuery.trim()) {
        const q = searchQuery.trim().toLowerCase();
        const match =
          (item.name || '').toLowerCase().includes(q) ||
          (item.sku || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [items, typeFilter, searchQuery]);

  const getCellQty = (item, whId) => {
    const key = `${item.itemType}:${item.itemId}`;
    if (editedStocks[key] && editedStocks[key][whId] !== undefined) {
      return editedStocks[key][whId];
    }
    return item.stocks?.[whId] ?? 0;
  };

  const handleQtyChange = (item, whId, rawValue) => {
    const key = `${item.itemType}:${item.itemId}`;
    const num = rawValue === '' ? '' : Math.max(0, Number(rawValue) || 0);
    setEditedStocks((prev) => ({
      ...prev,
      [key]: {
        ...(item.stocks || {}),
        ...(prev[key] || {}),
        [whId]: num,
      },
    }));
    setDirtyKeys((prev) => new Set(prev).add(key));
  };

  const handleSaveMatrix = async () => {
    if (dirtyKeys.size === 0) return;
    setSaving(true);
    try {
      const updates = Array.from(dirtyKeys).map((key) => {
        const [itemType, itemId] = key.split(':');
        const rowStocks = { ...(editedStocks[key] || {}) };
        Object.keys(rowStocks).forEach((k) => {
          rowStocks[k] = Math.max(0, Number(rowStocks[k]) || 0);
        });
        return { itemType, itemId, stocks: rowStocks };
      });
      const res = await operationsService.saveInventoryMatrix(updates);
      if (res.data?.success) {
        showNotice('success', 'Warehouse stock levels saved & synced!');
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to save stock changes.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportExcel = () => {
    const rows = filteredItems.map((item) => {
      const row = {
        Item: item.name,
        Type: item.itemType === 'product' ? 'Finished Product' : 'Raw Material',
        SKU: item.sku,
        Unit: item.unit,
      };
      warehouses.forEach((w) => {
        row[w.name] = Number(getCellQty(item, String(w._id))) || 0;
      });
      row['Total Stock'] = warehouses.reduce(
        (sum, w) => sum + (Number(getCellQty(item, String(w._id))) || 0),
        0
      );
      return row;
    });
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Warehouse Inventory');
    XLSX.writeFile(wb, `Sahajo_Multi_Warehouse_Inventory_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const handleCreateWarehouse = async (e) => {
    e.preventDefault();
    try {
      const res = await operationsService.createWarehouse(whForm);
      if (res.data?.success) {
        setWhForm({ name: '', code: '', city: '', address: '' });
        setShowAddWh(false);
        showNotice('success', `Branch / Warehouse "${res.data.warehouse.name}" added.`);
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to create warehouse.');
    }
  };

  const handleDeleteWarehouse = async (wh) => {
    try {
      const res = await operationsService.deleteWarehouse(wh._id);
      if (res.data?.success) {
        showNotice('success', `${wh.name} removed.`);
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to delete warehouse.');
    }
  };

  const handleCreateTransfer = async (e) => {
    e.preventDefault();
    if (!transferForm.itemKey) return;
    const [itemType, itemId] = transferForm.itemKey.split(':');
    try {
      const res = await operationsService.createTransfer({
        itemType,
        itemId,
        fromWarehouseId: transferForm.fromWarehouseId,
        toWarehouseId: transferForm.toWarehouseId,
        quantity: Number(transferForm.quantity),
        notes: transferForm.notes,
      });
      if (res.data?.success) {
        setShowTransferModal(false);
        setTransferForm({ itemKey: '', fromWarehouseId: '', toWarehouseId: '', quantity: '', notes: '' });
        showNotice('success', 'Stock transferred between warehouses successfully!');
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Transfer failed.');
    }
  };

  return (
    <div className="space-y-5">
      {/* Toast */}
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
            <Warehouse className="w-6 h-6 text-emerald-500" />
            <span>Multi-Warehouse / Branch Inventory</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track exact stock across every warehouse &amp; factory branch, update quantities inline, and transfer stock between branches.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setShowAddWh(true)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-emerald-500" />
            <span>Add Warehouse / Branch</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setTransferForm({
                itemKey: items[0] ? `${items[0].itemType}:${items[0].itemId}` : '',
                fromWarehouseId: warehouses[0]?._id || '',
                toWarehouseId: warehouses[1]?._id || warehouses[0]?._id || '',
                quantity: '',
                notes: '',
              });
              setShowTransferModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold shadow-md shadow-indigo-600/20 transition cursor-pointer"
          >
            <ArrowLeftRight className="w-3.5 h-3.5" />
            <span>Transfer Stock</span>
          </button>

          <button
            type="button"
            onClick={handleExportExcel}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Sub-navigation Tabs */}
      <div className="flex flex-wrap items-center gap-2 border-b border-slate-200 dark:border-slate-800 pb-3">
        {[
          { id: 'matrix', label: `Warehouse Stock Matrix (${items.length})`, icon: Boxes },
          { id: 'transfers', label: `Inventory Transfers (${transfers.length})`, icon: ArrowLeftRight },
          { id: 'warehouses', label: `Branches / Warehouses (${warehouses.length})`, icon: MapPin },
        ].map((tab) => {
          const Icon = tab.icon;
          const active = activeSubTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveSubTab(tab.id)}
              className={`inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl text-xs font-bold transition cursor-pointer ${
                active
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800'
              }`}
            >
              <Icon className="w-3.5 h-3.5" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: MATRIX */}
      {activeSubTab === 'matrix' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="p-4 border-b border-slate-200 dark:border-slate-800 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5 flex-1">
              <select
                value={warehouseFilter}
                onChange={(e) => setWarehouseFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
              >
                <option value="ALL">All Warehouses ({warehouses.length})</option>
                {warehouses.map((w) => (
                  <option key={w._id} value={w._id}>
                    {w.name}
                  </option>
                ))}
              </select>

              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
              >
                <option value="ALL">All Types</option>
                <option value="product">Finished Products</option>
                <option value="raw_material">Raw Materials</option>
              </select>

              <div className="relative flex-1 min-w-[200px] max-w-xs">
                <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Name or SKU / Batch..."
                  className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
                />
              </div>
            </div>

            <button
              type="button"
              onClick={handleSaveMatrix}
              disabled={dirtyKeys.size === 0 || saving}
              className={`inline-flex items-center gap-1.5 px-4 py-2 rounded-xl text-xs font-black transition cursor-pointer ${
                dirtyKeys.size > 0
                  ? 'bg-emerald-600 hover:bg-emerald-500 text-white shadow-lg shadow-emerald-600/25'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-400 cursor-not-allowed'
              }`}
            >
              <Save className="w-3.5 h-3.5" />
              <span>{saving ? 'Saving...' : dirtyKeys.size > 0 ? `Save (${dirtyKeys.size})` : 'Save'}</span>
            </button>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">SKU / Batch</th>
                  <th className="py-3 px-4">Unit</th>
                  {displayedWarehouses.map((w) => (
                    <th key={w._id} className="py-3 px-4 min-w-[130px]">
                      <div className="flex flex-col">
                        <span className="text-slate-800 dark:text-slate-200">{w.name}</span>
                        {w.city && <span className="text-[10px] font-medium text-slate-400 normal-case">{w.city}</span>}
                      </div>
                    </th>
                  ))}
                  <th className="py-3 px-4 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {loading ? (
                  <tr>
                    <td colSpan={4 + displayedWarehouses.length} className="py-10 text-center text-slate-400">
                      Loading multi-warehouse inventory...
                    </td>
                  </tr>
                ) : filteredItems.length === 0 ? (
                  <tr>
                    <td colSpan={4 + displayedWarehouses.length} className="py-10 text-center text-slate-400">
                      No products or raw materials found. Add items in Inventory & Stock first.
                    </td>
                  </tr>
                ) : (
                  filteredItems.map((item) => {
                    const rowTotal = warehouses.reduce(
                      (sum, w) => sum + (Number(getCellQty(item, String(w._id))) || 0),
                      0
                    );
                    return (
                      <tr key={`${item.itemType}:${item.itemId}`} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                        <td className="py-3 px-4">
                          <p className="font-bold text-slate-900 dark:text-white">{item.name}</p>
                          <span className="text-[10px] font-bold uppercase px-1.5 py-0.5 rounded bg-slate-100 dark:bg-slate-800 text-slate-500">
                            {item.itemType === 'product' ? 'Product' : 'Raw Material'}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-mono text-[11px] text-slate-600 dark:text-slate-300">
                          {item.sku}
                        </td>
                        <td className="py-3 px-4 text-slate-500">{item.unit}</td>
                        {displayedWarehouses.map((w) => {
                          const whId = String(w._id);
                          const val = getCellQty(item, whId);
                          return (
                            <td key={whId} className="py-2.5 px-4">
                              <input
                                type="number"
                                min="0"
                                step="any"
                                value={val}
                                onChange={(e) => handleQtyChange(item, whId, e.target.value)}
                                className="w-24 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                              />
                            </td>
                          );
                        })}
                        <td className="py-3 px-4 text-right font-black text-emerald-600 dark:text-emerald-400 tabular-nums">
                          {rowTotal} {item.unit}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: TRANSFERS */}
      {activeSubTab === 'transfers' && (
        <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                  <th className="py-3 px-4">Date</th>
                  <th className="py-3 px-4">Item</th>
                  <th className="py-3 px-4">From Warehouse</th>
                  <th className="py-3 px-4">To Warehouse</th>
                  <th className="py-3 px-4 text-right">Qty</th>
                  <th className="py-3 px-4">Notes</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {transfers.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-10 text-center text-slate-400">
                      No inter-warehouse transfers recorded yet.
                    </td>
                  </tr>
                ) : (
                  transfers.map((tr) => (
                    <tr key={tr._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                      <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                        {new Date(tr.transferDate).toLocaleDateString('en-IN')}
                      </td>
                      <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">{tr.itemName}</td>
                      <td className="py-3 px-4 text-rose-600 dark:text-rose-400 font-semibold">{tr.fromWarehouseName}</td>
                      <td className="py-3 px-4 text-emerald-600 dark:text-emerald-400 font-semibold">{tr.toWarehouseName}</td>
                      <td className="py-3 px-4 text-right font-black tabular-nums">
                        {tr.quantity} {tr.unit}
                      </td>
                      <td className="py-3 px-4 text-slate-500">{tr.notes || '-'}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 3: WAREHOUSES LIST */}
      {activeSubTab === 'warehouses' && (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
          {warehouses.map((w) => (
            <div
              key={w._id}
              className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 shadow-sm flex flex-col justify-between gap-3"
            >
              <div>
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[10px] font-black uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-600 dark:text-emerald-400">
                    {w.code || 'WH'}
                  </span>
                  {w.isDefault ? (
                    <span className="text-[10px] font-bold text-indigo-500">Default</span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleDeleteWarehouse(w)}
                      className="p-1 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                      title="Remove Warehouse"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <h3 className="text-base font-black text-slate-900 dark:text-white mt-2">{w.name}</h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                  {w.city || 'No city set'}
                </p>
                {w.address && <p className="text-[11px] text-slate-400 mt-1">{w.address}</p>}
              </div>
            </div>
          ))}
        </div>
      )}

      {/* ADD WAREHOUSE MODAL */}
      {showAddWh && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Add Warehouse / Factory Branch</h3>
              <button onClick={() => setShowAddWh(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateWarehouse} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Warehouse / Branch Name *</label>
                <input
                  required
                  value={whForm.name}
                  onChange={(e) => setWhForm({ ...whForm, name: e.target.value })}
                  placeholder="e.g. Pune Warehouse, Unit 2"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Short Code</label>
                  <input
                    value={whForm.code}
                    onChange={(e) => setWhForm({ ...whForm, code: e.target.value })}
                    placeholder="e.g. WH-02"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">City</label>
                  <input
                    value={whForm.city}
                    onChange={(e) => setWhForm({ ...whForm, city: e.target.value })}
                    placeholder="e.g. Pune"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Address</label>
                <input
                  value={whForm.address}
                  onChange={(e) => setWhForm({ ...whForm, address: e.target.value })}
                  placeholder="Industrial Area / Plot No"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowAddWh(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-emerald-600 text-white font-black cursor-pointer">
                  Create Warehouse
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* TRANSFER MODAL */}
      {showTransferModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Transfer Stock Between Warehouses</h3>
              <button onClick={() => setShowTransferModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreateTransfer} className="p-5 space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Select Item *</label>
                <select
                  required
                  value={transferForm.itemKey}
                  onChange={(e) => setTransferForm({ ...transferForm, itemKey: e.target.value })}
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                >
                  {items.map((it) => (
                    <option key={`${it.itemType}:${it.itemId}`} value={`${it.itemType}:${it.itemId}`}>
                      {it.name} ({it.sku}) — Total: {it.totalStock} {it.unit}
                    </option>
                  ))}
                </select>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">From Warehouse *</label>
                  <select
                    required
                    value={transferForm.fromWarehouseId}
                    onChange={(e) => setTransferForm({ ...transferForm, fromWarehouseId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">To Warehouse *</label>
                  <select
                    required
                    value={transferForm.toWarehouseId}
                    onChange={(e) => setTransferForm({ ...transferForm, toWarehouseId: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Quantity *</label>
                <input
                  type="number"
                  min="0.01"
                  step="any"
                  required
                  value={transferForm.quantity}
                  onChange={(e) => setTransferForm({ ...transferForm, quantity: e.target.value })}
                  placeholder="Enter quantity to transfer"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div>
                <label className="block font-bold mb-1">Notes</label>
                <input
                  value={transferForm.notes}
                  onChange={(e) => setTransferForm({ ...transferForm, notes: e.target.value })}
                  placeholder="Vehicle no / Reason"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowTransferModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-black cursor-pointer">
                  Transfer Now
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default WarehouseInventoryPage;
