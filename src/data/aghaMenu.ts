import pizzaImg from '../assets/images/agha_pizza_special_1794987763430.jpg';
import burgerImg from '../assets/images/agha_zinger_burger_1794987763227.jpg';
import friesImg from '../assets/images/agha_loaded_fries_1794987762624.jpg';
import pastaImg from '../assets/images/agha_creamy_pasta_1794987763691.jpg';
import chaiImg from '../assets/images/agha_koyla_chai_1794987764356.jpg';
import {
  CustomerRecord,
  MenuProduct,
  PosOrder,
  PrintQueueJob,
  PrinterBridgeSettings,
  RiderRecord,
} from '../types/pos';

export const AGHA_LOGO_PATH = './assets/aistudio/agha-logo_58c90fc3.webp';

export const AGHA_PRODUCT_IMAGES = {
  pizza: pizzaImg,
  burger: burgerImg,
  fries: friesImg,
  pasta: pastaImg,
  chai: chaiImg,
  beverages: AGHA_LOGO_PATH,
};

export const AGHA_CATEGORIES = [
  'All',
  'Pizza',
  'Sandwich & Burger',
  'Appetizers',
  'Pasta',
  'Koyla Special Tea',
  'Beverages',
];

export const AGHA_TABLES = Array.from({ length: 40 }, (_, i) => String(i + 1));

export const INITIAL_MENU: MenuProduct[] = [
  {
    id: 1,
    name: 'Agha Special Pizza',
    category: 'Pizza',
    isPizza: true,
    basePrice: 650,
    image: AGHA_PRODUCT_IMAGES.pizza,
    sizes: [
      { sizeName: 'Small', price: 650 },
      { sizeName: 'Medium', price: 1150 },
      { sizeName: 'Large', price: 1550 },
      { sizeName: 'XL', price: 1950 },
    ],
    toppingExtraBySize: { Small: 120, Medium: 180, Large: 250, XL: 320 },
  },
  {
    id: 2,
    name: 'Chicken Fajita Pizza',
    category: 'Pizza',
    isPizza: true,
    basePrice: 600,
    image: AGHA_PRODUCT_IMAGES.pizza,
    sizes: [
      { sizeName: 'Small', price: 600 },
      { sizeName: 'Medium', price: 1050 },
      { sizeName: 'Large', price: 1450 },
      { sizeName: 'XL', price: 1850 },
    ],
    toppingExtraBySize: { Small: 120, Medium: 180, Large: 250, XL: 320 },
  },
  {
    id: 3,
    name: 'Chicken Tikka Pizza',
    category: 'Pizza',
    isPizza: true,
    basePrice: 600,
    image: AGHA_PRODUCT_IMAGES.pizza,
    sizes: [
      { sizeName: 'Small', price: 600 },
      { sizeName: 'Medium', price: 1050 },
      { sizeName: 'Large', price: 1450 },
      { sizeName: 'XL', price: 1850 },
    ],
    toppingExtraBySize: { Small: 120, Medium: 180, Large: 250, XL: 320 },
  },
  {
    id: 4,
    name: 'Malai Boti Pizza',
    category: 'Pizza',
    isPizza: true,
    basePrice: 650,
    image: AGHA_PRODUCT_IMAGES.pizza,
    sizes: [
      { sizeName: 'Small', price: 650 },
      { sizeName: 'Medium', price: 1150 },
      { sizeName: 'Large', price: 1550 },
      { sizeName: 'XL', price: 1950 },
    ],
    toppingExtraBySize: { Small: 120, Medium: 180, Large: 250, XL: 320 },
  },
  {
    id: 5,
    name: 'Zinger Burger',
    category: 'Sandwich & Burger',
    isPizza: false,
    basePrice: 450,
    image: AGHA_PRODUCT_IMAGES.burger,
  },
  {
    id: 6,
    name: 'Agha Club Sandwich',
    category: 'Sandwich & Burger',
    isPizza: false,
    basePrice: 520,
    image: AGHA_PRODUCT_IMAGES.burger,
  },
  {
    id: 7,
    name: 'Chicken Cheese Burger',
    category: 'Sandwich & Burger',
    isPizza: false,
    basePrice: 420,
    image: AGHA_PRODUCT_IMAGES.burger,
  },
  {
    id: 8,
    name: 'Loaded Fries (Large)',
    category: 'Appetizers',
    isPizza: false,
    basePrice: 550,
    image: AGHA_PRODUCT_IMAGES.fries,
  },
  {
    id: 9,
    name: 'Chicken Nuggets (6 pcs)',
    category: 'Appetizers',
    isPizza: false,
    basePrice: 380,
    image: AGHA_PRODUCT_IMAGES.fries,
  },
  {
    id: 10,
    name: 'Alfredo Creamy Pasta',
    category: 'Pasta',
    isPizza: false,
    basePrice: 780,
    image: AGHA_PRODUCT_IMAGES.pasta,
  },
  {
    id: 11,
    name: 'Koyla Special Chai',
    category: 'Koyla Special Tea',
    isPizza: false,
    basePrice: 120,
    image: AGHA_PRODUCT_IMAGES.chai,
  },
  {
    id: 12,
    name: 'Cold Drink 1.5L',
    category: 'Beverages',
    isPizza: false,
    basePrice: 240,
    image: AGHA_PRODUCT_IMAGES.beverages,
  },
];

export const INITIAL_CUSTOMERS: CustomerRecord[] = [
  {
    id: 1,
    name: 'Bilal Ahmed',
    phone: '03182244110',
    lastAddress: 'Street 4, Bismillah Colony, Hub Chowki',
    totalOrders: 6,
    lastOrderAt: '2026-11-17 20:15',
  },
  {
    id: 2,
    name: 'Sajid Baloch',
    phone: '03008819204',
    lastAddress: 'Near Al-Asif Plaza, Main RCD Road, Hub Chowki',
    totalOrders: 4,
    lastOrderAt: '2026-11-17 21:05',
  },
  {
    id: 3,
    name: 'Farhan Khan',
    phone: '03452910033',
    lastAddress: 'House 18, Lasbela Housing Scheme, Hub',
    totalOrders: 9,
    lastOrderAt: '2026-11-17 19:40',
  },
];

export const INITIAL_RIDERS: RiderRecord[] = [
  { id: 1, name: 'Kamran Rider', phone: '0315-9920112', active: true },
  { id: 2, name: 'Salman Ali', phone: '0301-4478219', active: true },
  { id: 3, name: 'Zain Abbas', phone: '0333-8129044', active: true },
];

export const INITIAL_ORDERS: PosOrder[] = [
  {
    id: 101,
    orderNumber: 'AGH-001',
    serviceType: 'DELIVERY',
    source: 'MOBILE_APP',
    status: 'Pending',
    paymentStatus: 'Unpaid',
    paymentMethod: 'COD',
    customerName: 'Bilal Ahmed',
    customerPhone: '03182244110',
    deliveryAddress: 'Street 4, Bismillah Colony, Hub Chowki',
    riderId: null,
    riderName: null,
    riderStatus: null,
    items: [
      { name: 'Agha Special Pizza', sizeName: 'Large', qty: 1, unitPrice: 1550, lineTotal: 1550 },
      { name: 'Cold Drink 1.5L', qty: 1, unitPrice: 240, lineTotal: 240 },
    ],
    subtotal: 1790,
    discount: 0,
    deliveryCharge: 100,
    grandTotal: 1890,
    notes: 'Extra garlic mayo dip',
    kotSent: true,
    kotPrintCount: 1,
    receiptPrintCount: 1,
    createdAt: '2026-11-17 22:45',
  },
  {
    id: 102,
    orderNumber: 'AGH-002',
    serviceType: 'DINE_IN',
    source: 'POS',
    status: 'Confirmed',
    paymentStatus: 'Unpaid',
    paymentMethod: 'At counter',
    tableNumber: '3',
    customerName: 'Table 3 Guests',
    customerPhone: '',
    items: [
      { name: 'Zinger Burger', qty: 2, unitPrice: 450, lineTotal: 900 },
      { name: 'Loaded Fries (Large)', qty: 1, unitPrice: 550, lineTotal: 550 },
    ],
    subtotal: 1450,
    discount: 0,
    deliveryCharge: 0,
    grandTotal: 1450,
    kotSent: true,
    kotPrintCount: 1,
    receiptPrintCount: 0,
    createdAt: '2026-11-17 22:52',
  },
];

export const INITIAL_PRINT_QUEUE: PrintQueueJob[] = [
  {
    id: 501,
    orderId: 101,
    orderNumber: 'AGH-001',
    kind: 'kot',
    source: 'MOBILE_APP',
    printerName: 'XP-80C Kitchen',
    status: 'printed',
    lines: [
      { text: 'AGHA PIZZA & FOOD CENTRE', bold: true, size: 13 },
      { text: 'KITCHEN ORDER TICKET', bold: true, size: 11 },
      { text: '--------------------------------', bold: false },
      { text: 'ORDER: AGH-001 · MOBILE APP', bold: true, size: 12 },
      { text: 'DELIVERY · Bilal Ahmed', bold: true },
      { text: '1 x Agha Special Pizza (Large)', bold: true, size: 11 },
      { text: '1 x Cold Drink 1.5L', bold: true, size: 11 },
    ],
    createdAt: '2026-11-17 22:45:04',
    completedAt: '2026-11-17 22:45:06',
  },
];

export const DEFAULT_BRIDGE_SETTINGS: PrinterBridgeSettings = {
  serverUrl: 'https://agha.pizza',
  bridgeToken: '',
  kitchenPrinterName: 'XP-80C Kitchen',
  cashierPrinterName: 'XP-80C Counter',
  paperWidthMm: 80,
  pollIntervalSec: 2,
  autoPrintEnabled: true,
  restaurantName: 'AGHA PIZZA & FOOD CENTRE',
  restaurantAddress: 'Main RCD Road, Hub Chowki, Balochistan',
  restaurantPhone: '0318-0233348',
  nightClearPassword: '',
};
