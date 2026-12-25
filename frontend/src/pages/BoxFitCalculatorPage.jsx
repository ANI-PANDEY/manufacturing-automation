import React, { useState, useEffect, useMemo } from 'react';
import {
  Box,
  Calculator,
  Package,
  SlidersHorizontal,
  Plus,
  Trash2,
  Scale,
  CheckCircle2,
  AlertCircle,
} from 'lucide-react';
import { operationsService } from '../services/api';

const BoxFitCalculatorPage = () => {
  const [activeTab, setActiveTab] = useState('calculator'); // 'calculator' | 'presets'
  const [presets, setPresets] = useState([]);
  const [toast, setToast] = useState(null);

  // Order items to pack
  const [orderItems, setOrderItems] = useState([
    { id: 1, name: 'Product Batch A', lengthCm: 15, widthCm: 10, heightCm: 10, weightKg: 1.5, qty: 24 },
  ]);

  // New Carton Preset Form
  const [newPreset, setNewPreset] = useState({
    name: '',
    lengthCm: '',
    widthCm: '',
    heightCm: '',
    maxWeightKg: '',
    tareWeightKg: '0.4',
  });

  const showNotice = (type, message) => {
    setToast({ type, message });
    setTimeout(() => setToast(null), 3500);
  };

  const loadPresets = async () => {
    try {
      const res = await operationsService.getCartonPresets();
      if (res.data?.success) setPresets(res.data.presets || []);
    } catch (err) {
      showNotice('error', 'Failed to load carton presets.');
    }
  };

  useEffect(() => {
    loadPresets();
  }, []);

  const addOrderLine = () => {
    setOrderItems((prev) => [
      ...prev,
      { id: Date.now(), name: `Item ${prev.length + 1}`, lengthCm: 12, widthCm: 10, heightCm: 8, weightKg: 1, qty: 10 },
    ]);
  };

  const updateOrderLine = (id, field, val) => {
    setOrderItems((prev) =>
      prev.map((item) =>
        item.id === id
          ? { ...item, [field]: field === 'name' ? val : Math.max(0, Number(val) || 0) }
          : item
      )
    );
  };

  const removeOrderLine = (id) => {
    setOrderItems((prev) => prev.filter((item) => item.id !== id));
  };

  const handleCreatePreset = async (e) => {
    e.preventDefault();
    try {
      const res = await operationsService.createCartonPreset(newPreset);
      if (res.data?.success) {
        setNewPreset({ name: '', lengthCm: '', widthCm: '', heightCm: '', maxWeightKg: '', tareWeightKg: '0.4' });
        showNotice('success', 'Carton preset saved.');
        await loadPresets();
      }
    } catch (err) {
      showNotice('error', err.response?.data?.message || 'Failed to save carton preset.');
    }
  };

  const handleDeletePreset = async (id) => {
    try {
      await operationsService.deleteCartonPreset(id);
      showNotice('success', 'Carton preset removed.');
      await loadPresets();
    } catch (err) {
      showNotice('error', 'Failed to delete preset.');
    }
  };

  // Optimal Carton Calculation
  const calculation = useMemo(() => {
    const totalVolumeCm3 = orderItems.reduce(
      (sum, it) => sum + it.lengthCm * it.widthCm * it.heightCm * it.qty,
      0
    );
    const totalNetWeightKg = orderItems.reduce((sum, it) => sum + it.weightKg * it.qty, 0);
    const totalUnits = orderItems.reduce((sum, it) => sum + it.qty, 0);

    const options = presets.map((p) => {
      const cartonVol = p.lengthCm * p.widthCm * p.heightCm;
      const usableVol = cartonVol * 0.85; // 85% realistic packing efficiency
      const boxesByVol = usableVol > 0 ? Math.ceil(totalVolumeCm3 / usableVol) : 0;
      const boxesByWeight = p.maxWeightKg > 0 ? Math.ceil(totalNetWeightKg / p.maxWeightKg) : 0;
      const cartonsNeeded = Math.max(boxesByVol, boxesByWeight, totalUnits > 0 ? 1 : 0);
      const volumetricWeightPerBox = cartonVol / 5000;
      const totalGrossWeight = totalNetWeightKg + cartonsNeeded * (p.tareWeightKg || 0);
      const totalVolumetricWeight = cartonsNeeded * volumetricWeightPerBox;
      const chargeableFreightWeight = Math.max(totalGrossWeight, totalVolumetricWeight);

      return {
        ...p,
        cartonsNeeded,
        totalGrossWeight: Number(totalGrossWeight.toFixed(2)),
        totalVolumetricWeight: Number(totalVolumetricWeight.toFixed(2)),
        chargeableFreightWeight: Number(chargeableFreightWeight.toFixed(2)),
      };
    });

    const recommended =
      options.length > 0
        ? [...options].sort((a, b) => a.cartonsNeeded - b.cartonsNeeded || a.chargeableFreightWeight - b.chargeableFreightWeight)[0]
        : null;

    return {
      totalUnits,
      totalVolumeLiters: (totalVolumeCm3 / 1000).toFixed(2),
      totalNetWeightKg: totalNetWeightKg.toFixed(2),
      options,
      recommended,
    };
  }, [orderItems, presets]);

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

      <div>
        <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 dark:text-white flex items-center gap-2.5">
          <Box className="w-6 h-6 text-emerald-500" />
          <span>Box Fit Calculator</span>
        </h1>
        <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
          Calculate optimal carton size, packing plans, and chargeable freight weight for dispatch orders.
        </p>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-3 border-b border-slate-200 dark:border-slate-800 pb-2 text-xs font-bold">
        <button
          type="button"
          onClick={() => setActiveTab('calculator')}
          className={`inline-flex items-center gap-1.5 pb-2 border-b-2 transition cursor-pointer ${
            activeTab === 'calculator'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <Calculator className="w-3.5 h-3.5" />
          <span>Order Calculator</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('presets')}
          className={`inline-flex items-center gap-1.5 pb-2 border-b-2 transition cursor-pointer ${
            activeTab === 'presets'
              ? 'border-emerald-500 text-emerald-600 dark:text-emerald-400'
              : 'border-transparent text-slate-500 hover:text-slate-800 dark:hover:text-slate-200'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5" />
          <span>Cartons &amp; Presets ({presets.length})</span>
        </button>
      </div>

      {activeTab === 'calculator' ? (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          {/* Left: Order Items */}
          <div className="lg:col-span-7 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-sm font-black text-slate-900 dark:text-white">Order Items &amp; Dimensions</h2>
                <p className="text-[11px] text-slate-500">Enter item dimensions (cm), weight (kg), and dispatch qty.</p>
              </div>
              <button
                type="button"
                onClick={addOrderLine}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Item</span>
              </button>
            </div>

            <div className="space-y-3">
              {orderItems.map((it) => (
                <div
                  key={it.id}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-950/60 border border-slate-200 dark:border-slate-800 grid grid-cols-2 sm:grid-cols-7 gap-2.5 items-end text-xs"
                >
                  <div className="col-span-2">
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Item Name</label>
                    <input
                      value={it.name}
                      onChange={(e) => updateOrderLine(it.id, 'name', e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-semibold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">L (cm)</label>
                    <input
                      type="number"
                      min="1"
                      value={it.lengthCm}
                      onChange={(e) => updateOrderLine(it.id, 'lengthCm', e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">W (cm)</label>
                    <input
                      type="number"
                      min="1"
                      value={it.widthCm}
                      onChange={(e) => updateOrderLine(it.id, 'widthCm', e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">H (cm)</label>
                    <input
                      type="number"
                      min="1"
                      value={it.heightCm}
                      onChange={(e) => updateOrderLine(it.id, 'heightCm', e.target.value)}
                      className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                    />
                  </div>
                  <div>
                    <label className="block text-[10px] font-bold text-slate-400 mb-1">Wt (kg) / Qty</label>
                    <div className="flex gap-1">
                      <input
                        type="number"
                        min="0.1"
                        step="0.1"
                        value={it.weightKg}
                        onChange={(e) => updateOrderLine(it.id, 'weightKg', e.target.value)}
                        className="w-1/2 px-1.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                      />
                      <input
                        type="number"
                        min="1"
                        value={it.qty}
                        onChange={(e) => updateOrderLine(it.id, 'qty', e.target.value)}
                        className="w-1/2 px-1.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 font-bold"
                      />
                    </div>
                  </div>
                  <div className="flex justify-end">
                    <button
                      type="button"
                      onClick={() => removeOrderLine(it.id)}
                      className="p-2 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Right: Packing Plan & Freight Weight */}
          <div className="lg:col-span-5 space-y-4">
            <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                  <Scale className="w-4 h-4 text-indigo-500" />
                  <span>Optimal Packing Plan</span>
                </h2>
                <span className="text-xs font-bold text-slate-500">{calculation.totalUnits} units</span>
              </div>

              <div className="grid grid-cols-2 gap-3 text-xs">
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Net Cargo Weight</p>
                  <p className="text-lg font-black text-slate-900 dark:text-white">{calculation.totalNetWeightKg} kg</p>
                </div>
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-800/60">
                  <p className="text-[10px] font-bold uppercase text-slate-400">Total Volume</p>
                  <p className="text-lg font-black text-slate-900 dark:text-white">{calculation.totalVolumeLiters} L</p>
                </div>
              </div>

              {calculation.recommended && (
                <div className="p-4 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                  <p className="text-[10px] font-black uppercase text-emerald-600 dark:text-emerald-400">
                    Recommended Carton
                  </p>
                  <p className="text-sm font-black text-slate-900 dark:text-white">
                    {calculation.recommended.cartonsNeeded} × {calculation.recommended.name}
                  </p>
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Chargeable Freight Weight:{' '}
                    <span className="font-black text-emerald-600 dark:text-emerald-400">
                      {calculation.recommended.chargeableFreightWeight} kg
                    </span>{' '}
                    (Gross: {calculation.recommended.totalGrossWeight} kg)
                  </p>
                </div>
              )}

              <div className="space-y-2">
                {calculation.options.map((opt) => (
                  <div
                    key={opt._id}
                    className="flex items-center justify-between p-3 rounded-xl border border-slate-200 dark:border-slate-800 text-xs"
                  >
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{opt.name}</p>
                      <p className="text-[10px] text-slate-400">
                        Max {opt.maxWeightKg} kg · Vol wt: {opt.totalVolumetricWeight} kg
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="font-black text-indigo-600 dark:text-indigo-400">{opt.cartonsNeeded} boxes</p>
                      <p className="text-[10px] text-slate-500">{opt.chargeableFreightWeight} kg freight</p>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-5 bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-5">
            <h2 className="text-sm font-black text-slate-900 dark:text-white mb-3">Add Carton Preset</h2>
            <form onSubmit={handleCreatePreset} className="space-y-3 text-xs">
              <div>
                <label className="block font-bold mb-1">Carton Name *</label>
                <input
                  required
                  value={newPreset.name}
                  onChange={(e) => setNewPreset({ ...newPreset, name: e.target.value })}
                  placeholder="e.g. Heavy Duty 5-Ply (50x40x30)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                />
              </div>
              <div className="grid grid-cols-3 gap-2">
                <div>
                  <label className="block font-bold mb-1">Length (cm)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={newPreset.lengthCm}
                    onChange={(e) => setNewPreset({ ...newPreset, lengthCm: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Width (cm)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={newPreset.widthCm}
                    onChange={(e) => setNewPreset({ ...newPreset, widthCm: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Height (cm)</label>
                  <input
                    type="number"
                    min="1"
                    required
                    value={newPreset.heightCm}
                    onChange={(e) => setNewPreset({ ...newPreset, heightCm: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <label className="block font-bold mb-1">Max Weight (kg)</label>
                  <input
                    type="number"
                    min="0.1"
                    step="0.1"
                    required
                    value={newPreset.maxWeightKg}
                    onChange={(e) => setNewPreset({ ...newPreset, maxWeightKg: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
                <div>
                  <label className="block font-bold mb-1">Empty Box Wt (kg)</label>
                  <input
                    type="number"
                    min="0"
                    step="0.05"
                    value={newPreset.tareWeightKg}
                    onChange={(e) => setNewPreset({ ...newPreset, tareWeightKg: e.target.value })}
                    className="w-full px-2.5 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800"
                  />
                </div>
              </div>
              <button
                type="submit"
                className="w-full py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-black cursor-pointer"
              >
                Save Carton Preset
              </button>
            </form>
          </div>

          <div className="lg:col-span-7 grid grid-cols-1 sm:grid-cols-2 gap-3 content-start">
            {presets.map((p) => (
              <div
                key={p._id}
                className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex items-start justify-between gap-2"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Package className="w-4 h-4 text-emerald-500" />
                    <p className="text-xs font-black text-slate-900 dark:text-white">{p.name}</p>
                  </div>
                  <p className="text-[11px] text-slate-500 mt-1">
                    {p.lengthCm} × {p.widthCm} × {p.heightCm} cm · Max {p.maxWeightKg} kg
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => handleDeletePreset(p._id)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

export default BoxFitCalculatorPage;
