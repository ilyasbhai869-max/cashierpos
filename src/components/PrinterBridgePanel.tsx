import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChefHat,
  CloudUpload,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Smartphone,
  Trash2,
  X,
} from 'lucide-react';
import { PosOrder, PrintQueueJob, PrinterBridgeSettings } from '../types/pos';
import { clearPendingPrintQueueApi, syncPrintersToServerApi } from '../utils/aghaApiClient';
import { buildThermalTicketHtml } from '../utils/thermalPrintHtml';
import { formatKarachiBillStamp } from '../utils/karachiTime';

interface PrinterBridgePanelProps {
  settings: PrinterBridgeSettings;
  queue: PrintQueueJob[];
  onUpdateSettings: (patch: Partial<PrinterBridgeSettings>) => void;
  onSimulateMobileOrder: () => void;
  onReprintJob: (job: PrintQueueJob) => void;
  onClearPendingQueue?: () => void;
}

const LOCAL_PRINTER_ROUTES_KEY = 'agha_pos_printer_routes_v1';

interface LocalPrinterRoutes {
  kitchenPrinters: string[];
  receiptPrinters: string[];
}

function readLocalPrinterRoutes(fallback: PrinterBridgeSettings): LocalPrinterRoutes {
  try {
    const raw = localStorage.getItem(LOCAL_PRINTER_ROUTES_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<LocalPrinterRoutes>;
      return {
        kitchenPrinters: Array.isArray(parsed.kitchenPrinters)
          ? parsed.kitchenPrinters.filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
          : [],
        receiptPrinters: Array.isArray(parsed.receiptPrinters)
          ? parsed.receiptPrinters.filter((s): s is string => typeof s === 'string' && Boolean(s.trim()))
          : [],
      };
    }
  } catch {
    // fallback below
  }
  const cleanName = (n?: string) => {
    const t = (n || '').trim();
    if (!t || t === 'XP-80C Kitchen' || t === 'XP-80C Counter') return '';
    return t;
  };
  const k = fallback.kitchenPrinters?.length
    ? fallback.kitchenPrinters
    : cleanName(fallback.kitchenPrinterName)
    ? [cleanName(fallback.kitchenPrinterName)]
    : [];
  const r = fallback.receiptPrinters?.length
    ? fallback.receiptPrinters
    : cleanName(fallback.cashierPrinterName)
    ? [cleanName(fallback.cashierPrinterName)]
    : [];
  return { kitchenPrinters: k, receiptPrinters: r };
}

function persistLocalPrinterRoutes(routes: LocalPrinterRoutes) {
  try {
    localStorage.setItem(LOCAL_PRINTER_ROUTES_KEY, JSON.stringify(routes));
  } catch {
    // ignore storage quota errors
  }
}

export function PrinterBridgePanel({
  settings,
  queue,
  onUpdateSettings,
  onSimulateMobileOrder,
  onReprintJob,
  onClearPendingQueue,
}: PrinterBridgePanelProps) {
  const [activePrinters, setActivePrinters] = useState<{ name: string; isDefault: boolean }[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<string>(
    typeof window !== 'undefined' && window.aghaDesktop
      ? 'Desktop .EXE Active · Scanning active Windows printers...'
      : 'Local printer routing saved in browser storage (run Agha POS .EXE on Windows to list active USB/LAN printers).'
  );
  const [routes, setRoutes] = useState<LocalPrinterRoutes>(() => readLocalPrinterRoutes(settings));
  const [manualKitchenName, setManualKitchenName] = useState('');
  const [manualReceiptName, setManualReceiptName] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [clearingQueue, setClearingQueue] = useState(false);
  const [testPrintingKind, setTestPrintingKind] = useState<'kot' | 'receipt' | null>(null);
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  const commitRoutes = (next: LocalPrinterRoutes) => {
    const deduped: LocalPrinterRoutes = {
      kitchenPrinters: Array.from(new Set(next.kitchenPrinters.map((s) => s.trim()).filter(Boolean))),
      receiptPrinters: Array.from(new Set(next.receiptPrinters.map((s) => s.trim()).filter(Boolean))),
    };
    setRoutes(deduped);
    persistLocalPrinterRoutes(deduped);
    onUpdateSettings({
      kitchenPrinters: deduped.kitchenPrinters,
      receiptPrinters: deduped.receiptPrinters,
      kitchenPrinterName: deduped.kitchenPrinters[0] || '',
      cashierPrinterName: deduped.receiptPrinters[0] || '',
    });
    if (window.aghaDesktop?.saveConfig) {
      void window.aghaDesktop.saveConfig({
        kitchenPrinters: deduped.kitchenPrinters,
        receiptPrinters: deduped.receiptPrinters,
        kitchenPrinterName: deduped.kitchenPrinters[0] || '',
        cashierPrinterName: deduped.receiptPrinters[0] || '',
      });
    }
  };

  // Show ONLY active detected Windows printers (plus any already-selected local active printer name)
  const activePrinterNames = useMemo(() => {
    const seen = new Set<string>();
    const list: { name: string; isDefault: boolean }[] = [];
    for (const p of activePrinters) {
      if (p.name && !seen.has(p.name)) {
        seen.add(p.name);
        list.push(p);
      }
    }
    for (const saved of [...routes.kitchenPrinters, ...routes.receiptPrinters]) {
      if (saved && !seen.has(saved)) {
        seen.add(saved);
        list.push({ name: saved, isDefault: false });
      }
    }
    return list;
  }, [activePrinters, routes.kitchenPrinters, routes.receiptPrinters]);

  const handleScanActivePrinters = async () => {
    setDetecting(true);
    setBridgeStatus('Checking active Windows printers...');
    try {
      if (window.aghaDesktop?.getPrinters) {
        const list = await window.aghaDesktop.getPrinters();
        const mapped = list.map((p) => ({
          name: p.name,
          isDefault: Boolean(p.isDefault),
        }));
        setActivePrinters(mapped);
        setBridgeStatus(
          mapped.length > 0
            ? `${mapped.length} active printer(s) detected on this PC.`
            : 'No active physical printers detected. Turn on your USB/LAN printer and click Detect Active Printers.'
        );
        return;
      }
      const res = await fetch('http://127.0.0.1:38471/printers', {
        signal: AbortSignal.timeout(2500),
      });
      if (!res.ok) throw new Error('Bridge offline');
      const data = await res.json();
      if (Array.isArray(data.printers)) {
        setActivePrinters(data.printers);
        setBridgeStatus(`${data.printers.length} active printer(s) detected on this PC.`);
      }
    } catch {
      setBridgeStatus(
        'Open Agha POS .EXE on Windows to auto-detect active USB/LAN printers, or add your exact active Windows printer name below.'
      );
    } finally {
      setDetecting(false);
    }
  };

  useEffect(() => {
    void handleScanActivePrinters();
  }, []);

  const toggleRolePrinter = (role: 'kot' | 'receipt', printerName: string) => {
    const key = role === 'kot' ? 'kitchenPrinters' : 'receiptPrinters';
    const current = routes[key];
    const exists = current.includes(printerName);
    const updated = exists
      ? current.filter((n) => n !== printerName)
      : [...current, printerName];
    commitRoutes({ ...routes, [key]: updated });
  };

  const addRolePrinter = (role: 'kot' | 'receipt', printerName: string) => {
    const clean = printerName.trim();
    if (!clean) return;
    const key = role === 'kot' ? 'kitchenPrinters' : 'receiptPrinters';
    if (!routes[key].includes(clean)) {
      commitRoutes({ ...routes, [key]: [...routes[key], clean] });
    }
  };

  const handleTestWindowsPrint = async (kind: 'kot' | 'receipt') => {
    setTestPrintingKind(kind);
    setSyncMessage(null);
    const targets = kind === 'kot' ? routes.kitchenPrinters : routes.receiptPrinters;

    const sampleOrder: PosOrder = {
      id: 0,
      orderNumber: '30319',
      serviceType: 'DINE_IN',
      source: 'POS',
      status: 'Confirmed',
      paymentStatus: 'Paid',
      paymentMethod: 'Cash',
      tableNumber: '10',
      customerName: 'WALK-IN',
      customerPhone: '',
      waiterName: 'Waiter',
      riderId: null,
      riderName: null,
      riderStatus: null,
      items: [
        {
          name: 'CHICKEN LASAGNAE',
          category: 'PASTA',
          qty: 1,
          unitPrice: 599,
          lineTotal: 599,
        },
        {
          name: 'MINERAL WATER',
          category: 'BEVERAGES',
          sizeName: 'SMALL',
          qty: 2,
          unitPrice: 70,
          lineTotal: 140,
        },
      ],
      subtotal: 739,
      discount: 0,
      deliveryCharge: 0,
      grandTotal: 739,
      kotSent: true,
      kotPrintCount: 1,
      receiptPrintCount: 1,
      createdAt: formatKarachiBillStamp(),
    };

    try {
      if (window.aghaDesktop?.printTicket) {
        const html = buildThermalTicketHtml(sampleOrder, kind, settings, {
          cashierName: 'CASHIER',
          logoDataUrl: '__AGHA_LOGO__',
          paperWidthMm: settings.paperWidthMm,
        });
        const listToPrint = targets.length > 0 ? targets : [''];
        const failed: string[] = [];
        for (const pName of listToPrint) {
          const res = await window.aghaDesktop.printTicket({
            kind,
            printer_name: pName || undefined,
            paper_width_mm: settings.paperWidthMm,
            lines: [
              { text: settings.restaurantName, bold: true, size: 13 },
              { text: `TEST ${kind.toUpperCase()} · ${settings.paperWidthMm}MM`, bold: true, size: 11 },
            ],
            html,
          });
          if (!res.ok) failed.push(`${pName || 'Default'}: ${res.error || 'failed'}`);
        }
        setSyncMessage({
          ok: failed.length === 0,
          text:
            failed.length === 0
              ? `Test ${kind.toUpperCase()} sent silently to: ${targets.length ? targets.join(', ') : 'Windows Default'}`
              : `Print error (${failed.join(' | ')})`,
        });
      } else {
        window.print();
        setSyncMessage({
          ok: true,
          text: `Browser print opened for ${kind.toUpperCase()} (in Windows .EXE this prints silently on: ${targets.length ? targets.join(', ') : 'Default'}).`,
        });
      }
    } finally {
      setTestPrintingKind(null);
    }
  };

  const handleSyncPrintersToServer = async () => {
    setSyncBusy(true);
    setSyncMessage(null);
    const primaryKitchen = routes.kitchenPrinters[0] || '';
    const primaryReceipt = routes.receiptPrinters[0] || '';
    try {
      if (window.aghaDesktop?.saveConfig) {
        await window.aghaDesktop.saveConfig({
          serverUrl: settings.serverUrl,
          bridgeToken: settings.bridgeToken,
          kitchenPrinters: routes.kitchenPrinters,
          receiptPrinters: routes.receiptPrinters,
          kitchenPrinterName: primaryKitchen,
          cashierPrinterName: primaryReceipt,
          paperWidthMm: settings.paperWidthMm,
          autoPrintEnabled: settings.autoPrintEnabled,
        });
      }
      const res = await syncPrintersToServerApi(
        settings.serverUrl,
        settings.bridgeToken,
        primaryKitchen,
        primaryReceipt,
        settings.autoPrintEnabled,
        settings.paperWidthMm
      );
      if (res.ok) {
        setSyncMessage({
          ok: true,
          text: `Synced! Active KOT: ${routes.kitchenPrinters.join(', ') || 'None'} | Active Bill: ${routes.receiptPrinters.join(', ') || 'None'}.`,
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
        text: 'Local printer selection saved! Could not reach agha.pizza/admin/api/printer-sync.php right now.',
      });
    } finally {
      setSyncBusy(false);
    }
  };

  const handleClearPendingQueue = async () => {
    setClearingQueue(true);
    setSyncMessage(null);
    try {
      onClearPendingQueue?.();
      if (settings.serverUrl && settings.bridgeToken) {
        const res = await clearPendingPrintQueueApi(settings.serverUrl, settings.bridgeToken);
        if (res.ok) {
          setSyncMessage({
            ok: true,
            text: `Pending print queue cleared (${res.cleared ?? 0} job(s)) and order cursor locked to Order #${res.cursorOrderId ?? 0}. Only brand-new orders will auto-print.`,
          });
        } else {
          setSyncMessage({
            ok: false,
            text: `Cleared locally, but server returned: ${res.error || 'Upload updated printer-queue.php'}`,
          });
        }
      } else {
        setSyncMessage({ ok: true, text: 'Cleared pending local print jobs.' });
      }
    } finally {
      setClearingQueue(false);
    }
  };

  const availableForKot = activePrinterNames.filter(
    (p) => !routes.kitchenPrinters.includes(p.name)
  );
  const availableForReceipt = activePrinterNames.filter(
    (p) => !routes.receiptPrinters.includes(p.name)
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            PC Printers (Local KOT &amp; Bill Routing)
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Manage one or multiple active printers locally for <strong>Kitchen KOT</strong> and <strong>Customer Bill / Receipt</strong>. Saved automatically on this PC.
          </p>
        </div>

        <button
          type="button"
          onClick={onSimulateMobileOrder}
          className="btn-primary btn-md"
        >
          <Smartphone className="h-[15px] w-[15px]" strokeWidth={1.75} />
          <span>Test Online Order Print</span>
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
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Active Printers on This PC
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              {bridgeStatus}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <select
              aria-label="Paper Width"
              value={settings.paperWidthMm}
              onChange={(e) =>
                onUpdateSettings({ paperWidthMm: Number(e.target.value) === 58 ? 58 : 80 })
              }
              className="input-clean w-auto py-1.5 text-xs font-mono"
            >
              <option value={80}>80mm Paper</option>
              <option value={58}>58mm Paper</option>
            </select>
            <button
              type="button"
              disabled={detecting}
              onClick={handleScanActivePrinters}
              className="btn-secondary btn-sm"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 ${detecting ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              <span>{detecting ? 'Scanning...' : 'Detect Active Printers'}</span>
            </button>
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
        </div>

        {/* Two Independent Multi-Select Printer Cards: Kitchen KOT & Customer Bill */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {/* 1. KITCHEN KOT PRINTERS */}
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-amber-600 text-white">
                  <ChefHat className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Kitchen KOT Printer(s)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Only active KOT printers selected below
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testPrintingKind !== null}
                onClick={() => void handleTestWindowsPrint('kot')}
                className="btn-secondary btn-sm"
              >
                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{testPrintingKind === 'kot' ? 'Printing...' : 'Test KOT'}</span>
              </button>
            </div>

            {/* Active Selected KOT Printer Names */}
            <div className="min-h-[38px] rounded-lg border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 flex flex-wrap items-center gap-1.5">
              {routes.kitchenPrinters.length === 0 ? (
                <span className="px-1 text-xs text-slate-400 dark:text-zinc-500">
                  No active KOT printer selected
                </span>
              ) : (
                routes.kitchenPrinters.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-md border border-emerald-300 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-2 py-1 font-mono text-xs font-semibold text-emerald-900 dark:text-emerald-200"
                  >
                    <Check className="h-3 w-3 text-emerald-600 shrink-0" strokeWidth={2.2} />
                    <span>{name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${name} from KOT printers`}
                      onClick={() => toggleRolePrinter('kot', name)}
                      className="text-emerald-700 hover:text-red-600 dark:text-emerald-300 cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </span>
                ))
              )}
            </div>

            {/* Dropdown of ONLY Active Unassigned Printers */}
            {availableForKot.length > 0 && (
              <select
                aria-label="Add active KOT printer"
                value=""
                onChange={(e) => {
                  if (e.target.value) addRolePrinter('kot', e.target.value);
                }}
                className="input-clean font-mono text-xs"
              >
                <option value="">+ Select Active KOT Printer...</option>
                {availableForKot.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {/* Multi-select checkboxes for detected active printers */}
            {activePrinterNames.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {activePrinterNames.map((p) => {
                  const checked = routes.kitchenPrinters.includes(p.name);
                  return (
                    <label
                      key={p.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs cursor-pointer hover:border-slate-300 dark:hover:border-zinc-700"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRolePrinter('kot', p.name)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-emerald-600"
                        />
                        <span className="font-mono font-medium text-slate-800 dark:text-zinc-200 truncate">
                          {p.name}
                        </span>
                      </span>
                      {checked && (
                        <span className="text-[10px] font-semibold text-emerald-700 dark:text-emerald-400 shrink-0">
                          Active
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {/* Manual add active Windows printer name */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualKitchenName.trim()) return;
                addRolePrinter('kot', manualKitchenName);
                setManualKitchenName('');
              }}
              className="flex items-center gap-1.5 pt-1"
            >
              <input
                type="text"
                value={manualKitchenName}
                onChange={(e) => setManualKitchenName(e.target.value)}
                placeholder="Type exact active KOT printer name..."
                className="input-clean font-mono text-xs py-1.5"
              />
              <button type="submit" className="btn-secondary btn-sm shrink-0">
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Add</span>
              </button>
            </form>
          </div>

          {/* 2. CUSTOMER BILL / RECEIPT PRINTERS */}
          <div className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-4 space-y-3.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#c8172c] text-white">
                  <Receipt className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Customer Bill / Receipt Printer(s)
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    Only active Bill printers selected below
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={testPrintingKind !== null}
                onClick={() => void handleTestWindowsPrint('receipt')}
                className="btn-secondary btn-sm"
              >
                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>{testPrintingKind === 'receipt' ? 'Printing...' : 'Test Bill'}</span>
              </button>
            </div>

            {/* Active Selected Bill Printer Names */}
            <div className="min-h-[38px] rounded-lg border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-2 flex flex-wrap items-center gap-1.5">
              {routes.receiptPrinters.length === 0 ? (
                <span className="px-1 text-xs text-slate-400 dark:text-zinc-500">
                  No active Bill printer selected
                </span>
              ) : (
                routes.receiptPrinters.map((name) => (
                  <span
                    key={name}
                    className="inline-flex items-center gap-1.5 rounded-md border border-red-200 dark:border-red-900 bg-red-50 dark:bg-red-950/50 px-2 py-1 font-mono text-xs font-semibold text-[#b31225] dark:text-red-300"
                  >
                    <Check className="h-3 w-3 text-[#c8172c] shrink-0" strokeWidth={2.2} />
                    <span>{name}</span>
                    <button
                      type="button"
                      aria-label={`Remove ${name} from Bill printers`}
                      onClick={() => toggleRolePrinter('receipt', name)}
                      className="text-red-700 hover:text-red-900 dark:text-red-300 cursor-pointer"
                    >
                      <X className="h-3 w-3" strokeWidth={2} />
                    </button>
                  </span>
                ))
              )}
            </div>

            {/* Dropdown of ONLY Active Unassigned Printers */}
            {availableForReceipt.length > 0 && (
              <select
                aria-label="Add active Bill printer"
                value=""
                onChange={(e) => {
                  if (e.target.value) addRolePrinter('receipt', e.target.value);
                }}
                className="input-clean font-mono text-xs"
              >
                <option value="">+ Select Active Bill Printer...</option>
                {availableForReceipt.map((p) => (
                  <option key={p.name} value={p.name}>
                    {p.name}
                  </option>
                ))}
              </select>
            )}

            {/* Multi-select checkboxes for detected active printers */}
            {activePrinterNames.length > 0 && (
              <div className="space-y-1.5 pt-1">
                {activePrinterNames.map((p) => {
                  const checked = routes.receiptPrinters.includes(p.name);
                  return (
                    <label
                      key={p.name}
                      className="flex items-center justify-between gap-2 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-900 px-3 py-1.5 text-xs cursor-pointer hover:border-slate-300 dark:hover:border-zinc-700"
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleRolePrinter('receipt', p.name)}
                          className="h-3.5 w-3.5 rounded border-slate-300 text-[#c8172c]"
                        />
                        <span className="font-mono font-medium text-slate-800 dark:text-zinc-200 truncate">
                          {p.name}
                        </span>
                      </span>
                      {checked && (
                        <span className="text-[10px] font-semibold text-[#c8172c] dark:text-red-400 shrink-0">
                          Active
                        </span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}

            {/* Manual add active Windows printer name */}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!manualReceiptName.trim()) return;
                addRolePrinter('receipt', manualReceiptName);
                setManualReceiptName('');
              }}
              className="flex items-center gap-1.5 pt-1"
            >
              <input
                type="text"
                value={manualReceiptName}
                onChange={(e) => setManualReceiptName(e.target.value)}
                placeholder="Type exact active Bill printer name..."
                className="input-clean font-mono text-xs py-1.5"
              />
              <button type="submit" className="btn-secondary btn-sm shrink-0">
                <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Add</span>
              </button>
            </form>
          </div>
        </div>

        {/* Server Connection Fields */}
        <div className="grid grid-cols-1 gap-4 border-t border-slate-100 dark:border-zinc-800 pt-4 sm:grid-cols-2">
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
        </div>

        {/* Save & Sync Button */}
        <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-slate-100 dark:border-zinc-800 pt-4">
          <button
            type="button"
            disabled={syncBusy}
            onClick={handleSyncPrintersToServer}
            className="btn-primary btn-md"
          >
            <CloudUpload className="h-4 w-4" strokeWidth={1.75} />
            <span>
              {syncBusy
                ? 'Syncing Active Printers...'
                : 'Sync Primary KOT & Bill Printers to agha.pizza'}
            </span>
          </button>
        </div>
      </section>

      <section className="surface-card p-6">
        <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Auto-Print Queue Log
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Monotonic cursor active — each new order prints once with zero auto-requeue loops.
            </p>
          </div>
          <div className="flex items-center gap-2.5">
            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
              {queue.length} jobs
            </span>
            <button
              type="button"
              disabled={clearingQueue}
              onClick={() => void handleClearPendingQueue()}
              className="btn-secondary btn-sm"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{clearingQueue ? 'Clearing...' : 'Clear Pending Queue'}</span>
            </button>
          </div>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                <th className="py-2 pr-3">Order</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Active Printer</th>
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
                          : job.status === 'failed'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {job.status}
                    </span>
                    {job.error && (
                      <div className="text-[10px] text-slate-500 dark:text-zinc-400 max-w-[200px] truncate">
                        {job.error}
                      </div>
                    )}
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
              {queue.length === 0 && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                    No print jobs in queue yet.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
