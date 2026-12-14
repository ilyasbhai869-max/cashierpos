import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  Bike,
  ClipboardList,
  Clock,
  FileBarChart2,
  LogOut,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Printer,
  Receipt,
  RefreshCw,
  ShieldCheck,
  ShoppingBag,
  Sun,
  Users,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  DEFAULT_BRIDGE_SETTINGS,
  INITIAL_CUSTOMERS,
  INITIAL_MENU,
  INITIAL_ORDERS,
  INITIAL_PRINT_QUEUE,
  INITIAL_RIDERS,
} from './data/aghaMenu';
import { useCachedLogo, warmAghaImageCache, warmProductImageUrls } from './utils/imageCache';
import {
  CartItem,
  CustomerRecord,
  DesktopPollerStatus,
  MenuProduct,
  OrderServiceType,
  PosOrder,
  PosTab,
  PrintQueueJob,
  PrinterBridgeSettings,
  ProductSize,
  RiderLocationRecord,
  RiderRecord,
  StaffAccountRecord,
  StaffSession,
} from './types/pos';
import {
  checkSessionApi,
  fetchBootstrapApi,
  fetchLiveOrdersApi,
  fetchMenuApi,
  fetchRiderLocationsApi,
  remoteAddRiderApi,
  remoteAddOrderItemsApi,
  remoteAssignRiderApi,
  remoteCreateOrderApi,
  remoteCreateStaffApi,
  remoteNightCloseApi,
  remoteSaveProductApi,
  remoteSetShopStatusApi,
  remoteTakePaymentApi,
  remoteToggleRiderApi,
  remoteToggleStaffApi,
  remoteUpdateStatusApi,
  remoteUploadProductImageApi,
  syncPrintersToServerApi,
} from './utils/aghaApiClient';
import { LoginPage } from './components/LoginPage';
import { PosTerminalPanel } from './components/PosTerminalPanel';
import { OrdersDispatchPanel } from './components/OrdersDispatchPanel';
import { BillsReceiptsPanel } from './components/BillsReceiptsPanel';
import { DeliveryRidersPanel } from './components/DeliveryRidersPanel';
import { CustomersPanel } from './components/CustomersPanel';
import { ManagerPanel } from './components/ManagerPanel';
import { PrinterBridgePanel } from './components/PrinterBridgePanel';
import { NightClosePanel } from './components/NightClosePanel';
import { BillPreviewModal } from './components/BillPreviewModal';
import { OnlineOrderToast, OnlineToastEntry } from './components/OnlineOrderToast';
import {
  formatKarachiBillStamp,
  formatKarachiReceiptStamp,
  useKarachiClock,
} from './utils/karachiTime';
import {
  buildShiftReportLines,
  buildShiftReportThermalHtml,
  buildThermalTicketHtml,
} from './utils/thermalPrintHtml';
import {
  OfflineSyncItem,
  readOfflineSyncQueue,
  writeOfflineSyncQueue,
} from './utils/offlineSyncQueue';
import {
  initOrderSoundUnlock,
  playNewOrderChime,
  triggerDesktopOrderNotification,
} from './utils/orderSound';

const NAV_GROUPS: {
  groupLabel: string;
  items: { id: PosTab; label: string; icon: typeof ShoppingBag }[];
}[] = [
  {
    groupLabel: 'Counter',
    items: [
      { id: 'pos', label: 'POS Billing', icon: ShoppingBag },
      { id: 'orders', label: 'Live Orders', icon: ClipboardList },
      { id: 'bills', label: 'Bill & Receipt', icon: Receipt },
    ],
  },
  {
    groupLabel: 'Operations & Reports',
    items: [
      { id: 'delivery', label: 'Delivery & Riders', icon: Bike },
      { id: 'customers', label: 'Customers', icon: Users },
      { id: 'manager', label: 'Manager Console', icon: ShieldCheck },
      { id: 'reports', label: 'Shift Report', icon: FileBarChart2 },
      { id: 'printer', label: 'PC Printer', icon: Printer },
    ],
  },
];

const ALL_NAV_ITEMS = NAV_GROUPS.flatMap((g) => g.items);

function readPersisted<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

function buildTicketLines(
  order: PosOrder,
  kind: 'kot' | 'receipt',
  settings: PrinterBridgeSettings,
  cashierName = 'CASHIER',
  kotBadge?: string
): { text: string; bold?: boolean; size?: number }[] {
  const tableLabel = order.tableNumber ? `Table ${order.tableNumber}` : 'Table 1';
  const svcKot =
    order.serviceType === 'DINE_IN'
      ? 'DINE-IN'
      : order.serviceType === 'PICKUP'
      ? 'TAKEAWAY'
      : 'DELIVERY';
  const svcRec =
    order.serviceType === 'DINE_IN'
      ? `Dine-In ${tableLabel}`
      : order.serviceType === 'PICKUP'
      ? 'Takeaway'
      : 'Delivery';
  const stamp = formatKarachiReceiptStamp(order.createdAt);
  const nowStamp = formatKarachiReceiptStamp();

  const isOnlineSource =
    order.source === 'WEB' ||
    order.source === 'MOBILE_APP' ||
    order.source === 'WHATSAPP';
  const waiter = !isOnlineSource ? (order.waiterName || '').trim() : '';

  const is58 = Number(settings.paperWidthMm || 80) <= 60;
  const W = is58 ? 30 : 42;
  const centerLine = (text: string): string =>
    text.length >= W ? text : ' '.repeat(Math.floor((W - text.length) / 2)) + text;
  const lr = (left: string, right: string): string => {
    const maxL = Math.max(8, W - right.length - 1);
    const l = left.slice(0, maxL);
    return l + ' '.repeat(Math.max(1, W - l.length - right.length)) + right;
  };
  const divider = '-'.repeat(W);

  if (kind === 'kot') {
    const kotTitle = kotBadge ? `KOT · ${kotBadge}` : 'KOT';
    const padTitleLen = Math.max(2, Math.floor((W - kotTitle.length - 2) / 2));
    const kotBanner =
      '='.repeat(padTitleLen) + ` ${kotTitle} ` + '='.repeat(Math.max(2, W - padTitleLen - kotTitle.length - 2));

    const lines: { text: string; bold?: boolean; size?: number }[] = [
      { text: kotBanner, bold: true, size: is58 ? 11 : 12 },
      { text: centerLine(svcKot), bold: true, size: is58 ? 11 : 12 },
      { text: divider },
      { text: lr('Order #', order.orderNumber), bold: true },
      { text: lr('Cashier', cashierName.toUpperCase()), bold: true },
    ];
    if (order.serviceType === 'DINE_IN') {
      lines.push({ text: lr('Table #', tableLabel), bold: true });
    }
    if (waiter) {
      lines.push({ text: lr('Waiter', waiter), bold: true });
    }
    lines.push({ text: lr('Service', svcKot), bold: true });
    lines.push({ text: '.'.repeat(W) });

    const grouped = new Map<string, PosOrder['items']>();
    for (const item of order.items) {
      const cat = (item.category || 'ITEMS').toUpperCase();
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }
    for (const [cat, items] of grouped.entries()) {
      lines.push({ text: centerLine(`--- ${cat} ---`), bold: true, size: is58 ? 10 : 11 });
      lines.push({ text: lr('Item Name', 'Qty'), bold: true });
      lines.push({ text: divider });
      for (const item of items) {
        const label = `${item.name}${item.sizeName ? ` (${item.sizeName})` : ''}`.toUpperCase();
        lines.push({
          text: lr(label, `x${Math.round(Number(item.qty || 1))}`),
          bold: true,
          size: is58 ? 10 : 11,
        });
        if (item.note || item.options) {
          lines.push({
            text: `  NOTE: ${[item.options, item.note].filter(Boolean).join(' · ')}`,
            bold: true,
            size: 9,
          });
        }
      }
    }
    if (order.notes) {
      lines.push({ text: `NOTE: ${order.notes}`, bold: true });
    }
    lines.push({ text: '='.repeat(W) });
    lines.push({ text: lr(nowStamp, `Print #${Math.max(1, order.kotPrintCount || 1)}`), size: 9 });
    return lines;
  }

  const totalQty = order.items.reduce((s, it) => s + Number(it.qty || 1), 0);
  const kv = (label: string, value: string): string =>
    label.padEnd(is58 ? 11 : 13, ' ') + value;
  const nameColW = is58 ? 12 : 19;
  const row4 = (a: string, b: string, c: string, d: string): string =>
    a.slice(0, nameColW).padEnd(nameColW, ' ') +
    b.padStart(4, ' ') +
    c.padStart(is58 ? 6 : 8, ' ') +
    d.padStart(is58 ? 8 : 11, ' ');

  const lines: { text: string; bold?: boolean; size?: number }[] = [
    { text: centerLine((settings.restaurantName || 'AGHA PIZZA').toUpperCase()), bold: true, size: is58 ? 12 : 14 },
    { text: centerLine(settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub'), size: 9 },
    { text: centerLine(settings.restaurantPhone || '085-3371312 / 085-3371313'), size: 9 },
    { text: centerLine('Receipt'), bold: true, size: is58 ? 12 : 13 },
    { text: divider },
    { text: kv('Receipt #', order.orderNumber), bold: true },
    { text: kv('Date:', stamp) },
    { text: kv('Cashier:', (order.cashierName || cashierName).toUpperCase()) },
  ];
  if (order.paymentStatus === 'Paid' && order.collectedBy) {
    lines.push({ text: kv('Cash By:', order.collectedBy.toUpperCase()) });
  }
  if (waiter) {
    lines.push({ text: kv('Waiter:', waiter) });
  }
  lines.push({ text: kv('Service:', svcRec) });
  if (order.riderName) {
    lines.push({ text: kv('Rider:', order.riderName) });
  }
  lines.push({ text: kv('Customer:', (order.customerName || 'WALK-IN').toUpperCase()) });
  if (order.customerPhone) lines.push({ text: kv('Phone:', order.customerPhone) });
  if (order.serviceType === 'DELIVERY' && order.deliveryAddress) {
    lines.push({ text: `Address: ${order.deliveryAddress}`, size: 9 });
  }
  lines.push({ text: divider });
  lines.push({ text: row4('Item Name', 'Qty', 'Price', 'Amount'), bold: true });
  lines.push({ text: divider });
  for (const item of order.items) {
    const label = `${item.name}${item.sizeName ? ` (${item.sizeName})` : ''}`.toUpperCase();
    lines.push({
      text: row4(
        label,
        String(Math.round(Number(item.qty || 1))),
        String(Math.round(item.unitPrice)),
        String(Math.round(item.lineTotal))
      ),
      bold: true,
      size: is58 ? 9.5 : 10,
    });
    if (label.length > nameColW) {
      lines.push({ text: label.slice(nameColW).trim(), size: 9 });
    }
  }
  lines.push({ text: divider });
  lines.push({
    text: lr(`Total Items ${totalQty.toFixed(0)}`, Number(order.subtotal || order.grandTotal).toFixed(2)),
    bold: true,
  });
  if (order.discount > 0) {
    lines.push({ text: lr('Discount', `-${order.discount.toFixed(2)}`) });
  }
  if (order.deliveryCharge > 0) {
    lines.push({ text: lr('Delivery', order.deliveryCharge.toFixed(2)) });
  }
  lines.push({
    text: lr('Net Total', `Rs. ${order.grandTotal.toFixed(2)}`),
    bold: true,
    size: is58 ? 11 : 12,
  });
  lines.push({ text: divider });
  lines.push({ text: centerLine('THANK YOU AND COME AGAIN'), bold: true });
  lines.push({ text: centerLine('https://agha.pizza'), size: 9 });
  lines.push({ text: centerLine('WhatsApp: 0313-1030365'), size: 9 });
  lines.push({ text: divider });
  lines.push({ text: lr(nowStamp, 'SiyanTech'), size: 9 });
  lines.push({ text: lr(`Print Count: ${Math.max(1, order.receiptPrintCount || 1)}`, '+923098386362'), size: 9 });
  return lines;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<PosTab>('pos');
  const [theme, setTheme] = useState<'light' | 'dark'>(() => {
    try {
      return localStorage.getItem('agha_pos_theme') === 'dark' ? 'dark' : 'light';
    } catch {
      return 'light';
    }
  });

  const [session, setSession] = useState<StaffSession | null>(() =>
    readPersisted<StaffSession | null>('agha_pos_session_v1', null)
  );
  const [menu, setMenu] = useState<MenuProduct[]>(() =>
    readPersisted('agha_pos_menu_v1', INITIAL_MENU)
  );
  const [orders, setOrders] = useState<PosOrder[]>(() => {
    try {
      localStorage.removeItem('agha_pos_deleted_ids_v1');
    } catch {}
    return readPersisted('agha_pos_orders_v1', INITIAL_ORDERS);
  });
  const [customers, setCustomers] = useState<CustomerRecord[]>(() =>
    readPersisted('agha_pos_customers_v1', INITIAL_CUSTOMERS)
  );
  const [riders, setRiders] = useState<RiderRecord[]>(() => {
    const saved = readPersisted<RiderRecord[]>('agha_pos_riders_v1', INITIAL_RIDERS);
    const demoNames = new Set(['kamran rider', 'salman ali', 'zain abbas']);
    return saved.filter(
      (r) => !demoNames.has((r.name || '').trim().toLowerCase())
    );
  });
  const [printQueue, setPrintQueue] = useState<PrintQueueJob[]>(() =>
    readPersisted('agha_pos_queue_v1', INITIAL_PRINT_QUEUE)
  );
  const [bridgeSettings, setBridgeSettings] = useState<PrinterBridgeSettings>(() => {
    const saved = readPersisted('agha_pos_bridge_v1', DEFAULT_BRIDGE_SETTINGS);
    const routes = readPersisted<{ kitchenPrinters?: string[]; receiptPrinters?: string[] }>(
      'agha_pos_printer_routes_v1',
      {}
    );
    const stripFake = (n?: string) => {
      const t = (n || '').trim();
      return t === 'XP-80C Kitchen' || t === 'XP-80C Counter' ? '' : t;
    };
    const kList = Array.isArray(routes.kitchenPrinters)
      ? routes.kitchenPrinters.filter(Boolean)
      : Array.isArray(saved.kitchenPrinters)
      ? saved.kitchenPrinters.filter(Boolean)
      : stripFake(saved.kitchenPrinterName)
      ? [stripFake(saved.kitchenPrinterName)]
      : [];
    const rList = Array.isArray(routes.receiptPrinters)
      ? routes.receiptPrinters.filter(Boolean)
      : Array.isArray(saved.receiptPrinters)
      ? saved.receiptPrinters.filter(Boolean)
      : stripFake(saved.cashierPrinterName)
      ? [stripFake(saved.cashierPrinterName)]
      : [];
    return {
      ...DEFAULT_BRIDGE_SETTINGS,
      ...saved,
      kitchenPrinters: kList,
      receiptPrinters: rList,
      kitchenPrinterName: kList[0] || '',
      cashierPrinterName: rList[0] || '',
    };
  });
  const [prefillCustomer, setPrefillCustomer] = useState<CustomerRecord | null>(null);
  const [addingToOrderId, setAddingToOrderId] = useState<number | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [menuRefreshing, setMenuRefreshing] = useState(false);
  const [lastMenuSync, setLastMenuSync] = useState<string | null>(null);
  const [menuSyncNotice, setMenuSyncNotice] = useState<string | null>(null);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [previewOrder, setPreviewOrder] = useState<PosOrder | null>(null);
  const [onlineToasts, setOnlineToasts] = useState<OnlineToastEntry[]>([]);
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const [pendingSyncQueue, setPendingSyncQueue] = useState<OfflineSyncItem[]>(() =>
    readOfflineSyncQueue()
  );
  const [riderLocations, setRiderLocations] = useState<RiderLocationRecord[]>([]);
  const [staffList, setStaffList] = useState<StaffAccountRecord[]>([]);
  const [refreshingLocations, setRefreshingLocations] = useState(false);
  const [shopIsOpen, setShopIsOpen] = useState<boolean>(true);
  const [loginBannerError, setLoginBannerError] = useState<string | null>(null);
  const [gmpQuotaExceeded, setGmpQuotaExceeded] = useState(false);
  const [desktopPollerStatus, setDesktopPollerStatus] = useState<DesktopPollerStatus | null>(null);
  const mutatingOrdersRef = useRef(false);
  const seenOrderIdsRef = useRef<Set<number>>(new Set(orders.map((o) => o.id)));
  const hasBaselineSyncRef = useRef(false);
  const menuDownloadedRef = useRef<boolean>(readPersisted('agha_pos_menu_downloaded_v1', false));
  const flushingQueueRef = useRef(false);
  const lastSyncAtRef = useRef<number>(0);
  const lastFullSyncAtRef = useRef<number>(0);
  const localToRemoteIdRef = useRef<Map<number, number>>(new Map());
  const pendingRiderForLocalRef = useRef<Map<number, number>>(new Map());
  const syncLiveOrdersRef = useRef<() => Promise<void>>(async () => {});
  const syncFromServerRef = useRef<() => Promise<void>>(async () => {});
  const deletedQueueIdsRef = useRef<Set<number>>(new Set());
  const autoSyncedPrintersForTokenRef = useRef<string>('');
  const soundEnabledRef = useRef<boolean>(bridgeSettings.soundAlertsEnabled !== false);
  soundEnabledRef.current = bridgeSettings.soundAlertsEnabled !== false;
  const logoSrc = useCachedLogo();
  const karachiClock = useKarachiClock();

  const enqueueOfflineAction = useCallback((action: OfflineSyncItem) => {
    setPendingSyncQueue((prev) => {
      const next = [...prev, action];
      writeOfflineSyncQueue(next);
      return next;
    });
  }, []);

  const mergeRemotePrintQueue = useCallback(
    (prev: PrintQueueJob[], remote: PrintQueueJob[]): PrintQueueJob[] => {
      const prevById = new Map(prev.map((j) => [j.id, j]));
      const filteredRemote = remote
        .filter((r) => !deletedQueueIdsRef.current.has(r.id))
        .map((r) => {
          const old = prevById.get(r.id);
          if (!old) return r;
          return {
            ...r,
            sentBy: r.sentBy || old.sentBy,
            paperWidthMm: r.paperWidthMm || old.paperWidthMm,
            htmlPreview: old.htmlPreview,
            orderSnapshot: old.orderSnapshot,
            lines: r.lines.length > 0 ? r.lines : old.lines,
          };
        });
      const remoteIds = new Set(filteredRemote.map((r) => r.id));
      const localExtras = prev.filter(
        (j) =>
          !remoteIds.has(j.id) &&
          !deletedQueueIdsRef.current.has(j.id) &&
          (j.id > 2147483647 || j.orderNumber.startsWith('Z-REPORT'))
      );
      return [...localExtras, ...filteredRemote].slice(0, 60);
    },
    []
  );

  const pushOnlineOrderToast = useCallback((order: PosOrder) => {
    const toastId = `${order.id}-${Date.now()}`;
    setOnlineToasts((prev) => [{ toastId, order }, ...prev].slice(0, 3));
    if (soundEnabledRef.current) {
      playNewOrderChime(true);
    }
    const sourceLabel =
      order.source === 'MOBILE_APP'
        ? 'Mobile App'
        : order.source === 'WHATSAPP'
        ? 'WhatsApp'
        : 'Website';
    triggerDesktopOrderNotification(
      order.orderNumber,
      sourceLabel,
      order.customerName,
      order.grandTotal
    );
    window.setTimeout(() => {
      setOnlineToasts((prev) => prev.filter((t) => t.toastId !== toastId));
    }, 15000);
  }, []);

  useEffect(() => {
    initOrderSoundUnlock();
  }, []);

  useEffect(() => {
    const onQuotaExceeded = () => setGmpQuotaExceeded(true);
    window.addEventListener('gmp-quota-exceeded', onQuotaExceeded);
    return () => window.removeEventListener('gmp-quota-exceeded', onQuotaExceeded);
  }, []);

  useEffect(() => {
    void warmAghaImageCache();
    warmProductImageUrls(
      menu.map((item) => item.image).filter((u): u is string => Boolean(u))
    );
    if (session && bridgeSettings.bridgeToken && navigator.onLine) {
      void syncFromServer();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Track online/offline state and flush pending DB queue as soon as internet reconnects
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      if (session && bridgeSettings.bridgeToken) {
        void syncFromServerRef.current();
      }
    };
    const handleOffline = () => {
      setIsOnline(false);
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [session, bridgeSettings.bridgeToken, bridgeSettings.serverUrl]);

  // Auto-detect and bind active Windows physical printers inside Agha POS Desktop (.EXE)
  useEffect(() => {
    const desktop = window.aghaDesktop;
    if (!desktop?.getPrinters) return;
    let active = true;

    const autoBindWindowsPrinters = async () => {
      try {
        const installed = await desktop.getPrinters();
        if (!active || !Array.isArray(installed) || installed.length === 0) return;

        const defaultPrinter =
          installed.find((p) => p.isDefault)?.name || installed[0]?.name || '';
        if (!defaultPrinter) return;

        const isPlaceholder = (name: string) => {
          const low = name.trim().toLowerCase();
          return (
            !low ||
            low === 'default printer' ||
            low === 'windows default' ||
            low === 'xp-80c kitchen' ||
            low === 'xp-80c counter'
          );
        };

        const resolveValidList = (rawList?: string[], singleFallback?: string): string[] => {
          const candidates = (
            rawList && rawList.length > 0
              ? rawList
              : singleFallback
              ? [singleFallback]
              : []
          ).filter((n) => !isPlaceholder(n));

          const valid: string[] = [];
          for (const candidate of candidates) {
            const match = installed.find(
              (p) => p.name.trim().toLowerCase() === candidate.trim().toLowerCase()
            );
            if (match && !valid.includes(match.name)) {
              valid.push(match.name);
            }
          }
          return valid.length > 0 ? valid : [defaultPrinter];
        };

        let resolvedK: string[] = [];
        let resolvedR: string[] = [];
        setBridgeSettings((prev) => {
          const nextK = resolveValidList(prev.kitchenPrinters, prev.kitchenPrinterName);
          const nextR = resolveValidList(prev.receiptPrinters, prev.cashierPrinterName);
          resolvedK = nextK;
          resolvedR = nextR;

          const sameK =
            JSON.stringify(prev.kitchenPrinters || []) === JSON.stringify(nextK) &&
            prev.kitchenPrinterName === nextK[0];
          const sameR =
            JSON.stringify(prev.receiptPrinters || []) === JSON.stringify(nextR) &&
            prev.cashierPrinterName === nextR[0];

          try {
            localStorage.setItem(
              'agha_pos_printer_routes_v1',
              JSON.stringify({ kitchenPrinters: nextK, receiptPrinters: nextR })
            );
          } catch {}

          if (sameK && sameR) return prev;
          return {
            ...prev,
            kitchenPrinters: nextK,
            receiptPrinters: nextR,
            kitchenPrinterName: nextK[0] || '',
            cashierPrinterName: nextR[0] || '',
          };
        });

        const tokenKey = `${bridgeSettings.serverUrl}|${bridgeSettings.bridgeToken}|${resolvedK[0] || ''}|${resolvedR[0] || ''}`;
        if (
          bridgeSettings.bridgeToken &&
          navigator.onLine &&
          autoSyncedPrintersForTokenRef.current !== tokenKey &&
          resolvedK.length > 0
        ) {
          autoSyncedPrintersForTokenRef.current = tokenKey;
          void syncPrintersToServerApi(
            bridgeSettings.serverUrl,
            bridgeSettings.bridgeToken,
            resolvedK[0] || defaultPrinter,
            resolvedR[0] || defaultPrinter,
            bridgeSettings.autoPrintEnabled !== false,
            bridgeSettings.paperWidthMm || 80
          );
        }
      } catch {
        // Ignore printer discovery errors on startup
      }
    };

    void autoBindWindowsPrinters();
    return () => {
      active = false;
    };
  }, [session?.id, bridgeSettings.bridgeToken, bridgeSettings.serverUrl]);

  // Subscribe to Electron live auto-print poller events and refresh Print Queue UI when a job finishes
  useEffect(() => {
    const desktop = window.aghaDesktop;
    if (!desktop) return;
    if (desktop.getPollerStatus) {
      void desktop.getPollerStatus().then((st) => {
        if (st) setDesktopPollerStatus(st);
      });
    }
    if (!desktop.onPollerEvent) return;
    let refreshTimer: number | null = null;
    const unsubscribe = desktop.onPollerEvent((payload) => {
      if (payload?.status) {
        setDesktopPollerStatus(payload.status);
      }
      if (
        payload?.event?.type === 'job_completed' ||
        payload?.event?.type === 'job_acked'
      ) {
        if (refreshTimer) window.clearTimeout(refreshTimer);
        refreshTimer = window.setTimeout(() => {
          void syncLiveOrdersRef.current();
        }, 350);
      }
    });
    return () => {
      if (refreshTimer) window.clearTimeout(refreshTimer);
      unsubscribe();
    };
  }, []);

  // Fast live-orders auto-sync + periodic full sync (works even when POS .EXE is minimized/unfocused)
  useEffect(() => {
    if (!session || !bridgeSettings.bridgeToken) return;
    const isDesktopApp = Boolean(window.aghaDesktop);
    const intervalMs = Math.max(3, Number(bridgeSettings.pollIntervalSec || 4)) * 1000;
    const id = window.setInterval(() => {
      if (!navigator.onLine) return;
      // Keep Desktop POS synced even if hidden behind another window; throttle browser tabs slightly when hidden
      if (!isDesktopApp && document.visibilityState !== 'visible') {
        if (Date.now() - lastSyncAtRef.current < 12000) return;
      }
      if (Date.now() - lastFullSyncAtRef.current >= 60000) {
        void syncFromServerRef.current();
      } else {
        void syncLiveOrdersRef.current();
      }
    }, intervalMs);
    const onFocus = () => {
      if (navigator.onLine && Date.now() - lastSyncAtRef.current >= 2500) {
        void syncLiveOrdersRef.current();
      }
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.clearInterval(id);
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [
    session,
    bridgeSettings.bridgeToken,
    bridgeSettings.serverUrl,
    bridgeSettings.pollIntervalSec,
  ]);

  // Poll pos-auth.php?action=session_check every 20s + on resume/focus for Manager Shop Lock
  useEffect(() => {
    if (!session || !bridgeSettings.serverUrl) return;
    const isManager = /^(manager|super\s*admin|superadmin|admin)$/i.test(session.role.trim());
    let active = true;

    const verifySessionLock = async () => {
      if (!navigator.onLine) return;
      const res = await checkSessionApi(bridgeSettings.serverUrl, session.id, session.role);
      if (!active) return;
      setShopIsOpen(res.shopIsOpen);
      if (res.accountDisabled || (res.shopClosed && !isManager)) {
        setLoginBannerError(res.error || 'Shop is closed by Manager.');
        setSession(null);
      }
    };

    void verifySessionLock();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        void verifySessionLock();
      }
    }, 20000);
    const onResume = () => {
      if (document.visibilityState === 'visible') {
        void verifySessionLock();
      }
    };
    window.addEventListener('focus', onResume);
    document.addEventListener('visibilitychange', onResume);
    return () => {
      active = false;
      window.clearInterval(timer);
      window.removeEventListener('focus', onResume);
      document.removeEventListener('visibilitychange', onResume);
    };
  }, [session, bridgeSettings.serverUrl]);

  // Sync printer configuration with Desktop App background poller
  useEffect(() => {
    if (window.aghaDesktop) {
      void window.aghaDesktop.saveConfig({
        serverUrl: bridgeSettings.serverUrl,
        bridgeToken: bridgeSettings.bridgeToken,
        kitchenPrinterName: bridgeSettings.kitchenPrinterName,
        cashierPrinterName: bridgeSettings.cashierPrinterName,
        kitchenPrinters: bridgeSettings.kitchenPrinters || [],
        receiptPrinters: bridgeSettings.receiptPrinters || [],
        paperWidthMm: bridgeSettings.paperWidthMm,
        pollIntervalSec: bridgeSettings.pollIntervalSec,
        autoPrintEnabled: bridgeSettings.autoPrintEnabled,
      });
    }
  }, [
    bridgeSettings.serverUrl,
    bridgeSettings.bridgeToken,
    bridgeSettings.kitchenPrinterName,
    bridgeSettings.cashierPrinterName,
    bridgeSettings.kitchenPrinters,
    bridgeSettings.receiptPrinters,
    bridgeSettings.paperWidthMm,
    bridgeSettings.pollIntervalSec,
    bridgeSettings.autoPrintEnabled,
  ]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_menu_v1', JSON.stringify(menu));
    } catch {}
  }, [menu]);

  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') root.classList.add('dark');
    else root.classList.remove('dark');
    try {
      localStorage.setItem('agha_pos_theme', theme);
    } catch {}
  }, [theme]);

  useEffect(() => {
    try {
      if (session) localStorage.setItem('agha_pos_session_v1', JSON.stringify(session));
      else localStorage.removeItem('agha_pos_session_v1');
    } catch {}
  }, [session]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_orders_v1', JSON.stringify(orders));
    } catch {}
  }, [orders]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_customers_v1', JSON.stringify(customers));
    } catch {}
  }, [customers]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_riders_v1', JSON.stringify(riders));
    } catch {}
  }, [riders]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_queue_v1', JSON.stringify(printQueue));
    } catch {}
  }, [printQueue]);

  useEffect(() => {
    try {
      localStorage.setItem('agha_pos_bridge_v1', JSON.stringify(bridgeSettings));
    } catch {}
  }, [bridgeSettings]);

  const flushOfflineQueue = useCallback(
    async (targetUrl: string, targetToken: string) => {
      if (flushingQueueRef.current || !navigator.onLine) return;
      const snapshot = readOfflineSyncQueue();
      if (snapshot.length === 0) return;

      flushingQueueRef.current = true;
      const localToRemoteOrderId = new Map<number, number>();
      const remaining: OfflineSyncItem[] = [];
      let abortedOnNetwork = false;

      try {
        for (const item of snapshot) {
          if (abortedOnNetwork) {
            remaining.push(item);
            continue;
          }
          try {
            if (item.type === 'create_order') {
              // Never remote auto-print queued offline orders (they already printed locally when created)
              const res = await remoteCreateOrderApi(targetUrl, targetToken, {
                ...item.payload,
                autoPrint: false,
              });
              if (res.ok && res.order_id) {
                localToRemoteOrderId.set(item.localOrderId, res.order_id);
              } else if (!res.ok) {
                remaining.push(item);
                abortedOnNetwork = true;
              }
            } else if (item.type === 'assign_rider') {
              const targetOrderId =
                localToRemoteOrderId.get(item.orderId) ??
                localToRemoteIdRef.current.get(item.orderId) ??
                item.orderId;
              const aRes = await remoteAssignRiderApi(
                targetUrl,
                targetToken,
                targetOrderId,
                item.riderId
              );
              if (!aRes.ok) {
                remaining.push({ ...item, orderId: targetOrderId });
                setSyncError(aRes.error || 'Could not assign rider on server.');
              }
            } else if (item.type === 'take_payment') {
              const targetOrderId =
                localToRemoteOrderId.get(item.orderId) ??
                localToRemoteIdRef.current.get(item.orderId) ??
                item.orderId;
              await remoteTakePaymentApi(
                targetUrl,
                targetToken,
                targetOrderId,
                item.collectedById,
                item.collectedBy
              );
            } else if (item.type === 'update_status') {
              const targetOrderId =
                localToRemoteOrderId.get(item.orderId) ??
                localToRemoteIdRef.current.get(item.orderId) ??
                item.orderId;
              await remoteUpdateStatusApi(targetUrl, targetToken, targetOrderId, item.status);
            } else if (item.type === 'add_order_items') {
              const targetOrderId =
                localToRemoteOrderId.get(item.orderId) ??
                localToRemoteIdRef.current.get(item.orderId) ??
                item.orderId;
              const addRes = await remoteAddOrderItemsApi(targetUrl, targetToken, {
                orderId: targetOrderId,
                items: item.items,
                notes: item.notes,
                paidNow: item.paidNow,
                autoPrint: false,
              });
              if (!addRes.ok) {
                remaining.push({ ...item, orderId: targetOrderId });
              }
            }
          } catch {
            remaining.push(item);
            abortedOnNetwork = true;
          }
        }
        writeOfflineSyncQueue(remaining);
        setPendingSyncQueue(remaining);
      } finally {
        flushingQueueRef.current = false;
      }
    },
    []
  );

  const applyRemoteOrdersSnapshot = useCallback(
    (remoteOrders: PosOrder[], activeMenuList: MenuProduct[]) => {
      const visibleRemoteOrders = remoteOrders.map((o) => ({
        ...o,
        items: (Array.isArray(o.items) ? o.items : []).map((it) => {
          if (it.category && it.category.toUpperCase() !== 'ITEMS') return it;
          const match = activeMenuList.find(
            (m) => m.name.trim().toLowerCase() === (it.name || '').trim().toLowerCase()
          );
          return match ? { ...it, category: match.category } : it;
        }),
      }));
      if (hasBaselineSyncRef.current) {
        const incomingOnline = visibleRemoteOrders.filter(
          (o) =>
            (o.source === 'WHATSAPP' || o.source === 'WEB' || o.source === 'MOBILE_APP') &&
            !seenOrderIdsRef.current.has(o.id)
        );
        incomingOnline.slice(0, 3).forEach((o) => pushOnlineOrderToast(o));
      }
      visibleRemoteOrders.forEach((o) => seenOrderIdsRef.current.add(o.id));
      hasBaselineSyncRef.current = true;

      const unsyncedCreateIds = new Set(
        readOfflineSyncQueue()
          .filter(
            (i): i is Extract<OfflineSyncItem, { type: 'create_order' }> =>
              i.type === 'create_order'
          )
          .map((i) => i.localOrderId)
      );
      setOrders((prev) => {
        const prevById = new Map(prev.map((p) => [p.id, p]));
        const mergedRemote = visibleRemoteOrders.map((ro) => {
          const existing = prevById.get(ro.id);
          if (!existing) return ro;
          return {
            ...ro,
            cashierName: ro.cashierName || existing.cashierName || null,
            collectedBy:
              ro.paymentStatus === 'Paid'
                ? ro.collectedBy || existing.collectedBy || null
                : ro.collectedBy || null,
            collectedById:
              ro.paymentStatus === 'Paid'
                ? ro.collectedById ?? existing.collectedById ?? null
                : ro.collectedById ?? null,
          };
        });
        if (unsyncedCreateIds.size > 0) {
          const pendingLocalOrders = prev.filter((o) => unsyncedCreateIds.has(o.id));
          return [...pendingLocalOrders, ...mergedRemote];
        }
        return mergedRemote;
      });
    },
    [pushOnlineOrderToast]
  );

  // Ultra-fast background sync: fetches ONLY orders + print queue (never re-queries menu/customers/tables)
  const syncLiveOrders = useCallback(
    async (serverUrlOverride?: string, tokenOverride?: string) => {
      if (mutatingOrdersRef.current) return;
      const targetUrl = serverUrlOverride || bridgeSettings.serverUrl;
      const targetToken = tokenOverride || bridgeSettings.bridgeToken;
      if (!targetUrl || !targetToken) {
        setSyncError('Sign in with your live agha.pizza staff account to sync remote live orders.');
        return;
      }
      if (!navigator.onLine) {
        setIsOnline(false);
        return;
      }
      lastSyncAtRef.current = Date.now();
      setSyncing(true);
      try {
        await flushOfflineQueue(targetUrl, targetToken);
        const res = await fetchLiveOrdersApi(targetUrl, targetToken);
        if (res.ok) {
          setIsOnline(true);
          setSyncError(null);
          if (res.orders) {
            applyRemoteOrdersSnapshot(res.orders, menu);
          }
          if (res.printQueue) {
            setPrintQueue((prev) => mergeRemotePrintQueue(prev, res.printQueue!));
            if (
              bridgeSettings.autoPrintEnabled !== false &&
              res.printQueue.some((j) => j.status === 'queued') &&
              window.aghaDesktop?.triggerPollNow
            ) {
              void window.aghaDesktop.triggerPollNow();
            }
          }
          setLastMenuSync(
            new Date().toLocaleTimeString('en-PK', {
              timeZone: 'Asia/Karachi',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            })
          );
        } else {
          setSyncError(res.error || 'Could not fetch live orders from agha.pizza.');
        }
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Live orders sync failed.');
      } finally {
        setSyncing(false);
      }
    },
    [
      applyRemoteOrdersSnapshot,
      bridgeSettings.bridgeToken,
      bridgeSettings.serverUrl,
      flushOfflineQueue,
      menu,
      mergeRemotePrintQueue,
    ]
  );

  const syncFromServer = useCallback(
    async (serverUrlOverride?: string, tokenOverride?: string) => {
      if (mutatingOrdersRef.current) return;
      const targetUrl = serverUrlOverride || bridgeSettings.serverUrl;
      const targetToken = tokenOverride || bridgeSettings.bridgeToken;
      if (!targetUrl || !targetToken || !navigator.onLine) return;
      lastSyncAtRef.current = Date.now();
      lastFullSyncAtRef.current = Date.now();
      setSyncing(true);
      try {
        await flushOfflineQueue(targetUrl, targetToken);
        const hasDealsInCache = menu.some(
          (m) => m.isDeal || m.category.toLowerCase() === 'deals'
        );
        const skipMenu =
          menuDownloadedRef.current && menu.length > 0 && hasDealsInCache;
        const res = await fetchBootstrapApi(targetUrl, targetToken, false, skipMenu);
        if (res.ok) {
          setIsOnline(true);
          setSyncError(null);
          const activeMenuList =
            res.products && res.products.length > 0 ? res.products : menu;
          if (res.orders) {
            applyRemoteOrdersSnapshot(res.orders, activeMenuList);
          }
          if (res.customers) setCustomers(res.customers);
          if (res.riders) setRiders(res.riders);
          if (res.riderLocations) setRiderLocations(res.riderLocations);
          if (res.staff) setStaffList(res.staff);
          if (typeof res.shopIsOpen === 'boolean') setShopIsOpen(res.shopIsOpen);
          if (
            res.products &&
            res.products.length > 0 &&
            (!menuDownloadedRef.current || menu.length === 0 || !hasDealsInCache)
          ) {
            setMenu(res.products);
            warmProductImageUrls(
              res.products.map((p) => p.image).filter((u): u is string => Boolean(u))
            );
            menuDownloadedRef.current = true;
            try {
              localStorage.setItem('agha_pos_menu_downloaded_v1', 'true');
            } catch {}
          } else if (res.deals && res.deals.length > 0) {
            setMenu((prev) => {
              const nonDeals = prev.filter((p) => !p.isDeal);
              return [...nonDeals, ...res.deals!];
            });
          }
          if (res.printQueue) {
            setPrintQueue((prev) => mergeRemotePrintQueue(prev, res.printQueue!));
            if (
              bridgeSettings.autoPrintEnabled !== false &&
              res.printQueue.some((j) => j.status === 'queued') &&
              window.aghaDesktop?.triggerPollNow
            ) {
              void window.aghaDesktop.triggerPollNow();
            }
          }
          // Only adopt non-placeholder server printer names when NO local printers exist and NOT in Desktop (Desktop auto-detects real Windows printers)
          const cleanServerPrinter = (raw?: string) => {
            const t = (raw || '').trim();
            const low = t.toLowerCase();
            if (
              !t ||
              low === 'xp-80c kitchen' ||
              low === 'xp-80c counter' ||
              low === 'default printer' ||
              low === 'windows default'
            ) {
              return '';
            }
            return t;
          };
          const srvK = cleanServerPrinter(res.kitchenPrinterName);
          const srvR = cleanServerPrinter(res.cashierPrinterName);
          if ((srvK || srvR) && !window.aghaDesktop) {
            setBridgeSettings((prev) => {
              const hasLocalK = (prev.kitchenPrinters && prev.kitchenPrinters.length > 0) || Boolean(prev.kitchenPrinterName);
              const hasLocalR = (prev.receiptPrinters && prev.receiptPrinters.length > 0) || Boolean(prev.cashierPrinterName);
              if (hasLocalK && hasLocalR) return prev;
              const nextK = hasLocalK ? prev.kitchenPrinters || (prev.kitchenPrinterName ? [prev.kitchenPrinterName] : []) : (srvK ? [srvK] : []);
              const nextR = hasLocalR ? prev.receiptPrinters || (prev.cashierPrinterName ? [prev.cashierPrinterName] : []) : (srvR ? [srvR] : []);
              return {
                ...prev,
                kitchenPrinters: nextK,
                receiptPrinters: nextR,
                kitchenPrinterName: nextK[0] || '',
                cashierPrinterName: nextR[0] || '',
              };
            });
          }
          setLastMenuSync(
            new Date().toLocaleTimeString('en-PK', {
              timeZone: 'Asia/Karachi',
              hour: '2-digit',
              minute: '2-digit',
              hour12: true,
            })
          );
        } else {
          setSyncError(res.error || 'Could not sync with agha.pizza.');
        }
      } catch (err) {
        setSyncError(err instanceof Error ? err.message : 'Server unreachable — using local cache.');
      } finally {
        setSyncing(false);
      }
    },
    [
      applyRemoteOrdersSnapshot,
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      flushOfflineQueue,
      menu,
      mergeRemotePrintQueue,
    ]
  );

  useEffect(() => {
    syncLiveOrdersRef.current = () => syncLiveOrders();
    syncFromServerRef.current = () => syncFromServer();
  }, [syncLiveOrders, syncFromServer]);

  const refreshMenuAndImages = useCallback(async () => {
    const targetUrl = bridgeSettings.serverUrl;
    const targetToken = bridgeSettings.bridgeToken;
    if (!targetUrl || !targetToken) {
      warmProductImageUrls(
        menu.map((item) => item.image).filter((u): u is string => Boolean(u)),
        true
      );
      setMenuSyncNotice('Connect to agha.pizza with your staff login to fetch updated server images.');
      setTimeout(() => setMenuSyncNotice(null), 3500);
      return;
    }
    setMenuRefreshing(true);
    setMenuSyncNotice(null);
    try {
      const res = await fetchMenuApi(targetUrl, targetToken, true);
      if (res.ok && res.products && res.products.length > 0) {
        setMenu(res.products);
        warmProductImageUrls(
          res.products.map((p) => p.image).filter((u): u is string => Boolean(u)),
          true
        );
        menuDownloadedRef.current = true;
        try {
          localStorage.setItem('agha_pos_menu_downloaded_v1', 'true');
        } catch {}
        setLastMenuSync(
          new Date().toLocaleTimeString('en-PK', {
            timeZone: 'Asia/Karachi',
            hour: '2-digit',
            minute: '2-digit',
            hour12: true,
          })
        );
        setMenuSyncNotice(`Downloaded ${res.products.length} products & images offline from agha.pizza.`);
      } else {
        setMenuSyncNotice(res.error || 'Could not load products from pos-desktop.php?action=menu.');
      }
    } catch {
      setMenuSyncNotice('Offline or network error — using locally saved products & images.');
    } finally {
      setMenuRefreshing(false);
      setTimeout(() => setMenuSyncNotice(null), 3500);
    }
  }, [bridgeSettings.serverUrl, bridgeSettings.bridgeToken, menu]);

  const enqueuePrintJob = (order: PosOrder, kind: 'kot' | 'receipt', kotBadge?: string) => {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const enrichedOrder: PosOrder = {
      ...order,
      items: order.items.map((it) => {
        if (it.category && it.category.toUpperCase() !== 'ITEMS') return it;
        const found = menu.find(
          (m) => m.name.trim().toLowerCase() === it.name.trim().toLowerCase()
        );
        return found ? { ...it, category: found.category } : it;
      }),
    };

    const rolePrinters =
      kind === 'kot'
        ? bridgeSettings.kitchenPrinters?.length
          ? bridgeSettings.kitchenPrinters
          : bridgeSettings.kitchenPrinterName
          ? [bridgeSettings.kitchenPrinterName]
          : []
        : bridgeSettings.receiptPrinters?.length
        ? bridgeSettings.receiptPrinters
        : bridgeSettings.cashierPrinterName
        ? [bridgeSettings.cashierPrinterName]
        : [];

    const targetLabel = rolePrinters.length > 0 ? rolePrinters.join(', ') : 'Windows Default';
    const cashier = order.cashierName || session?.username || 'CASHIER';
    const sentBy =
      enrichedOrder.source === 'WAITER'
        ? enrichedOrder.waiterName || 'Waiter'
        : enrichedOrder.source === 'MOBILE_APP'
        ? 'Mobile App'
        : enrichedOrder.source === 'WEB'
        ? 'Website'
        : enrichedOrder.source === 'WHATSAPP'
        ? 'WhatsApp'
        : session?.username || enrichedOrder.cashierName || 'CASHIER';
    const lines = buildTicketLines(enrichedOrder, kind, bridgeSettings, cashier, kotBadge);
    const html = buildThermalTicketHtml(enrichedOrder, kind, bridgeSettings, {
      cashierName: cashier,
      logoDataUrl: '__AGHA_LOGO__',
      paperWidthMm: bridgeSettings.paperWidthMm,
      kotBadge,
    });

    const job: PrintQueueJob = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      orderId: enrichedOrder.id,
      orderNumber: enrichedOrder.orderNumber,
      kind,
      source: enrichedOrder.source,
      printerName: targetLabel,
      status: bridgeSettings.autoPrintEnabled ? 'printed' : 'queued',
      lines,
      sentBy,
      paperWidthMm: bridgeSettings.paperWidthMm,
      orderSnapshot: enrichedOrder,
      createdAt: now,
      completedAt: bridgeSettings.autoPrintEnabled ? now : undefined,
    };
    setPrintQueue((prev) => [job, ...prev].slice(0, 60));

    // If running inside Agha POS Desktop App, print directly & silently on EVERY active printer assigned to this role
    if (window.aghaDesktop?.printTicket) {
      const dispatchTargets = rolePrinters.length > 0 ? rolePrinters : [''];
      for (const pName of dispatchTargets) {
        void window.aghaDesktop.printTicket({
          kind,
          printer_name: pName || undefined,
          paper_width_mm: bridgeSettings.paperWidthMm,
          lines,
          html,
        });
      }
    }
  };

  const handlePrintShiftReport = (paperWidthMm: 58 | 80 = 58) => {
    const now = new Date().toISOString().slice(0, 19).replace('T', ' ');
    const cashier = session?.username || 'MANAGER';
    const rolePrinters = bridgeSettings.receiptPrinters?.length
      ? bridgeSettings.receiptPrinters
      : bridgeSettings.cashierPrinterName
      ? [bridgeSettings.cashierPrinterName]
      : [];
    const targetLabel = rolePrinters.length > 0 ? rolePrinters.join(', ') : 'Windows Default';

    const lines = buildShiftReportLines(orders, bridgeSettings, {
      cashierName: cashier,
      paperWidthMm,
    });
    const electronHtml = buildShiftReportThermalHtml(orders, bridgeSettings, {
      cashierName: cashier,
      logoDataUrl: '__AGHA_LOGO__',
      paperWidthMm,
    });
    const browserHtml = buildShiftReportThermalHtml(orders, bridgeSettings, {
      cashierName: cashier,
      logoDataUrl: logoSrc,
      paperWidthMm,
    });

    const job: PrintQueueJob = {
      id: Date.now() + Math.floor(Math.random() * 1000),
      orderId: 0,
      orderNumber: `Z-REPORT-${paperWidthMm}MM`,
      kind: 'receipt',
      source: 'POS',
      printerName: targetLabel,
      status: 'printed',
      lines,
      sentBy: cashier,
      paperWidthMm,
      htmlPreview: browserHtml,
      createdAt: now,
      completedAt: now,
    };
    setPrintQueue((prev) => [job, ...prev].slice(0, 60));

    if (window.aghaDesktop?.printTicket) {
      const dispatchTargets = rolePrinters.length > 0 ? rolePrinters : [''];
      for (const pName of dispatchTargets) {
        void window.aghaDesktop.printTicket({
          kind: 'receipt',
          printer_name: pName || undefined,
          paper_width_mm: paperWidthMm,
          lines,
          html: electronHtml,
        });
      }
      return;
    }

    const iframe = document.createElement('iframe');
    iframe.style.position = 'fixed';
    iframe.style.right = '0';
    iframe.style.bottom = '0';
    iframe.style.width = '0';
    iframe.style.height = '0';
    iframe.style.border = '0';
    iframe.setAttribute('aria-hidden', 'true');

    const cleanup = () => {
      if (iframe.parentNode) {
        iframe.parentNode.removeChild(iframe);
      }
    };

    iframe.onload = () => {
      try {
        const win = iframe.contentWindow;
        if (win) {
          win.addEventListener('afterprint', cleanup, { once: true });
          win.focus();
          win.print();
        }
      } catch {
        window.print();
      }
      setTimeout(cleanup, 15000);
    };

    document.body.appendChild(iframe);
    iframe.srcdoc = browserHtml;
  };

  const upsertCustomerFromOrder = (name: string, phone: string, address: string) => {
    const cleanPhone = phone.replace(/[^0-9+]/g, '');
    if (!cleanPhone) return;
    const now = new Date().toISOString().slice(0, 16).replace('T', ' ');
    setCustomers((prev) => {
      const idx = prev.findIndex(
        (c) => c.phone.replace(/\D/g, '') === cleanPhone.replace(/\D/g, '')
      );
      if (idx >= 0) {
        const updated = [...prev];
        updated[idx] = {
          ...updated[idx],
          name: name || updated[idx].name,
          lastAddress: address || updated[idx].lastAddress,
          totalOrders: updated[idx].totalOrders + 1,
          lastOrderAt: now,
        };
        return updated;
      }
      return [
        {
          id: Date.now(),
          name: name || 'Customer',
          phone: cleanPhone,
          lastAddress: address,
          totalOrders: 1,
          lastOrderAt: now,
        },
        ...prev,
      ];
    });
  };

  const handleCreateOrder = (payload: {
    serviceType: OrderServiceType;
    tableNumber?: string;
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
    riderId: number | null;
    discount: number;
    deliveryCharge: number;
    notes: string;
    paidNow: boolean;
    printMode: 'kot' | 'receipt' | 'both' | 'none';
    items: CartItem[];
  }): PosOrder => {
    const nextSeq = orders.length + 1;
    const orderNumber = `AGH-${String(nextSeq).padStart(3, '0')}`;
    const subtotal = payload.items.reduce((s, i) => s + i.unitPrice * i.qty, 0);
    const grandTotal = Math.max(0, subtotal - payload.discount) + payload.deliveryCharge;
    const riderObj = payload.riderId
      ? riders.find((r) => r.id === payload.riderId) || null
      : null;

    const printKot = payload.printMode === 'kot' || payload.printMode === 'both';
    const printReceipt = payload.printMode === 'receipt' || payload.printMode === 'both';

    const localOrderId = Date.now();
    const newOrder: PosOrder = {
      id: localOrderId,
      orderNumber,
      serviceType: payload.serviceType,
      source: 'POS',
      status: 'Confirmed',
      paymentStatus: payload.paidNow ? 'Paid' : 'Unpaid',
      paymentMethod: payload.paidNow
        ? 'Cash'
        : payload.serviceType === 'DELIVERY'
        ? 'COD'
        : 'At counter',
      tableNumber: payload.tableNumber,
      customerName: payload.customerName,
      customerPhone: payload.customerPhone,
      deliveryAddress: payload.deliveryAddress,
      riderId: riderObj ? riderObj.id : null,
      riderName: riderObj ? riderObj.name : null,
      riderStatus: riderObj ? 'Assigned' : null,
      cashierName: session?.username || 'CASHIER',
      collectedBy: payload.paidNow ? session?.username || 'CASHIER' : null,
      collectedById: payload.paidNow ? session?.id || null : null,
      items: payload.items.map((i) => ({
        name: i.name,
        category: i.isDeal ? 'Deals' : menu.find((m) => m.id === i.productId)?.category || 'ITEMS',
        sizeName: i.sizeName,
        qty: i.qty,
        unitPrice: i.unitPrice,
        lineTotal: i.unitPrice * i.qty,
        options: i.extraTopping ? 'Extra Cheese' : undefined,
        note: i.note,
      })),
      subtotal,
      discount: payload.discount,
      deliveryCharge: payload.deliveryCharge,
      grandTotal,
      notes: payload.notes,
      kotSent: printKot,
      kotPrintCount: printKot ? 1 : 0,
      receiptPrintCount: printReceipt ? 1 : 0,
      createdAt: formatKarachiBillStamp(),
    };

    seenOrderIdsRef.current.add(newOrder.id);
    setOrders((prev) => [newOrder, ...prev]);
    upsertCustomerFromOrder(
      payload.customerName,
      payload.customerPhone,
      payload.deliveryAddress
    );

    if (printKot) {
      enqueuePrintJob(newOrder, 'kot');
    }
    if (printReceipt) {
      enqueuePrintJob(newOrder, 'receipt');
    }

    if (bridgeSettings.bridgeToken) {
      // PC POS already printed locally above — never enqueue duplicate remote print jobs on agha.pizza
      const remotePayload = {
        source: 'POS' as const,
        cashierId: session?.id || 0,
        cashierName: session?.username || 'CASHIER',
        collectedBy: payload.paidNow ? session?.username || 'CASHIER' : '',
        serviceType: payload.serviceType,
        tableNumber: payload.tableNumber,
        customerName: payload.customerName,
        customerPhone: payload.customerPhone,
        deliveryAddress: payload.deliveryAddress,
        riderId: payload.riderId,
        discount: payload.discount,
        deliveryCharge: payload.deliveryCharge,
        notes: payload.notes,
        paidNow: payload.paidNow,
        autoPrint: false,
        items: payload.items,
      };
      const offlineQueueEntry: OfflineSyncItem = {
        id: `ord-${localOrderId}`,
        type: 'create_order',
        createdAt: newOrder.createdAt,
        localOrderId,
        payload: remotePayload,
      };
      if (!navigator.onLine) {
        enqueueOfflineAction(offlineQueueEntry);
      } else {
        remoteCreateOrderApi(bridgeSettings.serverUrl, bridgeSettings.bridgeToken, remotePayload)
          .then((res) => {
            if (res.ok && res.order_id) {
              const serverId = Number(res.order_id);
              const serverNum = res.order_number || orderNumber;
              localToRemoteIdRef.current.set(localOrderId, serverId);
              seenOrderIdsRef.current.add(serverId);
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === localOrderId
                    ? { ...o, id: serverId, orderNumber: serverNum }
                    : o
                )
              );
              const lateRiderId = pendingRiderForLocalRef.current.get(localOrderId);
              if (lateRiderId) {
                pendingRiderForLocalRef.current.delete(localOrderId);
                void remoteAssignRiderApi(
                  bridgeSettings.serverUrl,
                  bridgeSettings.bridgeToken,
                  serverId,
                  lateRiderId
                ).then((aRes) => {
                  if (!aRes.ok) {
                    setSyncError(aRes.error || 'Could not assign rider on server.');
                  }
                });
              }
            } else if (!res.ok) {
              setSyncError(res.error || 'POS bill saved locally — pending server sync.');
              enqueueOfflineAction(offlineQueueEntry);
            }
          })
          .catch((err) => {
            setSyncError(err instanceof Error ? err.message : 'POS bill queued for offline sync.');
            enqueueOfflineAction(offlineQueueEntry);
          });
      }
    }

    return newOrder;
  };

  const handleAddItemsToOrder = (
    orderId: number,
    payload: {
      items: CartItem[];
      notes: string;
      paidNow: boolean;
      printMode: 'kot' | 'receipt';
    }
  ): PosOrder | null => {
    const resolvedId = localToRemoteIdRef.current.get(orderId) ?? orderId;
    const target = orders.find((o) => o.id === resolvedId || o.id === orderId);
    if (!target || payload.items.length === 0) return null;

    const addedOrderItems = payload.items.map((i) => ({
      name: i.name,
      category: i.isDeal ? 'Deals' : menu.find((m) => m.id === i.productId)?.category || 'ITEMS',
      sizeName: i.sizeName,
      qty: i.qty,
      unitPrice: i.unitPrice,
      lineTotal: i.unitPrice * i.qty,
      options: i.extraTopping ? 'Extra Cheese' : undefined,
      note: i.note,
    }));
    const addedSubtotal = addedOrderItems.reduce((s, it) => s + it.lineTotal, 0);
    const nextSubtotal = (target.subtotal || target.grandTotal) + addedSubtotal;
    const nextGrandTotal = Math.max(0, nextSubtotal - target.discount) + target.deliveryCharge;
    const mergedNotes = payload.notes
      ? target.notes
        ? `${target.notes} | + ${payload.notes}`
        : payload.notes
      : target.notes;

    const updatedOrder: PosOrder = {
      ...target,
      items: [...target.items, ...addedOrderItems],
      subtotal: nextSubtotal,
      grandTotal: nextGrandTotal,
      notes: mergedNotes,
      paymentStatus: payload.paidNow ? 'Paid' : target.paymentStatus,
      paymentMethod: payload.paidNow ? 'Cash' : target.paymentMethod,
      collectedBy: payload.paidNow
        ? target.collectedBy || session?.username || 'CASHIER'
        : target.collectedBy,
      collectedById: payload.paidNow
        ? target.collectedById ?? session?.id ?? null
        : target.collectedById,
      kotPrintCount:
        payload.printMode === 'kot' ? target.kotPrintCount + 1 : target.kotPrintCount,
      receiptPrintCount:
        payload.printMode === 'receipt'
          ? target.receiptPrintCount + 1
          : target.receiptPrintCount,
    };

    setOrders((prev) =>
      prev.map((o) => (o.id === resolvedId || o.id === orderId ? updatedOrder : o))
    );

    if (payload.printMode === 'kot') {
      enqueuePrintJob(
        {
          ...updatedOrder,
          items: addedOrderItems,
          notes: payload.notes || updatedOrder.notes,
        },
        'kot',
        'ADD-ON'
      );
    } else {
      enqueuePrintJob(updatedOrder, 'receipt');
    }

    if (bridgeSettings.bridgeToken) {
      const queueEntry: OfflineSyncItem = {
        id: `add-items-${resolvedId}-${Date.now()}`,
        type: 'add_order_items',
        createdAt: formatKarachiBillStamp(),
        orderId: resolvedId,
        items: payload.items,
        notes: payload.notes,
        paidNow: payload.paidNow,
        autoPrint: false,
      };
      if (!navigator.onLine || resolvedId > 2147483647) {
        enqueueOfflineAction(queueEntry);
      } else {
        mutatingOrdersRef.current = true;
        remoteAddOrderItemsApi(bridgeSettings.serverUrl, bridgeSettings.bridgeToken, {
          orderId: resolvedId,
          items: payload.items,
          notes: payload.notes,
          paidNow: payload.paidNow,
          autoPrint: false,
        })
          .then((res) => {
            if (res.ok && res.order) {
              setSyncError(null);
              setOrders((prev) =>
                prev.map((o) =>
                  o.id === resolvedId || o.id === orderId ? res.order! : o
                )
              );
            } else if (!res.ok) {
              setSyncError(res.error || 'Could not update order on server — queued.');
              enqueueOfflineAction(queueEntry);
            }
          })
          .catch(() => {
            enqueueOfflineAction(queueEntry);
          })
          .finally(() => {
            mutatingOrdersRef.current = false;
          });
      }
    }

    return updatedOrder;
  };

  const handleAssignRider = (orderId: number, riderId: number) => {
    const resolvedId = localToRemoteIdRef.current.get(orderId) ?? orderId;
    const rider = riders.find((r) => r.id === riderId);
    if (!rider) return;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === resolvedId || o.id === orderId
          ? {
              ...o,
              riderId: rider.id,
              riderName: rider.name,
              riderStatus: 'Assigned',
              status: o.status === 'Pending' ? 'Confirmed' : o.status,
            }
          : o
      )
    );
    if (bridgeSettings.bridgeToken) {
      // If order is still a temporary local timestamp ID waiting on create_order response, defer until server ID returns
      if (resolvedId > 2147483647 && !localToRemoteIdRef.current.has(orderId)) {
        pendingRiderForLocalRef.current.set(orderId, riderId);
        return;
      }
      const queueEntry: OfflineSyncItem = {
        id: `rider-${resolvedId}-${Date.now()}`,
        type: 'assign_rider',
        createdAt: formatKarachiBillStamp(),
        orderId: resolvedId,
        riderId,
      };
      if (!navigator.onLine) {
        enqueueOfflineAction(queueEntry);
      } else {
        mutatingOrdersRef.current = true;
        remoteAssignRiderApi(bridgeSettings.serverUrl, bridgeSettings.bridgeToken, resolvedId, riderId)
          .then((res) => {
            if (!res.ok) {
              setSyncError(res.error || 'Could not assign rider on server.');
            } else {
              setSyncError(null);
            }
          })
          .catch(() => enqueueOfflineAction(queueEntry))
          .finally(() => {
            mutatingOrdersRef.current = false;
          });
      }
    }
  };

  const handlePrintOrder = (order: PosOrder, kind: 'kot' | 'receipt') => {
    enqueuePrintJob(order, kind);
    setOrders((prev) =>
      prev.map((o) =>
        o.id === order.id
          ? {
              ...o,
              kotPrintCount: kind === 'kot' ? o.kotPrintCount + 1 : o.kotPrintCount,
              receiptPrintCount:
                kind === 'receipt' ? o.receiptPrintCount + 1 : o.receiptPrintCount,
            }
          : o
      )
    );
  };

  const handleTakePayment = (orderId: number) => {
    const resolvedId = localToRemoteIdRef.current.get(orderId) ?? orderId;
    const collectorName = session?.username || 'CASHIER';
    const collectorId = session?.id || undefined;
    setOrders((prev) =>
      prev.map((o) => {
        if (o.id !== resolvedId && o.id !== orderId) return o;
        const paidOrder: PosOrder = {
          ...o,
          paymentStatus: 'Paid',
          paymentMethod: 'Cash',
          collectedBy: collectorName,
          collectedById: collectorId ?? null,
          receiptPrintCount: o.receiptPrintCount + 1,
        };
        enqueuePrintJob(paidOrder, 'receipt');
        return paidOrder;
      })
    );
    if (bridgeSettings.bridgeToken) {
      const queueEntry: OfflineSyncItem = {
        id: `pay-${resolvedId}-${Date.now()}`,
        type: 'take_payment',
        createdAt: formatKarachiBillStamp(),
        orderId: resolvedId,
        collectedById: collectorId,
        collectedBy: collectorName,
      };
      if (!navigator.onLine) {
        enqueueOfflineAction(queueEntry);
      } else {
        remoteTakePaymentApi(
          bridgeSettings.serverUrl,
          bridgeSettings.bridgeToken,
          resolvedId,
          collectorId,
          collectorName
        ).catch(() => enqueueOfflineAction(queueEntry));
      }
    }
  };

  const handleUpdateStatus = (orderId: number, status: PosOrder['status']) => {
    const resolvedId = localToRemoteIdRef.current.get(orderId) ?? orderId;
    setOrders((prev) =>
      prev.map((o) =>
        o.id === resolvedId || o.id === orderId ? { ...o, status } : o
      )
    );
    if (bridgeSettings.bridgeToken) {
      const queueEntry: OfflineSyncItem = {
        id: `status-${resolvedId}-${Date.now()}`,
        type: 'update_status',
        createdAt: formatKarachiBillStamp(),
        orderId: resolvedId,
        status,
      };
      if (!navigator.onLine) {
        enqueueOfflineAction(queueEntry);
      } else {
        remoteUpdateStatusApi(bridgeSettings.serverUrl, bridgeSettings.bridgeToken, resolvedId, status).catch(
          () => enqueueOfflineAction(queueEntry)
        );
      }
    }
  };

  // Night Shift Close ONLY: deletes ALL orders together (single-order delete is disabled to prevent fraud)
  const handleNightClearOrders = async (): Promise<{ ok: boolean; message: string }> => {
    setOrders([]);
    setPrintQueue([]);
    seenOrderIdsRef.current.clear();
    writeOfflineSyncQueue([]);
    setPendingSyncQueue([]);

    if (bridgeSettings.serverUrl && bridgeSettings.bridgeToken && navigator.onLine) {
      mutatingOrdersRef.current = true;
      try {
        const res = await remoteNightCloseApi(
          bridgeSettings.serverUrl,
          bridgeSettings.bridgeToken,
          'delete_all'
        );
        if (res.ok) {
          return {
            ok: true,
            message:
              'All order history & print queue permanently deleted from POS & agha.pizza MySQL database! Saved Customers, Menu, and Riders remain intact.',
          };
        }
        return {
          ok: false,
          message: `Cleared locally on this POS, but agha.pizza returned: ${
            res.error ||
            'Upload updated pos-desktop.php to agha.pizza/admin/api/pos-desktop.php so MySQL deletes all order history permanently.'
          }`,
        };
      } catch (err) {
        return {
          ok: false,
          message: `Cleared locally, but agha.pizza could not be reached (${
            err instanceof Error ? err.message : 'network error'
          }).`,
        };
      } finally {
        mutatingOrdersRef.current = false;
      }
    }
    return {
      ok: true,
      message:
        'All local order history & print queue permanently cleared! Saved Customers, Menu, and Riders remain intact.',
    };
  };

  const handleSimulateMobileOrder = () => {
    const sampleCust = customers[0] || {
      id: 99,
      name: 'Mobile App Customer',
      phone: '03180233348',
      lastAddress: 'Main RCD Road, Hub Chowki',
      totalOrders: 1,
      lastOrderAt: '',
    };
    const nextSeq = orders.length + 1;
    const mobileOrder: PosOrder = {
      id: Date.now(),
      orderNumber: `AGH-${String(nextSeq).padStart(3, '0')}`,
      serviceType: 'DELIVERY',
      source: 'MOBILE_APP',
      status: 'Pending',
      paymentStatus: 'Unpaid',
      paymentMethod: 'COD',
      customerName: sampleCust.name,
      customerPhone: sampleCust.phone,
      deliveryAddress: sampleCust.lastAddress,
      riderId: null,
      riderName: null,
      riderStatus: null,
      items: [
        {
          name: 'Chicken Fajita Pizza',
          category: 'Pizza',
          sizeName: 'Medium',
          qty: 1,
          unitPrice: 1050,
          lineTotal: 1050,
        },
        { name: 'Koyla Special Chai', category: 'Koyla Special Tea', qty: 2, unitPrice: 120, lineTotal: 240 },
      ],
      subtotal: 1290,
      discount: 0,
      deliveryCharge: 100,
      grandTotal: 1390,
      notes: 'Mobile app test order',
      kotSent: true,
      kotPrintCount: 1,
      receiptPrintCount: 1,
      createdAt: formatKarachiBillStamp(),
    };
    seenOrderIdsRef.current.add(mobileOrder.id);
    setOrders((prev) => [mobileOrder, ...prev]);
    enqueuePrintJob(mobileOrder, 'kot');
    enqueuePrintJob(mobileOrder, 'receipt');
    pushOnlineOrderToast(mobileOrder);
  };

  const handleSaveCustomer = (c: { name: string; phone: string; lastAddress: string }) => {
    upsertCustomerFromOrder(c.name, c.phone, c.lastAddress);
  };

  const handleAddRider = async (name: string, phone: string) => {
    const tempId = Date.now();
    setRiders((prev) => [...prev, { id: tempId, name, phone, active: true }]);
    if (bridgeSettings.bridgeToken && navigator.onLine) {
      const res = await remoteAddRiderApi(
        bridgeSettings.serverUrl,
        bridgeSettings.bridgeToken,
        name,
        phone
      );
      if (res.ok && res.rider) {
        const savedRider = res.rider;
        setRiders((prev) => prev.map((r) => (r.id === tempId ? savedRider : r)));
      } else if (res.error) {
        setSyncError(res.error);
      }
    }
  };

  const handleToggleRider = async (riderId: number) => {
    setRiders((prev) =>
      prev.map((r) => (r.id === riderId ? { ...r, active: !r.active } : r))
    );
    if (bridgeSettings.bridgeToken && navigator.onLine && riderId <= 2147483647) {
      await remoteToggleRiderApi(
        bridgeSettings.serverUrl,
        bridgeSettings.bridgeToken,
        riderId
      );
    }
  };

  const handleCreateStaff = async (payload: {
    username: string;
    password: string;
    role: 'Cashier' | 'Rider' | 'Waiter' | 'Manager';
    displayName: string;
    phone: string;
  }): Promise<{ ok: boolean; message: string }> => {
    const res = await remoteCreateStaffApi(
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      payload
    );
    if (res.ok && res.staff) {
      setStaffList((prev) => [res.staff!, ...prev]);
      if (payload.role === 'Rider' && res.staff.riderId) {
        setRiders((prev) => [
          ...prev,
          {
            id: res.staff!.riderId!,
            name: payload.displayName || payload.username,
            phone: payload.phone,
            active: true,
          },
        ]);
      }
      return {
        ok: true,
        message: `Created ${payload.role} account "${payload.username}" on agha.pizza.`,
      };
    }
    return {
      ok: false,
      message: res.error || 'Could not create staff account.',
    };
  };

  const handleToggleStaff = async (staffId: number) => {
    const res = await remoteToggleStaffApi(
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      staffId
    );
    if (res.ok) {
      setStaffList((prev) =>
        prev.map((s) =>
          s.id === staffId ? { ...s, active: res.active ?? !s.active } : s
        )
      );
    }
  };

  const handleUploadProductImage = async (name: string, dataUrl: string) => {
    return remoteUploadProductImageApi(
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      name,
      dataUrl
    );
  };

  const handleSaveProduct = async (payload: {
    productId?: number;
    dealId?: number;
    isDeal?: boolean;
    name: string;
    category: string;
    description: string;
    basePrice: number;
    isPizza: boolean;
    image?: string;
    sizes?: ProductSize[];
  }): Promise<{ ok: boolean; message: string }> => {
    const res = await remoteSaveProductApi(
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      payload
    );
    if (res.ok) {
      if (res.products && res.products.length > 0) {
        setMenu(res.products);
      }
      return {
        ok: true,
        message: `Saved "${payload.name}" to agha.pizza menu.`,
      };
    }
    return {
      ok: false,
      message: res.error || 'Could not save menu item.',
    };
  };

  const handleToggleShopOpen = async (
    nextOpen: boolean
  ): Promise<{ ok: boolean; message: string }> => {
    const res = await remoteSetShopStatusApi(
      bridgeSettings.serverUrl,
      bridgeSettings.bridgeToken,
      nextOpen
    );
    if (res.ok) {
      const resolved = res.shopIsOpen ?? nextOpen;
      setShopIsOpen(resolved);
      return {
        ok: true,
        message: resolved
          ? 'Shop is now OPEN — Waiter, Cashier, and Rider apps can sign in.'
          : 'Shop is now CLOSED — all Waiter, Cashier, and Rider apps will sign out.',
      };
    }
    return {
      ok: false,
      message: res.error || 'Could not update shop lock status.',
    };
  };

  const refreshRiderLocations = useCallback(async () => {
    if (!bridgeSettings.serverUrl || !bridgeSettings.bridgeToken || !navigator.onLine) return;
    setRefreshingLocations(true);
    try {
      const res = await fetchRiderLocationsApi(
        bridgeSettings.serverUrl,
        bridgeSettings.bridgeToken
      );
      if (res.ok) {
        setRiderLocations(res.locations);
      }
    } finally {
      setRefreshingLocations(false);
    }
  }, [bridgeSettings.serverUrl, bridgeSettings.bridgeToken]);

  useEffect(() => {
    if (!session || activeTab !== 'delivery' || !bridgeSettings.bridgeToken) return;
    void refreshRiderLocations();
    const timer = window.setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void refreshRiderLocations();
      }
    }, 5000);
    return () => window.clearInterval(timer);
  }, [session, activeTab, bridgeSettings.bridgeToken, refreshRiderLocations]);

  if (!session) {
    return (
      <LoginPage
        defaultServerUrl={bridgeSettings.serverUrl}
        theme={theme}
        initialError={loginBannerError}
        onSetTheme={setTheme}
        onLoginSuccess={({
          session: nextSession,
          bridgeToken,
          kitchenPrinterName,
          cashierPrinterName,
        }) => {
          setLoginBannerError(null);
          setSession(nextSession);
          const cleanName = (raw?: string) => {
            const t = (raw || '').trim();
            const low = t.toLowerCase();
            return !t || low === 'xp-80c kitchen' || low === 'xp-80c counter' || low === 'default printer'
              ? ''
              : t;
          };
          const cleanK = cleanName(kitchenPrinterName);
          const cleanR = cleanName(cashierPrinterName);
          const nextSettings: PrinterBridgeSettings = {
            ...bridgeSettings,
            serverUrl: nextSession.serverUrl || bridgeSettings.serverUrl,
            bridgeToken: bridgeToken || bridgeSettings.bridgeToken,
            autoPrintEnabled: true,
            kitchenPrinterName: bridgeSettings.kitchenPrinterName || cleanK,
            cashierPrinterName: bridgeSettings.cashierPrinterName || cleanR,
          };
          setBridgeSettings(nextSettings);
          if (nextSettings.bridgeToken) {
            void syncFromServer(nextSettings.serverUrl, nextSettings.bridgeToken);
          }
        }}
      />
    );
  }

  const handleSelectNav = (tab: PosTab) => {
    setActiveTab(tab);
    setMobileMenuOpen(false);
    if (
      (tab === 'orders' || tab === 'bills' || tab === 'manager' || tab === 'delivery' || tab === 'reports') &&
      bridgeSettings.bridgeToken &&
      navigator.onLine &&
      Date.now() - lastSyncAtRef.current >= 4000
    ) {
      void syncLiveOrders();
    }
  };

  const activeNavLabel = ALL_NAV_ITEMS.find((i) => i.id === activeTab)?.label || 'POS Billing';

  return (
    <div className="min-h-screen bg-slate-100/75 dark:bg-zinc-950 text-slate-900 dark:text-zinc-100 flex flex-col transition-colors duration-300">
      {gmpQuotaExceeded && (
        <div className="bg-amber-50 border-b border-amber-200 text-amber-900 px-4 py-2.5 text-xs md:text-sm text-center sticky top-0 z-50 shadow-sm">
          <span>
            Google Maps Platform quota reached. If you are the app owner, visit{' '}
            <a
              href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
              target="_blank"
              rel="noopener noreferrer"
              className="underline font-semibold text-amber-950 hover:text-amber-800"
            >
              maps developer site
            </a>{' '}
            for instructions to update your account.
          </span>
        </div>
      )}
      <div className="flex flex-1 flex-col md:flex-row min-h-0">
      {/* Slim mobile bar (< 768px only) */}
      <div className="flex h-14 items-center justify-between border-b border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-4 md:hidden">
        <div className="flex items-center gap-2.5 min-w-0">
          <button
            type="button"
            onClick={() => setMobileMenuOpen(true)}
            aria-label="Open navigation sidebar"
            className="btn-secondary btn-sm px-2"
          >
            <Menu className="h-4 w-4" strokeWidth={1.75} />
          </button>
          <img
            src={logoSrc}
            alt="Agha Pizza Logo"
            decoding="async"
            className="h-8 w-8 rounded-lg object-contain bg-white p-0.5 border border-slate-200 dark:border-zinc-800 shrink-0"
          />
          <span className="font-display text-sm font-bold tracking-tight truncate">
            {activeNavLabel}
          </span>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
            aria-label="Switch theme"
            className="btn-secondary btn-sm px-2"
          >
            {theme === 'light' ? (
              <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
            ) : (
              <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
            )}
          </button>
        </div>
      </div>

      {/* Mobile drawer backdrop */}
      {mobileMenuOpen && (
        <div
          onClick={() => setMobileMenuOpen(false)}
          className="fixed inset-0 z-40 bg-slate-950/40 backdrop-blur-[1px] md:hidden"
        />
      )}

      {/* Clean Permanent Vertical Left Sidebar */}
      <aside
        className={`${
          mobileMenuOpen ? 'fixed inset-y-0 left-0 z-50 flex' : 'hidden md:flex'
        } ${
          sidebarCollapsed ? 'md:w-[76px]' : 'w-[248px]'
        } shrink-0 border-r border-slate-200/80 dark:border-zinc-800/90 bg-white dark:bg-zinc-950 shadow-[4px_0_24px_-12px_rgba(15,23,42,0.06)] dark:shadow-[4px_0_24px_-12px_rgba(0,0,0,0.5)] md:sticky md:top-0 md:h-screen flex-col justify-between transition-all duration-200`}
      >
        <div className="flex flex-col min-h-0 flex-1">
          <div
            className={`flex h-16 shrink-0 items-center border-b border-slate-200/80 dark:border-zinc-800/90 ${
              sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-4'
            }`}
          >
            <div className="flex items-center gap-2.5 min-w-0">
              <img
                src={logoSrc}
                alt="Agha Pizza Logo"
                decoding="async"
                className="h-9 w-9 shrink-0 rounded-lg object-contain bg-white p-0.5 border border-slate-200 dark:border-zinc-800"
              />
              {!sidebarCollapsed && (
                <div className="min-w-0">
                  <span className="block font-display text-[16px] font-bold tracking-[-0.025em] text-slate-900 dark:text-zinc-50 whitespace-nowrap truncate">
                    Agha POS
                  </span>
                  <span className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate">
                    agha.pizza
                  </span>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              aria-label="Close sidebar"
              className="btn-secondary btn-sm px-1.5 md:hidden"
            >
              <X className="h-4 w-4" strokeWidth={1.75} />
            </button>

            {!sidebarCollapsed && (
              <button
                type="button"
                onClick={() => setSidebarCollapsed(true)}
                title="Collapse sidebar"
                aria-label="Collapse sidebar"
                className="hidden md:inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <PanelLeftClose className="h-4 w-4" strokeWidth={1.75} />
              </button>
            )}
          </div>

          {sidebarCollapsed && (
            <div className="hidden md:flex justify-center pt-2.5">
              <button
                type="button"
                onClick={() => setSidebarCollapsed(false)}
                title="Expand sidebar"
                aria-label="Expand sidebar"
                className="inline-flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
              >
                <PanelLeftOpen className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>
          )}

          <nav
            className="flex flex-col gap-4 overflow-y-auto px-3 py-4"
            aria-label="Agha POS sections"
          >
            {NAV_GROUPS.map((group) => (
              <div key={group.groupLabel} className="flex flex-col gap-0.5">
                {!sidebarCollapsed && (
                  <div className="px-2.5 pb-1 text-[10.5px] font-semibold uppercase tracking-wider text-slate-400 dark:text-zinc-500">
                    {group.groupLabel}
                  </div>
                )}
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const active = activeTab === item.id;
                  return (
                    <button
                      key={item.id}
                      type="button"
                      title={sidebarCollapsed ? item.label : undefined}
                      onClick={() => handleSelectNav(item.id)}
                      className={`group flex items-center ${
                        sidebarCollapsed ? 'justify-center px-2' : 'justify-between px-2.5'
                      } gap-2.5 rounded-lg py-2 text-[13px] transition-colors whitespace-nowrap cursor-pointer ${
                        active
                          ? 'bg-[#c8172c]/10 dark:bg-[#c8172c]/15 font-semibold text-[#b31225] dark:text-red-300'
                          : 'font-medium text-slate-600 dark:text-zinc-400 hover:bg-slate-100 dark:hover:bg-zinc-900 hover:text-slate-900 dark:hover:text-zinc-100'
                      }`}
                    >
                      <span className="flex items-center gap-2.5 min-w-0">
                        <span
                          className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md transition-colors ${
                            active
                              ? 'bg-[#c8172c] text-white shadow-[0_2px_6px_-1px_rgba(200,23,44,0.35)]'
                              : 'bg-slate-100 dark:bg-zinc-900 text-slate-500 dark:text-zinc-400 group-hover:text-slate-900 dark:group-hover:text-zinc-200'
                          }`}
                        >
                          <Icon className="h-[15px] w-[15px]" strokeWidth={1.75} />
                        </span>
                        {!sidebarCollapsed && (
                          <span className="tracking-[-0.01em] truncate">{item.label}</span>
                        )}
                      </span>
                      {!sidebarCollapsed && item.id === 'orders' && orders.length > 0 && (
                        <span
                          className={`font-mono text-xs tabular-nums ${
                            active
                              ? 'text-[#b31225] dark:text-red-300 font-semibold'
                              : 'text-slate-400 dark:text-zinc-500'
                          }`}
                        >
                          {orders.length}
                        </span>
                      )}
                    </button>
                  );
                })}
              </div>
            ))}
          </nav>
        </div>

        <div
          className={`border-t border-slate-200/80 dark:border-zinc-800/90 ${
            sidebarCollapsed ? 'p-2.5' : 'px-3.5 py-3.5'
          } space-y-2.5 shrink-0`}
        >
          {!sidebarCollapsed ? (
            <>
              <div
                role="tablist"
                aria-label="Theme switcher"
                className="grid grid-cols-2 gap-0.5 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 shadow-inner"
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
                      onClick={() => setTheme(mode)}
                      className={`relative flex items-center justify-center gap-1.5 rounded-md px-2 py-1.5 text-xs font-semibold transition-colors duration-200 cursor-pointer select-none whitespace-nowrap ${
                        active
                          ? 'text-slate-900 dark:text-zinc-100'
                          : 'text-slate-500 dark:text-zinc-400 hover:text-slate-800 dark:hover:text-zinc-200'
                      }`}
                    >
                      {active && (
                        <motion.span
                          layoutId="appThemeTab"
                          transition={{ type: 'spring', stiffness: 420, damping: 32 }}
                          className="absolute inset-0 rounded-md bg-white dark:bg-zinc-800 shadow-[0_2px_6px_rgba(15,23,42,0.08)] dark:shadow-[0_2px_6px_rgba(0,0,0,0.45)]"
                        />
                      )}
                      <Icon className="relative z-10 h-3.5 w-3.5" strokeWidth={1.75} />
                      <span className="relative z-10 capitalize">{mode}</span>
                    </button>
                  );
                })}
              </div>

              {bridgeSettings.bridgeToken && (
                <button
                  type="button"
                  disabled={syncing || !isOnline}
                  onClick={() => void syncFromServer()}
                  className="btn-secondary btn-sm w-full"
                >
                  <RefreshCw
                    className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                    strokeWidth={1.75}
                  />
                  <span>
                    {!isOnline
                      ? pendingSyncQueue.length > 0
                        ? `Offline (${pendingSyncQueue.length} queued)`
                        : 'Offline Mode'
                      : syncing
                      ? 'Syncing DB...'
                      : pendingSyncQueue.length > 0
                      ? `Sync ${pendingSyncQueue.length} Pending`
                      : 'Sync agha.pizza'}
                  </span>
                </button>
              )}

              <div className="px-0.5 pt-0.5">
                <div className="font-display text-[13px] font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {session.username} · {session.role}
                </div>
                {(bridgeSettings.kitchenPrinters?.length || bridgeSettings.kitchenPrinterName) && (
                  <div className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    KOT:{' '}
                    {bridgeSettings.kitchenPrinters?.length
                      ? bridgeSettings.kitchenPrinters.join(', ')
                      : bridgeSettings.kitchenPrinterName}
                  </div>
                )}
                {(bridgeSettings.receiptPrinters?.length || bridgeSettings.cashierPrinterName) && (
                  <div className="text-[11px] text-slate-500 dark:text-zinc-400 truncate">
                    Bill:{' '}
                    {bridgeSettings.receiptPrinters?.length
                      ? bridgeSettings.receiptPrinters.join(', ')
                      : bridgeSettings.cashierPrinterName}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => setSession(null)}
                className="btn-secondary btn-sm w-full"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Sign Out</span>
              </button>
            </>
          ) : (
            <div className="flex flex-col items-center gap-2">
              <button
                type="button"
                onClick={() => setTheme(theme === 'light' ? 'dark' : 'light')}
                title="Switch theme"
                aria-label="Switch theme"
                className="btn-secondary btn-sm w-full px-0"
              >
                {theme === 'light' ? (
                  <Moon className="h-3.5 w-3.5" strokeWidth={1.75} />
                ) : (
                  <Sun className="h-3.5 w-3.5" strokeWidth={1.75} />
                )}
              </button>
              <button
                type="button"
                onClick={() => setSession(null)}
                title="Sign Out"
                aria-label="Sign Out"
                className="btn-secondary btn-sm w-full px-0"
              >
                <LogOut className="h-3.5 w-3.5" strokeWidth={1.75} />
              </button>
            </div>
          )}
        </div>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        {/* Clean Desktop Workspace Top Bar */}
        <header className="hidden md:flex h-14 shrink-0 items-center justify-between gap-4 border-b border-slate-200/80 dark:border-zinc-800/90 bg-white/90 dark:bg-zinc-950/90 backdrop-blur-sm px-6 lg:px-7 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <span className="font-display text-[15px] font-bold tracking-[-0.02em] text-slate-900 dark:text-zinc-50 truncate">
              {activeNavLabel}
            </span>
            <span className="border-l border-slate-200 dark:border-zinc-800 pl-3 text-xs text-slate-500 dark:text-zinc-400 tabular-nums whitespace-nowrap">
              <span className="font-mono font-semibold text-slate-700 dark:text-zinc-300">
                {orders.length}
              </span>{' '}
              shift orders
              {!isOnline
                ? ' · Offline Mode'
                : pendingSyncQueue.length > 0
                ? ` · ${pendingSyncQueue.length} queued`
                : ''}
            </span>
          </div>

          <div className="flex items-center gap-4 shrink-0">
            <div className="flex items-center gap-1.5 font-mono text-xs text-slate-600 dark:text-zinc-300 tabular-nums whitespace-nowrap">
              <Clock className="h-3.5 w-3.5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
              <span>{karachiClock.timeStr} PKT</span>
              <span className="text-slate-300 dark:text-zinc-700" aria-hidden="true">
                ·
              </span>
              <span className="text-slate-500 dark:text-zinc-400">{karachiClock.dateStr}</span>
            </div>

            <button
              type="button"
              onClick={() => {
                const nextSound = bridgeSettings.soundAlertsEnabled === false;
                setBridgeSettings((prev) => ({ ...prev, soundAlertsEnabled: nextSound }));
                if (nextSound) {
                  playNewOrderChime(false);
                }
              }}
              title={
                bridgeSettings.soundAlertsEnabled !== false
                  ? 'Order notification sound ON (click to mute)'
                  : 'Order notification sound MUTED (click to enable)'
              }
              className={
                bridgeSettings.soundAlertsEnabled !== false
                  ? 'btn-secondary btn-sm'
                  : 'btn-danger-outline btn-sm'
              }
            >
              {bridgeSettings.soundAlertsEnabled !== false ? (
                <Volume2 className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
              ) : (
                <VolumeX className="h-3.5 w-3.5" strokeWidth={1.75} />
              )}
              <span>{bridgeSettings.soundAlertsEnabled !== false ? 'Sound' : 'Muted'}</span>
            </button>

            {bridgeSettings.bridgeToken && (
              <button
                type="button"
                disabled={syncing || !isOnline}
                onClick={() => void syncLiveOrders()}
                className="btn-secondary btn-sm"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncing ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                <span>{syncing ? 'Syncing...' : 'Sync Orders'}</span>
              </button>
            )}

            <div className="border-l border-slate-200 dark:border-zinc-800 pl-3.5 text-right leading-tight whitespace-nowrap">
              <div className="font-display text-xs font-semibold text-slate-900 dark:text-zinc-100">
                {session.username}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400">{session.role}</div>
            </div>
          </div>
        </header>

        <main className="flex-1 p-4 sm:p-6 lg:p-7 max-w-[1440px] w-full mx-auto">
          <AnimatePresence mode="wait">
            <motion.div
              key={activeTab}
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -6 }}
              transition={{ duration: 0.18, ease: [0.22, 1, 0.36, 1] }}
            >
          {activeTab === 'pos' && (
            <PosTerminalPanel
              key={prefillCustomer ? `cust-${prefillCustomer.id}` : 'pos-std'}
              menu={menu}
              customers={customers}
              riders={riders}
              settings={bridgeSettings}
              isOnline={isOnline}
              pendingSyncCount={pendingSyncQueue.length}
              prefillCustomer={prefillCustomer}
              onClearPrefill={() => setPrefillCustomer(null)}
              activeOrders={orders.filter(
                (o) => o.status !== 'Cancelled' && o.status !== 'Delivered'
              )}
              addingToOrder={
                addingToOrderId !== null
                  ? orders.find(
                      (o) =>
                        o.id ===
                        (localToRemoteIdRef.current.get(addingToOrderId) ??
                          addingToOrderId)
                    ) ?? null
                  : null
              }
              onSelectAddingOrder={(ord) =>
                setAddingToOrderId(ord ? ord.id : null)
              }
              onAddItemsToOrder={handleAddItemsToOrder}
              onSyncMenu={() => void refreshMenuAndImages()}
              syncingMenu={menuRefreshing}
              lastSyncedLabel={lastMenuSync}
              menuSyncNotice={menuSyncNotice}
              onCreateOrder={handleCreateOrder}
              onSettleAndPrintBill={handleTakePayment}
            />
          )}

          {activeTab === 'orders' && (
            <OrdersDispatchPanel
              orders={orders}
              riders={riders}
              syncingOrders={syncing}
              syncError={syncError}
              lastSyncedLabel={lastMenuSync}
              onRefreshOrders={() => void syncLiveOrders()}
              onAssignRider={handleAssignRider}
              onPrintOrder={handlePrintOrder}
              onPreviewBill={(o) => setPreviewOrder(o)}
              onTakePayment={handleTakePayment}
              onUpdateStatus={handleUpdateStatus}
              onAddItemsToOrder={(o) => {
                setAddingToOrderId(o.id);
                setActiveTab('pos');
              }}
              onOpenBills={() => setActiveTab('bills')}
            />
          )}

          {activeTab === 'bills' && (
            <BillsReceiptsPanel
              orders={orders}
              settings={bridgeSettings}
              cashierName={session.username}
              onPrintOrder={handlePrintOrder}
              onTakePayment={handleTakePayment}
              onPreviewBill={(o) => setPreviewOrder(o)}
            />
          )}

          {activeTab === 'delivery' && (
            <DeliveryRidersPanel
              orders={orders}
              riders={riders}
              riderLocations={riderLocations}
              onRefreshLocations={() => void refreshRiderLocations()}
              refreshingLocations={refreshingLocations}
              serverConnected={Boolean(bridgeSettings.bridgeToken && isOnline)}
              onAssignRider={handleAssignRider}
              onUpdateStatus={handleUpdateStatus}
              onAddRider={handleAddRider}
              onToggleRider={handleToggleRider}
            />
          )}

          {activeTab === 'customers' && (
            <CustomersPanel
              customers={customers}
              onSaveCustomer={handleSaveCustomer}
              onPickupForDelivery={(cust) => {
                setPrefillCustomer(cust);
                setActiveTab('pos');
              }}
            />
          )}

          {activeTab === 'manager' && (
            <ManagerPanel
              orders={orders}
              menu={menu}
              categories={Array.from(new Set(menu.map((m) => m.category)))}
              staffList={staffList}
              serverUrl={bridgeSettings.serverUrl}
              bridgeToken={bridgeSettings.bridgeToken}
              currentRole={session.role}
              shopIsOpen={shopIsOpen}
              onToggleShopOpen={handleToggleShopOpen}
              onCreateStaff={handleCreateStaff}
              onToggleStaff={handleToggleStaff}
              onUploadProductImage={handleUploadProductImage}
              onSaveProduct={handleSaveProduct}
              onPreviewBill={(o) => setPreviewOrder(o)}
              onPrintOrder={handlePrintOrder}
            />
          )}

          {activeTab === 'reports' && (
            <NightClosePanel
              orders={orders}
              settings={bridgeSettings}
              cashierName={session.username}
              logoSrc={logoSrc}
              onPrintThermalReport={handlePrintShiftReport}
              onNightClearOrders={handleNightClearOrders}
            />
          )}

          {activeTab === 'printer' && (
            <PrinterBridgePanel
              settings={bridgeSettings}
              queue={printQueue}
              orders={orders}
              pollerStatus={desktopPollerStatus}
              onUpdateSettings={(patch) =>
                setBridgeSettings((prev) => ({ ...prev, ...patch }))
              }
              onTriggerSyncAndPrint={async () => {
                await syncLiveOrders();
                if (window.aghaDesktop?.triggerPollNow) {
                  const res = await window.aghaDesktop.triggerPollNow();
                  if (res?.status) setDesktopPollerStatus(res.status);
                  await syncLiveOrders();
                }
              }}
              onQueueUpdated={() => {
                void syncLiveOrders();
              }}
              onSimulateMobileOrder={handleSimulateMobileOrder}
              onTestSound={() => playNewOrderChime(true)}
              onReprintJob={(job) => {
                if (job.orderId === 0 && job.orderNumber.startsWith('Z-REPORT')) {
                  handlePrintShiftReport(job.paperWidthMm || 58);
                  return;
                }
                const targetOrder =
                  orders.find((o) => o.id === job.orderId || o.orderNumber === job.orderNumber) ||
                  job.orderSnapshot;
                if (targetOrder) {
                  handlePrintOrder(targetOrder, job.kind);
                } else if (window.aghaDesktop?.printTicket && job.lines.length > 0) {
                  void window.aghaDesktop.printTicket({
                    kind: job.kind,
                    printer_name: job.printerName !== 'Default Printer' ? job.printerName : undefined,
                    paper_width_mm: job.paperWidthMm || bridgeSettings.paperWidthMm,
                    lines: job.lines,
                  });
                }
              }}
              onClearPendingQueue={() => {
                setPrintQueue((prev) =>
                  prev.map((j) =>
                    j.status === 'queued' || j.status === 'printing'
                      ? { ...j, status: 'failed', error: 'Cleared by cashier' }
                      : j
                  )
                );
              }}
              onDeleteQueueJob={(jobId) => {
                deletedQueueIdsRef.current.add(jobId);
                setPrintQueue((prev) => prev.filter((j) => j.id !== jobId));
              }}
              onClearAllQueue={() => {
                printQueue.forEach((j) => deletedQueueIdsRef.current.add(j.id));
                setPrintQueue([]);
              }}
            />
          )}
            </motion.div>
          </AnimatePresence>
        </main>
      </div>
      </div>

      <OnlineOrderToast
        toasts={onlineToasts}
        onDismiss={(toastId) =>
          setOnlineToasts((prev) => prev.filter((t) => t.toastId !== toastId))
        }
        onPreviewBill={(order) => setPreviewOrder(order)}
        onPrintOrder={(order) => {
          handlePrintOrder(order, 'kot');
          handlePrintOrder(order, 'receipt');
        }}
        onOpenOrders={() => setActiveTab('orders')}
      />

      <BillPreviewModal
        order={previewOrder}
        settings={bridgeSettings}
        cashierName={session.username}
        onClose={() => setPreviewOrder(null)}
        onPrintKot={(order) => handlePrintOrder(order, 'kot')}
        onPrintBill={(order) => handlePrintOrder(order, 'receipt')}
      />
    </div>
  );
}
