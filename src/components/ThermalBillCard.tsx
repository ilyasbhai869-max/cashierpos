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
  const cashier = (order.cashierName || cashierName || 'CASHIER').toUpperCase();
  const cashBy =
    order.paymentStatus === 'Paid' && order.collectedBy
      ? order.collectedBy.trim().toUpperCase()
      : '';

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

  const is58 = Number(settings.paperWidthMm || 80) <= 60;
  const sheetWidthClass = is58
    ? 'paper-58 max-w-[222px] px-2.5 py-2.5 text-[9.5px]'
    : 'paper-80 max-w-[302px] px-3.5 py-3.5 text-[11px]';

  if (kind === 'kot') {
    const grouped = new Map<string, PosOrder['items']>();
    for (const item of order.items) {
      const cat = (item.category || 'ITEMS').toUpperCase();
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }

    return (
      <div
        className={`thermal-print-sheet thermal-ticket-font mx-auto w-full rounded-md border border-slate-300 bg-white leading-[1.32] text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)] ${sheetWidthClass}`}
      >
        {/* Sharp Boxed KOT Header */}
        <div
          className={`border-[1.5px] border-black py-[3px] text-center font-extrabold leading-tight tracking-[0.04em] ${
            is58 ? 'text-[15px]' : 'text-[18px]'
          }`}
        >
          KOT
        </div>

        <div
          className={`mt-1.5 text-center font-extrabold leading-tight ${
            is58 ? 'text-[12px]' : 'text-[13.5px]'
          }`}
        >
          {svcKot}
        </div>

        <div className="my-1.5 border-t-[1.5px] border-black" />

        {/* Clean Metadata */}
        <div className={`space-y-[2px] ${is58 ? 'text-[10px]' : 'text-[11.5px]'}`}>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">Order #</span>
            <span className="font-extrabold tabular-nums text-right">
              {isDraft ? 'DRAFT' : order.orderNumber}
            </span>
          </div>
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">Cashier</span>
            <span className="font-extrabold text-right">{cashier}</span>
          </div>
          {order.serviceType === 'DINE_IN' && (
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">Table #</span>
              <span className="font-extrabold text-right">{tableLabel}</span>
            </div>
          )}
          {waiter && (
            <div className="flex items-baseline justify-between gap-2">
              <span className="font-semibold">Waiter</span>
              <span className="font-extrabold text-right">{waiter}</span>
            </div>
          )}
          <div className="flex items-baseline justify-between gap-2">
            <span className="font-semibold">Service</span>
            <span className="font-extrabold text-right">{svcKot}</span>
          </div>
        </div>

        <div className="my-2 border-t border-dashed border-black" />

        {/* Category Sections */}
        <div className="space-y-2.5">
          {Array.from(grouped.entries()).map(([cat, items]) => (
            <div key={cat}>
              <div
                className={`mb-1 text-center font-extrabold tracking-[0.02em] ${
                  is58 ? 'text-[11px]' : 'text-[12.5px]'
                }`}
              >
                {cat}
              </div>
              <div
                className={`mb-1 flex items-center justify-between border border-black px-1.5 py-[2px] font-bold ${
                  is58 ? 'text-[10px]' : 'text-[11px]'
                }`}
              >
                <span>Item Name</span>
                <span>Qty</span>
              </div>
              <div className="divide-y divide-dotted divide-neutral-400">
                {items.map((item, idx) => (
                  <div key={idx} className="py-1">
                    <div
                      className={`flex items-start justify-between gap-2 font-extrabold leading-[1.28] ${
                        is58 ? 'text-[11px]' : 'text-[12.5px]'
                      }`}
                    >
                      <span className="uppercase">
                        {item.name}
                        {item.sizeName ? ` (${item.sizeName})` : ''}
                      </span>
                      <span className="shrink-0 tabular-nums">
                        x{Math.round(Number(item.qty || 1))}
                      </span>
                    </div>
                    {(item.note || item.options) && (
                      <div
                        className={`pl-1.5 pt-0.5 font-bold leading-tight ${
                          is58 ? 'text-[9px]' : 'text-[10px]'
                        }`}
                      >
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
          <div className="mt-2 border border-dashed border-black px-1.5 py-1 text-[10.5px] font-bold leading-tight">
            NOTE: {order.notes}
          </div>
        )}

        <div className="mt-2.5 mb-1.5 h-[3px] border-t-[1.5px] border-b border-black" />

        <div
          className={`flex items-center justify-between font-semibold tabular-nums ${
            is58 ? 'text-[8.5px]' : 'text-[9.5px]'
          }`}
        >
          <span>{nowStamp}</span>
          <span>Print #{Math.max(1, order.kotPrintCount || 1)}</span>
        </div>
      </div>
    );
  }

  // CUSTOMER RECEIPT — Crisp Thermal Typography matched to 58mm or 80mm
  const totalQty = order.items.reduce((s, i) => s + Number(i.qty || 1), 0);

  return (
    <div
      className={`thermal-print-sheet thermal-ticket-font mx-auto w-full rounded-md border border-slate-300 bg-white leading-[1.32] text-black shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)] ${sheetWidthClass}`}
    >
      {/* Centered Logo + Restaurant Brand + Address & Phone */}
      <div className="text-center">
        <img
          src={logoSrc}
          alt="Agha Pizza Logo"
          decoding="async"
          loading="eager"
          className={`mx-auto mb-1 object-contain ${
            is58 ? 'h-[46px] w-[46px]' : 'h-[60px] w-[60px]'
          }`}
        />
        <div
          className={`font-extrabold tracking-[0.04em] ${
            is58 ? 'text-[12.5px]' : 'text-[15px]'
          }`}
        >
          {(settings.restaurantName || 'AGHA PIZZA').toUpperCase()}
        </div>
        <div
          className={`font-medium leading-[1.3] ${
            is58 ? 'text-[8.5px]' : 'text-[10px]'
          }`}
        >
          {settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub'}
        </div>
        <div
          className={`font-semibold tabular-nums leading-[1.3] ${
            is58 ? 'text-[8.5px]' : 'text-[10px]'
          }`}
        >
          {settings.restaurantPhone || '085-3371312 / 085-3371313'}
        </div>
      </div>

      {/* Centered Receipt Heading + Crisp Rule */}
      <div className="relative mt-2 border-t border-b-[1.5px] border-black py-[2px] text-center">
        <span
          className={`font-extrabold leading-tight tracking-[0.03em] ${
            is58 ? 'text-[13px]' : 'text-[15px]'
          }`}
        >
          Receipt
        </span>
        {isDraft && (
          <span className="absolute right-0 top-1 text-[9px] font-bold uppercase tracking-wider text-emerald-700">
            Preview
          </span>
        )}
      </div>

      {/* Aligned Receipt Metadata */}
      <div className={`my-1.5 space-y-[1.5px] ${is58 ? 'text-[9.5px]' : 'text-[11px]'}`}>
        <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
          <span className="font-bold">Receipt #</span>
          <span className="font-bold tabular-nums">
            {isDraft ? 'DRAFT' : order.orderNumber}
          </span>
        </div>
        <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
          <span className="font-bold">Date:</span>
          <span className="font-medium tabular-nums">{stamp}</span>
        </div>
        <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
          <span className="font-bold">Cashier:</span>
          <span className="font-medium">{cashier}</span>
        </div>
        {cashBy && (
          <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
            <span className="font-bold">Cash By:</span>
            <span className="font-semibold">{cashBy}</span>
          </div>
        )}
        {waiter && (
          <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
            <span className="font-bold">Waiter:</span>
            <span className="font-medium">{waiter}</span>
          </div>
        )}
        <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
          <span className="font-bold">Service Type:</span>
          <span className="font-medium">{svcRec}</span>
        </div>
        {order.riderName && (
          <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
            <span className="font-bold">Rider:</span>
            <span className="font-medium">{order.riderName}</span>
          </div>
        )}
        <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
          <span className="font-bold">Customer:</span>
          <span className="font-medium uppercase">{order.customerName || 'WALK-IN'}</span>
        </div>
        {order.customerPhone && (
          <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
            <span className="font-bold">Phone:</span>
            <span className="font-medium tabular-nums">{order.customerPhone}</span>
          </div>
        )}
        {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
          <div className={`grid gap-1 ${is58 ? 'grid-cols-[64px_1fr]' : 'grid-cols-[80px_1fr]'}`}>
            <span className="font-bold">Address:</span>
            <span className="font-medium break-words">{order.deliveryAddress}</span>
          </div>
        )}
      </div>

      {/* Sharp 4-Column Bordered Box Table fitted cleanly to paper width */}
      <table
        className={`w-full table-fixed border-collapse border-[1.5px] border-black ${
          is58 ? 'text-[9px]' : 'text-[10.5px]'
        }`}
      >
        <thead>
          <tr className="border-b-[1.5px] border-black font-extrabold">
            <th className={is58 ? 'px-1 py-0.5 text-left' : 'px-1 py-1 text-left'}>Item Name</th>
            <th className={`${is58 ? 'w-[22px] px-0.5' : 'w-[28px] px-1'} py-1 text-right`}>Qty</th>
            <th className={`${is58 ? 'w-[32px] px-0.5' : 'w-[42px] px-1'} py-1 text-right`}>Price</th>
            <th
              className={`${
                is58 ? 'w-[40px] px-0.5' : 'w-[52px] px-1'
              } border-l border-black py-1 text-right`}
            >
              Amount
            </th>
          </tr>
        </thead>
        <tbody>
          {order.items.map((item, idx) => (
            <tr key={idx} className="align-top border-b border-dotted border-neutral-400 last:border-b-0">
              <td className={`${is58 ? 'px-1 py-0.5' : 'px-1.5 py-1'} font-semibold uppercase leading-[1.25]`}>
                {item.name}
                {item.sizeName ? ` (${item.sizeName})` : ''}
                {(item.note || item.options) && (
                  <div className="pt-0.5 text-[8.5px] font-bold normal-case">
                    {[item.options, item.note].filter(Boolean).join(' · ')}
                  </div>
                )}
              </td>
              <td className={`${is58 ? 'px-0.5 py-0.5' : 'px-1 py-1'} text-right tabular-nums whitespace-nowrap`}>
                {item.qty}
              </td>
              <td className={`${is58 ? 'px-0.5 py-0.5' : 'px-1 py-1'} text-right tabular-nums whitespace-nowrap`}>
                {fmtMoney0(item.unitPrice)}
              </td>
              <td
                className={`border-l border-black ${
                  is58 ? 'px-0.5 py-0.5' : 'px-1.5 py-1'
                } text-right font-bold tabular-nums whitespace-nowrap`}
              >
                {fmtMoney0(item.lineTotal)}
              </td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr className={`border-t-[1.5px] border-black font-extrabold ${is58 ? 'text-[9.5px]' : 'text-[11px]'}`}>
            <td colSpan={3} className={`${is58 ? 'px-1 py-0.5' : 'px-1.5 py-1'} tabular-nums`}>
              Total Items {totalQty.toFixed(0)}
            </td>
            <td
              className={`border-l border-black ${
                is58 ? 'px-0.5 py-0.5' : 'px-1.5 py-1'
              } text-right tabular-nums whitespace-nowrap`}
            >
              {fmtMoney2(order.subtotal || order.grandTotal)}
            </td>
          </tr>
        </tfoot>
      </table>

      {/* Clean Net Total */}
      <div className="mt-1.5 space-y-0.5">
        {order.discount > 0 && (
          <div className={`flex justify-end gap-3 font-semibold tabular-nums ${is58 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>
            <span>Discount</span>
            <span className={`${is58 ? 'w-[66px]' : 'w-[80px]'} text-right`}>-{fmtMoney2(order.discount)}</span>
          </div>
        )}
        {order.deliveryCharge > 0 && (
          <div className={`flex justify-end gap-3 font-semibold tabular-nums ${is58 ? 'text-[9.5px]' : 'text-[10.5px]'}`}>
            <span>Delivery</span>
            <span className={`${is58 ? 'w-[66px]' : 'w-[80px]'} text-right`}>{fmtMoney2(order.deliveryCharge)}</span>
          </div>
        )}
        <div
          className={`flex justify-end gap-3 border-t border-b-[1.5px] border-black py-1 font-extrabold tabular-nums ${
            is58 ? 'text-[11.5px]' : 'text-[13px]'
          }`}
        >
          <span>Net Total</span>
          <span className={`${is58 ? 'w-[74px]' : 'w-[88px]'} text-right`}>Rs. {fmtMoney2(order.grandTotal)}</span>
        </div>
      </div>

      <div className="my-1.5 border-t border-black" />

      <div className="text-center leading-[1.4]">
        <div className={`font-extrabold tracking-[0.02em] ${is58 ? 'text-[9.5px]' : 'text-[11px]'}`}>
          THANK YOU AND COME AGAIN
        </div>
        <div className={`font-bold ${is58 ? 'text-[9px]' : 'text-[10px]'}`}>https://agha.pizza</div>
        <div className={`font-semibold ${is58 ? 'text-[8.5px]' : 'text-[9.5px]'}`}>WhatsApp: 0313-1030365</div>
      </div>

      <div className="my-1.5 border-t border-black" />

      <div className={`space-y-0.5 font-semibold tabular-nums leading-[1.35] ${is58 ? 'text-[8px]' : 'text-[9.5px]'}`}>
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
