import React, { createContext, useContext, useState, useEffect } from 'react';
import { authService } from '../services/api';
import { supabase, isSupabaseConfigured } from '../lib/supabaseClient';

const AuthContext = createContext();

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(() => {
    const saved = localStorage.getItem('erp_user_backup');
    return saved ? JSON.parse(saved) : null;
  });
  const [token, setToken] = useState(localStorage.getItem('erp_token') || null);
  const [isAuthenticated, setIsAuthenticated] = useState(() => {
    return !!localStorage.getItem('erp_token');
  });
  const [loading, setLoading] = useState(false);
  const [impersonatedTenant, setImpersonatedTenant] = useState(() => {
    const saved = localStorage.getItem('erp_impersonate_tenant');
    return saved ? JSON.parse(saved) : null;
  });

  const getPostLoginRoute = (userData) => {
    if (!userData) return '/login';
    if (userData.role === 'super_admin') return '/super-admin';
    if (
      userData.subscriptionAllowed === false ||
      userData.subscriptionStatus === 'suspended' ||
      userData.subscriptionStatus === 'expired'
    ) {
      return '/subscription-expired';
    }
    return '/dashboard';
  };

  useEffect(() => {
    const handleLock = (e) => {
      const detail = e.detail || {};
      setUser((prev) => {
        if (!prev) return prev;
        const updated = {
          ...prev,
          subscriptionAllowed: false,
          subscriptionStatus: detail.status || 'expired',
          tenant: detail.tenant || prev.tenant,
          subscription: detail.subscription || prev.subscription,
        };
        localStorage.setItem('erp_user_backup', JSON.stringify(updated));
        return updated;
      });
    };
    window.addEventListener('erp:subscription-locked', handleLock);
    return () => window.removeEventListener('erp:subscription-locked', handleLock);
  }, []);

  const hydrateSupabaseUser = async (authUser) => {
    if (!supabase || !authUser) return null;
    const { data: profile } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', authUser.id)
      .maybeSingle();

    const role = profile?.role || authUser.user_metadata?.role || 'tenant_admin';
    const tenantId = profile?.tenant_id || null;
    let tenant = null;
    let subscription = null;
    let subscriptionAllowed = true;
    let subscriptionStatus = 'active';

    if (role !== 'super_admin' && tenantId) {
      const [tenRes, subRes] = await Promise.all([
        supabase.from('tenants').select('*').eq('id', tenantId).maybeSingle(),
        supabase
          .from('subscriptions')
          .select('*, plan_id:plans(*)')
          .eq('tenant_id', tenantId)
          .order('renewal_date', { ascending: false })
          .limit(1)
          .maybeSingle(),
      ]);
      tenant = tenRes.data || null;
      subscription = subRes.data || null;

      if (tenant?.status === 'suspended') {
        subscriptionAllowed = false;
        subscriptionStatus = 'suspended';
      } else if (subscription?.renewal_date) {
        const graceMs = (Number(subscription.grace_period_days) || 3) * 86400000;
        const graceDeadline = new Date(new Date(subscription.renewal_date).getTime() + graceMs);
        if (new Date() > graceDeadline || tenant?.status === 'expired') {
          subscriptionAllowed = false;
          subscriptionStatus = 'expired';
        } else {
          subscriptionStatus = tenant?.status || 'active';
        }
      }
    }

    return {
      id: authUser.id,
      name: profile?.full_name || authUser.user_metadata?.full_name || authUser.email,
      email: profile?.email || authUser.email,
      role,
      tenant_id: tenantId,
      companyName: tenant?.company_name || authUser.user_metadata?.company_name || 'Manufacturing Enterprise',
      tenant,
      subscription,
      subscriptionAllowed,
      subscriptionStatus,
    };
  };

  useEffect(() => {
    if (isSupabaseConfigured && supabase) {
      const initSupabaseSession = async () => {
        const { data } = await supabase.auth.getSession();
        if (data?.session?.user) {
          const userData = await hydrateSupabaseUser(data.session.user);
          if (userData) {
            localStorage.setItem('erp_token', data.session.access_token);
            localStorage.setItem('erp_user_backup', JSON.stringify(userData));
            setToken(data.session.access_token);
            setUser(userData);
            setIsAuthenticated(true);
          }
        }
      };
      initSupabaseSession();

      const { data: listener } = supabase.auth.onAuthStateChange(async (_event, session) => {
        if (session?.user) {
          const userData = await hydrateSupabaseUser(session.user);
          if (userData) {
            localStorage.setItem('erp_token', session.access_token);
            localStorage.setItem('erp_user_backup', JSON.stringify(userData));
            setToken(session.access_token);
            setUser(userData);
            setIsAuthenticated(true);
          }
        }
      });

      return () => {
        listener?.subscription?.unsubscribe();
      };
    }

    const checkAuthStatus = async () => {
      const storedToken = localStorage.getItem('erp_token');
      if (storedToken) {
        try {
          const res = await authService.getMe();
          if (res.data?.success && res.data?.user) {
            setUser(res.data.user);
            setToken(storedToken);
            setIsAuthenticated(true);
          }
        } catch (err) {
          console.warn('[AuthContext]: Remote validation failed, using cached session:', err.message);
          const cachedUser = JSON.parse(localStorage.getItem('erp_user_backup') || 'null');
          if (cachedUser) {
            if (cachedUser.email === 'admin@manufacturer.com' || cachedUser.email === 'admin@stackpulse.com') {
              cachedUser.email = 'admin@sahajo.com';
              cachedUser.name = 'Sahajo Administrator';
              cachedUser.companyName = 'Sahajo Enterprise';
              localStorage.setItem('erp_user_backup', JSON.stringify(cachedUser));
            }
            setUser(cachedUser);
            setIsAuthenticated(true);
          }
        }
      }
    };

    checkAuthStatus();
  }, []);

  // Helper to normalize username/email with @sahajo.com domain for new users
  const normalizeEmail = (input) => {
    if (!input) return '';
    let clean = String(input).toLowerCase().trim();
    if (!clean.includes('@')) {
      clean = `${clean}@sahajo.com`;
    }
    return clean;
  };

  const login = async (email, password) => {
    setLoading(true);
    const cleanEmail = normalizeEmail(email);

    // Reject retired legacy domains immediately
    if (cleanEmail === 'admin@manufacturer.com' || cleanEmail.endsWith('@manufacturer.com')) {
      setLoading(false);
      return {
        success: false,
        message: 'The manufacturer account has been removed. Please log in with admin@sahajo.com (or username "admin").',
      };
    }

    if (cleanEmail.endsWith('@stackpulse.com')) {
      setLoading(false);
      return {
        success: false,
        code: 'LEGACY_DOMAIN_RETIRED',
        message: 'The @stackpulse.com domain has been retired. Please log in with your @sahajo.com account.',
      };
    }

    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signInWithPassword({
          email: cleanEmail,
          password,
        });
        if (error) {
          setLoading(false);
          return { success: false, message: error.message };
        }
        const userData = await hydrateSupabaseUser(data.user);
        localStorage.setItem('erp_token', data.session.access_token);
        localStorage.setItem('erp_user_backup', JSON.stringify(userData));
        localStorage.removeItem('erp_impersonate_tenant_id');
        localStorage.removeItem('erp_impersonate_tenant');
        setImpersonatedTenant(null);
        setToken(data.session.access_token);
        setUser(userData);
        setIsAuthenticated(true);
        setLoading(false);
        return { success: true, user: userData, redirectTo: getPostLoginRoute(userData) };
      }

      const res = await authService.login({ email: cleanEmail, password });
      if (res.data?.success) {
        const { token: newToken, user: userData } = res.data;
        localStorage.setItem('erp_token', newToken);
        localStorage.setItem('erp_user_backup', JSON.stringify(userData));
        // Clear any stale impersonation on fresh login
        localStorage.removeItem('erp_impersonate_tenant_id');
        localStorage.removeItem('erp_impersonate_tenant');
        setImpersonatedTenant(null);
        setToken(newToken);
        setUser(userData);
        setIsAuthenticated(true);
        setLoading(false);
        return { success: true, user: userData, redirectTo: getPostLoginRoute(userData) };
      } else {
        setLoading(false);
        return { success: false, message: res.data?.message || 'Login failed' };
      }
    } catch (err) {
      console.warn('[Login]: Network/Server error, attempting offline admin check:', err.message);
      // Fail-safe client offline check ONLY for Sahajo admin / superadmin and ONLY on network connection failure
      if (!err.response && cleanEmail === 'superadmin@sahajo.com' && password === 'superadmin123') {
        const fallbackSuper = {
          id: 'usr_super_admin',
          name: 'Founder & Super Admin',
          email: 'superadmin@sahajo.com',
          role: 'super_admin',
          tenant_id: null,
          companyName: 'Sahajo SaaS HQ',
        };
        const fallbackToken = 'offline_token_super_admin_2026';
        localStorage.setItem('erp_token', fallbackToken);
        localStorage.setItem('erp_user_backup', JSON.stringify(fallbackSuper));
        setToken(fallbackToken);
        setUser(fallbackSuper);
        setIsAuthenticated(true);
        setLoading(false);
        return { success: true, user: fallbackSuper, redirectTo: '/super-admin' };
      }
      if (!err.response && cleanEmail === 'admin@sahajo.com' && password === 'admin123') {
        const fallbackUser = {
          id: 'usr_admin_default',
          name: 'Sahajo Administrator',
          email: 'admin@sahajo.com',
          role: 'tenant_admin',
          tenant_id: 'ten_default_001',
          companyName: 'Sahajo Enterprise',
          subscriptionAllowed: true,
          subscriptionStatus: 'active',
        };
        const fallbackToken = 'offline_token_admin_2026';
        localStorage.setItem('erp_token', fallbackToken);
        localStorage.setItem('erp_user_backup', JSON.stringify(fallbackUser));
        setToken(fallbackToken);
        setUser(fallbackUser);
        setIsAuthenticated(true);
        setLoading(false);
        return { success: true, user: fallbackUser, redirectTo: '/dashboard' };
      }
      setLoading(false);
      const errMsg = err.response?.data?.message || 'Unable to connect to server. Please try again.';
      const errCode = err.response?.data?.code || null;
      return { success: false, code: errCode, message: errMsg };
    }
  };

  const register = async (userData) => {
    setLoading(true);
    const cleanEmail = normalizeEmail(userData.email);
    const payload = {
      ...userData,
      email: cleanEmail,
      companyName: userData.companyName || 'Sahajo Enterprise',
    };
    try {
      if (isSupabaseConfigured && supabase) {
        const { data, error } = await supabase.auth.signUp({
          email: cleanEmail,
          password,
          options: {
            data: {
              full_name: payload.name,
              company_name: payload.companyName,
              phone: payload.phone || '',
              role: 'tenant_admin',
              plan_id: payload.plan_id || null,
            },
          },
        });
        if (error) {
          setLoading(false);
          return { success: false, message: error.message };
        }
        if (data.session?.user) {
          const userData = await hydrateSupabaseUser(data.session.user);
          localStorage.setItem('erp_token', data.session.access_token);
          localStorage.setItem('erp_user_backup', JSON.stringify(userData));
          setToken(data.session.access_token);
          setUser(userData);
          setIsAuthenticated(true);
          setLoading(false);
          return { success: true, user: userData, redirectTo: getPostLoginRoute(userData) };
        }
        setLoading(false);
        return { success: true, message: 'Please check your email to confirm your account.' };
      }

      const res = await authService.register(payload);
      if (res.data?.success) {
        const { token: newToken, user: newUserData } = res.data;
        localStorage.setItem('erp_token', newToken);
        localStorage.setItem('erp_user_backup', JSON.stringify(newUserData));
        setToken(newToken);
        setUser(newUserData);
        setIsAuthenticated(true);
        setLoading(false);
        return { success: true };
      } else {
        setLoading(false);
        return { success: false, message: res.data?.message || 'Registration failed' };
      }
    } catch (err) {
      // Local registration fallback if server is offline
      const fallbackUser = {
        id: `usr_${Date.now()}`,
        name: payload.name,
        email: payload.email,
        role: payload.role || 'ADMIN',
        companyName: payload.companyName || 'Sahajo Enterprise',
      };
      const fallbackToken = `offline_token_${Date.now()}`;
      localStorage.setItem('erp_token', fallbackToken);
      localStorage.setItem('erp_user_backup', JSON.stringify(fallbackUser));
      setToken(fallbackToken);
      setUser(fallbackUser);
      setIsAuthenticated(true);
      setLoading(false);
      return { success: true };
    }
  };

  const updateProfile = async (profileData) => {
    setLoading(true);
    try {
      const res = await authService.updateProfile(profileData);
      if (res.data?.success && res.data?.user) {
        const updatedUser = res.data.user;
        localStorage.setItem('erp_user_backup', JSON.stringify(updatedUser));
        setUser(updatedUser);
        setLoading(false);
        return { success: true, user: updatedUser };
      }
    } catch (err) {
      console.warn('[AuthContext]: Remote profile update failed, using local update fallback:', err.message);
    }

    // Fallback local update if offline or API error
    const updatedUser = { ...user, ...profileData };
    localStorage.setItem('erp_user_backup', JSON.stringify(updatedUser));
    setUser(updatedUser);
    setLoading(false);
    return { success: true, user: updatedUser };
  };

  const resetPassword = async ({ email, secretCode, newPassword }) => {
    setLoading(true);
    const cleanEmail = normalizeEmail(email);

    if (cleanEmail === 'admin@manufacturer.com' || cleanEmail.endsWith('@manufacturer.com')) {
      setLoading(false);
      return {
        success: false,
        message: 'The manufacturer account has been removed. Please reset password using admin@sahajo.com (or username "admin").',
      };
    }

    if (cleanEmail.endsWith('@stackpulse.com')) {
      setLoading(false);
      return {
        success: false,
        message: 'The @stackpulse.com domain has been retired. Please reset password using your @sahajo.com account.',
      };
    }

    try {
      const res = await authService.resetPassword({ email: cleanEmail, secretCode, newPassword });
      setLoading(false);
      return { success: true, message: res.data?.message || 'Password reset successfully!' };
    } catch (err) {
      setLoading(false);
      return {
        success: false,
        message: err.response?.data?.message || err.message || 'Error resetting password',
      };
    }
  };

  const startImpersonation = (tenant) => {
    if (!tenant || !tenant._id) return;
    localStorage.setItem('erp_impersonate_tenant_id', tenant._id);
    localStorage.setItem('erp_impersonate_tenant', JSON.stringify(tenant));
    setImpersonatedTenant(tenant);
  };

  const stopImpersonation = () => {
    localStorage.removeItem('erp_impersonate_tenant_id');
    localStorage.removeItem('erp_impersonate_tenant');
    setImpersonatedTenant(null);
  };

  const logout = async () => {
    if (isSupabaseConfigured && supabase) {
      await supabase.auth.signOut().catch(() => {});
    }
    localStorage.removeItem('erp_token');
    localStorage.removeItem('erp_user_backup');
    localStorage.removeItem('erp_impersonate_tenant_id');
    localStorage.removeItem('erp_impersonate_tenant');
    setImpersonatedTenant(null);
    setUser(null);
    setToken(null);
    setIsAuthenticated(false);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        token,
        isAuthenticated,
        loading,
        impersonatedTenant,
        startImpersonation,
        stopImpersonation,
        getPostLoginRoute,
        login,
        register,
        resetPassword,
        updateProfile,
        logout,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export const useAuth = () => {
  const context = useContext(AuthContext);
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider');
  }
  return context;
};
