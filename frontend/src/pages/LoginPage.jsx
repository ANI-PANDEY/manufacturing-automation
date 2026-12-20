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
  Phone,
  MapPin,
  FileBadge2,
} from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../components/ToastProvider';

const LoginPage = () => {
  const navigate = useNavigate();
  const { login, register, resetPassword } = useAuth();
  const { showToast } = useToast();

  // Mode switcher: 'login' | 'register' | 'forgot'
  const [authMode, setAuthMode] = useState('login');

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [name, setName] = useState('');
  const [secretCode, setSecretCode] = useState('');
  const [companyName, setCompanyName] = useState('Sahajo Enterprise');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [cityState, setCityState] = useState('');
  const [gstNumber, setGstNumber] = useState('');
  const [role, setRole] = useState('ADMIN');

  const [showPassword, setShowPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);

  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [errorCode, setErrorCode] = useState(null);
  const [successMsg, setSuccessMsg] = useState('');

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
    showToast('Demo admin credentials filled', 'info', 2000);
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
    if (!name.trim() || !cleanEmail || !password || !phone.trim() || !address.trim()) {
      const msg = 'Name, username/email, password, phone, and address are required.';
      setErrorMsg(msg);
      showToast(msg, 'error', 4000);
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
        phone: phone.trim(),
        address: address.trim(),
        cityState: cityState.trim(),
        gstNumber: gstNumber.trim().toUpperCase(),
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
    'w-full bg-slate-50/90 border border-slate-200 rounded-xl pl-10 pr-4 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all duration-200';

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-50 via-cyan-50/40 to-orange-50/30 text-slate-900 flex items-center justify-center p-4 sm:p-6 relative overflow-hidden font-sans">
      {/* Manufacturing ERP Watermark Background */}
      <img
        src="/sahajo-login-bg.jpg"
        alt=""
        aria-hidden="true"
        className="absolute inset-0 w-full h-full object-cover opacity-35 pointer-events-none select-none"
      />
      <div className="absolute inset-0 bg-gradient-to-b from-white/45 via-transparent to-white/45 pointer-events-none"></div>

      {/* Subtle Sahajo Brand Ambient Glow */}
      <div className="absolute -top-24 -left-24 w-96 h-96 bg-cyan-300/20 rounded-full blur-3xl pointer-events-none"></div>
      <div className="absolute -bottom-24 -right-24 w-96 h-96 bg-orange-300/20 rounded-full blur-3xl pointer-events-none"></div>

      {/* Clean Centered Card */}
      <div
        className={`w-full ${
          authMode === 'register' ? 'max-w-lg' : 'max-w-md'
        } bg-white/95 backdrop-blur-xl border border-slate-200/80 rounded-3xl shadow-2xl shadow-slate-200/70 overflow-hidden z-10 p-6 sm:p-8 animate-fadeIn transition-all duration-200`}
      >
        {/* Clean Sahajo Logo Header (No distracting side text) */}
        <div className="text-center mb-6">
          <img
            src="/sahajo-logo.jpg?v=3"
            alt="Sahajo"
            className="h-16 w-auto mx-auto mb-3 object-contain"
          />
          <h1 className="text-lg font-black tracking-tight text-slate-900">
            {authMode === 'login' && 'Welcome back'}
            {authMode === 'register' && 'Create your account'}
            {authMode === 'forgot' && 'Reset your password'}
          </h1>
          <p className="text-xs text-slate-500 mt-1">
            {authMode === 'login' && 'Sign in with your @sahajo.com username or email'}
            {authMode === 'register' && 'Get started with Sahajo in seconds'}
            {authMode === 'forgot' && 'Use your 4-digit recovery PIN'}
          </p>
        </div>

        {/* Interactive Segmented Mode Tabs */}
        <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 border border-slate-200/70 mb-5">
          <button
            type="button"
            onClick={() => switchMode('login')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition-all duration-200 cursor-pointer ${authMode === 'login'
              ? 'bg-white text-slate-900 shadow-sm scale-[1.01]'
              : 'text-slate-500 hover:text-slate-800'
              }`}
          >
            Sign In
          </button>
          <button
            type="button"
            onClick={() => switchMode('register')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition-all duration-200 cursor-pointer ${authMode === 'register'
              ? 'bg-white text-slate-900 shadow-sm scale-[1.01]'
              : 'text-slate-500 hover:text-slate-800'
              }`}
          >
            Sign Up
          </button>
          <button
            type="button"
            onClick={() => switchMode('forgot')}
            className={`py-2 rounded-xl text-[11px] font-extrabold transition-all duration-200 cursor-pointer ${authMode === 'forgot'
              ? 'bg-white text-slate-900 shadow-sm scale-[1.01]'
              : 'text-slate-500 hover:text-slate-800'
              }`}
          >
            Reset PIN
          </button>
        </div>

        {/* 1-Click Demo Admin Pill (Login Mode Only) */}
        {authMode === 'login' && (
          <div className="mb-4 p-3 rounded-2xl bg-gradient-to-r from-cyan-50/90 to-sky-50/80 border border-cyan-200/80 flex items-center justify-between gap-2 transition hover:border-cyan-300">
            <div className="flex items-center space-x-2.5">
              <div className="w-7 h-7 rounded-lg bg-cyan-500/15 text-cyan-700 flex items-center justify-center shrink-0">
                <Sparkles className="w-4 h-4" />
              </div>
              <div>
                <p className="text-xs font-extrabold text-slate-900">Quick Demo Admin</p>
                <p className="text-[11px] text-slate-600 font-medium">admin@sahajo.com • admin123</p>
              </div>
            </div>
            <button
              type="button"
              onClick={fillAdminCredentials}
              className="text-xs font-extrabold bg-slate-900 hover:bg-slate-800 active:scale-95 text-white px-3 py-1.5 rounded-xl shadow-sm transition cursor-pointer shrink-0"
            >
              1-Click Fill
            </button>
          </div>
        )}

        {/* Distinct Inline Feedback Messages */}
        {errorMsg && (
          <div className="mb-4 p-3.5 rounded-2xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-start justify-between gap-2.5 animate-fadeIn">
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
          <div className="mb-4 p-3 rounded-2xl bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs flex items-center gap-2 font-semibold animate-fadeIn">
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
                  className={`${inputBaseClass} ${errorCode === 'USER_NOT_FOUND'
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
                  className={`w-full bg-slate-50/90 border rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:ring-2 transition-all duration-200 ${errorCode === 'INVALID_PASSWORD'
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
              className="w-full bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-500 hover:via-sky-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-cyan-600/25 transition-all duration-200 transform hover:-translate-y-0.5 active:scale-[0.98] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer disabled:opacity-70"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Signing In...</span>
                </>
              ) : (
                <>
                  <span>Sign In</span>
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
                Create account
              </button>
            </div>
          </form>
        )}

        {/* ----------------- MODE 2: REGISTER ----------------- */}
        {authMode === 'register' && (
          <form onSubmit={handleRegister} className="space-y-4">
            {/* Section 1: Personal & Login Credentials */}
            <div className="space-y-3">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-700">
                1. Owner &amp; Login Credentials
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Full Name *</label>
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
                    Username or Email *
                  </label>
                  <div className="relative">
                    <Mail className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="username (@sahajo.com)"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Create Password *</label>
                  <div className="relative">
                    <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Min. 4 characters"
                      className="w-full bg-slate-50/90 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all duration-200"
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
                    <label className="block text-xs font-bold text-slate-700">Recovery PIN</label>
                    <span className="text-[10px] text-slate-400">Default: 1234</span>
                  </div>
                  <div className="relative">
                    <ShieldAlert className="w-4 h-4 text-amber-500 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={secretCode}
                      onChange={(e) => setSecretCode(e.target.value)}
                      placeholder="4-digit PIN"
                      className={inputBaseClass}
                    />
                  </div>
                </div>
              </div>
            </div>

            {/* Section 2: Business & Address Details */}
            <div className="space-y-3 pt-2 border-t border-slate-200/80">
              <p className="text-[10px] font-extrabold uppercase tracking-wider text-cyan-700">
                2. Business, Contact &amp; Factory Address
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Company / Factory *</label>
                  <div className="relative">
                    <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={companyName}
                      onChange={(e) => setCompanyName(e.target.value)}
                      placeholder="Company Name"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Phone Number *</label>
                  <div className="relative">
                    <Phone className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+91 98765 43210"
                      className={inputBaseClass}
                      required
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">GSTIN (Optional)</label>
                  <div className="relative">
                    <FileBadge2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={gstNumber}
                      onChange={(e) => setGstNumber(e.target.value.toUpperCase())}
                      placeholder="27AAACS1234A1Z5"
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">City &amp; State</label>
                  <div className="relative">
                    <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                    <input
                      type="text"
                      value={cityState}
                      onChange={(e) => setCityState(e.target.value)}
                      placeholder="e.g. Mumbai, MH"
                      className={inputBaseClass}
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1">Role</label>
                  <select
                    value={role}
                    onChange={(e) => setRole(e.target.value)}
                    className="w-full bg-slate-50/90 border border-slate-200 rounded-xl px-3 py-2.5 text-xs text-slate-900 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all duration-200"
                  >
                    <option value="ADMIN">Administrator</option>
                    <option value="MANAGER">Plant Manager</option>
                    <option value="OPERATOR">Operator</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1">
                  Factory / Office Address *
                </label>
                <div className="relative">
                  <MapPin className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <textarea
                    rows={2}
                    value={address}
                    onChange={(e) => setAddress(e.target.value)}
                    placeholder="Plot No, Industrial Area, Street, Landmark, PIN Code"
                    className="w-full bg-slate-50/90 border border-slate-200 rounded-xl pl-10 pr-4 py-2 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-cyan-500 focus:ring-2 focus:ring-cyan-500/20 transition-all duration-200 resize-none"
                    required
                  />
                </div>
              </div>
            </div>

            <button
              type="submit"
              disabled={loading}
              className="w-full bg-gradient-to-r from-cyan-600 via-sky-600 to-indigo-600 hover:from-cyan-500 hover:via-sky-500 hover:to-indigo-500 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-cyan-600/25 transition-all duration-200 transform hover:-translate-y-0.5 active:scale-[0.98] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer disabled:opacity-70"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Creating Account...</span>
                </>
              ) : (
                <>
                  <span>Create Account</span>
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
                    placeholder="username (@sahajo.com)"
                    className={inputBaseClass}
                    required
                  />
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="block text-xs font-bold text-slate-700">Recovery PIN</label>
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
                    className="w-full bg-slate-50/90 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all duration-200"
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
                <label className="block text-xs font-bold text-slate-700 mb-1">Confirm Password</label>
                <div className="relative">
                  <KeyRound className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
                  <input
                    type={showConfirmPassword ? 'text' : 'password'}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                    placeholder="Re-type password"
                    className="w-full bg-slate-50/90 border border-slate-200 rounded-xl pl-10 pr-10 py-2.5 text-xs text-slate-900 placeholder-slate-400 focus:bg-white focus:outline-none focus:border-amber-500 focus:ring-2 focus:ring-amber-500/20 transition-all duration-200"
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
              className="w-full bg-gradient-to-r from-amber-500 to-orange-500 hover:from-amber-400 hover:to-orange-400 text-white font-extrabold py-3 rounded-xl shadow-lg shadow-amber-500/25 transition-all duration-200 transform hover:-translate-y-0.5 active:scale-[0.98] flex items-center justify-center space-x-2 text-xs uppercase tracking-wider cursor-pointer disabled:opacity-70"
            >
              {loading ? (
                <>
                  <div className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin"></div>
                  <span>Resetting...</span>
                </>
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
  );
};

export default LoginPage;
