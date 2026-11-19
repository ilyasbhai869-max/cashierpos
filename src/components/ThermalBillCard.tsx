import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import { useCachedLogo } from '../utils/imageCache';

interface ThermalBillCardProps {
  order: PosOrder;
  settings: PrinterBridgeSettings;
  isDraft?: boolean;
}

export function ThermalBillCard({ order, settings, isDraft = false }: ThermalBillCardProps) {
  const logoSrc = useCachedLogo();

  const serviceLabel =
    order.serviceType === 'DINE_IN'
      ? `Dine-in${order.tableNumber ? ` · Table ${order.tableNumber}` : ''}`
      : order.serviceType === 'PICKUP'
      ? 'Takeaway'
      : 'Delivery';

  const sourceLabel =
    order.source === 'WEB'
      ? 'Website'
      : order.source === 'MOBILE_APP'
      ? 'Mobile App'
      : 'POS Counter';

  return (
    <div className="mx-auto w-full max-w-[320px] rounded-xl border border-slate-300 dark:border-zinc-700 bg-white px-4 py-5 font-mono text-[11.5px] leading-relaxed text-slate-950 shadow-[0_8px_24px_-8px_rgba(15,23,42,0.14)]">
      <div className="text-center">
        <img
          src={logoSrc}
          alt="Agha Pizza Logo"
          decoding="async"
          loading="eager"
          className="mx-auto mb-2 h-14 w-14 object-contain"
        />
        <div className="text-[13.5px] font-bold tracking-tight text-slate-950">
          {settings.restaurantName}
        </div>
        <div className="text-[10.5px] text-slate-600">{settings.restaurantAddress}</div>
        <div className="text-[10.5px] text-slate-600">{settings.restaurantPhone}</div>
        {isDraft && (
          <div className="mt-1.5 text-[10px] font-bold uppercase tracking-wider text-emerald-700">
            Draft Bill Preview
          </div>
        )}
      </div>

      <div className="my-3 border-y border-dashed border-slate-300 py-2 space-y-1 text-[11px]">
        <div className="flex items-center justify-between gap-2 font-bold text-slate-950">
          <span>{isDraft ? 'DRAFT TICKET' : `BILL #${order.orderNumber}`}</span>
          <span>{sourceLabel}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-700">
          <span>Service</span>
          <span className="font-semibold text-slate-950">{serviceLabel}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-700">
          <span>Date</span>
          <span>{order.createdAt}</span>
        </div>
        <div className="flex items-center justify-between gap-2 text-slate-700">
          <span>Customer</span>
          <span className="font-semibold text-slate-950 text-right truncate max-w-[180px]">
            {order.customerName}
          </span>
        </div>
        {order.customerPhone && (
          <div className="flex items-center justify-between gap-2 text-slate-700">
            <span>Phone</span>
            <span className="tabular-nums">{order.customerPhone}</span>
          </div>
        )}
        {order.serviceType === 'DELIVERY' && order.deliveryAddress && (
          <div className="pt-0.5 text-slate-800">
            <span className="text-slate-600">Address: </span>
            <span className="font-semibold break-words">{order.deliveryAddress}</span>
          </div>
        )}
        {order.riderName && (
          <div className="flex items-center justify-between gap-2 text-slate-700">
            <span>Rider</span>
            <span className="font-semibold text-slate-950">{order.riderName}</span>
          </div>
        )}
      </div>

      <div className="border-b border-dashed border-slate-300 pb-2.5">
        <div className="mb-1.5 flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-500">
          <span>Item</span>
          <span>Amount</span>
        </div>
        <div className="space-y-2">
          {order.items.map((item, idx) => (
            <div key={idx} className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <div className="font-semibold text-slate-950 leading-snug">
                  {item.qty} × {item.name}
                </div>
                {(item.sizeName || item.options) && (
                  <div className="text-[10px] text-slate-600">
                    {[item.sizeName, item.options].filter(Boolean).join(' · ')}
                  </div>
                )}
                <div className="text-[10px] text-slate-500 tabular-nums">
                  @ Rs. {item.unitPrice.toLocaleString()}
                </div>
              </div>
              <span className="shrink-0 font-semibold text-slate-950 tabular-nums">
                Rs. {item.lineTotal.toLocaleString()}
              </span>
            </div>
          ))}
        </div>
      </div>

      {order.notes && (
        <div className="border-b border-dashed border-slate-300 py-2 text-[10.5px] text-slate-800">
          <span className="font-bold">Note:</span> {order.notes}
        </div>
      )}

      <div className="pt-2.5 space-y-1 text-[11px]">
        <div className="flex justify-between text-slate-700">
          <span>Subtotal</span>
          <span className="tabular-nums">Rs. {order.subtotal.toLocaleString()}</span>
        </div>
        {order.discount > 0 && (
          <div className="flex justify-between text-emerald-700">
            <span>Discount</span>
            <span className="tabular-nums">-Rs. {order.discount.toLocaleString()}</span>
          </div>
        )}
        {order.deliveryCharge > 0 && (
          <div className="flex justify-between text-slate-700">
            <span>Delivery Fee</span>
            <span className="tabular-nums">Rs. {order.deliveryCharge.toLocaleString()}</span>
          </div>
        )}

        <div className="mt-2 flex items-center justify-between border-t border-slate-300 pt-2 text-[14px] font-bold text-slate-950">
          <span>NET TOTAL</span>
          <span className="tabular-nums">Rs. {order.grandTotal.toLocaleString()}</span>
        </div>

        <div className="mt-2 rounded-md bg-slate-100 py-1.5 text-center text-[11px] font-bold text-slate-900">
          {order.paymentStatus === 'Paid'
            ? `PAID · ${order.paymentMethod.toUpperCase()}`
            : 'CASH ON DELIVERY / DUE'}
        </div>

        <div className="pt-2 text-center text-[10px] text-slate-500">
          <div>Thank you · Order online at agha.pizza</div>
          {settings.cashierPrinterName && (
            <div className="mt-0.5 truncate">Printer: {settings.cashierPrinterName}</div>
          )}
        </div>
      </div>
    </div>
  );
}
