import { useMemo, useState } from 'react';
import { Check, Copy, FileCode2 } from 'lucide-react';
import { SoftwareConfig } from '../types/software';
import { generateElectronFiles, generatePythonFiles } from '../utils/appGenerator';

interface CodeInspectorPanelProps {
  config: SoftwareConfig;
}

export function CodeInspectorPanel({ config }: CodeInspectorPanelProps) {
  const [targetStack, setTargetStack] = useState<'electron' | 'python'>('electron');
  const [selectedPath, setSelectedPath] = useState<string>('build-exe.bat');
  const [copiedPath, setCopiedPath] = useState<string | null>(null);

  const files = useMemo(() => {
    return targetStack === 'electron' ? generateElectronFiles(config) : generatePythonFiles(config);
  }, [config, targetStack]);

  const activeFile = files.find((f) => f.path === selectedPath) || files[0];

  const handleCopy = async () => {
    if (!activeFile) return;
    try {
      await navigator.clipboard.writeText(activeFile.content);
      setCopiedPath(activeFile.path);
      setTimeout(() => setCopiedPath(null), 1600);
    } catch {
      // Clipboard API unavailable in restricted context
    }
  };

  const handleSwitchStack = (stack: 'electron' | 'python') => {
    setTargetStack(stack);
    setSelectedPath(stack === 'electron' ? 'build-exe.bat' : 'app.py');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
            Generated Source & Build Scripts
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Inspect every file included in your downloadable Windows <span className="font-mono text-slate-800">.exe</span> build project.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 bg-slate-100 p-1">
          <button
            type="button"
            onClick={() => handleSwitchStack('electron')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              targetStack === 'electron'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Electron (.exe Installer)
          </button>
          <button
            type="button"
            onClick={() => handleSwitchStack('python')}
            className={`rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              targetStack === 'python'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Python PyInstaller (.exe)
          </button>
        </div>
      </div>

      <div className="grid grid-cols-1 overflow-hidden rounded-lg border border-slate-200 bg-white lg:grid-cols-[260px_1fr]">
        <div className="border-b border-slate-200 bg-slate-50 p-3 lg:border-b-0 lg:border-r">
          <div className="px-2 pb-2 text-xs font-semibold text-slate-500">Project Files</div>
          <nav className="space-y-1">
            {files.map((file) => {
              const active = activeFile?.path === file.path;
              return (
                <button
                  key={file.path}
                  type="button"
                  onClick={() => setSelectedPath(file.path)}
                  className={`flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-xs font-mono transition-colors ${
                    active
                      ? 'bg-blue-50 font-semibold text-blue-700'
                      : 'text-slate-700 hover:bg-slate-100'
                  }`}
                >
                  <FileCode2 className="h-3.5 w-3.5 shrink-0" />
                  <span className="truncate">{file.path}</span>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="flex min-w-0 flex-col">
          {activeFile && (
            <>
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 px-5 py-3">
                <div className="min-w-0">
                  <div className="font-mono text-sm font-semibold text-slate-900 truncate">
                    {activeFile.path}
                  </div>
                  <div className="text-xs text-slate-500">{activeFile.purpose}</div>
                </div>
                <button
                  type="button"
                  onClick={handleCopy}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3 py-1.5 text-xs font-medium text-slate-700 hover:bg-slate-50 whitespace-nowrap shrink-0"
                >
                  {copiedPath === activeFile.path ? (
                    <>
                      <Check className="h-3.5 w-3.5 text-emerald-600" />
                      Copied
                    </>
                  ) : (
                    <>
                      <Copy className="h-3.5 w-3.5" />
                      Copy File
                    </>
                  )}
                </button>
              </div>
              <pre className="max-h-[560px] overflow-auto bg-slate-950 p-5 font-mono text-xs leading-relaxed text-slate-100">
                <code>{activeFile.content}</code>
              </pre>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
