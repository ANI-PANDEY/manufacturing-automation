import React, { useState, useRef, useEffect } from 'react';
import {
  Factory,
  CreditCard,
  ShoppingCart,
  ShoppingBag,
  PackagePlus,
  Sun,
  Moon,
  Languages,
  LogOut,
  Building2,
  Edit3,
  Sliders,
  ChevronDown,
  Menu,
  X,
  LayoutDashboard,
  BookOpen,
  Users,
  Boxes,
  Plus,
  KeyRound,
  FileSpreadsheet,
  Database,
  ScrollText,
  UserCheck,
  Warehouse,
  Truck,
  AlertOctagon,
  Box,
  ShieldCheck,
  Settings,
  Sparkles,
  ArrowLeft,
  ChevronRight,
} from 'lucide-react';
import { useLanguage } from '../context/LanguageContext';
import { useAuth } from '../context/AuthContext';
import { useIndustry } from '../context/IndustryContext';
import { usePermissions } from '../hooks/usePermissions';
import NotificationBell from './NotificationBell';

const Navbar = ({
  darkMode,
  toggleTheme,
  onOpenPaymentModal,
  onOpenOrderModal,
  onOpenInwardModal,
  onOpenEditEnterpriseModal,
  onOpenIndustryModal,
  onOpenResetPasswordModal,
  onOpenMigrationModal,
  onOpenPinModal,
  activeTab,
  setActiveTab,
  isSidebarCollapsed = false,
  toggleSidebar,
  pendingApprovalsCount = 0,
  onOpenAiSearch,
  onOpenAiCopilot,
}) => {
  const { lang, setLang, t } = useLanguage();
  const { user, logout } = useAuth();
  const { activePreset } = useIndustry();
  const { hasAnyPermission, isOwnerOrAdmin } = usePermissions();

  const [isProfileMenuOpen, setIsProfileMenuOpen] = useState(false);
  const [isSettingsMenuOpen, setIsSettingsMenuOpen] = useState(false);
  const [isMobileDrawerOpen, setIsMobileDrawerOpen] = useState(false);
  const [isMobileSettingsPanelOpen, setIsMobileSettingsPanelOpen] = useState(false);
  const [aiSearchQuery, setAiSearchQuery] = useState('');
  const dropdownRef = useRef(null);
  const settingsRef = useRef(null);

  const currentCompanyName = user?.companyName || 'Sahajo Enterprise';

  // Close profile & settings dropdowns when clicking outside
  useEffect(() => {
    const handleClickOutside = (event) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target)) {
        setIsProfileMenuOpen(false);
      }
      if (settingsRef.current && !settingsRef.current.contains(event.target)) {
        setIsSettingsMenuOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('touchstart', handleClickOutside);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('touchstart', handleClickOutside);
    };
  }, []);

  // Prevent background scrolling when mobile drawer is open
  useEffect(() => {
    if (isMobileDrawerOpen) {
      document.body.style.overflow = 'hidden';
    } else {
      document.body.style.overflow = 'unset';
    }
    return () => {
      document.body.style.overflow = 'unset';
    };
  }, [isMobileDrawerOpen]);

  const handleMobileNav = (tabId) => {
    if (setActiveTab) setActiveTab(tabId);
    setIsMobileDrawerOpen(false);
  };

  return (
    <>
      <header className="w-full max-w-full overflow-x-hidden bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800/80 sticky top-0 z-40 shadow-sm font-sans transition-colors duration-200">
        <div className="w-full px-3 sm:px-4 lg:px-6 overflow-hidden">
          <div className="flex items-center justify-between h-14 sm:h-16 gap-2">
            {/* LEFT: Mobile Drawer Toggle / Brand Logo / Enterprise */}
            <div className="flex items-center space-x-1.5 sm:space-x-2.5 min-w-0">
              {/* Mobile Drawer Hamburger Button (< 768px) */}
              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  setIsMobileDrawerOpen(true);
                }}
                className="md:hidden p-1.5 rounded-xl text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 focus:outline-none transition shrink-0"
                aria-label="Open Navigation Menu"
              >
                <Menu className="w-5 h-5" />
              </button>

              {/* Sahajo Brand Logo */}
              <img
                src="/sahajo-icon.png?v=2"
                alt="Sahajo"
                className="w-8 h-8 sm:w-9 sm:h-9 rounded-xl object-cover shadow-md shadow-indigo-500/20 shrink-0 border border-slate-200/40 dark:border-slate-700/60"
              />

              <div className="flex items-center space-x-1.5 sm:space-x-2 min-w-0">
                {/* Brand Name - Hidden on extra-small mobile, shown on >= sm */}
                <span className="font-extrabold text-sm sm:text-base tracking-tight text-slate-900 dark:text-white whitespace-nowrap hidden sm:inline shrink-0">
                  {t('appTitle') || 'Sahajo ERP'}
                </span>

                {/* Unified Enterprise & Industry Pill */}
                <button
                  onClick={onOpenEditEnterpriseModal}
                  title="Click to manage Company Name & Industry Settings"
                  className="group h-9 inline-flex items-center space-x-1.5 bg-indigo-50/90 hover:bg-indigo-100 dark:bg-indigo-950/40 dark:hover:bg-indigo-900/50 text-indigo-800 dark:text-indigo-200 text-xs font-bold px-2 sm:px-2.5 rounded-xl border border-indigo-200/80 dark:border-indigo-800/60 transition max-w-[110px] sm:max-w-[155px] md:max-w-[180px] xl:max-w-[200px] 2xl:max-w-[240px] shadow-sm min-w-0 whitespace-nowrap cursor-pointer"
                >
                  <Building2 className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                  <span className="truncate text-[11px] sm:text-xs">{currentCompanyName}</span>
                  <span className="text-[9px] sm:text-[10px] bg-indigo-600 text-white dark:bg-indigo-500/30 dark:text-indigo-300 font-extrabold px-1.5 py-0.5 rounded-md shrink-0 hidden 2xl:inline-block border border-indigo-500/30">
                    {activePreset.badge}
                  </span>
                  <Edit3 className="w-3 h-3 text-indigo-400 opacity-70 group-hover:opacity-100 shrink-0 transition hidden min-[480px]:inline" />
                </button>
              </div>
            </div>

            {/* CENTER: Global Sahajo AI Search Bar (Desktop >= lg) */}
            {onOpenAiSearch && (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const q = aiSearchQuery.trim();
                  if (!q) return;
                  onOpenAiSearch(q);
                  setAiSearchQuery('');
                }}
                className="hidden lg:flex flex-1 max-w-sm mx-3"
              >
                <div className="relative w-full">
                  <Sparkles className="w-3.5 h-3.5 text-indigo-500 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={aiSearchQuery}
                    onChange={(e) => setAiSearchQuery(e.target.value)}
                    placeholder="Ask Sahajo AI..."
                    className="w-full h-9 pl-8 pr-3 rounded-full bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs text-slate-800 dark:text-slate-100 placeholder-slate-400 focus:outline-none focus:ring-2 focus:ring-indigo-500"
                  />
                </div>
              </form>
            )}

            {/* RIGHT: Responsive Controls & Profile Dropdown */}
            <div className="flex items-center space-x-1 sm:space-x-2 shrink-0">
              {/* Quick Language Toggle Button (Tablet/Desktop >= sm; available in Profile/Drawer on phone) */}
              <button
                type="button"
                onClick={() => {
                  const nextLang = lang === 'en' ? 'hi' : lang === 'hi' ? 'kn' : lang === 'kn' ? 'te' : 'en';
                  setLang(nextLang);
                }}
                className="hidden sm:inline-flex h-9 items-center space-x-1 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-700/80 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 px-2.5 rounded-xl font-bold text-xs transition cursor-pointer shadow-sm active:scale-95 shrink-0 whitespace-nowrap"
                title={`Current language: ${lang === 'hi' ? 'हिंदी (Hindi)' : lang === 'kn' ? 'ಕನ್ನಡ (Kannada)' : lang === 'te' ? 'తెలుగు (Telugu)' : 'English (EN)'}. Click to switch.`}
              >
                <Languages className="w-3.5 h-3.5 text-indigo-500 shrink-0" />
                <span className="font-extrabold text-[11px] tracking-wide">
                  {lang === 'hi' ? 'हिंदी' : lang === 'kn' ? 'ಕನ್ನಡ' : lang === 'te' ? 'తెలుగు' : 'EN'}
                </span>
              </button>

              {/* Quick Payment Button for Tablet (sm to lg; phone uses bottom '+' button) */}
              <button
                onClick={() => onOpenPaymentModal('')}
                className="hidden sm:inline-flex lg:hidden h-9 px-2.5 rounded-xl bg-gradient-to-r from-emerald-600 to-teal-600 text-white font-extrabold text-xs items-center gap-1 shadow-sm shadow-emerald-600/30 active:scale-95 shrink-0 whitespace-nowrap"
                title="Receive Payment"
              >
                <CreditCard className="w-3.5 h-3.5 shrink-0" />
                <span className="text-xs font-bold whitespace-nowrap">
                  Pay
                </span>
              </button>

              {/* Quick Dispatch Button for Tablet (640px to 1023px) */}
              <button
                onClick={onOpenOrderModal}
                className="hidden sm:inline-flex lg:hidden h-9 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-bold text-xs items-center gap-1 shadow-sm shadow-sky-600/20 active:scale-95 shrink-0 whitespace-nowrap"
                title="Create Dispatch Invoice"
              >
                <ShoppingCart className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[11px] whitespace-nowrap">{t('createDispatch') || 'Invoice'}</span>
              </button>

              {/* My Plan & Renewal Subtle Badge (Owner/Admin Only) */}
              {isOwnerOrAdmin && user?.subscription && (
                <div
                  className="hidden xl:inline-flex items-center space-x-1.5 h-9 px-2.5 rounded-xl bg-indigo-500/10 border border-indigo-500/20 text-indigo-700 dark:text-indigo-300 text-[11px] font-bold shrink-0 whitespace-nowrap"
                  title={`Plan: ${user.subscription?.plan_id?.name || 'Active'} | Next Renewal: ${user.subscription?.renewal_date
                    ? new Date(user.subscription.renewal_date).toLocaleDateString('en-IN', {
                      day: '2-digit',
                      month: 'short',
                      year: 'numeric',
                    })
                    : 'N/A'
                    }`}
                >
                  <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                  <span>{user.subscription?.plan_id?.name || 'Plan'}</span>
                  {user.subscription?.renewal_date && (
                    <span className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">
                      • Renews{' '}
                      {new Date(user.subscription.renewal_date).toLocaleDateString('en-IN', {
                        day: '2-digit',
                        month: 'short',
                      })}
                    </span>
                  )}
                </div>
              )}

              {/* Direct Compact Reset Password / PIN Button (Owner/Admin Only) */}
              {isOwnerOrAdmin && (
                <button
                  onClick={() => onOpenResetPasswordModal && onOpenResetPasswordModal()}
                  className="hidden sm:inline-flex h-9 items-center space-x-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 sm:px-2.5 rounded-xl font-bold text-xs transition cursor-pointer shadow-sm active:scale-95 shrink-0 whitespace-nowrap"
                  title="Reset or Change Password with Secret PIN"
                >
                  <KeyRound className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="hidden 2xl:inline whitespace-nowrap">{t('resetPin')}</span>
                </button>
              )}

              {/* Pending Approvals Badge (Owner/Admin Only) */}
              {isOwnerOrAdmin && (
                <button
                  type="button"
                  onClick={() => setActiveTab('approvals')}
                  className="relative h-9 inline-flex items-center space-x-1.5 bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 border border-amber-500/30 px-2 sm:px-2.5 rounded-xl font-bold text-xs transition cursor-pointer shadow-sm active:scale-95 shrink-0 whitespace-nowrap"
                  title="Approvals Inbox (Payments & Large Dispatches)"
                >
                  <ShieldCheck className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span className="hidden xl:inline whitespace-nowrap">{t('approvals')}</span>
                  {pendingApprovalsCount > 0 && (
                    <span className="px-1.5 py-0.2 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black leading-tight">
                      {pendingApprovalsCount}
                    </span>
                  )}
                </button>
              )}

              {/* Smart Notification Center Bell */}
              <NotificationBell onNavigateTab={setActiveTab} />

              {/* Dedicated Settings Gear Hover Window (Owner/Admin Only, Desktop >= md; Mobile uses Drawer) */}
              {isOwnerOrAdmin && (
                <div
                  className="hidden md:block relative z-50 shrink-0"
                  ref={settingsRef}
                  onMouseEnter={() => setIsSettingsMenuOpen(true)}
                  onMouseLeave={() => setIsSettingsMenuOpen(false)}
                >
                  <button
                    type="button"
                    id="owner-settings-btn"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      setIsProfileMenuOpen(false);
                      setIsSettingsMenuOpen((prev) => !prev);
                    }}
                    className="h-9 w-9 inline-flex items-center justify-center rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 transition cursor-pointer"
                    title="Organization Settings"
                    aria-expanded={isSettingsMenuOpen}
                    aria-haspopup="true"
                  >
                    <Settings className={`w-4 h-4 text-indigo-500 transition-transform duration-300 ${isSettingsMenuOpen ? 'rotate-90' : ''}`} />
                  </button>

                  {isSettingsMenuOpen && (
                    <div className="absolute right-0 top-full pt-2 w-64 max-w-[calc(100vw-1.5rem)] z-50 animate-fadeIn">
                      <div className="bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-2.5 space-y-1 text-xs font-bold text-slate-700 dark:text-slate-200">
                        <div className="px-2.5 py-1.5 text-[10px] font-black uppercase tracking-wider text-slate-400 border-b border-slate-100 dark:border-slate-800 mb-1">
                          Organization Settings
                        </div>

                        <button
                          onClick={() => {
                            setIsSettingsMenuOpen(false);
                            onOpenEditEnterpriseModal();
                          }}
                          className="w-full flex items-center space-x-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <Building2 className="w-4 h-4 text-slate-400" />
                          <span>Edit Enterprise Title</span>
                        </button>

                        <button
                          onClick={() => {
                            setIsSettingsMenuOpen(false);
                            onOpenIndustryModal();
                          }}
                          className="w-full flex items-center space-x-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <Sliders className="w-4 h-4 text-slate-400" />
                          <span>Switch Industry Preset</span>
                        </button>

                        <button
                          onClick={() => {
                            setIsSettingsMenuOpen(false);
                            setActiveTab && setActiveTab('team');
                          }}
                          className="w-full flex items-center space-x-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <Users className="w-4 h-4 text-sky-500" />
                          <span>Team &amp; Staff RBAC</span>
                        </button>

                        <button
                          onClick={() => {
                            setIsSettingsMenuOpen(false);
                            setActiveTab && setActiveTab('billing');
                          }}
                          className="w-full flex items-center space-x-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <CreditCard className="w-4 h-4 text-emerald-500" />
                          <span>Plan, Renewal &amp; GST Billing</span>
                        </button>

                        <button
                          onClick={() => {
                            setIsSettingsMenuOpen(false);
                            setActiveTab && setActiveTab('audit-logs');
                          }}
                          className="w-full flex items-center space-x-2.5 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <ScrollText className="w-4 h-4 text-purple-500" />
                          <span>Audit Logs</span>
                        </button>

                        <div className="pt-1 mt-1 border-t border-slate-100 dark:border-slate-800">
                          <button
                            onClick={() => {
                              setIsSettingsMenuOpen(false);
                              onOpenResetPasswordModal && onOpenResetPasswordModal();
                            }}
                            className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-amber-500/10 transition text-left cursor-pointer text-amber-600 dark:text-amber-400"
                          >
                            <div className="flex items-center space-x-2.5">
                              <KeyRound className="w-4 h-4 text-amber-500" />
                              <span className="font-semibold text-xs">Reset / Change Password</span>
                            </div>
                            <span className="text-[9px] bg-amber-500/15 text-amber-600 dark:text-amber-400 font-bold px-1.5 py-0.5 rounded font-mono">
                              PIN
                            </span>
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* User Profile & System Controls Dropdown */}
              <div className="relative z-50 shrink-0" ref={dropdownRef}>
                <button
                  type="button"
                  id="admin-profile-btn"
                  onClick={(e) => {
                    e.preventDefault();
                    e.stopPropagation();
                    setIsProfileMenuOpen((prev) => !prev);
                  }}
                  className="h-9 inline-flex items-center space-x-1.5 sm:space-x-2 bg-slate-100 hover:bg-slate-200 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 rounded-xl px-2 sm:px-2.5 transition text-left cursor-pointer shrink-0 whitespace-nowrap"
                  aria-expanded={isProfileMenuOpen}
                  aria-haspopup="true"
                >
                  <div className="w-6 h-6 rounded-lg bg-gradient-to-br from-indigo-500 to-purple-600 text-white flex items-center justify-center font-black text-xs shrink-0 shadow-sm">
                    {user?.name ? user.name.charAt(0).toUpperCase() : 'A'}
                  </div>
                  <div className="hidden sm:block leading-none pr-0.5">
                    <p className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate max-w-[65px] lg:max-w-[85px]">
                      {user?.name || 'Admin'}
                    </p>
                    <p className="text-[9px] font-extrabold text-indigo-600 dark:text-indigo-400 uppercase tracking-wide">
                      {user?.role || 'ADMIN'}
                    </p>
                  </div>
                  <ChevronDown className={`w-3.5 h-3.5 text-slate-400 shrink-0 transition-transform ${isProfileMenuOpen ? 'rotate-180' : ''}`} />
                </button>

                {/* Profile & Controls Dropdown Menu */}
                {isProfileMenuOpen && (
                  <div className="absolute right-0 top-full mt-2 w-64 max-w-[calc(100vw-1.5rem)] bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 rounded-2xl shadow-2xl p-3 z-50 animate-fadeIn space-y-2.5">
                    {/* Account Info Header */}
                    <div className="p-2.5 bg-slate-50 dark:bg-slate-950 rounded-xl border border-slate-200/80 dark:border-slate-800 space-y-1">
                      <p className="text-xs font-bold text-slate-900 dark:text-white">{user?.name}</p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                        {user?.email || 'admin@erp.com'}
                      </p>
                      <div className="flex items-center gap-1.5 pt-1">
                        <span className="text-[9px] font-extrabold uppercase bg-indigo-500/15 text-indigo-600 dark:text-indigo-400 px-2 py-0.5 rounded font-mono border border-indigo-500/30">
                          {user?.role || 'ADMIN'}
                        </span>
                        <span className="text-[9px] font-extrabold uppercase bg-purple-500/15 text-purple-600 dark:text-purple-400 px-2 py-0.5 rounded font-mono border border-purple-500/30">
                          {activePreset.badge}
                        </span>
                      </div>
                    </div>

                    {/* Settings Actions List */}
                    <div className="space-y-1 text-xs font-bold text-slate-700 dark:text-slate-200">
                      {/* Language Switcher Row */}
                      <div className="flex items-center justify-between p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition">
                        <div className="flex items-center space-x-2">
                          <Languages className="w-4 h-4 text-slate-400" />
                          <span>Language</span>
                        </div>
                        <select
                          value={lang}
                          onChange={(e) => setLang(e.target.value)}
                          className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold rounded-lg px-2 py-1 focus:outline-none cursor-pointer border border-slate-200 dark:border-slate-700"
                        >
                          <option value="en">English (EN)</option>
                          <option value="hi">हिंदी (Hindi)</option>
                          <option value="kn">ಕನ್ನಡ (Kannada)</option>
                          <option value="te">తెలుగు (Telugu)</option>
                        </select>
                      </div>

                      {/* Theme Switcher Row */}
                      <button
                        onClick={toggleTheme}
                        className="w-full flex items-center justify-between p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                      >
                        <div className="flex items-center space-x-2">
                          {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-600" />}
                          <span>{darkMode ? 'Light Theme' : 'Dark Theme'}</span>
                        </div>
                        <span className="text-[10px] font-mono text-indigo-700 dark:text-indigo-300 bg-indigo-50 dark:bg-indigo-950 px-2 py-0.5 rounded border border-indigo-200 dark:border-indigo-800 font-bold">
                          {darkMode ? 'DARK' : 'LIGHT'}
                        </span>
                      </button>

                      {/* Quick Switch Staff PIN */}
                      {onOpenPinModal && (
                        <button
                          onClick={() => {
                            setIsProfileMenuOpen(false);
                            onOpenPinModal();
                          }}
                          className="w-full flex items-center space-x-2 p-2 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left cursor-pointer"
                        >
                          <UserCheck className="w-4 h-4 text-indigo-500" />
                          <span>Staff Quick Switch (PIN)</span>
                        </button>
                      )}
                    </div>

                    {/* Logout Button */}
                    <div className="pt-1 border-t border-slate-200 dark:border-slate-800">
                      <button
                        onClick={logout}
                        className="w-full flex items-center justify-center space-x-2 bg-rose-50 hover:bg-rose-100 dark:bg-rose-500/10 dark:hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 border border-rose-200 dark:border-rose-500/30 py-2 rounded-xl text-xs font-bold transition cursor-pointer"
                      >
                        <LogOut className="w-4 h-4" />
                        <span>Logout Account</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      </header>

      {/* MOBILE SLIDE-OUT DRAWER OVERLAY */}
      {isMobileDrawerOpen && (
        <div className="fixed inset-0 z-50 md:hidden flex">
          {/* Backdrop */}
          <div
            className="fixed inset-0 bg-slate-950/70 backdrop-blur-sm transition-opacity"
            onClick={() => setIsMobileDrawerOpen(false)}
          ></div>

          {/* Drawer Content */}
          <div className="relative w-4/5 max-w-xs bg-white dark:bg-slate-900 h-full shadow-2xl flex flex-col justify-between p-4 z-10 overflow-y-auto">
            <div>
              {/* Drawer Header */}
              <div className="flex items-center justify-between pb-3 border-b border-slate-200 dark:border-slate-800 mb-4">
                <div className="flex items-center space-x-2.5">
                  <div className="w-8 h-8 rounded-lg bg-gradient-to-tr from-blue-600 to-indigo-600 text-white flex items-center justify-center font-bold">
                    <Factory className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="font-extrabold text-sm text-slate-900 dark:text-white leading-tight">
                      Manufacturing ERP
                    </h3>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[170px]">
                      {currentCompanyName}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setIsMobileDrawerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <X className="w-5 h-5" />
                </button>
              </div>

              {/* ERP Module Navigation Links */}
              <div className="space-y-1 mb-5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-2">
                  Navigation
                </p>
                {[
                  { id: 'dashboard', label: t('overviewDashboard'), icon: LayoutDashboard, color: 'text-sky-500', perms: [] },
                  { id: 'ledger', label: t('partyLedger'), icon: BookOpen, color: 'text-amber-500', perms: ['can_receive_payment', 'can_view_reports'] },
                  { id: 'parties', label: t('partyDirectory'), icon: Users, color: 'text-indigo-500', perms: ['can_create_bill', 'can_receive_payment', 'can_view_reports'] },
                  { id: 'orders', label: t('dispatchInvoices'), icon: ShoppingBag, color: 'text-blue-500', perms: ['can_create_bill', 'can_edit_bill', 'can_delete_bill'] },
                  { id: 'inventory', label: t('inventoryStock'), icon: Boxes, color: 'text-purple-500', perms: ['can_edit_stock'] },
                  { id: 'warehouses', label: t('warehousesStock'), icon: Warehouse, color: 'text-emerald-500', perms: ['can_edit_stock'] },
                  { id: 'shipments', label: t('purchaseShipments'), icon: Truck, color: 'text-cyan-500', perms: ['can_manage_shipments', 'can_edit_stock'] },
                  { id: 'damaged', label: t('damagedProducts'), icon: AlertOctagon, color: 'text-rose-500', perms: ['can_manage_shipments', 'can_edit_stock'] },
                  { id: 'approvals', label: t('approvalsInbox'), icon: ShieldCheck, color: 'text-amber-500', ownerOnly: true },
                  { id: 'migration', label: t('oldDataMigration'), icon: Database, color: 'text-emerald-500', perms: ['can_edit_stock', 'can_view_reports'] },
                ]
                  .filter((item) => (item.ownerOnly ? isOwnerOrAdmin : hasAnyPermission(item.perms)))
                  .map((item) => {
                  const ItemIcon = item.icon;
                  const isActive = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleMobileNav(item.id)}
                      className={`w-full flex items-center space-x-3 px-3 py-2.5 rounded-xl text-xs font-bold transition text-left ${isActive
                        ? 'bg-indigo-600 text-white shadow-md shadow-indigo-600/30'
                        : 'text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                        }`}
                    >
                      <ItemIcon className={`w-4 h-4 ${isActive ? 'text-white' : item.color}`} />
                      <span className="flex-1">{item.label}</span>
                      {item.id === 'approvals' && pendingApprovalsCount > 0 && (
                        <span className="px-2 py-0.5 rounded-full bg-amber-500 text-slate-950 text-[10px] font-black">
                          {pendingApprovalsCount}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>

              {/* Settings Gear Button (Mobile Slider - Opens Separate Settings Panel, Owner Only) */}
              {isOwnerOrAdmin && (
                <div className="mb-5">
                  <button
                    type="button"
                    onClick={() => {
                      setIsMobileDrawerOpen(false);
                      setIsMobileSettingsPanelOpen(true);
                    }}
                    className="w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl text-xs font-extrabold bg-slate-100 hover:bg-slate-200 dark:bg-slate-800/80 dark:hover:bg-slate-800 text-slate-800 dark:text-slate-100 border border-slate-200 dark:border-slate-700 transition"
                  >
                    <span className="flex items-center space-x-3">
                      <Settings className="w-4 h-4 text-indigo-500" />
                      <span>Settings</span>
                    </span>
                    <ChevronRight className="w-4 h-4 text-slate-400" />
                  </button>
                </div>
              )}

              {/* Quick Actions in Drawer */}
              <div className="space-y-2 mb-5">
                <p className="text-[10px] font-extrabold uppercase tracking-wider text-slate-400 mb-2 px-2">
                  Quick Actions
                </p>
                <button
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    onOpenPaymentModal('');
                  }}
                  className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20"
                >
                  <CreditCard className="w-4 h-4 text-emerald-500" />
                  <span>Receive Payment</span>
                </button>

                <button
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    onOpenOrderModal();
                  }}
                  className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold bg-sky-500/10 text-sky-700 dark:text-sky-300 border border-sky-500/20"
                >
                  <ShoppingCart className="w-4 h-4 text-sky-500" />
                  <span>Create Dispatch Invoice</span>
                </button>

                <button
                  onClick={() => {
                    setIsMobileDrawerOpen(false);
                    onOpenInwardModal();
                  }}
                  className="w-full flex items-center space-x-2.5 px-3 py-2 rounded-xl text-xs font-bold bg-purple-500/10 text-purple-700 dark:text-purple-300 border border-purple-500/20"
                >
                  <PackagePlus className="w-4 h-4 text-purple-500" />
                  <span>Inward Raw Material</span>
                </button>
              </div>

            </div>

            {/* Drawer Footer: Theme, Lang, Logout */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between">
                <button
                  onClick={toggleTheme}
                  className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-bold flex items-center gap-1.5"
                >
                  {darkMode ? <Sun className="w-4 h-4 text-amber-400" /> : <Moon className="w-4 h-4 text-indigo-500" />}
                  <span>{darkMode ? 'Light Mode' : 'Dark Mode'}</span>
                </button>

                <select
                  value={lang}
                  onChange={(e) => setLang(e.target.value)}
                  className="bg-slate-100 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-xs font-bold rounded-xl px-2 py-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <option value="en">English</option>
                  <option value="hi">हिंदी</option>
                  <option value="kn">ಕನ್ನಡ</option>
                  <option value="te">తెలుగు</option>
                </select>
              </div>

              <button
                onClick={() => {
                  setIsMobileDrawerOpen(false);
                  logout();
                }}
                className="w-full flex items-center justify-center space-x-2 bg-rose-500/10 hover:bg-rose-500/20 text-rose-500 border border-rose-500/30 py-2.5 rounded-xl text-xs font-bold transition"
              >
                <LogOut className="w-4 h-4" />
                <span>Logout ({user?.name || 'Account'})</span>
              </button>
            </div>
          </div>
        </div>
      )}
      {/* Separate Mobile Settings Panel (Mobile Only, Only Settings Options) */}
      {isMobileSettingsPanelOpen && isOwnerOrAdmin && (
        <div
          className="md:hidden fixed inset-0 z-50 bg-slate-950/75 backdrop-blur-sm flex justify-start"
          onClick={() => setIsMobileSettingsPanelOpen(false)}
        >
          <div
            className="w-72 max-w-[85vw] bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 h-full flex flex-col p-4 shadow-2xl overflow-y-auto"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between pb-3 mb-4 border-b border-slate-200 dark:border-slate-800">
              <div className="flex items-center space-x-2">
                <button
                  type="button"
                  onClick={() => {
                    setIsMobileSettingsPanelOpen(false);
                    setIsMobileDrawerOpen(true);
                  }}
                  className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                  aria-label="Back to Menu"
                >
                  <ArrowLeft className="w-4 h-4" />
                </button>
                <div className="flex items-center space-x-2">
                  <Settings className="w-4 h-4 text-indigo-500" />
                  <span className="font-black text-sm text-slate-900 dark:text-white">Settings</span>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsMobileSettingsPanelOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                aria-label="Close Settings"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2 text-xs font-bold text-slate-700 dark:text-slate-200">
              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  onOpenEditEnterpriseModal();
                }}
                className="w-full min-h-[44px] flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              >
                <Building2 className="w-4 h-4 text-slate-400 shrink-0" />
                <span>Edit Enterprise Title</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  onOpenIndustryModal();
                }}
                className="w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              >
                <span className="flex items-center space-x-3">
                  <Sliders className="w-4 h-4 text-slate-400 shrink-0" />
                  <span>Switch Industry Preset</span>
                </span>
                <span className="text-[9px] bg-indigo-500/20 text-indigo-400 px-1.5 py-0.5 rounded font-mono">
                  {activePreset.badge}
                </span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  setActiveTab && setActiveTab('team');
                }}
                className="w-full min-h-[44px] flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              >
                <Users className="w-4 h-4 text-sky-500 shrink-0" />
                <span>Team &amp; Staff RBAC</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  setActiveTab && setActiveTab('billing');
                }}
                className="w-full min-h-[44px] flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              >
                <CreditCard className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Plan, Renewal &amp; GST Billing</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  setActiveTab && setActiveTab('audit-logs');
                }}
                className="w-full min-h-[44px] flex items-center space-x-3 px-3 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/70 hover:bg-slate-100 dark:hover:bg-slate-800 transition text-left"
              >
                <ScrollText className="w-4 h-4 text-purple-500 shrink-0" />
                <span>Audit Logs</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setIsMobileSettingsPanelOpen(false);
                  onOpenResetPasswordModal && onOpenResetPasswordModal();
                }}
                className="w-full min-h-[44px] flex items-center justify-between px-3 py-2.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20 transition text-left"
              >
                <span className="flex items-center space-x-3">
                  <KeyRound className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>{t('changePassword')}</span>
                </span>
                <span className="text-[9px] bg-amber-500/20 text-amber-500 px-1.5 py-0.5 rounded font-mono">
                  PIN
                </span>
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
};

export default Navbar;
