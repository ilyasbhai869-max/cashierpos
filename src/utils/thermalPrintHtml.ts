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
    kotBadge?: string;
  }
): string {
  const rawWidth = Number(options?.paperWidthMm || settings.paperWidthMm || 80);
  const widthMm = rawWidth <= 60 ? 58 : 80;
  const is58 = widthMm === 58;
  // Standard thermal printable head width: 80mm roll = 72mm printable (4mm side margins); 58mm roll = 48-50mm printable (4mm side margins)
  const sideMarginMm = is58 ? 3.5 : 4;
  const printWidthMm = is58 ? 50 : 72;

  const cashier = (order.cashierName || options?.cashierName || 'CASHIER').toUpperCase();
  const cashBy =
    order.paymentStatus === 'Paid' && order.collectedBy
      ? order.collectedBy.trim().toUpperCase()
      : '';
  const isOnlineSource =
    order.source === 'WEB' ||
    order.source === 'MOBILE_APP' ||
    order.source === 'WHATSAPP';
  const waiter = !isOnlineSource
    ? (options?.waiterName || order.waiterName || '').trim()
    : '';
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
                <span class="kot-item-qty">x${Math.round(Number(it.qty || 1))}</span>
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
    const kotHeading = options?.kotBadge ? `KOT · ${options.kotBadge}` : 'KOT';

    return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: ${widthMm}mm auto; margin: 2mm ${sideMarginMm}mm 4mm ${sideMarginMm}mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body {
    margin: 0 auto;
    padding: 0;
    width: 100%;
    max-width: ${printWidthMm}mm;
    overflow-x: hidden;
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    color: #000;
    background: #fff;
    font-size: ${is58 ? '10px' : '11.5px'};
    line-height: 1.3;
    text-rendering: geometricPrecision;
  }
  .kot-box { border: 1.5px solid #000; text-align: center; font-size: ${is58 ? '15px' : '18px'}; font-weight: 800; padding: 3px 0; letter-spacing: 0.04em; line-height: 1.15; }
  .svc-title { text-align: center; font-size: ${is58 ? '12px' : '13.5px'}; font-weight: 800; margin: 4px 0 2px; }
  .rule { border-top: 1.5px solid #000; margin: 4px 0; }
  .dot-rule { border-top: 1px dashed #000; margin: 5px 0 4px; }
  .dbl-rule { border-top: 1.5px solid #000; border-bottom: 1px solid #000; height: 3px; margin: 7px 0 4px; }
  .kv { display: flex; justify-content: space-between; align-items: baseline; padding: 1px 0; font-size: ${is58 ? '10px' : '11.5px'}; }
  .kv-k { font-weight: 600; }
  .kv-v { font-weight: 800; text-align: right; font-variant-numeric: tabular-nums; }
  .cat-title { text-align: center; font-size: ${is58 ? '11px' : '12.5px'}; font-weight: 800; letter-spacing: 0.03em; margin: 5px 0 2px; }
  .kot-head-box { border: 1px solid #000; display: flex; justify-content: space-between; padding: 2px 4px; font-size: ${is58 ? '10px' : '11px'}; font-weight: 700; margin-bottom: 4px; }
  .kot-item { padding: 2.5px 0; border-bottom: 1px dotted #888; }
  .kot-item:last-child { border-bottom: none; }
  .kot-item-row { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; font-size: ${is58 ? '11px' : '12.5px'}; font-weight: 800; line-height: 1.28; }
  .kot-item-name { flex: 1; word-break: break-word; }
  .kot-item-qty { white-space: nowrap; font-variant-numeric: tabular-nums; }
  .note { font-size: ${is58 ? '9px' : '10px'}; font-weight: 700; padding-left: 4px; margin-top: 1px; }
  .order-note { border: 1px dashed #000; padding: 3px 4px; font-size: ${is58 ? '9.5px' : '10.5px'}; font-weight: 700; margin-top: 5px; }
  .foot { display: flex; justify-content: space-between; font-size: ${is58 ? '8.5px' : '9.5px'}; font-weight: 600; margin-top: 2px; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  <div class="kot-box">${esc(kotHeading)}</div>
  <div class="svc-title">${esc(svcKot)}</div>
  <div class="rule"></div>
  <div class="kv"><span class="kv-k">Order #</span><span class="kv-v">${esc(order.orderNumber)}</span></div>
  <div class="kv"><span class="kv-k">Cashier</span><span class="kv-v">${esc(cashier)}</span></div>
  ${order.serviceType === 'DINE_IN' ? `<div class="kv"><span class="kv-k">Table #</span><span class="kv-v">${esc(tableLabel)}</span></div>` : ''}
  ${waiter ? `<div class="kv"><span class="kv-k">Waiter</span><span class="kv-v">${esc(waiter)}</span></div>` : ''}
  <div class="kv"><span class="kv-k">Service</span><span class="kv-v">${esc(svcKot)}</span></div>
  <div class="dot-rule"></div>
  ${catBlocks}
  ${order.notes ? `<div class="order-note">NOTE: ${esc(order.notes)}</div>` : ''}
  <div class="dbl-rule"></div>
  <div class="foot">
    <span>${esc(nowStamp)}</span>
    <span>Print #${printCount}</span>
  </div>
</body>
</html>`;
  }

  // CUSTOMER RECEIPT — Calibrated for 58mm & 80mm Thermal Heads
  const totalQty = order.items.reduce((sum, it) => sum + Number(it.qty || 1), 0);
  const printCount = Math.max(1, order.receiptPrintCount || 1);
  const logoHtml = options?.logoDataUrl
    ? `<img src="${options.logoDataUrl}" class="logo" alt="Agha Pizza" />`
    : '';

  const rowsHtml = order.items
    .map((it) => {
      const label = `${it.name}${it.sizeName ? ` (${it.sizeName})` : ''}`.toUpperCase();
      return `<tr>
        <td class="col-item">${esc(label)}${it.note ? `<div class="item-note">NOTE: ${esc(it.note)}</div>` : ''}${it.options ? `<div class="item-note">${esc(it.options)}</div>` : ''}</td>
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
  @page { size: ${widthMm}mm auto; margin: 2mm ${sideMarginMm}mm 4mm ${sideMarginMm}mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body {
    margin: 0 auto;
    padding: 0;
    width: 100%;
    max-width: ${printWidthMm}mm;
    overflow-x: hidden;
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    color: #000;
    background: #fff;
    font-size: ${is58 ? '9.5px' : '11px'};
    line-height: 1.32;
    text-rendering: geometricPrecision;
  }
  .logo { display: block; margin: 0 auto 3px; width: ${is58 ? '46px' : '60px'}; height: ${is58 ? '46px' : '60px'}; object-fit: contain; }
  .brand-name { font-size: ${is58 ? '12.5px' : '15px'}; font-weight: 800; text-align: center; letter-spacing: 0.04em; margin-bottom: 1px; }
  .addr { font-size: ${is58 ? '8.5px' : '10px'}; font-weight: 500; text-align: center; line-height: 1.3; word-break: break-word; }
  .phone { font-size: ${is58 ? '8.5px' : '10px'}; font-weight: 600; text-align: center; margin-bottom: 4px; font-variant-numeric: tabular-nums; }
  .rec-title { font-size: ${is58 ? '13px' : '15px'}; font-weight: 800; text-align: center; margin: 4px 0 3px; border-top: 1px solid #000; border-bottom: 1.5px solid #000; padding: 2px 0; line-height: 1.2; letter-spacing: 0.03em; }
  .meta { width: 100%; border-collapse: collapse; margin: 3px 0 5px; font-size: ${is58 ? '9.5px' : '10.8px'}; table-layout: fixed; }
  .meta td { padding: 1px 0; vertical-align: top; }
  .meta td.k { font-weight: 700; width: ${is58 ? '64px' : '78px'}; white-space: nowrap; }
  .meta td.v { font-weight: 500; font-variant-numeric: tabular-nums; word-break: break-word; }
  table.items { width: 100%; border-collapse: collapse; border: 1.5px solid #000; font-size: ${is58 ? '9px' : '10.5px'}; table-layout: fixed; }
  table.items thead th { border-bottom: 1.5px solid #000; padding: ${is58 ? '2.5px 2px' : '3px 3px'}; font-weight: 800; text-align: left; }
  table.items thead th.col-qty { width: ${is58 ? '22px' : '28px'}; text-align: right; }
  table.items thead th.col-price { width: ${is58 ? '32px' : '42px'}; text-align: right; }
  table.items thead th.col-amt { width: ${is58 ? '40px' : '52px'}; text-align: right; border-left: 1px solid #000; }
  table.items tbody td { padding: ${is58 ? '2.5px 2px' : '3px 3px'}; vertical-align: top; font-weight: 600; line-height: 1.25; border-bottom: 1px dotted #999; }
  table.items tbody tr:last-child td { border-bottom: none; }
  table.items tbody td.col-item { word-break: break-word; overflow-wrap: anywhere; }
  table.items tbody td.col-qty, table.items tbody td.col-price { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; font-weight: 500; }
  table.items tbody td.col-amt { text-align: right; white-space: nowrap; font-weight: 700; border-left: 1px solid #000; font-variant-numeric: tabular-nums; }
  table.items tfoot td { border-top: 1.5px solid #000; padding: ${is58 ? '3px 2px' : '3.5px 3px'}; font-weight: 800; font-size: ${is58 ? '9.5px' : '11px'}; }
  table.items tfoot td.col-amt { text-align: right; border-left: 1px solid #000; font-variant-numeric: tabular-nums; }
  .item-note { font-size: ${is58 ? '8px' : '9px'}; font-weight: 600; margin-top: 1px; }
  .totals { width: 100%; border-collapse: collapse; margin: 4px 0; }
  .totals td { padding: 2px 2px; font-variant-numeric: tabular-nums; }
  .totals tr.sub td { font-size: ${is58 ? '9.5px' : '10.5px'}; font-weight: 600; }
  .totals tr.net td { font-size: ${is58 ? '11.5px' : '13px'}; font-weight: 800; border-top: 1px solid #000; border-bottom: 1.5px solid #000; padding: 3px 2px; }
  .totals td.lbl { text-align: right; padding-right: 8px; }
  .totals td.val { text-align: right; width: ${is58 ? '42%' : '36%'}; white-space: nowrap; }
  .rule { border-top: 1px solid #000; margin: 4px 0; }
  .thanks { text-align: center; font-size: ${is58 ? '9.5px' : '11px'}; font-weight: 800; letter-spacing: 0.02em; margin-top: 2px; }
  .contact { text-align: center; font-size: ${is58 ? '8.5px' : '9.5px'}; font-weight: 600; line-height: 1.35; }
  .contact-url { text-align: center; font-size: ${is58 ? '9px' : '10px'}; font-weight: 700; line-height: 1.35; }
  .foot-row { display: flex; justify-content: space-between; font-size: ${is58 ? '8px' : '9px'}; font-weight: 600; line-height: 1.35; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  ${logoHtml}
  <div class="brand-name">${esc((settings.restaurantName || 'AGHA PIZZA').toUpperCase())}</div>
  <div class="addr">${esc(settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub')}</div>
  <div class="phone">${esc(settings.restaurantPhone || '085-3371312 / 085-3371313')}</div>
  <div class="rec-title">Receipt</div>
  <table class="meta">
    <tr><td class="k">Receipt #</td><td class="v"><strong>${esc(order.orderNumber)}</strong></td></tr>
    <tr><td class="k">Date:</td><td class="v">${esc(stamp)}</td></tr>
    <tr><td class="k">Cashier:</td><td class="v">${esc(cashier)}</td></tr>
    ${cashBy ? `<tr><td class="k">Cash By:</td><td class="v"><strong>${esc(cashBy)}</strong></td></tr>` : ''}
    ${waiter ? `<tr><td class="k">Waiter:</td><td class="v">${esc(waiter)}</td></tr>` : ''}
    <tr><td class="k">Service Type:</td><td class="v">${esc(svcRec)}</td></tr>
    ${order.riderName ? `<tr><td class="k">Rider:</td><td class="v">${esc(order.riderName)}</td></tr>` : ''}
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
        <td colspan="3">Total Items ${totalQty.toFixed(0)}</td>
        <td class="col-amt">${fmtMoney2(order.subtotal || order.grandTotal)}</td>
      </tr>
    </tfoot>
  </table>

  <table class="totals">
    ${order.discount > 0 ? `<tr class="sub"><td class="lbl">Discount</td><td class="val">-${fmtMoney2(order.discount)}</td></tr>` : ''}
    ${order.deliveryCharge > 0 ? `<tr class="sub"><td class="lbl">Delivery</td><td class="val">${fmtMoney2(order.deliveryCharge)}</td></tr>` : ''}
    <tr class="net"><td class="lbl">Net Total</td><td class="val">Rs. ${fmtMoney2(order.grandTotal)}</td></tr>
  </table>

  <div class="rule"></div>
  <div class="thanks">THANK YOU AND COME AGAIN</div>
  <div class="contact-url">https://agha.pizza</div>
  <div class="contact">WhatsApp: 0313-1030365</div>
  <div class="rule"></div>
  <div class="foot-row"><span>${esc(nowStamp)}</span><span>SiyanTech</span></div>
  <div class="foot-row"><span>Print Count: ${printCount}</span><span>+923098386362</span></div>
</body>
</html>`;
}

export interface ShiftReportSummary {
  totalOrders: number;
  paidCount: number;
  unpaidCount: number;
  grossSales: number;
  paidSales: number;
  unpaidSales: number;
  totalDiscount: number;
  totalDelivery: number;
  channels: {
    label: string;
    count: number;
    total: number;
  }[];
  services: {
    label: string;
    count: number;
    total: number;
  }[];
  posStaff: {
    name: string;
    count: number;
    total: number;
    paidTotal: number;
    pendingTotal: number;
  }[];
  cashCollectors: {
    name: string;
    count: number;
    total: number;
  }[];
  waiters: {
    name: string;
    count: number;
    total: number;
    paidTotal: number;
    pendingTotal: number;
  }[];
  riders: {
    name: string;
    count: number;
    total: number;
    paidTotal: number;
    codPendingTotal: number;
  }[];
  itemsSold: {
    label: string;
    qty: number;
    total: number;
  }[];
}

export function computeShiftReportSummary(orders: PosOrder[]): ShiftReportSummary {
  const paidOrders = orders.filter((o) => o.paymentStatus === 'Paid');
  const unpaidOrders = orders.filter((o) => o.paymentStatus !== 'Paid');
  const grossSales = orders.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  const paidSales = paidOrders.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  const unpaidSales = unpaidOrders.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0);
  const totalDiscount = orders.reduce((s, o) => s + (Number(o.discount) || 0), 0);
  const totalDelivery = orders.reduce((s, o) => s + (Number(o.deliveryCharge) || 0), 0);

  const sumGroup = (list: PosOrder[]) => ({
    count: list.length,
    total: list.reduce((s, o) => s + (Number(o.grandTotal) || 0), 0),
  });

  const posMap = new Map<
    string,
    { name: string; count: number; total: number; paidTotal: number; pendingTotal: number }
  >();
  for (const ord of orders) {
    if (ord.source !== 'POS') continue;
    const rawPosStaff =
      (ord.cashierName || '').trim() ||
      (ord.collectedBy || '').trim() ||
      'POS Counter';
    const key = rawPosStaff.toLowerCase();
    const cur = posMap.get(key) || {
      name: rawPosStaff,
      count: 0,
      total: 0,
      paidTotal: 0,
      pendingTotal: 0,
    };
    const amt = Number(ord.grandTotal) || 0;
    cur.count += 1;
    cur.total += amt;
    if (ord.paymentStatus === 'Paid') cur.paidTotal += amt;
    else cur.pendingTotal += amt;
    posMap.set(key, cur);
  }
  const posStaff = Array.from(posMap.values()).sort((a, b) => b.total - a.total);

  const collectorMap = new Map<string, { name: string; count: number; total: number }>();
  for (const ord of paidOrders) {
    const isOnline =
      ord.source === 'WEB' || ord.source === 'MOBILE_APP' || ord.source === 'WHATSAPP';
    const rawName =
      (ord.collectedBy || '').trim() ||
      (ord.cashierName || '').trim() ||
      (!isOnline && (ord.waiterName || '').trim()) ||
      (ord.serviceType === 'DELIVERY' && (ord.riderName || '').trim()) ||
      'Counter Cash';
    const key = rawName.toLowerCase();
    const cur = collectorMap.get(key) || { name: rawName, count: 0, total: 0 };
    cur.count += 1;
    cur.total += Number(ord.grandTotal) || 0;
    collectorMap.set(key, cur);
  }
  const cashCollectors = Array.from(collectorMap.values()).sort((a, b) => b.total - a.total);

  const waiterMap = new Map<
    string,
    { name: string; count: number; total: number; paidTotal: number; pendingTotal: number }
  >();
  for (const ord of orders) {
    const isOnline =
      ord.source === 'WEB' || ord.source === 'MOBILE_APP' || ord.source === 'WHATSAPP';
    const rawWaiter = !isOnline
      ? (ord.waiterName || '').trim() || (ord.source === 'WAITER' ? 'Waiter App' : '')
      : '';
    if (!rawWaiter) continue;
    const key = rawWaiter.toLowerCase();
    const cur = waiterMap.get(key) || {
      name: rawWaiter,
      count: 0,
      total: 0,
      paidTotal: 0,
      pendingTotal: 0,
    };
    const amt = Number(ord.grandTotal) || 0;
    cur.count += 1;
    cur.total += amt;
    if (ord.paymentStatus === 'Paid') cur.paidTotal += amt;
    else cur.pendingTotal += amt;
    waiterMap.set(key, cur);
  }
  const waiters = Array.from(waiterMap.values()).sort((a, b) => b.total - a.total);

  const riderMap = new Map<
    string,
    { name: string; count: number; total: number; paidTotal: number; codPendingTotal: number }
  >();
  for (const ord of orders) {
    const rawRider = (ord.riderName || '').trim();
    if (!rawRider) continue;
    const key = rawRider.toLowerCase();
    const cur = riderMap.get(key) || {
      name: rawRider,
      count: 0,
      total: 0,
      paidTotal: 0,
      codPendingTotal: 0,
    };
    const amt = Number(ord.grandTotal) || 0;
    cur.count += 1;
    cur.total += amt;
    if (ord.paymentStatus === 'Paid') cur.paidTotal += amt;
    else cur.codPendingTotal += amt;
    riderMap.set(key, cur);
  }
  const riders = Array.from(riderMap.values()).sort((a, b) => b.total - a.total);

  const itemMap = new Map<string, { label: string; qty: number; total: number }>();
  for (const ord of orders) {
    for (const it of ord.items || []) {
      const qty = Number(it.qty || 0);
      if (qty <= 0) continue;
      const baseName = String(it.name || '').trim();
      if (!baseName) continue;
      const label = `${baseName}${it.sizeName ? ` (${it.sizeName})` : ''}`.trim();
      const key = label.toLowerCase();
      const existing = itemMap.get(key) || { label, qty: 0, total: 0 };
      existing.qty += qty;
      existing.total += Number(it.lineTotal ?? Number(it.unitPrice || 0) * qty);
      itemMap.set(key, existing);
    }
  }
  const itemsSold = Array.from(itemMap.values()).sort((a, b) => b.qty - a.qty || b.total - a.total);

  return {
    totalOrders: orders.length,
    paidCount: paidOrders.length,
    unpaidCount: unpaidOrders.length,
    grossSales,
    paidSales,
    unpaidSales,
    totalDiscount,
    totalDelivery,
    channels: [
      { label: 'POS Counter', ...sumGroup(orders.filter((o) => o.source === 'POS')) },
      { label: 'Waiter App', ...sumGroup(orders.filter((o) => o.source === 'WAITER')) },
      {
        label: 'Web / Mobile App',
        ...sumGroup(orders.filter((o) => o.source === 'WEB' || o.source === 'MOBILE_APP')),
      },
      { label: 'WhatsApp', ...sumGroup(orders.filter((o) => o.source === 'WHATSAPP')) },
    ],
    services: [
      { label: 'Dine-In', ...sumGroup(orders.filter((o) => o.serviceType === 'DINE_IN')) },
      { label: 'Takeaway', ...sumGroup(orders.filter((o) => o.serviceType === 'PICKUP')) },
      { label: 'Delivery', ...sumGroup(orders.filter((o) => o.serviceType === 'DELIVERY')) },
    ],
    posStaff,
    cashCollectors,
    waiters,
    riders,
    itemsSold,
  };
}

export function buildShiftReportLines(
  orders: PosOrder[],
  settings: PrinterBridgeSettings,
  options?: { cashierName?: string; paperWidthMm?: number }
): { text: string; bold?: boolean; size?: number }[] {
  const is58 = Number(options?.paperWidthMm ?? 58) <= 60;
  const W = is58 ? 30 : 42;
  const centerLine = (text: string): string =>
    text.length >= W ? text.slice(0, W) : ' '.repeat(Math.floor((W - text.length) / 2)) + text;
  const lr = (left: string, right: string): string => {
    const maxL = Math.max(8, W - right.length - 1);
    const l = left.slice(0, maxL);
    return l + ' '.repeat(Math.max(1, W - l.length - right.length)) + right;
  };
  const divider = '-'.repeat(W);
  const nowStamp = formatKarachiReceiptStamp();
  const cashier = (options?.cashierName || 'MANAGER').toUpperCase();
  const sum = computeShiftReportSummary(orders);
  const activeChannels = sum.channels.filter((c) => c.count > 0);
  const activeServices = sum.services.filter((s) => s.count > 0);

  const lines: { text: string; bold?: boolean; size?: number }[] = [
    { text: centerLine((settings.restaurantName || 'AGHA PIZZA').toUpperCase()), bold: true, size: is58 ? 11 : 13 },
    { text: centerLine(settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub'), size: 9 },
    { text: centerLine('NIGHT CLOSE Z-REPORT'), bold: true, size: is58 ? 11 : 12 },
    { text: divider },
    { text: lr('Date:', nowStamp), size: 9 },
    { text: lr('Closed By:', cashier), bold: true, size: 9 },
    { text: lr('Total Orders:', String(sum.totalOrders)), bold: true },
    { text: lr('Paid / Open:', `${sum.paidCount} / ${sum.unpaidCount}`), size: 9 },
  ];

  if (activeChannels.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('SALES BY CHANNEL'), bold: true, size: 9 });
    for (const ch of activeChannels) {
      lines.push({
        text: lr(`${ch.label} (${ch.count})`, `${fmtMoney0(ch.total)} PKR`),
        size: 9,
      });
    }
  }

  if (activeServices.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('SERVICE TYPE'), bold: true, size: 9 });
    for (const sv of activeServices) {
      lines.push({
        text: lr(`${sv.label} (${sv.count})`, `${fmtMoney0(sv.total)} PKR`),
        size: 9,
      });
    }
  }

  if (sum.posStaff.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('POS COUNTER COLLECTION'), bold: true, size: 9 });
    for (const p of sum.posStaff) {
      lines.push({
        text: lr(`${p.name} (${p.count})`, `${fmtMoney0(p.total)} PKR`),
        bold: true,
        size: 9,
      });
      if (p.pendingTotal > 0) {
        lines.push({
          text: lr(` Paid:${fmtMoney0(p.paidTotal)}`, `Pend:${fmtMoney0(p.pendingTotal)}`),
          size: 8,
        });
      }
    }
  }

  if (sum.waiters.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('WAITER COLLECTION'), bold: true, size: 9 });
    for (const w of sum.waiters) {
      lines.push({
        text: lr(`${w.name} (${w.count})`, `${fmtMoney0(w.total)} PKR`),
        bold: true,
        size: 9,
      });
      lines.push({
        text: lr(` Paid:${fmtMoney0(w.paidTotal)}`, `Pend:${fmtMoney0(w.pendingTotal)}`),
        size: 8,
      });
    }
  }

  if (sum.riders.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('RIDER COLLECTION'), bold: true, size: 9 });
    for (const r of sum.riders) {
      lines.push({
        text: lr(`${r.name} (${r.count})`, `${fmtMoney0(r.total)} PKR`),
        bold: true,
        size: 9,
      });
      lines.push({
        text: lr(` Paid:${fmtMoney0(r.paidTotal)}`, `COD:${fmtMoney0(r.codPendingTotal)}`),
        size: 8,
      });
    }
  }

  if (sum.cashCollectors.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('CASH TAKEN BY (PAID)'), bold: true, size: 9 });
    for (const c of sum.cashCollectors) {
      lines.push({
        text: lr(`${c.name} (${c.count})`, `${fmtMoney0(c.total)} PKR`),
        bold: true,
        size: 9,
      });
    }
  }

  if (sum.itemsSold.length > 0) {
    lines.push({ text: divider });
    lines.push({ text: centerLine('PRODUCTS & DEALS SOLD'), bold: true, size: 9 });
    for (const item of sum.itemsSold) {
      lines.push({
        text: lr(`${item.label} x${Math.round(item.qty)}`, `${fmtMoney0(item.total)} PKR`),
        size: 9,
      });
    }
  }

  lines.push({ text: divider });
  lines.push({ text: lr('Collected Cash', `${fmtMoney0(sum.paidSales)} PKR`), bold: true });
  if (sum.unpaidSales > 0) {
    lines.push({ text: lr('Pending / COD', `${fmtMoney0(sum.unpaidSales)} PKR`) });
  }
  if (sum.totalDiscount > 0) {
    lines.push({ text: lr('Total Discount', `-${fmtMoney0(sum.totalDiscount)} PKR`) });
  }
  if (sum.totalDelivery > 0) {
    lines.push({ text: lr('Delivery Fees', `${fmtMoney0(sum.totalDelivery)} PKR`) });
  }
  lines.push({ text: '='.repeat(W) });
  lines.push({
    text: lr('TOTAL SALES', `${fmtMoney0(sum.grossSales)} PKR`),
    bold: true,
    size: is58 ? 11 : 12,
  });
  lines.push({ text: '='.repeat(W) });
  lines.push({ text: centerLine('END OF SHIFT REPORT'), bold: true, size: 9 });
  lines.push({ text: lr(nowStamp, 'SiyanTech'), size: 8 });
  return lines;
}

export function buildShiftReportThermalHtml(
  orders: PosOrder[],
  settings: PrinterBridgeSettings,
  options?: {
    cashierName?: string;
    logoDataUrl?: string;
    paperWidthMm?: number;
  }
): string {
  const rawWidth = Number(options?.paperWidthMm ?? 58);
  const widthMm = rawWidth <= 60 ? 58 : 80;
  const is58 = widthMm === 58;
  const sideMarginMm = is58 ? 3.5 : 4;
  const printWidthMm = is58 ? 50 : 72;

  const nowStamp = formatKarachiReceiptStamp();
  const cashier = (options?.cashierName || 'MANAGER').toUpperCase();
  const sum = computeShiftReportSummary(orders);
  const activeChannels = sum.channels.filter((c) => c.count > 0);
  const activeServices = sum.services.filter((s) => s.count > 0);

  const logoHtml = options?.logoDataUrl
    ? `<img src="${options.logoDataUrl}" class="logo" alt="Agha Pizza" />`
    : '';

  const channelRows = activeChannels
    .map(
      (ch) => `<tr>
        <td>${esc(ch.label)}</td>
        <td class="num cnt">${ch.count}</td>
        <td class="num">${fmtMoney0(ch.total)} PKR</td>
      </tr>`
    )
    .join('');

  const serviceRows = activeServices
    .map(
      (sv) => `<tr>
        <td>${esc(sv.label)}</td>
        <td class="num cnt">${sv.count}</td>
        <td class="num">${fmtMoney0(sv.total)} PKR</td>
      </tr>`
    )
    .join('');

  const posStaffRows = sum.posStaff
    .map(
      (p) => `<tr>
        <td class="item-col">${esc(p.name)}<div class="sub-line">Paid: ${fmtMoney0(p.paidTotal)}${p.pendingTotal > 0 ? ` · Open: ${fmtMoney0(p.pendingTotal)}` : ''}</div></td>
        <td class="num cnt">${p.count}</td>
        <td class="num">${fmtMoney0(p.total)} PKR</td>
      </tr>`
    )
    .join('');

  const collectorRows = sum.cashCollectors
    .map(
      (c) => `<tr>
        <td class="item-col">${esc(c.name)}</td>
        <td class="num cnt">${c.count}</td>
        <td class="num">${fmtMoney0(c.total)} PKR</td>
      </tr>`
    )
    .join('');

  const waiterRows = sum.waiters
    .map(
      (w) => `<tr>
        <td class="item-col">${esc(w.name)}<div class="sub-line">Paid: ${fmtMoney0(w.paidTotal)} · Pend: ${fmtMoney0(w.pendingTotal)}</div></td>
        <td class="num cnt">${w.count}</td>
        <td class="num">${fmtMoney0(w.total)} PKR</td>
      </tr>`
    )
    .join('');

  const riderRows = sum.riders
    .map(
      (r) => `<tr>
        <td class="item-col">${esc(r.name)}<div class="sub-line">Settled: ${fmtMoney0(r.paidTotal)} · COD: ${fmtMoney0(r.codPendingTotal)}</div></td>
        <td class="num cnt">${r.count}</td>
        <td class="num">${fmtMoney0(r.total)} PKR</td>
      </tr>`
    )
    .join('');

  const itemRows = sum.itemsSold
    .map(
      (it) => `<tr>
        <td class="item-col">${esc(it.label)} <strong>x${Math.round(it.qty)}</strong></td>
        <td class="num">${fmtMoney0(it.total)} PKR</td>
      </tr>`
    )
    .join('');

  return `<!doctype html>
<html>
<head>
<meta charset="utf-8" />
<style>
  @page { size: ${widthMm}mm auto; margin: 2mm ${sideMarginMm}mm 4mm ${sideMarginMm}mm; }
  * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
  html, body {
    margin: 0 auto;
    padding: 0;
    width: 100%;
    max-width: ${printWidthMm}mm;
    overflow-x: hidden;
    font-family: 'Segoe UI', Arial, Helvetica, sans-serif;
    color: #000;
    background: #fff;
    font-size: ${is58 ? '9.5px' : '11px'};
    line-height: 1.32;
    text-rendering: geometricPrecision;
  }
  .logo { display: block; margin: 0 auto 3px; width: ${is58 ? '42px' : '54px'}; height: ${is58 ? '42px' : '54px'}; object-fit: contain; }
  .brand { font-size: ${is58 ? '12px' : '14.5px'}; font-weight: 800; text-align: center; letter-spacing: 0.03em; }
  .sub { font-size: ${is58 ? '8px' : '9.5px'}; text-align: center; font-weight: 500; }
  .banner { border: 1.5px solid #000; text-align: center; font-size: ${is58 ? '11.5px' : '13.5px'}; font-weight: 800; padding: 3px 0; margin: 4px 0; letter-spacing: 0.03em; }
  .meta { width: 100%; border-collapse: collapse; margin: 3px 0 5px; font-size: ${is58 ? '9px' : '10.5px'}; }
  .meta td { padding: 1px 0; }
  .meta td.v { text-align: right; font-weight: 700; font-variant-numeric: tabular-nums; }
  .sec-title { font-size: ${is58 ? '9.5px' : '10.5px'}; font-weight: 800; text-transform: uppercase; border-top: 1px solid #000; border-bottom: 1px solid #000; padding: 2px 0; margin: 5px 0 2px; text-align: center; }
  table.grid { width: 100%; border-collapse: collapse; font-size: ${is58 ? '8.8px' : '10px'}; table-layout: fixed; }
  table.grid th { text-align: left; border-bottom: 1px solid #000; padding: 2px 1px; font-weight: 800; }
  table.grid th.num, table.grid td.num { text-align: right; white-space: nowrap; font-variant-numeric: tabular-nums; width: ${is58 ? '32%' : '28%'}; }
  table.grid th.cnt, table.grid td.cnt { width: ${is58 ? '14%' : '14%'}; }
  table.grid td { padding: 2px 1px; border-bottom: 1px dotted #999; vertical-align: top; }
  table.grid tr:last-child td { border-bottom: none; }
  table.grid td.item-col { word-break: break-word; overflow-wrap: anywhere; font-weight: 600; }
  .sub-line { font-size: ${is58 ? '7.8px' : '8.8px'}; font-weight: 500; color: #111; margin-top: 1px; }
  .totals { width: 100%; border-collapse: collapse; margin-top: 5px; border-top: 1.5px solid #000; }
  .totals td { padding: 2px 1px; font-size: ${is58 ? '9.5px' : '10.5px'}; font-variant-numeric: tabular-nums; }
  .totals td.val { text-align: right; font-weight: 700; white-space: nowrap; }
  .totals tr.grand td { border-top: 1.5px solid #000; border-bottom: 1.5px solid #000; font-size: ${is58 ? '11.5px' : '13px'}; font-weight: 800; padding: 3px 1px; }
  .foot { margin-top: 6px; text-align: center; font-size: ${is58 ? '8.5px' : '9.5px'}; font-weight: 600; }
  .foot-row { display: flex; justify-content: space-between; font-size: ${is58 ? '8px' : '9px'}; margin-top: 3px; border-top: 1px dashed #000; padding-top: 3px; font-variant-numeric: tabular-nums; }
</style>
</head>
<body>
  ${logoHtml}
  <div class="brand">${esc((settings.restaurantName || 'AGHA PIZZA').toUpperCase())}</div>
  <div class="sub">${esc(settings.restaurantAddress || 'Main RCD Road, Near Lucky Medical, Hub')}</div>
  <div class="sub">${esc(settings.restaurantPhone || '085-3371312 / 085-3371313')}</div>
  <div class="banner">SHIFT CLOSE · Z-REPORT (${widthMm}mm)</div>

  <table class="meta">
    <tr><td>Date &amp; Time</td><td class="v">${esc(nowStamp)}</td></tr>
    <tr><td>Closed By</td><td class="v">${esc(cashier)}</td></tr>
    <tr><td>Total Orders</td><td class="v">${sum.totalOrders} (${sum.paidCount} Paid / ${sum.unpaidCount} Open)</td></tr>
  </table>

  ${activeChannels.length > 0 ? `
  <div class="sec-title">Sales By Channel</div>
  <table class="grid">
    <thead><tr><th>Channel</th><th class="num cnt">Ord</th><th class="num">Amount</th></tr></thead>
    <tbody>${channelRows}</tbody>
  </table>` : ''}

  ${activeServices.length > 0 ? `
  <div class="sec-title">Service Breakdown</div>
  <table class="grid">
    <thead><tr><th>Service</th><th class="num cnt">Ord</th><th class="num">Amount</th></tr></thead>
    <tbody>${serviceRows}</tbody>
  </table>` : ''}

  ${sum.posStaff.length > 0 ? `
  <div class="sec-title">POS Staff Collection</div>
  <table class="grid">
    <thead><tr><th>Staff</th><th class="num cnt">Ord</th><th class="num">Total</th></tr></thead>
    <tbody>${posStaffRows}</tbody>
  </table>` : ''}

  ${sum.waiters.length > 0 ? `
  <div class="sec-title">Waiter Collection</div>
  <table class="grid">
    <thead><tr><th>Waiter</th><th class="num cnt">Ord</th><th class="num">Total</th></tr></thead>
    <tbody>${waiterRows}</tbody>
  </table>` : ''}

  ${sum.riders.length > 0 ? `
  <div class="sec-title">Rider Collection</div>
  <table class="grid">
    <thead><tr><th>Rider</th><th class="num cnt">Ord</th><th class="num">Total</th></tr></thead>
    <tbody>${riderRows}</tbody>
  </table>` : ''}

  ${sum.cashCollectors.length > 0 ? `
  <div class="sec-title">Cash Taken By (Marked Paid)</div>
  <table class="grid">
    <thead><tr><th>Collector</th><th class="num cnt">Ord</th><th class="num">Cash</th></tr></thead>
    <tbody>${collectorRows}</tbody>
  </table>` : ''}

  ${sum.itemsSold.length > 0 ? `
  <div class="sec-title">Products &amp; Deals Sold</div>
  <table class="grid">
    <thead><tr><th>Item / Qty</th><th class="num">Amount</th></tr></thead>
    <tbody>${itemRows}</tbody>
  </table>` : ''}

  <table class="totals">
    <tr><td>Collected Cash (Paid)</td><td class="val">${fmtMoney0(sum.paidSales)} PKR</td></tr>
    ${sum.unpaidSales > 0 ? `<tr><td>Pending / COD</td><td class="val">${fmtMoney0(sum.unpaidSales)} PKR</td></tr>` : ''}
    ${sum.totalDiscount > 0 ? `<tr><td>Total Discounts</td><td class="val">-${fmtMoney0(sum.totalDiscount)} PKR</td></tr>` : ''}
    ${sum.totalDelivery > 0 ? `<tr><td>Delivery Charges</td><td class="val">${fmtMoney0(sum.totalDelivery)} PKR</td></tr>` : ''}
    <tr class="grand"><td>TOTAL SHIFT SALES</td><td class="val">${fmtMoney0(sum.grossSales)} PKR</td></tr>
  </table>

  <div class="foot">END OF SHIFT REPORT · https://agha.pizza</div>
  <div class="foot-row"><span>${esc(nowStamp)}</span><span>SiyanTech</span></div>
</body>
</html>`;
}

