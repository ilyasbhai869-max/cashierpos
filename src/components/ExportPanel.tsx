import { useState } from 'react';
import { CheckCircle2, Download, FileArchive, MonitorDown, Terminal } from 'lucide-react';
import { SoftwareConfig } from '../types/software';
import {
  downloadElectronZip,
  downloadInstantHta,
  downloadPythonZip,
} from '../utils/appGenerator';

interface ExportPanelProps {
  config: SoftwareConfig;
}

export function ExportPanel({ config }: ExportPanelProps) {
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [busyKey, setBusyKey] = useState<string | null>(null);

  const handleElectronExport = async () => {
    setBusyKey('electron');
    try {
      await downloadElectronZip(config);
      setStatusMessage(
        `Downloaded "${config.exeFileName}-electron-exe-project.zip". Extract it on Windows and double-click build-exe.bat to generate your .exe.`
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handlePythonExport = async () => {
    setBusyKey('python');
    try {
      await downloadPythonZip(config);
      setStatusMessage(
        `Downloaded "${config.exeFileName}-python-pyinstaller.zip". Extract it on Windows and run build_pyinstaller.bat to compile a standalone .exe.`
      );
    } finally {
      setBusyKey(null);
    }
  };

  const handleHtaExport = () => {
    downloadInstantHta(config);
    setStatusMessage(
      `Downloaded "${config.exeFileName}.hta". On any Windows 10/11 PC, double-click this file to launch "${config.appName}" immediately as a native desktop window.`
    );
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Export & Compile Windows Software
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-slate-600">
          Web browsers run in a Linux cloud sandbox and cannot directly output signed Windows PE binaries. Download either a ready-to-run Windows desktop file or a one-click <span className="font-mono text-slate-800">.exe</span> builder bundle for your Windows PC.
        </p>
      </div>

      {statusMessage && (
        <div className="flex items-start gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
          <span>{statusMessage}</span>
        </div>
      )}

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-3">
        <div className="flex flex-col justify-between rounded-lg border border-blue-600 bg-white p-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Recommended</span>
              <span aria-hidden="true">·</span>
              <span>NSIS & Portable .exe</span>
            </div>
            <div className="mt-3 flex items-center gap-2.5">
              <FileArchive className="h-5 w-5 text-blue-600" />
              <h2 className="text-lg font-semibold text-slate-900">Electron EXE Builder (.zip)</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Full desktop project matching your exact preview UI, offline <span className="font-mono text-slate-800">localStorage</span> database, and a 1-click <span className="font-mono text-slate-800">build-exe.bat</span> script.
            </p>
            <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <li>Produces Windows Installer (.exe) and Portable (.exe)</li>
              <li>Requires Node.js installed once on your Windows PC</li>
              <li>Estimated output size: ~68 MB</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handleElectronExport}
            disabled={busyKey === 'electron'}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md bg-blue-600 px-4 py-2.5 text-xs font-semibold text-white hover:bg-blue-700 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {busyKey === 'electron' ? 'Packaging ZIP...' : 'Download Electron EXE Project'}
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Zero Setup</span>
              <span aria-hidden="true">·</span>
              <span>Runs Immediately on Windows</span>
            </div>
            <div className="mt-3 flex items-center gap-2.5">
              <MonitorDown className="h-5 w-5 text-slate-800" />
              <h2 className="text-lg font-semibold text-slate-900">Instant Windows App (.hta)</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Native Microsoft HTML Application executed directly by <span className="font-mono text-slate-800">mshta.exe</span> on Windows 10 & 11. Double-click to open as a desktop window immediately.
            </p>
            <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <li>No Node.js, Python, or compiler needed</li>
              <li>Single ~14 KB file that runs offline</li>
              <li>Ideal for quick shop/office deployment</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handleHtaExport}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md bg-slate-900 px-4 py-2.5 text-xs font-semibold text-white hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            Download Instant .HTA App
          </button>
        </div>

        <div className="flex flex-col justify-between rounded-lg border border-slate-200 bg-white p-6">
          <div>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <span>Lightweight</span>
              <span aria-hidden="true">·</span>
              <span>Tkinter + PyInstaller</span>
            </div>
            <div className="mt-3 flex items-center gap-2.5">
              <Terminal className="h-5 w-5 text-slate-800" />
              <h2 className="text-lg font-semibold text-slate-900">Python Single-EXE (.zip)</h2>
            </div>
            <p className="mt-2 text-sm leading-relaxed text-slate-600">
              Pure Python Tkinter desktop script with local JSON persistence and a <span className="font-mono text-slate-800">build_pyinstaller.bat</span> script to produce a small standalone <span className="font-mono text-slate-800">.exe</span>.
            </p>
            <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-xs text-slate-600">
              <li>Produces a compact ~12 MB standalone .exe</li>
              <li>Requires Python 3 installed on your Windows PC</li>
              <li>Easy to extend with custom Python libraries</li>
            </ul>
          </div>

          <button
            type="button"
            onClick={handlePythonExport}
            disabled={busyKey === 'python'}
            className="mt-6 inline-flex w-full items-center justify-center gap-2 rounded-md border border-slate-300 bg-white px-4 py-2.5 text-xs font-semibold text-slate-900 hover:bg-slate-50 disabled:opacity-60 whitespace-nowrap"
          >
            <Download className="h-4 w-4" />
            {busyKey === 'python' ? 'Packaging ZIP...' : 'Download Python PyInstaller ZIP'}
          </button>
        </div>
      </div>

      <section className="rounded-lg border border-slate-200 bg-white p-6">
        <h2 className="text-base font-semibold text-slate-900">
          Windows Par .EXE Kaise Banayein (Step-by-Step Guide)
        </h2>
        <div className="mt-4 grid grid-cols-1 gap-6 md:grid-cols-3 text-sm text-slate-700">
          <div>
            <div className="font-semibold text-slate-900">01. Download & Extract</div>
            <p className="mt-1 text-slate-600">
              Upar diye gaye <strong>Download Electron EXE Project</strong> button par click karein aur ZIP file ko apne Windows computer par extract kar lein.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">02. Run build-exe.bat</div>
            <p className="mt-1 text-slate-600">
              Agar Node.js install nahi hai to <span className="font-mono text-slate-800">nodejs.org</span> se install karein. Phir folder ke andar <span className="font-mono text-slate-800">build-exe.bat</span> par double-click karein.
            </p>
          </div>
          <div>
            <div className="font-semibold text-slate-900">03. Collect Your .EXE</div>
            <p className="mt-1 text-slate-600">
              1–2 minute baad <span className="font-mono text-slate-800">dist</span> folder khud khul jayega jismein aapka <span className="font-mono text-slate-800">{config.exeFileName}-{config.version}-x64.exe</span> installer aur portable exe ready hoga.
            </p>
          </div>
        </div>
      </section>
    </div>
  );
}
