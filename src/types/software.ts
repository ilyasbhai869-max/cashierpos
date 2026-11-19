export type TemplateId = 'pos-billing' | 'inventory-manager' | 'customer-ledger' | 'utility-suite';

export type WorkspaceTab = 'templates' | 'designer' | 'preview' | 'files' | 'export';

export type AccentColor = 'blue' | 'emerald' | 'slate' | 'amber';

export interface SoftwareConfig {
  templateId: TemplateId;
  appName: string;
  exeFileName: string;
  version: string;
  publisher: string;
  description: string;
  windowWidth: number;
  windowHeight: number;
  resizable: boolean;
  currencySymbol: string;
  taxRate: number;
  accentColor: AccentColor;
  includeSampleData: boolean;
}

export interface TemplateDefinition {
  id: TemplateId;
  name: string;
  category: string;
  targetStack: string;
  summary: string;
  defaultAppName: string;
  defaultExeName: string;
  defaultDescription: string;
  features: string[];
  estimatedExeSize: string;
}

export interface GeneratedFile {
  path: string;
  language: 'json' | 'javascript' | 'html' | 'python' | 'batch' | 'text';
  content: string;
  purpose: string;
}
