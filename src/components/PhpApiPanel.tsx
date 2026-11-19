import { useMemo, useState } from 'react';
import { Activity, Check, CheckCircle2, Copy, Download, FileCode2, XCircle } from 'lucide-react';
import { ApiTestResult, loginStaffApi, testApiConnection } from '../utils/aghaApiClient';
import {
  downloadPhpBackendZip,
  downloadSinglePhpFile,
  getPhpApiFiles,
} from '../utils/aghaPackager';

export function PhpApiPanel() {
  const files = useMemo(() => getPhpApiFiles(), []);
  const [selectedId, setSelectedId] = useState(files[0].id);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [downloadingZip, setDownloadingZip] = useState(false);

  const [testUrl, setTestUrl] = useState('https://agha.pizza');
  const [testUser, setTestUser] = useState('');
  const [testPass, setTestPass] = useState('');
  const [testingPing, setTestingPing] = useState(false);
  const [testingLogin, setTestingLogin] = useState(false);
  const [pingResult, setPingResult] = useState<ApiTestResult | null>(null);
  const [loginTestOutput, setLoginTestOutput] = useState<string | null>(null);

  const activeFile = files.find((f) => f.id === selectedId) || files[0];

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(activeFile.code);
      setCopiedId(activeFile.id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Clipboard unavailable
    }
  };

  const handleDownloadAllPhp = async () => {
    setDownloadingZip(true);
    try {
      await downloadPhpBackendZip();
    } finally {
      setDownloadingZip(false);
    }
  };

  const handleRunPingTest = async () => {
    setTestingPing(true);
    setLoginTestOutput(null);
    const res = await testApiConnection(testUrl);
    setPingResult(res);
    setTestingPing(false);
  };

  const handleRunLoginTest = async () => {
    if (!testUser.trim() || !testPass) {
      setLoginTestOutput(JSON.stringify({ ok: false, error: 'Enter staff username and password to test POST login.' }, null, 2));
      return;
    }
    setTestingLogin(true);
    const res = await loginStaffApi(testUrl, testUser.trim(), testPass);
    setLoginTestOutput(JSON.stringify(res, null, 2));
    setTestingLogin(false);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            PHP Backend, db.php &amp; Live API Tester
          </h1>
          <p className="mt-1.5 max-w-3xl text-sm text-slate-600 dark:text-zinc-400">
            Download all 7 updated PHP files (including <span className="font-mono text-slate-800 dark:text-zinc-200">pos-desktop.php</span> menu image loader &amp; <span className="font-mono text-slate-800 dark:text-zinc-200">?action=ping</span> diagnostic support) and test your live <span className="font-mono text-slate-800 dark:text-zinc-200">agha.pizza</span> connection below.
          </p>
        </div>

        <button
          type="button"
          disabled={downloadingZip}
          onClick={handleDownloadAllPhp}
          className="btn-primary btn-md"
        >
          <Download className="h-[15px] w-[15px]" strokeWidth={1.75} />
          <span>{downloadingZip ? 'Preparing ZIP...' : 'Download All 7 PHP Files (.zip)'}</span>
        </button>
      </div>

      {/* Live API Diagnostic Tester */}
      <section className="surface-card p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Test Live PHP API (<span className="font-mono">pos-auth.php</span>)
            </h2>
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              Checks CORS, HTTP status, MySQL <span className="font-mono">db()</span> connection, and <span className="font-mono">ilayas_*</span> tables directly from this app.
            </p>
          </div>
          <button
            type="button"
            disabled={testingPing}
            onClick={handleRunPingTest}
            className="btn-dark btn-sm"
          >
            <Activity className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>{testingPing ? 'Testing GET Ping...' : 'Test API Ping (?action=ping)'}</span>
          </button>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-[1.3fr_1fr_1fr_auto]">
          <input
            type="url"
            value={testUrl}
            onChange={(e) => setTestUrl(e.target.value)}
            placeholder="https://agha.pizza"
            aria-label="Server URL"
            className="input-clean py-1.5 font-mono text-xs"
          />
          <input
            type="text"
            value={testUser}
            onChange={(e) => setTestUser(e.target.value)}
            placeholder="Test staff username"
            aria-label="Test staff username"
            className="input-clean py-1.5 text-xs"
          />
          <input
            type="password"
            value={testPass}
            onChange={(e) => setTestPass(e.target.value)}
            placeholder="Test password"
            aria-label="Test password"
            className="input-clean py-1.5 text-xs"
          />
          <button
            type="button"
            disabled={testingLogin}
            onClick={handleRunLoginTest}
            className="btn-secondary btn-sm whitespace-nowrap"
          >
            {testingLogin ? 'Testing Login...' : 'Test POST Login'}
          </button>
        </div>

        {pingResult && (
          <div
            className={`rounded-lg border p-3.5 text-xs space-y-2 ${
              pingResult.ok
                ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
                : 'border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/40 text-red-900 dark:text-red-200'
            }`}
          >
            <div className="flex items-start gap-2 font-medium">
              {pingResult.ok ? (
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              ) : (
                <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
              )}
              <span className="break-all">{pingResult.message}</span>
            </div>
            {(pingResult.payload || pingResult.rawSnippet) && (
              <pre className="max-h-48 overflow-auto rounded-md bg-slate-950 p-3 font-mono text-[11px] text-slate-100">
                {pingResult.payload
                  ? JSON.stringify(pingResult.payload, null, 2)
                  : pingResult.rawSnippet}
              </pre>
            )}
          </div>
        )}

        {loginTestOutput && (
          <pre className="max-h-48 overflow-auto rounded-lg bg-slate-950 p-3.5 font-mono text-[11px] text-slate-100">
            {loginTestOutput}
          </pre>
        )}
      </section>

      <div className="surface-card grid grid-cols-1 overflow-hidden lg:grid-cols-[270px_1fr]">
        <div className="border-b border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 p-3.5 lg:border-b-0 lg:border-r">
          <div className="px-2 pb-2 text-[11px] font-semibold tracking-wide text-slate-500 dark:text-zinc-400">
            PHP Files to Upload
          </div>
          <nav className="space-y-1">
            {files.map((file) => {
              const active = file.id === activeFile.id;
              return (
                <button
                  key={file.id}
                  type="button"
                  onClick={() => setSelectedId(file.id)}
                  className={`flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-left font-mono text-xs transition-colors cursor-pointer ${
                    active
                      ? 'bg-[#c8172c]/10 dark:bg-[#c8172c]/15 font-semibold text-[#b31225] dark:text-red-300'
                      : 'text-slate-700 dark:text-zinc-300 hover:bg-slate-100 dark:hover:bg-zinc-900'
                  }`}
                >
                  <FileCode2 className="h-[15px] w-[15px] shrink-0" strokeWidth={1.75} />
                  <span className="truncate">{file.serverPath}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex min-w-0 flex-col">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 dark:border-zinc-800 px-5 py-3">
            <div className="min-w-0">
              <div className="font-mono text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                {activeFile.serverPath}
              </div>
              <div className="text-xs text-slate-500 dark:text-zinc-400">{activeFile.summary}</div>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => downloadSinglePhpFile(activeFile)}
                className="btn-secondary btn-sm"
              >
                <Download className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Download {activeFile.filename}</span>
              </button>
              <button
                type="button"
                onClick={handleCopy}
                className="btn-secondary btn-sm"
              >
                {copiedId === activeFile.id ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                    <span>Copied PHP</span>
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Copy PHP Code</span>
                  </>
                )}
              </button>
            </div>
          </div>
          <pre className="max-h-[560px] overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
            <code>{activeFile.code}</code>
          </pre>
        </div>
      </div>
    </div>
  );
}
