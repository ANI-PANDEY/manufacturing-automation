import React, { useState } from 'react';
import {
  Mail,
  UserCheck,
  KeyRound,
  Eye,
  EyeOff,
  ShieldCheck,
  AlertCircle,
  ArrowRight,
  ArrowLeft,
  Sparkles,
  Building2,
  CheckCircle2,
  ShieldAlert,
  Boxes,
  BookOpen,
  Users,
  Truck,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';

const SHOWCASE_FEATURES = [
  {
    id: 'inventory',
    label: 'Inventory & Stock',
    icon: Boxes,
    title: 'Real-Time Factory Stock Control',
    description:
      'Track raw materials, finished goods, low-stock alerts, and multi-godown movements from one place.',
    badge: 'Live Stock Sync',
    accent: 'from-cyan-500 to-sky-600',
  },
  {
    id: 'ledger',
    label: 'Party Bahi-Khata',
    icon: BookOpen,
    title: 'Automated Party Ledger & Split Payments',
    description:
      'Generate professional party statements, reconcile UPI/Cash/Bank receipts, and track outstanding balances.',
    badge: 'Zero Math Errors',
    accent: 'from-orange-500 to-amber-500',
  },
  {
    id: 'team',
    label: 'Team & Staff PIN',
    icon: Users,
    title: 'Role-Based Staff Accounts & 4-Digit PIN',
    description:
      'Give factory staff their own @sahajo.com login and granular permissions for billing, stock, and reports.',
    badge: 'Multi-User RBAC',
    accent: 'from-purple-600 to-indigo-600',
  },
  {
    id: 'dispatch',
    label: 'GST & Dispatch',
    icon: Truck,
    title: 'Fast Dispatch Bills & GST Invoices',
    description:
      'Create dispatch invoices in seconds with automated GST breakup, audit logs, and instant PDF downloads.',
    badge: 'GST Ready',
    accent: 'from-emerald-500 to-teal-600',
  },
];

const LoginPage = () => {
  const navigate = useNavigate();
  const { login, register, resetPassword } = useAuth();
  const { showToast } = useToast();

  // Mode switcher: 'login' | 'register' | 'forgot'
  const [authMode, setAuthMode] = useState('login');
  const [activeFeatureId, setActiveFeatureId] = useState('inventory');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [companyName, setCompanyName] = useState('Sahajo Enterprise');
  const [role, setRole] = useState('ADMIN');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');

  const activeFeature =
    SHOWCASE_FEATURES.find((f) => f.id === activeFeatureId) || SHOWCASE_FEATURES[0];
  const ActiveFeatureIcon = activeFeature.icon;

  const switchMode = (mode) => {
    setAuthMode(mode);
    setErrorMsg('');
    setErrorCode(null);
    setSuccessMsg('');
  };

  const fillAdminCredentials = () => {
    setEmail('admin@sahajo.com');
    setPassword('admin123');
    setSecretCode('1234');
    setErrorMsg('');
    setErrorCode(null);
  };

  const handleLogin = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setErrorCode(null);
    setSuccessMsg('');

    const cleanEmail = email.trim();
    if (!cleanEmail || !password) {
      const msg = 'Please enter both username/email and password.';
      setErrorMsg(msg);
      showToast(msg, 'error', 4000);
      return;
    }

    setLoading(true);
    try {
      const result = await login(cleanEmail, password);
      setLoading(false);
      if (!result.success) {
        const code = result.code || null;
        let msg = result.message || 'No user found with that email or username.';
        if (code === 'USER_NOT_FOUND') {
          msg = 'No user found with that email or username.';
        } else if (code === 'INVALID_PASSWORD') {
          msg = 'Incorrect password. Please check your password and try again.';
        }
        setErrorCode(code);
        setErrorMsg(msg);
        showToast(msg, 'error', 5000);
      } else {
        showToast('Welcome back to Sahajo!', 'success', 2500);
        navigate(result.redirectTo || '/dashboard', { replace: true });
      }
    } catch (err) {
      setLoading(false);
      const msg = err.response?.data?.message || err.message || 'Server connection error.';
      setErrorCode(err.response?.data?.code || null);
      setErrorMsg(msg);
      showToast(msg, 'error', 5000);
    }
  };

  const handleRegister = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setErrorCode(null);
    setSuccessMsg('');

    const cleanEmail = email.trim();
    if (!name.trim() || !cleanEmail || !password) {
      setErrorMsg('Name, username/email, and password are required.');
      return;
    }

    if (password.length < 4) {
      setErrorMsg('Password must be at least 4 characters long.');
      return;
    }

    setLoading(true);
    try {
      const result = await register({
        name: name.trim(),
        email: cleanEmail,
        password,
        role,
        companyName: companyName.trim() || 'Sahajo Enterprise',
        secretCode: secretCode.trim() || '1234',
      });
      setLoading(false);

      if (!result.success) {
        const msg = result.message || 'Registration failed. Username or email might already exist.';
        setErrorMsg(msg);
        showToast(msg, 'error', 5000);
      } else {
        setSuccessMsg('Account created successfully! Signing you in...');
        showToast('Account created! Welcome to Sahajo.', 'success', 3000);
        navigate('/dashboard', { replace: true });
      }
    } catch (err) {
      setLoading(false);
      const msg = err.response?.data?.message || err.message || 'Registration server error.';
      setErrorMsg(msg);
      showToast(msg, 'error', 5000);
    }
  };

  const handleResetPassword = async (e) => {
    e.preventDefault();
    setErrorMsg('');
    setErrorCode(null);
    setSuccessMsg('');

    const cleanEmail = email.trim();
    const cleanSecret = secretCode.trim();

    if (!cleanEmail || !cleanSecret || !password) {
      setErrorMsg('Please fill in your username/email, secret recovery PIN, and new password.');
      return;
    }

    if (password.length < 4) {
      setErrorMsg('New password must be at least 4 characters long.');
      return;
    }

    if (password !== confirmPassword) {
      setErrorMsg('Passwords do not match. Please re-enter both correctly.');
      return;
    }

    setLoading(true);
    try {
      const result = await resetPassword({
        email: cleanEmail,
        secretCode: cleanSecret,
        newPassword: password,
      });
      setLoading(false);

      if (!result.success) {
        const msg = result.message || 'Password reset failed. Invalid secret recovery PIN.';
        setErrorMsg(msg);
        showToast(msg, 'error', 5000);
      } else {
        const msg = result.message || 'Password reset successfully! Please sign in with your new password.';
        setSuccessMsg(msg);
        showToast(msg, 'success', 4000);
        setPassword('');
        setConfirmPassword('');
        setAuthMode('login');
      }
    } catch (err) {
      setLoading(false);
      const msg = err.response?.data?.message || err.message || 'Error resetting password.';
      setErrorMsg(msg);
      showToast(msg, 'error', 5000);
    }
  };

  const inputBaseClass =
    'w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-cyan-50/40 to-orange-50/40 text-slate-900 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans">
      {/* Soft Light-Mode Brand Ambient Blobs */}
      <div className="absolute -top-24 -left-24 w-96 h-96 bg-cyan-300/25 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-orange-300/20 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute top-1/2 left-1/2 -translate-x-1/2 -translate-y-1/2 w-[32rem] h-[32rem] bg-purple-300/15 rounded-full blur-3xl pointer-events-none"></div>

      <div className="w-full max-w-4xl bg-white/95 backdrop-blur-xl border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-200/70 overflow-hidden z-10 grid grid-cols-1 lg:grid-cols-12">
        {/* Left Interactive Brand & Product Showcase (Desktop) */}
        <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-gradient-to-b from-white via-slate-50/80 to-cyan-50/50 border-r border-slate-200/70 p-8">
          <div>
            <div className="flex items-center gap-3 mb-6">
              <img
                src="/sahajo-icon.png?v=2"
                alt="Sahajo"
                className="w-11 h-11 rounded-2xl object-cover shadow-md shadow-cyan-500/15 border border-slate-200 bg-white"
              />
              <div>
                <div className="flex items-center gap-2">
                  <span className="text-lg font-black tracking-tight text-slate-900">Sahajo</span>
                  <span className="bg-cyan-50 text-cyan-700 border border-cyan-200 text-[10px] uppercase font-extrabold px-2 py-0.5 rounded-full">
                    ERP
                  </span>
                </div>
                <p className="text-[11px] text-slate-500 font-medium">Manufacturing & Operations Suite</p>
              </div>
            </div>

            <h2 className="text-xl font-black text-slate-900 leading-snug mb-2">
              Run your entire factory from one smart workspace.
            </h2>
            <p className="text-xs text-slate-500 leading-relaxed mb-5">
              Click any module below to preview what your team gets inside Sahajo.
            </p>

            {/* Interactive Module Selector Pills */}
            <div className="grid grid-cols-2 gap-2 mb-5">
              {SHOWCASE_FEATURES.map((feat) => {
                const Icon = feat.icon;
                const isActive = feat.id === activeFeatureId;
                return (
                  <button
                    key={feat.id}
                    type="button"
                    onClick={() => setActiveFeatureId(feat.id)}
                    className={`flex items-center gap-2 px-3 py-2.5 rounded-xl text-left text-[11px] font-bold border transition cursor-pointer ${
                      isActive
                        ? 'bg-slate-900 text-white border-slate-900 shadow-md shadow-slate-900/15'
                        : 'bg-white text-slate-600 border-slate-200 hover:border-cyan-300 hover:text-slate-900'
                    }`}
                  >
                    <Icon className={`w-3.5 h-3.5 shrink-0 ${isActive ? 'text-cyan-300' : 'text-slate-400'}`} />
                    <span className="truncate">{feat.label}</span>
                  </button>
                );
              })}
            </div>

            {/* Active Feature Preview Card */}
            <div className="p-4 rounded-2xl bg-white border border-slate-200/90 shadow-sm transition-all">
              <div className="flex items-center justify-between mb-2">
                <div
                  className={`w-8 h-8 rounded-xl bg-gradient-to-br ${activeFeature.accent} text-white flex items-center justify-center shadow-sm`}
                >
                  <ActiveFeatureIcon className="w-4 h-4" />
                </div>
                <span className="text-[10px] font-extrabold uppercase tracking-wide px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700">
                  {activeFeature.badge}
                </span>
              </div>
              <h3 className="text-xs font-black text-slate-900 mb-1">{activeFeature.title}</h3>
              <p className="text-[11px] text-slate-500 leading-relaxed">{activeFeature.description}</p>
            </div>
          </div>

          <div className="pt-5 border-t border-slate-200/70 flex items-center justify-between text-[11px] text-slate-500 font-medium">
            <span>Multi-Tenant Isolated</span>
            <span className="text-emerald-600 font-bold flex items-center gap-1">
              <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse"></span>
              @sahajo.com Ready
            </span>
          </div>
        </div>

        {/* Right Authentication Form Card */}
        <div className="lg:col-span-7 p-6 sm:p-8 flex flex-col justify-center">
          {/* Mobile Header Branding */}
          <div className="text-center lg:text-left mb-5">
            <div className="lg:hidden flex justify-center mb-3">
              <img
                src="/sahajo-icon.png?v=2"
                alt="Sahajo Logo"
                className="w-14 h-14 rounded-2xl object-cover shadow-md shadow-cyan-500/15 border border-slate-200 bg-white"
              />
            </div>
            <h1 className="text-xl sm:text-2xl font-black tracking-tight text-slate-900 flex items-center justify-center lg:justify-start gap-2">
              <span>
                {authMode === 'login' && 'Welcome back'}
                {authMode === 'register' && 'Create your Sahajo account'}
                {authMode === 'forgot' && 'Reset your password'}
              </span>
            </h1>
            <p className="text-xs text-slate-500 mt-1">
              {authMode === 'login' && 'Sign in with your @sahajo.com username or email to continue'}
              {authMode === 'register' && 'Set up your factory workspace in under 30 seconds'}
              {authMode === 'forgot' && 'Enter your username/email and 4-digit recovery PIN'}
            </p>
          </div>

          {/* Interactive Mode Switcher Tabs */}
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/70 mb-5">
            <button
              type="button"
              onClick={() => switchMode('login')}
              className={`py-2 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                authMode === 'login'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => switchMode('register')}
              className={`py-2 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                authMode === 'register'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => switchMode('forgot')}
              className={`py-2 rounded-xl text-[11px] font-extrabold transition cursor-pointer ${
                authMode === 'forgot'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              Reset PIN
            </button>
          </div>

          {/* 1-Click Demo Credentials Pill (Login Mode Only) */}
          {authMode === 'login' && (
            <div className="mb-4 p-3 rounded-2xl bg-cyan-50/80 border border-cyan-200/80 flex items-center justify-between gap-2">
              <div className="flex items-center space-x-2.5">
                <div className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-700 flex items-center justify-center shrink-0">
                  <Sparkles className="w-4 h-4" />
                </div>
                <div>
                  <p className="text-xs font-extrabold text-slate-900">Default Demo Admin</p>
                  <p className="text-[11px] text-slate-600 font-medium">admin@sahajo.com • admin123</p>
                </div>
              </div>
              <button
                type="button"
                onClick={fillAdminCredentials}
                className="text-xs font-extrabold bg-slate-900 hover:bg-slate-800 text-white px-3 py-1.5 rounded-xl shadow-sm transition cursor-pointer shrink-0"
              >
                1-Click Fill
              </button>
            </div>
          )}

          {/* Feedback Messages */}
          {errorMsg && (
            <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start justify-between gap-2.5">
              <div className="flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600 mt-0.5" />
                <div>
                  <p className="font-extrabold text-rose-800">
                    {errorCode === 'USER_NOT_FOUND'
                      ? 'No User Found'
                      : errorCode === 'INVALID_PASSWORD'
                        ? 'Incorrect Password'
                        : 'Sign-In Error'}
                  </p>
                  <p className="text-[11px] text-rose-700 mt-0.5">{errorMsg}</p>
                </div>
              </div>
              {errorCode === 'USER_NOT_FOUND' && authMode === 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-[11px] font-extrabold text-rose-800 underline hover:text-rose-950 shrink-0 cursor-pointer"
                >
                  Create Account
                </button>
              )}
              {errorCode === 'INVALID_PASSWORD' && authMode === 'login' && (
                <button
                  type="button"
                  onClick={() => switchMode('forgot')}
                  className="text-[11px] font-extrabold text-rose-800 underline hover:text-rose-950 shrink-0 cursor-pointer"
                >
                  Reset Password
                </button>
              )}
            </div>
          )}
          {successMsg && (
            <div className="mb-4 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2 font-semibold">
              <ShieldCheck className="w-4 h-4 shrink-0 text-emerald-600" />
              <span>{successMsg}</span>
            </div>
          )}

          {/* ----------------- MODE 1: LOGIN ----------------- */}
          {authMode === 'login' && (
            <form onSubmit={handleLogin} className="space-y-4">
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  Username or Email
                </label>
                <div className="relative">
                  <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type="text"
                    value={email}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      if (errorCode === 'USER_NOT_FOUND') {
                        setErrorCode(null);
                        setErrorMsg('');
                      }
                    }}
                    placeholder="username (gets @sahajo.com) or email"
                    className={`${inputBaseClass} ${
                      errorCode === 'USER_NOT_FOUND'
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500/20'
                        : ''
                    }`}
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label className="block text-xs font-bold text-slate-700">Password</label>
                  <button
                    type="button"
                    onClick={() => switchMode('forgot')}
                    className="text-[11px] text-cyan-700 hover:text-cyan-900 font-semibold cursor-pointer"
                  >
                    Forgot password?
                  </button>
                </div>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type={showPassword ? 'text' : 'password'}
                    value={password}
                    onChange={(e) => {
                      setPassword(e.target.value);
                      if (errorCode === 'INVALID_PASSWORD') {
                        setErrorCode(null);
                        setErrorMsg('');
                      }
                    }}
                    placeholder="••••••••"
                    className={`w-full bg-slate-50 border rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition ${
                      errorCode === 'INVALID_PASSWORD'
                        ? 'border-rose-400 bg-rose-50/40 focus:border-rose-500 focus:ring-rose-500/20'
                        : 'border-slate-200 focus:border-cyan-500 focus:ring-cyan-500/20'
                    }`}
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                  >
                    {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-500 hover:via-sky-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-cyan-600/25 transition transform active:scale-[0.99] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer"
              >
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <>
                    <span>Sign In to Sahajo</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="mt-4 pt-4 border-t border-slate-200/80 text-center text-xs text-slate-500">
                Don&apos;t have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('register')}
                  className="text-cyan-700 hover:text-cyan-900 font-extrabold transition cursor-pointer"
                >
                  Create your factory account
                </button>
              </div>
            </form>
          )}

          {/* ----------------- MODE 2: REGISTER ----------------- */}
          {authMode === 'register' && (
            <form onSubmit={handleRegister} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name</label>
                  <div className="relative">
                    <UserCheck className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="e.g. Rajesh Kumar"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="username (@sahajo.com) or email"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Create Password</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 4 characters"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Recovery PIN
                    </label>
                    <span className="text-[10px] text-slate-400">Default: 1234</span>
                  </div>
                  <div className="relative">
                    <ShieldAlert className="w-4 h-4 text-amber-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value)}
                      placeholder="4-digit PIN (e.g. 1234)"
                      className={inputBaseClass}
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Company / Factory</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Company or Factory Name"
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition"
                  >
                    <option value="ADMIN">System Administrator (Full Access)</option>
                    <option value="MANAGER">Plant Manager (Operations)</option>
                    <option value="OPERATOR">Inventory Operator</option>
                  </select>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-500 hover:via-sky-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-cyan-600/25 transition transform active:scale-[0.99] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer"
              >
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <>
                    <span>Create Account & Sign In</span>
                    <ArrowRight className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="mt-3 pt-3 border-t border-slate-200/80 text-center text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-slate-500 hover:text-slate-900 transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>
                    Already have an account? <strong className="text-cyan-700 font-bold">Sign in</strong>
                  </span>
                </button>
              </div>
            </form>
          )}

          {/* ----------------- MODE 3: FORGOT PASSWORD ----------------- */}
          {authMode === 'forgot' && (
            <form onSubmit={handleResetPassword} className="space-y-3.5">
              <div className="p-3 rounded-2xl bg-amber-50 border border-amber-200 text-amber-800 text-xs flex items-start gap-2.5">
                <ShieldAlert className="w-4 h-4 shrink-0 text-amber-600 mt-0.5" />
                <p className="text-[11px] leading-relaxed">
                  Enter your username or email and your secret recovery PIN (default: <strong>1234</strong>) to set a new password.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">
                    Username or Email
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="username (@sahajo.com) or email"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label className="block text-xs font-bold text-slate-700">
                      Secret Recovery PIN
                    </label>
                    <span className="text-[10px] text-slate-400">Default: 1234</span>
                  </div>
                  <div className="relative">
                    <ShieldAlert className="w-4 h-4 text-amber-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value)}
                      placeholder="e.g. 1234"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">New Password</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 4 characters"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Confirm New Password</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showConfirmPassword ? 'text' : 'password'}
                      value={confirmPassword}
                      onChange={(e) => setConfirmPassword(e.target.value)}
                      placeholder="Re-type new password"
                      className="w-full bg-slate-50 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition"
                      required
                    />
                    <button
                      type="button"
                      onClick={() => setShowConfirmPassword(!showConfirmPassword)}
                      className="absolute right-3.5 top-3 text-slate-400 hover:text-slate-700 transition cursor-pointer"
                    >
                      {showConfirmPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
              </div>

              <button
                type="submit"
                disabled={loading}
                className="w-full bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-amber-500/25 transition transform active:scale-[0.99] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer"
              >
                {loading ? (
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                ) : (
                  <>
                    <span>Reset Password</span>
                    <CheckCircle2 className="w-4 h-4" />
                  </>
                )}
              </button>

              <div className="mt-3 pt-3 border-t border-slate-200/80 text-center text-xs">
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-slate-500 hover:text-slate-900 transition inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  <span>
                    Remember your password? <strong className="text-cyan-700 font-bold">Back to Sign In</strong>
                  </span>
                </button>
              </div>
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

export default LoginPage;
