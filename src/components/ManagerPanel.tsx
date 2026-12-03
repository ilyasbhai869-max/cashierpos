import { ChangeEvent, FormEvent, useMemo, useState } from 'react';
import {
  Bike,
  Check,
  CheckCircle2,
  Coins,
  Eye,
  ImagePlus,
  Lock,
  Plus,
  Printer,
  Search,
  ShieldCheck,
  Tag,
  TrendingUp,
  Unlock,
  UserPlus,
  Users,
  Utensils,
} from 'lucide-react';
import {
  MenuProduct,
  PosOrder,
  ProductSize,
  StaffAccountRecord,
} from '../types/pos';
import { useCachedLogo } from '../utils/imageCache';
import { formatKarachiOrderTime } from '../utils/karachiTime';

interface ManagerPanelProps {
  orders: PosOrder[];
  menu: MenuProduct[];
  categories: string[];
  staffList: StaffAccountRecord[];
  serverUrl: string;
  bridgeToken: string;
  currentRole: string;
  onCreateStaff: (payload: {
    username: string;
    password: string;
    role: 'Cashier' | 'Rider' | 'Waiter' | 'Manager';
    displayName: string;
    phone: string;
  }) => Promise<{ ok: boolean; message: string }>;
  onToggleStaff: (staffId: number) => Promise<void>;
  onUploadProductImage: (
    name: string,
    dataUrl: string
  ) => Promise<{ ok: boolean; imagePath?: string; imageUrl?: string; error?: string }>;
  onSaveProduct: (payload: {
    productId?: number;
    dealId?: number;
    isDeal?: boolean;
    name: string;
    category: string;
    description: string;
    basePrice: number;
    isPizza: boolean;
    image?: string;
    sizes?: ProductSize[];
  }) => Promise<{ ok: boolean; message: string }>;
  onPreviewBill?: (order: PosOrder) => void;
  onPrintOrder?: (order: PosOrder, kind: 'kot' | 'receipt') => void;
  shopIsOpen?: boolean;
  onToggleShopOpen?: (nextOpen: boolean) => Promise<{ ok: boolean; message: string }>;
}

type ManagerSubTab = 'earnings' | 'staff' | 'menu';

async function readFileAsResizedDataUrl(file: File): Promise<string> {
  const rawDataUrl = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error('Could not read file'));
    reader.readAsDataURL(file);
  });

  // Resize large photos cleanly to <= 900px max edge for fast POS & Waiter App loading
  try {
    const img = new Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = rawDataUrl;
    });
    const maxEdge = 900;
    const scale = Math.min(1, maxEdge / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return rawDataUrl;
    ctx.drawImage(img, 0, 0, w, h);
    return canvas.toDataURL('image/webp', 0.86);
  } catch {
    return rawDataUrl;
  }
}

export function ManagerPanel({
  orders,
  menu,
  categories,
  staffList,
  currentRole,
  onCreateStaff,
  onToggleStaff,
  onUploadProductImage,
  onSaveProduct,
  onPreviewBill,
  onPrintOrder,
  shopIsOpen = true,
  onToggleShopOpen,
}: ManagerPanelProps) {
  const logoSrc = useCachedLogo();
  const [subTab, setSubTab] = useState<ManagerSubTab>('earnings');
  const [notice, setNotice] = useState<{ ok: boolean; text: string } | null>(null);
  const [shopLockBusy, setShopLockBusy] = useState(false);
  const isManagerRole = /^(manager|super\s*admin|admin)$/i.test(currentRole.trim());

  // Channel earnings breakdown
  const [earningsChannelFilter, setEarningsChannelFilter] = useState<
    'ALL' | 'ONLINE' | 'OFFLINE' | 'WAITER'
  >('ALL');

  const channelStats = useMemo(() => {
    const calc = (list: PosOrder[]) => ({
      count: list.length,
      gross: list.reduce((s, o) => s + o.grandTotal, 0),
      collected: list
        .filter((o) => o.paymentStatus === 'Paid')
        .reduce((s, o) => s + o.grandTotal, 0),
      pending: list
        .filter((o) => o.paymentStatus !== 'Paid')
        .reduce((s, o) => s + o.grandTotal, 0),
    });

    const onlineOrders = orders.filter(
      (o) => o.source === 'WEB' || o.source === 'MOBILE_APP' || o.source === 'WHATSAPP'
    );
    const offlineOrders = orders.filter((o) => o.source === 'POS');
    const waiterOrders = orders.filter((o) => o.source === 'WAITER');

    return {
      all: calc(orders),
      online: calc(onlineOrders),
      offline: calc(offlineOrders),
      waiter: calc(waiterOrders),
    };
  }, [orders]);

  const filteredEarningsOrders = useMemo(() => {
    return orders.filter((o) => {
      if (earningsChannelFilter === 'ONLINE') {
        return o.source === 'WEB' || o.source === 'MOBILE_APP' || o.source === 'WHATSAPP';
      }
      if (earningsChannelFilter === 'OFFLINE') return o.source === 'POS';
      if (earningsChannelFilter === 'WAITER') return o.source === 'WAITER';
      return true;
    });
  }, [orders, earningsChannelFilter]);

  // Create Staff Form State
  const [staffRole, setStaffRole] = useState<'Cashier' | 'Rider' | 'Waiter' | 'Manager'>('Cashier');
  const [staffUsername, setStaffUsername] = useState('');
  const [staffPassword, setStaffPassword] = useState('');
  const [staffDisplayName, setStaffDisplayName] = useState('');
  const [staffPhone, setStaffPhone] = useState('');
  const [staffBusy, setStaffBusy] = useState(false);

  const handleStaffSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!staffUsername.trim() || staffPassword.length < 4) {
      setNotice({ ok: false, text: 'Enter username and password (minimum 4 characters).' });
      return;
    }
    setStaffBusy(true);
    const res = await onCreateStaff({
      username: staffUsername.trim(),
      password: staffPassword,
      role: staffRole,
      displayName: staffDisplayName.trim() || staffUsername.trim(),
      phone: staffPhone.trim(),
    });
    setStaffBusy(false);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      setStaffUsername('');
      setStaffPassword('');
      setStaffDisplayName('');
      setStaffPhone('');
    }
  };

  // New Deal Form State
  const [dealName, setDealName] = useState('');
  const [dealCategory, setDealCategory] = useState('Deals');
  const [dealPrice, setDealPrice] = useState('1499');
  const [dealDescription, setDealDescription] = useState('');
  const [dealImagePreview, setDealImagePreview] = useState<string>('');
  const [dealImagePath, setDealImagePath] = useState<string>('');
  const [dealBusy, setDealBusy] = useState(false);
  const [uploadingDealImg, setUploadingDealImg] = useState(false);

  const handleDealImagePick = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingDealImg(true);
    try {
      const dataUrl = await readFileAsResizedDataUrl(file);
      setDealImagePreview(dataUrl);
      const up = await onUploadProductImage(dealName || file.name, dataUrl);
      if (up.ok && (up.imagePath || up.imageUrl)) {
        setDealImagePath(up.imagePath || up.imageUrl || dataUrl);
        setNotice({ ok: true, text: 'Deal picture uploaded and ready to publish.' });
      } else {
        setDealImagePath(dataUrl);
        setNotice({
          ok: true,
          text: up.error || 'Deal picture cached locally (will sync when online).',
        });
      }
    } finally {
      setUploadingDealImg(false);
      e.target.value = '';
    }
  };

  const handleCreateDeal = async (e: FormEvent) => {
    e.preventDefault();
    const numericPrice = Number(dealPrice) || 0;
    if (!dealName.trim() || numericPrice <= 0) {
      setNotice({ ok: false, text: 'Enter deal title and a valid price (Rs.).' });
      return;
    }
    const isDeal = dealCategory.trim().toLowerCase() === 'deals';
    setDealBusy(true);
    const res = await onSaveProduct({
      isDeal,
      name: dealName.trim(),
      category: dealCategory.trim() || 'Deals',
      description: dealDescription.trim(),
      basePrice: numericPrice,
      isPizza: false,
      image: dealImagePath || dealImagePreview || undefined,
    });
    setDealBusy(false);
    setNotice({ ok: res.ok, text: res.message });
    if (res.ok) {
      setDealName('');
      setDealDescription('');
      setDealPrice('1499');
      setDealImagePreview('');
      setDealImagePath('');
    }
  };

  // Menu & Deals Price & Image Editor State
  const [menuSearch, setMenuSearch] = useState('');
  const [menuCategoryFilter, setMenuCategoryFilter] = useState('All');
  const [editedPrices, setEditedPrices] = useState<Record<number, string>>({});
  const [editedDescriptions, setEditedDescriptions] = useState<Record<number, string>>({});
  const [editedSizes, setEditedSizes] = useState<Record<number, ProductSize[]>>({});
  const [savingProductId, setSavingProductId] = useState<number | null>(null);
  const [uploadingProductId, setUploadingProductId] = useState<number | null>(null);

  const availableCategories = useMemo(() => {
    const set = new Set<string>(['Deals', ...categories]);
    menu.forEach((m) => set.add(m.category));
    return ['All', ...Array.from(set)];
  }, [categories, menu]);

  const filteredProducts = useMemo(() => {
    const q = menuSearch.trim().toLowerCase();
    return menu.filter((p) => {
      const catOk = menuCategoryFilter === 'All' || p.category === menuCategoryFilter;
      const qOk =
        !q ||
        p.name.toLowerCase().includes(q) ||
        p.category.toLowerCase().includes(q) ||
        (p.description && p.description.toLowerCase().includes(q));
      return catOk && qOk;
    });
  }, [menu, menuSearch, menuCategoryFilter]);

  const handleSaveProductEdits = async (product: MenuProduct) => {
    setSavingProductId(product.id);
    const nextBase = Number(editedPrices[product.id] ?? product.basePrice) || product.basePrice;
    const nextDesc = editedDescriptions[product.id] ?? (product.description || '');
    const nextSizes = product.isPizza
      ? editedSizes[product.id] ?? product.sizes
      : undefined;

    const res = await onSaveProduct({
      productId: product.isDeal ? undefined : product.id,
      dealId: product.isDeal ? (product.dealId || Math.abs(product.id)) : undefined,
      isDeal: Boolean(product.isDeal),
      name: product.name,
      category: product.category,
      description: nextDesc,
      basePrice: product.isPizza && nextSizes?.length ? nextSizes[0].price : nextBase,
      isPizza: product.isPizza,
      sizes: nextSizes,
    });
    setSavingProductId(null);
    setNotice({ ok: res.ok, text: res.message });
  };

  const handleProductImageUpload = async (
    product: MenuProduct,
    e: ChangeEvent<HTMLInputElement>
  ) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingProductId(product.id);
    try {
      const dataUrl = await readFileAsResizedDataUrl(file);
      const up = await onUploadProductImage(product.name, dataUrl);
      const savedImg = up.ok && (up.imagePath || up.imageUrl) ? up.imagePath || up.imageUrl : dataUrl;

      const saveRes = await onSaveProduct({
        productId: product.isDeal ? undefined : product.id,
        dealId: product.isDeal ? (product.dealId || Math.abs(product.id)) : undefined,
        isDeal: Boolean(product.isDeal),
        name: product.name,
        category: product.category,
        description: editedDescriptions[product.id] ?? (product.description || ''),
        basePrice: Number(editedPrices[product.id] ?? product.basePrice) || product.basePrice,
        isPizza: product.isPizza,
        image: savedImg,
        sizes: product.isPizza ? editedSizes[product.id] ?? product.sizes : undefined,
      });
      setNotice({
        ok: saveRes.ok,
        text: saveRes.ok
          ? `Updated picture for "${product.name}".`
          : saveRes.message,
      });
    } finally {
      setUploadingProductId(null);
      e.target.value = '';
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-zinc-800 pb-5">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em] text-slate-900 dark:text-zinc-50">
            Manager Console
          </h1>
          <p className="mt-1 text-sm text-slate-600 dark:text-zinc-400">
            Signed in as <strong className="text-slate-900 dark:text-zinc-100">{currentRole}</strong> · Track Online, Offline &amp; Waiter earnings, create staff accounts, upload pictures, edit prices, and publish Deals.
          </p>
        </div>

        <div className="flex items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1">
          {(
            [
              ['earnings', 'Total Earnings', Coins],
              ['staff', 'Create Staff', Users],
              ['menu', 'Prices, Pics & Deals', Tag],
            ] as [ManagerSubTab, string, typeof Coins][]
          ).map(([id, label, Icon]) => {
            const active = subTab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => setSubTab(id)}
                className={`inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-semibold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                    : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" strokeWidth={1.75} />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {onToggleShopOpen && (
        <section
          className={`surface-card p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4 border ${
            shopIsOpen
              ? 'border-emerald-200/80 dark:border-emerald-900/60'
              : 'border-red-300 dark:border-red-900 bg-red-50/70 dark:bg-red-950/30'
          }`}
        >
          <div className="flex items-start gap-3 min-w-0">
            <span
              className={`mt-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg ${
                shopIsOpen
                  ? 'bg-emerald-600 text-white'
                  : 'bg-[#c8172c] text-white'
              }`}
            >
              {shopIsOpen ? (
                <Unlock className="h-4 w-4" strokeWidth={1.75} />
              ) : (
                <Lock className="h-4 w-4" strokeWidth={1.75} />
              )}
            </span>
            <div className="min-w-0">
              <div className="font-display text-sm font-bold text-slate-900 dark:text-zinc-50">
                Shop Shift Lock: {shopIsOpen ? 'OPEN (Staff Apps Active)' : 'CLOSED BY MANAGER'}
              </div>
              <p className="mt-0.5 text-xs text-slate-600 dark:text-zinc-400">
                {shopIsOpen
                  ? 'Waiter, Cashier POS, and Rider logins are active. Close shop at night to sign out all staff terminals automatically.'
                  : 'All Waiter, Cashier, and Rider terminals are locked and signed out within 20 seconds until Manager reopens the shop.'}
              </p>
            </div>
          </div>

          {isManagerRole && (
            <button
              type="button"
              disabled={shopLockBusy}
              onClick={async () => {
                setShopLockBusy(true);
                const res = await onToggleShopOpen(!shopIsOpen);
                setShopLockBusy(false);
                setNotice({ ok: res.ok, text: res.message });
              }}
              className={`btn-md shrink-0 ${shopIsOpen ? 'btn-primary' : 'btn-success'}`}
            >
              {shopIsOpen ? (
                <>
                  <Lock className="h-4 w-4" strokeWidth={1.75} />
                  <span>{shopLockBusy ? 'Closing...' : 'Close Shop (Lock Staff)'}</span>
                </>
              ) : (
                <>
                  <Unlock className="h-4 w-4" strokeWidth={1.75} />
                  <span>{shopLockBusy ? 'Opening...' : 'Open Shop (Allow Staff)'}</span>
                </>
              )}
            </button>
          )}
        </section>
      )}

      {notice && (
        <div
          className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm ${
            notice.ok
              ? 'border-emerald-200 dark:border-emerald-800 bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-200'
              : 'border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950/50 text-amber-900 dark:text-amber-200'
          }`}
        >
          <CheckCircle2 className="h-4 w-4 shrink-0" strokeWidth={1.75} />
          <span>{notice.text}</span>
        </div>
      )}

      {subTab === 'earnings' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="surface-card p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>Total Earned (All)</span>
                <TrendingUp className="h-4 w-4 text-emerald-600" strokeWidth={1.75} />
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-50 tabular-nums">
                Rs. {channelStats.all.gross.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {channelStats.all.count} orders · Paid Rs. {channelStats.all.collected.toLocaleString()}
              </div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>Online (Web + App)</span>
                <span className="font-mono text-[11px] font-semibold text-[#c8172c] dark:text-red-400 tabular-nums">
                  {channelStats.all.gross > 0
                    ? `${Math.round((channelStats.online.gross / channelStats.all.gross) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-[#c8172c] dark:text-red-400 tabular-nums">
                Rs. {channelStats.online.gross.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {channelStats.online.count} online orders · Paid Rs.{' '}
                {channelStats.online.collected.toLocaleString()}
              </div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>Offline Counter (POS)</span>
                <span className="font-mono text-[11px] font-semibold text-slate-700 dark:text-zinc-300 tabular-nums">
                  {channelStats.all.gross > 0
                    ? `${Math.round((channelStats.offline.gross / channelStats.all.gross) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-slate-900 dark:text-zinc-50 tabular-nums">
                Rs. {channelStats.offline.gross.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {channelStats.offline.count} counter bills · Paid Rs.{' '}
                {channelStats.offline.collected.toLocaleString()}
              </div>
            </div>

            <div className="surface-card p-5">
              <div className="flex items-center justify-between text-xs text-slate-500 dark:text-zinc-400">
                <span>Waiter Mobile App</span>
                <span className="font-mono text-[11px] font-semibold text-blue-700 dark:text-blue-400 tabular-nums">
                  {channelStats.all.gross > 0
                    ? `${Math.round((channelStats.waiter.gross / channelStats.all.gross) * 100)}%`
                    : '0%'}
                </span>
              </div>
              <div className="mt-2 font-mono text-2xl font-bold text-blue-700 dark:text-blue-400 tabular-nums">
                Rs. {channelStats.waiter.gross.toLocaleString()}
              </div>
              <div className="mt-1 text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {channelStats.waiter.count} table orders · Paid Rs.{' '}
                {channelStats.waiter.collected.toLocaleString()}
              </div>
            </div>
          </div>

          <section className="surface-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  Channel Earnings Ledger
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Side-by-side revenue from Online, Offline POS, and Waiter App orders.
                </p>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-4">Channel</th>
                    <th className="py-2 pr-4 text-right">Orders</th>
                    <th className="py-2 pr-4 text-right">Collected Cash</th>
                    <th className="py-2 pr-4 text-right">Unpaid / COD</th>
                    <th className="py-2 text-right">Total Sales</th>
                  </tr>
                </thead>
                <tbody className="tabular-nums">
                  {[
                    { label: 'Online (Website & Mobile App)', data: channelStats.online },
                    { label: 'Offline (Cashier POS Counter)', data: channelStats.offline },
                    { label: 'Waiter (Waiter Mobile App)', data: channelStats.waiter },
                  ].map((row) => (
                    <tr
                      key={row.label}
                      className="border-b border-slate-100 dark:border-zinc-800/80"
                    >
                      <td className="py-2.5 pr-4 font-medium text-slate-900 dark:text-zinc-100">
                        {row.label}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono">{row.data.count}</td>
                      <td className="py-2.5 pr-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                        Rs. {row.data.collected.toLocaleString()}
                      </td>
                      <td className="py-2.5 pr-4 text-right font-mono text-amber-700 dark:text-amber-400">
                        Rs. {row.data.pending.toLocaleString()}
                      </td>
                      <td className="py-2.5 text-right font-mono font-bold text-slate-900 dark:text-zinc-100">
                        Rs. {row.data.gross.toLocaleString()}
                      </td>
                    </tr>
                  ))}
                  <tr className="bg-slate-50/80 dark:bg-zinc-950/60 font-bold">
                    <td className="py-2.5 pr-4 text-slate-900 dark:text-zinc-100">
                      Combined Total
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono">{channelStats.all.count}</td>
                    <td className="py-2.5 pr-4 text-right font-mono text-emerald-700 dark:text-emerald-400">
                      Rs. {channelStats.all.collected.toLocaleString()}
                    </td>
                    <td className="py-2.5 pr-4 text-right font-mono text-amber-700 dark:text-amber-400">
                      Rs. {channelStats.all.pending.toLocaleString()}
                    </td>
                    <td className="py-2.5 text-right font-mono text-slate-900 dark:text-zinc-100">
                      Rs. {channelStats.all.gross.toLocaleString()}
                    </td>
                  </tr>
                </tbody>
              </table>
            </div>
          </section>

          <section className="surface-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  POS Counter Bills &amp; Channel Orders
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Inspect Counter (POS), Online, and Waiter bills — click Preview or Print Bill on any order.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-1 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-900 p-1">
                {(
                  [
                    ['ALL', `All (${orders.length})`],
                    ['OFFLINE', `POS Counter (${channelStats.offline.count})`],
                    ['ONLINE', `Online (${channelStats.online.count})`],
                    ['WAITER', `Waiter (${channelStats.waiter.count})`],
                  ] as const
                ).map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setEarningsChannelFilter(id)}
                    className={`rounded-md px-3 py-1 text-xs font-medium transition-all whitespace-nowrap cursor-pointer ${
                      earningsChannelFilter === id
                        ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                        : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-3">Bill #</th>
                    <th className="py-2 pr-3">Channel</th>
                    <th className="py-2 pr-3">Service</th>
                    <th className="py-2 pr-3">Customer</th>
                    <th className="py-2 pr-3">Payment / Status</th>
                    <th className="py-2 pr-3 text-right">Amount</th>
                    {(onPreviewBill || onPrintOrder) && <th className="py-2 text-right">Bill Actions</th>}
                  </tr>
                </thead>
                <tbody>
                  {filteredEarningsOrders.slice(0, 80).map((o) => (
                    <tr
                      key={o.id}
                      className="border-b border-slate-100 dark:border-zinc-800/80"
                    >
                      <td className="py-2 pr-3">
                        <div className="font-mono font-semibold text-slate-900 dark:text-zinc-100">
                          {o.orderNumber}
                        </div>
                        <div className="font-mono text-[10.5px] text-slate-500 dark:text-zinc-400 tabular-nums">
                          {formatKarachiOrderTime(o.createdAt)}
                        </div>
                      </td>
                      <td className="py-2 pr-3">
                        {o.source === 'WEB'
                          ? 'Website'
                          : o.source === 'MOBILE_APP'
                          ? 'Mobile App'
                          : o.source === 'WHATSAPP'
                          ? 'WhatsApp'
                          : o.source === 'WAITER'
                          ? 'Waiter App'
                          : 'POS Counter'}
                      </td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-zinc-400">
                        {o.serviceType === 'DINE_IN'
                          ? `Dine-in${o.tableNumber ? ` (T-${o.tableNumber})` : ''}`
                          : o.serviceType === 'PICKUP'
                          ? 'Takeaway'
                          : 'Delivery'}
                      </td>
                      <td className="py-2 pr-3 text-slate-700 dark:text-zinc-300">
                        {o.customerName}
                      </td>
                      <td className="py-2 pr-3">
                        <span
                          className={
                            o.paymentStatus === 'Paid'
                              ? 'font-semibold text-emerald-700 dark:text-emerald-400'
                              : 'font-semibold text-amber-700 dark:text-amber-400'
                          }
                        >
                          {o.paymentStatus}
                        </span>{' '}
                        · {o.status}
                      </td>
                      <td className="py-2 pr-3 text-right font-mono font-semibold text-slate-900 dark:text-zinc-100 tabular-nums">
                        Rs. {o.grandTotal.toLocaleString()}
                      </td>
                      {(onPreviewBill || onPrintOrder) && (
                        <td className="py-2 text-right">
                          <div className="inline-flex items-center gap-1.5">
                            {onPreviewBill && (
                              <button
                                type="button"
                                onClick={() => onPreviewBill(o)}
                                className="btn-success btn-sm"
                              >
                                <Eye className="h-3.5 w-3.5" strokeWidth={1.75} />
                                <span>Preview</span>
                              </button>
                            )}
                            {onPrintOrder && (
                              <button
                                type="button"
                                onClick={() => onPrintOrder(o, 'receipt')}
                                className="btn-secondary btn-sm"
                              >
                                <Printer className="h-3.5 w-3.5" strokeWidth={1.75} />
                                <span>Print</span>
                              </button>
                            )}
                          </div>
                        </td>
                      )}
                    </tr>
                  ))}
                  {filteredEarningsOrders.length === 0 && (
                    <tr>
                      <td colSpan={7} className="py-6 text-center text-slate-500 dark:text-zinc-400">
                        No orders recorded for this channel in the current shift.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'staff' && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[420px_1fr] items-start">
          <section className="surface-card p-6 space-y-4">
            <div className="border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                Create Cashier, Rider or Waiter
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                Saves login credentials directly in <span className="font-mono">ilayas_admins</span> &amp; <span className="font-mono">ilayas_riders</span> on agha.pizza.
              </p>
            </div>

            <form onSubmit={handleStaffSubmit} className="space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1.5">
                  Staff Role
                </label>
                <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 rounded-lg border border-slate-200 dark:border-zinc-800 bg-slate-100 dark:bg-zinc-950 p-1">
                  {(['Cashier', 'Rider', 'Waiter', 'Manager'] as const).map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() => setStaffRole(r)}
                      className={`rounded-md py-1.5 text-xs font-semibold transition-all cursor-pointer ${
                        staffRole === r
                          ? 'bg-white dark:bg-zinc-800 text-slate-900 dark:text-zinc-100 shadow-xs'
                          : 'text-slate-600 dark:text-zinc-400 hover:text-slate-900 dark:hover:text-zinc-200'
                      }`}
                    >
                      {r}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Username (Login ID)
                </label>
                <input
                  type="text"
                  required
                  value={staffUsername}
                  onChange={(e) => setStaffUsername(e.target.value)}
                  placeholder={`e.g. ${staffRole.toLowerCase()}2`}
                  className="input-clean font-mono text-xs"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                  Password
                </label>
                <input
                  type="password"
                  required
                  minLength={4}
                  value={staffPassword}
                  onChange={(e) => setStaffPassword(e.target.value)}
                  placeholder="Minimum 4 characters"
                  className="input-clean text-xs"
                />
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Full Name
                  </label>
                  <input
                    type="text"
                    value={staffDisplayName}
                    onChange={(e) => setStaffDisplayName(e.target.value)}
                    placeholder="Display name"
                    className="input-clean text-xs"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Phone Number
                  </label>
                  <input
                    type="tel"
                    value={staffPhone}
                    onChange={(e) => setStaffPhone(e.target.value)}
                    placeholder="03xx-xxxxxxx"
                    className="input-clean font-mono text-xs"
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={staffBusy}
                className="btn-primary btn-md w-full"
              >
                <UserPlus className="h-4 w-4" strokeWidth={1.75} />
                <span>{staffBusy ? 'Creating Account...' : `Create ${staffRole} Account`}</span>
              </button>
            </form>
          </section>

          <section className="surface-card p-6 space-y-4">
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  Active Staff Directory
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Cashiers, Riders, Waiters &amp; Managers synced with agha.pizza
                </p>
              </div>
              <span className="font-mono text-xs text-slate-500 dark:text-zinc-400 tabular-nums">
                {staffList.length} accounts
              </span>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left text-xs">
                <thead>
                  <tr className="border-b border-slate-200 dark:border-zinc-800 text-slate-500 dark:text-zinc-400">
                    <th className="py-2 pr-3">Username</th>
                    <th className="py-2 pr-3">Role</th>
                    <th className="py-2 pr-3">Display / Phone</th>
                    <th className="py-2 pr-3">Status</th>
                    <th className="py-2 text-right">Action</th>
                  </tr>
                </thead>
                <tbody>
                  {staffList.map((s) => (
                    <tr
                      key={s.id}
                      className="border-b border-slate-100 dark:border-zinc-800/80"
                    >
                      <td className="py-2.5 pr-3 font-mono font-semibold text-slate-900 dark:text-zinc-100">
                        {s.username}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span className="inline-flex items-center gap-1 font-medium text-slate-700 dark:text-zinc-300">
                          {s.role === 'Rider' ? (
                            <Bike className="h-3.5 w-3.5 text-[#c8172c]" strokeWidth={1.75} />
                          ) : s.role === 'Waiter' ? (
                            <Utensils className="h-3.5 w-3.5 text-blue-600" strokeWidth={1.75} />
                          ) : (
                            <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" strokeWidth={1.75} />
                          )}
                          <span>{s.role}</span>
                        </span>
                      </td>
                      <td className="py-2.5 pr-3 text-slate-600 dark:text-zinc-400">
                        {[s.displayName, s.phone].filter(Boolean).join(' · ') || '—'}
                      </td>
                      <td className="py-2.5 pr-3">
                        <span
                          className={`font-semibold ${
                            s.active
                              ? 'text-emerald-700 dark:text-emerald-400'
                              : 'text-slate-400 dark:text-zinc-500'
                          }`}
                        >
                          {s.active ? 'Active' : 'Disabled'}
                        </span>
                      </td>
                      <td className="py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void onToggleStaff(s.id)}
                          className="btn-secondary btn-sm"
                        >
                          {s.active ? 'Disable' : 'Activate'}
                        </button>
                      </td>
                    </tr>
                  ))}
                  {staffList.length === 0 && (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-500 dark:text-zinc-400">
                        Create your first Cashier, Rider, or Waiter on the left, or sync with agha.pizza.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </section>
        </div>
      )}

      {subTab === 'menu' && (
        <div className="space-y-6">
          {/* Create New Deal Form */}
          <section className="surface-card p-6 space-y-4">
            <div className="border-b border-slate-100 dark:border-zinc-800 pb-3">
              <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                Create New Deal or Menu Item
              </h2>
              <p className="mt-0.5 text-xs text-slate-500 dark:text-zinc-400">
                Publishes Deals to <span className="font-mono">ilayas_deals</span> and Menu Items to <span className="font-mono">ilayas_products</span> so Website, POS Billing, and Waiter App show them right away.
              </p>
            </div>

            <form
              onSubmit={handleCreateDeal}
              className="grid grid-cols-1 gap-4 lg:grid-cols-[200px_1fr] items-start"
            >
              <label className="group flex aspect-[4/3] w-full flex-col items-center justify-center overflow-hidden rounded-xl border border-dashed border-slate-300 dark:border-zinc-700 bg-slate-50 dark:bg-zinc-950 cursor-pointer hover:border-[#c8172c] transition-colors">
                {dealImagePreview ? (
                  <img
                    src={dealImagePreview}
                    alt="Deal preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <div className="flex flex-col items-center gap-1.5 p-3 text-center text-xs text-slate-500 dark:text-zinc-400">
                    <ImagePlus className="h-6 w-6 text-[#c8172c]" strokeWidth={1.75} />
                    <span>
                      {uploadingDealImg ? 'Uploading...' : 'Upload Deal Picture'}
                    </span>
                  </div>
                )}
                <input
                  type="file"
                  accept="image/*"
                  onChange={(e) => void handleDealImagePick(e)}
                  className="sr-only"
                />
              </label>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Deal / Product Title
                  </label>
                  <input
                    type="text"
                    required
                    value={dealName}
                    onChange={(e) => setDealName(e.target.value)}
                    placeholder="e.g. Family Deal 1 (1 Large Pizza + 1.5L Drink)"
                    className="input-clean text-xs"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Deal Price (Rs.)
                  </label>
                  <input
                    type="number"
                    min={1}
                    required
                    value={dealPrice}
                    onChange={(e) => setDealPrice(e.target.value)}
                    className="input-clean font-mono text-xs tabular-nums"
                  />
                </div>

                <div>
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Category
                  </label>
                  <select
                    value={dealCategory}
                    onChange={(e) => setDealCategory(e.target.value)}
                    className="input-clean text-xs"
                  >
                    <option value="Deals">Deals</option>
                    {availableCategories
                      .filter((c) => c !== 'All' && c !== 'Deals')
                      .map((c) => (
                        <option key={c} value={c}>
                          {c}
                        </option>
                      ))}
                  </select>
                </div>

                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-600 dark:text-zinc-400 mb-1">
                    Description (Items included)
                  </label>
                  <input
                    type="text"
                    value={dealDescription}
                    onChange={(e) => setDealDescription(e.target.value)}
                    placeholder="e.g. 1 Large Pizza + 2 Zinger Burgers + 1.5L Cold Drink"
                    className="input-clean text-xs"
                  />
                </div>

                <div className="sm:col-span-3 flex justify-end">
                  <button
                    type="submit"
                    disabled={dealBusy || uploadingDealImg}
                    className="btn-primary btn-md"
                  >
                    <Plus className="h-4 w-4" strokeWidth={1.75} />
                    <span>{dealBusy ? 'Publishing Deal...' : 'Publish New Deal'}</span>
                  </button>
                </div>
              </div>
            </form>
          </section>

          {/* Edit Prices & Upload Product Pictures */}
          <section className="surface-card p-6 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-100 dark:border-zinc-800 pb-3">
              <div>
                <h2 className="text-[15px] font-semibold text-slate-900 dark:text-zinc-100">
                  Edit Item Prices &amp; Upload Pictures
                </h2>
                <p className="text-xs text-slate-500 dark:text-zinc-400">
                  Update any price or upload a fresh product photo — Waiter App &amp; POS receive updates immediately.
                </p>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <select
                  value={menuCategoryFilter}
                  onChange={(e) => setMenuCategoryFilter(e.target.value)}
                  className="input-clean py-1.5 text-xs w-40"
                >
                  {availableCategories.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
                <div className="relative w-56">
                  <Search
                    className="pointer-events-none absolute left-3 top-2.5 h-3.5 w-3.5 text-slate-400"
                    strokeWidth={1.75}
                  />
                  <input
                    type="search"
                    value={menuSearch}
                    onChange={(e) => setMenuSearch(e.target.value)}
                    placeholder="Filter menu item..."
                    className="input-clean pl-8 py-1.5 text-xs"
                  />
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
              {filteredProducts.map((product) => {
                const currentSizes = editedSizes[product.id] ?? product.sizes ?? [];
                const currentPrice =
                  editedPrices[product.id] ?? String(product.basePrice);
                const isSaving = savingProductId === product.id;
                const isUploading = uploadingProductId === product.id;

                return (
                  <div
                    key={product.id}
                    className="flex flex-col sm:flex-row gap-3.5 rounded-xl border border-slate-200 dark:border-zinc-800 bg-slate-50/70 dark:bg-zinc-950/60 p-3.5"
                  >
                    <div className="w-full sm:w-28 shrink-0 space-y-2">
                      <div className="aspect-[4/3] w-full overflow-hidden rounded-lg border border-slate-200 dark:border-zinc-800 bg-white dark:bg-zinc-900">
                        <img
                          src={product.image || product.fallbackImage || logoSrc}
                          alt={product.name}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <label className="btn-secondary btn-sm w-full">
                        <ImagePlus className="h-3.5 w-3.5" strokeWidth={1.75} />
                        <span>{isUploading ? 'Saving...' : 'Upload Pic'}</span>
                        <input
                          type="file"
                          accept="image/*"
                          onChange={(e) => void handleProductImageUpload(product, e)}
                          className="sr-only"
                        />
                      </label>
                    </div>

                    <div className="min-w-0 flex-1 space-y-2.5">
                      <div>
                        <div className="text-[11px] text-slate-500 dark:text-zinc-400">
                          {product.category}
                        </div>
                        <div className="font-display text-sm font-semibold text-slate-900 dark:text-zinc-100 truncate">
                          {product.name}
                        </div>
                      </div>

                      {product.isPizza && currentSizes.length > 0 ? (
                        <div className="grid grid-cols-2 gap-2">
                          {currentSizes.map((sz, idx) => (
                            <label
                              key={sz.sizeName}
                              className="block text-[11px] text-slate-600 dark:text-zinc-400"
                            >
                              <span>{sz.sizeName} (Rs.)</span>
                              <input
                                type="number"
                                min={0}
                                value={sz.price}
                                onChange={(e) => {
                                  const val = Number(e.target.value) || 0;
                                  setEditedSizes((prev) => {
                                    const copy = [...(prev[product.id] ?? currentSizes)];
                                    copy[idx] = { ...copy[idx], price: val };
                                    return { ...prev, [product.id]: copy };
                                  });
                                }}
                                className="input-clean mt-0.5 py-1 font-mono text-xs tabular-nums"
                              />
                            </label>
                          ))}
                        </div>
                      ) : (
                        <div className="space-y-2">
                          <label className="block text-[11px] text-slate-600 dark:text-zinc-400">
                            <span>Price (Rs.)</span>
                            <input
                              type="number"
                              min={0}
                              value={currentPrice}
                              onChange={(e) =>
                                setEditedPrices((prev) => ({
                                  ...prev,
                                  [product.id]: e.target.value,
                                }))
                              }
                              className="input-clean mt-0.5 py-1 font-mono text-xs tabular-nums"
                            />
                          </label>
                          {product.isDeal && (
                            <label className="block text-[11px] text-slate-600 dark:text-zinc-400">
                              <span>Deal Includes</span>
                              <input
                                type="text"
                                value={editedDescriptions[product.id] ?? (product.description || '')}
                                onChange={(e) =>
                                  setEditedDescriptions((prev) => ({
                                    ...prev,
                                    [product.id]: e.target.value,
                                  }))
                                }
                                className="input-clean mt-0.5 py-1 text-xs"
                              />
                            </label>
                          )}
                        </div>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          type="button"
                          disabled={isSaving}
                          onClick={() => void handleSaveProductEdits(product)}
                          className="btn-success btn-sm"
                        >
                          <Check className="h-3.5 w-3.5" strokeWidth={1.75} />
                          <span>{isSaving ? 'Saving...' : 'Save Price'}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
