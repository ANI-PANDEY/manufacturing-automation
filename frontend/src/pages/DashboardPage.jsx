import React, { useState, useEffect } from 'react';
import {
  Users,
  CreditCard,
  ShoppingCart,
  Boxes,
  ArrowUpRight,
  ArrowDownLeft,
  CheckCircle2,
  Clock,
  AlertTriangle,
  FileText,
  Plus,
  ChevronRight,
  TrendingUp,
  Database,
  FileSpreadsheet,
  ShieldCheck,
  Sparkles,
  ScanLine,
} from 'lucide-react';
import { partyService, orderService, inventoryService, aiService } from '../services/api';
import { formatCurrency } from '../utils/exportUtils';
import { useLanguage } from '../context/LanguageContext';

const DashboardPage = ({
  onNavigate,
  onOpenPaymentModal,
  onOpenOrderModal,
  onOpenInwardModal,
  onOpenOcrModal,
  onOpenMigrationModal,
  refreshTrigger,
  pendingApprovalsCount = 0,
}) => {
  const { t } = useLanguage();
  const [parties, setParties] = useState([]);
  const [recentOrders, setRecentOrders] = useState([]);
  const [products, setProducts] = useState([]);
  const [rawMaterials, setRawMaterials] = useState([]);
  const [aiInsights, setAiInsights] = useState(null);

  const [loading, setLoading] = useState(false);

  useEffect(() => {
    fetchDashboardData();
    aiService.getInsights().then((res) => {
      if (res.data?.success) setAiInsights(res.data.insights);
    }).catch(() => {});
  }, [refreshTrigger]);

  const fetchDashboardData = async () => {
    try {
      setLoading(true);
      const [partyRes, orderRes, prodRes, rawRes] = await Promise.all([
        partyService.getAll(),
        orderService.getAll(),
        inventoryService.getProducts(),
        inventoryService.getRawMaterials(),
      ]);

      if (partyRes.data?.success) setParties(partyRes.data.parties || []);
      if (orderRes.data?.success) setRecentOrders(orderRes.data.orders || []);
      if (prodRes.data?.success) setProducts(prodRes.data.products || []);
      if (rawRes.data?.success) setRawMaterials(rawRes.data.rawMaterials || []);
    } catch (err) {
      console.error('Error loading dashboard data:', err);
    } finally {
      setLoading(false);
    }
  };

  const totalOutstandingDue = parties.reduce((acc, curr) => acc + (Number(curr.currentBalance) || 0), 0);
  const totalOrdersCount = recentOrders.length;
  const unpaidOrdersCount = recentOrders.filter((o) => o.paymentStatus !== 'PAID').length;
  const lowStockCount = products.filter((p) => p.stockQuantity <= p.minStockLevel).length;

  return (
    <div className="space-y-6">
      {/* Pending Approvals Alert Banner (Mobile & Desktop) */}
      {pendingApprovalsCount > 0 && (
        <button
          type="button"
          onClick={() => onNavigate('approvals')}
          className="w-full text-left bg-gradient-to-r from-amber-500/15 via-orange-500/10 to-amber-500/15 hover:from-amber-500/25 hover:to-orange-500/20 border border-amber-500/40 rounded-2xl p-3.5 sm:p-4 flex items-center justify-between gap-3 transition cursor-pointer shadow-sm"
        >
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-amber-500 text-slate-950 flex items-center justify-center shrink-0 shadow-md shadow-amber-500/25">
              <ShieldCheck className="w-5 h-5" />
            </div>
            <div>
              <p className="text-xs sm:text-sm font-black text-amber-800 dark:text-amber-300">
                {pendingApprovalsCount} Pending Approval Request{pendingApprovalsCount > 1 ? 's' : ''}
              </p>
              <p className="text-[11px] text-amber-700/80 dark:text-amber-400/80">
                Staff payments or large dispatches waiting for review — Tap to open {t('approvalsInbox')}
              </p>
            </div>
          </div>
          <ChevronRight className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0" />
        </button>
      )}

      {/* Migration & Old Data Import Hub Banner */}
      <div className="bg-gradient-to-r from-slate-900 via-indigo-950/60 to-slate-900 border border-indigo-500/30 rounded-3xl p-4 sm:p-5 shadow-xl flex flex-col md:flex-row md:items-center justify-between gap-4">
        <div className="flex items-center space-x-3.5">
          <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-2xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white shadow-lg shadow-indigo-600/30 shrink-0">
            <Database className="w-5 h-5 sm:w-6 sm:h-6" />
          </div>
          <div>
            <div className="flex items-center space-x-2 flex-wrap">
              <h3 className="text-sm sm:text-base font-black text-white">
                Migrate Previous Bahi-Khata or Excel Data
              </h3>
              <span className="text-[10px] font-extrabold px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/30">
                {t('oldDataEntryBadge')}
              </span>
            </div>
            <p className="text-xs text-slate-300 mt-0.5">
              Import customers with old pending balances, warehouse opening stock, and past bills without manual re-calculation.
            </p>
          </div>
        </div>
        <button
          onClick={() => onOpenMigrationModal && onOpenMigrationModal('parties')}
          className="inline-flex items-center justify-center space-x-2 bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 hover:from-blue-500 hover:to-indigo-600 text-white text-xs font-black px-4 sm:px-5 py-2.5 rounded-xl shadow-lg shadow-indigo-600/30 transition transform hover:-translate-y-0.5 active:scale-95 shrink-0 border border-indigo-400/30 w-full sm:w-auto cursor-pointer"
        >
          <FileSpreadsheet className="w-4 h-4 text-emerald-300" />
          <span>Import Old Data / Excel</span>
        </button>
      </div>

      {/* Smart AI Recommendation Banner */}
      {aiInsights?.top_recommendation && (
        <div className="bg-gradient-to-r from-indigo-500/10 via-violet-500/10 to-amber-500/10 border border-indigo-300/60 dark:border-indigo-700/50 rounded-2xl px-4 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-sm">
          <div className="flex items-start sm:items-center gap-2.5 text-xs font-bold text-slate-800 dark:text-slate-100">
            <Sparkles className="w-4 h-4 text-indigo-500 shrink-0 mt-0.5 sm:mt-0" />
            <span>{aiInsights.top_recommendation.message}</span>
          </div>
          <button
            type="button"
            onClick={() => onNavigate(aiInsights.top_recommendation.action_tab || 'ledger')}
            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold shrink-0 cursor-pointer"
          >
            Take Action
          </button>
        </div>
      )}

      {/* KPI Stats Summary Grid (Responsive 2 cols on tablet/laptop, 4 cols on desktop) */}
      <div className="grid grid-cols-1 sm:grid-cols-2 min-[1400px]:grid-cols-4 gap-3.5 sm:gap-4">
        {/* Metric 1: Total Outstanding */}
        <div
          onClick={() => onNavigate('ledger')}
          className="bg-gradient-to-br from-amber-500/10 via-white dark:via-slate-900 to-amber-500/5 border border-amber-200/80 dark:border-amber-500/30 p-4 sm:p-5 rounded-2xl shadow-sm hover:shadow-md hover:border-amber-400 dark:hover:border-amber-500/50 transition cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-1.5 flex-wrap">
              <span className="text-xs font-bold text-amber-700 dark:text-amber-400 uppercase tracking-wider">
                {t('totalOutstandingDue')}
              </span>
              {aiInsights?.forecast && (
                <span className="px-2 py-0.5 rounded-full bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 border border-indigo-500/25 text-[9px] font-black">
                  AI Forecast
                </span>
              )}
            </div>
            <div className="w-9 h-9 rounded-xl bg-amber-500/15 border border-amber-500/30 flex items-center justify-center text-amber-600 dark:text-amber-400 shadow-sm shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white block mt-2 font-mono">
            {formatCurrency(totalOutstandingDue)}
          </span>
          <span className="text-[11px] text-amber-600/80 dark:text-amber-400/80 block mt-1 font-medium truncate">
            Pending collection from {parties.filter((p) => p.currentBalance > 0).length} accounts
          </span>
        </div>

        {/* Metric 2: Dispatch Orders */}
        <div
          onClick={() => onNavigate('orders')}
          className="bg-gradient-to-br from-sky-500/10 via-white dark:via-slate-900 to-sky-500/5 border border-sky-200/80 dark:border-sky-500/30 p-4 sm:p-5 rounded-2xl shadow-sm hover:shadow-md hover:border-sky-400 dark:hover:border-sky-500/50 transition cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-sky-700 dark:text-sky-400 uppercase tracking-wider">
              {t('b2bDispatchOrders')}
            </span>
            <div className="w-9 h-9 rounded-xl bg-sky-500/15 border border-sky-500/30 flex items-center justify-center text-sky-600 dark:text-sky-400 shadow-sm shrink-0">
              <ShoppingCart className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white block mt-2 font-mono">
            {totalOrdersCount} Invoices
          </span>
          <span className="text-[11px] text-sky-600/80 dark:text-sky-300 block mt-1 font-medium truncate">
            {unpaidOrdersCount} pending full settlement
          </span>
        </div>

        {/* Metric 3: Active Parties */}
        <div
          onClick={() => onNavigate('parties')}
          className="bg-gradient-to-br from-indigo-500/10 via-white dark:via-slate-900 to-indigo-500/5 border border-indigo-200/80 dark:border-indigo-500/30 p-4 sm:p-5 rounded-2xl shadow-sm hover:shadow-md hover:border-indigo-400 dark:hover:border-indigo-500/50 transition cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-indigo-700 dark:text-indigo-400 uppercase tracking-wider">
              {t('activeParties')}
            </span>
            <div className="w-9 h-9 rounded-xl bg-indigo-500/15 border border-indigo-500/30 flex items-center justify-center text-indigo-600 dark:text-indigo-400 shadow-sm shrink-0">
              <Users className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white block mt-2 font-mono">
            {parties.length} Accounts
          </span>
          <span className="text-[11px] text-indigo-600/80 dark:text-indigo-300 block mt-1 font-medium truncate">
            Customers & Raw Material Vendors
          </span>
        </div>

        {/* Metric 4: Inventory */}
        <div
          onClick={() => onNavigate('inventory')}
          className="bg-gradient-to-br from-emerald-500/10 via-white dark:via-slate-900 to-emerald-500/5 border border-emerald-200/80 dark:border-emerald-500/30 p-4 sm:p-5 rounded-2xl shadow-sm hover:shadow-md hover:border-emerald-400 dark:hover:border-emerald-500/50 transition cursor-pointer group"
        >
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 uppercase tracking-wider">
              {t('inventoryProducts')}
            </span>
            <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shadow-sm shrink-0">
              <Boxes className="w-4 h-4" />
            </div>
          </div>
          <span className="text-xl sm:text-2xl font-black text-slate-900 dark:text-white block mt-2 font-mono">
            {products.length} Products
          </span>
          <span className={`text-[11px] block mt-1 font-bold truncate ${lowStockCount > 0 ? 'text-rose-500 dark:text-rose-400 animate-pulse' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {lowStockCount > 0 ? `⚠️ ${lowStockCount} items below min stock!` : '✓ All stock levels healthy'}
          </span>
        </div>
      </div>

      {/* Main Grid: Quick Action Buttons & Recent Invoices */}
      <div className="grid grid-cols-1 xl:grid-cols-3 gap-5 sm:gap-6">
        {/* Left Column: Quick Action Touch Buttons */}
        <div className="space-y-4">
          <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-200 tracking-tight">{t('quickActions')}</h3>

          <div className="space-y-3">
            <button
              onClick={() => onOpenPaymentModal('')}
              className="w-full bg-gradient-to-r from-emerald-600 via-emerald-500 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white p-4 rounded-2xl font-extrabold text-sm shadow-lg shadow-emerald-500/25 flex items-center justify-between transition transform hover:-translate-y-0.5 active:scale-98"
            >
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm text-white flex items-center justify-center shadow-sm">
                  <CreditCard className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <span className="block leading-none font-black text-base">{t('receivePayment')}</span>
                  <span className="text-[11px] font-medium text-emerald-100 mt-1 block">Record customer cash/bank entry</span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-white/80" />
            </button>

            <button
              onClick={onOpenOrderModal}
              className="w-full bg-gradient-to-r from-sky-600 via-blue-600 to-indigo-600 hover:from-sky-500 hover:to-indigo-500 text-white p-4 rounded-2xl font-extrabold text-sm shadow-lg shadow-sky-500/25 flex items-center justify-between transition transform hover:-translate-y-0.5 active:scale-98"
            >
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-white/20 backdrop-blur-sm text-white flex items-center justify-center shadow-sm">
                  <ShoppingCart className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <span className="block leading-none font-black text-base">Create Dispatch Invoice</span>
                  <span className="text-[11px] font-medium text-sky-100 mt-1 block">Bill customer & deduct stock</span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-white/80" />
            </button>

            <button
              onClick={onOpenInwardModal}
              className="w-full bg-white dark:bg-slate-900 border border-purple-200 dark:border-purple-800/40 hover:border-purple-400 dark:hover:border-purple-600/70 text-slate-800 dark:text-slate-100 p-4 rounded-2xl font-bold text-sm flex items-center justify-between transition shadow-sm hover:shadow-md transform hover:-translate-y-0.5"
            >
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-purple-500/15 border border-purple-500/30 text-purple-600 dark:text-purple-400 flex items-center justify-center shadow-sm">
                  <Boxes className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <span className="block leading-none font-black">Inward Raw Material</span>
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1 block">Receive stock batch from vendor</span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-purple-500" />
            </button>

            <button
              onClick={() => onNavigate('ledger')}
              className="w-full bg-white dark:bg-slate-900 border border-amber-200 dark:border-amber-800/40 hover:border-amber-400 dark:hover:border-amber-600/70 text-slate-800 dark:text-slate-100 p-4 rounded-2xl font-bold text-sm flex items-center justify-between transition shadow-sm hover:shadow-md transform hover:-translate-y-0.5"
            >
              <div className="flex items-center space-x-3">
                <div className="w-10 h-10 rounded-xl bg-amber-500/15 border border-amber-500/30 text-amber-600 dark:text-amber-400 flex items-center justify-center shadow-sm">
                  <FileText className="w-5 h-5" />
                </div>
                <div className="text-left">
                  <span className="block leading-none font-black">Party Passbook Ledger</span>
                  <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1 block">Export PDF / Excel statement</span>
                </div>
              </div>
              <ChevronRight className="w-5 h-5 text-amber-500" />
            </button>

            {onOpenOcrModal && (
              <button
                onClick={onOpenOcrModal}
                className="w-full bg-white dark:bg-slate-900 border border-indigo-200 dark:border-indigo-800/40 hover:border-indigo-400 dark:hover:border-indigo-600/70 text-slate-800 dark:text-slate-100 p-4 rounded-2xl font-bold text-sm flex items-center justify-between transition shadow-sm hover:shadow-md transform hover:-translate-y-0.5 cursor-pointer"
              >
                <div className="flex items-center space-x-3">
                  <div className="w-10 h-10 rounded-xl bg-indigo-500/15 border border-indigo-500/30 text-indigo-600 dark:text-indigo-400 flex items-center justify-center shadow-sm">
                    <ScanLine className="w-5 h-5" />
                  </div>
                  <div className="text-left">
                    <span className="block leading-none font-black">AI Bill &amp; Voucher OCR</span>
                    <span className="text-[11px] font-normal text-slate-500 dark:text-slate-400 mt-1 block">Scan supplier bill photo to import</span>
                  </div>
                </div>
                <ChevronRight className="w-5 h-5 text-indigo-500" />
              </button>
            )}
          </div>
        </div>

        {/* Right Column: Recent Dispatch Orders & Statuses */}
        <div className="xl:col-span-2 space-y-4">
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-extrabold text-slate-800 dark:text-slate-200 tracking-tight">Recent Dispatch Orders</h3>
            <button
              onClick={() => onNavigate('orders')}
              className="text-xs font-bold text-indigo-600 dark:text-indigo-400 hover:text-indigo-500 transition flex items-center gap-1"
            >
              <span>View All Orders</span>
              <span>&rarr;</span>
            </button>
          </div>

          <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-3xl shadow-xl overflow-hidden transition-colors">
            <div className="divide-y divide-slate-100 dark:divide-slate-800">
              {recentOrders.length === 0 ? (
                <div className="p-10 text-center text-slate-400 text-xs">
                  No dispatch orders created yet. Click "+ Create Dispatch Invoice" to generate your first invoice.
                </div>
              ) : (
                recentOrders.slice(0, 5).map((ord) => (
                  <div
                    key={ord._id}
                    onClick={() => onNavigate('ledger')}
                    className="p-3.5 sm:p-4 hover:bg-slate-50 dark:hover:bg-slate-800/60 transition cursor-pointer flex flex-col sm:flex-row sm:items-center justify-between gap-2 sm:gap-3"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="font-mono font-extrabold text-xs text-sky-600 dark:text-sky-400 bg-sky-50 dark:bg-sky-950/50 px-2 py-0.5 rounded border border-sky-200 dark:border-sky-800/60">
                          {ord.orderNumber}
                        </span>
                        <span className="text-xs font-bold text-slate-900 dark:text-slate-100">{ord.party?.name}</span>
                      </div>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">
                        Date: {new Date(ord.orderDate).toLocaleDateString('en-IN')} | Total: <span className="font-mono font-semibold text-slate-700 dark:text-slate-200">{formatCurrency(ord.totalAmount)}</span>
                      </p>
                    </div>

                    <div className="text-right space-y-1">
                      <span className="font-mono font-extrabold text-xs text-amber-600 dark:text-amber-400 block">
                        Due: {formatCurrency(ord.balanceDue)}
                      </span>
                      <div className="flex items-center justify-end gap-1.5 flex-wrap">
                        {aiInsights?.overdue_orders_map?.[String(ord._id)] && (
                          <span className="text-[9px] font-black px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                            AI Risk Alert: {aiInsights.overdue_orders_map[String(ord._id)].daysOverdue}d Overdue
                          </span>
                        )}
                        <span
                          className={`text-[10px] font-black px-2.5 py-0.5 rounded-full inline-block border ${
                            ord.paymentStatus === 'PAID'
                              ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border-emerald-500/30'
                              : ord.paymentStatus === 'PARTIAL'
                              ? 'bg-amber-500/15 text-amber-600 dark:text-amber-400 border-amber-500/30'
                              : 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border-rose-500/30'
                          }`}
                        >
                          {ord.paymentStatus}
                        </span>
                      </div>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};

export default DashboardPage;
