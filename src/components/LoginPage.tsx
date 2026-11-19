import { FormEvent, useState } from 'react';
import { motion } from 'motion/react';
import { Activity, CheckCircle2, Lock, LogIn, Moon, Sun, User, XCircle } from 'lucide-react';
import { StaffSession } from '../types/pos';
import { ApiTestResult, loginStaffApi, testApiConnection } from '../utils/aghaApiClient';
import { useCachedLogo } from '../utils/imageCache';

interface LoginPageProps {
  defaultServerUrl: string;
  theme: 'light' | 'dark';
  onSetTheme: (next: 'light' | 'dark') => void;
  onLoginSuccess: (payload: {
    session: StaffSession;
    bridgeToken?: string;
    kitchenPrinterName?: string;
    cashierPrinterName?: string;
  }) => void;
}

export function LoginPage({
  defaultServerUrl,
  theme,
  onSetTheme,
  onLoginSuccess,
}: LoginPageProps) {
  const logoSrc = useCachedLogo();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [testingApi, setTestingApi] = useState(false);
  const [apiTest, setApiTest] = useState<ApiTestResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const serverUrl = defaultServerUrl || 'https://agha.pizza';

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError('Enter your username and password.');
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
    <div className="min-h-screen bg-slate-100/80 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex items-center justify-center p-5 transition-colors duration-300">
      <motion.div
        initial={{ opacity: 0, y: 14, scale: 0.985 }}
        animate={{ opacity: 1, y: 0, scale: 1 }}
        transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
        className="surface-elevated w-full max-w-[400px] p-7 sm:p-8"
      >
        <div className="flex flex-col items-center text-center">
          <img
            src={logoSrc}
            alt="Agha Pizza Logo"
            decoding="async"
            className="h-20 w-20 rounded-2xl object-contain bg-white p-1.5 shadow-[0_8px_24px_-6px_rgba(15,23,42,0.12)] border border-slate-200/80 dark:border-zinc-800"
          />

          <h1 className="mt-4 font-display text-xl font-bold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Agha POS
          </h1>
          <div className="mt-0.5 font-mono text-xs text-slate-500 dark:text-zinc-400">
            agha.pizza
          </div>

          <div
            role="tablist"
            aria-label="Theme switcher"
            className="mt-5 grid grid-cols-2 gap-1 rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-1 w-56 shadow-inner"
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
                  className={`relative flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-semibold transition-colors duration-200 cursor-pointer select-none ${
                    active
                      ? 'text-slate-900 dark:text-zinc-100'
                      : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                  }`}
                >
                  {active && (
                    <motion.span
                      layoutId="loginThemeTab"
                      transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                      className="absolute inset-0 rounded-lg bg-white dark:bg-zinc-800 shadow-[0_2px_8px_rgba(15,23,42,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.45)]"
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
            className="mt-5 rounded-lg border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-3 py-2 text-xs text-red-800 dark:text-red-300 break-words"
          >
            {error}
          </motion.div>
        )}

        {apiTest && (
          <motion.div
            initial={{ opacity: 0, y: -4 }}
            animate={{ opacity: 1, y: 0 }}
            className={`mt-4 flex items-start gap-2 rounded-lg border px-3 py-2 text-xs break-words ${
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

        <form onSubmit={handleSubmit} className="mt-6 space-y-3.5">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              Username
            </label>
            <div className="relative">
              <User
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                placeholder="Staff username"
                className="input-clean pl-9"
                autoComplete="username"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              Password
            </label>
            <div className="relative">
              <Lock
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
                strokeWidth={1.75}
              />
              <input
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Password"
                className="input-clean pl-9"
                autoComplete="current-password"
              />
            </div>
          </div>

          <button type="submit" disabled={busy} className="btn-primary btn-lg w-full mt-2">
            <LogIn className="h-4 w-4" strokeWidth={1.75} />
            <span>{busy ? 'Signing in...' : 'Sign In'}</span>
          </button>

          <button
            type="button"
            disabled={testingApi}
            onClick={handleTestApi}
            className="btn-secondary btn-sm w-full"
          >
            <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{testingApi ? 'Testing agha.pizza API...' : 'Test API Connection'}</span>
          </button>
        </form>
      </motion.div>
    </div>
  );
}
