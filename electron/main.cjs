const { app, BrowserWindow, ipcMain } = require('electron');
const http = require('http');
const path = require('path');
const fs = require('fs');

let mainWindow = null;
let bridgeConfig = {
  serverUrl: 'https://agha.pizza',
  bridgeToken: '',
  kitchenPrinterName: '',
  cashierPrinterName: '',
  paperWidthMm: 80,
  pollIntervalSec: 2,
  autoPrintEnabled: true
};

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
      const printers = mainWindow ? await mainWindow.webContents.getPrintersAsync() : [];
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(
        JSON.stringify({
          ok: true,
          printers: printers.map((p) => ({ name: p.name, isDefault: p.isDefault }))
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
    height: 700,
    webPreferences: { offscreen: true }
  });

  const logoCandidates = [
    path.join(__dirname, '..', 'dist', 'assets', 'aistudio', 'agha-logo_58c90fc3.webp'),
    path.join(__dirname, 'icon.png')
  ];
  let logoTag = '';
  for (const candidate of logoCandidates) {
    if (fs.existsSync(candidate)) {
      const ext = candidate.endsWith('.png') ? 'png' : 'webp';
      const b64 = fs.readFileSync(candidate).toString('base64');
      logoTag =
        '<img src="data:image/' +
        ext +
        ';base64,' +
        b64 +
        '" style="width:76px;height:76px;object-fit:contain;display:block;margin:0 auto 6px;" />';
      break;
    }
  }

  const linesHtml = (job.lines || [])
    .map((l) => {
      const sz = l.size || 11;
      const fw = l.bold ? '700' : '400';
      return (
        '<div style="font-size:' +
        sz +
        'px;font-weight:' +
        fw +
        ';margin:2px 0;white-space:pre-wrap;">' +
        String(l.text || '').replace(/</g, '&lt;') +
        '</div>'
      );
    })
    .join('');

  const html =
    '<!doctype html><html><body style="margin:0;padding:4mm;width:' +
    (job.paper_width_mm || 80) +
    'mm;font-family:Consolas,monospace;color:#000;background:#fff;">' +
    logoTag +
    linesHtml +
    '</body></html>';

  await win.loadURL('data:text/html;charset=utf-8,' + encodeURIComponent(html));
  const targetPrinter =
    job.printer_name ||
    (job.kind === 'kot' ? bridgeConfig.kitchenPrinterName : bridgeConfig.cashierPrinterName) ||
    '';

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
        resolve({ ok: success, error: failureReason || '' });
      }
    );
  });
}

async function pollPhpPrinterQueue() {
  if (!bridgeConfig.autoPrintEnabled || !bridgeConfig.serverUrl || !bridgeConfig.bridgeToken) return;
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

    const result = await printThermalLinesSilent({
      kind: data.job.kind,
      printer_name: data.job.printer_name,
      paper_width_mm: data.job.paper_width_mm,
      lines: data.job.job?.lines || []
    });

    const completeBody = new URLSearchParams({
      action: 'complete',
      job_id: String(data.job.id),
      result: result.ok ? 'printed' : 'failed',
      printer_name: data.job.printer_name || bridgeConfig.cashierPrinterName || '',
      error: result.error || ''
    });
    await fetch(endpoint, {
      method: 'POST',
      headers: { 'X-Printer-Token': bridgeConfig.bridgeToken },
      body: completeBody
    });
  } catch (_) {}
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
  return mainWindow.webContents.getPrintersAsync();
});
ipcMain.handle('agha:printTicket', async (_ev, job) => printThermalLinesSilent(job));
ipcMain.handle('agha:getConfig', () => bridgeConfig);
ipcMain.handle('agha:saveConfig', (_ev, next) => {
  saveConfig(next);
  return bridgeConfig;
});

app.whenReady().then(() => {
  createWindow();
  startLocalPrinterServer();
  setInterval(pollPhpPrinterQueue, Math.max(1500, (bridgeConfig.pollIntervalSec || 2) * 1000));
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') app.quit();
});
