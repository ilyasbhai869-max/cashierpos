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
  const isOnlineSource =
    order.source === 'WEB' ||
    order.source === 'MOBILE_APP' ||
    order.source === 'WHATSAPP';
  const waiter = !isOnlineSource ? (order.waiterName || '').trim() : '';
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
      <div className="thermal-print-sheet thermal-ticket-font mx-auto w-full max-w-[300px] rounded-md border border-slate-300 bg-white px-3.5 py-3.5 text-[11.5px] leading-[1.35] text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
        {/* Sharp Boxed KOT Header */}
        <div className="border border-black py-[3px] text-center text-[18px] font-bold leading-tight tracking-[0.04em]">
          KOT
        </div>

        <div className="mt-1.5 text-center text-[13.5px] font-bold leading-tight">
          {svcKot}
        </div>

        <div className="my-1.5 border-t border-black" />

        {/* Clean Regular Label / Bold Value Metadata */}
        <div className="space-y-[2px] text-[12px]">
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-normal">Order #</span>
            <span className="font-bold tabular-nums text-right">
              {isDraft ? 'DRAFT' : order.orderNumber}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-normal">Cashier</span>
            <span className="font-bold text-right">{cashier}</span>
          </div>
          {order.serviceType === 'DINE_IN' && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-normal">Table #</span>
              <span className="font-bold text-right">{tableLabel}</span>
            </div>
          )}
          {waiter && (
            <div className="flex items-baseline justify-between gap-3">
              <span className="font-normal">Waiter</span>
              <span className="font-bold text-right">{waiter}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-normal">Persons</span>
            <span className="font-bold tabular-nums text-right">0</span>
          </div>
          <div className="flex items-baseline justify-between gap-3">
            <span className="font-normal">Service Type</span>
            <span className="font-bold text-right">{svcKot}</span>
          </div>
        </div>

        <div className="my-2 border-t border-dotted border-black" />

        {/* Category Sections */}
        <div className="space-y-3">
          {Array.from(grouped.entries()).map(([cat, items]) => (
            <div key={cat}>
              <div className="mb-1 text-center text-[13px] font-bold tracking-[0.02em]">
                {cat}
              </div>
              <div className="mb-1.5 flex items-center justify-between border border-black px-1.5 py-[2px] text-[11.5px] font-semibold">
                <span>Item Name</span>
                <span>Qty</span>
              </div>
              <div className="space-y-1.5">
                {items.map((item, idx) => (
                  <div key={idx}>
                    <div className="flex items-start justify-between gap-3 text-[12.5px] font-bold leading-[1.3]">
                      <span className="uppercase">
                        {item.name}
                        {item.sizeName ? ` (${item.sizeName})` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        {Number(item.qty || 1).toFixed(2)}
                      </span>
                    </div>
                    {(item.note || item.options) && (
                      <div className="pl-2 pt-0.5 text-[10.5px] font-semibold leading-tight">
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
          <div className="mt-2.5 border border-dashed border-black px-2 py-1 text-[11px] font-semibold leading-tight">
            NOTE: {order.notes}
          </div>
        )}

        <div className="mt-3 mb-1.5 h-[3px] border-y border-black" />

        <div className="flex items-center justify-between text-[10px] font-normal tabular-nums">
          <span>{nowStamp}</span>
          <span>Print Count:{Math.max(1, order.kotPrintCount || 1)}</span>
        </div>
      </div>
    );
  }

  // CUSTOMER RECEIPT — Crisp Thermal Typography matching bill.jpeg
  const totalQty = order.items.reduce((s, i) => s + Number(i.qty || 1), 0);

  return (
    <div className="thermal-print-sheet thermal-ticket-font mx-auto w-full max-w-[300px] rounded-md border border-slate-300 bg-white px-3.5 py-3.5 text-[11px] leading-[1.35] text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
      {/* Centered Logo + Clean Address & Phone */}
      <div className="text-center">
        <img
          src={logoSrc}
          alt="Agha Pizza Logo"
          decoding="async"
          loading="eager"
          className="mx-auto mb-1.5 h-[66px] w-[66px] object-contain"
        />
        <div className="text-[10.5px] font-normal leading-[1.35]">
          {settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub'}
        </div>
        <div className="text-[10.5px] font-normal tabular-nums leading-[1.35]">
          {settings.restaurantPhone || '085-3371312 / 085-3371313'}
        </div>
      </div>

      {/* Centered Receipt Heading + Crisp Rule */}
      <div className="relative mt-2.5 border-b border-black pb-1 text-center">
        <span className="text-[16px] font-bold leading-tight tracking-[0.02em]">
          Receipt
        </span>
        {isDraft && (
          <span className="absolute right-0 top-1 text-[9.5px] font-semibold uppercase tracking-wider text-emerald-700">
            Preview
          </span>
        )}
      </div>

      {/* Aligned Receipt Metadata (Semi-Bold Key, Regular Value) */}
      <div className="my-2 space-y-[2px] text-[11.5px]">
        <div className="grid grid-cols-[90px_1fr] gap-1">
          <span className="font-semibold">Receipt #</span>
          <span className="font-normal tabular-nums">
            {isDraft ? 'DRAFT' : order.orderNumber}
          </span>
        </div>
        <div className="grid grid-cols-[90px_1fr] gap-1">
          <span className="font-semibold">Date:</span>
          <span className="font-normal tabular-nums">{stamp}</span>
        </div>
        <div className="grid grid-cols-[90px_1fr] gap-1">
          <span className="font-semibold">Cashier:</span>
          <span className="font-normal">{cashier}</span>
        </div>
        {waiter && (
          <div className="grid grid-cols-[90px_1fr] gap-1">
            <span className="font-semibold">Waiter:</span>
            <span className="font-normal">{waiter}</span>
          </div>
        )}
        <div className="grid grid-cols-[90px_1fr] gap-1">
          <span className="font-semibold">Service Type:</span>
          <span className="font-normal">{svcRec}</span>
        </div>
        {order.serviceType === 'DELIVERY' && order.riderName && (
          <div className="grid grid-cols-[90px_1fr] gap-1">
            <span className="font-semibold">Rider:</span>
            <span className="font-normal">{order.riderName}</span>
          </div>
        )}
        <div className="grid grid-cols-[90px_1fr] gap-1">
          <span className="font-semibold">Customer:</span>
          <span className="font-normal uppercase">{order.customerName || 'WALK-IN'}</span>
        </div>
        {order.customerPhone && (
          <div className="grid grid-cols-[90px_1fr] gap-1">
            <span className="font-semibold">Phone:</span>
            <span className="font-normal tabular-nums">{order.customerPhone}</span>
          </div>
        )}
        {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
          <div className="grid grid-cols-[90px_1fr] gap-1">
            <span className="font-semibold">Address:</span>
            <span className="font-normal break-words">{order.deliveryAddress}</span>
          </div>
        )}
      </div>

      {/* Sharp 4-Column Bordered Box Table fitted to 80mm printable area */}
      <table className="w-full table-fixed border-collapse border border-black text-[10.5px]">
        <thead>
          <tr className="border-b border-black font-bold">
            <th className="px-1 py-1 text-left">Item Name</th>
            <th className="w-[30px] px-1 py-1 text-right">Qty</th>
            <th className="w-[44px] px-1 py-1 text-right">Price</th>
            <th className="w-[54px] border-l border-black px-1 py-1 text-right">Amount</th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, idx) => (
            <tr key={idx} className="align-top font-normal">
              <td className="px-1.5 py-1 uppercase leading-[1.3]">
                {item.name}
                {item.sizeName ? ` (${item.sizeName})` : ''}
                {(item.note || item.options) && (
                  <div className="pt-0.5 text-[9.5px] font-semibold normal-case">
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
              <td className="border-l border-black px-1.5 py-1 text-right tabular-nums whitespace-nowrap">
                {fmtMoney0(item.lineTotal)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className="border-t border-black font-bold text-[11.5px]">
            <td colSpan={3} className="px-1.5 py-1 tabular-nums">
              Total Items {totalQty.toFixed(2)}
            </td>
            <td className="border-l border-black px-1.5 py-1 text-right tabular-nums whitespace-nowrap">
              {fmtMoney2(order.subtotal || order.grandTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Clean Net Total (No Paid/Unpaid Stamp) */}
      <div className="mt-1.5 space-y-0.5 pr-1">
        {order.discount > 0 && (
          <div className="flex justify-end gap-4 text-[11px] font-normal tabular-nums">
            <span>Discount</span>
            <span className="w-[80px] text-right">-{fmtMoney2(order.discount)}</span>
          </div>
        )}
        {order.deliveryCharge > 0 && (
          <div className="flex justify-end gap-4 text-[11px] font-normal tabular-nums">
            <span>Delivery</span>
            <span className="w-[80px] text-right">{fmtMoney2(order.deliveryCharge)}</span>
          </div>
        )}
        <div className="flex justify-end gap-4 text-[13px] font-bold tabular-nums">
          <span>Net Total</span>
          <span className="w-[80px] text-right">{fmtMoney2(order.grandTotal)}</span>
        </div>
      </div>

      <div className="my-2 border-t border-black" />

      <div className="text-center leading-[1.45]">
        <div className="text-[11px] font-bold tracking-[0.02em]">
          THANK YOU AND COME AGAIN
        </div>
        <div className="text-[10px] font-semibold">https://agha.pizza</div>
        <div className="text-[10px] font-semibold">WhatsApp: 0313-1030365</div>
      </div>

      <div className="my-2 border-t border-black" />

      <div className="space-y-0.5 text-[10px] font-normal tabular-nums leading-[1.35]">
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
