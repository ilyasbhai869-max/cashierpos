import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import { useCachedLogo } from '../utils/imageCache';
import { formatKarachiReceiptStamp } from '../utils/karachiTime';

interface ThermalBillCardProps {
  order: PosOrder;
  settings: PrinterBridgeSettings;
  kind?: 'receipt' | 'kot';
  cashierName?: string;
  isDraft?: boolean;
}

function fmtMoney2(n: number): string {
  return Number(n || 0).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

function fmtMoney0(n: number): string {
  return Math.round(Number(n || 0)).toLocaleString('en-US');
}

export function ThermalBillCard({
  order,
  settings,
  kind = 'receipt',
  cashierName = 'CASHIER',
  isDraft = false,
}: ThermalBillCardProps) {
  const logoSrc = useCachedLogo();
  const stamp = formatKarachiReceiptStamp(order.createdAt);
  const nowStamp = formatKarachiReceiptStamp();
  const tableLabel = order.tableNumber ? `Table ${order.tableNumber}` : 'Table 1';
  const waiter = order.waiterName || 'Waiter';
  const cashier = (cashierName || 'CASHIER').toUpperCase();

  const svcKot =
    order.serviceType === 'DINE_IN'
      ? 'DINE-IN'
      : order.serviceType === 'PICKUP'
      ? 'TAKEAWAY'
      : 'DELIVERY';

  const svcRec =
    order.serviceType === 'DINE_IN'
      ? `Dine-In ${tableLabel}`
      : order.serviceType === 'PICKUP'
      ? 'Takeaway'
      : 'Delivery';

  if (kind === 'kot') {
    const grouped = new Map<string, PosOrder['items']>();
    for (const item of order.items) {
      const cat = (item.category || 'ITEMS').toUpperCase();
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }

    return (
      <div className="thermal-print-sheet mx-auto w-full max-w-[320px] rounded-md border border-slate-300 bg-white px-4 py-4 font-sans text-[12px] leading-snug text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
        {/* Boxed KOT Title matching reference photo */}
        <div className="border-[1.5px] border-black py-1 text-center text-[20px] font-extrabold tracking-wide">
          KOT
        </div>

        <div className="mt-1 text-center text-[14px] font-extrabold tracking-tight">
          {svcKot}
        </div>

        <div className="my-1.5 border-t border-black" />

        <div className="space-y-0.5 text-[12.5px]">
          <div className="flex justify-between gap-2">
            <span>Order #</span>
            <span className="font-extrabold tabular-nums">
              {isDraft ? 'DRAFT' : order.orderNumber}
            </span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Cashier</span>
            <span className="font-extrabold">{cashier}</span>
          </div>
          {order.serviceType === 'DINE_IN' && (
            <div className="flex justify-between gap-2">
              <span>Table #</span>
              <span className="font-extrabold">{tableLabel}</span>
            </div>
          )}
          <div className="flex justify-between gap-2">
            <span>Waiter</span>
            <span className="font-extrabold">{waiter}</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Persons</span>
            <span className="font-extrabold tabular-nums">0</span>
          </div>
          <div className="flex justify-between gap-2">
            <span>Service Type</span>
            <span className="font-extrabold">{svcKot}</span>
          </div>
        </div>

        <div className="my-2 border-t border-dotted border-black" />

        <div className="space-y-3">
          {Array.from(grouped.entries()).map(([cat, items]) => (
            <div key={cat}>
              <div className="mb-1 text-center text-[13px] font-extrabold tracking-tight">
                {cat}
              </div>
              <div className="mb-1.5 flex justify-between border border-black px-1.5 py-0.5 text-[12px] font-bold">
                <span>Item Name</span>
                <span>Qty</span>
              </div>
              <div className="space-y-1.5">
                {items.map((item, idx) => (
                  <div key={idx}>
                    <div className="flex items-start justify-between gap-2 text-[12.5px] font-extrabold">
                      <span className="uppercase leading-tight">
                        {item.name}
                        {item.sizeName ? ` (${item.sizeName})` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {Number(item.qty || 1).toFixed(2)}
                      </span>
                    </div>
                    {(item.note || item.options) && (
                      <div className="pl-2 text-[10.5px] font-bold">
                        NOTE: {[item.options, item.note].filter(Boolean).join(' · ')}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>

        {order.notes && (
          <div className="mt-2 border border-dashed border-black px-2 py-1 text-[11px] font-bold">
            NOTE: {order.notes}
          </div>
        )}

        <div className="mt-3 mb-1.5 h-[3px] border-y border-black" />

        <div className="flex items-center justify-between text-[10.5px] tabular-nums">
          <span>{nowStamp}</span>
          <span>Print Count:{Math.max(1, order.kotPrintCount || 1)}</span>
        </div>
      </div>
    );
  }

  // CUSTOMER RECEIPT matching bill_2076a47e.jpeg + updated printer-queue.php
  const totalQty = order.items.reduce((s, i) => s + Number(i.qty || 1), 0);

  return (
    <div className="thermal-print-sheet mx-auto w-full max-w-[320px] rounded-md border border-slate-300 bg-white px-4 py-4 font-sans text-[11.5px] leading-snug text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
      {/* Centered Agha Pizza Logo + Address + Phone */}
      <div className="text-center">
        <img
          src={logoSrc}
          alt="Agha Pizza Logo"
          decoding="async"
          loading="eager"
          className="mx-auto mb-1.5 h-16 w-16 object-contain"
        />
        <div className="text-[11px] leading-tight">
          {settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub'}
        </div>
        <div className="text-[11px] tabular-nums">
          {settings.restaurantPhone || '085-3371312 / 085-3371313'}
        </div>
      </div>

      {/* Receipt Heading + Solid Underline */}
      <div className="mt-2 flex items-baseline justify-between border-b-[1.5px] border-black pb-0.5">
        <span className="text-[16px] font-extrabold tracking-tight">Receipt</span>
        {isDraft && (
          <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-700">
            Preview
          </span>
        )}
      </div>

      {/* Aligned Receipt Metadata */}
      <div className="my-2 space-y-0.5 text-[11.5px]">
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Receipt #</span>
          <span className="tabular-nums">{isDraft ? 'DRAFT' : order.orderNumber}</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Date:</span>
          <span className="tabular-nums">{stamp}</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Cashier:</span>
          <span>{cashier}</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Waiter:</span>
          <span>{waiter}</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Service Type:</span>
          <span>{svcRec}</span>
        </div>
        <div className="grid grid-cols-[96px_1fr] gap-1">
          <span className="font-bold">Customer:</span>
          <span className="uppercase">{order.customerName || 'WALK-IN'}</span>
        </div>
        {order.customerPhone && (
          <div className="grid grid-cols-[96px_1fr] gap-1">
            <span className="font-bold">Phone:</span>
            <span className="tabular-nums">{order.customerPhone}</span>
          </div>
        )}
        {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
          <div className="grid grid-cols-[96px_1fr] gap-1">
            <span className="font-bold">Address:</span>
            <span className="break-words">{order.deliveryAddress}</span>
          </div>
        )}
      </div>

      {/* Bordered 4-Column Item Table matching photo */}
      <table className="w-full border-collapse border border-black text-[11px]">
        <thead>
          <tr className="border-b border-black font-extrabold">
            <th className="px-1.5 py-1 text-left">Item Name</th>
            <th className="px-1 py-1 text-right">Qty</th>
            <th className="px-1 py-1 text-right">Price</th>
            <th className="border-l border-black px-1.5 py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, idx) => (
            <tr key={idx} className="align-top">
              <td className="px-1.5 py-1 uppercase leading-tight">
                {item.name}
                {item.sizeName ? ` (${item.sizeName})` : ''}
                {(item.note || item.options) && (
                  <div className="text-[9.5px] font-bold normal-case">
                    {[item.options, item.note].filter(Boolean).join(' · ')}
                  </div>
                )}
              </td>
              <td className="px-1 py-1 text-right tabular-nums whitespace-nowrap">
                {item.qty}
              </td>
              <td className="px-1 py-1 text-right tabular-nums whitespace-nowrap">
                {fmtMoney0(item.unitPrice)}
              </td>
              <td className="border-l border-black px-1.5 py-1 text-right font-bold tabular-nums whitespace-nowrap">
                {fmtMoney0(item.lineTotal)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-black font-extrabold text-[11.5px]">
            <td colSpan={3} className="px-1.5 py-1 tabular-nums">
              Total Items {totalQty.toFixed(2)}
            </td>
            <td className="border-l border-black px-1.5 py-1 text-right tabular-nums whitespace-nowrap">
              {fmtMoney2(order.subtotal || order.grandTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Net Total Block (clean, no Paid/Unpaid stamp) */}
      <div className="mt-1.5 space-y-0.5 pr-1">
        {order.discount > 0 && (
          <div className="flex justify-end gap-4 text-[11.5px] font-semibold tabular-nums">
            <span>Discount</span>
            <span className="w-[82px] text-right">-{fmtMoney2(order.discount)}</span>
          </div>
        )}
        {order.deliveryCharge > 0 && (
          <div className="flex justify-end gap-4 text-[11.5px] font-semibold tabular-nums">
            <span>Delivery</span>
            <span className="w-[82px] text-right">{fmtMoney2(order.deliveryCharge)}</span>
          </div>
        )}
        <div className="flex justify-end gap-4 text-[13.5px] font-extrabold tabular-nums">
          <span>Net Total</span>
          <span className="w-[82px] text-right">{fmtMoney2(order.grandTotal)}</span>
        </div>
      </div>

      {/* Footer matching user's updated PHP & Receipt Photo */}
      <div className="my-2 border-t border-black" />

      <div className="text-center font-bold leading-snug">
        <div className="text-[12px] font-extrabold">THANK YOU AND COME AGAIN</div>
        <div className="text-[11px]">https://agha.pizza</div>
        <div className="text-[10px]">Agha Jan (Manager) WhatsApp: 0307-2840520</div>
        <div className="text-[10px]">WhatsApp: 0313-1030365</div>
      </div>

      <div className="my-2 border-t border-black" />

      <div className="space-y-0.5 text-[10px] tabular-nums">
        <div className="flex justify-between">
          <span>{nowStamp}</span>
          <span>SiyanTech</span>
        </div>
        <div className="flex justify-between">
          <span>Print Count: {Math.max(1, order.receiptPrintCount || 1)}</span>
          <span>+923098386362</span>
        </div>
      </div>
    </div>
  );
}
