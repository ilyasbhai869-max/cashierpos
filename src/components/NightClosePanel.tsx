import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FileText,
  MoonStar,
  Printer,
  Search,
  ShieldAlert,
  Trash2,
} from 'lucide-react';
import { PosOrder } from '../types/pos';

interface NightClosePanelProps {
  orders: PosOrder[];
  onDeleteOrder: (orderId: number) => Promise<{ ok: boolean; message: string } | void> | void;
  onNightClearOrders: () => Promise<{ ok: boolean; message: string } | void> | void;
}

export function NightClosePanel({
  orders,
  onDeleteOrder,
  onNightClearOrders,
}: NightClosePanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const paidOrders = orders.filter((o) => o.paymentStatus === 'Paid');
  const paidSales = paidOrders.reduce((s, o) => s + o.grandTotal, 0);
  const unpaidTotal = orders
    .filter((o) => o.paymentStatus !== 'Paid')
    .reduce((s, o) => s + o.grandTotal, 0);
  const grossSales = orders.reduce((s, o) => s + o.grandTotal, 0);

  const channels = useMemo(() => {
    const sum = (list: PosOrder[]) => ({
      count: list.length,
      total: list.reduce((s, o) => s + o.grandTotal, 0),
    });
    return {
      pos: sum(orders.filter((o) => o.source === 'POS')),
      whatsapp: sum(orders.filter((o) => o.source === 'WHATSAPP')),
      online: sum(orders.filter((o) => o.source === 'WEB' || o.source === 'MOBILE_APP')),
      waiter: sum(orders.filter((o) => o.source === 'WAITER')),
    };
  }, [orders]);

  const filteredOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return orders;
    return orders.filter(
      (o) =>
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q) ||
        o.source.toLowerCase().includes(q)
    );
  }, [orders, search]);

  const handleDeleteSingle = async (order: PosOrder) => {
    setDeletingId(order.id);
    try {
      const res = await onDeleteOrder(order.id);
      setConfirmDeleteId(null);
      if (res && typeof res === 'object' && 'message' in res) {
        setNotice({ ok: res.ok, text: `${order.orderNumber}: ${res.message}` });
      } else {
        setNotice({
          ok: true,
          text: `Permanently deleted order ${order.orderNumber} (Rs. ${order.grandTotal.toLocaleString()}).`,
        });
      }
    } finally {
      setDeletingId(null);
    }
  };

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

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Shift Report &amp; Night Close
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Review shift sales, export/print Z-Report PDF, delete individual orders, or reset tonight&apos;s shift data.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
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
              {busy ? 'Deleting Permanently...' : 'Yes, Delete Permanently'}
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
            <div>POS: Rs. {channels.pos.total.toLocaleString()} ({channels.pos.count})</div>
            <div>WhatsApp: Rs. {channels.whatsapp.total.toLocaleString()} ({channels.whatsapp.count})</div>
            <div>Online: Rs. {channels.online.total.toLocaleString()} · Waiter: {channels.waiter.count}</div>
          </div>
        </div>
      </div>

      {/* Orders Report Table with Individual Delete Option */}
      <section className="surface-card p-6 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
          <div className="flex items-center gap-2">
            <FileText className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />
            <div>
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                Shift Orders Ledger
              </h2>
              <p className="text-xs text-slate-500 dark:text-zinc-400">
                Delete any test/cancelled order individually or clear the entire shift below.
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
              placeholder="Search order #, phone, source..."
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
                <th className="py-2 pr-3">Payment</th>
                <th className="py-2 pr-3 text-right">Amount</th>
                <th className="py-2 text-right">Delete</th>
              </tr>
            </thead>
            <tbody>
              {filteredOrders.map((order) => (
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
                        ? 'Waiter'
                        : 'POS'}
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
                  <td className="py-2.5 pr-3 text-right font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                    Rs. {order.grandTotal.toLocaleString()}
                  </td>
                  <td className="py-2.5 text-right">
                    {confirmDeleteId === order.id ? (
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={deletingId === order.id}
                          onClick={() => void handleDeleteSingle(order)}
                          className="btn-primary btn-sm"
                        >
                          {deletingId === order.id ? 'Deleting...' : 'Confirm'}
                        </button>
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(null)}
                          className="btn-secondary btn-sm"
                        >
                          Cancel
                        </button>
                      </div>
                    ) : (
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteId(order.id)}
                        className="btn-danger-outline btn-sm"
                      >
                        <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>Delete</span>
                      </button>
                    )}
                  </td>
                </tr>
              ))}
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

        <button
          type="button"
          disabled={orders.length === 0}
          onClick={() => setConfirmOpen(true)}
          className="btn-danger-outline btn-lg"
        >
          <Trash2 className="h-4 w-4" strokeWidth={1.75} />
          <span>Delete All Order History Permanently</span>
        </button>
      </section>
    </div>
  );
}
