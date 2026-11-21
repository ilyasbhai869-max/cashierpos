import { useEffect, useState } from 'react';
import { Check, CloudUpload, Copy, Printer, RefreshCw, Smartphone } from 'lucide-react';
import { PrintQueueJob, PrinterBridgeSettings } from '../types/pos';
import { syncPrintersToServerApi } from '../utils/aghaApiClient';

interface PrinterBridgePanelProps {
  settings: PrinterBridgeSettings;
  queue: PrintQueueJob[];
  onUpdateSettings: (patch: Partial<PrinterBridgeSettings>) => void;
  onSimulateMobileOrder: () => void;
  onReprintJob: (job: PrintQueueJob) => void;
}

export function PrinterBridgePanel({
  settings,
  queue,
  onUpdateSettings,
  onSimulateMobileOrder,
  onReprintJob,
}: PrinterBridgePanelProps) {
  const [detectedPrinters, setDetectedPrinters] = useState<{ name: string; isDefault: boolean }[]>([]);
  const [bridgeStatus, setBridgeStatus] = useState<string>(
    typeof window !== 'undefined' && window.aghaDesktop
      ? 'Desktop .EXE Printer Bridge Active (Silent 80mm printing ready).'
      : 'Run Agha POS .EXE on Windows PC for silent auto-printing (web preview syncs to server queue).'
  );
  const [syncBusy, setSyncBusy] = useState(false);
  const [testPrinting, setTestPrinting] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState<'waiter' | 'rider' | null>(null);
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const serverOrigin = (settings.serverUrl || 'https://agha.pizza').replace(/\/+$/, '');
  const waiterIntegrationPrompt = `Build the Agha Pizza Waiter Mobile App (Android APK + Web PWA via Capacitor) connected live to ${serverOrigin}:
1. Staff Login: POST ${serverOrigin}/admin/api/pos-auth.php with { username, password } (Waiter / Manager accounts created from POS Manager Console) -> save bridge_token (X-Printer-Token) and staff id/username.
2. Live Menu, Deals, 40 Tables & Manager Price Updates: GET ${serverOrigin}/admin/api/pos-desktop.php?action=menu (and ?action=tables) with header X-Printer-Token to load all categories (including "Deals"), items, sizes, updated prices, uploaded pictures, and all 40 Dine-In Tables (Table 1 to Table 40 with live Free / Occupied status). Cache menu + images offline and refresh on Pull-to-Refresh or "Refresh Menu".
3. Submit Dine-in (40 Tables: Table 1-40) / Takeaway Order & Silent Print on PC 80mm Printer:
   - Show a fast visual 40-Table Grid (Table 1 to Table 40) so waiters tap a table, add items/deals/notes, and submit via POST ${serverOrigin}/admin/api/pos-desktop.php (header X-Printer-Token) with { action: "create_order", service_type: "DINE_IN", table_number, waiter_id, customer_name, notes, auto_print: true, items: [{ product_id, name, size_name, qty, unit_price, note }] }.
   - Optional Reprint Button: POST ${serverOrigin}/admin/api/printer-queue.php (header X-Printer-Token) with { action: "waiter_enqueue", order_id, kind: "kot", waiter_id } (supports "kot", "receipt", or "both").
   - Live Print Status: GET ${serverOrigin}/admin/api/printer-queue.php?action=job_status&queue_id=ID -> shows queued / printing / printed.
4. Offline Queue + Total Waiter Orders View: Save pending orders offline in localStorage and auto-sync when Wi-Fi reconnects; show waiter's shift orders & totals with Asia/Karachi PKT time.
5. Android APK Export: Configure Capacitor (@capacitor/android, appId "com.aghapizza.waiter", appName "Agha Waiter") + GitHub Actions workflow (.github/workflows/build-android-apk.yml) using Java 17 + Gradle assembleDebug to output direct downloadable Agha-Waiter.apk.`;

  const riderAppPrompt = `Build the Agha Pizza Rider Delivery App (Android APK + Mobile PWA via Capacitor) connected live to ${serverOrigin}:
1. Rider Login: POST ${serverOrigin}/admin/api/pos-auth.php with { username, password } (Rider account created in Manager Console) -> save user.rider_id, user.id, and bridge_token (X-Printer-Token).
2. Assigned Deliveries Queue: GET ${serverOrigin}/admin/api/pos-desktop.php?action=rider_orders&rider_id=RIDER_ID with header X-Printer-Token (auto-poll every 10s + pull-to-refresh). Show customer name, clickable tel: phone button, delivery address, items, and COD Cash Due (Rs.).
3. Delivery Status & COD Cash Collection: POST ${serverOrigin}/admin/api/pos-desktop.php (header X-Printer-Token) with:
   - Start Delivery: { action: "rider_update_status", order_id, status: "Out for Delivery", rider_status: "Out for Delivery" }
   - Complete + Mark Cash Collected: { action: "rider_update_status", order_id, status: "Delivered", rider_status: "Delivered", collected_cash: true }
4. Live Rider GPS Tracking (when Out for Delivery): Watch navigator.geolocation and POST every 12s to ${serverOrigin}/admin/api/pos-desktop.php with { action: "rider_location", rider_id, order_id, latitude, longitude }.
5. Shift Summary: Show Rider's Delivered Count + Total Cash Collected today in Asia/Karachi PKT time, plus offline status cache.
6. Android APK Export: Configure Capacitor (@capacitor/android, appId "com.aghapizza.rider", appName "Agha Rider") + GitHub Actions workflow (.github/workflows/build-android-apk.yml) using Java 17 + Gradle assembleDebug to build direct downloadable Agha-Rider.apk.`;

  const handleCopyPrompt = async (type: 'waiter' | 'rider') => {
    try {
      await navigator.clipboard.writeText(
        type === 'waiter' ? waiterIntegrationPrompt : riderAppPrompt
      );
      setCopiedPrompt(type);
      setTimeout(() => setCopiedPrompt(null), 2500);
    } catch {
      setCopiedPrompt(null);
    }
  };

  const handleCheckLocalPrinters = async () => {
    setBridgeStatus('Checking Windows printers...');
    try {
      if (window.aghaDesktop?.getPrinters) {
        const list = await window.aghaDesktop.getPrinters();
        setDetectedPrinters(
          list.map((p) => ({ name: p.name, isDefault: Boolean(p.isDefault) }))
        );
        setBridgeStatus(`Connected (.EXE)! Found ${list.length} Windows printer(s).`);
        return;
      }
      const res = await fetch('http://127.0.0.1:38471/printers', {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) throw new Error('Bridge offline');
      const data = await res.json();
      if (Array.isArray(data.printers)) {
        setDetectedPrinters(data.printers);
        setBridgeStatus(`Connected! Found ${data.printers.length} printer(s) on this Windows PC.`);
      }
    } catch {
      setBridgeStatus(
        'Local PC printer helper not detected in browser. Open Agha-POS-Portable.exe on your Windows PC to auto-print silently.'
      );
    }
  };

  useEffect(() => {
    if (window.aghaDesktop?.getPrinters) {
      void handleCheckLocalPrinters();
    }
  }, []);

  const handleTestWindowsPrint = async () => {
    setTestPrinting(true);
    setSyncMessage(null);
    try {
      if (window.aghaDesktop?.printTicket) {
        const res = await window.aghaDesktop.printTicket({
          kind: 'receipt',
          printer_name: settings.cashierPrinterName || undefined,
          paper_width_mm: settings.paperWidthMm,
          lines: [
            { text: settings.restaurantName, bold: true, size: 13 },
            { text: 'PRINTER TEST · 80MM THERMAL', bold: true, size: 11 },
            { text: '--------------------------------' },
            { text: `Printer: ${settings.cashierPrinterName || 'Windows Default'}` },
            { text: 'Online Web + App Auto-Print: READY', bold: true },
            { text: '--------------------------------' },
          ],
        });
        setSyncMessage({
          ok: res.ok,
          text: res.ok
            ? `Test slip sent silently to ${settings.cashierPrinterName || 'default Windows printer'}!`
            : `Print failed: ${res.error || 'Check Windows printer status'}`,
        });
      } else {
        window.print();
        setSyncMessage({
          ok: true,
          text: 'Opened browser print dialog (inside Windows .EXE this prints silently without popup).',
        });
      }
    } finally {
      setTestPrinting(false);
    }
  };

  const handleSyncPrintersToServer = async () => {
    setSyncBusy(true);
    setSyncMessage(null);
    try {
      if (window.aghaDesktop?.saveConfig) {
        await window.aghaDesktop.saveConfig({
          serverUrl: settings.serverUrl,
          bridgeToken: settings.bridgeToken,
          kitchenPrinterName: settings.kitchenPrinterName,
          cashierPrinterName: settings.cashierPrinterName,
          autoPrintEnabled: settings.autoPrintEnabled,
        });
      }
      const res = await syncPrintersToServerApi(
        settings.serverUrl,
        settings.bridgeToken,
        settings.kitchenPrinterName,
        settings.cashierPrinterName,
        settings.autoPrintEnabled
      );
      if (res.ok) {
        setSyncMessage({
          ok: true,
          text:
            res.message ||
            'Saved to agha.pizza! Website, Mobile App, and Desktop POS now all print to this PC printer.',
        });
      } else {
        setSyncMessage({
          ok: false,
          text: res.error || 'Could not save printer settings to agha.pizza.',
        });
      }
    } catch {
      setSyncMessage({
        ok: false,
        text: 'Network error reaching agha.pizza/admin/api/printer-sync.php. Upload the updated PHP API file first.',
      });
    } finally {
      setSyncBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            PC Printer Hub (Waiter App + Web + POS)
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Connect your Windows printer once here and sync to <span className="font-mono text-xs">agha.pizza</span>. Waiter Mobile App, Website, and Desktop POS all auto-print silently on this PC printer.
          </p>
        </div>

        <button
          type="button"
          onClick={onSimulateMobileOrder}
          className="btn-primary btn-md"
        >
          <Smartphone className="h-[15px] w-[15px]" strokeWidth={1.75} />
          <span>Test Waiter / Mobile Print</span>
        </button>
      </div>

      {syncMessage && (
        <div
          className={`rounded-xl border px-4 py-3 text-sm ${
            syncMessage.ok
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
          }`}
        >
          {syncMessage.text}
        </div>
      )}

      <section className="surface-card p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
            Unified Printer Configuration
          </h2>
          <button
            type="button"
            onClick={() =>
              onUpdateSettings({ autoPrintEnabled: !settings.autoPrintEnabled })
            }
            className={settings.autoPrintEnabled ? 'btn-success btn-sm' : 'btn-secondary btn-sm'}
          >
            {settings.autoPrintEnabled ? 'Auto-Print Active' : 'Auto-Print Paused'}
          </button>
        </div>

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              PHP Server Domain
            </label>
            <input
              type="url"
              value={settings.serverUrl}
              onChange={(e) => onUpdateSettings({ serverUrl: e.target.value })}
              placeholder="https://agha.pizza"
              className="input-clean font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              Bridge Key (X-Printer-Token)
            </label>
            <input
              type="text"
              value={settings.bridgeToken}
              onChange={(e) => onUpdateSettings({ bridgeToken: e.target.value })}
              placeholder="Auto-filled on login or paste from admin settings"
              className="input-clean font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              Kitchen KOT Printer (Shared Windows Name)
            </label>
            <input
              type="text"
              value={settings.kitchenPrinterName}
              onChange={(e) => onUpdateSettings({ kitchenPrinterName: e.target.value })}
              className="input-clean font-mono text-xs"
            />
          </div>
          <div>
            <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
              Cashier Bill Printer (Shared Windows Name)
            </label>
            <input
              type="text"
              value={settings.cashierPrinterName}
              onChange={(e) => onUpdateSettings({ cashierPrinterName: e.target.value })}
              className="input-clean font-mono text-xs"
            />
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-100 dark:border-zinc-800 pt-4">
          <div className="text-xs text-slate-500 dark:text-zinc-400">{bridgeStatus}</div>
          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={handleCheckLocalPrinters}
              className="btn-secondary btn-md"
            >
              <RefreshCw className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Detect PC Printers</span>
            </button>
            <button
              type="button"
              disabled={testPrinting}
              onClick={handleTestWindowsPrint}
              className="btn-secondary btn-md"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{testPrinting ? 'Printing...' : 'Test Print'}</span>
            </button>
            <button
              type="button"
              disabled={syncBusy}
              onClick={handleSyncPrintersToServer}
              className="btn-primary btn-md"
            >
              <CloudUpload className="h-4 w-4" strokeWidth={1.75} />
              <span>
                {syncBusy
                  ? 'Syncing to agha.pizza...'
                  : 'Save & Sync Printer to agha.pizza'}
              </span>
            </button>
          </div>
        </div>

        {detectedPrinters.length > 0 && (
          <div className="space-y-2 border-t border-slate-100 dark:border-zinc-800 pt-3">
            <div className="text-xs font-medium text-slate-600 dark:text-zinc-400">
              Click a detected Windows printer to assign it to both Kitchen &amp; Cashier:
            </div>
            <div className="flex flex-wrap gap-2">
              {detectedPrinters.map((p) => (
                <button
                  key={p.name}
                  type="button"
                  onClick={() =>
                    onUpdateSettings({
                      cashierPrinterName: p.name,
                      kitchenPrinterName: p.name,
                    })
                  }
                  className="btn-secondary btn-sm font-mono"
                >
                  <Check className="h-3 w-3 text-emerald-600" strokeWidth={1.75} />
                  <span>{p.name}</span>
                </button>
              ))}
            </div>
          </div>
        )}
      </section>

      <section className="surface-card p-6">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
            Unified Auto-Print Queue Log
          </h2>
          <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {queue.length} jobs
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Target Printer</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {queue.map((job) => (
                <tr
                  key={job.id}
                  className="border-b border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold">{job.orderNumber}</td>
                  <td className="py-2.5 pr-3 uppercase font-mono">{job.kind}</td>
                  <td className="py-2.5 pr-3">{job.source.replace('_', ' ')}</td>
                  <td className="py-2.5 pr-3 font-mono">{job.printerName}</td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`font-semibold ${
                        job.status === 'printed'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {job.status}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <button
                      type="button"
                      onClick={() => onReprintJob(job)}
                      className="btn-secondary btn-sm"
                    >
                      Reprint
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Waiter &amp; Rider Mobile App Prompts (Android APK + Live Sync)
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              Copy these ready prompts to build the Waiter APK (with Deals/Price sync + PC auto-print) and Rider Delivery APK (with GPS + COD collection).
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => void handleCopyPrompt('waiter')}
              className="btn-success btn-md"
            >
              {copiedPrompt === 'waiter' ? (
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{copiedPrompt === 'waiter' ? 'Copied Waiter APK Prompt' : 'Copy Waiter App + APK Prompt'}</span>
            </button>
            <button
              type="button"
              onClick={() => void handleCopyPrompt('rider')}
              className="btn-dark btn-md"
            >
              {copiedPrompt === 'rider' ? (
                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              ) : (
                <Copy className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{copiedPrompt === 'rider' ? 'Copied Rider APK Prompt' : 'Copy Rider App + APK Prompt'}</span>
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 gap-3 md:grid-cols-3 text-xs">
          <div className="surface-subtle p-3.5 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-zinc-100">
              1. Waiter Order &amp; Deals Sync
            </div>
            <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
              Waiter APK loads Deals, updated prices, and uploaded pictures from <span className="font-mono">pos-desktop.php?action=menu</span> and submits table KOTs straight to this PC printer.
            </p>
          </div>
          <div className="surface-subtle p-3.5 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-zinc-100">
              2. Rider Delivery &amp; Cash App
            </div>
            <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
              Rider logs in using credentials created in <strong>Manager Console</strong>, views assigned deliveries, sends GPS via <span className="font-mono">rider_location</span>, and marks COD cash collected.
            </p>
          </div>
          <div className="surface-subtle p-3.5 space-y-1">
            <div className="font-semibold text-slate-900 dark:text-zinc-100">
              3. Silent PC .EXE Print
            </div>
            <p className="text-slate-600 dark:text-zinc-400 leading-relaxed">
              Agha POS <span className="font-mono">.EXE</span> polls every 2 seconds, claims queued jobs, prints silently on the 80mm USB/LAN printer, and marks status <span className="font-mono">printed</span>.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
