import { useMemo, useState } from 'react';
import { Check, Eye, Printer, Receipt, Search, Trash2 } from 'lucide-react';
import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import { ThermalBillCard } from './ThermalBillCard';

interface BillsReceiptsPanelProps {
  orders: PosOrder[];
  settings: PrinterBridgeSettings;
  cashierName?: string;
  onPrintOrder: (order: PosOrder, kind: 'kot' | 'receipt') => void;
  onTakePayment: (orderId: number) => void;
  onPreviewBill: (order: PosOrder) => void;
  onDeleteOrder?: (orderId: number) => Promise<{ ok: boolean; message: string } | void> | void;
}

export function BillsReceiptsPanel({
  orders,
  settings,
  cashierName,
  onPrintOrder,
  onTakePayment,
  onPreviewBill,
  onDeleteOrder,
}: BillsReceiptsPanelProps) {
  const [filter, setFilter] = useState<'ALL' | 'Paid' | 'Unpaid'>('ALL');
  const [search, setSearch] = useState('');
  const [selectedOrderId, setSelectedOrderId] = useState<number | null>(orders[0]?.id || null);
  const [previewKind, setPreviewKind] = useState<'receipt' | 'kot'>('receipt');
  const [confirmDeleteId, setConfirmDeleteId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [deleteNotice, setDeleteNotice] = useState<{ ok: boolean; text: string } | null>(null);

  const visibleBills = useMemo(() => {
    const q = search.trim().toLowerCase();
    return orders.filter((o) => {
      const payOk = filter === 'ALL' || o.paymentStatus === filter;
      const qOk =
        !q ||
        o.orderNumber.toLowerCase().includes(q) ||
        o.customerName.toLowerCase().includes(q) ||
        o.customerPhone.toLowerCase().includes(q);
      return payOk && qOk;
    });
  }, [orders, filter, search]);

  const activeBill =
    orders.find((o) => o.id === selectedOrderId) || visibleBills[0] || orders[0] || null;

  const handleBrowserPrint = () => {
    if (activeBill) {
      onPrintOrder(activeBill, previewKind);
    }
    if (!window.aghaDesktop?.printTicket) {
      window.print();
    }
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 dark:border-zinc-800 pb-5">
        <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
          Bill &amp; 80mm Receipt System
        </h1>
        <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
          Dedicated cashier billing &amp; thermal invoice console with Agha Pizza logo, print counter, and direct printer dispatch.
        </p>
      </div>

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

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[1fr_360px]">
        <section className="surface-card p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-1">
              {(['ALL', 'Unpaid', 'Paid'] as const).map((status) => (
                <button
                  key={status}
                  type="button"
                  onClick={() => setFilter(status)}
                  className={`rounded-md px-3 py-1.5 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                    filter === status
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                  }`}
                >
                  {status === 'ALL' ? 'All Bills' : status}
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
                placeholder="Search bill # or phone..."
                className="input-clean pl-9 py-1.5"
              />
            </div>
          </div>

          {!visibleBills.length ? (
            <div className="py-12 text-center text-xs text-slate-500 dark:text-zinc-400">
              No bills match the current filter.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2.5 pr-3">Bill #</th>
                    <th className="py-2.5 pr-3">Customer</th>
                    <th className="py-2.5 pr-3">Type</th>
                    <th className="py-2.5 pr-3">Total</th>
                    <th className="py-2.5 pr-3">Payment</th>
                    <th className="py-2.5 pr-3">Printed</th>
                    <th className="py-2.5 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody>
                  {visibleBills.map((bill) => {
                    const selected = activeBill?.id === bill.id;
                    return (
                      <tr
                        key={bill.id}
                        onClick={() => setSelectedOrderId(bill.id)}
                        className={`cursor-pointer border-b border-slate-100 dark:border-zinc-800/80 transition-colors ${
                          selected
                            ? 'bg-[#c8172c]/5 dark:bg-[#c8172c]/10'
                            : 'hover:bg-slate-50 dark:hover:bg-zinc-800/40'
                        }`}
                      >
                        <td className="py-3 pr-3 font-mono font-semibold text-slate-900 dark:text-zinc-100">
                          {bill.orderNumber}
                        </td>
                        <td className="py-3 pr-3">
                          <div className="font-medium text-slate-900 dark:text-zinc-100">
                            {bill.customerName}
                          </div>
                          {bill.customerPhone && (
                            <div className="font-mono text-[11px] text-slate-500 dark:text-zinc-400">
                              {bill.customerPhone}
                            </div>
                          )}
                        </td>
                        <td className="py-3 pr-3 text-slate-600 dark:text-zinc-300">
                          {bill.serviceType === 'DINE_IN'
                            ? `Table ${bill.tableNumber || '—'}`
                            : bill.serviceType === 'PICKUP'
                            ? 'Takeaway'
                            : 'Delivery'}
                        </td>
                        <td className="py-3 pr-3 font-mono font-semibold tabular-nums">
                          Rs. {bill.grandTotal.toLocaleString()}
                        </td>
                        <td className="py-3 pr-3">
                          <span
                            className={`font-semibold ${
                              bill.paymentStatus === 'Paid'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-amber-700 dark:text-amber-400'
                            }`}
                          >
                            {bill.paymentStatus}
                          </span>
                        </td>
                        <td className="py-3 pr-3 font-mono tabular-nums text-slate-500 dark:text-zinc-400">
                          {bill.receiptPrintCount}×
                        </td>
                        <td className="py-3 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedOrderId(bill.id);
                                onPreviewBill(bill);
                              }}
                              className="btn-success btn-sm"
                            >
                              <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                              <span>Preview</span>
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setSelectedOrderId(bill.id);
                                onPrintOrder(bill, 'receipt');
                              }}
                              className="btn-secondary btn-sm"
                            >
                              <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                              <span>Print</span>
                            </button>
                            {bill.paymentStatus !== 'Paid' && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onTakePayment(bill.id);
                                }}
                                className="btn-dark btn-sm"
                              >
                                <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                                <span>Pay</span>
                              </button>
                            )}
                            {onDeleteOrder && (
                              confirmDeleteId === bill.id ? (
                                <div className="inline-flex items-center gap-1">
                                  <button
                                    type="button"
                                    disabled={deletingId === bill.id}
                                    onClick={async (e) => {
                                      e.stopPropagation();
                                      setDeletingId(bill.id);
                                      try {
                                        const res = await onDeleteOrder(bill.id);
                                        setConfirmDeleteId(null);
                                        if (res && typeof res === 'object' && 'message' in res) {
                                          setDeleteNotice({ ok: res.ok, text: `${bill.orderNumber}: ${res.message}` });
                                        }
                                      } finally {
                                        setDeletingId(null);
                                      }
                                    }}
                                    className="btn-primary btn-sm"
                                  >
                                    {deletingId === bill.id ? '...' : 'Confirm'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      setConfirmDeleteId(null);
                                    }}
                                    className="btn-secondary btn-sm"
                                  >
                                    No
                                  </button>
                                </div>
                              ) : (
                                <button
                                  type="button"
                                  title="Delete order permanently"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setConfirmDeleteId(bill.id);
                                  }}
                                  className="btn-danger-outline btn-sm px-2"
                                >
                                  <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                                </button>
                              )
                            )}
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <aside className="surface-card p-5 h-fit space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-zinc-800 pb-3">
            <div className="flex items-center gap-2">
              <Receipt className="h-4 w-4 text-[#c8172c]" strokeWidth={1.75} />
              <div className="flex items-center rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-0.5 text-[11px] font-semibold">
                <button
                  type="button"
                  onClick={() => setPreviewKind('receipt')}
                  className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                    previewKind === 'receipt'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  Receipt
                </button>
                <button
                  type="button"
                  onClick={() => setPreviewKind('kot')}
                  className={`rounded-md px-2 py-0.5 cursor-pointer transition-colors ${
                    previewKind === 'kot'
                      ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                      : 'text-slate-500 dark:text-zinc-400'
                  }`}
                >
                  KOT
                </button>
              </div>
            </div>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={!activeBill}
                onClick={() => activeBill && onPreviewBill(activeBill)}
                className="btn-success btn-sm"
              >
                <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Zoom</span>
              </button>
              <button
                type="button"
                disabled={!activeBill}
                onClick={handleBrowserPrint}
                className="btn-primary btn-sm"
              >
                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                <span>Print {previewKind === 'kot' ? 'KOT' : 'Bill'}</span>
              </button>
            </div>
          </div>

          {activeBill ? (
            <div className="rounded-xl bg-slate-100/70 dark:bg-zinc-950/70 p-3">
              <ThermalBillCard
                order={activeBill}
                settings={settings}
                kind={previewKind}
                cashierName={cashierName}
              />
            </div>
          ) : (
            <div className="py-10 text-center text-xs text-slate-500">
              Select a bill to preview receipt.
            </div>
          )}
        </aside>
      </div>
    </div>
  );
}
