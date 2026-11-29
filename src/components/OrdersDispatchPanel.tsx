import { useMemo, useState } from 'react';
import {
  AlertCircle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Eye,
  PlusCircle,
  Printer,
  Receipt,
  RefreshCw,
  Search,
  Truck,
} from 'lucide-react';
import { OrderServiceType, PosOrder, RiderRecord } from '../types/pos';
import { formatKarachiOrderTime } from '../utils/karachiTime';

interface OrdersDispatchPanelProps {
  orders: PosOrder[];
  riders: RiderRecord[];
  syncingOrders?: boolean;
  syncError?: string | null;
  lastSyncedLabel?: string | null;
  onRefreshOrders?: () => void;
  onAssignRider: (orderId: number, riderId: number) => void;
  onPrintOrder: (order: PosOrder, kind: 'kot' | 'receipt') => void;
  onPreviewBill: (order: PosOrder) => void;
  onTakePayment: (orderId: number) => void;
  onUpdateStatus: (orderId: number, status: PosOrder['status']) => void;
  onAddItemsToOrder?: (order: PosOrder) => void;
  onOpenBills: () => void;
}

function getOrderTimestampMs(order: PosOrder): number {
  const raw = String(order.createdAt || '').trim();
  if (raw) {
    const normalized = raw.includes('T') ? raw : raw.replace(' ', 'T');
    const parsed = Date.parse(normalized);
    if (!Number.isNaN(parsed)) return parsed;
  }
  return Number(order.id) || 0;
}

export function OrdersDispatchPanel({
  orders,
  riders,
  syncingOrders = false,
  syncError = null,
  lastSyncedLabel = null,
  onRefreshOrders,
  onAssignRider,
  onPrintOrder,
  onPreviewBill,
  onTakePayment,
  onUpdateStatus,
  onAddItemsToOrder,
  onOpenBills,
}: OrdersDispatchPanelProps) {
  const [filter, setFilter] = useState<'ALL' | 'POS' | 'ONLINE' | 'WAITER' | OrderServiceType>('ALL');
  const [search, setSearch] = useState('');
  const [showDoneOrders, setShowDoneOrders] = useState(true);

  const visibleOrders = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders
      .filter((o) => {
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
        const orderNum = String(o.orderNumber || '').toLowerCase();
        const custName = String(o.customerName || '').toLowerCase();
        const custPhone = String(o.customerPhone || '').toLowerCase();
        const tableNum = String(o.tableNumber || '').toLowerCase();
        const qOk =
          !q ||
          orderNum.includes(q) ||
          custName.includes(q) ||
          custPhone.includes(q) ||
          tableNum.includes(q);
        return typeOk && qOk;
      })
      .sort((a, b) => {
        const diff = getOrderTimestampMs(b) - getOrderTimestampMs(a);
        return diff !== 0 ? diff : b.id - a.id;
      });
  }, [orders, filter, search]);

  const activeVisibleOrders = useMemo(
    () => visibleOrders.filter((o) => o.status !== 'Delivered' && o.status !== 'Cancelled'),
    [visibleOrders]
  );

  const doneVisibleOrders = useMemo(
    () => visibleOrders.filter((o) => o.status === 'Delivered'),
    [visibleOrders]
  );

  const paidSales = orders
    .filter((o) => o.paymentStatus === 'Paid')
    .reduce((sum, o) => sum + (Number(o.grandTotal) || 0), 0);
  const posCount = orders.filter((o) => o.source === 'POS').length;
  const onlineCount = orders.filter(
    (o) => o.source === 'WEB' || o.source === 'MOBILE_APP' || o.source === 'WHATSAPP'
  ).length;
  const waiterCount = orders.filter((o) => o.source === 'WAITER').length;
  const deliveryCount = orders.filter((o) => o.serviceType === 'DELIVERY').length;

  const renderOrderCard = (order: PosOrder, isDoneSection: boolean) => (
    <article
      key={order.id}
      className={`surface-card p-5 space-y-4 transition-colors ${
        isDoneSection
          ? 'opacity-90 border-slate-200/70 dark:border-zinc-800/70 bg-slate-50/40 dark:bg-zinc-900/60'
          : 'hover:border-slate-300 dark:hover:border-zinc-700'
      }`}
    >
      <div className="flex items-start justify-between gap-4 border-b border-slate-100 dark:border-zinc-800 pb-3.5">
        <div className="min-w-0">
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
                  : 'font-mono text-slate-600 dark:text-zinc-300'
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
          </div>
          <div className="mt-1 font-display text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
            {order.customerName}
            {order.customerPhone ? (
              <span className="font-mono text-xs font-normal text-slate-500 dark:text-zinc-400">
                {' '}· {order.customerPhone}
              </span>
            ) : null}
          </div>
          {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
            <div className="mt-1 text-xs text-slate-600 dark:text-zinc-400">
              Address: {order.deliveryAddress}
            </div>
          )}
        </div>

        <div className="text-right shrink-0">
          <div className="font-mono text-base font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            Rs. {(Number(order.grandTotal) || 0).toLocaleString()}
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
          <div className="mt-1 inline-flex items-center justify-end gap-1 font-mono text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
            <Clock className="h-3 w-3 shrink-0" strokeWidth={1.75} />
            <span>{formatKarachiOrderTime(order.createdAt)}</span>
          </div>
        </div>
      </div>

      <div className="space-y-1.5 text-xs text-slate-700 dark:text-zinc-300">
        {(order.items || []).map((it, idx) => (
          <div key={idx} className="flex justify-between gap-3">
            <span className="truncate">
              <span className="font-mono font-semibold tabular-nums">{it.qty}×</span>{' '}
              {it.name}
              {it.sizeName ? ` (${it.sizeName})` : ''}
            </span>
            <span className="font-mono tabular-nums shrink-0 text-slate-600 dark:text-zinc-400">
              Rs. {(Number(it.lineTotal) || 0).toLocaleString()}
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
                  {r.name} {r.phone ? `(${r.phone})` : ''}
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
        {onAddItemsToOrder && order.status !== 'Cancelled' && (
          <button
            type="button"
            onClick={() => onAddItemsToOrder(order)}
            className="btn-primary btn-sm"
          >
            <PlusCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Add Items</span>
          </button>
        )}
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
            className="btn-dark btn-sm ml-auto"
          >
            Mark Delivered
          </button>
        )}
      </div>
    </article>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="font-display text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Live Orders Queue
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Counter (POS), Waiter App, WhatsApp, and Website (<span className="font-mono">agha.pizza</span>) orders
            {lastSyncedLabel ? (
              <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {' '}· Synced {lastSyncedLabel}
              </span>
            ) : null}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          {onRefreshOrders && (
            <button
              type="button"
              disabled={syncingOrders}
              onClick={onRefreshOrders}
              className="btn-secondary btn-md whitespace-nowrap shrink-0"
            >
              <RefreshCw
                className={`h-[15px] w-[15px] ${syncingOrders ? 'animate-spin' : ''}`}
                strokeWidth={1.75}
              />
              <span>{syncingOrders ? 'Refreshing...' : 'Refresh Orders'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onOpenBills}
            className="btn-primary btn-md whitespace-nowrap shrink-0"
          >
            <Receipt className="h-[15px] w-[15px]" strokeWidth={1.75} />
            <span>Open Bill &amp; Receipt</span>
          </button>
        </div>
      </div>

      {syncError && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/40 px-4 py-3 text-xs text-amber-950 dark:text-amber-200">
          <div className="flex items-start gap-2.5 min-w-0">
            <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />
            <span className="leading-relaxed">{syncError}</span>
          </div>
          {onRefreshOrders && (
            <button
              type="button"
              onClick={onRefreshOrders}
              disabled={syncingOrders}
              className="btn-secondary btn-sm shrink-0"
            >
              Retry Sync
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 surface-card p-5 divide-y sm:divide-y-0 sm:divide-x divide-slate-100 dark:divide-zinc-800">
        <div className="pt-1 sm:pt-0 sm:pr-4">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">Active Shift Orders</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {orders.length}
          </div>
        </div>
        <div className="pt-3 sm:pt-0 sm:px-4">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">Online (Web / App)</div>
          <div className="mt-1 font-mono text-2xl font-bold text-[#c8172c] dark:text-red-400 tabular-nums">
            {onlineCount}
          </div>
        </div>
        <div className="pt-3 sm:pt-0 sm:px-4">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">Collected Cash Sales</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            Rs. {paidSales.toLocaleString()}
          </div>
        </div>
        <div className="pt-3 sm:pt-0 sm:pl-4">
          <div className="text-xs font-medium text-slate-500 dark:text-zinc-400">Delivery Orders</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {deliveryCount}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1">
          {([
            ['ALL', `All (${orders.length})`],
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
            placeholder="Find order #, table, phone..."
            className="input-clean pl-9 py-1.5"
          />
        </div>
      </div>

      {syncingOrders && orders.length === 0 ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {[0, 1, 2, 3].map((idx) => (
            <div key={idx} className="surface-card p-5 space-y-4 animate-pulse">
              <div className="flex items-start justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="space-y-2">
                  <div className="h-4 w-44 rounded bg-slate-200 dark:bg-zinc-800" />
                  <div className="h-3.5 w-32 rounded bg-slate-100 dark:bg-zinc-800/80" />
                </div>
                <div className="h-5 w-20 rounded bg-slate-200 dark:bg-zinc-800" />
              </div>
              <div className="space-y-2">
                <div className="h-3 w-full rounded bg-slate-100 dark:bg-zinc-800/70" />
                <div className="h-3 w-3/4 rounded bg-slate-100 dark:bg-zinc-800/70" />
              </div>
            </div>
          ))}
        </div>
      ) : !visibleOrders.length ? (
        <div className="surface-card p-10 text-center space-y-3">
          <div className="text-sm font-semibold text-slate-900 dark:text-zinc-100">
            {orders.length === 0 ? 'No live orders in this shift yet' : 'No orders match this filter'}
          </div>
          <p className="text-xs text-slate-500 dark:text-zinc-400 max-w-md mx-auto">
            {orders.length === 0
              ? 'New POS counter orders, Waiter tickets, and online agha.pizza orders appear here automatically.'
              : 'Try switching back to All or clearing the search box.'}
          </p>
          <div className="pt-1 flex items-center justify-center gap-2">
            {orders.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFilter('ALL');
                  setSearch('');
                }}
                className="btn-secondary btn-sm"
              >
                Show All Orders
              </button>
            )}
            {onRefreshOrders && (
              <button
                type="button"
                disabled={syncingOrders}
                onClick={onRefreshOrders}
                className="btn-primary btn-sm"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${syncingOrders ? 'animate-spin' : ''}`} strokeWidth={1.75} />
                <span>Sync Live Orders</span>
              </button>
            )}
          </div>
        </div>
      ) : (
        <div className="space-y-7">
          {/* Section 1: New & Active Orders ALWAYS on top */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <span className="h-2.5 w-2.5 rounded-full bg-[#c8172c]" />
                <h2 className="font-display text-base font-bold text-slate-900 dark:text-zinc-100">
                  New &amp; Active Orders
                </h2>
                <span className="font-mono text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                  ({activeVisibleOrders.length})
                </span>
              </div>
            </div>

            {activeVisibleOrders.length === 0 ? (
              <div className="surface-card p-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                All matching shift orders have been marked Delivered.
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                {activeVisibleOrders.map((order) => renderOrderCard(order, false))}
              </div>
            )}
          </section>

          {/* Section 2: Done / Delivered Orders Separate Below */}
          {doneVisibleOrders.length > 0 && (
            <section className="space-y-3 border-t border-slate-200 dark:border-zinc-800 pt-6">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-2">
                  <CheckCircle2 className="h-4 w-4 text-emerald-600 dark:text-emerald-400" strokeWidth={2} />
                  <h2 className="font-display text-base font-bold text-slate-800 dark:text-zinc-200">
                    Done / Delivered Orders
                  </h2>
                  <span className="font-mono text-xs font-semibold text-slate-500 dark:text-zinc-400 tabular-nums">
                    ({doneVisibleOrders.length})
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => setShowDoneOrders((v) => !v)}
                  className="btn-secondary btn-sm"
                >
                  {showDoneOrders ? (
                    <>
                      <ChevronUp className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Hide Done</span>
                    </>
                  ) : (
                    <>
                      <ChevronDown className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Show Done ({doneVisibleOrders.length})</span>
                    </>
                  )}
                </button>
              </div>

              {showDoneOrders && (
                <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
                  {doneVisibleOrders.map((order) => renderOrderCard(order, true))}
                </div>
              )}
            </section>
          )}
        </div>
      )}
    </div>
  );
}
