import { FormEvent, useEffect, useState } from 'react';
import { motion } from 'motion/react';
import {
  Activity,
  Bike,
  CheckCircle2,
  Lock,
  LogIn,
  Moon,
  Printer,
  ShieldCheck,
  Sun,
  User,
  XCircle,
} from 'lucide-react';
import { StaffSession } from '../types/pos';
import { ApiTestResult, loginStaffApi, testApiConnection } from '../utils/aghaApiClient';
import { useCachedLogo } from '../utils/imageCache';

interface LoginPageProps {
  defaultServerUrl: string;
  theme: 'light' | 'dark';
  initialError?: string | null;
  onSetTheme: (next: 'light' | 'dark') => void;
  onLoginSuccess: (payload: {
    session: StaffSession;
    bridgeToken?: string;
    kitchenPrinterName?: string;
    cashierPrinterName?: string;
  }) => void;
}

const HIGHLIGHTS = [
  {
    icon: Printer,
    title: 'Dual Thermal Routing',
    desc: 'Separate Kitchen KOT & 80mm Customer Bill printers with instant counter print.',
  },
  {
    icon: Bike,
    title: 'Live Rider GPS & Dispatch',
    desc: 'Assign deliveries, track rider location in real time, and settle COD cash cleanly.',
  },
  {
    icon: ShieldCheck,
    title: 'Offline-Ready Shift Integrity',
    desc: 'Permanent local image cache, automatic queue sync, and role-safe shift closing.',
  },
];

export function LoginPage({
  defaultServerUrl,
  theme,
  initialError,
  onSetTheme,
  onLoginSuccess,
}: LoginPageProps) {
  const logoSrc = useCachedLogo();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTest, setApiTest] = useState<ApiTestResult | null>(null);
  const [error, setError] = useState<string | null>(initialError || null);
  const serverUrl = defaultServerUrl || 'https://agha.pizza';

  useEffect(() => {
    if (initialError) {
      setError(initialError);
    }
  }, [initialError]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your staff username and password.');
      return;
    }
    setBusy(true);
    setError(null);
    const res = await loginStaffApi(serverUrl, username.trim(), password);
    setBusy(false);
    if (!res.ok || !res.user) {
      setError(res.error || 'Invalid username or password.');
      return;
    }
    onLoginSuccess({
      session: res.user,
      bridgeToken: res.bridge_token,
      kitchenPrinterName: res.kitchen_printer_name,
      cashierPrinterName: res.cashier_printer_name,
    });
  };

  const handleTestApi = async () => {
    setTestingApi(true);
    setError(null);
    const result = await testApiConnection(serverUrl);
    setApiTest(result);
    setTestingApi(false);
  };

  return (
    <div className="min-h-screen bg-[#f4f5f7] dark:bg-[#09090b] text-slate-900 dark:text-zinc-100 flex items-center justify-center p-4 sm:p-6 lg:p-10 transition-colors duration-300">
      <motion.div
        initial={{ opacity: 0, y: 16, scale: 0.99 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
        className="w-full max-w-[980px] overflow-hidden rounded-3xl border border-slate-200/90 dark:border-zinc-800/90 bg-white dark:bg-zinc-900 shadow-[0_32px_80px_-24px_rgba(15,23,42,0.2)] dark:shadow-[0_36px_90px_-24px_rgba(0,0,0,0.8)] grid grid-cols-1 lg:grid-cols-[1.12fr_1fr]"
      >
        {/* Left VIP Brand Showcase Panel */}
        <section className="relative overflow-hidden bg-[#0e0e12] text-white p-8 sm:p-10 lg:p-12 flex flex-col justify-between">
          {/* Subtle warm crimson hospitality aura */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-24 -left-24 h-80 w-80 rounded-full bg-[#c8172c]/25 blur-[96px]"
          />
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -right-20 h-72 w-72 rounded-full bg-amber-500/12 blur-[90px]"
          />

          <div className="relative z-10">
            <div className="flex items-center gap-3.5">
              <img
                src={logoSrc}
                alt="Agha Pizza Logo"
                decoding="async"
                className="h-14 w-14 rounded-2xl object-contain bg-white p-1.5 shadow-[0_12px_28px_-8px_rgba(0,0,0,0.65)] ring-1 ring-white/15"
              />
              <div>
                <div className="font-display text-lg font-bold tracking-[-0.02em] text-white">
                  Agha Pizza &amp; Food Centre
                </div>
                <div className="text-xs text-zinc-400">
                  Main RCD Road, Hub Chowki · Counter Terminal
                </div>
              </div>
            </div>

            <div className="mt-10">
              <p className="font-mono text-[11px] uppercase tracking-[0.18em] text-[#f05264]">
                Point of Sale · Dispatch Suite
              </p>
              <h1 className="mt-2.5 font-display text-3xl sm:text-[34px] font-bold tracking-[-0.03em] leading-[1.12] text-white">
                Fast Counter Billing for Every Shift.
              </h1>
              <p className="mt-3 text-sm leading-relaxed text-zinc-400 max-w-md">
                Unified kitchen KOT routing, 80mm thermal receipts, live WhatsApp &amp; web orders,
                and real-time rider delivery tracking — built for Agha Pizza operations.
              </p>
            </div>

            <div className="mt-9 space-y-4 border-t border-white/10 pt-7">
              {HIGHLIGHTS.map(({ icon: Icon, title, desc }) => (
                <div key={title} className="flex items-start gap-3.5">
                  <span className="mt-0.5 inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white/[0.06] ring-1 ring-white/10 text-[#f25d6e]">
                    <Icon className="h-4 w-4" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <div className="font-display text-[13.5px] font-semibold text-zinc-100">
                      {title}
                    </div>
                    <p className="mt-0.5 text-xs leading-relaxed text-zinc-400">{desc}</p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="relative z-10 mt-10 flex items-center justify-between border-t border-white/10 pt-5 text-[11.5px] text-zinc-400">
            <span className="font-mono text-zinc-300">agha.pizza</span>
            <span>085-3371312 · 085-3371313</span>
          </div>
        </section>

        {/* Right VIP Sign-in Panel */}
        <section className="p-7 sm:p-10 lg:p-11 flex flex-col justify-between bg-white dark:bg-zinc-900">
          <div>
            <div className="flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-2xl font-bold tracking-[-0.025em] text-slate-900 dark:text-zinc-50">
                  Staff Sign In
                </h2>
                <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
                  Authenticate with your counter or manager account.
                </p>
              </div>

              <div
                role="tablist"
                aria-label="Theme switcher"
                className="grid grid-cols-2 gap-0.5 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-0.5 shrink-0"
              >
                {(['light', 'dark'] as const).map((mode) => {
                  const active = theme === mode;
                  const Icon = mode === 'light' ? Sun : Moon;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => onSetTheme(mode)}
                      className={`relative flex items-center justify-center gap-1 rounded-md px-2.5 py-1.5 text-[11.5px] font-semibold transition-colors cursor-pointer select-none whitespace-nowrap ${
                        active
                          ? 'text-slate-900 dark:text-zinc-100'
                          : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="loginThemeTab"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-md bg-white dark:bg-zinc-800 shadow-[0_1px_4px_rgba(15,23,42,0.1)]"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="relative z-10 capitalize">{mode}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {error && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className="mt-5 rounded-xl border border-red-200 dark:border-red-900/80 bg-red-50 dark:bg-red-950/50 px-3.5 py-2.5 text-xs font-medium text-red-800 dark:text-red-300 break-words"
              >
                {error}
              </motion.div>
            )}

            {apiTest && (
              <motion.div
                initial={{ opacity: 0, y: -4 }}
                animate={{ opacity: 1, y: 0 }}
                className={`mt-4 flex items-start gap-2 rounded-xl border px-3.5 py-2.5 text-xs break-words ${
                  apiTest.ok
                    ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
                    : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
                }`}
              >
                {apiTest.ok ? (
                  <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                ) : (
                  <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                )}
                <span>{apiTest.message}</span>
              </motion.div>
            )}

            <form onSubmit={handleSubmit} className="mt-7 space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Staff Username
                </label>
                <div className="relative">
                  <User
                    className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400 dark:text-zinc-500"
                    strokeWidth={1.75}
                  />
                  <input
                    type="text"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. cashier or manager"
                    className="input-clean h-11 pl-10"
                    autoComplete="username"
                    autoFocus
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1.5">
                  Password
                </label>
                <div className="relative">
                  <Lock
                    className="pointer-events-none absolute left-3.5 top-3 h-4 w-4 text-slate-400 dark:text-zinc-500"
                    strokeWidth={1.75}
                  />
                  <input
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter staff password"
                    className="input-clean h-11 pl-10"
                    autoComplete="current-password"
                  />
                </div>
              </div>

              <div className="pt-2 space-y-2.5">
                <button
                  type="submit"
                  disabled={busy}
                  className="btn-primary h-11 px-4 text-sm w-full"
                >
                  <LogIn className="h-4 w-4" strokeWidth={1.75} />
                  <span>{busy ? 'Authenticating...' : 'Sign In to Counter'}</span>
                </button>

                <button
                  type="button"
                  disabled={testingApi}
                  onClick={handleTestApi}
                  className="btn-secondary h-9 px-3.5 text-xs w-full"
                >
                  <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>{testingApi ? 'Testing agha.pizza API...' : 'Test Server Connection'}</span>
                </button>
              </div>
            </form>
          </div>

          <div className="mt-8 border-t border-slate-100 dark:border-zinc-800 pt-4 flex items-center justify-between text-[11px] text-slate-500 dark:text-zinc-400">
            <span>Live Server</span>
            <span className="font-mono text-slate-700 dark:text-zinc-300 truncate max-w-[200px]">
              {serverUrl.replace(/^https?:\/\//, '')}
            </span>
          </div>
        </section>
      </motion.div>
    </div>
  );
}
