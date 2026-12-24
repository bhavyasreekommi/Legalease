import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  Building2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  Phone,
  Scale,
  ShieldCheck,
  User,
} from 'lucide-react';
import type { AuthUser } from '../../shared/types';
import { loginAccount, signupAccount } from '../api';

interface AuthViewProps {
  onAuthenticated: (user: AuthUser) => void;
}

export function AuthView({ onAuthenticated }: AuthViewProps) {
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [contactMode, setContactMode] = useState<'email' | 'phone'>('email');

  // Sign in fields
  const [identifier, setIdentifier] = useState('');
  const [loginPassword, setLoginPassword] = useState('');

  // Sign up fields
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [organization, setOrganization] = useState('');
  const [signupPassword, setSignupPassword] = useState('');

  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const switchMode = (next: 'login' | 'signup') => {
    setMode(next);
    setError(null);
  };

  const handleLoginSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    const trimmed = identifier.trim();
    if (!trimmed) {
      setError('Please enter your email address or phone number.');
      return;
    }
    if (!loginPassword) {
      setError('Please enter your password.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await loginAccount(trimmed, loginPassword);
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Sign-in failed. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignupSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    if (fullName.trim().length < 2) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim() && !phone.trim()) {
      setError('Please enter an email address, a phone number, or both.');
      return;
    }
    if (signupPassword.length < 8) {
      setError('Choose a password with at least 8 characters.');
      return;
    }
    setSubmitting(true);
    try {
      const user = await signupAccount({
        fullName: fullName.trim(),
        email: email.trim() || undefined,
        phone: phone.trim() || undefined,
        organization: organization.trim() || undefined,
        password: signupPassword,
      });
      onAuthenticated(user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create account.');
    } finally {
      setSubmitting(false);
    }
  };

  const isPhoneInput = identifier.trim().length > 0 && !identifier.includes('@') && /^[+\d\s()-]+$/.test(identifier.trim());
  const passwordStrength =
    signupPassword.length === 0
      ? null
      : signupPassword.length < 8
        ? { label: 'At least 8 characters', color: 'text-rose-300', bar: 'w-1/4 bg-rose-400' }
        : signupPassword.length < 12
          ? { label: 'Good password', color: 'text-amber-300', bar: 'w-2/3 bg-amber-300' }
          : { label: 'Strong password', color: 'text-emerald-300', bar: 'w-full bg-emerald-300' };

  return (
    <div className="relative min-h-screen w-full overflow-x-hidden flex items-center justify-center p-4 sm:p-6 lg:p-10">
      {/* Ambient liquid light */}
      <div className="liquid-ambient" aria-hidden="true">
        <div className="liquid-orb liquid-orb-amber" />
        <div className="liquid-orb liquid-orb-terracotta" />
        <div className="liquid-orb liquid-orb-sage" />
      </div>

      {/* Subtle architectural glass wash */}
      <img
        src="/src/assets/images/warm_glass_atelier_1798049931712.jpg"
        alt=""
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 h-full w-full object-cover opacity-[0.16] mix-blend-luminosity"
      />

      <div className="relative z-10 w-full max-w-[1080px] grid grid-cols-1 lg:grid-cols-12 gap-6 lg:gap-8 items-stretch">
        {/* Left editorial panel */}
        <section className="hidden lg:flex lg:col-span-6 relative overflow-hidden rounded-3xl glass-panel p-8 xl:p-10 flex-col justify-between">
          <img
            src="/src/assets/images/warm_glass_atelier_1798049931712.jpg"
            alt="Sunlit modern glass library atelier"
            className="absolute inset-0 h-full w-full object-cover opacity-55"
          />
          <div
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-t from-[#120e0a]/95 via-[#18120c]/62 to-[#1c140d]/30"
          />

          <div className="relative flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#f3d2a2]/16 border border-[#f3d2a2]/35 backdrop-blur-md text-sky-200 shadow-inner">
              <Scale className="h-5 w-5" aria-hidden="true" />
            </div>
            <div>
              <p className="text-[15px] font-semibold tracking-tight text-slate-50">
                LegalEase AI
              </p>
              <p className="text-[11px] text-slate-300/80">
                Private Contract & Notice Workspace
              </p>
            </div>
          </div>

          <div className="relative space-y-6 mt-24">
            <h1 className="font-editorial text-3xl xl:text-[2.35rem] leading-[1.15] font-normal tracking-tight text-[#faf4ea]">
              Read every agreement with clarity, calm, and proof.
            </h1>
            <p className="text-sm leading-relaxed text-[#e6dac8]/85 max-w-md">
              Built for founders, families, freelancers, and legal teams who want plain-language
              answers tied directly to the real clause on the page — never guesswork.
            </p>

            <div className="grid grid-cols-1 gap-3 pt-4 border-t border-[#f3dcc0]/18 text-xs text-[#e8dccb]">
              <div className="flex items-start gap-2.5">
                <ShieldCheck className="h-4 w-4 shrink-0 text-sky-300 mt-0.5" aria-hidden="true" />
                <span>Private workspace per account — sign up once with email or phone, return anytime.</span>
              </div>
              <div className="flex items-start gap-2.5">
                <Mail className="h-4 w-4 shrink-0 text-sky-300 mt-0.5" aria-hidden="true" />
                <span>Every document, citation, deadline, and chat stays neatly isolated to your login.</span>
              </div>
            </div>
          </div>
        </section>

        {/* Right liquid glass auth form */}
        <section className="lg:col-span-6 glass-panel-strong rounded-3xl p-6 sm:p-8 xl:p-10 flex flex-col justify-center">
          {/* Mobile brand mark */}
          <div className="flex lg:hidden items-center gap-2.5 mb-6">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-sky-400/15 border border-sky-300/30 text-sky-200">
              <Scale className="h-4 w-4" aria-hidden="true" />
            </div>
            <div>
              <p className="text-sm font-semibold text-slate-50 leading-tight">LegalEase AI</p>
              <p className="text-[11px] text-slate-400">Private Legal Workspace</p>
            </div>
          </div>

          <div>
            <h2 className="font-editorial text-2xl sm:text-[1.9rem] font-normal tracking-tight text-slate-50">
              {mode === 'login' ? 'Welcome back' : 'Create your account'}
            </h2>
            <p className="mt-1.5 text-sm text-slate-400">
              {mode === 'login'
                ? 'Sign in with your email address or phone number.'
                : 'One account keeps your documents, analyses, and reports saved privately.'}
            </p>
          </div>

          {/* Mode switcher */}
          <div
            role="tablist"
            aria-label="Authentication mode"
            className="mt-6 grid grid-cols-2 rounded-2xl border border-[#f2dcc0]/12 bg-[#0d0a07]/45 p-1 backdrop-blur-md"
          >
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'login'}
              onClick={() => switchMode('login')}
              className={`rounded-xl py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'login'
                  ? 'bg-[#f2d6a6]/16 text-[#faf2e4] border border-[#f2d6a6]/28 shadow-[inset_0_1px_0_rgba(255,248,232,0.22)]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'signup'}
              onClick={() => switchMode('signup')}
              className={`rounded-xl py-2.5 text-xs font-semibold transition-all whitespace-nowrap ${
                mode === 'signup'
                  ? 'bg-[#f2d6a6]/16 text-[#faf2e4] border border-[#f2d6a6]/28 shadow-[inset_0_1px_0_rgba(255,248,232,0.22)]'
                  : 'text-slate-400 hover:text-slate-200 border border-transparent'
              }`}
            >
              Create Account
            </button>
          </div>

          {error && (
            <div
              role="alert"
              className="mt-5 rounded-xl border border-rose-400/35 bg-rose-500/12 px-3.5 py-2.5 text-xs text-rose-200 leading-relaxed"
            >
              {error}
            </div>
          )}

          {mode === 'login' ? (
            <form onSubmit={handleLoginSubmit} className="mt-6 space-y-4" noValidate>
              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label htmlFor="login-identifier" className="text-xs font-medium text-slate-300">
                    Email or Phone Number
                  </label>
                  <div className="flex items-center gap-2 text-[11px] text-slate-400">
                    <button
                      type="button"
                      onClick={() => setContactMode('email')}
                      className={`transition-colors ${contactMode === 'email' ? 'text-sky-200 font-medium' : 'hover:text-slate-200'}`}
                    >
                      Email
                    </button>
                    <span aria-hidden="true">·</span>
                    <button
                      type="button"
                      onClick={() => setContactMode('phone')}
                      className={`transition-colors ${contactMode === 'phone' ? 'text-sky-200 font-medium' : 'hover:text-slate-200'}`}
                    >
                      Phone
                    </button>
                  </div>
                </div>
                <div className="relative">
                  {isPhoneInput || contactMode === 'phone' ? (
                    <Phone
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                  ) : (
                    <Mail
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                  )}
                  <input
                    id="login-identifier"
                    type={contactMode === 'phone' ? 'tel' : 'text'}
                    autoComplete="username"
                    value={identifier}
                    onChange={(e) => setIdentifier(e.target.value)}
                    placeholder={contactMode === 'phone' ? '+1 555 234 5678' : 'Email or phone number'}
                    className="glass-input w-full rounded-xl pl-10 pr-4 py-3 text-sm"
                  />
                </div>
              </div>

              <div>
                <label htmlFor="login-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="login-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="current-password"
                    value={loginPassword}
                    onChange={(e) => setLoginPassword(e.target.value)}
                    placeholder="Enter your password"
                    className="glass-input w-full rounded-xl pl-10 pr-11 py-3 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-slate-100"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="liquid-btn-primary mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-3 px-4 text-sm font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Signing in…
                  </>
                ) : (
                  <>
                    Sign in to workspace
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>

              <p className="text-center text-xs text-slate-400 pt-2">
                New here?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('signup')}
                  className="text-sky-200 hover:text-sky-100 font-medium underline-offset-4 hover:underline"
                >
                  Create your free account
                </button>
              </p>
            </form>
          ) : (
            <form onSubmit={handleSignupSubmit} className="mt-5 space-y-3.5" noValidate>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="signup-name" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Full Name
                  </label>
                  <div className="relative">
                    <User
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-name"
                      type="text"
                      autoComplete="name"
                      value={fullName}
                      onChange={(e) => setFullName(e.target.value)}
                      placeholder="Priya Nair"
                      className="glass-input w-full rounded-xl pl-10 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="signup-org" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Organization <span className="text-slate-500">(optional)</span>
                  </label>
                  <div className="relative">
                    <Building2
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-org"
                      type="text"
                      autoComplete="organization"
                      value={organization}
                      onChange={(e) => setOrganization(e.target.value)}
                      placeholder="Studio / Firm"
                      className="glass-input w-full rounded-xl pl-10 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <div>
                  <label htmlFor="signup-email" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Email address
                  </label>
                  <div className="relative">
                    <Mail
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-email"
                      type="email"
                      autoComplete="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@company.com"
                      className="glass-input w-full rounded-xl pl-10 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="signup-phone" className="block text-xs font-medium text-slate-300 mb-1.5">
                    Phone number
                  </label>
                  <div className="relative">
                    <Phone
                      className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                      aria-hidden="true"
                    />
                    <input
                      id="signup-phone"
                      type="tel"
                      autoComplete="tel"
                      value={phone}
                      onChange={(e) => setPhone(e.target.value)}
                      placeholder="+1 555 234 5678"
                      className="glass-input w-full rounded-xl pl-10 pr-3 py-2.5 text-sm"
                    />
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-slate-500 -mt-1">
                Provide your email, phone number, or both — you can sign in with either anytime.
              </p>

              <div>
                <label htmlFor="signup-password" className="block text-xs font-medium text-slate-300 mb-1.5">
                  Create password
                </label>
                <div className="relative">
                  <Lock
                    className="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 text-slate-400 pointer-events-none"
                    aria-hidden="true"
                  />
                  <input
                    id="signup-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete="new-password"
                    value={signupPassword}
                    onChange={(e) => setSignupPassword(e.target.value)}
                    placeholder="Minimum 8 characters"
                    className="glass-input w-full rounded-xl pl-10 pr-11 py-2.5 text-sm"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword((s) => !s)}
                    aria-label={showPassword ? 'Hide password' : 'Show password'}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 rounded-lg p-1.5 text-slate-400 hover:text-slate-100"
                  >
                    {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                  </button>
                </div>
                {passwordStrength && (
                  <div className="mt-2 flex items-center gap-2.5">
                    <div className="h-1 flex-1 rounded-full bg-slate-800/80 overflow-hidden">
                      <div className={`h-full rounded-full transition-all duration-200 ${passwordStrength.bar}`} />
                    </div>
                    <span className={`text-[11px] ${passwordStrength.color}`}>
                      {passwordStrength.label}
                    </span>
                  </div>
                )}
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="liquid-btn-primary mt-2 flex w-full items-center justify-center gap-2 rounded-xl py-3 px-4 text-sm font-semibold"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                    Creating workspace…
                  </>
                ) : (
                  <>
                    Create account & enter
                    <ArrowRight className="h-4 w-4" aria-hidden="true" />
                  </>
                )}
              </button>

              <p className="text-center text-xs text-slate-400 pt-1">
                Already have an account?{' '}
                <button
                  type="button"
                  onClick={() => switchMode('login')}
                  className="text-sky-200 hover:text-sky-100 font-medium underline-offset-4 hover:underline"
                >
                  Sign in instead
                </button>
              </p>
            </form>
          )}

          <p className="mt-6 pt-4 border-t border-slate-800/70 text-[11px] text-center leading-relaxed text-slate-500">
            Passwords are hashed with per-user salts on the server. Plain-language analysis is informational only, not legal advice.
          </p>
        </section>
      </div>
    </div>
  );
}
