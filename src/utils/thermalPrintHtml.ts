import { PosOrder, PrinterBridgeSettings } from '../types/pos';
import { formatKarachiReceiptStamp } from './karachiTime';

function esc(val: string): string {
  return String(val || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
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

export function buildThermalTicketHtml(
  order: PosOrder,
  kind: 'kot' | 'receipt',
  settings: PrinterBridgeSettings,
  options?: {
    cashierName?: string;
    waiterName?: string;
    logoDataUrl?: string;
    paperWidthMm?: number;
  }
): string {
  const widthMm = options?.paperWidthMm || settings.paperWidthMm || 80;
  const cashier = (options?.cashierName || 'CASHIER').toUpperCase();
  const waiter = options?.waiterName || order.waiterName || 'Waiter';
  const tableLabel = order.tableNumber ? `Table ${order.tableNumber}` : 'Table 1';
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
  const stamp = formatKarachiReceiptStamp(order.createdAt);
  const nowStamp = formatKarachiReceiptStamp();

  if (kind === 'kot') {
    const grouped = new Map<string, PosOrder['items']>();
    for (const item of order.items) {
      const cat = (item.category || 'ITEMS').toUpperCase();
      if (!grouped.has(cat)) grouped.set(cat, []);
      grouped.get(cat)!.push(item);
    }

    const catBlocks = Array.from(grouped.entries())
      .map(([cat, items]) => {
        const rows = items
          .map((it) => {
            const label = `${it.name}${it.sizeName ? ` (${it.sizeName})` : ''}`.toUpperCase();
            const noteLine = it.note
              ? `<div class="note">NOTE: ${esc(it.note)}</div>`
              : it.options
              ? `<div class="note">${esc(it.options)}</div>`
              : '';
            return `<div class="kot-item">
              <div class="kot-item-row">
                <span class="kot-item-name">${esc(label)}</span>
                <span class="kot-item-qty">${Number(it.qty || 1).toFixed(2)}</span>
              </div>
              ${noteLine}
            </div>`;
          })
          .join('');

        return `<div class="cat-title">${esc(cat)}</div>
          <div class="kot-head-box">
            <span>Item Name</span>
            <span>Qty</span>
          </div>
          ${rows}`;
      })
      .join('');

    const printCount = Math.max(1, order.kotPrintCount || 1);

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: ${widthMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 3.5mm 4mm 5mm; width: ${widthMm}mm; font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; font-size: 12px; line-height: 1.35; }
  .kot-box { border: 1.5px solid #000; text-align: center; font-size: 20px; font-weight: 800; padding: 3px 0; letter-spacing: 0.5px; }
  .svc-title { text-align: center; font-size: 14px; font-weight: 800; margin: 4px 0 3px; }
  .rule { border-top: 1px solid #000; margin: 4px 0; }
  .dot-rule { border-top: 1px dotted #000; margin: 5px 0 4px; }
  .dbl-rule { border-top: 1px solid #000; border-bottom: 1px solid #000; height: 3px; margin: 8px 0 4px; }
  .kv { display: flex; justify-content: space-between; align-items: baseline; padding: 1px 0; font-size: 12.5px; }
  .kv-k { font-weight: 400; }
  .kv-v { font-weight: 800; text-align: right; }
  .cat-title { text-align: center; font-size: 13.5px; font-weight: 800; margin: 5px 0 3px; }
  .kot-head-box { border: 1.2px solid #000; display: flex; justify-content: space-between; padding: 2px 5px; font-size: 12px; font-weight: 700; margin-bottom: 5px; }
  .kot-item { padding: 2px 0; }
  .kot-item-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 6px; font-size: 13px; font-weight: 800; }
  .kot-item-name { flex: 1; }
  .kot-item-qty { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .note { font-size: 10.5px; font-weight: 700; padding-left: 6px; margin-top: 1px; }
  .order-note { border: 1px dashed #000; padding: 3px 5px; font-size: 11px; font-weight: 700; margin-top: 5px; }
  .foot { display: flex; justify-content: space-between; font-size: 10.5px; margin-top: 2px; }
</style>
</head>
<body>
  <div class="kot-box">KOT</div>
  <div class="svc-title">${esc(svcKot)}</div>
  <div class="rule"></div>
  <div class="kv"><span class="kv-k">Order #</span><span class="kv-v">${esc(order.orderNumber)}</span></div>
  <div class="kv"><span class="kv-k">Cashier</span><span class="kv-v">${esc(cashier)}</span></div>
  ${order.serviceType === 'DINE_IN' ? `<div class="kv"><span class="kv-k">Table #</span><span class="kv-v">${esc(tableLabel)}</span></div>` : ''}
  <div class="kv"><span class="kv-k">Waiter</span><span class="kv-v">${esc(waiter)}</span></div>
  <div class="kv"><span class="kv-k">Persons</span><span class="kv-v">0</span></div>
  <div class="kv"><span class="kv-k">Service Type</span><span class="kv-v">${esc(svcKot)}</span></div>
  <div class="dot-rule"></div>
  ${catBlocks}
  ${order.notes ? `<div class="order-note">NOTE: ${esc(order.notes)}</div>` : ''}
  <div class="dbl-rule"></div>
  <div class="foot">
    <span>${esc(nowStamp)}</span>
    <span>Print Count:${printCount}</span>
  </div>
</body>
</html>`;
  }

  // CUSTOMER RECEIPT matching bill_2076a47e.jpeg + updated printer-queue.php
  const totalQty = order.items.reduce((sum, it) => sum + Number(it.qty || 1), 0);
  const printCount = Math.max(1, order.receiptPrintCount || 1);
  const logoHtml = options?.logoDataUrl
    ? `<img src="${options.logoDataUrl}" class="logo" alt="Agha Pizza" />`
    : `<div class="brand-fallback">AGHA PIZZA</div>`;

  const rowsHtml = order.items
    .map((it) => {
      const label = `${it.name}${it.sizeName ? ` (${it.sizeName})` : ''}`.toUpperCase();
      return `<tr>
        <td class="col-item">${esc(label)}${it.note ? `<div class="item-note">NOTE: ${esc(it.note)}</div>` : ''}</td>
        <td class="col-qty">${Math.round(Number(it.qty || 1))}</td>
        <td class="col-price">${fmtMoney0(it.unitPrice)}</td>
        <td class="col-amt">${fmtMoney0(it.lineTotal)}</td>
      </tr>`;
    })
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: ${widthMm}mm auto; margin: 0; }
  * { box-sizing: border-box; }
  body { margin: 0; padding: 3.5mm 4mm 5mm; width: ${widthMm}mm; font-family: Arial, Helvetica, sans-serif; color: #000; background: #fff; font-size: 11.5px; line-height: 1.35; }
  .center { text-align: center; }
  .logo { display: block; margin: 0 auto 4px; width: 82px; height: 82px; object-fit: contain; }
  .brand-fallback { font-size: 18px; font-weight: 800; text-align: center; margin-bottom: 2px; }
  .addr { font-size: 11px; text-align: center; line-height: 1.3; }
  .phone { font-size: 11px; text-align: center; margin-bottom: 4px; }
  .rec-title { font-size: 16px; font-weight: 800; margin: 4px 0 2px; border-bottom: 1.5px solid #000; padding-bottom: 2px; }
  .meta { width: 100%; border-collapse: collapse; margin: 4px 0 6px; font-size: 11.5px; }
  .meta td { padding: 1px 0; vertical-align: top; }
  .meta td.k { font-weight: 700; width: 38%; white-space: nowrap; }
  .meta td.v { font-weight: 400; }
  table.items { width: 100%; border-collapse: collapse; border: 1.2px solid #000; font-size: 11.5px; }
  table.items thead th { border-bottom: 1.2px solid #000; padding: 3px 4px; font-weight: 800; text-align: left; }
  table.items thead th.col-qty, table.items thead th.col-price { text-align: right; }
  table.items thead th.col-amt { text-align: right; border-left: 1px solid #000; }
  table.items tbody td { padding: 3.5px 4px; vertical-align: top; }
  table.items tbody td.col-qty, table.items tbody td.col-price { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; }
  table.items tbody td.col-amt { text-align: right; white-space: nowrap; font-weight: 700; border-left: 1px solid #000; font-variant-numeric: tabular-nums; }
  table.items tfoot td { border-top: 1.2px solid #000; padding: 3.5px 4px; font-weight: 800; font-size: 12px; }
  table.items tfoot td.col-amt { text-align: right; border-left: 1px solid #000; font-variant-numeric: tabular-nums; }
  .item-note { font-size: 9.5px; font-weight: 700; margin-top: 1px; }
  .totals { width: 100%; border-collapse: collapse; margin: 5px 0 4px; }
  .totals td { padding: 2px 4px; font-size: 13px; font-weight: 800; font-variant-numeric: tabular-nums; }
  .totals td.lbl { text-align: right; padding-right: 12px; }
  .totals td.val { text-align: right; width: 34%; }
  .totals tr.sub td { font-size: 11.5px; font-weight: 600; }
  .rule { border-top: 1.2px solid #000; margin: 5px 0; }
  .thanks { text-align: center; font-size: 12px; font-weight: 800; margin-top: 3px; }
  .contact { text-align: center; font-size: 10.5px; font-weight: 700; line-height: 1.4; }
  .foot-row { display: flex; justify-content: space-between; font-size: 10px; line-height: 1.4; }
</style>
</head>
<body>
  ${logoHtml}
  <div class="addr">${esc(settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub')}</div>
  <div class="phone">${esc(settings.restaurantPhone || '085-3371312 / 085-3371313')}</div>
  <div class="rec-title">Receipt</div>
  <table class="meta">
    <tr><td class="k">Receipt #</td><td class="v">${esc(order.orderNumber)}</td></tr>
    <tr><td class="k">Date:</td><td class="v">${esc(stamp)}</td></tr>
    <tr><td class="k">Cashier:</td><td class="v">${esc(cashier)}</td></tr>
    <tr><td class="k">Waiter:</td><td class="v">${esc(waiter)}</td></tr>
    <tr><td class="k">Service Type:</td><td class="v">${esc(svcRec)}</td></tr>
    <tr><td class="k">Customer:</td><td class="v">${esc((order.customerName || 'WALK-IN').toUpperCase())}</td></tr>
    ${order.customerPhone ? `<tr><td class="k">Phone:</td><td class="v">${esc(order.customerPhone)}</td></tr>` : ''}
    ${order.serviceType === 'DELIVERY' && order.deliveryAddress ? `<tr><td class="k">Address:</td><td class="v">${esc(order.deliveryAddress)}</td></tr>` : ''}
  </table>

  <table class="items">
    <thead>
      <tr>
        <th class="col-item">Item Name</th>
        <th class="col-qty">Qty</th>
        <th class="col-price">Price</th>
        <th class="col-amt">Amount</th>
      </tr>
    </thead>
    <tbody>
      ${rowsHtml}
    </tbody>
    <tfoot>
      <tr>
        <td colspan="3">Total Items ${totalQty.toFixed(2)}</td>
        <td class="col-amt">${fmtMoney2(order.subtotal || order.grandTotal)}</td>
      </tr>
    </tfoot>
  </table>

  <table class="totals">
    ${order.discount > 0 ? `<tr class="sub"><td class="lbl">Discount</td><td class="val">-${fmtMoney2(order.discount)}</td></tr>` : ''}
    ${order.deliveryCharge > 0 ? `<tr class="sub"><td class="lbl">Delivery</td><td class="val">${fmtMoney2(order.deliveryCharge)}</td></tr>` : ''}
    <tr><td class="lbl">Net Total</td><td class="val">${fmtMoney2(order.grandTotal)}</td></tr>
  </table>

  <div class="rule"></div>
  <div class="thanks">THANK YOU AND COME AGAIN</div>
  <div class="contact">https://agha.pizza</div>
  <div class="contact">Agha Jan (Manager) WhatsApp: 0307-2840520</div>
  <div class="contact">WhatsApp: 0313-1030365</div>
  <div class="rule"></div>
  <div class="foot-row"><span>${esc(nowStamp)}</span><span>SiyanTech</span></div>
  <div class="foot-row"><span>Print Count: ${printCount}</span><span>+923098386362</span></div>
</body>
</html>`;
}
