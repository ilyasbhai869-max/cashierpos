import { useState } from 'react';
import {
  CheckCircle2,
  ChefHat,
  Clock,
  Globe,
  MapPin,
  Monitor,
  Phone,
  Printer,
  ReceiptText,
  ShoppingBag,
  Smartphone,
  Truck,
  User,
  UtensilsCrossed,
} from 'lucide-react';
import { OrderServiceType, OrderSource, PosOrder, PrinterBridgeSettings } from '../types/pos';

interface BillingReceiptsPanelProps {
  orders: PosOrder[];
  settings: PrinterBridgeSettings;
  selectedOrderId: number | null;
  onSelectOrder: (orderId: number) => void;
  onPrintOrder: (order: PosOrder, kind: 'kot' | 'receipt') => void;
  onTakePayment: (orderId: number) => void;
}

function ServiceIcon({ type }: { type: OrderServiceType }) {
  if (type === 'DINE_IN') return <UtensilsCrossed className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />;
  if (type === 'PICKUP') return <ShoppingBag className="h-4 w-4 text-amber-600 dark:text-amber-400" strokeWidth={1.75} />;
  return <Truck className="h-4 w-4 text-blue-600 dark:text-blue-400" strokeWidth={1.75} />;
}

function SourceIcon({ source }: { source: OrderSource }) {
  if (source === 'MOBILE_APP') return <Smartphone className="h-3.5 w-3.5" strokeWidth={1.75} />;
  if (source === 'WEB') return <Globe className="h-3.5 w-3.5" strokeWidth={1.75} />;
  if (source === 'WAITER') return <User className="h-3.5 w-3.5" strokeWidth={1.75} />;
  return <Monitor className="h-3.5 w-3.5" strokeWidth={1.75} />;
}

export function BillingReceiptsPanel({
  orders,
  settings,
  selectedOrderId,
  onSelectOrder,
  onPrintOrder,
  onTakePayment,
}: BillingReceiptsPanelProps) {
  const [ticketMode, setTicketMode] = useState<'receipt' | 'kot'>('receipt');
  const activeOrder = orders.find((o) => o.id === selectedOrderId) || orders[0] || null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Bill &amp; Thermal Receipt System
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Icon-based customer bill and kitchen KOT viewer. Review items, payment icons, and print directly to your connected {settings.paperWidthMm}mm printer.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1">
          <button
            type="button"
            onClick={() => setTicketMode('receipt')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              ticketMode === 'receipt'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            <ReceiptText className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Customer Bill ({settings.paperWidthMm}mm)</span>
          </button>
          <button
            type="button"
            onClick={() => setTicketMode('kot')}
            className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-all cursor-pointer ${
              ticketMode === 'kot'
                ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                : 'text-slate-600 dark:text-zinc-400'
            }`}
          >
            <ChefHat className="h-3.5 w-3.5" strokeWidth={1.75} />
            <span>Kitchen KOT</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_390px]">
        <section className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-3">
          <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
            <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
              Select Bill ({orders.length})
            </h2>
            <span className="text-xs text-slate-500 dark:text-zinc-400">
              Click any bill to preview icons &amp; print
            </span>
          </div>

          {!orders.length ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
              No active bills in this shift yet. Create an order in POS Billing first.
            </div>
          ) : (
            <div className="divide-y divide-slate-100 dark:divide-zinc-800">
              {orders.map((order) => {
                const selected = activeOrder?.id === order.id;
                return (
                  <button
                    key={order.id}
                    type="button"
                    onClick={() => onSelectOrder(order.id)}
                    className={`w-full flex items-center justify-between gap-4 px-3 py-3 text-left rounded-lg transition-colors cursor-pointer ${
                      selected
                        ? 'bg-[#c8172c]/8 dark:bg-[#c8172c]/15'
                        : 'hover:bg-slate-50 dark:hover:bg-zinc-800/50'
                    }`}
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <span className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950">
                        <ServiceIcon type={order.serviceType} />
                      </span>
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span className="font-mono text-xs font-bold text-slate-900 dark:text-zinc-100">
                            {order.orderNumber}
                          </span>
                          <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-zinc-400">
                            <SourceIcon source={order.source} />
                            <span>{order.source.replace('_', ' ')}</span>
                          </span>
                        </div>
                        <div className="text-xs font-medium text-slate-700 dark:text-zinc-300 truncate">
                          {order.customerName}
                          {order.tableNumber ? ` · Table ${order.tableNumber}` : ''}
                        </div>
                      </div>
                    </div>

                    <div className="text-right shrink-0">
                      <div className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                        Rs. {order.grandTotal.toLocaleString()}
                      </div>
                      <div
                        className={`mt-0.5 inline-flex items-center gap-1 text-[11px] font-semibold ${
                          order.paymentStatus === 'Paid'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-amber-700 dark:text-amber-400'
                        }`}
                      >
                        {order.paymentStatus === 'Paid' ? (
                          <CheckCircle2 className="h-3 w-3" strokeWidth={1.75} />
                        ) : (
                          <Clock className="h-3 w-3" strokeWidth={1.75} />
                        )}
                        <span>{order.paymentStatus}</span>
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </section>

        <aside className="rounded-xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 space-y-4 h-fit">
          {activeOrder ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
                <div className="text-xs font-semibold text-slate-700 dark:text-zinc-200">
                  Bill #{activeOrder.orderNumber}
                </div>
                <div className="flex items-center gap-2">
                  {activeOrder.paymentStatus !== 'Paid' && (
                    <button
                      type="button"
                      onClick={() => onTakePayment(activeOrder.id)}
                      className="btn-success btn-sm"
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>Take Cash</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      onPrintOrder(activeOrder, ticketMode);
                      window.print();
                    }}
                    className="btn-primary btn-sm"
                  >
                    <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Print {ticketMode === 'kot' ? 'KOT' : 'Bill'}</span>
                  </button>
                </div>
              </div>

              <div className="mx-auto w-full max-w-[300px] rounded-lg border border-slate-300 bg-white p-4 font-mono text-[11px] leading-snug text-slate-950 shadow-xs">
                <div className="text-center border-b border-dashed border-slate-300 pb-3">
                  <img
                    src="/assets/aistudio/agha-logo_58c90fc3.webp"
                    alt="Agha Pizza & Food Centre"
                    className="mx-auto mb-1.5 h-16 w-16 object-contain"
                  />
                  <div className="text-[13px] font-bold">{settings.restaurantName}</div>
                  {ticketMode === 'receipt' && (
                    <>
                      <div className="text-[10px] text-slate-700">{settings.restaurantAddress}</div>
                      <div className="mt-0.5 inline-flex items-center justify-center gap-1 text-[10px] font-semibold">
                        <Phone className="h-3 w-3" strokeWidth={1.75} />
                        <span>{settings.restaurantPhone}</span>
                      </div>
                    </>
                  )}
                </div>

                <div className="border-b border-dashed border-slate-300 py-2.5 space-y-1">
                  <div className="flex items-center justify-between font-bold text-xs">
                    <span className="inline-flex items-center gap-1">
                      {ticketMode === 'kot' ? (
                        <ChefHat className="h-3.5 w-3.5" strokeWidth={2} />
                      ) : (
                        <ReceiptText className="h-3.5 w-3.5" strokeWidth={2} />
                      )}
                      <span>{ticketMode === 'kot' ? 'KITCHEN KOT' : 'CUSTOMER BILL'}</span>
                    </span>
                    <span>{activeOrder.orderNumber}</span>
                  </div>

                  <div className="flex items-center justify-between text-[10px]">
                    <span className="inline-flex items-center gap-1 font-semibold">
                      <ServiceIcon type={activeOrder.serviceType} />
                      <span>
                        {activeOrder.serviceType === 'DINE_IN'
                          ? `DINE-IN · TABLE ${activeOrder.tableNumber || '—'}`
                          : activeOrder.serviceType === 'PICKUP'
                          ? 'TAKEAWAY'
                          : 'DELIVERY'}
                      </span>
                    </span>
                    <span className="inline-flex items-center gap-1">
                      <SourceIcon source={activeOrder.source} />
                      <span>{activeOrder.source}</span>
                    </span>
                  </div>

                  <div className="text-[10px] text-slate-700">Time: {activeOrder.createdAt}</div>
                </div>

                <div className="border-b border-dashed border-slate-300 py-2 space-y-1 text-[10px]">
                  <div className="flex items-center gap-1.5 font-semibold">
                    <User className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                    <span>{activeOrder.customerName}</span>
                  </div>
                  {activeOrder.customerPhone && (
                    <div className="flex items-center gap-1.5">
                      <Phone className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>{activeOrder.customerPhone}</span>
                    </div>
                  )}
                  {activeOrder.serviceType === 'DELIVERY' && activeOrder.deliveryAddress && (
                    <div className="flex items-start gap-1.5">
                      <MapPin className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>{activeOrder.deliveryAddress}</span>
                    </div>
                  )}
                  {activeOrder.riderName && (
                    <div className="flex items-center gap-1.5 font-semibold">
                      <Truck className="h-3 w-3 shrink-0" strokeWidth={1.75} />
                      <span>Rider: {activeOrder.riderName}</span>
                    </div>
                  )}
                </div>

                <div className="border-b border-dashed border-slate-300 py-2.5 space-y-1.5">
                  {activeOrder.items.map((item, idx) => (
                    <div key={idx} className="flex items-start justify-between gap-2">
                      <div className="font-semibold">
                        {item.qty} × {item.name}
                        {item.sizeName ? ` (${item.sizeName})` : ''}
                        {item.options ? ` · ${item.options}` : ''}
                      </div>
                      {ticketMode === 'receipt' && (
                        <div className="shrink-0 tabular-nums">
                          {item.lineTotal.toLocaleString()}
                        </div>
                      )}
                    </div>
                  ))}
                  {activeOrder.notes && (
                    <div className="pt-1 text-[10px] font-semibold">
                      Note: {activeOrder.notes}
                    </div>
                  )}
                </div>

                {ticketMode === 'receipt' && (
                  <div className="pt-2.5 space-y-1">
                    <div className="flex justify-between text-[10px]">
                      <span>Subtotal</span>
                      <span className="tabular-nums">Rs. {activeOrder.subtotal.toLocaleString()}</span>
                    </div>
                    {activeOrder.discount > 0 && (
                      <div className="flex justify-between text-[10px]">
                        <span>Discount</span>
                        <span className="tabular-nums">-Rs. {activeOrder.discount.toLocaleString()}</span>
                      </div>
                    )}
                    {activeOrder.deliveryCharge > 0 && (
                      <div className="flex justify-between text-[10px]">
                        <span>Delivery</span>
                        <span className="tabular-nums">Rs. {activeOrder.deliveryCharge.toLocaleString()}</span>
                      </div>
                    )}
                    <div className="flex justify-between border-t border-slate-300 pt-1.5 text-xs font-bold">
                      <span>NET TOTAL</span>
                      <span className="tabular-nums">Rs. {activeOrder.grandTotal.toLocaleString()}</span>
                    </div>
                    <div className="mt-2 flex items-center justify-center gap-1.5 border-t border-dashed border-slate-300 pt-2 text-[10px] font-bold">
                      {activeOrder.paymentStatus === 'Paid' ? (
                        <>
                          <CheckCircle2 className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>PAID · CASH · THANK YOU</span>
                        </>
                      ) : (
                        <>
                          <Clock className="h-3.5 w-3.5" strokeWidth={2} />
                          <span>{activeOrder.paymentMethod.toUpperCase()} · DUE</span>
                        </>
                      )}
                    </div>
                  </div>
                )}

                <div className="mt-2 text-center text-[9px] text-slate-500">
                  Printer: {ticketMode === 'kot' ? settings.kitchenPrinterName : settings.cashierPrinterName}
                </div>
              </div>
            </>
          ) : (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
              Select an order from the left list to view its icon-styled thermal bill.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
