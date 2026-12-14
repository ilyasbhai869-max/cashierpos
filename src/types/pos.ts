export type OrderServiceType = 'DINE_IN' | 'PICKUP' | 'DELIVERY';
export type OrderStatus = 'Pending' | 'Confirmed' | 'Out for Delivery' | 'Delivered' | 'Cancelled';
export type OrderSource = 'POS' | 'MOBILE_APP' | 'WEB' | 'WAITER' | 'WHATSAPP';

export type PosTab =
  | 'pos'
  | 'orders'
  | 'bills'
  | 'delivery'
  | 'customers'
  | 'manager'
  | 'reports'
  | 'printer';

export type StaffRole = 'Super Admin' | 'Manager' | 'Cashier' | 'Waiter' | 'Rider';

export interface StaffAccountRecord {
  id: number;
  username: string;
  displayName?: string;
  role: StaffRole;
  phone?: string;
  active: boolean;
  riderId?: number | null;
}

export interface StaffSession {
  id: number;
  username: string;
  role: string;
  mode: 'live';
  serverUrl: string;
}

export interface ProductSize {
  sizeName: string;
  price: number;
}

export interface MenuProduct {
  id: number;
  name: string;
  category: string;
  categorySlug?: string;
  description?: string;
  isPizza: boolean;
  isDeal?: boolean;
  dealId?: number;
  pizzaCount?: number;
  pizzaSize?: string;
  basePrice: number;
  image?: string;
  fallbackImage?: string;
  sizes?: ProductSize[];
  toppingExtraBySize?: Record<string, number>;
}

export interface CartItem {
  key: string;
  productId: number;
  name: string;
  sizeName?: string;
  extraTopping?: boolean;
  isDeal?: boolean;
  dealId?: number;
  unitPrice: number;
  qty: number;
  note?: string;
}

export interface CustomerRecord {
  id: number;
  name: string;
  phone: string;
  lastAddress: string;
  totalOrders: number;
  lastOrderAt: string;
}

export interface RiderRecord {
  id: number;
  name: string;
  phone: string;
  active: boolean;
}

export interface RiderLocationRecord {
  riderId: number;
  riderName?: string;
  riderPhone?: string;
  orderId?: number | null;
  orderNumber?: string | null;
  orderStatus?: string | null;
  deliveryAddress?: string | null;
  customerName?: string | null;
  latitude: number;
  longitude: number;
  speedKmh?: number | null;
  heading?: number | null;
  accuracyM?: number | null;
  batteryPct?: number | null;
  recordedAt: string;
}

export interface PosOrder {
  id: number;
  orderNumber: string;
  serviceType: OrderServiceType;
  source: OrderSource;
  status: OrderStatus;
  paymentStatus: 'Paid' | 'Unpaid';
  paymentMethod: 'Cash' | 'COD' | 'At counter';
  tableNumber?: string;
  customerName: string;
  customerPhone: string;
  deliveryAddress?: string;
  riderId?: number | null;
  riderName?: string | null;
  riderStatus?: 'Assigned' | 'Accepted' | 'Out for Delivery' | 'Delivered' | null;
  waiterName?: string | null;
  cashierName?: string | null;
  collectedBy?: string | null;
  collectedById?: number | null;
  items: {
    name: string;
    category?: string;
    sizeName?: string;
    qty: number;
    unitPrice: number;
    lineTotal: number;
    options?: string;
    note?: string;
  }[];
  subtotal: number;
  discount: number;
  deliveryCharge: number;
  grandTotal: number;
  notes?: string;
  kotSent: boolean;
  kotPrintCount: number;
  receiptPrintCount: number;
  createdAt: string;
}

export interface PrintQueueJob {
  id: number;
  orderId: number;
  orderNumber: string;
  kind: 'kot' | 'receipt';
  source: OrderSource;
  printerName: string;
  status: 'queued' | 'printing' | 'printed' | 'failed';
  lines: { text: string; bold?: boolean; size?: number }[];
  sentBy?: string;
  paperWidthMm?: 58 | 80;
  htmlPreview?: string;
  orderSnapshot?: PosOrder;
  createdAt: string;
  completedAt?: string;
  error?: string;
}

export interface PrinterBridgeSettings {
  serverUrl: string;
  bridgeToken: string;
  kitchenPrinterName: string;
  cashierPrinterName: string;
  kitchenPrinters?: string[];
  receiptPrinters?: string[];
  paperWidthMm: 80 | 58;
  pollIntervalSec: number;
  autoPrintEnabled: boolean;
  soundAlertsEnabled?: boolean;
  restaurantName: string;
  restaurantAddress: string;
  restaurantPhone: string;
  nightClearPassword: string;
}

export interface DesktopPollerStatus {
  isDesktop?: boolean;
  running: boolean;
  isPolling?: boolean;
  lastPollAt: string | null;
  lastPollOk: boolean | null;
  lastError: string;
  lastPrintedOrder: string;
  lastPrintedKind: string;
  lastPrintedAt: string | null;
  lastPrinterUsed: string;
  printedCount: number;
  activePrintersCount: number;
}

export interface DesktopPollerEvent {
  status: DesktopPollerStatus;
  event?: {
    type: string;
    jobId?: number;
    ok?: boolean;
    printerUsed?: string;
    error?: string;
  } | null;
}

declare global {
  interface Window {
    aghaDesktop?: {
      getPrinters: () => Promise<{ name: string; displayName?: string; isDefault?: boolean; status?: number }[]>;
      printTicket: (job: {
        kind: 'kot' | 'receipt';
        printer_name?: string;
        paper_width_mm?: number;
        html?: string;
        lines: { text: string; bold?: boolean; size?: number }[];
      }) => Promise<{ ok: boolean; error?: string; printerUsed?: string }>;
      getConfig: () => Promise<Partial<PrinterBridgeSettings>>;
      saveConfig: (cfg: Partial<PrinterBridgeSettings>) => Promise<Partial<PrinterBridgeSettings>>;
      getPollerStatus?: () => Promise<DesktopPollerStatus>;
      triggerPollNow?: () => Promise<{ ok: boolean; status?: DesktopPollerStatus }>;
      onPollerEvent?: (callback: (payload: DesktopPollerEvent) => void) => () => void;
    };
  }
}
