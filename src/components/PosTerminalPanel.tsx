import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Clock,
  Coffee,
  CupSoda,
  Eye,
  Flame,
  Minus,
  Pizza,
  Plus,
  Printer,
  Receipt,
  RefreshCw,
  Sandwich,
  Search,
  Soup,
  Trash2,
  UserCheck,
  UtensilsCrossed,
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
import { resolveCachedProductImageUrl, useCachedLogo } from '../utils/imageCache';
import { formatKarachiBillStamp, useKarachiClock } from '../utils/karachiTime';
import { BillPreviewModal } from './BillPreviewModal';

function getCategoryIcon(cat: string) {
  const c = cat.toLowerCase();
  if (c === 'all') return UtensilsCrossed;
  if (c.includes('pizza')) return Pizza;
  if (c.includes('burger') || c.includes('sandwich')) return Sandwich;
  if (c.includes('fries') || c.includes('appetizer')) return Flame;
  if (c.includes('pasta')) return Soup;
  if (c.includes('tea') || c.includes('chai')) return Coffee;
  if (c.includes('beverage') || c.includes('drink')) return CupSoda;
  return UtensilsCrossed;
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
  const [stage, setStage] = useState<'primary' | 'fallback' | 'logo'>(() =>
    src ? 'primary' : fallbackSrc ? 'fallback' : 'logo'
  );
  const [cachedPrimarySrc, setCachedPrimarySrc] = useState<string | undefined>(src);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    let active = true;
    let objectUrlToRevoke: string | null = null;
    setCachedPrimarySrc(src);
    if (src) {
      void resolveCachedProductImageUrl(src).then((resolved) => {
        if (!active) {
          if (resolved && resolved.startsWith('blob:')) URL.revokeObjectURL(resolved);
          return;
        }
        if (resolved) {
          if (resolved.startsWith('blob:')) objectUrlToRevoke = resolved;
          setCachedPrimarySrc(resolved);
        }
      });
    }
    return () => {
      active = false;
      if (objectUrlToRevoke) URL.revokeObjectURL(objectUrlToRevoke);
    };
  }, [src]);

  // Reset image load state when product image URL updates (e.g. Refresh Products & Images)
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
    <div className="relative aspect-[4/3] w-full overflow-hidden bg-slate-100 dark:bg-zinc-900 border-b border-slate-200/70 dark:border-zinc-800">
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 flex items-center justify-center bg-slate-100 dark:bg-zinc-900 animate-pulse"
        >
          <CatIcon className="h-6 w-6 text-slate-300 dark:text-zinc-700" strokeWidth={1.5} />
        </div>
      )}
      <img
        key={resolvedSrc}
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
        className={`h-full w-full transition-all duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${
          isSvgOrLogo
            ? 'object-contain p-5 bg-white dark:bg-zinc-900/90'
            : 'object-cover group-hover:scale-[1.03]'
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
    autoPrint: boolean;
    items: CartItem[];
  }) => void;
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
  onSyncMenu,
  syncingMenu,
  lastSyncedLabel,
  menuSyncNotice,
  onCreateOrder,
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
  const [autoPrint, setAutoPrint] = useState(true);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [previewOpen, setPreviewOpen] = useState(false);
  const cachedLogo = useCachedLogo();
  const karachiClock = useKarachiClock();

  const categoryList = useMemo(() => {
    const counts = new Map<string, number>();
    for (const item of menu) {
      counts.set(item.category, (counts.get(item.category) || 0) + 1);
    }
    return [
      { name: 'All', count: menu.length },
      ...Array.from(counts.entries()).map(([name, count]) => ({ name, count })),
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

  const addProductToCart = (product: MenuProduct) => {
    const sizeName = product.isPizza
      ? selectedSizes[product.id] || product.sizes?.[0]?.sizeName || 'Small'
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
    const key = `${product.id}-${sizeName || 'std'}-${hasTopping ? 'top' : 'plain'}`;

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
          unitPrice,
          qty: 1,
        },
      ];
    });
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

  const handleSubmitOrder = () => {
    if (!cart.length) {
      setFeedback('Add at least one menu item before creating the order.');
      return;
    }
    if (serviceType === 'DELIVERY' && !deliveryAddress.trim()) {
      setFeedback('Enter or pick up a delivery address first.');
      return;
    }
    onCreateOrder({
      serviceType,
      tableNumber: serviceType === 'DINE_IN' ? tableNumber : undefined,
      customerName: customerName.trim() || 'Walk-in Customer',
      customerPhone: customerPhone.trim(),
      deliveryAddress: deliveryAddress.trim(),
      riderId: serviceType === 'DELIVERY' && riderId !== '' ? Number(riderId) : null,
      discount: safeDiscount,
      deliveryCharge: safeDelivery,
      notes: notes.trim(),
      paidNow: false,
      autoPrint,
      items: cart,
    });
    setCart([]);
    setDiscount(0);
    setNotes('');
    setCustomerPhone('');
    setCustomerName('');
    setDeliveryAddress('');
    setRiderId('');
    onClearPrefill?.();
    setFeedback(
      !isOnline
        ? 'Bill saved offline & queued to auto-sync to agha.pizza DB when internet returns.'
        : autoPrint
        ? 'Order saved and sent to PC Auto-Print Queue (KOT + Customer Bill).'
        : 'Order saved to Cashier Queue.'
    );
    setTimeout(() => setFeedback(null), 3500);
  };

  const draftBillOrder = useMemo<PosOrder | null>(() => {
    if (!cart.length) return null;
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
      items: cart.map((i) => ({
        name: i.name,
        category: menu.find((m) => m.id === i.productId)?.category || 'ITEMS',
        sizeName: i.sizeName,
        qty: i.qty,
        unitPrice: i.unitPrice,
        lineTotal: i.unitPrice * i.qty,
        options: i.extraTopping ? 'Extra Cheese' : undefined,
        note: i.note,
      })),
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
    cart,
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

  return (
    <div className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,1fr)_380px] xl:grid-cols-[minmax(0,1fr)_416px] items-start">
      <section className="surface-card p-5 lg:p-6 min-w-0">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-4">
          <div>
            <h1 className="text-xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
              Agha POS Menu
            </h1>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
              <span className="font-mono tabular-nums">{filteredMenu.length}</span> of{' '}
              <span className="font-mono tabular-nums">{menu.length}</span> products cached
              {lastSyncedLabel ? ` · Synced ${lastSyncedLabel}` : ''}
              {!isOnline
                ? ` · Offline mode${pendingSyncCount > 0 ? ` (${pendingSyncCount} pending DB sync)` : ''}`
                : pendingSyncCount > 0
                ? ` · Syncing ${pendingSyncCount} offline bill(s)...`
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
                <span>{syncingMenu ? 'Refreshing...' : 'Refresh Products'}</span>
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
                  key={`${product.id}-${product.image || ''}`}
                  className="group flex flex-col justify-between overflow-hidden rounded-xl border border-slate-200/80 dark:border-zinc-800 bg-white dark:bg-zinc-950/80 transition-all duration-200 hover:border-slate-300 dark:hover:border-zinc-700 hover:shadow-[0_10px_24px_-10px_rgba(15,23,42,0.14)] dark:hover:shadow-[0_12px_28px_-10px_rgba(0,0,0,0.55)]"
                >
                  <div>
                    <ProductCardImage
                      src={product.image}
                      fallbackSrc={product.fallbackImage}
                      logoSrc={cachedLogo}
                      alt={`${product.name} · ${product.category}`}
                      category={product.category}
                      eager={idx < 6}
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
                        <p className="mt-0.5 text-[11.5px] text-slate-500 dark:text-zinc-400 line-clamp-1">
                          {product.description}
                        </p>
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

      <aside className="surface-card flex flex-col justify-between overflow-hidden h-fit lg:sticky lg:top-5">
        <div className="border-b border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 px-5 py-3.5 space-y-2">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#c8172c]/10 dark:bg-[#c8172c]/20 text-[#c8172c] dark:text-red-400">
                <Receipt className="h-4 w-4" strokeWidth={1.75} />
              </span>
              <div className="min-w-0">
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-50 leading-tight">
                  Bill Ticket
                </h2>
                <p className="text-[11.5px] text-slate-500 dark:text-zinc-400 tabular-nums">
                  <span className="font-mono font-medium">
                    {cart.reduce((s, i) => s + i.qty, 0)}
                  </span>{' '}
                  items ·{' '}
                  {serviceType === 'DINE_IN'
                    ? `Table ${tableNumber}`
                    : serviceType === 'PICKUP'
                    ? 'Takeaway'
                    : 'Delivery'}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {cart.length > 0 && (
                <>
                  <span className="font-mono text-sm font-bold text-slate-900 dark:text-zinc-100 tabular-nums">
                    Rs. {grandTotal.toLocaleString()}
                  </span>
                  <button
                    type="button"
                    onClick={() => setCart([])}
                    className="btn-secondary btn-sm"
                  >
                    Clear
                  </button>
                </>
              )}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 border-t border-slate-200/60 dark:border-zinc-800/80 pt-2 text-[11px] text-slate-500 dark:text-zinc-400">
            <span className="inline-flex items-center gap-1.5 font-mono tabular-nums text-slate-700 dark:text-zinc-300">
              <Clock className="h-3.5 w-3.5 text-[#c8172c] shrink-0" strokeWidth={1.75} />
              <span>{karachiClock.timeStr} PKT</span>
            </span>
            <span className="font-mono tabular-nums">{karachiClock.dateStr} · Karachi</span>
          </div>
        </div>

        <div className="p-5 space-y-4">
          {feedback && (
            <div className="flex items-center gap-2 rounded-lg border border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/60 px-3 py-2 text-xs text-emerald-900 dark:text-emerald-200">
              <Check className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
              <span>{feedback}</span>
            </div>
          )}

          {/* Step 1: Order & Customer */}
          <div className="space-y-2.5">
            <div className="text-[11px] font-semibold tracking-wide text-slate-400 dark:text-zinc-500">
              1. Order &amp; Customer
            </div>

            <div className="grid grid-cols-3 gap-1 rounded-lg border border-slate-200/70 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-1">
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
                  placeholder="Delivery address (saved automatically)..."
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

          {/* Step 2: Bill Items */}
          <div className="border-t border-slate-100 dark:border-zinc-800 pt-3.5 space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-zinc-300">
                2. Bill Items
              </span>
              {cart.length > 0 && (
                <span className="font-mono text-[11px] text-slate-400 dark:text-zinc-500 tabular-nums">
                  {cart.length} line{cart.length > 1 ? 's' : ''}
                </span>
              )}
            </div>
            {!cart.length ? (
              <p className="rounded-xl border border-dashed border-slate-200 dark:border-zinc-800 bg-slate-50/50 dark:bg-zinc-950/40 py-6 text-center text-xs text-slate-500 dark:text-zinc-400">
                Tap any menu product to add it to this bill ticket.
              </p>
            ) : (
              <div className="max-h-56 space-y-2 overflow-y-auto pr-1">
                {cart.map((item) => (
                  <div
                    key={item.key}
                    className="flex items-center justify-between gap-2.5 rounded-xl border border-slate-100 dark:border-zinc-800/90 bg-slate-50/70 dark:bg-zinc-950/60 px-3 py-2 text-xs"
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
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, -1)}
                        aria-label="Decrease quantity"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Minus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                      <span className="w-6 text-center font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                        {item.qty}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateCartQty(item.key, 1)}
                        aria-label="Increase quantity"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-200 dark:border-zinc-700 bg-white dark:bg-zinc-900 text-slate-700 dark:text-zinc-200 hover:bg-slate-100 dark:hover:bg-zinc-800 cursor-pointer"
                      >
                        <Plus className="h-3 w-3" strokeWidth={1.75} />
                      </button>
                    </div>
                    <div className="w-[70px] text-right font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                      Rs. {(item.unitPrice * item.qty).toLocaleString()}
                    </div>
                    <button
                      type="button"
                      onClick={() => updateCartQty(item.key, -item.qty)}
                      aria-label="Remove item"
                      className="inline-flex h-7 w-7 items-center justify-center rounded-md text-slate-400 hover:bg-red-50 dark:hover:bg-red-950/40 hover:text-red-600 cursor-pointer"
                    >
                      <Trash2 className="h-3.5 w-3.5" strokeWidth={1.75} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Step 3: Totals & Print */}
          <div className="border-t border-slate-100 dark:border-zinc-800 pt-3 space-y-3">
            <div className="text-[11px] font-semibold tracking-wide text-slate-400 dark:text-zinc-500">
              3. Totals &amp; Print
            </div>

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

            <div className="surface-subtle p-3.5 space-y-1.5 text-xs">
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
            </div>

            <label className="flex items-center gap-2.5 rounded-lg border border-slate-200/80 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 px-3 py-2 text-xs text-slate-700 dark:text-zinc-300 cursor-pointer">
              <input
                type="checkbox"
                checked={autoPrint}
                onChange={(e) => setAutoPrint(e.target.checked)}
              />
              <span>Auto-print KOT + 80mm Customer Bill</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={!cart.length}
              onClick={() => setPreviewOpen(true)}
              className="btn-success btn-md h-10 w-full"
            >
              <Eye className="h-4 w-4" strokeWidth={1.75} />
              <span>Preview Bill</span>
            </button>
            <button
              type="button"
              onClick={handleSubmitOrder}
              className="btn-primary btn-md h-10 w-full"
            >
              <Printer className="h-4 w-4" strokeWidth={1.75} />
              <span>Create &amp; Print</span>
            </button>
          </div>
        </div>
      </aside>

      <BillPreviewModal
        order={previewOpen ? draftBillOrder : null}
        settings={settings}
        isDraft
        onClose={() => setPreviewOpen(false)}
        onConfirmAndPrint={handleSubmitOrder}
      />
    </div>
  );
}
