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
      <div className="min-h-screen bg-slate-950 flex items-center justify-center">
        <div className="text-center space-y-3">
          <div className="w-10 h-10 border-4 border-sky-500 border-t-transparent rounded-full animate-spin mx-auto"></div>
          <p className="text-xs font-bold text-slate-400">Authenticating StackPulse ERP...</p>
        </div>
      </div>
    );
  }

  const isSuperAdmin = user?.role === 'super_admin';
  const isLocked =
    !isSuperAdmin &&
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
