import React, { useState } from 'react';
import {
  Home,
  BookOpen,
  Users,
  ShoppingBag,
  Boxes,
  Plus,
  X,
  ShoppingCart,
  CreditCard,
  PackagePlus,
  MoreHorizontal,
  Warehouse,
  Truck,
  AlertOctagon,
  Box,
  Database,
  ShieldCheck,
  ClipboardCheck,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { usePermissions } from '../hooks/usePermissions';

const MobileBottomNav = ({
  activeTab,
  setActiveTab,
  onOpenPaymentModal,
  onOpenOrderModal,
  onOpenInwardModal,
  onOpenAiCopilot,
  pendingApprovalsCount = 0,
}) => {
  const { t } = useLanguage();
  const { hasAnyPermission, isOwnerOrAdmin } = usePermissions();
  const [quickMenuOpen, setQuickMenuOpen] = useState(false);
  const [moreMenuOpen, setMoreMenuOpen] = useState(false);

  const navItems = [
    {
      id: 'dashboard',
      label: t('overviewDashboard') || 'Home',
      shortLabel: t('overviewShort') || 'Overview',
      icon: Home,
      activeColor: 'text-sky-500 dark:text-sky-400',
      activeBg: 'bg-sky-500/15',
    },
    {
      id: 'ledger',
      label: t('partyLedger') || 'Ledger',
      shortLabel: t('ledgerShort') || 'Ledger',
      icon: BookOpen,
      activeColor: 'text-amber-500 dark:text-amber-400',
      activeBg: 'bg-amber-500/15',
    },
    {
      id: 'parties',
      label: t('partyDirectory') || 'Parties',
      shortLabel: t('partiesShort') || 'Parties',
      icon: Users,
      activeColor: 'text-indigo-500 dark:text-indigo-400',
      activeBg: 'bg-indigo-500/15',
    },
    {
      id: 'orders',
      label: t('dispatchInvoices') || 'Orders',
      shortLabel: t('ordersShort') || 'Orders',
      icon: ShoppingBag,
      activeColor: 'text-blue-500 dark:text-blue-400',
      activeBg: 'bg-blue-500/15',
    },
    {
      id: 'inventory',
      label: t('inventoryStock') || 'Stock',
      shortLabel: t('inventoryShort') || 'Stock',
      icon: Boxes,
      activeColor: 'text-purple-500 dark:text-purple-400',
      activeBg: 'bg-purple-500/15',
    },
  ];

  const renderTabButton = (item) => {
    const Icon = item.icon;
    const isActive = activeTab === item.id;
    return (
      <button
        key={item.id}
        type="button"
        onClick={() => {
          setQuickMenuOpen(false);
          setMoreMenuOpen(false);
          setActiveTab(item.id);
          window.scrollTo({ top: 0, behavior: 'smooth' });
        }}
        className={`min-w-0 w-full flex flex-col items-center justify-end py-1 px-1 rounded-xl transition-colors relative ${
          isActive
            ? `${item.activeColor} font-bold`
            : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-semibold'
        }`}
      >
        <div
          className={`w-6 h-6 flex items-center justify-center rounded-lg transition-colors ${
            isActive ? item.activeBg : 'bg-transparent'
          }`}
        >
          <Icon className="w-5 h-5" strokeWidth={2} />
        </div>
        <span className="text-[10px] leading-tight mt-1 tracking-tight whitespace-nowrap truncate max-w-full">
          {item.shortLabel}
        </span>
      </button>
    );
  };

  return (
    <>
      {/* Quick Action Popover Menu on Mobile */}
      {quickMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-xs"
          onClick={() => setQuickMenuOpen(false)}
        >
          <div
            className="fixed bottom-20 left-1/2 -translate-x-1/2 w-[90%] max-w-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-2.5 space-y-1.5 z-40 animate-fadeIn"
            onClick={(e) => e.stopPropagation()}
          >
            <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 px-2 pt-1">
              Quick Actions
            </p>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                onOpenOrderModal && onOpenOrderModal();
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-sky-50 dark:bg-sky-950/40 text-sky-700 dark:text-sky-300 text-xs font-extrabold"
            >
              <ShoppingCart className="w-4 h-4 shrink-0" />
              <span>{t('createDispatch') || 'Create Dispatch Invoice'}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setQuickMenuOpen(false);
                onOpenPaymentModal && onOpenPaymentModal('');
              }}
              className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold"
            >
              <CreditCard className="w-4 h-4 shrink-0" />
              <span>{t('receivePayment') || 'Receive Payment'}</span>
            </button>
            {onOpenInwardModal && (
              <button
                type="button"
                onClick={() => {
                  setQuickMenuOpen(false);
                  onOpenInwardModal();
                }}
                className="w-full flex items-center gap-3 px-3 py-2.5 rounded-xl bg-purple-50 dark:bg-purple-950/40 text-purple-700 dark:text-purple-300 text-xs font-extrabold"
              >
                <PackagePlus className="w-4 h-4 shrink-0" />
                <span>{t('inwardStock') || 'Inward Stock'}</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* All Modules ("More") Sheet on Mobile */}
      {moreMenuOpen && (
        <div
          className="md:hidden fixed inset-0 z-30 bg-slate-950/50 backdrop-blur-xs"
          onClick={() => setMoreMenuOpen(false)}
        >
          <div
            className="fixed bottom-20 left-1/2 -translate-x-1/2 w-[92%] max-w-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-3 space-y-1.5 z-40 animate-fadeIn max-h-[65vh] overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between px-2 pb-1">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400">
                All ERP Modules
              </p>
              <button
                type="button"
                onClick={() => setMoreMenuOpen(false)}
                className="text-slate-400 hover:text-slate-600 p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            {[
              { id: 'inventory', label: t('inventoryStock'), icon: Boxes, color: 'text-purple-500', perms: ['can_edit_stock'] },
              { id: 'parties', label: t('partyDirectory'), icon: Users, color: 'text-indigo-500', perms: ['can_create_bill', 'can_receive_payment', 'can_view_reports'] },
              { id: 'warehouses', label: t('warehousesStock'), icon: Warehouse, color: 'text-emerald-500', perms: ['can_edit_stock'] },
              { id: 'shipments', label: t('purchaseShipments'), icon: Truck, color: 'text-cyan-500', perms: ['can_manage_shipments', 'can_edit_stock'] },
              { id: 'damaged', label: t('damagedProducts'), icon: AlertOctagon, color: 'text-rose-500', perms: ['can_manage_shipments', 'can_edit_stock'] },
              { id: 'qc', label: t('qcPass') || 'QC Pass', icon: ClipboardCheck, color: 'text-emerald-500', perms: ['can_manage_shipments', 'can_edit_stock'] },
              { id: 'approvals', label: t('approvalsInbox'), icon: ShieldCheck, color: 'text-amber-500', ownerOnly: true },
              { id: 'ai-copilot', label: t('sahajoAiCopilot') || 'Sahajo AI Copilot', icon: Sparkles, color: 'text-indigo-500', perms: [], isAiAction: true },
              { id: 'migration', label: t('oldDataMigration'), icon: Database, color: 'text-emerald-500', perms: ['can_edit_stock', 'can_view_reports'] },
            ]
              .filter((mod) => (mod.ownerOnly ? isOwnerOrAdmin : hasAnyPermission(mod.perms)))
              .map((mod) => {
              const ModIcon = mod.icon;
              const isActive = activeTab === mod.id;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => {
                    setMoreMenuOpen(false);
                    if (mod.isAiAction && onOpenAiCopilot) {
                      onOpenAiCopilot();
                      return;
                    }
                    setActiveTab(mod.id);
                    window.scrollTo({ top: 0, behavior: 'smooth' });
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-xs font-bold transition ${
                    isActive
                      ? 'bg-indigo-600 text-white shadow-md'
                      : 'bg-slate-50 dark:bg-slate-800/60 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  <ModIcon className={`w-4 h-4 shrink-0 ${isActive ? 'text-white' : mod.color}`} />
                  <span className="flex-1 text-left">{mod.label}</span>
                  {mod.id === 'approvals' && pendingApprovalsCount > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                      {pendingApprovalsCount}
                    </span>
                  )}
                </button>
              );
            })}
          </div>
        </div>
      )}

      <nav
        aria-label="Mobile Navigation"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 dark:bg-slate-950/95 backdrop-blur-xl border-t border-slate-200/90 dark:border-slate-800/90 shadow-[0_-4px_20px_rgba(0,0,0,0.08)] dark:shadow-[0_-4px_20px_rgba(0,0,0,0.5)] px-2 pt-1.5 transition-colors"
        style={{ paddingBottom: 'max(8px, env(safe-area-inset-bottom))' }}
      >
        <div className="grid grid-cols-5 items-end max-w-lg mx-auto gap-1">
          {renderTabButton(navItems[0])}
          {renderTabButton(navItems[1])}

          {/* Column 3 (Exact Center): Elevated Quick Action + Button */}
          <div className="flex items-end justify-center pb-0.5">
            <button
              type="button"
              onClick={() => {
                setMoreMenuOpen(false);
                setQuickMenuOpen((prev) => !prev);
              }}
              aria-label="Quick Actions"
              className="w-12 h-12 rounded-2xl bg-gradient-to-tr from-cyan-600 via-sky-600 to-indigo-600 text-white shadow-lg shadow-sky-500/30 flex items-center justify-center shrink-0 active:scale-95 transition"
            >
              {quickMenuOpen ? <X className="w-5 h-5" strokeWidth={2} /> : <Plus className="w-5 h-5" strokeWidth={2} />}
            </button>
          </div>

          {renderTabButton(navItems[3])}

          {/* Column 5: More / All Modules Button */}
          <button
            type="button"
            onClick={() => {
              setQuickMenuOpen(false);
              setMoreMenuOpen((prev) => !prev);
            }}
            className={`min-w-0 w-full flex flex-col items-center justify-end py-1 px-1 rounded-xl transition-colors relative ${
              moreMenuOpen || ['inventory', 'parties', 'warehouses', 'shipments', 'damaged', 'qc', 'approvals', 'migration'].includes(activeTab)
                ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                : 'text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 font-semibold'
            }`}
          >
            <div
              className={`relative w-6 h-6 flex items-center justify-center rounded-lg transition-colors ${
                moreMenuOpen || ['inventory', 'parties', 'warehouses', 'shipments', 'damaged', 'qc', 'approvals', 'migration'].includes(activeTab)
                  ? 'bg-emerald-500/15'
                  : 'bg-transparent'
              }`}
            >
              <MoreHorizontal className="w-5 h-5" strokeWidth={2} />
              {pendingApprovalsCount > 0 && (
                <span className="absolute -top-1 -right-1 min-w-[15px] h-[15px] px-1 rounded-full bg-amber-500 text-slate-950 text-[9px] font-black flex items-center justify-center">
                  {pendingApprovalsCount}
                </span>
              )}
            </div>
            <span className="text-[10px] leading-tight mt-1 tracking-tight whitespace-nowrap truncate max-w-full">
              {t('more')}
            </span>
          </button>
        </div>
      </nav>
    </>
  );
};

export default MobileBottomNav;
