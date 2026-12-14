const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('http');
const os = require('os');
const path = require('path');
const fs = require('fs');

// Guarantee only ONE Agha POS .EXE instance & ONE print poller runs on this PC (prevents duplicate printing)
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
}

let mainWindow = null;
let bridgeConfig = {
  serverUrl: 'https://agha.pizza',
  bridgeToken: '',
  kitchenPrinterName: '',
  cashierPrinterName: '',
  kitchenPrinters: [],
  receiptPrinters: [],
  paperWidthMm: 80,
  pollIntervalSec: 4,
  autoPrintEnabled: true
};

let pollerStatus = {
  isDesktop: true,
  running: false,
  isPolling: false,
  lastPollAt: null,
  lastPollOk: null,
  lastError: '',
  lastPrintedOrder: '',
  lastPrintedKind: '',
  lastPrintedAt: null,
  lastPrinterUsed: '',
  printedCount: 0,
  activePrintersCount: 0
};

function emitPollerStatus(extraEvent) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.send('agha:poller-status', {
        status: pollerStatus,
        event: extraEvent || null
      });
    } catch (_) {}
  }
}

const VIRTUAL_PRINTER_RE = /(microsoft print to pdf|microsoft xps|onenote|fax|send to onenote|adobe pdf|foxit|cutepdf|pdfcreator)/i;
const PLACEHOLDER_PRINTER_NAMES = new Set([
  '',
  'default printer',
  'windows default',
  'xp-80c kitchen',
  'xp-80c counter'
]);

function filterActivePrinters(printers) {
  const all = Array.isArray(printers) ? printers : [];
  const nonVirtual = all.filter((p) => {
    const name = String(p?.name || '').trim();
    return Boolean(name) && !VIRTUAL_PRINTER_RE.test(name);
  });
  const readyPhysical = nonVirtual.filter((p) => {
    // Prefer printers without explicit offline/error flags, but keep fallback to all physical printers
    // because some USB thermal drivers report non-zero status flags when idle.
    if (typeof p.status === 'number' && (p.status === 5 || (p.status & 0x80) !== 0)) {
      return false;
    }
    return true;
  });
  const chosen = readyPhysical.length > 0 ? readyPhysical : nonVirtual.length > 0 ? nonVirtual : all;
  return chosen.slice().sort((a, b) => Number(Boolean(b.isDefault)) - Number(Boolean(a.isDefault)));
}

async function getInstalledPrintersSafe() {
  if (!mainWindow || mainWindow.isDestroyed()) return { raw: [], active: [] };
  try {
    const raw = await mainWindow.webContents.getPrintersAsync();
    const active = filterActivePrinters(raw);
    pollerStatus.activePrintersCount = active.length;
    return { raw: Array.isArray(raw) ? raw : [], active };
  } catch (_) {
    return { raw: [], active: [] };
  }
}

async function resolvePrinterDeviceName(requestedName) {
  const { raw, active } = await getInstalledPrintersSafe();
  const cleaned = String(requestedName || '').trim();
  const lowered = cleaned.toLowerCase();

  if (cleaned && !PLACEHOLDER_PRINTER_NAMES.has(lowered)) {
    const exactPhysical = active.find((p) => p.name === cleaned);
    if (exactPhysical) return exactPhysical.name;

    const exactRaw = raw.find((p) => p.name === cleaned);
    if (exactRaw) return exactRaw.name;

    const ciPhysical = active.find((p) => String(p.name || '').trim().toLowerCase() === lowered);
    if (ciPhysical) return ciPhysical.name;

    const partialPhysical = active.find((p) => {
      const pn = String(p.name || '').trim().toLowerCase();
      return pn.includes(lowered) || lowered.includes(pn);
    });
    if (partialPhysical) return partialPhysical.name;
  }

  // Fallback to default active physical printer on this Windows PC so stale server names never block printing
  const defaultPhysical = active.find((p) => p.isDefault) || active[0];
  if (defaultPhysical?.name) return defaultPhysical.name;

  const anyDefault = raw.find((p) => p.isDefault) || raw[0];
  return anyDefault?.name ? String(anyDefault.name) : '';
}

const configPath = path.join(app.getPath('userData'), 'agha-pos-bridge.json');
try {
  if (fs.existsSync(configPath)) {
    bridgeConfig = { ...bridgeConfig, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) };
  }
} catch (_) {}

function saveConfig(next) {
  bridgeConfig = { ...bridgeConfig, ...(next || {}) };
  try {
    fs.writeFileSync(configPath, JSON.stringify(bridgeConfig, null, 2));
  } catch (_) {}
}

// Persistent Disk Ledger of printed queue job IDs (survives PC/app restarts — prevents any duplicate reprint without expiry)
const ledgerPath = path.join(app.getPath('userData'), 'agha-printed-jobs.json');
let printedJobIds = new Set();

function loadPrintedLedger() {
  try {
    if (fs.existsSync(ledgerPath)) {
      const parsed = JSON.parse(fs.readFileSync(ledgerPath, 'utf8'));
      if (Array.isArray(parsed)) {
        printedJobIds = new Set(parsed.map((id) => Number(id)).filter((id) => Number.isFinite(id) && id > 0));
      }
    }
  } catch (_) {}
}

function recordPrintedJobId(jobId) {
  if (!jobId || jobId <= 0) return;
  printedJobIds.add(jobId);
  if (printedJobIds.size > 1500) {
    const trimmed = Array.from(printedJobIds).slice(-1200);
    printedJobIds = new Set(trimmed);
  }
  try {
    fs.writeFileSync(ledgerPath, JSON.stringify(Array.from(printedJobIds)));
  } catch (_) {}
}

loadPrintedLedger();

// Local HTTP Printer Discovery Server (127.0.0.1:38471/printers)
function startLocalPrinterServer() {
  const server = http.createServer(async (req, res) => {
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    if (req.method === 'OPTIONS') {
      res.writeHead(204);
      res.end();
      return;
    }

    if (req.url === '/printers' && req.method === 'GET') {
      const { active } = await getInstalledPrintersSafe();
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          printers: active.map((p) => ({
            name: p.name,
            displayName: p.displayName || p.name,
            isDefault: Boolean(p.isDefault),
            status: p.status
          }))
        })
      );
      return;
    }
    res.writeHead(404);
    res.end('Not found');
  });
  server.on('error', () => {});
  server.listen(38471, '127.0.0.1');
}

function escHtml(v) {
  return String(v || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildHtmlFromServerTicket(ticket, wMm, logoDataUrl) {
  const is58 = wMm <= 60;
  const sideMargin = is58 ? 3.5 : 4;
  const printMm = is58 ? 50 : 72;
  const kind = ticket.kind === 'kot' ? 'kot' : 'receipt';
  const items = Array.isArray(ticket.items) ? ticket.items : [];

  if (kind === 'kot') {
    const groups = new Map();
    for (const it of items) {
      const cat = String(it.category || 'ITEMS').toUpperCase();
      if (!groups.has(cat)) groups.set(cat, []);
      groups.get(cat).push(it);
    }
    let catHtml = '';
    for (const [cat, list] of groups.entries()) {
      const rows = list
        .map((it) => {
          const lbl = (String(it.name || '') + (it.size_name ? ' (' + it.size_name + ')' : '')).toUpperCase();
          const note = it.note ? '<div class="note">NOTE: ' + escHtml(it.note) + '</div>' : '';
          return '<div class="kot-item"><div class="kot-item-row"><span class="kot-item-name">' + escHtml(lbl) + '</span><span class="kot-item-qty">x' + Math.round(Number(it.qty || 1)) + '</span></div>' + note + '</div>';
        })
        .join('');
      catHtml += '<div class="cat-title">' + escHtml(cat) + '</div><div class="kot-head-box"><span>Item Name</span><span>Qty</span></div>' + rows;
    }
    const isDineIn = ticket.service_type === 'DINE_IN';
    return '<!doctype html><html><head><meta charset="utf-8" /><style>' +
      '@page{size:' + wMm + 'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}' +
      '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
      'html,body{margin:0 auto;padding:0;width:100%;max-width:' + printMm + 'mm;overflow-x:hidden;font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#000;background:#fff;font-size:' + (is58 ? '10px' : '11.5px') + ';line-height:1.3;}' +
      '.kot-box{border:1.5px solid #000;text-align:center;font-size:' + (is58 ? '15px' : '18px') + ';font-weight:800;padding:3px 0;letter-spacing:.04em;}' +
      '.svc-title{text-align:center;font-size:' + (is58 ? '12px' : '13.5px') + ';font-weight:800;margin:4px 0 2px;}' +
      '.rule{border-top:1.5px solid #000;margin:4px 0;}.dot-rule{border-top:1px dashed #000;margin:5px 0 4px;}' +
      '.dbl-rule{border-top:1.5px solid #000;border-bottom:1px solid #000;height:3px;margin:7px 0 4px;}' +
      '.kv{display:flex;justify-content:space-between;padding:1px 0;font-size:' + (is58 ? '10px' : '11.5px') + ';}' +
      '.kv-k{font-weight:600;}.kv-v{font-weight:800;font-variant-numeric:tabular-nums;}' +
      '.cat-title{text-align:center;font-size:' + (is58 ? '11px' : '12.5px') + ';font-weight:800;margin:5px 0 2px;}' +
      '.kot-head-box{border:1px solid #000;display:flex;justify-content:space-between;padding:2px 4px;font-size:' + (is58 ? '10px' : '11px') + ';font-weight:700;margin-bottom:4px;}' +
      '.kot-item{padding:2.5px 0;border-bottom:1px dotted #888;}.kot-item:last-child{border-bottom:none;}' +
      '.kot-item-row{display:flex;justify-content:space-between;gap:8px;font-size:' + (is58 ? '11px' : '12.5px') + ';font-weight:800;}' +
      '.kot-item-name{flex:1;word-break:break-word;}.kot-item-qty{white-space:nowrap;font-variant-numeric:tabular-nums;}' +
      '.note{font-size:' + (is58 ? '9px' : '10px') + ';font-weight:700;padding-left:4px;margin-top:1px;}' +
      '.order-note{border:1px dashed #000;padding:3px 4px;font-size:' + (is58 ? '9.5px' : '10.5px') + ';font-weight:700;margin-top:5px;}' +
      '.foot{display:flex;justify-content:space-between;font-size:' + (is58 ? '8.5px' : '9.5px') + ';font-weight:600;}' +
      '</style></head><body>' +
      '<div class="kot-box">KOT</div>' +
      '<div class="svc-title">' + escHtml(ticket.svc_kot || 'ORDER') + '</div><div class="rule"></div>' +
      '<div class="kv"><span class="kv-k">Order #</span><span class="kv-v">' + escHtml(ticket.order_number) + '</span></div>' +
      '<div class="kv"><span class="kv-k">Cashier</span><span class="kv-v">' + escHtml(ticket.cashier_name || 'CASHIER') + '</span></div>' +
      (isDineIn ? '<div class="kv"><span class="kv-k">Table #</span><span class="kv-v">' + escHtml(ticket.table_label || 'Table 1') + '</span></div>' : '') +
      (ticket.waiter_name ? '<div class="kv"><span class="kv-k">Waiter</span><span class="kv-v">' + escHtml(ticket.waiter_name) + '</span></div>' : '') +
      '<div class="kv"><span class="kv-k">Service</span><span class="kv-v">' + escHtml(ticket.svc_kot || '') + '</span></div>' +
      '<div class="dot-rule"></div>' + catHtml +
      (ticket.notes ? '<div class="order-note">NOTE: ' + escHtml(ticket.notes) + '</div>' : '') +
      '<div class="dbl-rule"></div><div class="foot"><span>' + escHtml(ticket.created_at) + '</span><span>Print #' + (ticket.print_count || 1) + '</span></div></body></html>';
  }

  let totalQty = 0;
  const rowsHtml = items
    .map((it) => {
      const q = Math.round(Number(it.qty || 1));
      totalQty += q;
      const lbl = (String(it.name || '') + (it.size_name ? ' (' + it.size_name + ')' : '')).toUpperCase();
      return '<tr><td class="col-item">' + escHtml(lbl) + (it.note ? '<div class="item-note">NOTE: ' + escHtml(it.note) + '</div>' : '') + '</td>' +
        '<td class="col-qty">' + q + '</td>' +
        '<td class="col-price">' + Math.round(Number(it.unit_price || 0)).toLocaleString('en-US') + '</td>' +
        '<td class="col-amt">' + Math.round(Number(it.line_total || 0)).toLocaleString('en-US') + '</td></tr>';
    })
    .join('');
  const fmt2 = (n) => Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const logoImg = logoDataUrl ? '<img src="' + logoDataUrl + '" class="logo" alt="Agha Pizza" />' : '';
  return '<!doctype html><html><head><meta charset="utf-8" /><style>' +
    '@page{size:' + wMm + 'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}' +
    '*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}' +
    'html,body{margin:0 auto;padding:0;width:100%;max-width:' + printMm + 'mm;overflow-x:hidden;font-family:"Segoe UI",Arial,Helvetica,sans-serif;color:#000;background:#fff;font-size:' + (is58 ? '9.5px' : '11px') + ';line-height:1.32;}' +
    '.logo{display:block;margin:0 auto 3px;width:' + (is58 ? '46px' : '60px') + ';height:' + (is58 ? '46px' : '60px') + ';object-fit:contain;}' +
    '.brand-name{font-size:' + (is58 ? '12.5px' : '15px') + ';font-weight:800;text-align:center;letter-spacing:.04em;}' +
    '.addr,.phone{font-size:' + (is58 ? '8.5px' : '10px') + ';text-align:center;line-height:1.3;}' +
    '.phone{font-weight:600;margin-bottom:4px;}' +
    '.rec-title{font-size:' + (is58 ? '13px' : '15px') + ';font-weight:800;text-align:center;margin:4px 0 3px;border-top:1px solid #000;border-bottom:1.5px solid #000;padding:2px 0;}' +
    '.meta{width:100%;border-collapse:collapse;margin:3px 0 5px;font-size:' + (is58 ? '9.5px' : '10.8px') + ';table-layout:fixed;}' +
    '.meta td{padding:1px 0;vertical-align:top;}.meta td.k{font-weight:700;width:' + (is58 ? '64px' : '78px') + ';}.meta td.v{word-break:break-word;}' +
    'table.items{width:100%;border-collapse:collapse;border:1.5px solid #000;font-size:' + (is58 ? '9px' : '10.5px') + ';table-layout:fixed;}' +
    'table.items thead th{border-bottom:1.5px solid #000;padding:' + (is58 ? '2.5px 2px' : '3px 3px') + ';font-weight:800;text-align:left;}' +
    'table.items thead th.col-qty{width:' + (is58 ? '22px' : '28px') + ';text-align:right;}' +
    'table.items thead th.col-price{width:' + (is58 ? '32px' : '42px') + ';text-align:right;}' +
    'table.items thead th.col-amt{width:' + (is58 ? '40px' : '52px') + ';text-align:right;border-left:1px solid #000;}' +
    'table.items tbody td{padding:' + (is58 ? '2.5px 2px' : '3px 3px') + ';vertical-align:top;font-weight:600;border-bottom:1px dotted #999;}' +
    'table.items tbody tr:last-child td{border-bottom:none;}' +
    'table.items tbody td.col-item{word-break:break-word;overflow-wrap:anywhere;}' +
    'table.items tbody td.col-qty,table.items tbody td.col-price{text-align:right;white-space:nowrap;font-weight:500;font-variant-numeric:tabular-nums;}' +
    'table.items tbody td.col-amt{text-align:right;white-space:nowrap;font-weight:700;border-left:1px solid #000;font-variant-numeric:tabular-nums;}' +
    'table.items tfoot td{border-top:1.5px solid #000;padding:' + (is58 ? '3px 2px' : '3.5px 3px') + ';font-weight:800;font-size:' + (is58 ? '9.5px' : '11px') + ';}' +
    'table.items tfoot td.col-amt{text-align:right;border-left:1px solid #000;font-variant-numeric:tabular-nums;}' +
    '.item-note{font-size:8.5px;font-weight:600;margin-top:1px;}' +
    '.totals{width:100%;border-collapse:collapse;margin:4px 0;}' +
    '.totals td{padding:2px 2px;font-variant-numeric:tabular-nums;}.totals tr.sub td{font-size:' + (is58 ? '9.5px' : '10.5px') + ';font-weight:600;}' +
    '.totals tr.net td{font-size:' + (is58 ? '11.5px' : '13px') + ';font-weight:800;border-top:1px solid #000;border-bottom:1.5px solid #000;padding:3px 2px;}' +
    '.totals td.lbl{text-align:right;padding-right:8px;}.totals td.val{text-align:right;width:' + (is58 ? '42%' : '36%') + ';white-space:nowrap;}' +
    '.rule{border-top:1px solid #000;margin:4px 0;}.thanks{text-align:center;font-size:' + (is58 ? '9.5px' : '11px') + ';font-weight:800;}' +
    '.contact,.contact-url{text-align:center;font-size:' + (is58 ? '8.5px' : '9.5px') + ';font-weight:600;line-height:1.35;}' +
    '.foot-row{display:flex;justify-content:space-between;font-size:' + (is58 ? '8px' : '9px') + ';font-weight:600;font-variant-numeric:tabular-nums;}' +
    '</style></head><body>' + logoImg +
    '<div class="brand-name">AGHA PIZZA</div>' +
    '<div class="addr">Main RCD Road, Near Lucky Medical, Hub</div>' +
    '<div class="phone">085-3371312 / 085-3371313</div>' +
    '<div class="rec-title">Receipt</div><table class="meta">' +
    '<tr><td class="k">Receipt #</td><td class="v"><strong>' + escHtml(ticket.order_number) + '</strong></td></tr>' +
    '<tr><td class="k">Date:</td><td class="v">' + escHtml(ticket.created_at) + '</td></tr>' +
    '<tr><td class="k">Cashier:</td><td class="v">' + escHtml(ticket.cashier_name || 'CASHIER') + '</td></tr>' +
    (ticket.waiter_name ? '<tr><td class="k">Waiter:</td><td class="v">' + escHtml(ticket.waiter_name) + '</td></tr>' : '') +
    '<tr><td class="k">Service Type:</td><td class="v">' + escHtml(ticket.svc_rec || '') + '</td></tr>' +
    (ticket.service_type === 'DELIVERY' && ticket.rider_name ? '<tr><td class="k">Rider:</td><td class="v">' + escHtml(ticket.rider_name) + '</td></tr>' : '') +
    '<tr><td class="k">Customer:</td><td class="v">' + escHtml(String(ticket.customer_name || 'WALK-IN').toUpperCase()) + '</td></tr>' +
    (ticket.customer_phone ? '<tr><td class="k">Phone:</td><td class="v">' + escHtml(ticket.customer_phone) + '</td></tr>' : '') +
    (ticket.service_type === 'DELIVERY' && ticket.delivery_address ? '<tr><td class="k">Address:</td><td class="v">' + escHtml(ticket.delivery_address) + '</td></tr>' : '') +
    '</table><table class="items"><thead><tr><th class="col-item">Item Name</th><th class="col-qty">Qty</th><th class="col-price">Price</th><th class="col-amt">Amount</th></tr></thead>' +
    '<tbody>' + rowsHtml + '</tbody><tfoot><tr><td colspan="3">Total Items ' + totalQty + '</td><td class="col-amt">' + fmt2(ticket.subtotal || ticket.grand_total) + '</td></tr></tfoot></table>' +
    '<table class="totals">' +
    (Number(ticket.discount || 0) > 0 ? '<tr class="sub"><td class="lbl">Discount</td><td class="val">-' + fmt2(ticket.discount) + '</td></tr>' : '') +
    (Number(ticket.delivery_charge || 0) > 0 ? '<tr class="sub"><td class="lbl">Delivery</td><td class="val">' + fmt2(ticket.delivery_charge) + '</td></tr>' : '') +
    '<tr class="net"><td class="lbl">Net Total</td><td class="val">Rs. ' + fmt2(ticket.grand_total) + '</td></tr></table>' +
    '<div class="rule"></div><div class="thanks">THANK YOU AND COME AGAIN</div><div class="contact-url">https://agha.pizza</div><div class="contact">WhatsApp: 0313-1030365</div><div class="rule"></div>' +
    '<div class="foot-row"><span>' + escHtml(ticket.created_at) + '</span><span>SiyanTech</span></div>' +
    '<div class="foot-row"><span>Print Count: ' + (ticket.print_count || 1) + '</span><span>+923098386362</span></div></body></html>';
}

let cachedLogoDataUrl = null;
function getLogoDataUrl() {
  if (cachedLogoDataUrl !== null) return cachedLogoDataUrl;
  const logoCandidates = [
    path.join(__dirname, '..', 'dist', 'assets', 'aistudio', 'agha-logo_58c90fc3.webp'),
    path.join(__dirname, 'icon.png')
  ];
  for (const candidate of logoCandidates) {
    try {
      if (fs.existsSync(candidate)) {
        const ext = candidate.endsWith('.png') ? 'png' : 'webp';
        const b64 = fs.readFileSync(candidate).toString('base64');
        cachedLogoDataUrl = 'data:image/' + ext + ';base64,' + b64;
        return cachedLogoDataUrl;
      }
    } catch (_) {}
  }
  cachedLogoDataUrl = '';
  return '';
}

async function printThermalLinesSilent(job) {
  const rawW = Number(bridgeConfig.paperWidthMm || job.paper_width_mm || 80);
  const wMm = rawW <= 60 ? 58 : 80;
  const is58 = wMm === 58;
  const logoDataUrl = getLogoDataUrl();

  let html = '';
  if (job.html && typeof job.html === 'string') {
    html = logoDataUrl
      ? job.html.replace(/__AGHA_LOGO__/g, logoDataUrl)
      : job.html.replace(/<img[^>]*__AGHA_LOGO__[^>]*>/g, '');
  } else if (job.ticket && typeof job.ticket === 'object') {
    html = buildHtmlFromServerTicket(job.ticket, wMm, logoDataUrl);
  } else {
    const showLogo = job.kind !== 'kot' && logoDataUrl;
    const logoTag = showLogo
      ? '<img src="' +
        logoDataUrl +
        '" style="width:' + (is58 ? '48px;height:48px' : '64px;height:64px') + ';object-fit:contain;display:block;margin:0 auto 4px;" />'
      : '';

    const sideMargin = is58 ? 3.5 : 4;
    const printMm = is58 ? 50 : 72;
    const linesHtml = (job.lines || [])
      .map((l) => {
        const text = String(l.text || '');
        const rawSz = Number(l.size || (is58 ? 9.5 : 10.5));
        const sz = is58 ? Math.min(rawSz, 11.5) : text.length > 26 ? Math.min(rawSz, 10.5) : Math.min(rawSz, 13.5);
        const fw = l.bold ? '800' : '600';
        return (
          '<div style="font-size:' +
          sz +
          'px;font-weight:' +
          fw +
          ';line-height:1.28;margin:1px 0;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;">' +
          escHtml(text) +
          '</div>'
        );
      })
      .join('');

    html =
      '<!doctype html><html><head><meta charset="utf-8" /><style>@page{size:' +
      wMm +
      'mm auto;margin:2mm ' + sideMargin + 'mm 4mm ' + sideMargin + 'mm;}*{box-sizing:border-box;-webkit-print-color-adjust:exact;print-color-adjust:exact;}html,body{margin:0 auto;padding:0;width:100%;max-width:' +
      printMm +
      'mm;overflow-x:hidden;font-family:Consolas,"Lucida Console","Courier New",monospace;color:#000;background:#fff;}</style></head><body>' +
      logoTag +
      linesHtml +
      '</body></html>';
  }

  const localRolePrinter =
    job.kind === 'kot' ? bridgeConfig.kitchenPrinterName : bridgeConfig.cashierPrinterName;
  const targetPrinter = await resolvePrinterDeviceName(job.printer_name || localRolePrinter || '');

  const tmpHtmlPath = path.join(
    os.tmpdir(),
    'agha-ticket-' + Date.now() + '-' + Math.random().toString(36).slice(2) + '.html'
  );
  let win = null;

  try {
    fs.writeFileSync(tmpHtmlPath, html, 'utf8');
    win = new BrowserWindow({
      show: false,
      width: is58 ? 220 : 320,
      height: 820,
      backgroundColor: '#ffffff',
      webPreferences: {
        sandbox: false,
        backgroundThrottling: false
      }
    });

    await win.loadFile(tmpHtmlPath);

    // Wait briefly for embedded logo/font decode and layout paint before issuing print()
    try {
      await win.webContents.executeJavaScript(
        'Promise.all([' +
          '(document.fonts && document.fonts.ready) ? document.fonts.ready.catch(function(){}) : Promise.resolve(),' +
          'Promise.all(Array.prototype.slice.call(document.images || []).map(function(img){' +
            'if (img.complete) return Promise.resolve();' +
            'return new Promise(function(r){ img.onload=r; img.onerror=r; setTimeout(r, 1200); });' +
          '}))' +
        ']).then(function(){ return new Promise(function(r){ setTimeout(r, 120); }); });'
      );
    } catch (_) {
      await new Promise((r) => setTimeout(r, 120));
    }

    return await new Promise((resolve) => {
      let settled = false;
      const finish = (ok, err) => {
        if (settled) return;
        settled = true;
        clearTimeout(guard);
        resolve({ ok, error: err || '', printerUsed: targetPrinter });
      };
      const guard = setTimeout(() => {
        finish(false, 'Windows print spooler timed out (18s)');
      }, 18000);

      try {
        win.webContents.print(
          {
            silent: true,
            printBackground: true,
            deviceName: targetPrinter || undefined,
            margins: { marginType: 'none' }
          },
          (success, failureReason) => {
            finish(Boolean(success), failureReason || '');
          }
        );
      } catch (printErr) {
        finish(false, printErr && printErr.message ? printErr.message : 'Print failed');
      }
    });
  } catch (err) {
    return {
      ok: false,
      error: err && err.message ? err.message : 'Failed to render thermal ticket',
      printerUsed: targetPrinter
    };
  } finally {
    if (win && !win.isDestroyed()) {
      try {
        win.destroy();
      } catch (_) {}
    }
    try {
      if (fs.existsSync(tmpHtmlPath)) fs.unlinkSync(tmpHtmlPath);
    } catch (_) {}
  }
}

function buildAuthHeaders(extra) {
  const token = String(bridgeConfig.bridgeToken || '').trim();
  return Object.assign(
    {
      'X-Printer-Token': token,
      Authorization: 'Bearer ' + token
    },
    extra || {}
  );
}

async function sendCompleteAckWithRetry(endpoint, payload) {
  const delays = [0, 700, 1800];
  for (let i = 0; i < delays.length; i++) {
    if (delays[i] > 0) {
      await new Promise((r) => setTimeout(r, delays[i]));
    }
    try {
      const res = await fetch(endpoint, {
        method: 'POST',
        headers: buildAuthHeaders(),
        body: new URLSearchParams(payload),
        signal: AbortSignal.timeout(10000)
      });
      if (res.ok) return true;
    } catch (_) {
      // Retry on transient Wi-Fi drop
    }
  }
  return false;
}

let isPollingQueue = false;
let pollTimer = null;

function scheduleNextPoll(delayOverrideMs) {
  if (pollTimer) clearTimeout(pollTimer);
  const defaultMs = Math.max(2000, (bridgeConfig.pollIntervalSec || 4) * 1000);
  const delayMs = typeof delayOverrideMs === 'number' ? Math.max(150, delayOverrideMs) : defaultMs;
  pollTimer = setTimeout(() => {
    void pollPhpPrinterQueue();
  }, delayMs);
}

async function pollPhpPrinterQueue() {
  if (isPollingQueue) return;
  if (!bridgeConfig.autoPrintEnabled || !bridgeConfig.serverUrl || !bridgeConfig.bridgeToken) {
    pollerStatus.running = false;
    pollerStatus.isPolling = false;
    emitPollerStatus();
    scheduleNextPoll();
    return;
  }

  isPollingQueue = true;
  pollerStatus.running = true;
  pollerStatus.isPolling = true;
  let claimedJob = false;
  const endpoint = bridgeConfig.serverUrl.replace(/\/+$/, '') + '/admin/api/printer-queue.php';

  try {
    const claimBody = new URLSearchParams({ action: 'claim' });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: buildAuthHeaders(),
      body: claimBody,
      signal: AbortSignal.timeout(10000)
    });
    const rawText = await res.text();
    let data = null;
    try {
      data = rawText ? JSON.parse(rawText) : null;
    } catch (_) {
      data = null;
    }

    pollerStatus.lastPollAt = new Date().toISOString();

    if (!res.ok || !data || !data.ok) {
      pollerStatus.lastPollOk = false;
      pollerStatus.lastError = (data && data.error) || ('HTTP ' + res.status + ' from printer-queue.php');
      emitPollerStatus();
      return;
    }

    pollerStatus.lastPollOk = true;
    if (!data.job) {
      pollerStatus.lastError = '';
      emitPollerStatus();
      return;
    }

    claimedJob = true;
    const jobId = Number(data.job.id || 0);
    let parsedJobPayload = data.job.job;
    if (typeof parsedJobPayload === 'string') {
      try {
        parsedJobPayload = JSON.parse(parsedJobPayload);
      } catch (_) {
        parsedJobPayload = {};
      }
    }
    if (!parsedJobPayload || typeof parsedJobPayload !== 'object') {
      parsedJobPayload = {};
    }

    // Persistent disk ledger check: if this exact job ID was ALREADY printed on this PC, ACK immediately without re-printing
    if (printedJobIds.has(jobId)) {
      await sendCompleteAckWithRetry(endpoint, {
        action: 'complete',
        job_id: String(jobId),
        result: 'printed',
        printer_name: data.job.printer_name || '',
        error: ''
      });
      emitPollerStatus({ type: 'job_acked', jobId, ok: true });
      return;
    }

    const roleList =
      data.job.kind === 'kot'
        ? Array.isArray(bridgeConfig.kitchenPrinters) && bridgeConfig.kitchenPrinters.length > 0
          ? bridgeConfig.kitchenPrinters
          : bridgeConfig.kitchenPrinterName
          ? [bridgeConfig.kitchenPrinterName]
          : []
        : Array.isArray(bridgeConfig.receiptPrinters) && bridgeConfig.receiptPrinters.length > 0
        ? bridgeConfig.receiptPrinters
        : bridgeConfig.cashierPrinterName
        ? [bridgeConfig.cashierPrinterName]
        : [];

    const rawTargets = roleList.length > 0 ? roleList : [data.job.printer_name || ''];
    const resolvedTargets = [];
    for (const candidate of rawTargets) {
      const resolved = await resolvePrinterDeviceName(candidate);
      if (!resolvedTargets.includes(resolved)) {
        resolvedTargets.push(resolved);
      }
    }
    if (resolvedTargets.length === 0) {
      resolvedTargets.push('');
    }

    let anyPrinted = false;
    const usedPrinters = [];
    const errors = [];

    for (const printerName of resolvedTargets) {
      const resPrint = await printThermalLinesSilent({
        kind: data.job.kind,
        printer_name: printerName,
        paper_width_mm: bridgeConfig.paperWidthMm || data.job.paper_width_mm,
        lines: parsedJobPayload.lines || data.job.lines || [],
        ticket: parsedJobPayload.ticket || data.job.ticket || null
      });
      if (resPrint.ok) {
        anyPrinted = true;
        if (resPrint.printerUsed) usedPrinters.push(resPrint.printerUsed);
      } else if (resPrint.error) {
        errors.push((printerName || 'Default') + ': ' + resPrint.error);
      }
    }

    if (anyPrinted) {
      recordPrintedJobId(jobId);
      const orderNum =
        (parsedJobPayload.ticket && parsedJobPayload.ticket.order_number) ||
        parsedJobPayload.title ||
        'JOB-' + jobId;
      pollerStatus.lastPrintedOrder = String(orderNum);
      pollerStatus.lastPrintedKind = String(data.job.kind || '').toUpperCase();
      pollerStatus.lastPrintedAt = new Date().toISOString();
      pollerStatus.lastPrinterUsed = usedPrinters.join(', ') || 'Windows Default';
      pollerStatus.printedCount += 1;
      pollerStatus.lastError = '';
    } else {
      pollerStatus.lastError = errors.join(' | ') || 'Windows printer rejected the job.';
    }

    await sendCompleteAckWithRetry(endpoint, {
      action: 'complete',
      job_id: String(jobId),
      result: anyPrinted ? 'printed' : 'failed',
      printer_name: usedPrinters.join(', ') || resolvedTargets.filter(Boolean).join(', ') || '',
      error: anyPrinted ? '' : (errors.join(' | ') || 'Printer rejected the job.')
    });

    emitPollerStatus({
      type: 'job_completed',
      jobId,
      ok: anyPrinted,
      printerUsed: usedPrinters.join(', '),
      error: anyPrinted ? '' : pollerStatus.lastError
    });
  } catch (err) {
    pollerStatus.lastPollAt = new Date().toISOString();
    pollerStatus.lastPollOk = false;
    pollerStatus.lastError = err && err.message ? err.message : 'Auto-print poll failed';
    emitPollerStatus();
  } finally {
    isPollingQueue = false;
    pollerStatus.isPolling = false;
    // Drain queued jobs quickly (300ms) when a job was just processed; otherwise normal poll interval
    scheduleNextPoll(claimedJob ? 300 : undefined);
  }
}

function createWindow() {
  const pngIcon = path.join(__dirname, 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1380,
    height: 880,
    minWidth: 1024,
    minHeight: 680,
    title: 'Agha POS — agha.pizza',
    icon: fs.existsSync(pngIcon) ? pngIcon : undefined,
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false
    }
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

ipcMain.handle('agha:getPrinters', async () => {
  const { active } = await getInstalledPrintersSafe();
  return active.map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: Boolean(p.isDefault),
    status: p.status
  }));
});
ipcMain.handle('agha:printTicket', async (_ev, job) => printThermalLinesSilent(job));
ipcMain.handle('agha:getConfig', () => bridgeConfig);
ipcMain.handle('agha:saveConfig', (_ev, next) => {
  const prevToken = bridgeConfig.bridgeToken;
  const prevAuto = bridgeConfig.autoPrintEnabled;
  saveConfig(next);
  if (bridgeConfig.autoPrintEnabled && bridgeConfig.bridgeToken) {
    if (!prevToken || !prevAuto || !pollTimer) {
      scheduleNextPoll(150);
    } else {
      scheduleNextPoll(250);
    }
  } else {
    pollerStatus.running = false;
    emitPollerStatus();
  }
  return bridgeConfig;
});
ipcMain.handle('agha:getPollerStatus', () => pollerStatus);
ipcMain.handle('agha:triggerPollNow', async () => {
  if (!isPollingQueue) {
    await pollPhpPrinterQueue();
  }
  return { ok: true, status: pollerStatus };
});

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

if (gotSingleInstanceLock) {
  app.whenReady().then(() => {
    createWindow();
    startLocalPrinterServer();
    scheduleNextPoll(500);
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
