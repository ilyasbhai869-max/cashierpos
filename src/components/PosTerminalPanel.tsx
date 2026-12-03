import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  ChefHat,
  Coffee,
  CupSoda,
  Eye,
  Flame,
  Minus,
  Pizza,
  Plus,
  PlusCircle,
  Printer,
  Receipt,
  RefreshCw,
  Sandwich,
  Search,
  Soup,
  Tag,
  Trash2,
  UserCheck,
  UtensilsCrossed,
  X,
} from 'lucide-react';
import { AGHA_TABLES } from '../data/aghaMenu';
import {
  CartItem,
  CustomerRecord,
  MenuProduct,
  OrderServiceType,
  PosOrder,
  PrinterBridgeSettings,
  RiderRecord,
} from '../types/pos';
import {
  getCachedProductImageSync,
  resolveCachedProductImageUrl,
  useCachedLogo,
} from '../utils/imageCache';
import { formatKarachiBillStamp } from '../utils/karachiTime';
import { BillPreviewModal } from './BillPreviewModal';

function getCategoryIcon(cat: string) {
  const c = cat.toLowerCase();
  if (c === 'all') return UtensilsCrossed;
  if (c.includes('deal')) return Tag;
  if (c.includes('pizza')) return Pizza;
  if (c.includes('burger') || c.includes('sandwich')) return Sandwich;
  if (c.includes('fries') || c.includes('appetizer')) return Flame;
  if (c.includes('pasta')) return Soup;
  if (c.includes('tea') || c.includes('chai')) return Coffee;
  if (c.includes('beverage') || c.includes('drink')) return CupSoda;
  return UtensilsCrossed;
}

function getDealPizzaCount(product: MenuProduct): number {
  const isDealLike = Boolean(product.isDeal) || product.category.toLowerCase() === 'deals';
  if (!isDealLike) return 0;
  if ((product.pizzaCount ?? 0) > 0) return product.pizzaCount!;
  const text = `${product.name} ${product.description || ''}`;
  if (!/pizza/i.test(text)) return 0;
  const m = text.match(
    /(\d+)\s*(?:x\s*)?(?:small|medium|large|jumbo|regular|family|pan|thin)?\s*pizzas?/i
  );
  if (m && Number(m[1]) > 0) return Math.min(6, Number(m[1]));
  return 1;
}

function ProductCardImage({
  src,
  fallbackSrc,
  logoSrc,
  alt,
  category,
  eager,
}: {
  src?: string;
  fallbackSrc?: string;
  logoSrc: string;
  alt: string;
  category: string;
  eager: boolean;
}) {
  const initialCached = getCachedProductImageSync(src);
  const [stage, setStage] = useState<'primary' | 'fallback' | 'logo'>(() =>
    src ? 'primary' : fallbackSrc ? 'fallback' : 'logo'
  );
  const [cachedPrimarySrc, setCachedPrimarySrc] = useState<string | undefined>(
    initialCached || src
  );
  const [loaded, setLoaded] = useState<boolean>(() => Boolean(initialCached));

  useEffect(() => {
    let active = true;
    const syncHit = getCachedProductImageSync(src);
    setStage(src ? 'primary' : fallbackSrc ? 'fallback' : 'logo');
    if (syncHit) {
      setCachedPrimarySrc(syncHit);
      setLoaded(true);
      return;
    }
    setCachedPrimarySrc(src);
    setLoaded(false);
    if (src) {
      void resolveCachedProductImageUrl(src).then((resolved) => {
        if (active && resolved) {
          setCachedPrimarySrc(resolved);
        }
      });
    }
    return () => {
      active = false;
    };
  }, [src, fallbackSrc]);

  const resolvedSrc =
    stage === 'primary' && cachedPrimarySrc
      ? cachedPrimarySrc
      : stage === 'fallback' && fallbackSrc
      ? fallbackSrc
      : logoSrc;

  const isSvgOrLogo =
    stage === 'logo' ||
    resolvedSrc.endsWith('.svg') ||
    resolvedSrc.includes('.svg?') ||
    resolvedSrc.includes('agha-logo');

  const CatIcon = getCategoryIcon(category);

  return (
    <div className="relative flex h-44 sm:h-48 w-full items-center justify-center overflow-hidden bg-white dark:bg-zinc-950 border-b border-slate-200/70 dark:border-zinc-800 p-2">
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-slate-50 dark:bg-zinc-900"
        >
          <CatIcon className="h-6 w-6 text-slate-300 dark:text-zinc-700" strokeWidth={1.5} />
        </div>
      )}
      <img
        src={resolvedSrc}
        alt={alt}
        loading={eager ? 'eager' : 'lazy'}
        decoding="async"
        referrerPolicy="no-referrer"
        onLoad={() => setLoaded(true)}
        onError={() => {
          setLoaded(false);
          if (stage === 'primary' && fallbackSrc && fallbackSrc !== src) {
            setStage('fallback');
          } else if (stage !== 'logo') {
            setStage('logo');
          } else {
            setLoaded(true);
          }
        }}
        className={`max-h-full max-w-full h-full w-full object-contain transition-opacity duration-200 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${
          isSvgOrLogo ? 'p-4' : 'rounded-md group-hover:scale-[1.03] transition-transform duration-200'
        }`}
      />
    </div>
  );
}

interface PosTerminalPanelProps {
  menu: MenuProduct[];
  customers: CustomerRecord[];
  riders: RiderRecord[];
  settings: PrinterBridgeSettings;
  isOnline?: boolean;
  pendingSyncCount?: number;
  prefillCustomer?: CustomerRecord | null;
  onClearPrefill?: () => void;
  activeOrders?: PosOrder[];
  addingToOrder?: PosOrder | null;
  onSelectAddingOrder?: (order: PosOrder | null) => void;
  onAddItemsToOrder?: (
    orderId: number,
    payload: {
      items: CartItem[];
      notes: string;
      paidNow: boolean;
      printMode: 'kot' | 'receipt';
    }
  ) => PosOrder | null;
  onSyncMenu?: () => void;
  syncingMenu?: boolean;
  lastSyncedLabel?: string | null;
  menuSyncNotice?: string | null;
  onCreateOrder: (payload: {
    serviceType: OrderServiceType;
    tableNumber?: string;
    customerName: string;
    customerPhone: string;
    deliveryAddress: string;
    riderId: number | null;
    discount: number;
    deliveryCharge: number;
    notes: string;
    paidNow: boolean;
    printMode: 'kot' | 'receipt' | 'both' | 'none';
    items: CartItem[];
  }) => PosOrder;
  onSettleAndPrintBill?: (orderId: number) => void;
}

export function PosTerminalPanel({
  menu,
  customers,
  riders,
  settings,
  isOnline = true,
  pendingSyncCount = 0,
  prefillCustomer,
  onClearPrefill,
  activeOrders = [],
  addingToOrder = null,
  onSelectAddingOrder,
  onAddItemsToOrder,
  onSyncMenu,
  syncingMenu,
  lastSyncedLabel,
  menuSyncNotice,
  onCreateOrder,
  onSettleAndPrintBill,
}: PosTerminalPanelProps) {
  const [category, setCategory] = useState('All');
  const [search, setSearch] = useState('');
  const [selectedSizes, setSelectedSizes] = useState<Record<number, string>>({});
  const [extraToppings, setExtraToppings] = useState<Record<number, boolean>>({});
  const [cart, setCart] = useState<CartItem[]>([]);

  const [serviceType, setServiceType] = useState<OrderServiceType>(
    prefillCustomer ? 'DELIVERY' : 'DINE_IN'
  );
  const [tableNumber, setTableNumber] = useState('1');
  const [customerPhone, setCustomerPhone] = useState(prefillCustomer?.phone || '');
  const [customerName, setCustomerName] = useState(prefillCustomer?.name || '');
  const [deliveryAddress, setDeliveryAddress] = useState(prefillCustomer?.lastAddress || '');
  const [riderId, setRiderId] = useState<number | ''>('');
  const [discount, setDiscount] = useState(0);
  const [deliveryCharge, setDeliveryCharge] = useState(100);
  const [notes, setNotes] = useState('');
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [lastKotOrder, setLastKotOrder] = useState<PosOrder | null>(null);
  const [flavourPicker, setFlavourPicker] = useState<{
    product: MenuProduct;
    count: number;
    chosen: string[];
  } | null>(null);
  const cachedLogo = useCachedLogo();
  const paperMm = Number(settings.paperWidthMm || 80) <= 60 ? 58 : 80;

  const pizzaFlavours = useMemo(() => {
    return menu.filter(
      (m) =>
        m.isPizza &&
        !m.isDeal &&
        !/(agha\s*specialist|super\s*supremo)/i.test(m.name)
    );
  }, [menu]);

  const categoryList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of menu) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    const entries = Array.from(counts.entries()).sort(([a], [b]) => {
      if (a.toLowerCase() === 'deals') return -1;
      if (b.toLowerCase() === 'deals') return 1;
      return 0;
    });
    return [
      { name: 'All', count: menu.length },
      ...entries.map(([name, count]) => ({ name, count })),
    ];
  }, [menu]);

  const filteredMenu = useMemo(() => {
    const q = search.trim().toLowerCase();
    return menu.filter((p) => {
      const catOk = category === 'All' || p.category === category;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q));
      return catOk && qOk;
    });
  }, [menu, category, search]);

  const cartQtyByProduct = useMemo(() => {
    const map = new Map<number, number>();
    for (const item of cart) {
      map.set(item.productId, (map.get(item.productId) || 0) + item.qty);
    }
    return map;
  }, [cart]);

  const matchedCustomer = useMemo(() => {
    const digits = customerPhone.replace(/\D/g, '');
    if (digits.length < 4) return null;
    return customers.find((c) => c.phone.replace(/\D/g, '').includes(digits)) || null;
  }, [customerPhone, customers]);

  const handlePickupCustomer = (cust: CustomerRecord) => {
    setCustomerPhone(cust.phone);
    setCustomerName(cust.name);
    setDeliveryAddress(cust.lastAddress);
    setServiceType('DELIVERY');
    setFeedback(`Loaded saved customer: ${cust.name}`);
    setTimeout(() => setFeedback(null), 2500);
  };

  const commitProductToCart = (product: MenuProduct, dealFlavourNote?: string) => {
    const sizeName = product.isPizza
      ? selectedSizes[product.id] || product.sizes?.[0]?.sizeName || 'Small'
      : product.isDeal && product.pizzaSize
      ? product.pizzaSize
      : undefined;
    const sizeObj = product.isPizza
      ? product.sizes?.find((s) => s.sizeName === sizeName)
      : undefined;
    const hasTopping = product.isPizza ? Boolean(extraToppings[product.id]) : false;
    const toppingPrice =
      hasTopping && sizeName && product.toppingExtraBySize
        ? product.toppingExtraBySize[sizeName] || 0
        : 0;
    const unitPrice = (sizeObj ? sizeObj.price : product.basePrice) + toppingPrice;
    const noteSuffix = dealFlavourNote ? `-${dealFlavourNote}` : '';
    const key = `${product.id}-${sizeName || 'std'}-${hasTopping ? 'top' : 'plain'}${noteSuffix}`;

    setCart((prev) => {
      const existing = prev.find((i) => i.key === key);
      if (existing) {
        return prev.map((i) => (i.key === key ? { ...i, qty: i.qty + 1 } : i));
      }
      return [
        ...prev,
        {
          key,
          productId: product.id,
          name: product.name,
          sizeName,
          extraTopping: hasTopping,
          isDeal: product.isDeal,
          dealId: product.dealId,
          unitPrice,
          qty: 1,
          note: dealFlavourNote,
        },
      ];
    });
  };

  const addProductToCart = (product: MenuProduct) => {
    const dealPizzaCount = getDealPizzaCount(product);
    if (dealPizzaCount > 0 && pizzaFlavours.length > 0) {
      const defaultFlavour = pizzaFlavours[0].name;
      setFlavourPicker({
        product,
        count: dealPizzaCount,
        chosen: Array.from({ length: dealPizzaCount }, () => defaultFlavour),
      });
      return;
    }
    commitProductToCart(product);
  };

  const updateCartQty = (key: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((i) => (i.key === key ? { ...i, qty: i.qty + delta } : i))
        .filter((i) => i.qty > 0)
    );
  };

  const subtotal = cart.reduce((sum, item) => sum + item.unitPrice * item.qty, 0);
  const safeDiscount = Math.min(subtotal, Math.max(0, discount));
  const safeDelivery = serviceType === 'DELIVERY' ? Math.max(0, deliveryCharge) : 0;
  const grandTotal = Math.max(0, subtotal - safeDiscount) + safeDelivery;

  const resetCartForm = () => {
    setCart([]);
    setDiscount(0);
    setNotes('');
    setCustomerPhone('');
    setCustomerName('');
    setDeliveryAddress('');
    setRiderId('');
    onClearPrefill?.();
  };

  const submitOrderWithMode = (mode: 'kot' | 'receipt') => {
    if (!cart.length) {
      setFeedback('Add at least one menu item first.');
      setTimeout(() => setFeedback(null), 2600);
      return;
    }
    if (serviceType === 'DELIVERY' && !deliveryAddress.trim()) {
      setFeedback('Enter or pick up a delivery address first.');
      setTimeout(() => setFeedback(null), 2600);
      return;
    }

    const created = onCreateOrder({
      serviceType,
      tableNumber: serviceType === 'DINE_IN' ? tableNumber : undefined,
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      deliveryAddress: deliveryAddress.trim(),
      riderId: serviceType === 'DELIVERY' && riderId !== '' ? Number(riderId) : null,
      discount: safeDiscount,
      deliveryCharge: safeDelivery,
      notes: notes.trim(),
      paidNow: mode === 'receipt',
      printMode: mode,
      items: cart,
    });

    resetCartForm();

    if (mode === 'kot') {
      setLastKotOrder(created);
      setFeedback(
        !isOnline
          ? `KOT sent & order ${created.orderNumber} saved offline (will sync to DB when online).`
          : `KOT printed & order ${created.orderNumber} saved in DB. Click Print Bill when customer pays.`
      );
    } else {
      setLastKotOrder(null);
      setFeedback(
        !isOnline
          ? `Bill printed & saved offline (${created.orderNumber}).`
          : `Paid & ${paperMm}mm Customer Bill printed (${created.orderNumber}).`
      );
    }
    setTimeout(() => setFeedback(null), 3800);
  };

  const submitAddItems = (mode: 'kot' | 'receipt') => {
    if (!addingToOrder) return;
    if (!cart.length) {
      setFeedback('Add at least one extra menu item first.');
      setTimeout(() => setFeedback(null), 2600);
      return;
    }
    const updated = onAddItemsToOrder?.(addingToOrder.id, {
      items: cart,
      notes: notes.trim(),
      paidNow: mode === 'receipt',
      printMode: mode,
    });
    setCart([]);
    setNotes('');
    onSelectAddingOrder?.(null);

    if (updated) {
      if (mode === 'kot') {
        setLastKotOrder(updated);
        setFeedback(
          `Added ${cart.reduce((s, i) => s + i.qty, 0)} item(s) to ${updated.orderNumber} & printed Add-On KOT.`
        );
      } else {
        setLastKotOrder(null);
        setFeedback(
          `Added items to ${updated.orderNumber}, marked Paid & printed ${paperMm}mm updated bill.`
        );
      }
      setTimeout(() => setFeedback(null), 4000);
    }
  };

  const handleSettleLastKot = () => {
    if (!lastKotOrder) return;
    onSettleAndPrintBill?.(lastKotOrder.id);
    setFeedback(`Order ${lastKotOrder.orderNumber} marked Paid & ${paperMm}mm Customer Bill printed.`);
    setLastKotOrder(null);
    setTimeout(() => setFeedback(null), 3500);
  };

  const draftBillOrder = useMemo<PosOrder | null>(() => {
    if (!cart.length) return null;
    const mappedNewItems = cart.map((i) => ({
      name: i.name,
      category: menu.find((m) => m.id === i.productId)?.category || 'ITEMS',
      sizeName: i.sizeName,
      qty: i.qty,
      unitPrice: i.unitPrice,
      lineTotal: i.unitPrice * i.qty,
      options: i.extraTopping ? 'Extra Cheese' : undefined,
      note: i.note,
    }));

    if (addingToOrder) {
      const mergedItems = [...addingToOrder.items, ...mappedNewItems];
      const nextSub = (addingToOrder.subtotal || addingToOrder.grandTotal) + subtotal;
      const nextGrand =
        Math.max(0, nextSub - addingToOrder.discount) + addingToOrder.deliveryCharge;
      return {
        ...addingToOrder,
        items: mergedItems,
        subtotal: nextSub,
        grandTotal: nextGrand,
        notes: notes.trim()
          ? addingToOrder.notes
            ? `${addingToOrder.notes} | + ${notes.trim()}`
            : notes.trim()
          : addingToOrder.notes,
      };
    }

    const riderObj = riderId !== '' ? riders.find((r) => r.id === Number(riderId)) || null : null;
    return {
      id: 0,
      orderNumber: 'DRAFT',
      serviceType,
      source: 'POS',
      status: 'Confirmed',
      paymentStatus: 'Unpaid',
      paymentMethod: serviceType === 'DELIVERY' ? 'COD' : 'At counter',
      tableNumber: serviceType === 'DINE_IN' ? tableNumber : undefined,
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      deliveryAddress: deliveryAddress.trim(),
      riderId: riderObj ? riderObj.id : null,
      riderName: riderObj ? riderObj.name : null,
      riderStatus: riderObj ? 'Assigned' : null,
      items: mappedNewItems,
      subtotal,
      discount: safeDiscount,
      deliveryCharge: safeDelivery,
      grandTotal,
      notes: notes.trim(),
      kotSent: false,
      kotPrintCount: 0,
      receiptPrintCount: 0,
      createdAt: formatKarachiBillStamp(),
    };
  }, [
    addingToOrder,
    cart,
    menu,
    riderId,
    riders,
    serviceType,
    tableNumber,
    customerName,
    customerPhone,
    deliveryAddress,
    subtotal,
    safeDiscount,
    safeDelivery,
    grandTotal,
    notes,
  ]);

  const totalItemQty = cart.reduce((s, i) => s + i.qty, 0);

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_390px] xl:grid-cols-[minmax(0,1fr)_424px] items-start">
      <section className="surface-card p-5 lg:p-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
              Menu Catalog
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-mono tabular-nums">{filteredMenu.length}</span> of{' '}
              <span className="font-mono tabular-nums">{menu.length}</span> products · Images saved permanently offline
              {lastSyncedLabel ? ` · Updated ${lastSyncedLabel}` : ''}
              {!isOnline
                ? ` · Offline${pendingSyncCount > 0 ? ` (${pendingSyncCount} queued)` : ''}`
                : pendingSyncCount > 0
                ? ` · Syncing ${pendingSyncCount} offline bill(s)`
                : ''}
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2 w-full sm:w-auto">
            <div className="relative flex-1 sm:w-56">
              <Search
                className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-slate-400 dark:text-zinc-500"
                strokeWidth={1.75}
              />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search pizza, burgers, pasta..."
                aria-label="Search menu items"
                className="input-clean pl-9 pr-12 py-1.5"
              />
              {search && (
                <button
                  type="button"
                  onClick={() => setSearch('')}
                  className="absolute right-2.5 top-1.5 rounded px-1.5 py-0.5 text-[11px] font-medium text-slate-500 hover:bg-slate-100 dark:hover:bg-zinc-800 dark:text-zinc-400 cursor-pointer"
                >
                  Clear
                </button>
              )}
            </div>
            {onSyncMenu && (
              <button
                type="button"
                disabled={syncingMenu}
                onClick={onSyncMenu}
                title="Download updated products and images from agha.pizza"
                className="btn-secondary btn-md shrink-0"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 ${syncingMenu ? 'animate-spin' : ''}`}
                  strokeWidth={1.75}
                />
                <span>{syncingMenu ? 'Refreshing...' : 'Refresh Menu'}</span>
              </button>
            )}
          </div>
        </div>

        {menuSyncNotice && (
          <div className="mt-3 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-50 dark:bg-zinc-950 px-3 py-2 text-xs text-slate-700 dark:text-zinc-300">
            {menuSyncNotice}
          </div>
        )}

        <nav
          aria-label="Menu categories"
          className="mt-4 flex gap-1.5 overflow-x-auto pb-1"
        >
          {categoryList.map(({ name, count }) => {
            const active = category === name;
            const CatIcon = getCategoryIcon(name);
            return (
              <button
                key={name}
                type="button"
                onClick={() => setCategory(name)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#c8172c] font-semibold text-white shadow-[0_2px_6px_-1px_rgba(200,23,44,0.3)]'
                    : 'bg-slate-100 dark:bg-zinc-900 font-medium text-slate-600 dark:text-zinc-300 hover:bg-slate-200/70 dark:hover:bg-zinc-800'
                }`}
              >
                <CatIcon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{name}</span>
                <span
                  className={`font-mono text-[11px] tabular-nums ${
                    active ? 'text-white/85' : 'text-slate-400 dark:text-zinc-500'
                  }`}
                >
                  {count}
                </span>
              </button>
            );
          })}
        </nav>

        {syncingMenu && menu.length === 0 ? (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3">
            {Array.from({ length: 6 }).map((_, idx) => (
              <div
                key={idx}
                className="overflow-hidden rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950 animate-pulse"
              >
                <div className="aspect-[4/3] w-full bg-slate-100 dark:bg-zinc-900" />
                <div className="p-3.5 space-y-2">
                  <div className="h-3 w-16 rounded bg-slate-100 dark:bg-zinc-800" />
                  <div className="h-4 w-3/4 rounded bg-slate-100 dark:bg-zinc-800" />
                  <div className="h-8 w-full rounded bg-slate-100 dark:bg-zinc-800 mt-3" />
                </div>
              </div>
            ))}
          </div>
        ) : filteredMenu.length === 0 ? (
          <div className="mt-6 rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 py-12 px-4 text-center">
            <p className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100">
              No menu items found
            </p>
            <p className="mt-1 text-xs text-slate-500 dark:text-zinc-400">
              Try a different item name or reset your category filter.
            </p>
            <button
              type="button"
              onClick={() => {
                setSearch('');
                setCategory('All');
              }}
              className="btn-secondary btn-md mt-4"
            >
              Show All Products
            </button>
          </div>
        ) : (
          <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-3 h-fit">
            {filteredMenu.map((product, idx) => {
              const activeSize =
                selectedSizes[product.id] || product.sizes?.[0]?.sizeName || 'Small';
              const sizePrice = product.isPizza
                ? product.sizes?.find((s) => s.sizeName === activeSize)?.price || product.basePrice
                : product.basePrice;
              const toppingExtra =
                product.isPizza && extraToppings[product.id] && product.toppingExtraBySize
                  ? product.toppingExtraBySize[activeSize] || 0
                  : 0;
              const displayPrice = sizePrice + toppingExtra;
              const inBillQty = cartQtyByProduct.get(product.id) || 0;

              return (
                <article
                  key={product.id}
                  className="group flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/80 transition-all duration-200 hover:border-slate-300 dark:hover:border-zinc-700 hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.14)] dark:hover:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.55)]"
                >
                  <div>
                    <ProductCardImage
                      src={product.image}
                      fallbackSrc={product.fallbackImage}
                      logoSrc={cachedLogo}
                      alt={`${product.name} · ${product.category}`}
                      category={product.category}
                      eager={idx < 8}
                    />
                    <div className="p-3.5 pb-0">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-[11px] font-medium text-slate-500 dark:text-zinc-400 truncate">
                          {product.category}
                        </span>
                        <span className="font-mono text-sm font-semibold text-[#c8172c] dark:text-red-400 tabular-nums shrink-0">
                          Rs. {displayPrice.toLocaleString()}
                        </span>
                      </div>
                      <h3 className="mt-1 font-display text-[14.5px] font-semibold text-slate-900 dark:text-zinc-100 leading-snug">
                        {product.name}
                      </h3>
                      {product.description && (
                        product.isDeal || product.category.toLowerCase() === 'deals' ? (
                          <div className="mt-1 space-y-0.5 text-[11px] text-slate-600 dark:text-zinc-400">
                            {product.description
                              .split(/[,;\n]+|\s*\+\s*/u)
                              .map((seg) => seg.trim())
                              .filter(Boolean)
                              .slice(0, 5)
                              .map((seg, sIdx) => (
                                <div key={sIdx} className="truncate">
                                  · {seg}
                                </div>
                              ))}
                            {getDealPizzaCount(product) > 0 && (
                              <div className="pt-0.5 text-[10.5px] font-medium text-[#c8172c] dark:text-red-400">
                                Choose {getDealPizzaCount(product)} pizza flavour
                                {getDealPizzaCount(product) > 1 ? 's' : ''} on add
                              </div>
                            )}
                          </div>
                        ) : (
                          <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-zinc-400 line-clamp-1">
                            {product.description}
                          </p>
                        )
                      )}

                      {product.isPizza && product.sizes && (
                        <div className="mt-2.5 space-y-2">
                          <select
                            value={activeSize}
                            onChange={(e) =>
                              setSelectedSizes((prev) => ({
                                ...prev,
                                [product.id]: e.target.value,
                              }))
                            }
                            aria-label={`${product.name} size`}
                            className="w-full rounded-lg border border-slate-200 dark:border-zinc-700 bg-slate-50/70 dark:bg-zinc-900 px-2.5 py-1.5 text-xs text-slate-900 dark:text-zinc-100 focus:border-[#c8172c] focus:outline-none"
                          >
                            {product.sizes.map((s) => (
                              <option key={s.sizeName} value={s.sizeName}>
                                {s.sizeName} · Rs. {s.price}
                              </option>
                            ))}
                          </select>

                          <label className="flex items-center gap-2 text-xs text-slate-600 dark:text-zinc-400 cursor-pointer">
                            <input
                              type="checkbox"
                              checked={Boolean(extraToppings[product.id])}
                              onChange={(e) =>
                                setExtraToppings((prev) => ({
                                  ...prev,
                                  [product.id]: e.target.checked,
                                }))
                              }
                              className="rounded border-slate-300 dark:border-zinc-700"
                            />
                            <span>
                              Extra Cheese (+Rs. {product.toppingExtraBySize?.[activeSize] || 0})
                            </span>
                          </label>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 pt-3">
                    <button
                      type="button"
                      onClick={() => addProductToCart(product)}
                      className={`btn-md w-full ${inBillQty > 0 ? 'btn-primary' : 'btn-dark'}`}
                    >
                      <Plus className="h-3.5 w-3.5" strokeWidth={1.75} />
                      <span>
                        {inBillQty > 0 ? `Add More · ${inBillQty} in bill` : 'Add to Bill'}
                      </span>
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        )}
      </section>

      {/* Clean VIP Bill Ticket Panel */}
      <aside className="surface-card flex flex-col justify-between overflow-hidden h-fit lg:sticky lg:top-[76px]">
        {/* Crisp Ticket Header */}
        <div className="border-b border-slate-200/80 dark:border-zinc-800 bg-slate-50/80 dark:bg-zinc-950/70 px-5 py-3.5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#c8172c] text-white shadow-[0_2px_8px_-1px_rgba(200,23,44,0.45)]">
              <Receipt className="h-4 w-4" strokeWidth={1.75} />
            </span>
            <div className="min-w-0">
              <h2 className="font-display text-[15px] font-bold text-slate-900 dark:text-zinc-50 leading-tight">
                {addingToOrder ? `Add to ${addingToOrder.orderNumber}` : 'Bill Ticket'}
              </h2>
              <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 tabular-nums truncate">
                <span className="font-mono font-medium">{totalItemQty}</span>{' '}
                {addingToOrder ? 'new item' : 'item'}
                {totalItemQty === 1 ? '' : 's'} ·{' '}
                {addingToOrder
                  ? addingToOrder.serviceType === 'DINE_IN'
                    ? `Table ${addingToOrder.tableNumber || '1'}`
                    : addingToOrder.serviceType === 'PICKUP'
                    ? 'Takeaway'
                    : 'Delivery'
                  : serviceType === 'DINE_IN'
                  ? `Table ${tableNumber}`
                  : serviceType === 'PICKUP'
                  ? 'Takeaway'
                  : 'Delivery'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {cart.length > 0 && (
              <>
                <button
                  type="button"
                  onClick={() => setPreviewOpen(true)}
                  title={`Preview ${paperMm}mm Bill`}
                  className="btn-secondary btn-sm px-2.5"
                >
                  <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Preview</span>
                </button>
                <button
                  type="button"
                  onClick={() => setCart([])}
                  title="Clear current items"
                  className="btn-secondary btn-sm px-2.5 text-slate-500 hover:text-red-600 dark:hover:text-red-400"
                >
                  Clear
                </button>
              </>
            )}
          </div>
        </div>

        <div className="p-5 space-y-4">
          {/* Adding to Existing Order Banner */}
          {addingToOrder && (
            <div className="rounded-xl border border-[#c8172c]/35 bg-[#c8172c]/[0.06] dark:bg-[#c8172c]/15 p-3 space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-[#c8172c] dark:text-red-300">
                    <PlusCircle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">
                      Adding Items to {addingToOrder.orderNumber}
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-slate-700 dark:text-zinc-300 tabular-nums">
                    {addingToOrder.serviceType === 'DINE_IN'
                      ? `Table ${addingToOrder.tableNumber || '1'}`
                      : addingToOrder.serviceType === 'PICKUP'
                      ? 'Takeaway'
                      : 'Delivery'}{' '}
                    · {addingToOrder.customerName} · Existing:{' '}
                    <span className="font-mono font-semibold">
                      {addingToOrder.items.length} item(s) (Rs. {addingToOrder.grandTotal.toLocaleString()})
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onSelectAddingOrder?.(null)}
                  className="btn-secondary btn-sm px-2 py-1 text-[11px] shrink-0"
                >
                  Cancel
                </button>
              </div>
              <div className="text-[11px] text-slate-500 dark:text-zinc-400 line-clamp-2 border-t border-[#c8172c]/15 pt-1.5">
                Current:{' '}
                {addingToOrder.items
                  .map((it) => `${it.qty}x ${it.name}${it.sizeName ? ` (${it.sizeName})` : ''}`)
                  .join(', ')}
              </div>
            </div>
          )}

          {/* Active KOT Quick-Settle Banner (Bill later without duplicate DB save) */}
          {!addingToOrder && lastKotOrder && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-800/80 bg-amber-50/90 dark:bg-amber-950/40 p-3 space-y-2.5">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5 text-xs font-semibold text-amber-900 dark:text-amber-200">
                    <ChefHat className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    <span className="truncate">
                      KOT Sent · {lastKotOrder.orderNumber} Saved in DB
                    </span>
                  </div>
                  <div className="mt-0.5 text-[11px] text-amber-800/85 dark:text-amber-300/85 tabular-nums">
                    {lastKotOrder.serviceType === 'DINE_IN'
                      ? `Table ${lastKotOrder.tableNumber || '1'}`
                      : lastKotOrder.serviceType === 'PICKUP'
                      ? 'Takeaway'
                      : 'Delivery'}{' '}
                    · {lastKotOrder.customerName} ·{' '}
                    <span className="font-mono font-semibold">
                      Rs. {lastKotOrder.grandTotal.toLocaleString()}
                    </span>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => setLastKotOrder(null)}
                  aria-label="Dismiss KOT banner"
                  className="rounded p-1 text-amber-700/70 hover:bg-amber-200/50 dark:text-amber-300/70 dark:hover:bg-amber-900/50 cursor-pointer"
                >
                  <X className="h-3.5 w-3.5" strokeWidth={1.75} />
                </button>
              </div>
              <div className="grid grid-cols-[1fr_auto] gap-2">
                <button
                  type="button"
                  onClick={handleSettleLastKot}
                  className="btn-primary btn-sm w-full"
                >
                  <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                  <span>Mark Paid &amp; Print ({lastKotOrder.orderNumber})</span>
                </button>
                {onSelectAddingOrder && (
                  <button
                    type="button"
                    onClick={() => onSelectAddingOrder(lastKotOrder)}
                    className="btn-secondary btn-sm px-2.5"
                    title="Add more products to this order"
                  >
                    <PlusCircle className="h-3.5 w-3.5" strokeWidth={1.75} />
                    <span>Add Items</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {feedback && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200">
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{feedback}</span>
            </div>
          )}

          {/* Service Type & Customer Controls (hidden when adding items to an existing order) */}
          {!addingToOrder && (
            <div className="space-y-2.5">
              {activeOrders.length > 0 && onSelectAddingOrder && (
                <select
                  value=""
                  onChange={(e) => {
                    const id = Number(e.target.value);
                    const target = activeOrders.find((o) => o.id === id) || null;
                    if (target) onSelectAddingOrder(target);
                  }}
                  aria-label="Add items to an existing open order"
                  className="input-clean py-1.5 text-xs bg-slate-50/80 dark:bg-zinc-900"
                >
                  <option value="">+ Add items to an existing order ({activeOrders.length} active)...</option>
                  {activeOrders.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.orderNumber} ·{' '}
                      {o.serviceType === 'DINE_IN'
                        ? `Table ${o.tableNumber || '1'}`
                        : o.serviceType === 'PICKUP'
                        ? 'Takeaway'
                        : 'Delivery'}{' '}
                      · {o.customerName} (Rs. {o.grandTotal.toLocaleString()})
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-1">
                {([
                  ['DINE_IN', 'Dine-in'],
                  ['PICKUP', 'Takeaway'],
                  ['DELIVERY', 'Delivery'],
                ] as [OrderServiceType, string][]).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setServiceType(id)}
                    className={`rounded-md py-1.5 text-xs font-semibold transition-all whitespace-nowrap cursor-pointer ${
                      serviceType === id
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {serviceType === 'DINE_IN' && (
                <select
                  value={tableNumber}
                  onChange={(e) => setTableNumber(e.target.value)}
                  aria-label="Table Number"
                  className="input-clean py-1.5 text-xs"
                >
                  {AGHA_TABLES.map((t) => (
                    <option key={t} value={t}>
                      Table {t}
                    </option>
                  ))}
                </select>
              )}

              <div className="grid grid-cols-2 gap-2">
                <input
                  type="tel"
                  value={customerPhone}
                  onChange={(e) => setCustomerPhone(e.target.value)}
                  placeholder="Phone (0318...)"
                  aria-label="Customer phone"
                  className="input-clean py-1.5 font-mono text-xs"
                />
                <input
                  type="text"
                  value={customerName}
                  onChange={(e) => setCustomerName(e.target.value)}
                  placeholder="Customer name"
                  aria-label="Customer name"
                  className="input-clean py-1.5 text-xs"
                />
              </div>

              {matchedCustomer && matchedCustomer.name !== customerName && (
                <button
                  type="button"
                  onClick={() => handlePickupCustomer(matchedCustomer)}
                  className="flex w-full items-center justify-between rounded-lg border border-blue-200 dark:border-blue-900 bg-blue-50 dark:bg-blue-950/50 px-3 py-2 text-left text-xs text-blue-900 dark:text-blue-200 cursor-pointer"
                >
                  <span className="inline-flex items-center gap-1.5 font-medium truncate">
                    <UserCheck className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                    Use saved: {matchedCustomer.name}
                  </span>
                  <span className="font-mono shrink-0 ml-2">Pick Address</span>
                </button>
              )}

              {serviceType === 'DELIVERY' && (
                <div className="space-y-2">
                  <textarea
                    rows={2}
                    value={deliveryAddress}
                    onChange={(e) => setDeliveryAddress(e.target.value)}
                    placeholder="Delivery address (auto-saved)..."
                    aria-label="Delivery address"
                    className="input-clean py-1.5 text-xs"
                  />
                  <select
                    value={riderId}
                    onChange={(e) =>
                      setRiderId(e.target.value === '' ? '' : Number(e.target.value))
                    }
                    aria-label="Assign Delivery Rider"
                    className="input-clean py-1.5 text-xs"
                  >
                    <option value="">Assign rider now or later in Queue</option>
                    {riders
                      .filter((r) => r.active)
                      .map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.name} · {r.phone}
                        </option>
                      ))}
                  </select>
                </div>
              )}
            </div>
          )}

          {/* Hairline-Separated Cart Items (Clean, Zero Nested Boxes) */}
          <div className="border-t border-slate-100 dark:border-zinc-800 pt-3">
            {!cart.length ? (
              <p className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 py-7 text-center text-xs text-slate-500 dark:text-zinc-400">
                Select products from the menu to start a bill ticket.
              </p>
            ) : (
              <div className="max-h-56 divide-y divide-slate-100 dark:divide-zinc-800/80 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2 py-2.5 text-xs first:pt-0.5 last:pb-0.5"
                  >
                    <div className="min-w-0 flex-1">
                      <div className="font-semibold text-slate-900 dark:text-zinc-100 truncate">
                        {item.name}
                      </div>
                      <div className="mt-0.5 text-[11px] text-slate-500 dark:text-zinc-400 tabular-nums">
                        {[
                          item.sizeName,
                          item.extraTopping ? 'Extra Cheese' : null,
                          `Rs. ${item.unitPrice.toLocaleString()}`,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </div>
                      {item.note && (
                        <div className="mt-0.5 text-[10.5px] font-medium text-[#c8172c] dark:text-red-400 truncate">
                          {item.note}
                        </div>
                      )}
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, -1)}
                        aria-label="Decrease quantity"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <span className="w-5 text-center font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, 1)}
                        aria-label="Increase quantity"
                        className="inline-flex h-6 w-6 items-center justify-center rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="w-[66px] text-right font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                      Rs. {(item.unitPrice * item.qty).toLocaleString()}
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.key, -item.qty)}
                      aria-label="Remove item"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Compact Discount, Delivery Fee & Kitchen Note */}
          <div className="border-t border-slate-100 dark:border-zinc-800 pt-3 space-y-2.5">
            {addingToOrder ? (
              <div>
                <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                  Add-On Kitchen Note (optional)
                </label>
                <input
                  type="text"
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Extra spicy, serve fast..."
                  className="input-clean py-1.5 text-xs"
                />
              </div>
            ) : (
              <>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                      Discount (Rs.)
                    </label>
                    <input
                      type="number"
                      min={0}
                      value={discount}
                      onChange={(e) => setDiscount(Number(e.target.value) || 0)}
                      className="input-clean py-1.5 font-mono text-xs tabular-nums"
                    />
                  </div>
                  {serviceType === 'DELIVERY' ? (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                        Delivery Fee (Rs.)
                      </label>
                      <input
                        type="number"
                        min={0}
                        value={deliveryCharge}
                        onChange={(e) => setDeliveryCharge(Number(e.target.value) || 0)}
                        className="input-clean py-1.5 font-mono text-xs tabular-nums"
                      />
                    </div>
                  ) : (
                    <div>
                      <label className="block text-[11px] font-medium text-slate-500 dark:text-zinc-400 mb-1">
                        Kitchen Note
                      </label>
                      <input
                        type="text"
                        value={notes}
                        onChange={(e) => setNotes(e.target.value)}
                        placeholder="Spicy, no onion..."
                        className="input-clean py-1.5 text-xs"
                      />
                    </div>
                  )}
                </div>

                {serviceType === 'DELIVERY' && (
                  <input
                    type="text"
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="Kitchen / rider note (optional)"
                    aria-label="Kitchen or rider note"
                    className="input-clean py-1.5 text-xs"
                  />
                )}
              </>
            )}

            <div className="surface-subtle px-3.5 py-3 space-y-1.5 text-xs">
              {addingToOrder ? (
                <>
                  <div className="flex justify-between text-slate-600 dark:text-zinc-400">
                    <span>Existing Bill ({addingToOrder.orderNumber})</span>
                    <span className="font-mono tabular-nums">
                      Rs. {addingToOrder.grandTotal.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between text-[#c8172c] dark:text-red-400 font-medium">
                    <span>Adding New Items</span>
                    <span className="font-mono tabular-nums">
                      +Rs. {subtotal.toLocaleString()}
                    </span>
                  </div>
                  <div className="flex justify-between border-t border-slate-200/80 dark:border-zinc-800 pt-2 text-base font-bold text-slate-900 dark:text-zinc-50">
                    <span>Updated Net Total</span>
                    <span className="font-mono tabular-nums">
                      Rs. {(addingToOrder.grandTotal + subtotal).toLocaleString()}
                    </span>
                  </div>
                </>
              ) : (
                <>
                  <div className="flex justify-between text-slate-600 dark:text-zinc-400">
                    <span>Subtotal</span>
                    <span className="font-mono tabular-nums">Rs. {subtotal.toLocaleString()}</span>
                  </div>
                  {safeDiscount > 0 && (
                    <div className="flex justify-between text-emerald-700 dark:text-emerald-400">
                      <span>Discount</span>
                      <span className="font-mono tabular-nums">
                        -Rs. {safeDiscount.toLocaleString()}
                      </span>
                    </div>
                  )}
                  {safeDelivery > 0 && (
                    <div className="flex justify-between text-slate-600 dark:text-zinc-400">
                      <span>Delivery</span>
                      <span className="font-mono tabular-nums">
                        Rs. {safeDelivery.toLocaleString()}
                      </span>
                    </div>
                  )}
                  <div className="flex justify-between border-t border-slate-200/80 dark:border-zinc-800 pt-2 text-base font-bold text-slate-900 dark:text-zinc-50">
                    <span>Net Total</span>
                    <span className="font-mono tabular-nums">Rs. {grandTotal.toLocaleString()}</span>
                  </div>
                </>
              )}
            </div>
          </div>

          {/* Separate Action Buttons: Send KOT vs Print Bill (or Add Items mode) */}
          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            {addingToOrder ? (
              <>
                <button
                  type="button"
                  disabled={!cart.length}
                  onClick={() => submitAddItems('kot')}
                  className="btn-kitchen h-11 px-3 text-xs sm:text-[13px] w-full"
                >
                  <ChefHat className="h-4 w-4" strokeWidth={1.75} />
                  <span>Add &amp; Print KOT</span>
                </button>
                <button
                  type="button"
                  disabled={!cart.length}
                  onClick={() => submitAddItems('receipt')}
                  className="btn-primary h-11 px-3 text-xs sm:text-[13px] w-full"
                >
                  <Printer className="h-4 w-4" strokeWidth={1.75} />
                  <span>Add &amp; Print Bill</span>
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  disabled={!cart.length}
                  onClick={() => submitOrderWithMode('kot')}
                  className="btn-kitchen h-11 px-3 text-xs sm:text-[13px] w-full"
                >
                  <ChefHat className="h-4 w-4" strokeWidth={1.75} />
                  <span>Send KOT</span>
                </button>
                <button
                  type="button"
                  disabled={!cart.length}
                  onClick={() => submitOrderWithMode('receipt')}
                  className="btn-primary h-11 px-3 text-xs sm:text-[13px] w-full"
                >
                  <Printer className="h-4 w-4" strokeWidth={1.75} />
                  <span>Print Bill</span>
                </button>
              </>
            )}
          </div>
        </div>
      </aside>

      <BillPreviewModal
        order={previewOpen ? draftBillOrder : null}
        settings={settings}
        isDraft
        onClose={() => setPreviewOpen(false)}
        onConfirmAndPrint={() =>
          addingToOrder ? submitAddItems('receipt') : submitOrderWithMode('receipt')
        }
      />

      {flavourPicker && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 p-4 backdrop-blur-[1px]">
          <div className="w-full max-w-md rounded-2xl border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900 p-5 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-zinc-50">
                  Select Deal Pizza Flavours
                </h3>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                  {flavourPicker.product.name} · Choose {flavourPicker.count} pizza flavour
                  {flavourPicker.count > 1 ? 's' : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setFlavourPicker(null)}
                aria-label="Close flavour selector"
                className="rounded-lg p-1 text-slate-400 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
              >
                <X className="h-4 w-4" strokeWidth={1.75} />
              </button>
            </div>

            <div className="space-y-3 max-h-72 overflow-y-auto pr-1">
              {flavourPicker.chosen.map((selectedName, idx) => (
                <div key={idx}>
                  <label className="block text-xs font-semibold text-slate-700 dark:text-zinc-300 mb-1">
                    Pizza {idx + 1} Flavour
                  </label>
                  <select
                    value={selectedName}
                    onChange={(e) => {
                      const val = e.target.value;
                      setFlavourPicker((prev) => {
                        if (!prev) return null;
                        const next = [...prev.chosen];
                        next[idx] = val;
                        return { ...prev, chosen: next };
                      });
                    }}
                    className="input-clean py-2 text-xs"
                  >
                    {pizzaFlavours.map((pf) => (
                      <option key={pf.id} value={pf.name}>
                        {pf.name}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-end gap-2 border-t border-slate-100 dark:border-zinc-800 pt-3">
              <button
                type="button"
                onClick={() => setFlavourPicker(null)}
                className="btn-secondary btn-md"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  const note = `Flavours: ${flavourPicker.chosen.join(', ')}`;
                  commitProductToCart(flavourPicker.product, note);
                  setFlavourPicker(null);
                }}
                className="btn-primary btn-md"
              >
                <Plus className="h-4 w-4" strokeWidth={1.75} />
                <span>Add Deal to Bill</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
