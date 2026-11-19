import JSZip from 'jszip';
import { GeneratedFile, SoftwareConfig } from '../types/software';

function sanitizeSlug(input: string): string {
  const cleaned = input
    .toLowerCase()
    .replace(/[^a-z0-9-_]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return cleaned || 'my-desktop-app';
}

function getAccentHex(accent: SoftwareConfig['accentColor']): { primary: string; hover: string; soft: string } {
  switch (accent) {
    case 'emerald':
      return { primary: '#059669', hover: '#047857', soft: '#ecfdf5' };
    case 'slate':
      return { primary: '#0f172a', hover: '#1e293b', soft: '#f1f5f9' };
    case 'amber':
      return { primary: '#d97706', hover: '#b45309', soft: '#fffbeb' };
    case 'blue':
    default:
      return { primary: '#2563eb', hover: '#1d4ed8', soft: '#eff6ff' };
  }
}

export function generateStandaloneHtml(config: SoftwareConfig, isHta = false): string {
  const accent = getAccentHex(config.accentColor);
  const safeTitle = config.appName.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeDesc = config.description.replace(/</g, '&lt;').replace(/>/g, '&gt;');
  const safeCurrency = config.currencySymbol.replace(/'/g, "\\'");
  const storageKey = `winforge_${sanitizeSlug(config.exeFileName)}_${config.templateId}_v1`;

  const htaHeader = isHta
    ? `  <HTA:APPLICATION
    ID="WinForgeApp"
    APPLICATIONNAME="${safeTitle}"
    BORDER="thin"
    BORDERSTYLE="normal"
    CAPTION="yes"
    MAXIMIZEBUTTON="yes"
    MINIMIZEBUTTON="yes"
    SHOWINTASKBAR="yes"
    SINGLEINSTANCE="yes"
    SYSMENU="yes"
    VERSION="${config.version}"
    WINDOWSTATE="normal"
  />\n`
    : '';

  const templateBody = buildTemplateBody(config.templateId, safeTitle, safeDesc);
  const templateScript = buildTemplateScript(
    config.templateId,
    storageKey,
    safeCurrency,
    config.taxRate,
    config.includeSampleData
  );

  const resizeScript = isHta
    ? `try { window.resizeTo(${config.windowWidth}, ${config.windowHeight}); } catch(e) {}\n`
    : '';

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8" />
  <meta http-equiv="X-UA-Compatible" content="IE=edge" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${safeTitle}</title>
${htaHeader}  <style>
    * { box-sizing: border-box; }
    body {
      margin: 0;
      font-family: "Segoe UI", -apple-system, BlinkMacSystemFont, sans-serif;
      background: #f8fafc;
      color: #0f172a;
      font-size: 14px;
      line-height: 1.5;
    }
    .topbar {
      background: #ffffff;
      border-bottom: 1px solid #e2e8f0;
      padding: 14px 24px;
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .brand { font-size: 16px; font-weight: 700; color: #0f172a; }
    .meta { font-size: 12px; color: #64748b; }
    .container { max-width: 1120px; margin: 0 auto; padding: 24px; }
    .grid-2 { display: table; width: 100%; table-layout: fixed; }
    .col-left { display: table-cell; width: 42%; vertical-align: top; padding-right: 16px; }
    .col-right { display: table-cell; width: 58%; vertical-align: top; padding-left: 16px; }
    .panel {
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
      padding: 20px;
      margin-bottom: 16px;
    }
    .panel-title { font-size: 15px; font-weight: 600; margin: 0 0 14px 0; color: #0f172a; }
    label { display: block; font-size: 12px; font-weight: 600; color: #475569; margin-bottom: 4px; }
    input, select, textarea {
      width: 100%;
      padding: 8px 10px;
      border: 1px solid #cbd5e1;
      border-radius: 6px;
      font-size: 13px;
      font-family: inherit;
      margin-bottom: 12px;
      background: #ffffff;
      color: #0f172a;
    }
    input:focus, select:focus, textarea:focus {
      outline: none;
      border-color: ${accent.primary};
    }
    .btn {
      display: inline-block;
      padding: 8px 14px;
      border-radius: 6px;
      border: 1px solid transparent;
      font-size: 13px;
      font-weight: 600;
      cursor: pointer;
      background: ${accent.primary};
      color: #ffffff;
    }
    .btn:hover { background: ${accent.hover}; }
    .btn-secondary {
      background: #ffffff;
      color: #0f172a;
      border-color: #cbd5e1;
    }
    .btn-secondary:hover { background: #f1f5f9; }
    .btn-danger {
      background: #ffffff;
      color: #dc2626;
      border-color: #fecaca;
      padding: 4px 8px;
      font-size: 12px;
    }
    .btn-sm { padding: 4px 10px; font-size: 12px; }
    table { width: 100%; border-collapse: collapse; font-size: 13px; }
    th {
      text-align: left;
      padding: 8px 10px;
      border-bottom: 1px solid #e2e8f0;
      color: #64748b;
      font-size: 12px;
      font-weight: 600;
    }
    td {
      padding: 9px 10px;
      border-bottom: 1px solid #f1f5f9;
      vertical-align: middle;
    }
    .num { text-align: right; font-family: Consolas, monospace; }
    .summary-row {
      display: flex;
      justify-content: space-between;
      padding: 6px 0;
      font-size: 13px;
    }
    .summary-total {
      border-top: 1px solid #e2e8f0;
      margin-top: 6px;
      padding-top: 10px;
      font-size: 16px;
      font-weight: 700;
    }
    .stat-strip {
      display: table;
      width: 100%;
      margin-bottom: 16px;
      background: #ffffff;
      border: 1px solid #e2e8f0;
      border-radius: 8px;
    }
    .stat-cell {
      display: table-cell;
      padding: 14px 18px;
      border-right: 1px solid #e2e8f0;
    }
    .stat-cell:last-child { border-right: none; }
    .stat-label { font-size: 12px; color: #64748b; }
    .stat-val { font-size: 20px; font-weight: 700; font-family: Consolas, monospace; margin-top: 2px; }
    .status-warn { color: #b45309; font-weight: 600; }
    .status-ok { color: #15803d; font-weight: 600; }
    .row-actions { white-space: nowrap; }
    @media print {
      .no-print { display: none !important; }
      body { background: #ffffff; }
      .panel { border: none; padding: 0; }
    }
  </style>
</head>
<body>
  <div class="topbar no-print">
    <div>
      <div class="brand">${safeTitle}</div>
      <div class="meta">${safeDesc}</div>
    </div>
    <div class="meta">Version ${config.version} · ${config.publisher}</div>
  </div>
  <div class="container">
${templateBody}
  </div>
  <script>
${resizeScript}${templateScript}
  </script>
</body>
</html>`;
}

function buildTemplateBody(templateId: SoftwareConfig['templateId'], title: string, _desc: string): string {
  switch (templateId) {
    case 'pos-billing':
      return `    <div class="stat-strip no-print">
      <div class="stat-cell"><div class="stat-label">Saved Invoices</div><div class="stat-val" id="statCount">0</div></div>
      <div class="stat-cell"><div class="stat-label">Total Revenue</div><div class="stat-val" id="statRevenue">0.00</div></div>
      <div class="stat-cell"><div class="stat-label">Current Items</div><div class="stat-val" id="statDraftItems">0</div></div>
    </div>
    <div class="grid-2">
      <div class="col-left no-print">
        <div class="panel">
          <h2 class="panel-title">New Invoice Item</h2>
          <label for="custName">Customer Name</label>
          <input id="custName" type="text" placeholder="Walk-in Customer" value="Walk-in Customer" />
          <label for="itemName">Product / Service</label>
          <input id="itemName" type="text" placeholder="e.g. Wireless Mouse" />
          <label for="itemQty">Quantity</label>
          <input id="itemQty" type="number" min="1" value="1" />
          <label for="itemPrice">Unit Price</label>
          <input id="itemPrice" type="number" min="0" step="0.01" placeholder="0.00" />
          <button class="btn" onclick="addLineItem()">Add Item</button>
          <button class="btn btn-secondary" onclick="clearDraft()" style="margin-left:6px;">Clear Draft</button>
        </div>
        <div class="panel">
          <h2 class="panel-title">Discount & Tax</h2>
          <label for="discountPct">Discount (%)</label>
          <input id="discountPct" type="number" min="0" max="100" value="0" onchange="renderDraft()" onkeyup="renderDraft()" />
          <label for="taxPct">Tax (%)</label>
          <input id="taxPct" type="number" min="0" max="100" onchange="renderDraft()" onkeyup="renderDraft()" />
        </div>
      </div>
      <div class="col-right">
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 class="panel-title" style="margin:0;">${title} Receipt</h2>
            <div class="no-print">
              <button class="btn btn-secondary btn-sm" onclick="window.print()">Print Receipt</button>
              <button class="btn btn-sm" onclick="saveInvoice()" style="margin-left:6px;">Save Invoice</button>
            </div>
          </div>
          <div id="receiptCustomer" class="meta" style="margin-bottom:10px;">Customer: Walk-in Customer</div>
          <table>
            <thead>
              <tr><th>Item</th><th class="num">Qty</th><th class="num">Price</th><th class="num">Total</th><th class="no-print"></th></tr>
            </thead>
            <tbody id="draftRows"></tbody>
          </table>
          <div style="margin-top:14px;">
            <div class="summary-row"><span>Subtotal</span><span class="num" id="subTotal">0.00</span></div>
            <div class="summary-row"><span>Discount</span><span class="num" id="discAmt">0.00</span></div>
            <div class="summary-row"><span>Tax</span><span class="num" id="taxAmt">0.00</span></div>
            <div class="summary-row summary-total"><span>Net Total</span><span class="num" id="grandTotal">0.00</span></div>
          </div>
        </div>
        <div class="panel no-print">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 class="panel-title" style="margin:0;">Recent Invoices</h2>
            <button class="btn btn-secondary btn-sm" onclick="exportInvoicesCsv()">Export CSV</button>
          </div>
          <table>
            <thead><tr><th>Invoice #</th><th>Customer</th><th class="num">Items</th><th class="num">Total</th><th></th></tr></thead>
            <tbody id="invoiceHistory"></tbody>
          </table>
        </div>
      </div>
    </div>`;

    case 'inventory-manager':
      return `    <div class="stat-strip">
      <div class="stat-cell"><div class="stat-label">Total Products</div><div class="stat-val" id="invSkus">0</div></div>
      <div class="stat-cell"><div class="stat-label">Total Units</div><div class="stat-val" id="invUnits">0</div></div>
      <div class="stat-cell"><div class="stat-label">Low Stock Alerts</div><div class="stat-val" id="invLow">0</div></div>
      <div class="stat-cell"><div class="stat-label">Stock Value</div><div class="stat-val" id="invValue">0.00</div></div>
    </div>
    <div class="grid-2">
      <div class="col-left">
        <div class="panel">
          <h2 class="panel-title">Add Stock Item</h2>
          <label for="skuCode">SKU / Code</label>
          <input id="skuCode" type="text" placeholder="SKU-101" />
          <label for="prodName">Product Name</label>
          <input id="prodName" type="text" placeholder="e.g. USB-C Hub" />
          <label for="prodCat">Category</label>
          <input id="prodCat" type="text" placeholder="Electronics" value="General" />
          <label for="prodQty">Quantity</label>
          <input id="prodQty" type="number" min="0" value="10" />
          <label for="prodMin">Minimum Alert Level</label>
          <input id="prodMin" type="number" min="0" value="5" />
          <label for="prodCost">Unit Cost</label>
          <input id="prodCost" type="number" min="0" step="0.01" value="0" />
          <button class="btn" onclick="addProduct()">Save Product</button>
        </div>
      </div>
      <div class="col-right">
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 class="panel-title" style="margin:0;">Inventory Catalog</h2>
            <div>
              <input id="invSearch" type="text" placeholder="Search SKU or name..." onkeyup="renderInventory()" style="width:180px;display:inline-block;margin:0 8px 0 0;" />
              <button class="btn btn-secondary btn-sm" onclick="exportInventoryCsv()">Export CSV</button>
            </div>
          </div>
          <table>
            <thead>
              <tr><th>SKU</th><th>Product</th><th class="num">Qty</th><th class="num">Cost</th><th>Status</th><th>Adjust</th></tr>
            </thead>
            <tbody id="invRows"></tbody>
          </table>
        </div>
      </div>
    </div>`;

    case 'customer-ledger':
      return `    <div class="stat-strip">
      <div class="stat-cell"><div class="stat-label">Total Entries</div><div class="stat-val" id="ledEntries">0</div></div>
      <div class="stat-cell"><div class="stat-label">Total Debit (Given)</div><div class="stat-val" id="ledDebit">0.00</div></div>
      <div class="stat-cell"><div class="stat-label">Total Credit (Received)</div><div class="stat-val" id="ledCredit">0.00</div></div>
      <div class="stat-cell"><div class="stat-label">Net Receivable</div><div class="stat-val" id="ledNet">0.00</div></div>
    </div>
    <div class="grid-2">
      <div class="col-left">
        <div class="panel">
          <h2 class="panel-title">Record Ledger Transaction</h2>
          <label for="ledCustomer">Customer Name</label>
          <input id="ledCustomer" type="text" placeholder="e.g. Tariq Traders" />
          <label for="ledType">Entry Type</label>
          <select id="ledType">
            <option value="debit">Debit (You Gave / Udhar)</option>
            <option value="credit">Credit (You Got / Payment)</option>
          </select>
          <label for="ledAmount">Amount</label>
          <input id="ledAmount" type="number" min="0" step="0.01" placeholder="0.00" />
          <label for="ledNote">Reference / Note</label>
          <input id="ledNote" type="text" placeholder="Invoice #42 or Cash" />
          <button class="btn" onclick="addLedgerEntry()">Add Entry</button>
        </div>
      </div>
      <div class="col-right">
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <h2 class="panel-title" style="margin:0;">Customer Ledger</h2>
            <div>
              <input id="ledSearch" type="text" placeholder="Filter customer..." onkeyup="renderLedger()" style="width:170px;display:inline-block;margin:0 8px 0 0;" />
              <button class="btn btn-secondary btn-sm" onclick="exportLedgerCsv()">Export CSV</button>
            </div>
          </div>
          <table>
            <thead><tr><th>Date</th><th>Customer</th><th>Type</th><th>Note</th><th class="num">Amount</th><th></th></tr></thead>
            <tbody id="ledRows"></tbody>
          </table>
        </div>
      </div>
    </div>`;

    case 'utility-suite':
    default:
      return `    <div class="grid-2">
      <div class="col-left">
        <div class="panel">
          <h2 class="panel-title">Profit & Margin Calculator</h2>
          <label for="calcCost">Purchase Cost</label>
          <input id="calcCost" type="number" min="0" step="0.01" value="1000" onkeyup="calcMargin()" onchange="calcMargin()" />
          <label for="calcSell">Selling Price</label>
          <input id="calcSell" type="number" min="0" step="0.01" value="1350" onkeyup="calcMargin()" onchange="calcMargin()" />
          <div class="summary-row"><span>Net Profit</span><span class="num" id="resProfit">350.00</span></div>
          <div class="summary-row"><span>Profit Margin</span><span class="num" id="resMargin">25.93%</span></div>
          <div class="summary-row"><span>Markup</span><span class="num" id="resMarkup">35.00%</span></div>
        </div>
        <div class="panel">
          <h2 class="panel-title">Reverse Tax Calculator</h2>
          <label for="taxGross">Tax-Inclusive Amount</label>
          <input id="taxGross" type="number" min="0" step="0.01" value="1050" onkeyup="calcTax()" onchange="calcTax()" />
          <label for="taxRateIn">Tax Rate (%)</label>
          <input id="taxRateIn" type="number" min="0" step="0.1" value="5" onkeyup="calcTax()" onchange="calcTax()" />
          <div class="summary-row"><span>Base Amount</span><span class="num" id="resBase">1000.00</span></div>
          <div class="summary-row"><span>Tax Component</span><span class="num" id="resTaxAmt">50.00</span></div>
        </div>
      </div>
      <div class="col-right">
        <div class="panel">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <h2 class="panel-title" style="margin:0;">Persistent Desktop Notes</h2>
            <button class="btn btn-sm" onclick="saveNote()">Save Note</button>
          </div>
          <input id="noteTitle" type="text" placeholder="Note heading..." />
          <textarea id="noteBody" rows="4" placeholder="Write reminder, supplier phone, or daily checklist..."></textarea>
          <table>
            <thead><tr><th>Date</th><th>Title</th><th>Details</th><th></th></tr></thead>
            <tbody id="noteRows"></tbody>
          </table>
        </div>
      </div>
    </div>`;
  }
}

function buildTemplateScript(
  templateId: SoftwareConfig['templateId'],
  storageKey: string,
  currency: string,
  taxRate: number,
  includeSampleData: boolean
): string {
  const storageHelpers = `
    var CUR = '${currency}';
    var KEY = '${storageKey}';
    function readStore(fallback) {
      try {
        var raw = localStorage.getItem(KEY);
        return raw ? JSON.parse(raw) : fallback;
      } catch (e) { return fallback; }
    }
    function writeStore(data) {
      try { localStorage.setItem(KEY, JSON.stringify(data)); } catch (e) {}
    }
    function fmt(n) { return CUR + ' ' + Number(n || 0).toFixed(2); }
    function esc(s) {
      return String(s || '').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
    }
    function downloadCsv(filename, rows) {
      var csv = rows.map(function(r) {
        return r.map(function(c) { return '"' + String(c).replace(/"/g,'""') + '"'; }).join(',');
      }).join('\\n');
      var blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
      var url = URL.createObjectURL(blob);
      var a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    }
  `;

  switch (templateId) {
    case 'pos-billing':
      return `${storageHelpers}
    var defaultState = ${
      includeSampleData
        ? `{
      draft: [
        { name: 'USB-C Mechanical Keyboard', qty: 1, price: 4200 },
        { name: 'Wireless Optical Mouse', qty: 2, price: 1150 }
      ],
      history: [
        { id: 'INV-1001', customer: 'Al-Noor Electronics', items: 3, total: 6825, date: '2026-11-17' }
      ]
    }`
        : `{ draft: [], history: [] }`
    };
    var state = readStore(defaultState);
    document.getElementById('taxPct').value = ${taxRate};
    function addLineItem() {
      var name = document.getElementById('itemName').value.trim();
      var qty = parseFloat(document.getElementById('itemQty').value) || 1;
      var price = parseFloat(document.getElementById('itemPrice').value) || 0;
      if (!name) return;
      state.draft.push({ name: name, qty: qty, price: price });
      document.getElementById('itemName').value = '';
      document.getElementById('itemPrice').value = '';
      writeStore(state);
      renderDraft();
    }
    function removeDraftItem(idx) {
      state.draft.splice(idx, 1);
      writeStore(state);
      renderDraft();
    }
    function clearDraft() {
      state.draft = [];
      writeStore(state);
      renderDraft();
    }
    function saveInvoice() {
      if (!state.draft.length) return;
      var sub = 0;
      for (var i = 0; i < state.draft.length; i++) sub += state.draft[i].qty * state.draft[i].price;
      var discPct = parseFloat(document.getElementById('discountPct').value) || 0;
      var tPct = parseFloat(document.getElementById('taxPct').value) || 0;
      var afterDisc = sub - (sub * discPct / 100);
      var total = afterDisc + (afterDisc * tPct / 100);
      var cust = document.getElementById('custName').value.trim() || 'Walk-in Customer';
      var nextNum = 1001 + state.history.length;
      state.history.unshift({
        id: 'INV-' + nextNum,
        customer: cust,
        items: state.draft.length,
        total: total,
        date: new Date().toISOString().slice(0, 10)
      });
      state.draft = [];
      writeStore(state);
      renderDraft();
      renderHistory();
    }
    function deleteInvoice(idx) {
      state.history.splice(idx, 1);
      writeStore(state);
      renderHistory();
    }
    function renderDraft() {
      var cust = document.getElementById('custName').value.trim() || 'Walk-in Customer';
      document.getElementById('receiptCustomer').innerText = 'Customer: ' + cust;
      var tbody = document.getElementById('draftRows');
      var html = '';
      var sub = 0;
      for (var i = 0; i < state.draft.length; i++) {
        var row = state.draft[i];
        var lineTotal = row.qty * row.price;
        sub += lineTotal;
        html += '<tr><td>' + esc(row.name) + '</td><td class="num">' + row.qty + '</td><td class="num">' + fmt(row.price) + '</td><td class="num">' + fmt(lineTotal) + '</td><td class="no-print row-actions"><button class="btn btn-danger" onclick="removeDraftItem(' + i + ')">Remove</button></td></tr>';
      }
      if (!state.draft.length) html = '<tr><td colspan="5" class="meta">No items added yet.</td></tr>';
      tbody.innerHTML = html;
      var discPct = parseFloat(document.getElementById('discountPct').value) || 0;
      var tPct = parseFloat(document.getElementById('taxPct').value) || 0;
      var discAmt = sub * discPct / 100;
      var taxAmt = (sub - discAmt) * tPct / 100;
      var grand = sub - discAmt + taxAmt;
      document.getElementById('subTotal').innerText = fmt(sub);
      document.getElementById('discAmt').innerText = '-' + fmt(discAmt);
      document.getElementById('taxAmt').innerText = fmt(taxAmt);
      document.getElementById('grandTotal').innerText = fmt(grand);
      document.getElementById('statDraftItems').innerText = state.draft.length;
    }
    function renderHistory() {
      var tbody = document.getElementById('invoiceHistory');
      var html = '';
      var rev = 0;
      for (var i = 0; i < state.history.length; i++) {
        var h = state.history[i];
        rev += h.total;
        html += '<tr><td>' + esc(h.id) + '</td><td>' + esc(h.customer) + '</td><td class="num">' + h.items + '</td><td class="num">' + fmt(h.total) + '</td><td class="row-actions"><button class="btn btn-danger" onclick="deleteInvoice(' + i + ')">Delete</button></td></tr>';
      }
      if (!state.history.length) html = '<tr><td colspan="5" class="meta">No saved invoices yet.</td></tr>';
      tbody.innerHTML = html;
      document.getElementById('statCount').innerText = state.history.length;
      document.getElementById('statRevenue').innerText = fmt(rev);
    }
    function exportInvoicesCsv() {
      var rows = [['Invoice ID', 'Date', 'Customer', 'Items', 'Total']];
      for (var i = 0; i < state.history.length; i++) {
        var h = state.history[i];
        rows.push([h.id, h.date, h.customer, h.items, h.total.toFixed(2)]);
      }
      downloadCsv('invoices.csv', rows);
    }
    renderDraft();
    renderHistory();`;

    case 'inventory-manager':
      return `${storageHelpers}
    var defaultInv = ${
      includeSampleData
        ? `[
      { sku: 'SKU-101', name: 'Thermal Receipt Paper (80mm)', cat: 'Supplies', qty: 42, min: 10, cost: 180 },
      { sku: 'SKU-102', name: 'Barcode Scanner USB', cat: 'Hardware', qty: 3, min: 5, cost: 4500 },
      { sku: 'SKU-103', name: 'POS Cash Drawer Steel', cat: 'Hardware', qty: 7, min: 3, cost: 8200 }
    ]`
        : `[]`
    };
    var items = readStore(defaultInv);
    function addProduct() {
      var sku = document.getElementById('skuCode').value.trim() || ('SKU-' + (101 + items.length));
      var name = document.getElementById('prodName').value.trim();
      if (!name) return;
      items.unshift({
        sku: sku,
        name: name,
        cat: document.getElementById('prodCat').value.trim() || 'General',
        qty: parseInt(document.getElementById('prodQty').value, 10) || 0,
        min: parseInt(document.getElementById('prodMin').value, 10) || 5,
        cost: parseFloat(document.getElementById('prodCost').value) || 0
      });
      document.getElementById('skuCode').value = '';
      document.getElementById('prodName').value = '';
      writeStore(items);
      renderInventory();
    }
    function adjustQty(idx, delta) {
      items[idx].qty = Math.max(0, items[idx].qty + delta);
      writeStore(items);
      renderInventory();
    }
    function removeItem(idx) {
      items.splice(idx, 1);
      writeStore(items);
      renderInventory();
    }
    function renderInventory() {
      var q = (document.getElementById('invSearch').value || '').toLowerCase();
      var tbody = document.getElementById('invRows');
      var html = '';
      var totalUnits = 0, lowCount = 0, totalVal = 0;
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        totalUnits += it.qty;
        totalVal += it.qty * it.cost;
        var isLow = it.qty <= it.min;
        if (isLow) lowCount++;
        if (q && it.name.toLowerCase().indexOf(q) === -1 && it.sku.toLowerCase().indexOf(q) === -1) continue;
        html += '<tr><td>' + esc(it.sku) + '</td><td>' + esc(it.name) + ' <span class="meta">· ' + esc(it.cat) + '</span></td><td class="num">' + it.qty + '</td><td class="num">' + fmt(it.cost) + '</td><td>' + (isLow ? '<span class="status-warn">Low Stock</span>' : '<span class="status-ok">In Stock</span>') + '</td><td class="row-actions"><button class="btn btn-secondary btn-sm" onclick="adjustQty(' + i + ', -1)">-</button> <button class="btn btn-secondary btn-sm" onclick="adjustQty(' + i + ', 1)">+</button> <button class="btn btn-danger" onclick="removeItem(' + i + ')">Del</button></td></tr>';
      }
      if (!html) html = '<tr><td colspan="6" class="meta">No matching products.</td></tr>';
      tbody.innerHTML = html;
      document.getElementById('invSkus').innerText = items.length;
      document.getElementById('invUnits').innerText = totalUnits;
      document.getElementById('invLow').innerText = lowCount;
      document.getElementById('invValue').innerText = fmt(totalVal);
    }
    function exportInventoryCsv() {
      var rows = [['SKU', 'Name', 'Category', 'Quantity', 'Min Alert', 'Unit Cost']];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        rows.push([it.sku, it.name, it.cat, it.qty, it.min, it.cost]);
      }
      downloadCsv('inventory.csv', rows);
    }
    renderInventory();`;

    case 'customer-ledger':
      return `${storageHelpers}
    var defaultLed = ${
      includeSampleData
        ? `[
      { date: '2026-11-15', customer: 'Tariq Traders', type: 'debit', note: 'Invoice #301 Hardware', amount: 15000 },
      { date: '2026-11-16', customer: 'Tariq Traders', type: 'credit', note: 'Bank Transfer Received', amount: 6500 },
      { date: '2026-11-17', customer: 'Madina General Store', type: 'debit', note: 'Monthly Supply', amount: 8400 }
    ]`
        : `[]`
    };
    var entries = readStore(defaultLed);
    function addLedgerEntry() {
      var cust = document.getElementById('ledCustomer').value.trim();
      var amt = parseFloat(document.getElementById('ledAmount').value) || 0;
      if (!cust || amt <= 0) return;
      entries.unshift({
        date: new Date().toISOString().slice(0, 10),
        customer: cust,
        type: document.getElementById('ledType').value,
        note: document.getElementById('ledNote').value.trim() || '-',
        amount: amt
      });
      document.getElementById('ledAmount').value = '';
      document.getElementById('ledNote').value = '';
      writeStore(entries);
      renderLedger();
    }
    function removeEntry(idx) {
      entries.splice(idx, 1);
      writeStore(entries);
      renderLedger();
    }
    function renderLedger() {
      var q = (document.getElementById('ledSearch').value || '').toLowerCase();
      var tbody = document.getElementById('ledRows');
      var html = '';
      var debit = 0, credit = 0;
      for (var i = 0; i < entries.length; i++) {
        var en = entries[i];
        if (en.type === 'debit') debit += en.amount; else credit += en.amount;
        if (q && en.customer.toLowerCase().indexOf(q) === -1) continue;
        html += '<tr><td>' + esc(en.date) + '</td><td>' + esc(en.customer) + '</td><td>' + (en.type === 'debit' ? '<span class="status-warn">Debit (Given)</span>' : '<span class="status-ok">Credit (Got)</span>') + '</td><td>' + esc(en.note) + '</td><td class="num">' + fmt(en.amount) + '</td><td class="row-actions"><button class="btn btn-danger" onclick="removeEntry(' + i + ')">Del</button></td></tr>';
      }
      if (!html) html = '<tr><td colspan="6" class="meta">No ledger entries found.</td></tr>';
      tbody.innerHTML = html;
      document.getElementById('ledEntries').innerText = entries.length;
      document.getElementById('ledDebit').innerText = fmt(debit);
      document.getElementById('ledCredit').innerText = fmt(credit);
      document.getElementById('ledNet').innerText = fmt(debit - credit);
    }
    function exportLedgerCsv() {
      var rows = [['Date', 'Customer', 'Type', 'Note', 'Amount']];
      for (var i = 0; i < entries.length; i++) {
        var en = entries[i];
        rows.push([en.date, en.customer, en.type, en.note, en.amount]);
      }
      downloadCsv('customer-ledger.csv', rows);
    }
    renderLedger();`;

    case 'utility-suite':
    default:
      return `${storageHelpers}
    var defaultNotes = ${
      includeSampleData
        ? `[
      { date: '2026-11-17', title: 'Supplier Follow-up', body: 'Confirm wholesale pricing on 100 units before Friday.' }
    ]`
        : `[]`
    };
    var notes = readStore(defaultNotes);
    document.getElementById('taxRateIn').value = ${taxRate};
    function calcMargin() {
      var cost = parseFloat(document.getElementById('calcCost').value) || 0;
      var sell = parseFloat(document.getElementById('calcSell').value) || 0;
      var profit = sell - cost;
      var margin = sell > 0 ? (profit / sell) * 100 : 0;
      var markup = cost > 0 ? (profit / cost) * 100 : 0;
      document.getElementById('resProfit').innerText = fmt(profit);
      document.getElementById('resMargin').innerText = margin.toFixed(2) + '%';
      document.getElementById('resMarkup').innerText = markup.toFixed(2) + '%';
    }
    function calcTax() {
      var gross = parseFloat(document.getElementById('taxGross').value) || 0;
      var rate = parseFloat(document.getElementById('taxRateIn').value) || 0;
      var base = gross / (1 + rate / 100);
      var tax = gross - base;
      document.getElementById('resBase').innerText = fmt(base);
      document.getElementById('resTaxAmt').innerText = fmt(tax);
    }
    function saveNote() {
      var title = document.getElementById('noteTitle').value.trim();
      var body = document.getElementById('noteBody').value.trim();
      if (!title && !body) return;
      notes.unshift({ date: new Date().toISOString().slice(0, 10), title: title || 'Quick Note', body: body });
      document.getElementById('noteTitle').value = '';
      document.getElementById('noteBody').value = '';
      writeStore(notes);
      renderNotes();
    }
    function deleteNote(idx) {
      notes.splice(idx, 1);
      writeStore(notes);
      renderNotes();
    }
    function renderNotes() {
      var tbody = document.getElementById('noteRows');
      var html = '';
      for (var i = 0; i < notes.length; i++) {
        var n = notes[i];
        html += '<tr><td>' + esc(n.date) + '</td><td><strong>' + esc(n.title) + '</strong></td><td>' + esc(n.body) + '</td><td class="row-actions"><button class="btn btn-danger" onclick="deleteNote(' + i + ')">Del</button></td></tr>';
      }
      if (!html) html = '<tr><td colspan="4" class="meta">No notes saved yet.</td></tr>';
      tbody.innerHTML = html;
    }
    calcMargin();
    calcTax();
    renderNotes();`;
  }
}

export function generateElectronFiles(config: SoftwareConfig): GeneratedFile[] {
  const slug = sanitizeSlug(config.exeFileName);
  const accent = getAccentHex(config.accentColor);

  const packageJson = JSON.stringify(
    {
      name: slug,
      version: config.version,
      description: config.description,
      main: 'main.js',
      author: config.publisher,
      scripts: {
        start: 'electron .',
        'build:exe': 'electron-builder --win nsis portable',
      },
      build: {
        appId: `com.winforge.${slug.replace(/-/g, '')}`,
        productName: config.appName,
        directories: {
          output: 'dist',
        },
        files: ['main.js', 'preload.js', 'app/**/*', 'assets/**/*'],
        win: {
          target: [
            { target: 'nsis', arch: ['x64'] },
            { target: 'portable', arch: ['x64'] },
          ],
          artifactName: `${slug}-\${version}-\${arch}.\${ext}`,
        },
        nsis: {
          oneClick: false,
          allowToChangeInstallationDirectory: true,
        },
      },
      devDependencies: {
        electron: '^33.2.0',
        'electron-builder': '^25.1.8',
      },
    },
    null,
    2
  );

  const mainJs = `const { app, BrowserWindow, Menu } = require('electron');
const path = require('path');

function createMainWindow() {
  const win = new BrowserWindow({
    width: ${config.windowWidth},
    height: ${config.windowHeight},
    minWidth: 860,
    minHeight: 580,
    resizable: ${config.resizable},
    title: ${JSON.stringify(config.appName)},
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  win.loadFile(path.join(__dirname, 'app', 'index.html'));
}

app.whenReady().then(() => {
  Menu.setApplicationMenu(null);
  createMainWindow();

  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) {
      createMainWindow();
    }
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
`;

  const preloadJs = `const { contextBridge } = require('electron');

contextBridge.exposeInMainWorld('desktopMeta', {
  appName: ${JSON.stringify(config.appName)},
  version: ${JSON.stringify(config.version)},
  platform: process.platform
});
`;

  const iconSvg = `<svg xmlns="http://www.w3.org/2000/svg" width="256" height="256" viewBox="0 0 256 256">
  <rect width="256" height="256" rx="44" fill="${accent.primary}"/>
  <rect x="44" y="56" width="168" height="144" rx="16" fill="#ffffff"/>
  <rect x="44" y="56" width="168" height="34" rx="16" fill="#0f172a"/>
  <circle cx="72" cy="73" r="6" fill="#ffffff"/>
  <circle cx="94" cy="73" r="6" fill="#94a3b8"/>
  <rect x="68" y="114" width="120" height="14" rx="7" fill="${accent.primary}"/>
  <rect x="68" y="142" width="84" height="12" rx="6" fill="#cbd5e1"/>
  <rect x="68" y="166" width="60" height="12" rx="6" fill="#e2e8f0"/>
</svg>`;

  const buildBat = `@echo off
title Build ${config.appName} (.exe)
echo ==================================================
echo   Building ${config.appName} Windows EXE
echo ==================================================
echo.
where node >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Node.js is not installed on this PC.
  echo Please install Node.js LTS from https://nodejs.org and run this file again.
  pause
  exit /b 1
)
echo [1/2] Installing Electron and Builder dependencies...
call npm install
if %errorlevel% neq 0 (
  echo [ERROR] npm install failed.
  pause
  exit /b 1
)
echo.
echo [2/2] Packaging Windows Installer (.exe) and Portable (.exe)...
call npm run build:exe
if %errorlevel% neq 0 (
  echo [ERROR] Build failed.
  pause
  exit /b 1
)
echo.
echo ==================================================
echo   DONE! Check the "dist" folder for your .exe files.
echo ==================================================
explorer dist
pause
`;

  const readmeTxt = `${config.appName} — Windows .EXE Build Guide
==================================================

How to compile your .exe on Windows 10 / 11:
1. Extract this ZIP folder anywhere on your Windows PC.
2. Make sure Node.js (https://nodejs.org) is installed once on your PC.
3. Double-click "build-exe.bat".
4. Wait 1–2 minutes. Once finished, the "dist" folder will open automatically containing:
   - ${slug}-${config.version}-x64.exe (Windows Installer / Portable EXE)
   - win-unpacked\\${config.appName}.exe (Unpacked desktop executable)

Roman Urdu / Hindi Guide:
1. Is ZIP folder ko apne Windows PC par extract karein.
2. Agar Node.js install nahi hai to nodejs.org se LTS version install kar lein.
3. "build-exe.bat" par double-click karein.
4. Thodi der mein "dist" folder mein aapka real .exe software ready ho jayega.
`;

  return [
    {
      path: 'package.json',
      language: 'json',
      content: packageJson,
      purpose: 'Electron & electron-builder configuration for Windows x64 NSIS and Portable .exe targets.',
    },
    {
      path: 'main.js',
      language: 'javascript',
      content: mainJs,
      purpose: 'Main Electron desktop window process with offline file loading and window sizing.',
    },
    {
      path: 'preload.js',
      language: 'javascript',
      content: preloadJs,
      purpose: 'Secure Electron preload bridge exposing app metadata.',
    },
    {
      path: 'app/index.html',
      language: 'html',
      content: generateStandaloneHtml(config, false),
      purpose: 'Complete offline desktop application UI and localStorage persistence engine.',
    },
    {
      path: 'assets/icon.svg',
      language: 'html',
      content: iconSvg,
      purpose: 'Vector application icon template.',
    },
    {
      path: 'build-exe.bat',
      language: 'batch',
      content: buildBat,
      purpose: 'One-click Windows batch script to install Electron and build the .exe files.',
    },
    {
      path: 'README-BUILD-EXE.txt',
      language: 'text',
      content: readmeTxt,
      purpose: 'Step-by-step instructions in English and Roman Urdu.',
    },
  ];
}

export function generatePythonFiles(config: SoftwareConfig): GeneratedFile[] {
  const slug = sanitizeSlug(config.exeFileName);
  const pyCode = `import json
import os
import tkinter as tk
from tkinter import ttk, messagebox

APP_TITLE = ${JSON.stringify(config.appName)}
CURRENCY = ${JSON.stringify(config.currencySymbol)}
DATA_FILE = os.path.join(os.path.expanduser("~"), ".${slug.replace(/-/g, '_')}_data.json")


class DesktopApp(tk.Tk):
    def __init__(self):
        super().__init__()
        self.title(APP_TITLE)
        self.geometry("${config.windowWidth}x${config.windowHeight}")
        self.configure(bg="#f8fafc")
        self.records = self.load_records()
        self.build_ui()
        self.refresh_table()

    def load_records(self):
        if os.path.exists(DATA_FILE):
            try:
                with open(DATA_FILE, "r", encoding="utf-8") as f:
                    return json.load(f)
            except Exception:
                return []
        return []

    def save_records(self):
        with open(DATA_FILE, "w", encoding="utf-8") as f:
            json.dump(self.records, f, indent=2)

    def build_ui(self):
        header = tk.Frame(self, bg="#ffffff", height=56, bd=1, relief="solid")
        header.pack(fill="x", side="top")
        tk.Label(
            header, text=APP_TITLE, font=("Segoe UI", 14, "bold"), bg="#ffffff", fg="#0f172a"
        ).pack(side="left", padx=20, pady=12)

        body = tk.Frame(self, bg="#f8fafc")
        body.pack(fill="both", expand=True, padx=20, pady=20)

        form = tk.LabelFrame(body, text="New Entry", bg="#ffffff", fg="#0f172a", padx=14, pady=14)
        form.pack(side="left", fill="y", padx=(0, 16))

        tk.Label(form, text="Title / Customer / Item", bg="#ffffff").pack(anchor="w")
        self.entry_name = tk.Entry(form, width=28)
        self.entry_name.pack(pady=(2, 10))

        tk.Label(form, text="Quantity", bg="#ffffff").pack(anchor="w")
        self.entry_qty = tk.Entry(form, width=28)
        self.entry_qty.insert(0, "1")
        self.entry_qty.pack(pady=(2, 10))

        tk.Label(form, text=f"Amount ({CURRENCY})", bg="#ffffff").pack(anchor="w")
        self.entry_amount = tk.Entry(form, width=28)
        self.entry_amount.pack(pady=(2, 14))

        tk.Button(
            form, text="Add Record", command=self.add_record, bg="#2563eb", fg="#ffffff", padx=14, pady=6
        ).pack(fill="x", pady=(0, 8))
        tk.Button(
            form, text="Delete Selected", command=self.delete_selected, bg="#ffffff", fg="#dc2626", padx=14, pady=6
        ).pack(fill="x")

        table_wrap = tk.Frame(body, bg="#ffffff")
        table_wrap.pack(side="right", fill="both", expand=True)

        cols = ("name", "qty", "amount", "total")
        self.tree = ttk.Treeview(table_wrap, columns=cols, show="headings")
        self.tree.heading("name", text="Description")
        self.tree.heading("qty", text="Qty")
        self.tree.heading("amount", text="Unit Amount")
        self.tree.heading("total", text="Total")
        self.tree.pack(fill="both", expand=True)

        self.total_var = tk.StringVar(value=f"Grand Total: {CURRENCY} 0.00")
        tk.Label(
            table_wrap, textvariable=self.total_var, font=("Segoe UI", 12, "bold"), bg="#ffffff", fg="#0f172a"
        ).pack(anchor="e", padx=12, pady=10)

    def add_record(self):
        name = self.entry_name.get().strip()
        if not name:
            messagebox.showwarning("Missing Field", "Please enter a description.")
            return
        try:
            qty = float(self.entry_qty.get() or 1)
            amt = float(self.entry_amount.get() or 0)
        except ValueError:
            messagebox.showerror("Invalid Number", "Quantity and Amount must be numeric.")
            return
        self.records.append({"name": name, "qty": qty, "amount": amt, "total": qty * amt})
        self.save_records()
        self.entry_name.delete(0, tk.END)
        self.entry_amount.delete(0, tk.END)
        self.refresh_table()

    def delete_selected(self):
        sel = self.tree.selection()
        if not sel:
            return
        idx = self.tree.index(sel[0])
        self.records.pop(idx)
        self.save_records()
        self.refresh_table()

    def refresh_table(self):
        for row in self.tree.get_children():
            self.tree.delete(row)
        grand = 0.0
        for rec in self.records:
            grand += rec["total"]
            self.tree.insert(
                "",
                "end",
                values=(
                    rec["name"],
                    f"{rec['qty']:g}",
                    f"{CURRENCY} {rec['amount']:.2f}",
                    f"{CURRENCY} {rec['total']:.2f}",
                ),
            )
        self.total_var.set(f"Grand Total: {CURRENCY} {grand:.2f}")


if __name__ == "__main__":
    app = DesktopApp()
    app.mainloop()
`;

  const pyBat = `@echo off
title Build ${config.appName} Lightweight Python EXE
echo Checking Python...
where python >nul 2>nul
if %errorlevel% neq 0 (
  echo [ERROR] Python is not installed. Download from https://python.org
  pause
  exit /b 1
)
echo Installing PyInstaller...
pip install pyinstaller
echo Compiling standalone single-file .exe...
pyinstaller --noconfirm --onefile --windowed --name "${slug}" app.py
echo Done! Check the "dist" folder for ${slug}.exe
explorer dist
pause
`;

  return [
    {
      path: 'app.py',
      language: 'python',
      content: pyCode,
      purpose: 'Lightweight native Tkinter Windows desktop app with local JSON storage (~12 MB when compiled).',
    },
    {
      path: 'build_pyinstaller.bat',
      language: 'batch',
      content: pyBat,
      purpose: 'One-click Windows batch script to build a standalone single-file .exe using PyInstaller.',
    },
  ];
}

export async function downloadElectronZip(config: SoftwareConfig): Promise<void> {
  const zip = new JSZip();
  const files = generateElectronFiles(config);
  files.forEach((f) => {
    zip.file(f.path, f.content);
  });
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(`${sanitizeSlug(config.exeFileName)}-electron-exe-project.zip`, blob);
}

export async function downloadPythonZip(config: SoftwareConfig): Promise<void> {
  const zip = new JSZip();
  const files = generatePythonFiles(config);
  files.forEach((f) => {
    zip.file(f.path, f.content);
  });
  const blob = await zip.generateAsync({ type: 'blob' });
  triggerDownload(`${sanitizeSlug(config.exeFileName)}-python-pyinstaller.zip`, blob);
}

export function downloadInstantHta(config: SoftwareConfig): void {
  const hta = generateStandaloneHtml(config, true);
  const blob = new Blob([hta], { type: 'application/hta;charset=utf-8' });
  triggerDownload(`${sanitizeSlug(config.exeFileName)}.hta`, blob);
}

function triggerDownload(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
