import { SoftwareConfig, TemplateDefinition } from '../types/software';

export const SOFTWARE_TEMPLATES: TemplateDefinition[] = [
  {
    id: 'pos-billing',
    name: 'Invoice & POS Billing',
    category: 'Retail & Billing',
    targetStack: 'Electron / Windows x64',
    summary:
      'Create itemized customer invoices, calculate tax and discounts automatically, print receipts, and store daily billing history offline.',
    defaultAppName: 'ShopBill Pro',
    defaultExeName: 'shopbill-pro',
    defaultDescription: 'Offline desktop billing and thermal/A4 invoice software for retail shops.',
    features: [
      'Line-item invoice builder with quantity and unit price',
      'Automatic discount and tax calculation',
      'Printable receipt view and offline invoice log',
      'Local persistence with CSV report export',
    ],
    estimatedExeSize: '68 MB',
  },
  {
    id: 'inventory-manager',
    name: 'Inventory & Stock Control',
    category: 'Warehouse & Store',
    targetStack: 'Electron / Windows x64',
    summary:
      'Track product SKUs, stock quantities, reorder thresholds, and supplier prices with instant search and low-stock alerts.',
    defaultAppName: 'StockDesk Manager',
    defaultExeName: 'stockdesk-manager',
    defaultDescription: 'Desktop inventory tracking and low-stock alert system for stores and warehouses.',
    features: [
      'Product catalog with SKU, category, and reorder levels',
      'Quick stock increment/decrement buttons',
      'Clear low-stock indicators and category filter',
      'One-click CSV inventory export',
    ],
    estimatedExeSize: '68 MB',
  },
  {
    id: 'customer-ledger',
    name: 'Customer Ledger & Khata',
    category: 'Accounts & Finance',
    targetStack: 'Electron / Windows x64',
    summary:
      'Manage client credit and debit entries, track pending receivables, and review transaction ledgers per customer offline.',
    defaultAppName: 'KhataBook Desktop',
    defaultExeName: 'khatabook-desktop',
    defaultDescription: 'Offline customer credit, debit, and payment balance ledger for businesses.',
    features: [
      'Customer directory with net receivable/payable balance',
      'Debit (You Gave) and Credit (You Got) entry logging',
      'Instant balance totals with tabular alignment',
      'Searchable transaction history and CSV export',
    ],
    estimatedExeSize: '68 MB',
  },
  {
    id: 'utility-suite',
    name: 'Business Margin & Utility Desk',
    category: 'Productivity & Tools',
    targetStack: 'Electron / Windows x64',
    summary:
      'All-in-one desktop calculator for profit margins, markup pricing, tax breakdowns, and persistent daily business notes.',
    defaultAppName: 'CalcDesk Utility',
    defaultExeName: 'calcdesk-utility',
    defaultDescription: 'Lightweight Windows utility for pricing margins, tax reverse-calculation, and notes.',
    features: [
      'Cost, selling price, profit, and margin % calculator',
      'Tax inclusive/exclusive reverse calculator',
      'Persistent desktop scratchpad with timestamps',
      'Zero-setup offline local storage',
    ],
    estimatedExeSize: '66 MB',
  },
];

export const DEFAULT_CONFIG: SoftwareConfig = {
  templateId: 'pos-billing',
  appName: 'ShopBill Pro',
  exeFileName: 'shopbill-pro',
  version: '1.0.0',
  publisher: 'My Software Studio',
  description: 'Offline desktop billing and thermal/A4 invoice software for retail shops.',
  windowWidth: 1120,
  windowHeight: 740,
  resizable: true,
  currencySymbol: 'Rs.',
  taxRate: 5,
  accentColor: 'blue',
  includeSampleData: true,
};
