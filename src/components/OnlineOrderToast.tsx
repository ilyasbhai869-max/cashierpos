import { AnimatePresence, motion } from 'motion/react';
import { Eye, Globe, MessageCircle, Printer, Smartphone, X } from 'lucide-react';
import { PosOrder } from '../types/pos';

export interface OnlineToastEntry {
  toastId: string;
  order: PosOrder;
}

interface OnlineOrderToastProps {
  toasts: OnlineToastEntry[];
  onDismiss: (toastId: string) => void;
  onPreviewBill: (order: PosOrder) => void;
  onPrintOrder: (order: PosOrder) => void;
  onOpenOrders: () => void;
}

export function OnlineOrderToast({
  toasts,
  onDismiss,
  onPreviewBill,
  onPrintOrder,
  onOpenOrders,
}: OnlineOrderToastProps) {
  return (
    <div
      aria-live="polite"
      aria-label="Live online order notifications"
      className="pointer-events-none fixed bottom-5 right-5 z-50 flex w-[calc(100vw-2rem)] max-w-[392px] flex-col gap-3"
    >
      <AnimatePresence initial={false}>
        {toasts.map(({ toastId, order }) => {
          const isWhatsApp = order.source === 'WHATSAPP';
          const isMobileApp = order.source === 'MOBILE_APP';
          const SourceIcon = isWhatsApp ? MessageCircle : isMobileApp ? Smartphone : Globe;
          const serviceLabel =
            order.serviceType === 'DINE_IN'
              ? `Dine-in${order.tableNumber ? ` · Table ${order.tableNumber}` : ''}`
              : order.serviceType === 'PICKUP'
              ? 'Takeaway'
              : 'Delivery';
          const previewItems = order.items.slice(0, 2);
          const extraCount = Math.max(0, order.items.length - 2);

          return (
            <motion.div
              key={toastId}
              layout
              initial={{ opacity: 0, y: 16, scale: 0.98 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 12, scale: 0.98 }}
              transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
              className="pointer-events-auto overflow-hidden rounded-2xl border border-slate-200/90 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-4 shadow-[0_20px_50px_-14px_rgba(15,23,42,0.22)] dark:shadow-[0_24px_56px_-14px_rgba(0,0,0,0.7)]"
            >
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-start gap-3 min-w-0">
                  <span className="mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-600 text-white shadow-[0_3px_10px_-2px_rgba(5,150,105,0.4)]">
                    <SourceIcon className="h-[18px] w-[18px]" strokeWidth={1.75} />
                  </span>
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-xs text-slate-500 dark:text-zinc-400">
                      <span className="font-semibold text-emerald-700 dark:text-emerald-400">
                        {isWhatsApp ? 'Confirmed WhatsApp Order' : 'New Online Order'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        {isWhatsApp ? 'WhatsApp' : isMobileApp ? 'Mobile App' : 'agha.pizza Web'}
                      </span>
                    </div>
                    <div className="mt-0.5 flex items-baseline gap-2">
                      <span className="font-mono text-[15px] font-bold text-slate-900 dark:text-zinc-50">
                        {order.orderNumber}
                      </span>
                      <span className="text-xs text-slate-500 dark:text-zinc-400">
                        {serviceLabel}
                      </span>
                    </div>
                  </div>
                </div>

                <div className="flex items-start gap-2 shrink-0">
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                    Rs. {order.grandTotal.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => onDismiss(toastId)}
                    aria-label="Dismiss online order alert"
                    className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-700 dark:hover:text-zinc-200 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                  </button>
                </div>
              </div>

              <div className="mt-3 rounded-xl border border-slate-100 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-950/70 px-3 py-2.5 text-xs">
                <div className="font-medium text-slate-900 dark:text-zinc-100 truncate">
                  {order.customerName}
                  {order.customerPhone ? ` · ${order.customerPhone}` : ''}
                </div>
                <div className="mt-1 space-y-0.5 text-slate-600 dark:text-zinc-400">
                  {previewItems.map((it, i) => (
                    <div key={i} className="flex justify-between gap-2">
                      <span className="truncate">
                        {it.qty} × {it.name}
                        {it.sizeName ? ` (${it.sizeName})` : ''}
                      </span>
                      <span className="font-mono shrink-0 tabular-nums">
                        Rs. {it.lineTotal.toLocaleString()}
                      </span>
                    </div>
                  ))}
                  {extraCount > 0 && (
                    <div className="text-[11px] text-slate-500 dark:text-zinc-500">
                      +{extraCount} more item{extraCount > 1 ? 's' : ''}
                    </div>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => onPreviewBill(order)}
                  className="btn-success btn-sm flex-1"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Preview Bill</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onPrintOrder(order);
                    onDismiss(toastId);
                  }}
                  className="btn-secondary btn-sm"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Print</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onOpenOrders();
                    onDismiss(toastId);
                  }}
                  className="btn-dark btn-sm"
                >
                  <span>Live Orders</span>
                </button>
              </div>
            </motion.div>
          );
        })}
      </AnimatePresence>
    </div>
  );
}
