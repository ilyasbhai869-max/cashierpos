import { Check, Printer, Receipt, X } from 'lucide-react';
import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import { ThermalBillCard } from './ThermalBillCard';

interface BillPreviewModalProps {
  order: PosOrder | null;
  settings: PrinterBridgeSettings;
  isDraft?: boolean;
  onClose: () => void;
  onPrintBill?: (order: PosOrder) => void;
  onPrintKot?: (order: PosOrder) => void;
  onConfirmAndPrint?: () => void;
}

export function BillPreviewModal({
  order,
  settings,
  isDraft = false,
  onClose,
  onPrintBill,
  onPrintKot,
  onConfirmAndPrint,
}: BillPreviewModalProps) {
  if (!order) return null;

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="80mm Bill Preview"
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/55 p-4 backdrop-blur-[2px]"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-900 shadow-[0_24px_60px_-14px_rgba(15,23,42,0.35)] overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-600 text-white">
              <Receipt className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div>
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
                {isDraft ? 'Preview Bill Ticket' : `Bill Preview · ${order.orderNumber}`}
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-zinc-400">
                80mm thermal receipt · {order.items.reduce((s, i) => s + i.qty, 0)} items
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            aria-label="Close bill preview"
            className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 hover:text-slate-900 dark:hover:text-zinc-100 cursor-pointer"
          >
            <X className="h-4 w-4" strokeWidth={1.75} />
          </button>
        </div>

        <div className="max-h-[68vh] overflow-y-auto p-5">
          <ThermalBillCard order={order} settings={settings} isDraft={isDraft} />
        </div>

        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-950 px-5 py-3.5">
          <button type="button" onClick={onClose} className="btn-secondary btn-md">
            Close
          </button>

          {!isDraft && onPrintKot && (
            <button
              type="button"
              onClick={() => onPrintKot(order)}
              className="btn-secondary btn-md"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Print KOT</span>
            </button>
          )}

          {!isDraft && onPrintBill && (
            <button
              type="button"
              onClick={() => {
                onPrintBill(order);
                if (!window.aghaDesktop?.printTicket) {
                  window.print();
                }
              }}
              className="btn-success btn-md"
            >
              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Print 80mm Bill</span>
            </button>
          )}

          {isDraft && onConfirmAndPrint && (
            <button
              type="button"
              onClick={() => {
                onConfirmAndPrint();
                onClose();
              }}
              className="btn-success btn-md"
            >
              <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
              <span>Create Bill &amp; Print</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
