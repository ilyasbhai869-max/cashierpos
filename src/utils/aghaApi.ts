import { CustomerRecord, PosOrder, PrinterBridgeSettings, RiderRecord } from '../types/pos';

export interface LoginResponse {
  ok: boolean;
  error?: string;
  user?: { id: number; username: string; role: string };
  bridge_token?: string;
  kitchen_printer_name?: string;
  cashier_printer_name?: string;
}

export interface PingResponse {
  ok: boolean;
  restaurant_name?: string;
  kitchen_printer_name?: string;
  cashier_printer_name?: string;
  error?: string;
}

function normalizeUrl(serverUrl: string): string {
  const trimmed = serverUrl.trim().replace(/\/+$/, '');
  if (!trimmed) return 'https://agha.pizza';
  if (!/^https?:\/\//i.test(trimmed)) return `https://${trimmed}`;
  return trimmed;
}

export async function apiLoginAgha(
  serverUrl: string,
  username: string,
  password: string
): Promise<LoginResponse> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-login.php`;
  const res = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
    signal: AbortSignal.timeout(8000),
  });
  return (await res.json()) as LoginResponse;
}

export async function apiPingAgha(
  serverUrl: string,
  bridgeToken: string
): Promise<PingResponse> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-desktop.php?action=ping`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'X-Printer-Token': bridgeToken },
    signal: AbortSignal.timeout(6000),
  });
  return (await res.json()) as PingResponse;
}

export async function apiSaveUnifiedPrinters(
  settings: PrinterBridgeSettings
): Promise<{ ok: boolean; error?: string }> {
  const url = `${normalizeUrl(settings.serverUrl)}/admin/api/pos-desktop.php`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Printer-Token': settings.bridgeToken,
    },
    body: JSON.stringify({
      action: 'save_printers',
      kitchen_printer_name: settings.kitchenPrinterName,
      cashier_printer_name: settings.cashierPrinterName,
    }),
    signal: AbortSignal.timeout(6000),
  });
  return (await res.json()) as { ok: boolean; error?: string };
}

export async function apiBootstrapAgha(
  serverUrl: string,
  bridgeToken: string
): Promise<{
  ok: boolean;
  orders?: PosOrder[];
  customers?: CustomerRecord[];
  riders?: RiderRecord[];
  error?: string;
}> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-desktop.php?action=bootstrap`;
  const res = await fetch(url, {
    method: 'GET',
    headers: { 'X-Printer-Token': bridgeToken },
    signal: AbortSignal.timeout(8000),
  });
  return (await res.json()) as {
    ok: boolean;
    orders?: PosOrder[];
    customers?: CustomerRecord[];
    riders?: RiderRecord[];
    error?: string;
  };
}

export async function apiLookupCustomerByPhone(
  serverUrl: string,
  bridgeToken: string,
  phone: string
): Promise<{ id: number; name: string; phone: string; last_address: string } | null> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/customer-lookup.php?phone=${encodeURIComponent(phone)}`;
  const res = await fetch(url, {
    headers: { 'X-Printer-Token': bridgeToken },
    signal: AbortSignal.timeout(5000),
  });
  const data = (await res.json()) as {
    ok?: boolean;
    matches?: { id: number; name: string; phone: string; last_address: string }[];
  };
  return data.matches?.[0] || null;
}

export async function apiCreateOrderAgha(
  serverUrl: string,
  bridgeToken: string,
  payload: Record<string, unknown>
): Promise<{ ok: boolean; order_id?: number; order_number?: string; error?: string }> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-desktop.php`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Printer-Token': bridgeToken,
    },
    body: JSON.stringify({ action: 'create_order', ...payload }),
    signal: AbortSignal.timeout(8000),
  });
  return (await res.json()) as {
    ok: boolean;
    order_id?: number;
    order_number?: string;
    error?: string;
  };
}

export async function apiAssignRiderAgha(
  serverUrl: string,
  bridgeToken: string,
  orderId: number,
  riderId: number
): Promise<{ ok: boolean; error?: string }> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-desktop.php`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Printer-Token': bridgeToken,
    },
    body: JSON.stringify({ action: 'assign_rider', order_id: orderId, rider_id: riderId }),
    signal: AbortSignal.timeout(6000),
  });
  return (await res.json()) as { ok: boolean; error?: string };
}

export async function apiNightCloseAgha(
  serverUrl: string,
  bridgeToken: string
): Promise<{ ok: boolean; affected?: number; error?: string }> {
  const url = `${normalizeUrl(serverUrl)}/admin/api/pos-desktop.php`;
  const res = await fetch(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Printer-Token': bridgeToken,
    },
    body: JSON.stringify({ action: 'night_close', mode: 'delete_today' }),
    signal: AbortSignal.timeout(8000),
  });
  return (await res.json()) as { ok: boolean; affected?: number; error?: string };
}
