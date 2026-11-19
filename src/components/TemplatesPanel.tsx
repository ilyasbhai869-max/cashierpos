import { ArrowRight, Check, Monitor } from 'lucide-react';
import { SOFTWARE_TEMPLATES } from '../data/templates';
import { SoftwareConfig, TemplateDefinition, TemplateId } from '../types/software';

interface TemplatesPanelProps {
  config: SoftwareConfig;
  onSelectTemplate: (template: TemplateDefinition) => void;
  onGoToPreview: () => void;
  onGoToDesigner: () => void;
}

export function TemplatesPanel({
  config,
  onSelectTemplate,
  onGoToPreview,
  onGoToDesigner,
}: TemplatesPanelProps) {
  const handlePick = (tpl: TemplateDefinition) => {
    onSelectTemplate(tpl);
  };

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-200 pb-5">
        <h1 className="text-2xl font-semibold tracking-tight text-slate-900">
          Windows Desktop Software Blueprints
        </h1>
        <p className="mt-1.5 max-w-3xl text-sm text-slate-600">
          Pick a desktop application type to customize, test live in a Windows frame, and export as a ready-to-compile Electron <span className="font-mono text-slate-800">.exe</span> project, Python PyInstaller bundle, or instant Windows <span className="font-mono text-slate-800">.hta</span> executable.
        </p>
      </div>

      <div className="grid grid-cols-1 gap-5 lg:grid-cols-2">
        {SOFTWARE_TEMPLATES.map((tpl) => {
          const isSelected = config.templateId === tpl.id;
          return (
            <div
              key={tpl.id}
              className={`flex flex-col justify-between rounded-lg border bg-white p-6 transition-colors ${
                isSelected ? 'border-blue-600 ring-1 ring-blue-600' : 'border-slate-200 hover:border-slate-300'
              }`}
            >
              <div>
                <div className="flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2 text-xs text-slate-500">
                    <span>{tpl.category}</span>
                    <span aria-hidden="true">·</span>
                    <span>{tpl.targetStack}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">{tpl.estimatedExeSize}</span>
                  </div>
                  {isSelected && (
                    <span className="inline-flex items-center gap-1 text-xs font-semibold text-blue-700">
                      <Check className="h-3.5 w-3.5" />
                      Selected
                    </span>
                  )}
                </div>

                <h2 className="mt-2.5 text-lg font-semibold text-slate-900">{tpl.name}</h2>
                <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{tpl.summary}</p>

                <ul className="mt-4 space-y-1.5 border-t border-slate-100 pt-4 text-sm text-slate-700">
                  {tpl.features.map((feat) => (
                    <li key={feat} className="flex items-start gap-2">
                      <span className="mt-2 h-1 w-1 shrink-0 rounded-full bg-slate-400" aria-hidden="true" />
                      <span>{feat}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="mt-6 flex flex-wrap items-center gap-3 border-t border-slate-100 pt-4">
                <button
                  type="button"
                  onClick={() => handlePick(tpl)}
                  className={`inline-flex items-center gap-1.5 rounded-md px-4 py-2 text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                    isSelected
                      ? 'bg-blue-600 text-white hover:bg-blue-700'
                      : 'bg-slate-900 text-white hover:bg-slate-800'
                  }`}
                >
                  {isSelected ? 'Active Blueprint' : 'Use This Blueprint'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isSelected) handlePick(tpl);
                    onGoToDesigner();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  Customize
                </button>
                <button
                  type="button"
                  onClick={() => {
                    if (!isSelected) handlePick(tpl);
                    onGoToPreview();
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-200 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                >
                  <Monitor className="h-3.5 w-3.5" />
                  Test Live
                  <ArrowRight className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
