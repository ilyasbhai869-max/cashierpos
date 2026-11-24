import { useMemo, useState } from 'react';
import { Check, Eye, Printer, Receipt, Search, Trash2, Truck } from 'lucide-react';
import { OrderServiceType, PosOrder, RiderRecord } from '../types/pos';

interface OrdersDispatchPanelProps {
  orders: PosOrder[];
  riders: RiderRecord[];
  onAssignRider: (orderId: number, riderId: number) => void;
  onPrintOrder: (order: PosOrder, kind: 'kot' | 'receipt') => void;
  onPreviewBill: (order: PosOrder) => void;
  onTakePayment: (orderId: number) => void;
  onUpdateStatus: (orderId: number, status: PosOrder['status']) => void;
  onDeleteOrder?: (orderId: number) => Promise<{ ok: boolean; message: string } | void> | void;
  onDeleteAllOrders?: () => Promise<{ ok: boolean; message: string } | void> | void;
  onOpenBills: () => void;
}

export function OrdersDispatchPanel({
  orders,
  riders,
  onAssignRider,
  onPrintOrder,
  onPreviewBill,
  onTakePayment,
  onUpdateStatus,
  onDeleteOrder,
  onDeleteAllOrders,
  onOpenBills,
}: OrdersDispatchPanelProps) {
  const [filter, setFilter] = useState<'ALL' | 'POS' | 'ONLINE' | 'WAITER' | OrderServiceType>('ALL');
  const [search, setSearch] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [confirmDeleteAll, setConfirmDeleteAll] = useState(false);
  const [deletingAll, setDeletingAll] = useState(false);
  const [deleteNotice, setDeleteNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const typeOk =
        filter === 'ALL'
          ? true
          : filter === 'POS'
          ? o.source === 'POS'
          : filter === 'ONLINE'
          ? o.source === 'WEB' || o.source === 'MOBILE_APP' || o.source === 'WHATSAPP'
          : filter === 'WAITER'
          ? o.source === 'WAITER'
          : o.serviceType === filter;
      const qOk =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q);
      return typeOk && qOk;
    });
  }, [orders, filter, search]);

  const paidSales = orders
    .filter((o) => o.paymentStatus === 'Paid')
    .reduce((sum, o) => sum + o.grandTotal, 0);
  const posCount = orders.filter((o) => o.source === 'POS').length;
  const onlineCount = orders.filter(
    (o) => o.source === 'WEB' || o.source === 'MOBILE_APP' || o.source === 'WHATSAPP'
  ).length;
  const waiterCount = orders.filter((o) => o.source === 'WAITER').length;
  const deliveryCount = orders.filter((o) => o.serviceType === 'DELIVERY').length;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Live Orders Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Smart live sync · Counter (POS), Waiter App, WhatsApp, and Website (<span className="font-mono">agha.pizza</span>) orders.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={onOpenBills}
            className="btn-secondary btn-md"
          >
            <Receipt className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Open Bill &amp; Receipt</span>
          </button>
          {onDeleteAllOrders && (
            <button
              type="button"
              disabled={orders.length === 0 || deletingAll}
              onClick={() => setConfirmDeleteAll(true)}
              className="btn-danger-outline btn-md"
            >
              <Trash2 className="h-[15px] w-[15px]" strokeWidth={1.75} />
              <span>Delete All Orders</span>
            </button>
          )}
        </div>
      </div>

      {confirmDeleteAll && onDeleteAllOrders && (
        <div className="rounded-xl border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs sm:text-sm font-medium text-red-900 dark:text-red-200">
            Permanently delete ALL {orders.length} orders from POS &amp; agha.pizza? Customers, Menu &amp; Riders stay safe.
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={deletingAll}
              onClick={() => setConfirmDeleteAll(false)}
              className="btn-secondary btn-sm"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={deletingAll}
              onClick={async () => {
                setDeletingAll(true);
                try {
                  const res = await onDeleteAllOrders();
                  setConfirmDeleteAll(false);
                  if (res && typeof res === 'object' && 'message' in res) {
                    setDeleteNotice({ ok: res.ok, text: res.message });
                  }
                } finally {
                  setDeletingAll(false);
                }
              }}
              className="btn-primary btn-sm"
            >
              {deletingAll ? 'Deleting All...' : 'Confirm Delete All'}
            </button>
          </div>
        </div>
      )}

      {deleteNotice && (
        <div
          className={`flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium ${
            deleteNotice.ok
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/40 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 text-amber-950 dark:text-amber-200'
          }`}
        >
          <span>{deleteNotice.text}</span>
          <button
            type="button"
            onClick={() => setDeleteNotice(null)}
            className="text-[11px] underline cursor-pointer shrink-0"
          >
            Dismiss
          </button>
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 surface-card p-5">
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Active Shift Orders</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {orders.length}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Online (Web / App)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#c8172c] dark:text-red-400 tabular-nums">
            {onlineCount}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Collected Cash Sales</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            Rs. {paidSales.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Delivery Orders</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {deliveryCount}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1">
          {([
            ['ALL', 'All'],
            ['POS', `Counter (${posCount})`],
            ['WAITER', `Waiter (${waiterCount})`],
            ['ONLINE', `Online (${onlineCount})`],
            ['DINE_IN', 'Dine-in'],
            ['PICKUP', 'Takeaway'],
            ['DELIVERY', 'Delivery'],
          ] as ['ALL' | 'POS' | 'ONLINE' | 'WAITER' | OrderServiceType, string][]).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => setFilter(id)}
              className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                filter === id
                  ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                  : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
              }`}
            >
              {label}
            </button>
          ))}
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
            placeholder="Find order # or phone..."
            className="input-clean pl-9 py-1.5"
          />
        </div>
      </div>

      {!visibleOrders.length ? (
        <div className="surface-card p-10 text-center">
          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            No orders in this shift
          </div>
          <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
            New POS counter orders or incoming mobile app orders will appear here automatically.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {visibleOrders.map((order) => (
            <article
              key={order.id}
              className="surface-card p-5 space-y-4"
            >
              <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div>
                  <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-zinc-400">
                    <span className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-100">
                      {order.orderNumber}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {order.serviceType === 'DINE_IN'
                        ? `Dine-in (Table ${order.tableNumber || '—'})`
                        : order.serviceType === 'PICKUP'
                        ? 'Takeaway'
                        : 'Delivery'}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span
                      className={
                        order.source === 'WHATSAPP' ||
                        order.source === 'WEB' ||
                        order.source === 'MOBILE_APP'
                          ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                          : order.source === 'WAITER'
                          ? 'font-semibold text-blue-700 dark:text-blue-400'
                          : 'font-mono'
                      }
                    >
                      {order.source === 'WHATSAPP'
                        ? 'WhatsApp Order'
                        : order.source === 'WEB'
                        ? 'Website'
                        : order.source === 'MOBILE_APP'
                        ? 'Mobile App'
                        : order.source === 'WAITER'
                        ? 'Waiter App'
                        : 'POS Counter'}
                    </span>
                  </div>
                  <div className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                    {order.customerName}
                    {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                  </div>
                  {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
                    <div className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
                      Address: {order.deliveryAddress}
                    </div>
                  )}
                </div>

                <div className="text-right shrink-0">
                  <div className="font-mono text-base font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                    Rs. {order.grandTotal.toLocaleString()}
                  </div>
                  <div
                    className={`mt-0.5 text-xs font-semibold ${
                      order.paymentStatus === 'Paid'
                        ? 'text-emerald-700 dark:text-emerald-400'
                        : 'text-amber-700 dark:text-amber-400'
                    }`}
                  >
                    {order.paymentStatus} · {order.status}
                  </div>
                </div>
              </div>

              <div className="space-y-1 text-xs text-slate-700 dark:text-zinc-300">
                {order.items.map((it, idx) => (
                  <div key={idx} className="flex justify-between gap-2">
                    <span>
                      {it.qty} × {it.name}
                      {it.sizeName ? ` (${it.sizeName})` : ''}
                    </span>
                    <span className="font-mono tabular-nums">
                      Rs. {it.lineTotal.toLocaleString()}
                    </span>
                  </div>
                ))}
              </div>

              {order.serviceType === 'DELIVERY' && (
                <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-zinc-800 pt-3">
                  <Truck className="h-4 w-4 text-slate-500 dark:text-zinc-400 shrink-0" strokeWidth={1.75} />
                  <select
                    value={order.riderId || ''}
                    onChange={(e) => {
                      const rid = Number(e.target.value);
                      if (rid) onAssignRider(order.id, rid);
                    }}
                    aria-label={`Assign rider for ${order.orderNumber}`}
                    className="input-clean flex-1 min-w-[180px] py-1.5 text-xs"
                  >
                    <option value="">Choose delivery rider...</option>
                    {riders
                      .filter((r) => r.active)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} ({r.phone})
                        </option>
                      ))}
                  </select>
                  {order.riderName && (
                    <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
                      Assigned: {order.riderName}
                    </span>
                  )}
                </div>
              )}

              <div className="flex flex-wrap items-center gap-2 border-t border-slate-100 dark:border-zinc-800 pt-3">
                <button
                  type="button"
                  onClick={() => onPreviewBill(order)}
                  className="btn-success btn-sm"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Preview Bill</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintOrder(order, 'kot')}
                  className="btn-secondary btn-sm"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Print KOT ({order.kotPrintCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onPrintOrder(order, 'receipt')}
                  className="btn-secondary btn-sm"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Print Bill ({order.receiptPrintCount})</span>
                </button>

                {order.paymentStatus !== 'Paid' && (
                  <button
                    type="button"
                    onClick={() => onTakePayment(order.id)}
                    className="btn-secondary btn-sm"
                  >
                    <Check className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                    <span>Take Cash</span>
                  </button>
                )}

                {order.status !== 'Delivered' && (
                  <button
                    type="button"
                    onClick={() => onUpdateStatus(order.id, 'Delivered')}
                    className="btn-dark btn-sm"
                  >
                    Mark Delivered
                  </button>
                )}

                {onDeleteOrder && (
                  confirmDeleteId === order.id ? (
                    <div className="inline-flex items-center gap-1.5 ml-auto">
                      <button
                        type="button"
                        disabled={deletingId === order.id}
                        onClick={async () => {
                          setDeletingId(order.id);
                          try {
                            const res = await onDeleteOrder(order.id);
                            setConfirmDeleteId(null);
                            if (res && typeof res === 'object' && 'message' in res) {
                              setDeleteNotice({ ok: res.ok, text: `${order.orderNumber}: ${res.message}` });
                            }
                          } finally {
                            setDeletingId(null);
                          }
                        }}
                        className="btn-primary btn-sm"
                      >
                        {deletingId === order.id ? 'Deleting...' : 'Confirm Delete'}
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
                      className="btn-danger-outline btn-sm ml-auto"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Delete</span>
                    </button>
                  )
                )}
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
}
