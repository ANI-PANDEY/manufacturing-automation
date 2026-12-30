import React from 'react';
import {
  LayoutDashboard,
  BookOpen,
  Users,
  ShoppingBag,
  Boxes,
  Database,
  ChevronLeft,
  ChevronRight,
  Sparkles,
  Warehouse,
  Truck,
  AlertOctagon,
  Box,
  ShieldCheck,
  ClipboardCheck,
  Lock,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { usePermissions } from '../hooks/usePermissions';
import { useAuth } from '../context/AuthContext';

const Sidebar = ({ activeTab, setActiveTab, isCollapsed = false, toggleSidebar, onLockedFeatureClick, onOpenAiCopilot }) => {
  const { t } = useLanguage();
  const { hasAnyPermission, isOwnerOrAdmin } = usePermissions();
  const { user } = useAuth();
  const isFeatureUnlocked = (featureKey) => {
    if (!featureKey || user?.role === 'super_admin' || user?.plan_code === 'CUSTOM') return true;
    const enabled = user?.enabled_features;
    if (!Array.isArray(enabled) || enabled.length === 0) return true;
    return enabled.includes(featureKey);
  };

  const allMenuItems = [
    { id: 'dashboard', label: t('overviewDashboard'), icon: LayoutDashboard, shortcut: 'Alt+1', color: 'text-indigo-400', perms: [] },
    { id: 'ledger', label: t('partyLedger'), icon: BookOpen, badge: t('reconcileBadge'), shortcut: 'Alt+2', color: 'text-amber-400', perms: ['can_receive_payment', 'can_view_reports'] },
    { id: 'parties', label: t('partyDirectory'), icon: Users, shortcut: 'Alt+3', color: 'text-sky-400', perms: ['can_create_bill', 'can_receive_payment', 'can_view_reports'] },
    { id: 'orders', label: t('dispatchInvoices'), icon: ShoppingBag, shortcut: 'Alt+4', color: 'text-blue-400', perms: ['can_create_bill', 'can_edit_bill', 'can_delete_bill'] },
    { id: 'inventory', label: t('inventoryStock'), icon: Boxes, shortcut: 'Alt+5', color: 'text-purple-400', perms: ['can_edit_stock'] },
    { id: 'warehouses', label: t('warehousesStock'), icon: Warehouse, shortcut: 'Alt+7', color: 'text-emerald-400', perms: ['can_edit_stock'], planFeature: 'MULTI_BRANCH' },
    { id: 'shipments', label: t('purchaseShipments'), icon: Truck, shortcut: 'Alt+8', color: 'text-cyan-400', perms: ['can_manage_shipments', 'can_edit_stock'] },
    { id: 'damaged', label: t('damagedProducts'), icon: AlertOctagon, shortcut: 'Alt+9', color: 'text-rose-400', perms: ['can_manage_shipments', 'can_edit_stock'] },
    { id: 'qc', label: t('qcPass') || 'QC Pass', icon: ClipboardCheck, shortcut: 'Alt+Q', color: 'text-emerald-400', perms: ['can_manage_shipments', 'can_edit_stock'], planFeature: 'QC_PASS' },
    { id: 'approvals', label: t('approvalsInbox'), icon: ShieldCheck, shortcut: 'Alt+A', color: 'text-amber-400', ownerOnly: true, planFeature: 'APPROVALS' },
    { id: 'ai-copilot', label: t('sahajoAiCopilot') || 'Sahajo AI Copilot', icon: Sparkles, shortcut: 'Alt+S', color: 'text-indigo-400', perms: [], planFeature: 'AI_COPILOT', isAiAction: true },
    { id: 'migration', label: t('oldDataMigration'), icon: Database, badge: 'Excel / Khata', shortcut: 'Alt+6', color: 'text-emerald-400', perms: ['can_edit_stock', 'can_view_reports'] },
  ];

  const menuItems = allMenuItems.filter((item) => {
    if (item.ownerOnly) return isOwnerOrAdmin;
    return hasAnyPermission(item.perms);
  });

  return (
    <aside
      className={`${
        isCollapsed ? 'w-20' : 'w-64'
      } bg-white/70 dark:bg-slate-950/80 backdrop-blur-md border-r border-slate-200 dark:border-slate-800/80 shrink-0 hidden md:flex flex-col justify-between transition-all duration-300 ease-in-out`}
    >
      <div className="p-3 sm:p-4">
        {/* Sidebar Header with Collapse Toggle */}
        <div className="flex items-center justify-between mb-3 px-1 sm:px-2">
          {!isCollapsed && (
            <h2 className="text-[11px] font-extrabold uppercase tracking-wider text-slate-400 dark:text-slate-500 truncate">
              Core ERP Modules
            </h2>
          )}
          {toggleSidebar && (
            <button
              onClick={toggleSidebar}
              title={isCollapsed ? 'Expand Sidebar (Ctrl/Alt+B)' : 'Collapse Sidebar to widen workspace'}
              className={`p-1.5 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition cursor-pointer ${
                isCollapsed ? 'mx-auto' : ''
              }`}
              aria-label="Toggle Sidebar"
            >
              {isCollapsed ? <ChevronRight className="w-4 h-4" /> : <ChevronLeft className="w-4 h-4" />}
            </button>
          )}
        </div>

        <nav className="space-y-1.5">
          {menuItems.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            const locked = !isFeatureUnlocked(item.planFeature);
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (locked && onLockedFeatureClick) {
                    onLockedFeatureClick(item.planFeature, 'STANDARD');
                    return;
                  }
                  if (item.isAiAction && onOpenAiCopilot) {
                    onOpenAiCopilot();
                    return;
                  }
                  setActiveTab(item.id);
                }}
                title={`${item.label} (${item.shortcut})`}
                className={`w-full flex items-center ${
                  isCollapsed ? 'justify-center px-2 py-3' : 'justify-between px-3.5 py-2.5'
                } rounded-xl text-xs font-bold transition-all cursor-pointer ${
                  isActive
                    ? 'bg-gradient-to-r from-blue-600 via-indigo-600 to-indigo-700 text-white shadow-lg shadow-indigo-600/25 border border-indigo-500/50'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-900/80 border border-transparent'
                }`}
              >
                <div className={`flex items-center min-w-0 ${isCollapsed ? 'justify-center' : 'space-x-3'}`}>
                  <Icon className={`w-4 h-4 shrink-0 transition-colors ${isActive ? 'text-white' : item.color}`} />
                  {!isCollapsed && <span className="truncate">{item.label}</span>}
                </div>
                {!isCollapsed && locked && (
                  <Lock className="w-3.5 h-3.5 text-amber-500 shrink-0" title="Requires Standard Plan" />
                )}
              </button>
            );
          })}
        </nav>
      </div>

      {/* Footer System Status Card */}
      <div className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800/80">
        {!isCollapsed ? (
          <div className="bg-gradient-to-br from-indigo-500/10 via-slate-50 dark:via-slate-900/90 to-purple-500/10 rounded-2xl p-3.5 border border-indigo-200/50 dark:border-indigo-900/40 space-y-1.5 shadow-sm">
            <div className="flex items-center space-x-2 text-xs font-bold text-slate-800 dark:text-slate-200">
              <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shadow-sm shadow-emerald-500/50"></span>
              <span>ACID Ledger Engine</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
              Real-time balance syncing & instant passbook statements.
            </p>
          </div>
        ) : (
          <div
            className="flex justify-center p-2 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800"
            title="ACID Ledger Engine: Real-time balance syncing & instant passbook statements"
          >
            <span className="w-2.5 h-2.5 rounded-full bg-emerald-500 animate-pulse shadow-sm shadow-emerald-500/50"></span>
          </div>
        )}
      </div>
    </aside>
  );
};

export default Sidebar;

