import { useMemo, useState } from 'react';
import {
  Bike,
  CheckCircle2,
  Eye,
  FileText,
  Monitor,
  MoonStar,
  PackageCheck,
  Printer,
  Receipt,
  Search,
  ShieldAlert,
  Trash2,
  UserCheck,
  Users,
  X,
} from 'lucide-react';
import { DEFAULT_BRIDGE_SETTINGS } from '../data/aghaMenu';
import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import {
  buildShiftReportThermalHtml,
  computeShiftReportSummary,
} from '../utils/thermalPrintHtml';

interface NightClosePanelProps {
  orders: PosOrder[];
  settings?: PrinterBridgeSettings;
  cashierName?: string;
  logoSrc?: string;
  onPrintThermalReport?: (paperWidthMm: 58 | 80) => void;
  onNightClearOrders: () => Promise<{ ok: boolean; message: string } | void> | void;
}

export function NightClosePanel({
  orders,
  settings,
  cashierName,
  logoSrc,
  onPrintThermalReport,
  onNightClearOrders,
}: NightClosePanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [reportWidthMm, setReportWidthMm] = useState<58 | 80>(58);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const paidOrders = orders.filter((o) => o.paymentStatus === 'Paid');
  const paidSales = paidOrders.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  const unpaidTotal = orders
    .filter((o) => o.paymentStatus !== 'Paid')
    .reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  const grossSales = orders.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);

  const channels = useMemo(() => {
    const sum = (list: PosOrder[]) => ({
      count: list.length,
      total: list.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0),
    });
    return {
      pos: sum(orders.filter((o) => o.source === 'POS')),
      waiter: sum(orders.filter((o) => o.source === 'WAITER')),
      whatsapp: sum(orders.filter((o) => o.source === 'WHATSAPP')),
      online: sum(orders.filter((o) => o.source === 'WEB' || o.source === 'MOBILE_APP')),
    };
  }, [orders]);

  const summary = useMemo(() => computeShiftReportSummary(orders), [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        String(o.orderNumber || '').toLowerCase().includes(q) ||
        String(o.customerName || '').toLowerCase().includes(q) ||
        String(o.customerPhone || '').toLowerCase().includes(q) ||
        String(o.source || '').toLowerCase().includes(q) ||
        String(o.waiterName || '').toLowerCase().includes(q) ||
        String(o.riderName || '').toLowerCase().includes(q) ||
        String(o.collectedBy || '').toLowerCase().includes(q)
    );
  }, [orders, search]);

  const handleConfirmClear = async () => {
    setBusy(true);
    try {
      const res = await onNightClearOrders();
      setConfirmOpen(false);
      if (res && typeof res === 'object' && 'message' in res) {
        setNotice({ ok: res.ok, text: res.message });
      } else {
        setNotice({
          ok: true,
          text: 'All order history & print queue permanently deleted! Saved Customers, Menu, and Riders remain intact.',
        });
      }
    } finally {
      setBusy(false);
    }
  };

  const previewHtml = useMemo(() => {
    if (!previewOpen) return '';
    return buildShiftReportThermalHtml(orders, settings || DEFAULT_BRIDGE_SETTINGS, {
      cashierName,
      logoDataUrl: logoSrc,
      paperWidthMm: reportWidthMm,
    });
  }, [previewOpen, orders, settings, cashierName, logoSrc, reportWidthMm]);

  const handlePrintThermal = (widthMm: 58 | 80 = reportWidthMm) => {
    if (onPrintThermalReport) {
      onPrintThermalReport(widthMm);
    } else {
      window.print();
    }
    setNotice({
      ok: true,
      text: `${widthMm}mm Shift Close Z-Report sent to thermal printer (${orders.length} orders · Rs. ${grossSales.toLocaleString()}).`,
    });
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Shift Report &amp; Night Close
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Review complete shift sales, print 58mm Z-Report directly to thermal printer, and close the shift.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => handlePrintThermal(58)}
            className="btn-primary btn-md"
          >
            <Printer className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Print 58mm Report</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setReportWidthMm(58);
              setPreviewOpen(true);
            }}
            className="btn-secondary btn-md"
          >
            <Eye className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>58mm Preview</span>
          </button>
          <button
            type="button"
            onClick={() => window.print()}
            className="btn-secondary btn-md"
          >
            <Printer className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Export PDF / Print Report</span>
          </button>
          <button
            type="button"
            disabled={orders.length === 0}
            onClick={() => setConfirmOpen(true)}
            className="btn-danger-outline btn-md"
          >
            <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Delete All Orders</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`flex items-start gap-3 rounded-xl border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-950 dark:text-amber-200'
          }`}
        >
          {notice.ok ? (
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          ) : (
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      {confirmOpen && (
        <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5 text-sm font-medium text-red-900 dark:text-red-200">
            <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
            <span>
              Permanently delete ALL {orders.length} orders (Rs. {grossSales.toLocaleString()}) from POS &amp; agha.pizza history? This cannot be undone.
            </span>
          </div>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              disabled={busy}
              onClick={() => setConfirmOpen(false)}
              className="btn-secondary btn-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleConfirmClear}
              className="btn-primary btn-md"
            >
              {busy ? 'Deleting Permanently...' : 'Yes, Delete All Orders'}
            </button>
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 surface-card p-6">
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Shift Total Sales</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            Rs. {grossSales.toLocaleString()}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {orders.length} total orders
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Collected Cash</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            Rs. {paidSales.toLocaleString()}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {paidOrders.length} paid bills
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Unpaid / COD Pending</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            Rs. {unpaidTotal.toLocaleString()}
          </div>
          <div className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
            {orders.length - paidOrders.length} open
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Channel Split</div>
          <div className="mt-1.5 space-y-0.5 text-xs font-mono text-slate-700 dark:text-zinc-300 tabular-nums">
            {channels.pos.count > 0 && (
              <div>POS Counter: {channels.pos.total.toLocaleString()} PKR ({channels.pos.count})</div>
            )}
            {channels.waiter.count > 0 && (
              <div>Waiter App: {channels.waiter.total.toLocaleString()} PKR ({channels.waiter.count})</div>
            )}
            {channels.whatsapp.count > 0 && (
              <div>WhatsApp: {channels.whatsapp.total.toLocaleString()} PKR ({channels.whatsapp.count})</div>
            )}
            {channels.online.count > 0 && (
              <div>Online (Web/App): {channels.online.total.toLocaleString()} PKR ({channels.online.count})</div>
            )}
            {orders.length === 0 && <div className="text-slate-400">No sales recorded yet</div>}
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
        <section className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2.5">
            <div className="flex items-center gap-2">
              <Monitor className="h-4 w-4 text-slate-700 dark:text-zinc-300" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                POS Staff Collection
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
              {summary.posStaff.length} staff
            </span>
          </div>
          {summary.posStaff.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No POS counter orders in this shift.
            </p>
          ) : (
            <div className="space-y-2">
              {summary.posStaff.map((p) => (
                <div
                  key={p.name}
                  className="border-b border-slate-100 dark:border-zinc-800/70 pb-1.5 last:border-b-0 last:pb-0 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {p.name}
                      </span>
                      <span className="ml-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                        ({p.count} ord)
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                      {p.total.toLocaleString()} PKR
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    <span>Paid: {p.paidTotal.toLocaleString()} PKR</span>
                    {p.pendingTotal > 0 && (
                      <span>Open: {p.pendingTotal.toLocaleString()} PKR</span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
        <section className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2.5">
            <div className="flex items-center gap-2">
              <UserCheck className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Cash Taken By (Marked Paid)
              </h2>
            </div>
            <span className="font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-400 tabular-nums">
              Rs. {summary.paidSales.toLocaleString()}
            </span>
          </div>
          {summary.cashCollectors.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No paid bills recorded yet.
            </p>
          ) : (
            <div className="space-y-2">
              {summary.cashCollectors.map((c) => (
                <div
                  key={c.name}
                  className="flex items-center justify-between text-xs border-b border-slate-100 dark:border-zinc-800/70 pb-1.5 last:border-b-0 last:pb-0"
                >
                  <div>
                    <span className="font-semibold text-slate-900 dark:text-zinc-100">
                      {c.name}
                    </span>
                    <span className="ml-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                      ({c.count} {c.count === 1 ? 'bill' : 'bills'})
                    </span>
                  </div>
                  <span className="font-mono font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
                    Rs. {c.total.toLocaleString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2.5">
            <div className="flex items-center gap-2">
              <Users className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Waiter Collection
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
              {summary.waiters.length} active
            </span>
          </div>
          {summary.waiters.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No waiter orders in this shift.
            </p>
          ) : (
            <div className="space-y-2">
              {summary.waiters.map((w) => (
                <div
                  key={w.name}
                  className="border-b border-slate-100 dark:border-zinc-800/70 pb-1.5 last:border-b-0 last:pb-0 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {w.name}
                      </span>
                      <span className="ml-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                        ({w.count} ord)
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                      Rs. {w.total.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    <span>Paid: Rs. {w.paidTotal.toLocaleString()}</span>
                    <span>Pending: Rs. {w.pendingTotal.toLocaleString()}</span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>

        <section className="surface-card p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-2.5">
            <div className="flex items-center gap-2">
              <Bike className="h-4 w-4 text-[#c8172c] dark:text-red-400" strokeWidth={1.75} />
              <h2 className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
                Rider Collection
              </h2>
            </div>
            <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
              {summary.riders.length} active
            </span>
          </div>
          {summary.riders.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-zinc-400">
              No rider-assigned deliveries in this shift.
            </p>
          ) : (
            <div className="space-y-2">
              {summary.riders.map((r) => (
                <div
                  key={r.name}
                  className="border-b border-slate-100 dark:border-zinc-800/70 pb-1.5 last:border-b-0 last:pb-0 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="font-semibold text-slate-900 dark:text-zinc-100">
                        {r.name}
                      </span>
                      <span className="ml-1.5 text-slate-500 dark:text-zinc-400 tabular-nums">
                        ({r.count} del)
                      </span>
                    </div>
                    <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                      Rs. {r.total.toLocaleString()}
                    </span>
                  </div>
                  <div className="mt-0.5 flex items-center justify-between text-[11px] font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                    <span>Settled: Rs. {r.paidTotal.toLocaleString()}</span>
                    <span className="text-amber-700 dark:text-amber-400 font-semibold">
                      COD With Rider: Rs. {r.codPendingTotal.toLocaleString()}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}
        </section>
      </div>

      {/* Exact Products & Deals Sold (zero extra items) */}
      <section className="surface-card p-6 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <PackageCheck className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                Products &amp; Deals Sold (Z-Report Breakdown)
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Shows only items &amp; deals actually sold in this shift — exact quantities and PKR totals.
              </p>
            </div>
          </div>
          <span className="font-mono text-xs font-semibold text-slate-600 dark:text-zinc-300 tabular-nums">
            {summary.itemsSold.length} sold items
          </span>
        </div>

        {summary.itemsSold.length === 0 ? (
          <p className="py-4 text-center text-xs text-slate-500 dark:text-zinc-400">
            No items sold yet in this shift.
          </p>
        ) : (
          <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {summary.itemsSold.map((item) => (
              <div
                key={item.label}
                className="flex items-center justify-between gap-3 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 px-3.5 py-2.5 text-xs"
              >
                <div className="min-w-0 font-semibold text-slate-900 dark:text-zinc-100 truncate">
                  {item.label}{' '}
                  <span className="ml-1 font-mono font-bold text-[#c8172c] dark:text-red-400 tabular-nums">
                    x{Math.round(item.qty)}
                  </span>
                </div>
                <span className="font-mono font-bold text-slate-900 dark:text-zinc-100 tabular-nums shrink-0">
                  {Math.round(item.total).toLocaleString()} PKR
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Read-only Shift Orders Ledger (Anti-Fraud: No Single-Order Delete in Night Close) */}
      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                Shift Orders Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Locked audit list for cash verification. Single-order deletion is disabled to protect shift cash integrity.
              </p>
            </div>
          </div>

          <div className="relative w-full sm:w-64">
            <Search
              className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400"
              strokeWidth={1.75}
            />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search order #, waiter, rider, cash by..."
              className="input-clean pl-9 py-1.5 text-xs"
            />
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead>
              <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                <th className="py-2 pr-3">Order #</th>
                <th className="py-2 pr-3">Source</th>
                <th className="py-2 pr-3">Customer</th>
                <th className="py-2 pr-3">Type</th>
                <th className="py-2 pr-3">Waiter / Rider / Cash By</th>
                <th className="py-2 pr-3">Payment</th>
                <th className="py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => {
                const isOnline =
                  order.source === 'WEB' ||
                  order.source === 'MOBILE_APP' ||
                  order.source === 'WHATSAPP';
                const waiter = !isOnline ? (order.waiterName || '').trim() : '';
                const rider = (order.riderName || '').trim();
                const cashBy =
                  order.paymentStatus === 'Paid'
                    ? (order.collectedBy || order.cashierName || '').trim()
                    : '';
                return (
                <tr
                  key={order.id}
                  className="border-b border-slate-100 dark:border-zinc-800/80 hover:bg-slate-50 dark:hover:bg-zinc-800/40"
                >
                  <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 dark:text-zinc-100">
                    {order.orderNumber}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={
                        order.source === 'WHATSAPP'
                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                          : order.source === 'WAITER'
                          ? 'font-semibold text-blue-700 dark:text-blue-400'
                          : order.source === 'WEB' || order.source === 'MOBILE_APP'
                          ? 'font-semibold text-[#c8172c] dark:text-red-400'
                          : 'text-slate-600 dark:text-zinc-400'
                      }
                    >
                      {order.source === 'WHATSAPP'
                        ? 'WhatsApp'
                        : order.source === 'WEB'
                        ? 'Website'
                        : order.source === 'MOBILE_APP'
                        ? 'Mobile App'
                        : order.source === 'WAITER'
                        ? 'Waiter App'
                        : 'POS Counter'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <div className="font-medium text-slate-900 dark:text-zinc-100">
                      {order.customerName}
                    </div>
                    {order.customerPhone && (
                      <div className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                        {order.customerPhone}
                      </div>
                    )}
                  </td>
                  <td className="py-2.5 pr-3 text-slate-600 dark:text-zinc-300">
                    {order.serviceType === 'DINE_IN'
                      ? `Table ${order.tableNumber || '—'}`
                      : order.serviceType === 'PICKUP'
                      ? 'Takeaway'
                      : 'Delivery'}
                  </td>
                  <td className="py-2.5 pr-3 text-[11px] space-y-0.5 text-slate-600 dark:text-zinc-300">
                    {waiter && <div>Waiter: <span className="font-semibold text-slate-900 dark:text-zinc-100">{waiter}</span></div>}
                    {rider && <div>Rider: <span className="font-semibold text-slate-900 dark:text-zinc-100">{rider}</span></div>}
                    {cashBy && (
                      <div className="text-emerald-700 dark:text-emerald-400">
                        Cash By: <span className="font-semibold">{cashBy}</span>
                      </div>
                    )}
                    {!waiter && !rider && !cashBy && <span className="text-slate-400">—</span>}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`font-semibold ${
                        order.paymentStatus === 'Paid'
                          ? 'text-emerald-700 dark:text-emerald-400'
                          : 'text-amber-700 dark:text-amber-400'
                      }`}
                    >
                      {order.paymentStatus}
                    </span>
                  </td>
                  <td className="py-2.5 text-right font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                    Rs. {order.grandTotal.toLocaleString()}
                  </td>
                </tr>
                );
              })}
              {filteredOrders.length === 0 && (
                <tr>
                  <td colSpan={7} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                    No orders recorded in this shift report.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="surface-card border-red-200/90 dark:border-red-900/70 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <MoonStar className="mt-0.5 h-5 w-5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              End-of-Night Full Report Clear
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
              Clears all {orders.length} orders and thermal print queue logs from this POS and <span className="font-mono text-xs">agha.pizza</span> while keeping saved Customers, Riders, and Menu items untouched.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <button
            type="button"
            onClick={() => handlePrintThermal(58)}
            className="btn-secondary btn-lg"
          >
            <Printer className="h-4 w-4" strokeWidth={1.75} />
            <span>Print 58mm Report Before Closing</span>
          </button>
          <button
            type="button"
            disabled={orders.length === 0}
            onClick={() => setConfirmOpen(true)}
            className="btn-danger-outline btn-lg"
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            <span>Delete All Order History Permanently</span>
          </button>
        </div>
      </section>

      {previewOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="58mm Night Close Thermal Report Preview"
          className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
          onClick={() => setPreviewOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.35)] overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
              <div className="flex items-center gap-2.5">
                <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-[#c8172c] text-white">
                  <Receipt className="h-4 w-4" strokeWidth={1.75} />
                </span>
                <div>
                  <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    Shift Close Z-Report
                  </h3>
                  <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                    {reportWidthMm}mm thermal roll · {orders.length} orders
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <div className="flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 text-[11px] font-semibold">
                  <button
                    type="button"
                    onClick={() => setReportWidthMm(58)}
                    className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                      reportWidthMm === 58
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    58mm
                  </button>
                  <button
                    type="button"
                    onClick={() => setReportWidthMm(80)}
                    className={`rounded-md px-2.5 py-1 cursor-pointer transition-colors ${
                      reportWidthMm === 80
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-500 dark:text-zinc-400'
                    }`}
                  >
                    80mm
                  </button>
                </div>

                <button
                  type="button"
                  onClick={() => setPreviewOpen(false)}
                  aria-label="Close report preview"
                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 cursor-pointer"
                >
                  <X className="h-4 w-4" strokeWidth={1.75} />
                </button>
              </div>
            </div>

            <div className="max-h-[65vh] overflow-y-auto p-5 flex justify-center bg-slate-100 dark:bg-zinc-950/60">
              <div
                className={`bg-white rounded-lg border border-slate-200 shadow-sm overflow-hidden ${
                  reportWidthMm === 58 ? 'w-[248px]' : 'w-[330px]'
                }`}
              >
                <iframe
                  title="Thermal Night Close Z-Report Preview"
                  srcDoc={previewHtml}
                  className="w-full h-[460px] border-0 bg-white"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2.5 border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setPreviewOpen(false)}
                className="btn-secondary btn-md"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => {
                  handlePrintThermal(reportWidthMm);
                  setPreviewOpen(false);
                }}
                className="btn-primary btn-md"
              >
                <Printer className="h-4 w-4" strokeWidth={1.75} />
                <span>Print {reportWidthMm}mm Z-Report</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
