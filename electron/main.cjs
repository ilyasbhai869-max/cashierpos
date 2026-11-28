const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('http');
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

function filterActivePrinters(printers) {
  const virtualPattern = /(microsoft print to pdf|microsoft xps|onenote|fax|send to onenote)/i;
  const active = (printers || []).filter((p) => {
    const name = String(p.name || '');
    if (!name || virtualPattern.test(name)) return false;
    // On Windows/CUPS, status 0 = idle/ready; exclude explicit offline/error flags (bit 0x00000080 / 0x00000002 / status === 5)
    if (typeof p.status === 'number' && (p.status === 5 || (p.status & 0x80) !== 0)) return false;
    return true;
  });
  return active.length > 0 ? active : (printers || []).filter((p) => !virtualPattern.test(String(p.name || '')));
}

const configPath = path.join(app.getPath('userData'), 'agha-pos-bridge.json');
try {
  if (fs.existsSync(configPath)) {
    bridgeConfig = { ...bridgeConfig, ...JSON.parse(fs.readFileSync(configPath, 'utf8')) };
  }
} catch (_) {}

function saveConfig(next) {
  bridgeConfig = { ...bridgeConfig, ...next };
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
      const rawPrinters = mainWindow ? await mainWindow.webContents.getPrintersAsync() : [];
      const printers = filterActivePrinters(rawPrinters);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          printers: printers.map((p) => ({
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

async function printThermalLinesSilent(job) {
  const win = new BrowserWindow({
    show: false,
    width: 340,
    height: 760,
    webPreferences: { offscreen: true }
  });

  let logoDataUrl = '';
  const logoCandidates = [
    path.join(__dirname, '..', 'dist', 'assets', 'aistudio', 'agha-logo_58c90fc3.webp'),
    path.join(__dirname, 'icon.png')
  ];
  for (const candidate of logoCandidates) {
    if (fs.existsSync(candidate)) {
      const ext = candidate.endsWith('.png') ? 'png' : 'webp';
      const b64 = fs.readFileSync(candidate).toString('base64');
      logoDataUrl = 'data:image/' + ext + ';base64,' + b64;
      break;
    }
  }

  let html = '';
  if (job.html && typeof job.html === 'string') {
    html = logoDataUrl
      ? job.html.replace(/__AGHA_LOGO__/g, logoDataUrl)
      : job.html.replace(/<img[^>]*__AGHA_LOGO__[^>]*>/g, '');
  } else {
    const showLogo = job.kind !== 'kot' && logoDataUrl;
    const logoTag = showLogo
      ? '<img src="' +
        logoDataUrl +
        '" style="width:78px;height:78px;object-fit:contain;display:block;margin:0 auto 4px;" />'
      : '';

    const wMm = Number(job.paper_width_mm || 80);
    const printMm = wMm >= 78 ? 72 : Math.max(48, wMm - 4);
    const linesHtml = (job.lines || [])
      .map((l) => {
        const text = String(l.text || '');
        const rawSz = Number(l.size || 10.5);
        const sz = text.length > 26 ? Math.min(rawSz, 10.5) : Math.min(rawSz, 13.5);
        const fw = l.bold ? '700' : '400';
        return (
          '<div style="font-size:' +
          sz +
          'px;font-weight:' +
          fw +
          ';line-height:1.28;margin:1px 0;white-space:pre-wrap;word-break:break-word;overflow-wrap:anywhere;">' +
          text.replace(/&/g, '&amp;').replace(/</g, '&lt;') +
          '</div>'
        );
      })
      .join('');

    html =
      '<!doctype html><html><head><meta charset="utf-8" /><style>@page{size:' +
      wMm +
      'mm auto;margin:0;}*{box-sizing:border-box;}html,body{margin:0;padding:2mm 1.5mm 4mm;width:' +
      printMm +
      'mm;max-width:' +
      printMm +
      'mm;overflow-x:hidden;font-family:Consolas,"Courier New",monospace;color:#000;background:#fff;-webkit-font-smoothing:antialiased;}</style></head><body>' +
      logoTag +
      linesHtml +
      '</body></html>';
  }

  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const localRolePrinter =
    job.kind === 'kot' ? bridgeConfig.kitchenPrinterName : bridgeConfig.cashierPrinterName;
  const targetPrinter = job.printer_name || localRolePrinter || '';

  return new Promise((resolve) => {
    win.webContents.print(
      {
        silent: true,
        printBackground: true,
        deviceName: targetPrinter || undefined,
        margins: { marginType: 'none' }
      },
      (success, failureReason) => {
        win.close();
        resolve({ ok: success, error: failureReason || '', printerUsed: targetPrinter });
      }
    );
  });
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
        headers: { 'X-Printer-Token': bridgeConfig.bridgeToken },
        body: new URLSearchParams(payload)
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

function scheduleNextPoll() {
  if (pollTimer) clearTimeout(pollTimer);
  const delayMs = Math.max(2000, (bridgeConfig.pollIntervalSec || 4) * 1000);
  pollTimer = setTimeout(() => {
    void pollPhpPrinterQueue();
  }, delayMs);
}

async function pollPhpPrinterQueue() {
  if (isPollingQueue) return;
  if (!bridgeConfig.autoPrintEnabled || !bridgeConfig.serverUrl || !bridgeConfig.bridgeToken) {
    scheduleNextPoll();
    return;
  }
  isPollingQueue = true;
  const endpoint = bridgeConfig.serverUrl.replace(/\/+$/, '') + '/admin/api/printer-queue.php';
  try {
    const claimBody = new URLSearchParams({ action: 'claim' });
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'X-Printer-Token': bridgeConfig.bridgeToken },
      body: claimBody
    });
    const data = await res.json();
    if (!data.ok || !data.job) return;

    const jobId = Number(data.job.id || 0);

    // Persistent disk ledger check: if this exact job ID was ALREADY printed on this PC (even before a reboot), ACK immediately without re-printing
    if (printedJobIds.has(jobId)) {
      await sendCompleteAckWithRetry(endpoint, {
        action: 'complete',
        job_id: String(jobId),
        result: 'printed',
        printer_name: data.job.printer_name || '',
        error: ''
      });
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

    const targets = roleList.length > 0 ? roleList : [data.job.printer_name || ''];
    let lastResult = { ok: false, error: '', printerUsed: targets[0] || '' };
    for (const printerName of targets) {
      lastResult = await printThermalLinesSilent({
        kind: data.job.kind,
        printer_name: printerName,
        paper_width_mm: data.job.paper_width_mm,
        lines: data.job.job?.lines || []
      });
    }

    // Persist jobId to disk BEFORE acknowledging server so even a crash/network drop right here will never duplicate-print
    if (lastResult.ok) {
      recordPrintedJobId(jobId);
    }

    await sendCompleteAckWithRetry(endpoint, {
      action: 'complete',
      job_id: String(jobId),
      result: lastResult.ok ? 'printed' : 'failed',
      printer_name: targets.filter(Boolean).join(', ') || lastResult.printerUsed || '',
      error: lastResult.error || ''
    });
  } catch (_) {
  } finally {
    isPollingQueue = false;
    scheduleNextPoll();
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
      nodeIntegration: false
    }
  });
  mainWindow.loadFile(path.join(__dirname, '..', 'dist', 'index.html'));
}

ipcMain.handle('agha:getPrinters', async () => {
  if (!mainWindow) return [];
  const raw = await mainWindow.webContents.getPrintersAsync();
  return filterActivePrinters(raw).map((p) => ({
    name: p.name,
    displayName: p.displayName || p.name,
    isDefault: Boolean(p.isDefault),
    status: p.status
  }));
});
ipcMain.handle('agha:printTicket', async (_ev, job) => printThermalLinesSilent(job));
ipcMain.handle('agha:getConfig', () => bridgeConfig);
ipcMain.handle('agha:saveConfig', (_ev, next) => {
  saveConfig(next);
  return bridgeConfig;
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
    scheduleNextPoll();
  });
}

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
