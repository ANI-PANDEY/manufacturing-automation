import React, { useState, useEffect, useMemo } from 'react';
import {
  Truck,
  Plus,
  Search,
  Download,
  Trash2,
  CheckCircle2,
  AlertCircle,
  X,
} from 'lucide-react';
import * as XLSX from 'xlsx';
import { operationsService, partyService } from '../services/api';

const PurchaseShipmentsPage = ({ refreshTrigger }) => {
  const [shipments, setShipments] = useState([]);
  const [vendors, setVendors] = useState([]);
  const [warehouses, setWarehouses] = useState([]);
  const [loading, setLoading] = useState(true);
  const [toast, setToast] = useState(null);

  // Filters matching screenshot
  const [statusTab, setStatusTab] = useState('All'); // 'All' | 'In Transit' | 'Receiving' | 'Received'
  const [vendorFilter, setVendorFilter] = useState('ALL');
  const [poSearch, setPoSearch] = useState('');

  // Add Shipment Modal
  const [showModal, setShowModal] = useState(false);
  const [form, setForm] = useState({
    poNumber: '',
    trackingId: '',
    courier: '',
    vendorId: '',
    vendorName: '',
    warehouseId: '',
    warehouseName: '',
    shipmentStatus: 'In Transit',
    shippedDate: new Date().toISOString().slice(0, 10),
    notes: '',
  });

  const showNotice = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadData = async () => {
    setLoading(true);
    try {
      const [shipRes, partyRes, whRes] = await Promise.all([
        operationsService.getShipments(),
        partyService.getAll(),
        operationsService.getWarehouses(),
      ]);
      if (shipRes.data?.success) setShipments(shipRes.data.shipments || []);
      if (partyRes.data?.success) {
        const allParties = partyRes.data.parties || [];
        setVendors(allParties.filter((p) => p.type === 'VENDOR' || p.type === 'BOTH' || !p.type));
      }
      if (whRes.data?.success) setWarehouses(whRes.data.warehouses || []);
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to load shipments.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadData();
  }, [refreshTrigger]);

  const counts = useMemo(() => {
    return {
      All: shipments.length,
      'In Transit': shipments.filter((s) => s.shipmentStatus === 'In Transit').length,
      Receiving: shipments.filter((s) => s.shipmentStatus === 'Receiving').length,
      Received: shipments.filter((s) => s.shipmentStatus === 'Received').length,
    };
  }, [shipments]);

  const filteredShipments = useMemo(() => {
    return shipments.filter((s) => {
      if (statusTab !== 'All' && s.shipmentStatus !== statusTab) return false;
      if (vendorFilter !== 'ALL' && s.vendorName !== vendorFilter) return false;
      if (poSearch.trim()) {
        const q = poSearch.trim().toLowerCase();
        const match =
          (s.poNumber || '').toLowerCase().includes(q) ||
          (s.trackingId || '').toLowerCase().includes(q) ||
          (s.courier || '').toLowerCase().includes(q);
        if (!match) return false;
      }
      return true;
    });
  }, [shipments, statusTab, vendorFilter, poSearch]);

  const handleCreate = async (e) => {
    e.preventDefault();
    try {
      const res = await operationsService.createShipment(form);
      if (res.data?.success) {
        setShowModal(false);
        setForm({
          poNumber: '',
          trackingId: '',
          courier: '',
          vendorId: '',
          vendorName: '',
          warehouseId: warehouses[0]?._id || '',
          warehouseName: warehouses[0]?.name || 'Main Plant',
          shipmentStatus: 'In Transit',
          shippedDate: new Date().toISOString().slice(0, 10),
          notes: '',
        });
        showNotice('success', 'Purchase shipment added.');
        await loadData();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to add shipment.');
    }
  };

  const handleStatusChange = async (id, nextStatus) => {
    try {
      const res = await operationsService.updateShipmentStatus(id, { shipmentStatus: nextStatus });
      if (res.data?.success) {
        showNotice('success', `Shipment marked as ${nextStatus}.`);
        await loadData();
      }
    } catch (err) {
      showNotice('error', 'Failed to update shipment status.');
    }
  };

  const handleDelete = async (id) => {
    try {
      await operationsService.deleteShipment(id);
      showNotice('success', 'Shipment removed.');
      await loadData();
    } catch (err) {
      showNotice('error', 'Failed to delete shipment.');
    }
  };

  const handleExport = () => {
    const rows = filteredShipments.map((s) => ({
      'PO #': s.poNumber,
      'Tracking ID': s.trackingId,
      Courier: s.courier,
      Vendor: s.vendorName,
      Warehouse: s.warehouseName,
      'Shipment Status': s.shipmentStatus,
      'PO Fulfillment': s.poFulfillment,
      'Shipped Date': s.shippedDate ? new Date(s.shippedDate).toLocaleDateString('en-IN') : '-',
    }));
    const ws = XLSX.utils.json_to_sheet(rows);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Purchase Shipments');
    XLSX.writeFile(wb, `Sahajo_Purchase_Shipments_${new Date().toISOString().slice(0, 10)}.xlsx`);
  };

  const renderBadge = (status) => {
    if (status === 'Received') {
      return (
        <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-black bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30">
          Received
        </span>
      );
    }
    if (status === 'Receiving') {
      return (
        <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-black bg-sky-500/15 text-sky-600 dark:text-sky-400 border border-sky-500/30">
          Receiving
        </span>
      );
    }
    return (
      <span className="inline-flex px-2.5 py-0.5 rounded-full text-[10px] font-black bg-amber-500/15 text-amber-600 dark:text-amber-400 border border-amber-500/30">
        {status}
      </span>
    );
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

      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
            <Truck className="w-6 h-6 text-indigo-500" />
            <span>Purchase Shipments</span>
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Track incoming vendor POs, courier/lorry tracking IDs, and warehouse receiving status.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setForm({
                poNumber: `PO-${Math.floor(1000 + Math.random() * 9000)}`,
                trackingId: '',
                courier: 'Truck / Transport',
                vendorId: vendors[0]?._id || '',
                vendorName: vendors[0]?.name || '',
                warehouseId: warehouses[0]?._id || '',
                warehouseName: warehouses[0]?.name || 'Main Plant',
                shipmentStatus: 'In Transit',
                shippedDate: new Date().toISOString().slice(0, 10),
                notes: '',
              });
              setShowModal(true);
            }}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-black shadow-md shadow-indigo-600/20 transition cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Shipment</span>
          </button>

          <button
            type="button"
            onClick={handleExport}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            <span>Export</span>
          </button>
        </div>
      </div>

      {/* Card */}
      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-sm overflow-hidden">
        <div className="p-4 border-b border-slate-200 dark:border-slate-800 space-y-4">
          {/* Status Tabs */}
          <div className="flex flex-wrap gap-4 border-b border-slate-100 dark:border-slate-800 pb-2 text-xs font-bold">
            {['All', 'In Transit', 'Receiving', 'Received'].map((tab) => (
              <button
                key={tab}
                type="button"
                onClick={() => setStatusTab(tab)}
                className={`pb-2 border-b-2 transition cursor-pointer ${
                  statusTab === tab
                    ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
                }`}
              >
                {tab} ({counts[tab]})
              </button>
            ))}
          </div>

          {/* Filters */}
          <div className="flex flex-wrap items-center gap-3">
            <select
              value={vendorFilter}
              onChange={(e) => setVendorFilter(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs font-bold"
            >
              <option value="ALL">Select a vendor (All)</option>
              {Array.from(new Set(shipments.map((s) => s.vendorName))).map((vName) => (
                <option key={vName} value={vName}>{vName}</option>
              ))}
            </select>

            <div className="relative flex-1 min-w-[180px] max-w-xs">
              <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-2.5" />
              <input
                type="text"
                value={poSearch}
                onChange={(e) => setPoSearch(e.target.value)}
                placeholder="PO # or Tracking ID..."
                className="w-full pl-9 pr-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-xs focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
            </div>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-xs">
            <thead>
              <tr className="bg-slate-50 dark:bg-slate-950/60 border-b border-slate-200 dark:border-slate-800 text-[11px] font-black uppercase text-slate-500">
                <th className="py-3 px-4">PO #</th>
                <th className="py-3 px-4">Tracking ID</th>
                <th className="py-3 px-4">Courier</th>
                <th className="py-3 px-4">Vendor</th>
                <th className="py-3 px-4">Warehouse</th>
                <th className="py-3 px-4">Shipment Status</th>
                <th className="py-3 px-4">PO Fulfillment</th>
                <th className="py-3 px-4">Shipped</th>
                <th className="py-3 px-4 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
              {loading ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">Loading purchase shipments...</td>
                </tr>
              ) : filteredShipments.length === 0 ? (
                <tr>
                  <td colSpan={9} className="py-10 text-center text-slate-400">
                    No purchase shipments recorded yet. Click "Add Shipment" to track an incoming PO.
                  </td>
                </tr>
              ) : (
                filteredShipments.map((s) => (
                  <tr key={s._id} className="hover:bg-slate-50/70 dark:hover:bg-slate-800/40">
                    <td className="py-3 px-4 font-mono font-bold text-slate-900 dark:text-white">{s.poNumber}</td>
                    <td className="py-3 px-4 font-mono text-slate-600 dark:text-slate-300">{s.trackingId}</td>
                    <td className="py-3 px-4 font-semibold text-slate-700 dark:text-slate-200">{s.courier}</td>
                    <td className="py-3 px-4 font-bold text-slate-900 dark:text-white">{s.vendorName}</td>
                    <td className="py-3 px-4 font-semibold text-indigo-600 dark:text-indigo-400">{s.warehouseName}</td>
                    <td className="py-3 px-4">
                      <select
                        value={s.shipmentStatus}
                        onChange={(e) => handleStatusChange(s._id, e.target.value)}
                        className="px-2 py-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800 text-[11px] font-bold cursor-pointer"
                      >
                        <option value="In Transit">In Transit</option>
                        <option value="Receiving">Receiving</option>
                        <option value="Received">Received</option>
                      </select>
                    </td>
                    <td className="py-3 px-4">{renderBadge(s.poFulfillment)}</td>
                    <td className="py-3 px-4 font-mono text-[11px] text-slate-500">
                      {s.shippedDate ? new Date(s.shippedDate).toLocaleDateString('en-IN') : '-'}
                    </td>
                    <td className="py-3 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => handleDelete(s._id)}
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 cursor-pointer"
                        title="Delete Shipment"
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

      {/* Add Shipment Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4">
          <div className="w-full max-w-md bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl overflow-hidden">
            <div className="px-5 py-4 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between">
              <h3 className="text-sm font-black text-slate-900 dark:text-white">Add Purchase Shipment</h3>
              <button onClick={() => setShowModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={handleCreate} className="p-5 space-y-3 text-xs">
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">PO # *</label>
                  <input
                    required
                    value={form.poNumber}
                    onChange={(e) => setForm({ ...form, poNumber: e.target.value })}
                    placeholder="e.g. PO-4106"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Tracking ID / LR No</label>
                  <input
                    value={form.trackingId}
                    onChange={(e) => setForm({ ...form, trackingId: e.target.value })}
                    placeholder="e.g. NO_TRACKING"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Courier / Transport</label>
                  <input
                    value={form.courier}
                    onChange={(e) => setForm({ ...form, courier: e.target.value })}
                    placeholder="Truck / Train / Courier"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Destination Warehouse</label>
                  <select
                    value={form.warehouseId}
                    onChange={(e) => {
                      const wh = warehouses.find((w) => String(w._id) === e.target.value);
                      setForm({ ...form, warehouseId: e.target.value, warehouseName: wh?.name || 'Main Plant' });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    {warehouses.map((w) => (
                      <option key={w._id} value={w._id}>{w.name}</option>
                    ))}
                  </select>
                </div>
              </div>
              <div>
                <label className="block font-bold mb-1">Vendor Name *</label>
                {vendors.length > 0 ? (
                  <select
                    required
                    value={form.vendorName}
                    onChange={(e) => {
                      const v = vendors.find((x) => x.name === e.target.value);
                      setForm({ ...form, vendorId: v?._id || '', vendorName: e.target.value });
                    }}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="">Select vendor...</option>
                    {vendors.map((v) => (
                      <option key={v._id} value={v.name}>{v.name}</option>
                    ))}
                  </select>
                ) : (
                  <input
                    required
                    value={form.vendorName}
                    onChange={(e) => setForm({ ...form, vendorName: e.target.value })}
                    placeholder="Enter vendor name"
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                )}
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block font-bold mb-1">Status</label>
                  <select
                    value={form.shipmentStatus}
                    onChange={(e) => setForm({ ...form, shipmentStatus: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  >
                    <option value="In Transit">In Transit</option>
                    <option value="Receiving">Receiving</option>
                    <option value="Received">Received</option>
                  </select>
                </div>
                <div>
                  <label className="block font-bold mb-1">Shipped Date</label>
                  <input
                    type="date"
                    value={form.shippedDate}
                    onChange={(e) => setForm({ ...form, shippedDate: e.target.value })}
                    className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <button type="button" onClick={() => setShowModal(false)} className="px-4 py-2 rounded-xl border border-slate-200 dark:border-slate-700 font-bold cursor-pointer">
                  Cancel
                </button>
                <button type="submit" className="px-4 py-2 rounded-xl bg-indigo-600 text-white font-black cursor-pointer">
                  Save Shipment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};

export default PurchaseShipmentsPage;
