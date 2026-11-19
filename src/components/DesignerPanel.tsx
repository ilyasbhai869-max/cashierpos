import { AccentColor, SoftwareConfig } from '../types/software';

interface DesignerPanelProps {
  config: SoftwareConfig;
  onChange: (next: Partial<SoftwareConfig>) => void;
  onGoToPreview: () => void;
  onGoToExport: () => void;
}

const ACCENT_OPTIONS: { id: AccentColor; label: string; swatch: string }[] = [
  { id: 'blue', label: 'Cobalt Blue', swatch: 'bg-blue-600' },
  { id: 'emerald', label: 'Forest Emerald', swatch: 'bg-emerald-600' },
  { id: 'slate', label: 'Graphite Slate', swatch: 'bg-slate-900' },
  { id: 'amber', label: 'Industrial Amber', swatch: 'bg-amber-600' },
];

export function DesignerPanel({
  config,
  onChange,
  onGoToPreview,
  onGoToExport,
}: DesignerPanelProps) {
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Configure Desktop Application
          </h1>
          <p className="mt-1.5 text-sm text-slate-600">
            Set the executable filename, Windows window dimensions, branding, and regional currency defaults.
          </p>
        </div>
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onGoToPreview}
            className="rounded-md border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            Open Live Preview
          </button>
          <button
            type="button"
            onClick={onGoToExport}
            className="rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            Continue to Export
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
            Application Identity & Executable
          </h2>

          <div>
            <label htmlFor="appName" className="block text-xs font-medium text-slate-700 mb-1.5">
              Software Title (Window & Installer Name)
            </label>
            <input
              id="appName"
              type="text"
              value={config.appName}
              onChange={(e) => onChange({ appName: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="exeFileName" className="block text-xs font-medium text-slate-700 mb-1.5">
                EXE File Slug (without .exe)
              </label>
              <input
                id="exeFileName"
                type="text"
                value={config.exeFileName}
                onChange={(e) => onChange({ exeFileName: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              />
              <p className="mt-1 font-mono text-xs text-slate-500">
                Output: {config.exeFileName || 'app'}-{config.version}-x64.exe
              </p>
            </div>

            <div>
              <label htmlFor="version" className="block text-xs font-medium text-slate-700 mb-1.5">
                Version
              </label>
              <input
                id="version"
                type="text"
                value={config.version}
                onChange={(e) => onChange({ version: e.target.value })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <label htmlFor="publisher" className="block text-xs font-medium text-slate-700 mb-1.5">
              Publisher / Company Name
            </label>
            <input
              id="publisher"
              type="text"
              value={config.publisher}
              onChange={(e) => onChange({ publisher: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="description" className="block text-xs font-medium text-slate-700 mb-1.5">
              Description
            </label>
            <textarea
              id="description"
              rows={2}
              value={config.description}
              onChange={(e) => onChange({ description: e.target.value })}
              className="w-full rounded-md border border-slate-300 px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
            />
          </div>
        </section>

        <section className="rounded-lg border border-slate-200 bg-white p-6 space-y-4">
          <h2 className="text-base font-semibold text-slate-900 border-b border-slate-100 pb-3">
            Window Behavior & Regional Defaults
          </h2>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="windowWidth" className="block text-xs font-medium text-slate-700 mb-1.5">
                Window Width (px)
              </label>
              <input
                id="windowWidth"
                type="number"
                min={800}
                max={1920}
                value={config.windowWidth}
                onChange={(e) => onChange({ windowWidth: Number(e.target.value) || 1120 })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>

            <div>
              <label htmlFor="windowHeight" className="block text-xs font-medium text-slate-700 mb-1.5">
                Window Height (px)
              </label>
              <input
                id="windowHeight"
                type="number"
                min={560}
                max={1200}
                value={config.windowHeight}
                onChange={(e) => onChange({ windowHeight: Number(e.target.value) || 740 })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label htmlFor="currencySymbol" className="block text-xs font-medium text-slate-700 mb-1.5">
                Currency Symbol
              </label>
              <select
                id="currencySymbol"
                value={config.currencySymbol}
                onChange={(e) => onChange({ currencySymbol: e.target.value })}
                className="w-full rounded-md border border-slate-300 bg-white px-3 py-2 text-sm text-slate-900 focus:border-blue-600 focus:outline-none"
              >
                <option value="Rs.">Rs. (PKR)</option>
                <option value="₹">₹ (INR)</option>
                <option value="$">$ (USD)</option>
                <option value="€">€ (EUR)</option>
                <option value="£">£ (GBP)</option>
                <option value="AED">AED</option>
              </select>
            </div>

            <div>
              <label htmlFor="taxRate" className="block text-xs font-medium text-slate-700 mb-1.5">
                Default Tax Rate (%)
              </label>
              <input
                id="taxRate"
                type="number"
                min={0}
                max={50}
                step={0.5}
                value={config.taxRate}
                onChange={(e) => onChange({ taxRate: Number(e.target.value) || 0 })}
                className="w-full rounded-md border border-slate-300 px-3 py-2 font-mono text-sm text-slate-900 tabular-nums focus:border-blue-600 focus:outline-none"
              />
            </div>
          </div>

          <div>
            <span className="block text-xs font-medium text-slate-700 mb-2">Primary Accent Color</span>
            <div className="grid grid-cols-2 gap-2.5">
              {ACCENT_OPTIONS.map((opt) => {
                const active = config.accentColor === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onChange({ accentColor: opt.id })}
                    className={`flex items-center gap-2.5 rounded-md border px-3 py-2 text-xs font-medium transition-colors ${
                      active
                        ? 'border-blue-600 bg-blue-50 text-slate-900'
                        : 'border-slate-200 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    <span className={`h-3 w-3 rounded-sm ${opt.swatch}`} aria-hidden="true" />
                    <span>{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2.5 border-t border-slate-100 pt-3">
            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.resizable}
                onChange={(e) => onChange({ resizable: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Allow user to resize and maximize the Windows window</span>
            </label>

            <label className="flex items-center gap-2.5 text-sm text-slate-700 cursor-pointer">
              <input
                type="checkbox"
                checked={config.includeSampleData}
                onChange={(e) => onChange({ includeSampleData: e.target.checked })}
                className="h-4 w-4 rounded border-slate-300 text-blue-600"
              />
              <span>Preload starter sample records on first launch</span>
            </label>
          </div>
        </section>
      </div>
    </div>
  );
}
