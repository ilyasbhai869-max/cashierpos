import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  CloudDownload,
  Copy,
  Download,
  ExternalLink,
  FileArchive,
  GitBranch,
  Printer,
  RefreshCw,
  Server,
  XCircle,
} from 'lucide-react';
import { PrinterBridgeSettings } from '../types/pos';
import {
  downloadAghaExeZip,
  getGithubExeWorkflowYml,
} from '../utils/aghaPackager';
import { useCachedLogo } from '../utils/imageCache';

interface AghaExeExportPanelProps {
  settings: PrinterBridgeSettings;
}

interface GithubReleaseAsset {
  id: number;
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
}

interface GithubReleaseInfo {
  tagName: string;
  name: string;
  publishedAt: string;
  htmlUrl: string;
  assets: GithubReleaseAsset[];
}

interface GithubRunInfo {
  id: number;
  status: string;
  conclusion: string | null;
  htmlUrl: string;
  updatedAt: string;
}

function parseRepoSlug(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^https?:\/\/(www\.)?github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0]}/${parts[1]}`;
  }
  return cleaned;
}

export function AghaExeExportPanel({ settings }: AghaExeExportPanelProps) {
  const logoSrc = useCachedLogo();
  const [repoInput, setRepoInput] = useState<string>(() => {
    try {
      return localStorage.getItem('agha_pos_github_repo') || '';
    } catch {
      return '';
    }
  });
  const [checking, setChecking] = useState(false);
  const [releaseInfo, setReleaseInfo] = useState<GithubReleaseInfo | null>(null);
  const [latestRun, setLatestRun] = useState<GithubRunInfo | null>(null);
  const [checkError, setCheckError] = useState<string | null>(null);

  const [busyZip, setBusyZip] = useState(false);
  const [zipMsg, setZipMsg] = useState<string | null>(null);
  const [copiedYml, setCopiedYml] = useState(false);

  const repoSlug = parseRepoSlug(repoInput);
  const validRepo = /^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(repoSlug);

  useEffect(() => {
    try {
      if (repoInput.trim()) localStorage.setItem('agha_pos_github_repo', repoInput.trim());
    } catch {}
  }, [repoInput]);

  const handleCheckGithub = async () => {
    if (!validRepo) {
      setCheckError('Enter your GitHub repository like username/agha-pos (or paste its GitHub URL).');
      return;
    }
    setChecking(true);
    setCheckError(null);
    setReleaseInfo(null);
    setLatestRun(null);
    try {
      const [relRes, runsRes] = await Promise.all([
        fetch(`https://api.github.com/repos/${repoSlug}/releases/latest`, {
          headers: { Accept: 'application/vnd.github+json' },
        }),
        fetch(`https://api.github.com/repos/${repoSlug}/actions/runs?per_page=1`, {
          headers: { Accept: 'application/vnd.github+json' },
        }),
      ]);

      if (runsRes.ok) {
        const runsJson = await runsRes.json();
        const first = runsJson?.workflow_runs?.[0];
        if (first) {
          setLatestRun({
            id: Number(first.id),
            status: String(first.status || ''),
            conclusion: first.conclusion ? String(first.conclusion) : null,
            htmlUrl: String(first.html_url || `https://github.com/${repoSlug}/actions`),
            updatedAt: String(first.updated_at || ''),
          });
        }
      }

      if (relRes.ok) {
        const rel = await relRes.json();
        const assets: GithubReleaseAsset[] = Array.isArray(rel.assets)
          ? rel.assets
              .filter((a: GithubReleaseAsset) => {
                const lower = a.name.toLowerCase();
                return lower.endsWith('.zip') || lower.endsWith('.exe');
              })
              .map((a: GithubReleaseAsset) => ({
                id: Number(a.id),
                name: String(a.name),
                size: Number(a.size || 0),
                download_count: Number(a.download_count || 0),
                browser_download_url: String(a.browser_download_url),
              }))
          : [];
        setReleaseInfo({
          tagName: String(rel.tag_name || 'latest'),
          name: String(rel.name || 'Agha POS Windows .EXE'),
          publishedAt: String(rel.published_at || ''),
          htmlUrl: String(rel.html_url || `https://github.com/${repoSlug}/releases`),
          assets,
        });
      } else if (relRes.status === 404) {
        setCheckError(
          `No .EXE release published yet on "${repoSlug}". Open Actions on GitHub and click "Run workflow" (takes ~2 mins), then click Check .EXE again.`
        );
      } else {
        setCheckError(`GitHub returned HTTP ${relRes.status} for ${repoSlug}. Make sure the repo name is public and spelled correctly.`);
      }
    } catch {
      setCheckError('Could not reach GitHub API. Check your internet connection.');
    } finally {
      setChecking(false);
    }
  };

  const handleDownloadExeBundle = async () => {
    setBusyZip(true);
    try {
      await downloadAghaExeZip(settings);
      setZipMsg(
        'Downloaded "agha-pos-github-exe.zip". Upload its files to your GitHub repo — GitHub Actions automatically builds Agha-POS-Setup.exe & Agha-POS-Portable.exe in the cloud.'
      );
    } finally {
      setBusyZip(false);
    }
  };

  const handleCopyWorkflow = async () => {
    try {
      await navigator.clipboard.writeText(getGithubExeWorkflowYml());
      setCopiedYml(true);
      setTimeout(() => setCopiedYml(false), 1800);
    } catch {}
  };

  const directBothUrl = validRepo
    ? `https://github.com/${repoSlug}/releases/latest/download/Agha-POS-Both-Software.zip`
    : '';
  const directPortableUrl = validRepo
    ? `https://github.com/${repoSlug}/releases/latest/download/Agha-POS-Portable.zip`
    : '';
  const directSetupUrl = validRepo
    ? `https://github.com/${repoSlug}/releases/latest/download/Agha-POS-Setup.zip`
    : '';

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-zinc-800 pb-5">
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
          Direct Windows .EXE via GitHub Cloud
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-slate-600 dark:text-zinc-400">
          No local <span className="font-mono">.bat</span> file or Node.js required on Windows. Push this project to GitHub and download ready-to-run{' '}
          <span className="font-mono text-slate-800 dark:text-zinc-200">Agha-POS-Portable.exe</span> &amp;{' '}
          <span className="font-mono text-slate-800 dark:text-zinc-200">Agha-POS-Setup.exe</span> directly from GitHub Releases.
        </p>
      </div>

      {zipMsg && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{zipMsg}</span>
        </div>
      )}

      {/* Primary Section: Direct .EXE Downloader from GitHub */}
      <section className="surface-elevated border-[#c8172c]/50 dark:border-[#c8172c]/50 p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <img
              src={logoSrc}
              alt="Agha Pizza Logo"
              decoding="async"
              className="h-12 w-12 rounded-xl object-contain bg-white p-1 border border-slate-200 dark:border-zinc-800"
            />
            <div>
              <h2 className="text-lg font-semibold text-slate-900 dark:text-zinc-100">
                Direct .EXE Release Downloader
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                GitHub Actions compiles the full React Agha POS + Real Icon (.ico) + Silent 80mm Printer Bridge
              </p>
            </div>
          </div>

          {validRepo && (
            <a
              href={`https://github.com/${repoSlug}/actions`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary btn-sm"
            >
              <ExternalLink className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Open GitHub Actions</span>
            </a>
          )}
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <GitBranch
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
              strokeWidth={1.75}
            />
            <input
              type="text"
              value={repoInput}
              onChange={(e) => setRepoInput(e.target.value)}
              placeholder="Paste GitHub repo: username/agha-pos or https://github.com/username/agha-pos"
              aria-label="GitHub repository"
              className="input-clean pl-9 font-mono text-xs"
            />
          </div>
          <button
            type="button"
            disabled={checking}
            onClick={handleCheckGithub}
            className="btn-primary btn-md"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${checking ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            <span>{checking ? 'Checking GitHub...' : 'Fetch Direct .EXE Links'}</span>
          </button>
        </div>

        {latestRun && (
          <div className="space-y-2 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-3.5 py-2.5 text-xs">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-slate-700 dark:text-zinc-300">
                {latestRun.conclusion === 'success' ? (
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 shrink-0" strokeWidth={1.75} />
                ) : latestRun.conclusion === 'failure' ? (
                  <XCircle className="h-4 w-4 text-red-600 shrink-0" strokeWidth={1.75} />
                ) : (
                  <RefreshCw className="h-4 w-4 text-amber-600 shrink-0" strokeWidth={1.75} />
                )}
                <span>
                  Latest Windows Cloud Build:{' '}
                  <strong className="font-mono">
                    {latestRun.conclusion || latestRun.status}
                  </strong>
                  {latestRun.updatedAt
                    ? ` · ${new Date(latestRun.updatedAt).toLocaleString()}`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-3">
                <a
                  href={`https://github.com/${repoSlug}/actions`}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-slate-700 dark:text-zinc-300 hover:underline"
                >
                  Actions Artifacts
                </a>
                <a
                  href={latestRun.htmlUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="font-medium text-[#c8172c] hover:underline"
                >
                  View Build Log
                </a>
              </div>
            </div>
            {latestRun.conclusion === 'failure' && (
              <div className="text-[11px] text-amber-800 dark:text-amber-300 border-t border-slate-200/70 dark:border-zinc-800 pt-2">
                Push the latest project files to update <span className="font-mono">.github/workflows/build-windows-exe.yml</span> &amp; <span className="font-mono">electron-builder.json</span> (fixed <span className="font-mono">cache: npm</span> &amp; <span className="font-mono">winCodeSign</span> errors). Also confirm Repo Settings -&gt; Actions -&gt; General -&gt; <strong>Read and write permissions</strong> is enabled.
              </div>
            )}
          </div>
        )}

        {checkError && (
          <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 dark:border-amber-900 bg-amber-50 dark:bg-amber-950/40 px-3.5 py-2.5 text-xs text-amber-900 dark:text-amber-200">
            <XCircle className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>{checkError}</span>
          </div>
        )}

        {releaseInfo && releaseInfo.assets.length > 0 && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {releaseInfo.assets.map((asset) => (
              <a
                key={asset.id}
                href={asset.browser_download_url}
                download={asset.name}
                className="flex items-center justify-between gap-3 rounded-xl border border-emerald-200 dark:border-emerald-900 bg-emerald-50/70 dark:bg-emerald-950/30 p-4 transition-colors hover:bg-emerald-100/70 dark:hover:bg-emerald-950/50"
              >
                <div className="min-w-0">
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    {asset.name}
                  </div>
                  <div className="mt-0.5 font-mono text-xs text-slate-600 dark:text-zinc-400 tabular-nums">
                    {(asset.size / (1024 * 1024)).toFixed(1)} MB · {asset.download_count} downloads
                  </div>
                </div>
                <span className="btn-success btn-sm shrink-0">
                  <CloudDownload className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Download .EXE</span>
                </span>
              </a>
            ))}
          </div>
        )}

        {validRepo && (!releaseInfo || releaseInfo.assets.length === 0) && (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3 pt-1">
            <a
              href={directBothUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-primary btn-md justify-between"
            >
              <span className="truncate font-mono">Agha-POS-Both-Software.zip</span>
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            </a>
            <a
              href={directPortableUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-dark btn-md justify-between"
            >
              <span className="truncate font-mono">Agha-POS-Portable.zip</span>
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            </a>
            <a
              href={directSetupUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-secondary btn-md justify-between"
            >
              <span className="truncate font-mono">Agha-POS-Setup.zip</span>
              <Download className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            </a>
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="surface-card p-6 space-y-4">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
            How Direct GitHub .EXE Works (No .BAT Errors)
          </h2>
          <ol className="space-y-3 text-sm text-slate-600 dark:text-zinc-400">
            <li>
              <strong className="text-slate-900 dark:text-zinc-100">1. Push to GitHub:</strong>{' '}
              Top-right toolbar se <strong>Save / Push to GitHub</strong> karein. Project me{' '}
              <span className="font-mono text-xs">.github/workflows/build-windows-exe.yml</span> aur{' '}
              <span className="font-mono text-xs">electron/</span> already ready hain.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-zinc-100">2. Automatic Windows Cloud Build (~2 min):</strong>{' '}
              GitHub khud Windows server par full React POS + real <span className="font-mono text-xs">icon.ico</span> compile karke{' '}
              <strong>Releases</strong> me <span className="font-mono text-xs">Agha-POS-Portable.exe</span> aur{' '}
              <span className="font-mono text-xs">Agha-POS-Setup.exe</span> upload kar dega.
            </li>
            <li>
              <strong className="text-slate-900 dark:text-zinc-100">3. Direct Download &amp; Run:</strong>{' '}
              Upar apna <span className="font-mono text-xs">username/repo</span> paste karke{' '}
              <strong>Fetch Direct .EXE Links</strong> dabayein, seedha <span className="font-mono text-xs">.exe</span> download karein aur open karein.
            </li>
          </ol>

          <div className="border-t border-slate-100 dark:border-zinc-800 pt-4 space-y-2.5 text-xs text-slate-600 dark:text-zinc-400">
            <div className="flex items-start gap-2">
              <Printer className="mt-0.5 h-3.5 w-3.5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
              <span>Silent 80mm KOT + Customer Receipt thermal printing included (polls every {settings.pollIntervalSec}s).</span>
            </div>
            <div className="flex items-start gap-2">
              <Server className="mt-0.5 h-3.5 w-3.5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
              <span>Runs local printer discovery at <span className="font-mono">127.0.0.1:38471/printers</span>.</span>
            </div>
          </div>
        </section>

        <section className="surface-card p-6 flex flex-col justify-between space-y-4">
          <div className="space-y-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Manual GitHub Upload Pack &amp; Workflow YAML
            </h2>
            <p className="text-sm text-slate-600 dark:text-zinc-400">
              Agar aap direct push nahi kar rahe aur naye GitHub repo me files manually upload karna chahte hain, to ye clean ZIP upload karein (GitHub cloud khud <span className="font-mono text-xs">.exe</span> bana dega).
            </p>
          </div>

          <div className="space-y-2.5">
            <button
              type="button"
              onClick={handleDownloadExeBundle}
              disabled={busyZip}
              className="btn-dark btn-md w-full"
            >
              <FileArchive className="h-4 w-4" strokeWidth={1.75} />
              <span>{busyZip ? 'Packaging GitHub Bundle...' : 'Download GitHub-Ready Bundle (.zip)'}</span>
            </button>

            <button
              type="button"
              onClick={handleCopyWorkflow}
              className="btn-secondary btn-sm w-full"
            >
              {copiedYml ? (
                <>
                  <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                  <span>Copied build-windows-exe.yml</span>
                </>
              ) : (
                <>
                  <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Copy .github/workflows/build-windows-exe.yml</span>
                </>
              )}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
