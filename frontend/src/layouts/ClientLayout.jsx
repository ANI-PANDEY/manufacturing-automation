import React, { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { ShieldAlert, ArrowLeft } from 'lucide-react';
import Navbar from '../components/Navbar';
import Sidebar from '../components/Sidebar';
import DashboardPage from '../pages/DashboardPage';
import PartyLedger from '../pages/PartyLedger';
import PartiesPage from '../pages/PartiesPage';
import OrdersPage from '../pages/OrdersPage';
import InventoryPage from '../pages/InventoryPage';
import WarehouseInventoryPage from '../pages/WarehouseInventoryPage';
import PurchaseShipmentsPage from '../pages/PurchaseShipmentsPage';
import DamagedProductsPage from '../pages/DamagedProductsPage';
import BoxFitCalculatorPage from '../pages/BoxFitCalculatorPage';
import ApprovalsInboxPage from '../pages/ApprovalsInboxPage';
import TeamSettingsPage from '../pages/settings/TeamSettingsPage';
import BillingSettingsPage from '../pages/settings/BillingSettingsPage';
import AuditLogsSettingsPage from '../pages/settings/AuditLogsSettingsPage';
import NotificationsPage from '../pages/NotificationsPage';
import MobileBottomNav from '../components/MobileBottomNav';
import StaffPinSwitchModal from '../components/StaffPinSwitchModal';

import ReceivePaymentModal from '../components/ReceivePaymentModal';
import CreateOrderModal from '../components/CreateOrderModal';
import InwardMaterialModal from '../components/InwardMaterialModal';
import EditEnterpriseModal from '../components/EditEnterpriseModal';
import IndustrySelectorModal from '../components/IndustrySelectorModal';
import ResetPasswordModal from '../components/ResetPasswordModal';
import DataMigrationModal from '../components/DataMigrationModal';

import { partyService, approvalService } from '../services/api';
import { useAuth } from '../context/AuthContext';

const ClientLayout = ({ darkMode, toggleTheme }) => {
  const navigate = useNavigate();
  const { user, isAuthenticated, impersonatedTenant, stopImpersonation } = useAuth();

  const [activeTab, setActiveTab] = useState('dashboard');
  const [parties, setParties] = useState([]);
  const [refreshTrigger, setRefreshTrigger] = useState(0);
  const [pendingApprovalsCount, setPendingApprovalsCount] = useState(0);

  // Modals state
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [isOrderModalOpen, setIsOrderModalOpen] = useState(false);
  const [isInwardModalOpen, setIsInwardModalOpen] = useState(false);
  const [isEditEnterpriseModalOpen, setIsEditEnterpriseModalOpen] = useState(false);
  const [isIndustryModalOpen, setIsIndustryModalOpen] = useState(false);
  const [isResetPasswordModalOpen, setIsResetPasswordModalOpen] = useState(false);
  const [isMigrationModalOpen, setIsMigrationModalOpen] = useState(false);
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [migrationModule, setMigrationModule] = useState('parties');

  const [isSidebarCollapsed, setIsSidebarCollapsed] = useState(() => {
    const saved = localStorage.getItem('sidebar_collapsed');
    if (saved !== null) return saved === 'true';
    return typeof window !== 'undefined' && window.innerWidth >= 768 && window.innerWidth < 1366;
  });

  const toggleSidebar = () => {
    setIsSidebarCollapsed((prev) => {
      const next = !prev;
      localStorage.setItem('sidebar_collapsed', String(next));
      return next;
    });
  };

  const [preselectedPartyId, setPreselectedPartyId] = useState('');

  const handleOpenMigrationModal = (mod = 'parties') => {
    setMigrationModule(mod);
    setIsMigrationModalOpen(true);
  };

  useEffect(() => {
    if (activeTab === 'migration') {
      handleOpenMigrationModal('parties');
      setActiveTab('dashboard');
    }
  }, [activeTab]);

  useEffect(() => {
    const handleKeyDown = (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) {
        if (e.key === 'Escape') {
          setIsPaymentModalOpen(false);
          setIsOrderModalOpen(false);
          setIsInwardModalOpen(false);
          setIsEditEnterpriseModalOpen(false);
          setIsIndustryModalOpen(false);
          setIsResetPasswordModalOpen(false);
          setIsMigrationModalOpen(false);
        }
        return;
      }

      if (e.altKey || e.metaKey) {
        const key = e.key.toLowerCase();
        if (key === 'i') {
          e.preventDefault();
          setIsInwardModalOpen((prev) => !prev);
        } else if (key === 'd') {
          e.preventDefault();
          setIsOrderModalOpen((prev) => !prev);
        } else if (key === 'p') {
          e.preventDefault();
          handleOpenPaymentModal('');
        } else if (key === '1') {
          e.preventDefault();
          setActiveTab('dashboard');
        } else if (key === '2') {
          e.preventDefault();
          setActiveTab('ledger');
        } else if (key === '3') {
          e.preventDefault();
          setActiveTab('parties');
        } else if (key === '4') {
          e.preventDefault();
          setActiveTab('orders');
        } else if (key === '5') {
          e.preventDefault();
          setActiveTab('inventory');
        } else if (key === '6' || key === 'm') {
          e.preventDefault();
          handleOpenMigrationModal('parties');
        }
      } else if (e.key === 'Escape') {
        setIsPaymentModalOpen(false);
        setIsOrderModalOpen(false);
        setIsInwardModalOpen(false);
        setIsEditEnterpriseModalOpen(false);
        setIsIndustryModalOpen(false);
        setIsResetPasswordModalOpen(false);
        setIsMigrationModalOpen(false);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  useEffect(() => {
    if (isAuthenticated) {
      fetchParties();
      approvalService.getPending({ status: 'PENDING' })
        .then((res) => {
          if (res.data?.success) setPendingApprovalsCount(res.data.pendingCount || 0);
        })
        .catch(() => {});
    }
  }, [refreshTrigger, isAuthenticated, impersonatedTenant?._id]);

  const fetchParties = async () => {
    try {
      const res = await partyService.getAll();
      if (res.data?.success) {
        setParties(res.data.parties || []);
      }
    } catch (err) {
      console.error('Error loading parties:', err);
    }
  };

  const handleTriggerRefresh = () => {
    setRefreshTrigger((prev) => prev + 1);
  };

  const handleOpenPaymentModal = (partyId = '') => {
    setPreselectedPartyId(partyId);
    setIsPaymentModalOpen(true);
  };

  const handleSelectPartyForLedger = (partyId) => {
    setPreselectedPartyId(partyId);
    setActiveTab('ledger');
  };

  const handleExitImpersonation = () => {
    stopImpersonation();
    navigate('/super-admin');
  };

  return (
    <div className="min-h-screen w-full max-w-full overflow-x-hidden bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-slate-100 flex flex-col font-sans transition-colors duration-200">
      {/* Super Admin Safe Impersonation Banner */}
      {user?.role === 'super_admin' && impersonatedTenant && (
        <div className="bg-gradient-to-r from-amber-500 via-orange-500 to-amber-500 text-slate-950 px-4 py-2 flex items-center justify-between gap-3 text-xs font-extrabold z-50 shadow-md">
          <div className="flex items-center gap-2">
            <ShieldAlert className="w-4 h-4 shrink-0" />
            <span>
              Super Admin Preview Mode: Viewing <strong>{impersonatedTenant.company_name}</strong>
            </span>
          </div>
          <button
            onClick={handleExitImpersonation}
            className="inline-flex items-center gap-1.5 bg-slate-950 hover:bg-slate-800 text-white px-3 py-1 rounded-lg text-[11px] font-bold transition cursor-pointer shrink-0"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Exit to Super Admin</span>
          </button>
        </div>
      )}

      {/* Top Header with Theme Switcher & Admin Logout */}
      <Navbar
        darkMode={darkMode}
        toggleTheme={toggleTheme}
        onOpenPaymentModal={() => handleOpenPaymentModal('')}
        onOpenOrderModal={() => setIsOrderModalOpen(true)}
        onOpenInwardModal={() => setIsInwardModalOpen(true)}
        onOpenEditEnterpriseModal={() => setIsEditEnterpriseModalOpen(true)}
        onOpenIndustryModal={() => setIsIndustryModalOpen(true)}
        onOpenResetPasswordModal={() => setIsResetPasswordModalOpen(true)}
        onOpenMigrationModal={handleOpenMigrationModal}
        onOpenPinModal={() => setIsPinModalOpen(true)}
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        isSidebarCollapsed={isSidebarCollapsed}
        toggleSidebar={toggleSidebar}
        pendingApprovalsCount={pendingApprovalsCount}
      />

      <div className="flex flex-1 overflow-hidden w-full">
        {/* Navigation Sidebar (Desktop & Tablet) */}
        <Sidebar
          activeTab={activeTab}
          setActiveTab={setActiveTab}
          isCollapsed={isSidebarCollapsed}
          toggleSidebar={toggleSidebar}
        />

        {/* Main Content Area */}
        <main className="flex-1 overflow-y-auto overflow-x-hidden p-3 sm:p-5 lg:p-6 xl:p-8 pb-28 sm:pb-24 md:pb-8 custom-scrollbar w-full">
          <div className="w-full max-w-7xl mx-auto">
            {activeTab === 'dashboard' && (
              <DashboardPage
                onNavigate={setActiveTab}
                onOpenPaymentModal={handleOpenPaymentModal}
                onOpenOrderModal={() => setIsOrderModalOpen(true)}
                onOpenInwardModal={() => setIsInwardModalOpen(true)}
                onOpenMigrationModal={handleOpenMigrationModal}
                refreshTrigger={refreshTrigger}
                pendingApprovalsCount={pendingApprovalsCount}
              />
            )}

            {activeTab === 'ledger' && (
              <PartyLedger
                parties={parties}
                selectedPartyId={preselectedPartyId}
                onOpenPaymentModal={handleOpenPaymentModal}
                refreshTrigger={refreshTrigger}
              />
            )}

            {activeTab === 'parties' && (
              <PartiesPage
                parties={parties}
                onSelectPartyForLedger={handleSelectPartyForLedger}
                onOpenPaymentModal={handleOpenPaymentModal}
                refreshParties={fetchParties}
              />
            )}

            {activeTab === 'orders' && (
              <OrdersPage
                onOpenOrderModal={() => setIsOrderModalOpen(true)}
                refreshTrigger={refreshTrigger}
              />
            )}

            {activeTab === 'inventory' && (
              <InventoryPage
                onOpenInwardModal={() => setIsInwardModalOpen(true)}
                refreshTrigger={refreshTrigger}
              />
            )}

            {activeTab === 'warehouses' && (
              <WarehouseInventoryPage refreshTrigger={refreshTrigger} />
            )}

            {activeTab === 'shipments' && (
              <PurchaseShipmentsPage refreshTrigger={refreshTrigger} />
            )}

            {activeTab === 'damaged' && (
              <DamagedProductsPage refreshTrigger={refreshTrigger} />
            )}

            {activeTab === 'box-fit' && <BoxFitCalculatorPage />}

            {activeTab === 'approvals' && (
              <ApprovalsInboxPage onApprovalsChanged={handleTriggerRefresh} />
            )}

            {activeTab === 'team' && (
              <TeamSettingsPage onOpenPinModal={() => setIsPinModalOpen(true)} />
            )}

            {activeTab === 'billing' && <BillingSettingsPage />}

            {activeTab === 'audit-logs' && <AuditLogsSettingsPage />}

            {activeTab === 'notifications' && <NotificationsPage />}
          </div>
        </main>
      </div>

      {/* Mobile Sticky Bottom Navigation Bar */}
      <MobileBottomNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        onOpenPaymentModal={handleOpenPaymentModal}
        onOpenOrderModal={() => setIsOrderModalOpen(true)}
        onOpenInwardModal={() => setIsInwardModalOpen(true)}
        pendingApprovalsCount={pendingApprovalsCount}
      />

      {/* Global Modals */}
      <ReceivePaymentModal
        isOpen={isPaymentModalOpen}
        onClose={() => setIsPaymentModalOpen(false)}
        parties={parties}
        selectedPartyId={preselectedPartyId}
        onSuccess={handleTriggerRefresh}
      />

      <CreateOrderModal
        isOpen={isOrderModalOpen}
        onClose={() => setIsOrderModalOpen(false)}
        parties={parties}
        onSuccess={handleTriggerRefresh}
      />

      <InwardMaterialModal
        isOpen={isInwardModalOpen}
        onClose={() => setIsInwardModalOpen(false)}
        parties={parties}
        onSuccess={handleTriggerRefresh}
      />

      <EditEnterpriseModal
        isOpen={isEditEnterpriseModalOpen}
        onClose={() => setIsEditEnterpriseModalOpen(false)}
      />

      <IndustrySelectorModal
        isOpen={isIndustryModalOpen}
        onClose={() => setIsIndustryModalOpen(false)}
      />

      <ResetPasswordModal
        isOpen={isResetPasswordModalOpen}
        onClose={() => setIsResetPasswordModalOpen(false)}
      />

      <DataMigrationModal
        isOpen={isMigrationModalOpen}
        onClose={() => setIsMigrationModalOpen(false)}
        initialModule={migrationModule}
        existingParties={parties}
        onSuccess={handleTriggerRefresh}
      />

      <StaffPinSwitchModal
        isOpen={isPinModalOpen}
        onClose={() => setIsPinModalOpen(false)}
      />
    </div>
  );
};

export default ClientLayout;
