import { useState } from 'react';
import { CheckCircle2, MoonStar, Printer, ShieldAlert, Trash2 } from 'lucide-react';
import { PosOrder } from '../types/pos';

interface NightClosePanelProps {
  orders: PosOrder[];
  onNightClearOrders: () => Promise<void> | void;
}

export function NightClosePanel({ orders, onNightClearOrders }: NightClosePanelProps) {
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [doneMsg, setDoneMsg] = useState<string | null>(null);

  const paidOrders = orders.filter((o) => o.paymentStatus === 'Paid');
  const paidSales = paidOrders.reduce((s, o) => s + o.grandTotal, 0);
  const unpaidTotal = orders
    .filter((o) => o.paymentStatus !== 'Paid')
    .reduce((s, o) => s + o.grandTotal, 0);
  const deliveryCount = orders.filter((o) => o.serviceType === 'DELIVERY').length;

  const handleConfirmClear = async () => {
    setBusy(true);
    try {
      await onNightClearOrders();
      setConfirmOpen(false);
      setDoneMsg(
        'Night Close complete! Tonight’s orders & print queue were deleted cleanly. Saved Customers, Menu, and Riders remain intact.'
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Night Close &amp; Shift Data Reset
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Review end-of-night sales totals, print Z-Report summary, and cleanly delete today&apos;s orders while preserving Customers, Riders, and Menu.
          </p>
        </div>

        <button
          type="button"
          onClick={() => window.print()}
          className="btn-secondary btn-md"
        >
          <Printer className="h-[15px] w-[15px]" strokeWidth={1.75} />
          <span>Print Night Z-Report</span>
        </button>
      </div>

      {doneMsg && (
        <div className="flex items-start gap-3 rounded-xl border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{doneMsg}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-4 surface-card p-6">
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Today&apos;s Orders</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {orders.length}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Collected Cash</div>
          <div className="mt-1 font-mono text-2xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums">
            Rs. {paidSales.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Unpaid / COD Pending</div>
          <div className="mt-1 font-mono text-2xl font-bold text-amber-700 dark:text-amber-400 tabular-nums">
            Rs. {unpaidTotal.toLocaleString()}
          </div>
        </div>
        <div>
          <div className="text-xs text-slate-500 dark:text-zinc-400">Deliveries Completed</div>
          <div className="mt-1 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
            {deliveryCount}
          </div>
        </div>
      </div>

      <section className="surface-card border-red-200/90 dark:border-red-900/70 p-6 space-y-4">
        <div className="flex items-start gap-3">
          <MoonStar className="mt-0.5 h-5 w-5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
          <div>
            <h2 className="text-base font-semibold text-slate-900 dark:text-zinc-100">
              End-of-Night Full Order Delete
            </h2>
            <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
              Clears all {orders.length} orders and thermal print queue logs from both this POS desktop app and <span className="font-mono text-xs">agha.pizza</span> MySQL tables (<span className="font-mono text-xs">ilayas_orders</span>, <span className="font-mono text-xs">ilayas_printer_queue</span>, <span className="font-mono text-xs">ilayas_kitchen_orders</span>). Your saved Customer directory, Riders, and Menu items are untouched.
            </p>
          </div>
        </div>

        {!confirmOpen ? (
          <button
            type="button"
            onClick={() => setConfirmOpen(true)}
            className="btn-danger-outline btn-lg"
          >
            <Trash2 className="h-4 w-4" strokeWidth={1.75} />
            <span>Night Close · Delete All Today&apos;s Orders</span>
          </button>
        ) : (
          <div className="rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950/40 p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-2.5 text-sm font-medium text-red-900 dark:text-red-200">
              <ShieldAlert className="h-4 w-4 shrink-0" strokeWidth={1.75} />
              <span>Are you sure you want to permanently clear tonight&apos;s {orders.length} orders?</span>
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
                {busy ? 'Clearing Orders...' : 'Yes, Delete Tonight’s Orders'}
              </button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
