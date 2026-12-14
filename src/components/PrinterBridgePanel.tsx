import { useEffect, useMemo, useState } from 'react';
import {
  Bell,
  Check,
  ChefHat,
  CloudUpload,
  Eye,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Smartphone,
  Trash2,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DesktopPollerStatus,
  PosOrder,
  PrintQueueJob,
  PrinterBridgeSettings,
} from '../types/pos';
import {
  clearAllPrintQueueApi,
  clearPendingPrintQueueApi,
  deletePrintJobApi,
  retryPendingPrintJobsApi,
  retryPrintJobApi,
  syncPrintersToServerApi,
} from '../utils/aghaApiClient';
import { buildThermalTicketHtml } from '../utils/thermalPrintHtml';
import { formatKarachiBillStamp, formatKarachiOrderTime } from '../utils/karachiTime';
import { ThermalBillCard } from './ThermalBillCard';

interface PrinterBridgePanelProps {
  settings: PrinterBridgeSettings;
  queue: PrintQueueJob[];
  orders?: PosOrder[];
  pollerStatus?: DesktopPollerStatus | null;
  onUpdateSettings: (patch: Partial<PrinterBridgeSettings>) => void;
  onTriggerSyncAndPrint?: () => Promise<void> | void;
  onQueueUpdated?: () => void;
  onSimulateMobileOrder: () => void;
  onReprintJob: (job: PrintQueueJob) => void;
  onClearPendingQueue?: () => void;
  onDeleteQueueJob?: (jobId: number) => void;
  onClearAllQueue?: () => void;
  onTestSound?: () => void;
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

function formatSourceLabel(source: PrintQueueJob['source']): string {
  if (source === 'MOBILE_APP') return 'Mobile App';
  if (source === 'WEB') return 'Website';
  if (source === 'WHATSAPP') return 'WhatsApp';
  if (source === 'WAITER') return 'Waiter App';
  return 'POS Counter';
}

export function PrinterBridgePanel({
  settings,
  queue,
  orders = [],
  pollerStatus = null,
  onUpdateSettings,
  onTriggerSyncAndPrint,
  onQueueUpdated,
  onSimulateMobileOrder,
  onReprintJob,
  onClearPendingQueue,
  onDeleteQueueJob,
  onClearAllQueue,
  onTestSound,
}: PrinterBridgePanelProps) {
  const [activePrinters, setActivePrinters] = useState<{ name: string; isDefault: boolean }[]>([]);
  const [detecting, setDetecting] = useState(false);
  const [bridgeStatus, setBridgeStatus] = useState<string>(
    typeof window !== 'undefined' && window.aghaDesktop
      ? 'Desktop App Active · Scanning active Windows printers...'
      : 'Local printer routing saved in browser storage (open Agha POS Desktop on Windows to list active USB/LAN printers).'
  );
  const [routes, setRoutes] = useState<LocalPrinterRoutes>(() => readLocalPrinterRoutes(settings));
  const [manualKitchenName, setManualKitchenName] = useState('');
  const [manualReceiptName, setManualReceiptName] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncPrintNowBusy, setSyncPrintNowBusy] = useState(false);
  const [retryingJobId, setRetryingJobId] = useState<number | null>(null);
  const [clearingQueue, setClearingQueue] = useState(false);
  const [deletingAllQueue, setDeletingAllQueue] = useState(false);
  const [deletingJobId, setDeletingJobId] = useState<number | null>(null);
  const [queueFilter, setQueueFilter] = useState<'all' | 'printed' | 'pending' | 'failed'>('all');
  const [reviewJob, setReviewJob] = useState<PrintQueueJob | null>(null);
  const [previewWidthMm, setPreviewWidthMm] = useState<58 | 80>(settings.paperWidthMm);
  const [testPrintingKind, setTestPrintingKind] = useState<'kot' | 'receipt' | null>(null);
  const [syncMessage, setSyncMessage] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const extK = settings.kitchenPrinters?.filter(Boolean) || [];
    const extR = settings.receiptPrinters?.filter(Boolean) || [];
    if (extK.length === 0 && extR.length === 0) return;
    setRoutes((prev) => {
      const sameK = JSON.stringify(prev.kitchenPrinters) === JSON.stringify(extK);
      const sameR = JSON.stringify(prev.receiptPrinters) === JSON.stringify(extR);
      if (sameK && sameR) return prev;
      return {
        kitchenPrinters: extK.length > 0 ? extK : prev.kitchenPrinters,
        receiptPrinters: extR.length > 0 ? extR : prev.receiptPrinters,
      };
    });
  }, [settings.kitchenPrinters, settings.receiptPrinters]);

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
      const rawText = await res.text();
      const data = rawText ? (JSON.parse(rawText) as { printers?: { name: string; isDefault: boolean }[] }) : {};
      if (Array.isArray(data.printers)) {
        setActivePrinters(data.printers);
        setBridgeStatus(`${data.printers.length} active printer(s) detected on this PC.`);
      }
    } catch {
      setBridgeStatus(
        'Open Agha POS Desktop on Windows to auto-detect active USB/LAN printers, or add your exact active Windows printer name below.'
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
          text: `Browser print opened for ${kind.toUpperCase()} (in Agha POS Desktop this prints silently on: ${targets.length ? targets.join(', ') : 'Default'}).`,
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
    } catch (err) {
      setSyncMessage({
        ok: false,
        text: `Local printer selection saved! Server sync note: ${
          err instanceof Error ? err.message : 'Could not reach agha.pizza/admin/api/printer-sync.php right now.'
        }`,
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

  const handleDeleteJob = async (job: PrintQueueJob) => {
    setDeletingJobId(job.id);
    setSyncMessage(null);
    try {
      onDeleteQueueJob?.(job.id);
      if (reviewJob?.id === job.id) {
        setReviewJob(null);
      }
      if (settings.serverUrl && settings.bridgeToken && job.id <= 2147483647) {
        const res = await deletePrintJobApi(settings.serverUrl, settings.bridgeToken, job.id);
        if (res.ok) {
          setSyncMessage({
            ok: true,
            text: `Print job for ${job.orderNumber} (${job.kind.toUpperCase()}) deleted from queue.`,
          });
        } else {
          setSyncMessage({
            ok: false,
            text: `Deleted locally; server returned: ${res.error || 'Upload updated printer-queue.php'}`,
          });
        }
      } else {
        setSyncMessage({
          ok: true,
          text: `Print job for ${job.orderNumber} (${job.kind.toUpperCase()}) removed from queue.`,
        });
      }
    } finally {
      setDeletingJobId(null);
    }
  };

  const handleClearAllQueue = async () => {
    setDeletingAllQueue(true);
    setSyncMessage(null);
    try {
      onClearAllQueue?.();
      setReviewJob(null);
      if (settings.serverUrl && settings.bridgeToken) {
        const res = await clearAllPrintQueueApi(settings.serverUrl, settings.bridgeToken);
        if (res.ok) {
          setSyncMessage({
            ok: true,
            text: `Entire print queue deleted (${res.deleted ?? 0} server job(s) cleared).`,
          });
        } else {
          setSyncMessage({
            ok: false,
            text: `Queue cleared locally; server returned: ${res.error || 'Upload updated printer-queue.php'}`,
          });
        }
      } else {
        setSyncMessage({ ok: true, text: 'All print queue history cleared.' });
      }
    } finally {
      setDeletingAllQueue(false);
    }
  };

  const handleSyncAndPrintQueueNow = async () => {
    setSyncPrintNowBusy(true);
    setSyncMessage(null);
    try {
      let requeued = 0;
      if (settings.serverUrl && settings.bridgeToken) {
        const retryRes = await retryPendingPrintJobsApi(
          settings.serverUrl,
          settings.bridgeToken
        );
        if (retryRes.ok) {
          requeued = retryRes.requeued || 0;
        }
      }
      if (window.aghaDesktop?.saveConfig) {
        await window.aghaDesktop.saveConfig({
          serverUrl: settings.serverUrl,
          bridgeToken: settings.bridgeToken,
          kitchenPrinters: routes.kitchenPrinters,
          receiptPrinters: routes.receiptPrinters,
          kitchenPrinterName: routes.kitchenPrinters[0] || '',
          cashierPrinterName: routes.receiptPrinters[0] || '',
          paperWidthMm: settings.paperWidthMm,
          pollIntervalSec: settings.pollIntervalSec,
          autoPrintEnabled: true,
        });
      }
      if (!settings.autoPrintEnabled) {
        onUpdateSettings({ autoPrintEnabled: true });
      }
      await onTriggerSyncAndPrint?.();
      setSyncMessage({
        ok: true,
        text: window.aghaDesktop
          ? `Synced live queue & ran Windows auto-print check${requeued > 0 ? ` (${requeued} stalled/failed job(s) re-queued)` : ''}.`
          : `Queue synced${requeued > 0 ? ` (${requeued} job(s) re-queued)` : ''}. Open Agha POS Desktop (.exe) on the counter PC for silent Windows auto-printing.`,
      });
    } finally {
      setSyncPrintNowBusy(false);
    }
  };

  const handleRetrySingleJob = async (job: PrintQueueJob) => {
    if (job.id > 2147483647 || !settings.serverUrl || !settings.bridgeToken) {
      onReprintJob(job);
      return;
    }
    setRetryingJobId(job.id);
    setSyncMessage(null);
    try {
      const res = await retryPrintJobApi(settings.serverUrl, settings.bridgeToken, job.id);
      if (res.ok) {
        if (window.aghaDesktop?.triggerPollNow) {
          await window.aghaDesktop.triggerPollNow();
        }
        onQueueUpdated?.();
        setSyncMessage({
          ok: true,
          text: `Re-queued ${job.orderNumber} (${job.kind.toUpperCase()}) for auto-printing.`,
        });
      } else {
        setSyncMessage({
          ok: false,
          text: res.error || 'Could not re-queue job.',
        });
      }
    } finally {
      setRetryingJobId(null);
    }
  };

  const availableForKot = activePrinterNames.filter(
    (p) => !routes.kitchenPrinters.includes(p.name)
  );
  const availableForReceipt = activePrinterNames.filter(
    (p) => !routes.receiptPrinters.includes(p.name)
  );

  const queueCounts = useMemo(() => {
    let printed = 0;
    let pending = 0;
    let failed = 0;
    for (const j of queue) {
      if (j.status === 'printed') printed += 1;
      else if (j.status === 'failed') failed += 1;
      else pending += 1;
    }
    return { total: queue.length, printed, pending, failed };
  }, [queue]);

  const filteredQueue = useMemo(() => {
    if (queueFilter === 'all') return queue;
    if (queueFilter === 'printed') return queue.filter((j) => j.status === 'printed');
    if (queueFilter === 'failed') return queue.filter((j) => j.status === 'failed');
    return queue.filter((j) => j.status === 'queued' || j.status === 'printing');
  }, [queue, queueFilter]);

  const reviewOrder = useMemo(() => {
    if (!reviewJob) return null;
    if (reviewJob.orderSnapshot) return reviewJob.orderSnapshot;
    if (reviewJob.orderId > 0) {
      const byId = orders.find((o) => o.id === reviewJob.orderId);
      if (byId) return byId;
    }
    if (reviewJob.orderNumber && !reviewJob.orderNumber.startsWith('Z-REPORT')) {
      return orders.find((o) => o.orderNumber === reviewJob.orderNumber) || null;
    }
    return null;
  }, [reviewJob, orders]);

  const soundEnabled = settings.soundAlertsEnabled !== false;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            PC Printers &amp; Print Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Configure thermal printers (58mm / 80mm), online order sound alerts, and inspect, reprint, or delete queue jobs.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={syncPrintNowBusy}
            onClick={() => void handleSyncAndPrintQueueNow()}
            className="btn-secondary btn-md"
            title="Sync queue and immediately trigger Windows silent auto-print"
          >
            <RefreshCw className={`h-[15px] w-[15px] ${syncPrintNowBusy ? 'animate-spin' : ''}`} strokeWidth={1.75} />
            <span>{syncPrintNowBusy ? 'Printing Queue...' : 'Sync & Print Now'}</span>
          </button>
          {onTestSound && (
            <button
              type="button"
              onClick={onTestSound}
              className="btn-secondary btn-md"
              title="Play online order notification bell"
            >
              <Bell className="h-[15px] w-[15px]" strokeWidth={1.75} />
              <span>Test Bell Sound</span>
            </button>
          )}
          <button
            type="button"
            onClick={onSimulateMobileOrder}
            className="btn-primary btn-md"
          >
            <Smartphone className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Test Online Order Print</span>
          </button>
        </div>
      </div>

      {typeof window !== 'undefined' && window.aghaDesktop && (
        <div
          className={`rounded-xl border px-4 py-3 text-xs flex flex-wrap items-center justify-between gap-2 ${
            pollerStatus?.lastError
              ? 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-900 dark:text-amber-200'
              : settings.autoPrintEnabled
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50/70 dark:bg-emerald-950/30 text-emerald-900 dark:text-emerald-200'
              : 'border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 text-slate-700 dark:text-zinc-300'
          }`}
        >
          <div className="space-y-0.5">
            <div className="font-semibold">
              {settings.autoPrintEnabled
                ? `Windows Auto-Print Bridge Active · ${
                    pollerStatus?.lastPollAt
                      ? `Last check ${new Date(pollerStatus.lastPollAt).toLocaleTimeString('en-PK', {
                          timeZone: 'Asia/Karachi',
                          hour: '2-digit',
                          minute: '2-digit',
                          second: '2-digit',
                        })}`
                      : 'Polling server print queue...'
                  }`
                : 'Windows Auto-Print Bridge Paused — click "Auto-Print Active" below to resume automatic printing'}
            </div>
            {pollerStatus?.lastPrintedOrder && (
              <div className="opacity-85">
                Last auto-printed: {pollerStatus.lastPrintedOrder} ({pollerStatus.lastPrintedKind}) on{' '}
                <span className="font-mono">{pollerStatus.lastPrinterUsed || 'Windows Default'}</span>
              </div>
            )}
            {pollerStatus?.lastError && (
              <div className="font-medium text-red-700 dark:text-red-300">
                Bridge Notice: {pollerStatus.lastError}
              </div>
            )}
          </div>
          <span className="font-mono text-[11px] font-semibold">
            {pollerStatus?.printedCount ? `${pollerStatus.printedCount} printed this session` : 'Ready'}
          </span>
        </div>
      )}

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
              Active Printers &amp; Thermal Controls
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              {bridgeStatus}
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {/* Paper Width Toggle 58mm / 80mm */}
            <div
              role="group"
              aria-label="Thermal paper width"
              className="flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 text-xs font-semibold"
            >
              {([58, 80] as const).map((mm) => (
                <button
                  key={mm}
                  type="button"
                  onClick={() => onUpdateSettings({ paperWidthMm: mm })}
                  className={`rounded-md px-2.5 py-1 font-mono cursor-pointer transition-colors ${
                    settings.paperWidthMm === mm
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  {mm}mm
                </button>
              ))}
            </div>

            <select
              aria-label="Live order poll interval"
              value={settings.pollIntervalSec || 4}
              onChange={(e) =>
                onUpdateSettings({ pollIntervalSec: Number(e.target.value) || 4 })
              }
              className="input-clean w-auto py-1.5 text-xs font-mono"
            >
              <option value={3}>Poll 3s</option>
              <option value={4}>Poll 4s</option>
              <option value={5}>Poll 5s</option>
              <option value={10}>Poll 10s</option>
            </select>

            <button
              type="button"
              onClick={() =>
                onUpdateSettings({ soundAlertsEnabled: !soundEnabled })
              }
              className={soundEnabled ? 'btn-secondary btn-sm' : 'btn-danger-outline btn-sm'}
              title="Toggle new Mobile App & Website order sound"
            >
              {soundEnabled ? (
                <Volume2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
              ) : (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{soundEnabled ? 'Sound On' : 'Muted'}</span>
            </button>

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
              <span>{detecting ? 'Scanning...' : 'Detect Printers'}</span>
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

      {/* Print Queue Manager with Staff Sender Name, Review Modal & Delete Controls */}
      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Print Queue &amp; Staff Print Log
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-zinc-400">
              Review any KOT, Bill, or Z-Report before reprinting, check which staff member sent it, or delete jobs.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={clearingQueue || queueCounts.pending === 0}
              onClick={() => void handleClearPendingQueue()}
              className="btn-secondary btn-sm"
            >
              <X className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{clearingQueue ? 'Clearing...' : `Clear Pending (${queueCounts.pending})`}</span>
            </button>
            <button
              type="button"
              disabled={deletingAllQueue || queue.length === 0}
              onClick={() => void handleClearAllQueue()}
              className="btn-danger-outline btn-sm"
            >
              <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>{deletingAllQueue ? 'Deleting...' : 'Delete All Queue'}</span>
            </button>
          </div>
        </div>

        {/* Queue Status Filter Tabs */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-y border-slate-100 dark:border-zinc-800 py-2.5">
          <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 text-xs">
            {(
              [
                ['all', `All (${queueCounts.total})`],
                ['printed', `Printed (${queueCounts.printed})`],
                ['pending', `Pending (${queueCounts.pending})`],
                ['failed', `Failed (${queueCounts.failed})`],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setQueueFilter(key)}
                className={`rounded-md px-2.5 py-1 font-medium cursor-pointer transition-colors ${
                  queueFilter === key
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <span className="font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
            Showing {filteredQueue.length} of {queue.length} jobs
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                <th className="py-2 pr-3">Order &amp; Time</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Channel</th>
                <th className="py-2 pr-3">Sent By (Staff)</th>
                <th className="py-2 pr-3">Printer</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Review / Actions</th>
              </tr>
            </thead>
            <tbody>
              {filteredQueue.map((job) => {
                const senderLabel = job.sentBy || formatSourceLabel(job.source);
                return (
                  <tr
                    key={job.id}
                    className="border-b border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50 dark:hover:bg-zinc-800/50"
                  >
                    <td className="py-2.5 pr-3">
                      <div className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                        {job.orderNumber || `JOB-${job.id}`}
                      </div>
                      {job.createdAt && (
                        <div className="font-mono text-[10px] text-slate-500 dark:text-zinc-400 tabular-nums">
                          {formatKarachiOrderTime(job.createdAt)}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 pr-3 uppercase font-mono font-semibold">
                      {(job.orderNumber || '').startsWith('Z-REPORT') ? 'Z-REPORT' : job.kind === 'kot' ? 'KOT' : 'BILL'}
                      {job.paperWidthMm ? (
                        <span className="ml-1 text-[10px] text-slate-400 font-normal">
                          {job.paperWidthMm}mm
                        </span>
                      ) : null}
                    </td>
                    <td className="py-2.5 pr-3 text-slate-600 dark:text-zinc-300">
                      {formatSourceLabel(job.source)}
                    </td>
                    <td className="py-2.5 pr-3">
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {senderLabel}
                      </span>
                    </td>
                    <td className="py-2.5 pr-3 font-mono text-slate-700 dark:text-zinc-300">
                      {job.printerName}
                    </td>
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
                        <div className="text-[10px] text-slate-500 dark:text-zinc-400 max-w-[180px] truncate">
                          {job.error}
                        </div>
                      )}
                    </td>
                    <td className="py-2.5 text-right">
                      <div className="inline-flex items-center justify-end gap-1.5">
                        {(job.status === 'failed' || job.status === 'printing') && (
                          <button
                            type="button"
                            disabled={retryingJobId === job.id}
                            onClick={() => void handleRetrySingleJob(job)}
                            className="btn-secondary btn-sm"
                            title="Re-queue this job for auto-printing"
                          >
                            <RefreshCw
                              className={`h-3.5 w-3.5 ${retryingJobId === job.id ? 'animate-spin' : ''}`}
                              strokeWidth={1.75}
                            />
                            <span>{retryingJobId === job.id ? 'Retrying...' : 'Retry'}</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => {
                            setPreviewWidthMm(job.paperWidthMm || settings.paperWidthMm);
                            setReviewJob(job);
                          }}
                          className="btn-secondary btn-sm"
                          title="Inspect print slip preview"
                        >
                          <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>Review</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onReprintJob(job)}
                          className="btn-secondary btn-sm"
                          title="Send print job again"
                        >
                          <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>Reprint</span>
                        </button>
                        <button
                          type="button"
                          disabled={deletingJobId === job.id}
                          onClick={() => void handleDeleteJob(job)}
                          aria-label={`Delete print job ${job.orderNumber}`}
                          title="Delete job from print queue"
                          className="btn-danger-outline btn-sm px-2"
                        >
                          <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        </button>
                      </div>
                    </td>
                  </tr>
                );
              })}
              {filteredQueue.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                    No print jobs match this filter.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      {/* Print Queue Job Review & Preview Modal */}
      {reviewJob && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={`Print queue preview for ${reviewJob.orderNumber}`}
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          onClick={() => setReviewJob(null)}
        >
          <div
            className="w-full max-w-lg rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.35)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
              <div className="flex items-center gap-2.5 min-w-0">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#c8172c] text-white shrink-0">
                  <Eye className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div className="min-w-0">
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                    Print Queue Review · {reviewJob.orderNumber}
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Sent By: <strong>{reviewJob.sentBy || formatSourceLabel(reviewJob.source)}</strong> · Printer: {reviewJob.printerName}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {!reviewJob.htmlPreview && reviewOrder && (
                  <div className="flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 text-[11px] font-semibold">
                    {([58, 80] as const).map((mm) => (
                      <button
                        key={mm}
                        type="button"
                        onClick={() => setPreviewWidthMm(mm)}
                        className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                          previewWidthMm === mm
                            ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                            : 'text-slate-500 dark:text-zinc-400'
                        }`}
                      >
                        {mm}mm
                      </button>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  onClick={() => setReviewJob(null)}
                  aria-label="Close print preview"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2 border-b border-slate-200/80 dark:border-zinc-800 bg-white/80 dark:bg-zinc-950/60 px-5 py-2.5 text-[11px]">
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Sent By:</span>{' '}
                <strong className="text-slate-900 dark:text-zinc-100">
                  {reviewJob.sentBy || formatSourceLabel(reviewJob.source)}
                </strong>
              </div>
              <div>
                <span className="text-slate-500 dark:text-zinc-400">Type:</span>{' '}
                <strong className="uppercase font-mono text-slate-900 dark:text-zinc-100">
                  {reviewJob.kind}
                </strong>
              </div>
              <div className="text-right">
                <span className="text-slate-500 dark:text-zinc-400">Status:</span>{' '}
                <strong className="uppercase text-slate-900 dark:text-zinc-100">
                  {reviewJob.status}
                </strong>
              </div>
            </div>

            <div className="max-h-[60vh] overflow-y-auto p-5 flex justify-center bg-slate-100 dark:bg-zinc-950/60">
              {reviewJob.htmlPreview ? (
                <div
                  className={`bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden ${
                    (reviewJob.paperWidthMm || previewWidthMm) === 58 ? 'w-[248px]' : 'w-[330px]'
                  }`}
                >
                  <iframe
                    title="Print Queue Job Preview"
                    srcDoc={reviewJob.htmlPreview}
                    className="w-full h-[440px] border-0 bg-white"
                  />
                </div>
              ) : reviewOrder ? (
                <ThermalBillCard
                  order={reviewOrder}
                  settings={{ ...settings, paperWidthMm: previewWidthMm }}
                  kind={reviewJob.kind}
                  cashierName={reviewJob.sentBy || reviewOrder.cashierName || 'CASHIER'}
                />
              ) : (
                <div
                  className={`w-full rounded-md border border-slate-300 bg-white px-3 py-3 font-mono text-black shadow-sm ${
                    previewWidthMm === 58 ? 'max-w-[235px] text-[10px]' : 'max-w-[320px] text-[11px]'
                  }`}
                >
                  {Array.isArray(reviewJob.lines) && reviewJob.lines.length > 0 ? (
                    <div className="space-y-0.5 whitespace-pre-wrap leading-snug">
                      {reviewJob.lines.map((line, i) => (
                        <div
                          key={i}
                          className={line.bold ? 'font-bold' : 'font-normal'}
                        >
                          {line.text}
                        </div>
                      ))}
                    </div>
                  ) : (
                    <div className="py-6 text-center text-xs text-slate-500">
                      Ticket lines not available for this archived server job.
                    </div>
                  )}
                </div>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
              <button
                type="button"
                onClick={() => void handleDeleteJob(reviewJob)}
                className="btn-danger-outline btn-md"
              >
                <Trash2 className="h-4 w-4" strokeWidth={1.75} />
                <span>Delete Job</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setReviewJob(null)}
                  className="btn-secondary btn-md"
                >
                  Close
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onReprintJob(reviewJob);
                    setReviewJob(null);
                  }}
                  className="btn-primary btn-md"
                >
                  <Printer className="h-4 w-4" strokeWidth={1.75} />
                  <span>Reprint Now</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
