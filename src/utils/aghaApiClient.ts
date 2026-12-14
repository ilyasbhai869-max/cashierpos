import {
  CartItem,
  CustomerRecord,
  MenuProduct,
  OrderServiceType,
  OrderSource,
  OrderStatus,
  PosOrder,
  PrintQueueJob,
  ProductSize,
  RiderLocationRecord,
  RiderRecord,
  StaffAccountRecord,
  StaffRole,
  StaffSession,
} from '../types/pos';

function cleanBaseUrl(url: string): string {
  return (url || 'https://agha.pizza').trim().replace(/\/+$/, '');
}

function buildHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (token && token.trim()) {
    const clean = token.trim();
    headers['X-Printer-Token'] = clean;
    headers['Authorization'] = `Bearer ${clean}`;
  }
  return headers;
}

export interface StaffLoginResponse {
  ok: boolean;
  error?: string;
  shopClosed?: boolean;
  user?: StaffSession;
  bridge_token?: string;
  kitchen_printer_name?: string;
  cashier_printer_name?: string;
}

export interface SessionCheckResponse {
  ok: boolean;
  shopClosed: boolean;
  shopIsOpen: boolean;
  accountDisabled?: boolean;
  error?: string;
}

export interface BootstrapResponse {
  ok: boolean;
  error?: string;
  orders?: PosOrder[];
  customers?: CustomerRecord[];
  riders?: RiderRecord[];
  riderLocations?: RiderLocationRecord[];
  staff?: StaffAccountRecord[];
  categories?: string[];
  products?: MenuProduct[];
  deals?: MenuProduct[];
  toppingExtraBySize?: Record<string, number>;
  shopIsOpen?: boolean;
  printQueue?: PrintQueueJob[];
  kitchenPrinterName?: string;
  cashierPrinterName?: string;
}

async function safeParseJsonResponse(res: Response): Promise<{
  data: Record<string, unknown> | null;
  rawText: string;
}> {
  const rawText = await res.text();
  if (!rawText) return { data: null, rawText: '' };
  try {
    const parsed = JSON.parse(rawText);
    return {
      data: parsed && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : null,
      rawText,
    };
  } catch {
    return { data: null, rawText };
  }
}

function summarizeNonJsonError(status: number, endpoint: string, rawText: string): string {
  const trimmed = rawText.trim();
  if (!trimmed) {
    return `HTTP ${status} Empty Response (0 bytes) from ${endpoint}. PHP exited silently (fatal error in bootstrap.php/db.php or invalid UTF-8). Upload the updated pos-auth.php (with shutdown JSON error catcher) or /admin/api/api-test.php.`;
  }
  const stripped = trimmed.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim();
  const snippet = stripped.slice(0, 140);
  const fileName = endpoint.split('/').pop()?.split('?')[0] || 'endpoint';
  if (status === 404) {
    return `HTTP 404 Not Found at ${endpoint}. Upload updated ${fileName} to /admin/api/${fileName} on agha.pizza.`;
  }
  return `HTTP ${status} invalid JSON from ${endpoint}${snippet ? `: ${snippet}` : ''}`;
}

export interface ApiTestResult {
  ok: boolean;
  endpoint: string;
  httpStatus: number;
  latencyMs: number;
  message: string;
  payload?: Record<string, unknown> | null;
  rawSnippet?: string;
}

export async function testApiConnection(serverUrl: string): Promise<ApiTestResult> {
  const base = cleanBaseUrl(serverUrl);
  const endpoint = `${base}/admin/api/pos-auth.php?action=ping`;
  const start = performance.now();
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    const latencyMs = Math.round(performance.now() - start);
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      // Fallback probe to /admin/api/api-test.php if pos-auth.php returned empty/404
      try {
        const diagRes = await fetch(`${base}/admin/api/api-test.php`, {
          method: 'GET',
          cache: 'no-store',
          signal: AbortSignal.timeout(5000),
        });
        const diagParsed = await safeParseJsonResponse(diagRes);
        if (diagParsed.data) {
          return {
            ok: false,
            endpoint,
            httpStatus: res.status,
            latencyMs,
            message: `${summarizeNonJsonError(res.status, endpoint, rawText)} | api-test.php reported: ${String(diagParsed.data.error || 'OK')}`,
            payload: diagParsed.data,
          };
        }
      } catch {
        // Ignore fallback error
      }
      return {
        ok: false,
        endpoint,
        httpStatus: res.status,
        latencyMs,
        message: summarizeNonJsonError(res.status, endpoint, rawText),
        rawSnippet: rawText.slice(0, 400),
      };
    }
    if (!res.ok || data.ok === false) {
      return {
        ok: false,
        endpoint,
        httpStatus: res.status,
        latencyMs,
        message: String(data.error || `HTTP ${res.status} error from pos-auth.php`),
        payload: data,
      };
    }
    const staffCount = Number(data.active_staff_count ?? 0);
    return {
      ok: true,
      endpoint,
      httpStatus: res.status,
      latencyMs,
      message: `API Connected (${latencyMs}ms) · PHP ${String(data.php_version || '')} · DB OK · ${staffCount} staff accounts`,
      payload: data,
    };
  } catch (err) {
    const latencyMs = Math.round(performance.now() - start);
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      endpoint,
      httpStatus: 0,
      latencyMs,
      message: `Network / CORS blocked calling ${endpoint} (${msg}). Re-upload updated pos-auth.php with CORS headers at the top.`,
    };
  }
}

export async function loginStaffApi(
  serverUrl: string,
  username: string,
  password: string
): Promise<StaffLoginResponse> {
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-auth.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return {
        ok: false,
        shopClosed: Boolean(data.shop_closed) || Number(data.shop_is_open) === 0,
        error: String(data.error || `Login rejected (HTTP ${res.status})`),
      };
    }
    const userObj = (data.user as Record<string, unknown>) || {};
    return {
      ok: true,
      shopClosed: false,
      user: {
        id: Number(userObj.id || 1),
        username: String(userObj.username || username),
        role: String(userObj.role || 'Cashier'),
        mode: 'live',
        serverUrl: cleanBaseUrl(serverUrl),
      },
      bridge_token: String(data.bridge_token || ''),
      kitchen_printer_name: String(data.kitchen_printer_name || ''),
      cashier_printer_name: String(data.cashier_printer_name || ''),
    };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      ok: false,
      error: `Request failed (${msg}). Click "Test API Connection" below to inspect exact status.`,
    };
  }
}

export async function checkSessionApi(
  serverUrl: string,
  userId: number,
  role: string
): Promise<SessionCheckResponse> {
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-auth.php?action=session_check&user_id=${encodeURIComponent(
    String(userId)
  )}&role=${encodeURIComponent(role)}&_t=${Date.now()}`;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      signal: AbortSignal.timeout(8000),
    });
    const { data } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: true, shopClosed: false, shopIsOpen: true };
    }
    const isClosed =
      Boolean(data.shop_closed) ||
      (data.shop_is_open !== undefined && Number(data.shop_is_open) === 0 && res.status === 403);
    const isDisabled = Boolean(data.account_disabled);
    if (res.status === 403 || !data.ok) {
      return {
        ok: false,
        shopClosed: isClosed,
        shopIsOpen: !isClosed,
        accountDisabled: isDisabled,
        error: String(data.error || (isClosed ? 'Shop is closed by Manager' : 'Session expired')),
      };
    }
    return {
      ok: true,
      shopClosed: false,
      shopIsOpen:
        data.actual_shop_is_open !== undefined
          ? Number(data.actual_shop_is_open) !== 0
          : data.shop_is_open === undefined || Number(data.shop_is_open) !== 0,
    };
  } catch {
    // Keep offline session alive if server is temporarily unreachable
    return { ok: true, shopClosed: false, shopIsOpen: true };
  }
}

export async function remoteSetShopStatusApi(
  serverUrl: string,
  token: string,
  isOpen: boolean
): Promise<{ ok: boolean; shopIsOpen?: boolean; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Missing X-Printer-Token.' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        action: 'set_shop_status',
        shop_is_open: isOpen ? 1 : 0,
        is_open: isOpen,
      }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `Failed (${res.status})`) };
    }
    return {
      ok: true,
      shopIsOpen: Number(data.shop_is_open ?? (isOpen ? 1 : 0)) !== 0,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error updating shop status',
    };
  }
}

function normalizeSource(raw: unknown, row?: Record<string, unknown>): OrderSource {
  // Always prioritize authoritative DB staff IDs so Cashier & Waiter orders NEVER land in Mobile App
  if (row) {
    if (Number(row.waiter_id || 0) > 0) return 'WAITER';
    if (Number(row.cashier_id || 0) > 0) return 'POS';
    if (String(row.notes || '').toUpperCase().startsWith('[WHATSAPP]')) return 'WHATSAPP';
  }
  const s = String(raw || '').trim().toUpperCase();
  if (!s) return 'POS';
  if (s.includes('WAITER')) return 'WAITER';
  if (s.includes('POS') || s.includes('CASHIER') || s.includes('COUNTER') || s.includes('DESKTOP')) return 'POS';
  if (s.includes('WHATSAPP') || s.includes('WA_BOT')) return 'WHATSAPP';
  if (s.includes('MOBILE') || s.includes('ANDROID') || s.includes('IOS') || s === 'APP' || s.includes('CUSTOMER_APP')) return 'MOBILE_APP';
  if (s.includes('WEB') || s.includes('ONLINE')) return 'WEB';
  return 'POS';
}

function normalizeStatus(raw: unknown): OrderStatus {
  const s = String(raw || 'Confirmed');
  if (s === 'Pending' || s === 'Confirmed' || s === 'Out for Delivery' || s === 'Delivered' || s === 'Cancelled') {
    return s;
  }
  return 'Confirmed';
}

function resolveServerAssetUrl(
  rawPath: unknown,
  serverUrl: string,
  cacheBustToken?: string
): string | undefined {
  const raw = String(rawPath ?? '').trim();
  if (!raw) return undefined;
  let fullUrl: string;
  if (/^(https?:)?\/\//i.test(raw) || raw.startsWith('data:')) {
    fullUrl = raw;
  } else {
    fullUrl = `${cleanBaseUrl(serverUrl)}/${raw.replace(/^\/+/, '')}`;
  }
  if (cacheBustToken && /^https?:\/\//i.test(fullUrl)) {
    const sep = fullUrl.includes('?') ? '&' : '?';
    return `${fullUrl}${sep}v=${encodeURIComponent(cacheBustToken)}`;
  }
  return fullUrl;
}

function parseToppingMap(raw: unknown): Record<string, number> | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const entries = Object.entries(raw as Record<string, unknown>).map(([k, v]) => [k, Number(v) || 0]);
  return entries.length > 0 ? Object.fromEntries(entries) : undefined;
}

function mapApiProducts(
  rawList: unknown,
  serverUrl: string,
  cacheBustToken?: string,
  globalToppings?: Record<string, number>
): MenuProduct[] | undefined {
  if (!Array.isArray(rawList) || rawList.length === 0) return undefined;
  return rawList.map((item) => {
    const p = item as Record<string, unknown>;
    const rawPrimaryImg = String(p.image_url ?? p.image ?? '').trim();
    const cleanPrimary = rawPrimaryImg.toLowerCase().endsWith('.svg') ? '' : rawPrimaryImg;
    const resolvedImg = cleanPrimary
      ? resolveServerAssetUrl(cleanPrimary, serverUrl, cacheBustToken)
      : undefined;
    const resolvedFallback = resolveServerAssetUrl(
      p.fallback_image ?? '',
      serverUrl,
      cacheBustToken
    );
    const sizes = Array.isArray(p.sizes)
      ? (p.sizes as Record<string, unknown>[]).map((s) => ({
          sizeName: String(s.sizeName ?? s.size_name ?? 'Small'),
          price: Number(s.price ?? 0),
        }))
      : undefined;
    const isPizza = Boolean(Number(p.is_pizza || 0));
    const toppingExtraBySize =
      parseToppingMap(p.topping_extra_by_size) || (isPizza ? globalToppings : undefined);

    return {
      id: Number(p.id),
      name: String(p.name || ''),
      category: String(p.category || 'Pizza'),
      categorySlug: p.category_slug ? String(p.category_slug) : undefined,
      description: p.description ? String(p.description) : undefined,
      isPizza,
      basePrice: Number(p.base_price || p.price || 0),
      image: resolvedImg,
      fallbackImage: resolvedFallback,
      sizes: sizes && sizes.length > 0 ? sizes : undefined,
      toppingExtraBySize,
    };
  });
}

function mapApiDeals(
  rawDeals: unknown,
  serverUrl: string,
  cacheBustToken?: string
): MenuProduct[] {
  if (!Array.isArray(rawDeals) || rawDeals.length === 0) return [];
  return rawDeals
    .map((item) => {
      const d = item as Record<string, unknown>;
      const active = d.active === undefined ? true : Number(d.active) === 1;
      if (!active) return null;
      const dealId = Number(d.deal_id ?? d.id ?? 0);
      if (!Number.isFinite(dealId) || dealId <= 0) return null;
      const rawPrimaryImg = String(d.image_url ?? d.image ?? '').trim();
      const cleanPrimary = rawPrimaryImg.toLowerCase().endsWith('.svg') ? '' : rawPrimaryImg;
      const resolvedImg = cleanPrimary
        ? resolveServerAssetUrl(cleanPrimary, serverUrl, cacheBustToken)
        : undefined;
      const name = String(d.name ?? d.title ?? '').trim();
      if (!name) return null;
      const desc = d.description ? String(d.description).trim() : '';
      let pizzaCount = Number(d.pizza_count ?? 0) || 0;
      if (pizzaCount <= 0 && /pizza/i.test(`${name} ${desc}`)) {
        const m = `${name} ${desc}`.match(/(\d+)\s*(?:x\s*)?(?:small|medium|large|jumbo|regular|family)?\s*pizzas?/i);
        pizzaCount = m && Number(m[1]) > 0 ? Number(m[1]) : 1;
      }
      return {
        id: -(100000 + dealId),
        dealId,
        isDeal: true,
        name,
        category: 'Deals',
        categorySlug: 'deals',
        description: desc || undefined,
        isPizza: false,
        pizzaCount,
        pizzaSize: d.pizza_size ? String(d.pizza_size) : undefined,
        basePrice: Number(d.price ?? d.base_price ?? 0),
        image: resolvedImg,
      } as MenuProduct;
    })
    .filter((x): x is MenuProduct => Boolean(x));
}

export interface MenuRefreshResponse {
  ok: boolean;
  error?: string;
  products?: MenuProduct[];
  deals?: MenuProduct[];
  toppingExtraBySize?: Record<string, number>;
}

export async function fetchMenuApi(
  serverUrl: string,
  token: string,
  bustImages = true
): Promise<MenuRefreshResponse> {
  if (!token.trim()) {
    return { ok: false, error: 'Missing X-Printer-Token.' };
  }
  const bust = bustImages ? String(Date.now()) : undefined;
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php?action=menu&_t=${Date.now()}`;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(token),
      signal: AbortSignal.timeout(7000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `Menu refresh failed (${res.status})`) };
    }
    const globalToppings = parseToppingMap(data.topping_extra_by_size);
    const products = mapApiProducts(data.products, serverUrl, bust, globalToppings) || [];
    const deals = mapApiDeals(data.deals, serverUrl, bust);
    return {
      ok: true,
      products: [...products, ...deals],
      deals,
      toppingExtraBySize: globalToppings,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Menu refresh network error',
    };
  }
}

function mapApiOrders(rawOrders: unknown): PosOrder[] {
  if (!Array.isArray(rawOrders)) return [];
  const seenIds = new Set<number>();
  const mapped: PosOrder[] = [];
  for (const raw of rawOrders) {
    if (!raw || typeof raw !== 'object') continue;
    const o = raw as Record<string, unknown>;
    const id = Number(o.id);
    if (!Number.isFinite(id) || id <= 0 || seenIds.has(id)) continue;
    seenIds.add(id);

    const source = normalizeSource(o.source || o.derived_source || '', o);
    const isOnlineSource =
      source === 'WEB' || source === 'MOBILE_APP' || source === 'WHATSAPP';
    const rawType = String(o.order_type || o.service_type || '').trim().toUpperCase();
    const hasAddress = Boolean(String(o.delivery_address || '').trim());
    const hasTable = Boolean(o.table_number || Number(o.table_id || 0) > 0);
    const serviceType: OrderServiceType = rawType.includes('DELIV')
      ? 'DELIVERY'
      : rawType.includes('PICK') || rawType.includes('TAKE')
      ? 'PICKUP'
      : rawType.includes('DINE') || hasTable
      ? 'DINE_IN'
      : hasAddress || isOnlineSource
      ? 'DELIVERY'
      : 'DINE_IN';

    mapped.push({
      id,
      orderNumber: String(o.order_number || `AGH-${id}`),
      serviceType,
      source,
      status: normalizeStatus(o.status),
      paymentStatus: String(o.payment_status) === 'Paid' ? 'Paid' : 'Unpaid',
      paymentMethod:
        String(o.payment_method) === 'Cash'
          ? 'Cash'
          : String(o.payment_method) === 'COD'
          ? 'COD'
          : 'At counter',
      tableNumber: o.table_number ? String(o.table_number) : undefined,
      customerName: String(o.customer_name || 'Walk-in Customer'),
      customerPhone: String(o.customer_phone || ''),
      deliveryAddress: o.delivery_address ? String(o.delivery_address) : undefined,
      riderId: o.rider_id ? Number(o.rider_id) : null,
      riderName: o.rider_name ? String(o.rider_name) : null,
      riderStatus: (o.rider_status as PosOrder['riderStatus']) || null,
      waiterName: isOnlineSource ? null : o.waiter_name ? String(o.waiter_name).trim() || null : null,
      cashierName: o.cashier_name ? String(o.cashier_name).trim() || null : null,
      collectedBy:
        (o.collected_by
          ? String(o.collected_by).trim()
          : o.paid_by_name
          ? String(o.paid_by_name).trim()
          : o.marked_paid_by
          ? String(o.marked_paid_by).trim()
          : String(o.payment_status) === 'Paid' && o.cashier_name
          ? String(o.cashier_name).trim()
          : '') || null,
      collectedById: o.collected_by_id ? Number(o.collected_by_id) : null,
      items: Array.isArray(o.items)
        ? (o.items as Record<string, unknown>[]).map((it) => ({
            name: String(it.item_name || it.name || 'Item'),
            category: it.category_name ? String(it.category_name) : undefined,
            sizeName: it.size_name ? String(it.size_name) : undefined,
            qty: Number(it.quantity || it.qty || 1) || 1,
            unitPrice: Number(it.unit_price || 0) || 0,
            lineTotal: Number(it.line_total || 0) || 0,
            note: it.notes ? String(it.notes) : undefined,
          }))
        : [],
      subtotal: Number(o.subtotal || o.grand_total || 0) || 0,
      discount: Number(o.discount || 0) || 0,
      deliveryCharge: Number(o.delivery_charge || 0) || 0,
      grandTotal: Number(o.grand_total || 0) || 0,
      notes: o.notes ? String(o.notes) : undefined,
      kotSent: Boolean(o.sent_at),
      kotPrintCount: Number(o.kot_print_count || 0) || 0,
      receiptPrintCount: Number(o.receipt_print_count || 0) || 0,
      createdAt: String(o.created_at || ''),
    });
  }
  return mapped;
}

function mapApiPrintQueue(rawQueue: unknown): PrintQueueJob[] | undefined {
  if (!Array.isArray(rawQueue)) return undefined;
  return rawQueue.map((j: Record<string, unknown>) => {
    let parsedLines: { text: string; bold?: boolean; size?: number }[] = [];
    try {
      const decoded =
        typeof j.job_payload === 'string' ? JSON.parse(j.job_payload) : j.job_payload;
      if (Array.isArray(decoded?.lines)) {
        parsedLines = decoded.lines;
      }
    } catch {
      parsedLines = [];
    }
    const source = normalizeSource(j.source || 'POS');
    const rawSentBy = String(
      j.sent_by ||
        j.staff_name ||
        j.requested_by_name ||
        j.cashier_name ||
        j.waiter_name ||
        ''
    ).trim();
    const fallbackSentBy =
      source === 'MOBILE_APP'
        ? 'Mobile App'
        : source === 'WEB'
        ? 'Website'
        : source === 'WHATSAPP'
        ? 'WhatsApp'
        : undefined;
    return {
      id: Number(j.id),
      orderId: Number(j.order_id || 0),
      orderNumber: String(j.order_number || `AGH-${j.order_id}`),
      kind: String(j.job_kind) === 'receipt' ? 'receipt' : 'kot',
      source,
      printerName: String(j.printer_name || 'Default Printer'),
      status: (j.status as PrintQueueJob['status']) || 'queued',
      lines: parsedLines,
      sentBy: rawSentBy || fallbackSentBy,
      paperWidthMm: Number(j.paper_width_mm) === 58 ? 58 : 80,
      createdAt: String(j.requested_at || ''),
      completedAt: j.completed_at ? String(j.completed_at) : undefined,
      error: j.error_message ? String(j.error_message) : undefined,
    };
  });
}

export async function fetchLiveOrdersApi(
  serverUrl: string,
  token: string
): Promise<{ ok: boolean; orders?: PosOrder[]; printQueue?: PrintQueueJob[]; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Missing bridge token — sign in online to sync live orders.' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php?action=live_orders&_t=${Date.now()}`;
  let liveError: string | undefined;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(token),
      signal: AbortSignal.timeout(12000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (res.ok && data && data.ok && Array.isArray(data.orders)) {
      return {
        ok: true,
        orders: mapApiOrders(data.orders),
        printQueue: mapApiPrintQueue(data.printer_queue),
      };
    }
    liveError = data?.error
      ? String(data.error)
      : summarizeNonJsonError(res.status, endpoint, rawText);
  } catch (err) {
    liveError = err instanceof Error ? err.message : 'Live orders sync error';
  }

  // Graceful fallback to lightweight bootstrap (older pos-desktop.php compatibility)
  const bootFast = await fetchBootstrapApi(serverUrl, token, false, true);
  if (bootFast.ok && Array.isArray(bootFast.orders)) {
    return {
      ok: true,
      orders: bootFast.orders,
      printQueue: bootFast.printQueue,
    };
  }
  const bootFull = await fetchBootstrapApi(serverUrl, token, false, false);
  if (bootFull.ok && Array.isArray(bootFull.orders)) {
    return {
      ok: true,
      orders: bootFull.orders,
      printQueue: bootFull.printQueue,
    };
  }
  return {
    ok: false,
    error: bootFull.error || bootFast.error || liveError || 'Could not load live orders from server.',
  };
}

export async function fetchBootstrapApi(
  serverUrl: string,
  token: string,
  bustImages = false,
  skipMenu = false
): Promise<BootstrapResponse> {
  if (!token.trim()) {
    return { ok: false, error: 'Missing X-Printer-Token.' };
  }
  const bust = bustImages ? String(Date.now()) : undefined;
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php?action=bootstrap${skipMenu ? '&skip_menu=1' : ''}&_t=${Date.now()}`;
  let res: Response;
  try {
    res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(token),
      signal: AbortSignal.timeout(15000),
    });
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error loading server data',
    };
  }
  const { data, rawText } = await safeParseJsonResponse(res);
  if (!data) {
    return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
  }
  if (!res.ok || !data.ok) {
    return { ok: false, error: String(data.error || `Bootstrap failed (${res.status})`) };
  }

  const orders = mapApiOrders(data.orders);

  const customers: CustomerRecord[] = Array.isArray(data.customers)
    ? data.customers.map((c: Record<string, unknown>) => ({
        id: Number(c.id),
        name: String(c.name || 'Customer'),
        phone: String(c.phone || ''),
        lastAddress: String(c.last_address || ''),
        totalOrders: Number(c.total_orders || 0),
        lastOrderAt: String(c.last_order_at || ''),
      }))
    : [];

  const riders: RiderRecord[] = Array.isArray(data.riders)
    ? data.riders.map((r: Record<string, unknown>) => ({
        id: Number(r.id),
        name: String(r.name || r.display_name || 'Rider'),
        phone: String(r.phone || ''),
        active: Number(r.active ?? 1) === 1,
      }))
    : [];

  const staff: StaffAccountRecord[] = Array.isArray(data.staff)
    ? data.staff.map((s: Record<string, unknown>) => ({
        id: Number(s.id),
        username: String(s.username || ''),
        displayName: String(s.display_name || s.username || ''),
        role: (String(s.role || 'Cashier') as StaffRole),
        phone: s.phone ? String(s.phone) : '',
        active: Number(s.active ?? 1) === 1,
        riderId: s.rider_id ? Number(s.rider_id) : null,
      }))
    : [];

  const categories: string[] | undefined = Array.isArray(data.categories)
    ? (data.categories as Record<string, unknown>[]).map((c) => String(c.name || '')).filter(Boolean)
    : undefined;

  const globalToppings = parseToppingMap(data.topping_extra_by_size);
  const mappedProducts = mapApiProducts(data.products, serverUrl, bust, globalToppings);
  const mappedDeals = mapApiDeals(data.deals, serverUrl, bust);
  const mergedProducts =
    mappedProducts || mappedDeals.length > 0
      ? [...(mappedProducts || []), ...mappedDeals]
      : undefined;
  const printQueue = mapApiPrintQueue(data.printer_queue);

  const settingsObj =
    data.settings && typeof data.settings === 'object'
      ? (data.settings as Record<string, unknown>)
      : {};

  const shopIsOpenVal =
    data.shop_is_open !== undefined
      ? Number(data.shop_is_open) !== 0
      : settingsObj.shop_is_open !== undefined
      ? Number(settingsObj.shop_is_open) !== 0
      : true;

  const riderLocations: RiderLocationRecord[] = Array.isArray(data.rider_locations)
    ? (data.rider_locations as Record<string, unknown>[])
        .map((loc) => ({
          riderId: Number(loc.rider_id || 0),
          riderName: loc.rider_name ? String(loc.rider_name) : undefined,
          riderPhone: loc.rider_phone ? String(loc.rider_phone) : undefined,
          orderId: loc.order_id ? Number(loc.order_id) : null,
          orderNumber: loc.order_number ? String(loc.order_number) : null,
          orderStatus: loc.order_status ? String(loc.order_status) : null,
          deliveryAddress: loc.delivery_address ? String(loc.delivery_address) : null,
          customerName: loc.customer_name ? String(loc.customer_name) : null,
          latitude: Number(loc.latitude),
          longitude: Number(loc.longitude),
          speedKmh: loc.speed_kmh !== undefined && loc.speed_kmh !== null ? Number(loc.speed_kmh) : null,
          heading: loc.heading !== undefined && loc.heading !== null ? Number(loc.heading) : null,
          accuracyM: loc.accuracy_m !== undefined && loc.accuracy_m !== null ? Number(loc.accuracy_m) : null,
          batteryPct: loc.battery_pct !== undefined && loc.battery_pct !== null ? Number(loc.battery_pct) : null,
          recordedAt: String(loc.recorded_at || new Date().toISOString()),
        }))
        .filter(
          (l) =>
            l.riderId > 0 &&
            Number.isFinite(l.latitude) &&
            Number.isFinite(l.longitude) &&
            Math.abs(l.latitude) <= 90 &&
            Math.abs(l.longitude) <= 180 &&
            (l.latitude !== 0 || l.longitude !== 0)
        )
    : [];

  return {
    ok: true,
    orders,
    customers,
    riders,
    riderLocations,
    staff,
    categories,
    products: mergedProducts,
    deals: mappedDeals,
    toppingExtraBySize: globalToppings,
    shopIsOpen: shopIsOpenVal,
    printQueue,
    kitchenPrinterName: String(settingsObj.kitchen_printer_name || ''),
    cashierPrinterName: String(settingsObj.cashier_printer_name || ''),
  };
}

export async function fetchRiderLocationsApi(
  serverUrl: string,
  token: string
): Promise<{ ok: boolean; locations: RiderLocationRecord[]; error?: string }> {
  if (!token.trim()) {
    return { ok: false, locations: [], error: 'Offline mode' };
  }
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php?action=rider_locations&_t=${Date.now()}`;
  try {
    const res = await fetch(endpoint, {
      method: 'GET',
      cache: 'no-store',
      headers: buildHeaders(token),
      signal: AbortSignal.timeout(7000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, locations: [], error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, locations: [], error: String(data.error || `HTTP ${res.status}`) };
    }
    const rawList = Array.isArray(data.locations)
      ? data.locations
      : Array.isArray(data.rider_locations)
      ? data.rider_locations
      : [];
    const locations: RiderLocationRecord[] = (rawList as Record<string, unknown>[])
      .map((loc) => ({
        riderId: Number(loc.rider_id || 0),
        riderName: loc.rider_name ? String(loc.rider_name) : undefined,
        riderPhone: loc.rider_phone ? String(loc.rider_phone) : undefined,
        orderId: loc.order_id ? Number(loc.order_id) : null,
        orderNumber: loc.order_number ? String(loc.order_number) : null,
        orderStatus: loc.order_status ? String(loc.order_status) : null,
        deliveryAddress: loc.delivery_address ? String(loc.delivery_address) : null,
        customerName: loc.customer_name ? String(loc.customer_name) : null,
        latitude: Number(loc.latitude),
        longitude: Number(loc.longitude),
        speedKmh: loc.speed_kmh !== undefined && loc.speed_kmh !== null ? Number(loc.speed_kmh) : null,
        heading: loc.heading !== undefined && loc.heading !== null ? Number(loc.heading) : null,
        accuracyM: loc.accuracy_m !== undefined && loc.accuracy_m !== null ? Number(loc.accuracy_m) : null,
        batteryPct: loc.battery_pct !== undefined && loc.battery_pct !== null ? Number(loc.battery_pct) : null,
        recordedAt: String(loc.recorded_at || new Date().toISOString()),
      }))
      .filter(
        (l) =>
          l.riderId > 0 &&
          Number.isFinite(l.latitude) &&
          Number.isFinite(l.longitude) &&
          Math.abs(l.latitude) <= 90 &&
          Math.abs(l.longitude) <= 180 &&
          (l.latitude !== 0 || l.longitude !== 0)
      );
    return { ok: true, locations };
  } catch (err) {
    return {
      ok: false,
      locations: [],
      error: err instanceof Error ? err.message : 'GPS fetch error',
    };
  }
}

export async function syncPrintersToServerApi(
  serverUrl: string,
  token: string,
  kitchenPrinterName: string,
  cashierPrinterName: string,
  autoPrintEnabled: boolean,
  paperWidthMm: 58 | 80 = 80
): Promise<{ ok: boolean; error?: string; message?: string }> {
  if (!token.trim()) {
    return { ok: false, error: 'Enter X-Printer-Token before syncing to agha.pizza.' };
  }
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-sync.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        kitchen_printer_name: kitchenPrinterName,
        cashier_printer_name: cashierPrinterName,
        auto_print_enabled: autoPrintEnabled ? '1' : '0',
        paper_width_mm: paperWidthMm,
      }),
      signal: AbortSignal.timeout(15000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `Sync failed (${res.status})`) };
    }
    return {
      ok: true,
      message:
        String(data.message || '') ||
        'Unified printer saved to agha.pizza! Website, Mobile App, and Desktop POS now share this printer.',
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach printer-sync.php',
    };
  }
}

export async function clearPendingPrintQueueApi(
  serverUrl: string,
  token: string
): Promise<{ ok: boolean; cleared?: number; cursorOrderId?: number; error?: string }> {
  if (!token.trim()) {
    return { ok: false, error: 'Offline mode' };
  }
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-queue.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'clear_pending' }),
      signal: AbortSignal.timeout(10000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    }
    return {
      ok: true,
      cleared: Number(data.cleared || 0),
      cursorOrderId: Number(data.cursor_order_id || 0),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not reach printer-queue.php',
    };
  }
}

export async function deletePrintJobApi(
  serverUrl: string,
  token: string,
  jobId: number
): Promise<{ ok: boolean; deleted?: number; error?: string }> {
  if (!token.trim()) {
    return { ok: false, error: 'Offline mode' };
  }
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-queue.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'delete_job', job_id: jobId }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    }
    return { ok: true, deleted: Number(data.deleted || 1) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not delete print job',
    };
  }
}

export async function clearAllPrintQueueApi(
  serverUrl: string,
  token: string
): Promise<{ ok: boolean; deleted?: number; cursorOrderId?: number; error?: string }> {
  if (!token.trim()) {
    return { ok: false, error: 'Offline mode' };
  }
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-queue.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'clear_all' }),
      signal: AbortSignal.timeout(10000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    }
    return {
      ok: true,
      deleted: Number(data.deleted || 0),
      cursorOrderId: Number(data.cursor_order_id || 0),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not clear print queue',
    };
  }
}

export async function retryPrintJobApi(
  serverUrl: string,
  token: string,
  jobId: number
): Promise<{ ok: boolean; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-queue.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'retry_job', job_id: jobId }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not requeue print job',
    };
  }
}

export async function retryPendingPrintJobsApi(
  serverUrl: string,
  token: string
): Promise<{ ok: boolean; requeued?: number; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/printer-queue.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      cache: 'no-store',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'retry_pending' }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || `HTTP ${res.status}`) };
    return { ok: true, requeued: Number(data.requeued || 0) };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Could not requeue pending print jobs',
    };
  }
}

export async function remoteCreateOrderApi(
  serverUrl: string,
  token: string,
  payload: {
    serviceType: OrderServiceType;
    tableNumber?: string;
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
    riderId: number | null;
    cashierId?: number;
    cashierName?: string;
    collectedBy?: string;
    source?: OrderSource;
    discount: number;
    deliveryCharge: number;
    notes: string;
    paidNow: boolean;
    autoPrint: boolean;
    items: CartItem[];
  }
): Promise<{ ok: boolean; order_id?: number; order_number?: string; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({
      action: 'create_order',
      source: payload.source || 'POS',
      cashier_id: payload.cashierId || 0,
      cashier_name: payload.cashierName || '',
      collected_by: payload.paidNow ? payload.collectedBy || payload.cashierName || '' : '',
      service_type: payload.serviceType,
      table_number: payload.tableNumber || '',
      customer_name: payload.customerName,
      customer_phone: payload.customerPhone,
      delivery_address: payload.deliveryAddress,
      rider_id: payload.riderId || 0,
      discount: payload.discount,
      delivery_charge: payload.deliveryCharge,
      notes: payload.notes,
      paid_now: payload.paidNow,
      auto_print: payload.autoPrint,
      items: payload.items.map((i) => {
        const noteParts = [i.extraTopping ? 'Extra Cheese' : '', i.note || ''].filter(Boolean);
        const noteStr = noteParts.join(' · ');
        return {
          is_deal: i.isDeal ? 1 : 0,
          deal_id: i.isDeal ? (i.dealId || Math.abs(i.productId)) : null,
          product_id: i.isDeal ? null : i.productId,
          item_name: i.name,
          name: i.name,
          size_name: i.sizeName || null,
          qty: i.qty,
          unit_price: i.unitPrice,
          note: noteStr,
          notes: noteStr,
        };
      }),
    }),
    signal: AbortSignal.timeout(10000),
  });
  const { data, rawText } = await safeParseJsonResponse(res);
  if (!data) {
    return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
  }
  return {
    ok: Boolean(res.ok && data.ok),
    order_id: data.order_id ? Number(data.order_id) : undefined,
    order_number: data.order_number ? String(data.order_number) : undefined,
    error: data.error ? String(data.error) : undefined,
  };
}

export async function remoteAddOrderItemsApi(
  serverUrl: string,
  token: string,
  payload: {
    orderId: number;
    items: CartItem[];
    notes?: string;
    paidNow?: boolean;
    autoPrint?: boolean;
  }
): Promise<{ ok: boolean; order?: PosOrder; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        action: 'add_order_items',
        order_id: payload.orderId,
        notes: payload.notes || '',
        paid_now: Boolean(payload.paidNow),
        auto_print: Boolean(payload.autoPrint),
        items: payload.items.map((i) => {
          const noteParts = [i.extraTopping ? 'Extra Cheese' : '', i.note || ''].filter(Boolean);
          const noteStr = noteParts.join(' · ');
          return {
            is_deal: i.isDeal ? 1 : 0,
            deal_id: i.isDeal ? (i.dealId || Math.abs(i.productId)) : null,
            product_id: i.isDeal ? null : i.productId,
            item_name: i.name,
            name: i.name,
            size_name: i.sizeName || null,
            qty: i.qty,
            unit_price: i.unitPrice,
            note: noteStr,
            notes: noteStr,
          };
        }),
      }),
      signal: AbortSignal.timeout(10000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `Add items failed (${res.status})`) };
    }
    const mapped = data.order ? mapApiOrders([data.order]) : [];
    return {
      ok: true,
      order: mapped[0],
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error adding order items',
    };
  }
}

export async function remoteAssignRiderApi(
  serverUrl: string,
  token: string,
  orderId: number,
  riderId: number
): Promise<{ ok: boolean; riderId?: number; riderName?: string; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'assign_rider', order_id: orderId, rider_id: riderId }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) {
      return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    }
    if (!res.ok || !data.ok) {
      return { ok: false, error: String(data.error || `Rider assign failed (${res.status})`) };
    }
    return {
      ok: true,
      riderId: data.rider_id ? Number(data.rider_id) : riderId,
      riderName: data.rider_name ? String(data.rider_name) : undefined,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Network error assigning rider',
    };
  }
}

export async function remoteAddRiderApi(
  serverUrl: string,
  token: string,
  name: string,
  phone: string
): Promise<{ ok: boolean; rider?: RiderRecord; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'add_rider', name, phone }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || 'Could not add rider') };
    const r = (data.rider as Record<string, unknown>) || {};
    return {
      ok: true,
      rider: {
        id: Number(r.id || Date.now()),
        name: String(r.name || r.display_name || name),
        phone: String(r.phone || phone),
        active: Number(r.active ?? 1) === 1,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error adding rider' };
  }
}

export async function remoteToggleRiderApi(
  serverUrl: string,
  token: string,
  riderId: number
): Promise<{ ok: boolean; active?: boolean; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'toggle_rider', rider_id: riderId }),
      signal: AbortSignal.timeout(6000),
    });
    const { data } = await safeParseJsonResponse(res);
    if (!data || !data.ok) return { ok: false, error: String(data?.error || 'Could not update rider') };
    return { ok: true, active: Number(data.active ?? 1) === 1 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error updating rider' };
  }
}

export async function remoteTakePaymentApi(
  serverUrl: string,
  token: string,
  orderId: number,
  collectedById?: number,
  collectedByName?: string
): Promise<void> {
  if (!token.trim()) return;
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({
      action: 'take_payment',
      order_id: orderId,
      collected_by_id: collectedById || 0,
      collected_by: collectedByName || '',
      cashier_id: collectedById || 0,
      cashier_name: collectedByName || '',
    }),
    signal: AbortSignal.timeout(5000),
  });
}

export async function remoteUpdateStatusApi(
  serverUrl: string,
  token: string,
  orderId: number,
  status: OrderStatus
): Promise<void> {
  if (!token.trim()) return;
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  await fetch(endpoint, {
    method: 'POST',
    headers: buildHeaders(token),
    body: JSON.stringify({ action: 'update_status', order_id: orderId, status }),
    signal: AbortSignal.timeout(5000),
  });
}

export async function remoteNightCloseApi(
  serverUrl: string,
  token: string,
  mode: 'delete_all' | 'delete_today' = 'delete_all'
): Promise<{ ok: boolean; affected?: number; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;

  let lastErr: unknown = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        cache: 'no-store',
        headers: buildHeaders(token),
        body: JSON.stringify({ action: 'night_close', mode }),
        signal: AbortSignal.timeout(45000),
      });
      const { data, rawText } = await safeParseJsonResponse(res);
      if (!data) {
        return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
      }
      return {
        ok: Boolean(res.ok && data.ok),
        affected: typeof data.affected === 'number' ? data.affected : Number(data.affected || 0),
        error: data.error ? String(data.error) : undefined,
      };
    } catch (err) {
      lastErr = err;
      if (attempt === 0) {
        await new Promise((r) => setTimeout(r, 800));
      }
    }
  }
  const msg = lastErr instanceof Error ? lastErr.message : 'Request timed out';
  return {
    ok: false,
    error: `${msg}. Upload the latest fast pos-desktop.php to /admin/api/pos-desktop.php on agha.pizza so full history delete completes in < 1 second.`,
  };
}

export async function remoteCreateStaffApi(
  serverUrl: string,
  token: string,
  payload: {
    username: string;
    password: string;
    role: 'Cashier' | 'Rider' | 'Waiter' | 'Manager';
    displayName?: string;
    phone?: string;
  }
): Promise<{ ok: boolean; staff?: StaffAccountRecord; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Saved locally (offline mode)' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        action: 'create_staff',
        username: payload.username,
        password: payload.password,
        role: payload.role,
        display_name: payload.displayName || payload.username,
        phone: payload.phone || '',
      }),
      signal: AbortSignal.timeout(8000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || 'Could not create staff') };
    const s = (data.staff as Record<string, unknown>) || {};
    return {
      ok: true,
      staff: {
        id: Number(s.id || Date.now()),
        username: String(s.username || payload.username),
        displayName: String(s.display_name || payload.displayName || payload.username),
        role: String(s.role || payload.role) as StaffRole,
        phone: String(s.phone || payload.phone || ''),
        active: Number(s.active ?? 1) === 1,
        riderId: s.rider_id ? Number(s.rider_id) : null,
      },
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error creating staff' };
  }
}

export async function remoteToggleStaffApi(
  serverUrl: string,
  token: string,
  staffId: number
): Promise<{ ok: boolean; active?: boolean; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({ action: 'toggle_staff', staff_id: staffId }),
      signal: AbortSignal.timeout(6000),
    });
    const { data } = await safeParseJsonResponse(res);
    if (!data || !data.ok) return { ok: false, error: String(data?.error || 'Toggle failed') };
    return { ok: true, active: Number(data.active ?? 1) === 1 };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error' };
  }
}

export async function remoteUploadProductImageApi(
  serverUrl: string,
  token: string,
  name: string,
  imageBase64: string
): Promise<{ ok: boolean; imagePath?: string; imageUrl?: string; error?: string }> {
  if (!token.trim()) return { ok: false, error: 'Offline mode — kept local preview image' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        action: 'upload_product_image',
        name,
        image_base64: imageBase64,
      }),
      signal: AbortSignal.timeout(12000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || 'Upload failed') };
    return {
      ok: true,
      imagePath: String(data.image_path || ''),
      imageUrl: String(data.image_url || ''),
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error uploading image' };
  }
}

export async function remoteSaveProductApi(
  serverUrl: string,
  token: string,
  payload: {
    productId?: number;
    dealId?: number;
    isDeal?: boolean;
    name: string;
    category: string;
    description?: string;
    basePrice: number;
    isPizza: boolean;
    image?: string;
    sizes?: ProductSize[];
  }
): Promise<{
  ok: boolean;
  productId?: number;
  dealId?: number;
  products?: MenuProduct[];
  error?: string;
}> {
  if (!token.trim()) return { ok: false, error: 'Saved locally (offline mode)' };
  const endpoint = `${cleanBaseUrl(serverUrl)}/admin/api/pos-desktop.php`;
  const isDeal =
    Boolean(payload.isDeal) ||
    Boolean(payload.dealId) ||
    payload.category.trim().toLowerCase() === 'deals';
  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildHeaders(token),
      body: JSON.stringify({
        action: isDeal ? 'save_deal' : 'save_product',
        product_id: isDeal ? 0 : payload.productId || 0,
        deal_id: isDeal ? payload.dealId || 0 : 0,
        is_deal: isDeal ? 1 : 0,
        name: payload.name,
        category: payload.category,
        description: payload.description || '',
        base_price: payload.basePrice,
        price: payload.basePrice,
        is_pizza: payload.isPizza ? 1 : 0,
        image: payload.image || '',
        sizes: payload.sizes || [],
      }),
      signal: AbortSignal.timeout(9000),
    });
    const { data, rawText } = await safeParseJsonResponse(res);
    if (!data) return { ok: false, error: summarizeNonJsonError(res.status, endpoint, rawText) };
    if (!res.ok || !data.ok) return { ok: false, error: String(data.error || 'Could not save item') };
    const bust = String(Date.now());
    const mappedProducts = mapApiProducts(data.products, serverUrl, bust) || [];
    const mappedDeals = mapApiDeals(data.deals, serverUrl, bust);
    const merged =
      mappedProducts.length > 0 || mappedDeals.length > 0
        ? [...mappedProducts, ...mappedDeals]
        : undefined;
    return {
      ok: true,
      productId: Number(data.product_id || payload.productId || 0),
      dealId: data.deal_id ? Number(data.deal_id) : payload.dealId,
      products: merged,
    };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : 'Network error saving product' };
  }
}
