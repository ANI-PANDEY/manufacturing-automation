import React, { useState, useEffect } from 'react';
import { Routes, Route, Navigate } from 'react-router-dom';
import LoginPage from './pages/LoginPage';
import SubscriptionExpiredPage from './pages/SubscriptionExpiredPage';
import ClientLayout from './layouts/ClientLayout';
import SuperAdminLayout from './layouts/SuperAdminLayout';
import SuperAdminOverview from './pages/superadmin/SuperAdminOverview';
import TenantsPage from './pages/superadmin/TenantsPage';
import PlansPage from './pages/superadmin/PlansPage';
import RenewalsPage from './pages/superadmin/RenewalsPage';
import AuditLogsPage from './pages/superadmin/AuditLogsPage';
import { useAuth } from './context/AuthContext';

const App = () => {
  const { isAuthenticated, loading, user, impersonatedTenant, getPostLoginRoute } = useAuth();

  // Theme Mode state (Dark / Light)
  const [darkMode, setDarkMode] = useState(() => {
    const saved = localStorage.getItem('theme');
    return saved !== null ? saved === 'dark' : true;
  });

  useEffect(() => {
    if (darkMode) {
      document.documentElement.classList.add('dark');
      localStorage.setItem('theme', 'dark');
    } else {
      document.documentElement.classList.remove('dark');
      localStorage.setItem('theme', 'light');
    }
  }, [darkMode]);

  const toggleTheme = () => setDarkMode((prev) => !prev);

  if (loading) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-slate-50 via-cyan-50/50 to-orange-50/40 flex items-center justify-center p-6">
        <div className="text-center space-y-5 bg-white/95 backdrop-blur-xl border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-200/70 px-10 py-9 max-w-xs w-full">
          <div className="relative w-20 h-20 mx-auto flex items-center justify-center">
            <div className="absolute inset-0 rounded-full bg-gradient-to-tr from-cyan-400 via-orange-400 to-purple-500 animate-spin p-[3px]">
              <div className="w-full h-full rounded-full bg-white"></div>
            </div>
            <img
              src="/sahajo-icon.png?v=2"
              alt="Sahajo"
              className="relative w-12 h-12 rounded-2xl object-contain"
            />
          </div>
          <img
            src="/sahajo-logo.jpg?v=3"
            alt="Sahajo"
            className="h-10 w-auto mx-auto object-contain"
          />
          <div className="space-y-2">
            <div className="w-full h-1.5 bg-slate-100 rounded-full overflow-hidden">
              <div className="h-full w-1/2 bg-gradient-to-r from-cyan-500 via-orange-400 to-purple-600 rounded-full animate-pulse"></div>
            </div>
            <p className="text-xs font-bold text-slate-500 tracking-wide">
              Loading your Sahajo workspace...
            </p>
          </div>
        </div>
      </div>
    );
  }

  const isSuperAdmin = user?.role === 'super_admin';
  const isLocked =
    !isSuperAdmin &&
    user?.subscription_status !== 'TRIAL_EXPIRED' &&
    (user?.subscriptionAllowed === false ||
      user?.subscriptionStatus === 'suspended' ||
      user?.subscriptionStatus === 'expired');

  const RequireClient = ({ children }) => {
    if (!isAuthenticated) return <Navigate to="/login" replace />;
    if (isSuperAdmin && !impersonatedTenant) return <Navigate to="/super-admin" replace />;
    if (isLocked) return <Navigate to="/subscription-expired" replace />;
    return children;
  };

  const RequireSuperAdmin = ({ children }) => {
    if (!isAuthenticated) return <Navigate to="/login" replace />;
    if (!isSuperAdmin) return <Navigate to={isLocked ? '/subscription-expired' : '/dashboard'} replace />;
    return children;
  };

  return (
    <Routes>
      <Route
        path="/login"
        element={
          isAuthenticated ? <Navigate to={getPostLoginRoute(user)} replace /> : <LoginPage />
        }
      />

      <Route
        path="/subscription-expired"
        element={
          !isAuthenticated ? (
            <Navigate to="/login" replace />
          ) : isSuperAdmin ? (
            <Navigate to="/super-admin" replace />
          ) : !isLocked ? (
            <Navigate to="/dashboard" replace />
          ) : (
            <SubscriptionExpiredPage />
          )
        }
      />

      <Route
        path="/dashboard/*"
        element={
          <RequireClient>
            <ClientLayout darkMode={darkMode} toggleTheme={toggleTheme} />
          </RequireClient>
        }
      />

      <Route
        path="/super-admin"
        element={
          <RequireSuperAdmin>
            <SuperAdminLayout darkMode={darkMode} toggleTheme={toggleTheme} />
          </RequireSuperAdmin>
        }
      >
        <Route index element={<SuperAdminOverview />} />
        <Route path="tenants" element={<TenantsPage />} />
        <Route path="plans" element={<PlansPage />} />
        <Route path="renewals" element={<RenewalsPage />} />
        <Route path="logs" element={<AuditLogsPage />} />
      </Route>

      <Route
        path="*"
        element={
          <Navigate to={isAuthenticated ? getPostLoginRoute(user) : '/login'} replace />
        }
      />
    </Routes>
  );
};

export default App;
