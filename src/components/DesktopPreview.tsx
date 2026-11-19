import { useMemo, useState } from 'react';
import { Maximize2, Minimize2, Minus, RotateCcw, Square, X } from 'lucide-react';
import { SoftwareConfig } from '../types/software';
import { generateStandaloneHtml } from '../utils/appGenerator';

interface DesktopPreviewProps {
  config: SoftwareConfig;
  onGoToExport: () => void;
}

export function DesktopPreview({ config, onGoToExport }: DesktopPreviewProps) {
  const [reloadNonce, setReloadNonce] = useState(0);
  const [isMaximized, setIsMaximized] = useState(false);

  const srcDoc = useMemo(() => {
    return generateStandaloneHtml(config, false);
  }, [config, reloadNonce]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-4">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Interactive Desktop Window Preview
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Test the live generated software below. Every calculation, table entry, and CSV export works identically inside the Windows <span className="font-mono text-slate-800">.exe</span> build.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={() => setReloadNonce((n) => n + 1)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            Reload Window
          </button>
          <button
            type="button"
            onClick={() => setIsMaximized((m) => !m)}
            className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
          >
            {isMaximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
            {isMaximized ? 'Restore Frame' : 'Expand Frame'}
          </button>
          <button
            type="button"
            onClick={onGoToExport}
            className="inline-flex items-center gap-1.5 rounded-md bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-700 whitespace-nowrap shrink-0"
          >
            Export Windows Package
          </button>
        </div>
      </div>

      <div
        className={`mx-auto overflow-hidden rounded-lg border border-slate-300 bg-white shadow-sm transition-all ${
          isMaximized ? 'w-full' : 'max-w-[1140px]'
        }`}
      >
        <div className="flex h-10 items-center justify-between border-b border-slate-200 bg-slate-100 px-3 select-none">
          <div className="flex items-center gap-2.5 text-xs text-slate-700 min-w-0">
            <span className="inline-flex h-4 w-4 shrink-0 items-center justify-center rounded bg-blue-600 text-[10px] font-bold text-white">
              W
            </span>
            <span className="font-medium text-slate-900 truncate">{config.appName}</span>
            <span className="text-slate-400" aria-hidden="true">·</span>
            <span className="font-mono text-slate-500 truncate">
              {config.exeFileName || 'app'}.exe ({config.windowWidth}×{config.windowHeight})
            </span>
          </div>

          <div className="flex items-center gap-1 text-slate-500">
            <span className="inline-flex h-7 w-8 items-center justify-center rounded hover:bg-slate-200" aria-hidden="true">
              <Minus className="h-3.5 w-3.5" />
            </span>
            <button
              type="button"
              onClick={() => setIsMaximized((m) => !m)}
              title="Toggle window size"
              className="inline-flex h-7 w-8 items-center justify-center rounded hover:bg-slate-200"
            >
              <Square className="h-3 w-3" />
            </button>
            <span className="inline-flex h-7 w-8 items-center justify-center rounded text-slate-400" aria-hidden="true">
              <X className="h-3.5 w-3.5" />
            </span>
          </div>
        </div>

        <iframe
          key={`${config.templateId}-${reloadNonce}`}
          title={`${config.appName} Desktop Preview`}
          srcDoc={srcDoc}
          className="w-full border-0 bg-slate-50"
          style={{ height: isMaximized ? '76vh' : '640px' }}
        />
      </div>
    </div>
  );
}
