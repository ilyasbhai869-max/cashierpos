import { useEffect, useState } from 'react';
import { AGHA_LOGO_PATH, AGHA_PRODUCT_IMAGES } from '../data/aghaMenu';

const LOGO_CACHE_KEY = 'agha_pos_logo_dataurl_v1';
const CACHE_NAME = 'agha-pos-assets-v2';
const IDB_NAME = 'agha_pos_image_store_v1';
const IDB_STORE = 'images';

let memoryLogoUrl: string | null = null;
// Session-persistent object URLs keyed by canonical URL (never revoked on unmount so images render instantaneously with zero reload)
const memoryImageUrlCache = new Map<string, string>();
const inflightDownloads = new Map<string, Promise<string | undefined>>();

export function canonicalImageKey(url?: string): string {
  if (!url) return '';
  const trimmed = url.trim();
  if (!trimmed || trimmed.startsWith('data:') || trimmed.startsWith('blob:')) return trimmed;
  try {
    const parsed = new URL(trimmed, typeof window !== 'undefined' ? window.location.origin : 'https://agha.pizza');
    parsed.searchParams.delete('v');
    parsed.searchParams.delete('_t');
    return parsed.toString();
  } catch {
    return trimmed.replace(/[?&](v|_t)=[^&]*/g, '').replace(/\?$/, '');
  }
}

let dbPromise: Promise<IDBDatabase | null> | null = null;

function openImageDb(): Promise<IDBDatabase | null> {
  if (typeof indexedDB === 'undefined') return Promise.resolve(null);
  if (dbPromise) return dbPromise;
  dbPromise = new Promise((resolve) => {
    try {
      const req = indexedDB.open(IDB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(IDB_STORE)) {
          db.createObjectStore(IDB_STORE);
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
  return dbPromise;
}

async function idbGetBlob(key: string): Promise<Blob | null> {
  const db = await openImageDb();
  if (!db) return null;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const store = tx.objectStore(IDB_STORE);
      const req = store.get(key);
      req.onsuccess = () => {
        const val = req.result;
        resolve(val instanceof Blob && val.size > 0 ? val : null);
      };
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function idbPutBlob(key: string, blob: Blob): Promise<void> {
  const db = await openImageDb();
  if (!db || blob.size <= 0) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

async function idbDeleteBlob(key: string): Promise<void> {
  const db = await openImageDb();
  if (!db) return;
  return new Promise((resolve) => {
    try {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(key);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export function getCachedLogoSync(): string {
  if (memoryLogoUrl) return memoryLogoUrl;
  try {
    const saved = localStorage.getItem(LOGO_CACHE_KEY);
    if (saved && saved.startsWith('data:image/')) {
      memoryLogoUrl = saved;
      return saved;
    }
  } catch {
    // Ignore storage errors
  }
  return AGHA_LOGO_PATH;
}

/**
 * Synchronous in-memory lookup so ProductCardImage renders immediately on frame 0
 * with ZERO network requests and ZERO skeleton flash when switching categories or tabs.
 */
export function getCachedProductImageSync(url?: string): string | undefined {
  if (!url) return undefined;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  const key = canonicalImageKey(url);
  return memoryImageUrlCache.get(key);
}

async function fetchAndPersistImage(url: string, forceRefresh = false): Promise<string | undefined> {
  const key = canonicalImageKey(url);
  if (!key) return undefined;

  if (!forceRefresh && memoryImageUrlCache.has(key)) {
    return memoryImageUrlCache.get(key);
  }

  // 1) Check persistent IndexedDB store first (survives app restarts & offline)
  if (!forceRefresh) {
    const savedBlob = await idbGetBlob(key);
    if (savedBlob) {
      const objUrl = URL.createObjectURL(savedBlob);
      memoryImageUrlCache.set(key, objUrl);
      return objUrl;
    }
  }

  // 2) Check Cache Storage if available
  if (!forceRefresh && typeof caches !== 'undefined') {
    try {
      const cache = await caches.open(CACHE_NAME);
      const match = await cache.match(key);
      if (match && match.type !== 'opaque' && match.ok) {
        const blob = await match.blob();
        if (blob.size > 0) {
          void idbPutBlob(key, blob);
          const objUrl = URL.createObjectURL(blob);
          memoryImageUrlCache.set(key, objUrl);
          return objUrl;
        }
      }
    } catch {
      // Ignore cache API error
    }
  }

  // 3) Download once and save permanently to IndexedDB + memory
  try {
    const res = await fetch(url, {
      mode: 'cors',
      cache: forceRefresh ? 'reload' : 'force-cache',
    });
    if (res.ok) {
      const blob = await res.blob();
      if (blob.size > 0) {
        await idbPutBlob(key, blob);
        const prev = memoryImageUrlCache.get(key);
        const objUrl = URL.createObjectURL(blob);
        memoryImageUrlCache.set(key, objUrl);
        if (prev && prev.startsWith('blob:') && prev !== objUrl) {
          setTimeout(() => URL.revokeObjectURL(prev), 5000);
        }
        return objUrl;
      }
    }
  } catch {
    // If server blocks CORS for this image, store opaque cache entry and reuse canonical URL
    if (typeof caches !== 'undefined') {
      try {
        const cache = await caches.open(CACHE_NAME);
        if (forceRefresh) await cache.delete(key);
        const opaque = await fetch(new Request(url, { mode: 'no-cors', cache: forceRefresh ? 'reload' : 'force-cache' }));
        await cache.put(key, opaque);
      } catch {
        // Fall through
      }
    }
  }

  memoryImageUrlCache.set(key, key);
  return key;
}

export async function resolveCachedProductImageUrl(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  const key = canonicalImageKey(url);
  const existingMem = memoryImageUrlCache.get(key);
  if (existingMem) return existingMem;

  const inflight = inflightDownloads.get(key);
  if (inflight) return inflight;

  const job = fetchAndPersistImage(url, false).finally(() => {
    inflightDownloads.delete(key);
  });
  inflightDownloads.set(key, job);
  return job;
}

export function warmProductImageUrls(urls: string[], forceRefresh = false): void {
  const unique = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
  if (unique.length === 0) return;

  void (async () => {
    // Download in gentle batches of 4 so we never spike connections to agha.pizza
    const batchSize = 4;
    for (let i = 0; i < unique.length; i += batchSize) {
      const batch = unique.slice(i, i + batchSize);
      await Promise.allSettled(
        batch.map(async (u) => {
          const key = canonicalImageKey(u);
          if (forceRefresh) {
            await idbDeleteBlob(key);
            memoryImageUrlCache.delete(key);
          } else if (memoryImageUrlCache.has(key)) {
            return;
          }
          await fetchAndPersistImage(u, forceRefresh);
        })
      );
    }
  })();
}

export async function warmAghaImageCache(): Promise<string> {
  const existing = getCachedLogoSync();
  const urlsToWarm = [
    AGHA_LOGO_PATH,
    AGHA_PRODUCT_IMAGES.pizza,
    AGHA_PRODUCT_IMAGES.burger,
    AGHA_PRODUCT_IMAGES.fries,
    AGHA_PRODUCT_IMAGES.pasta,
    AGHA_PRODUCT_IMAGES.chai,
  ];

  warmProductImageUrls(urlsToWarm, false);

  if (existing.startsWith('data:image/')) {
    return existing;
  }

  try {
    const res = await fetch(AGHA_LOGO_PATH);
    if (!res.ok) return AGHA_LOGO_PATH;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onloadend = () =>
        resolve(typeof reader.result === 'string' ? reader.result : AGHA_LOGO_PATH);
      reader.onerror = () => resolve(AGHA_LOGO_PATH);
      reader.readAsDataURL(blob);
    });
    if (dataUrl.startsWith('data:image/')) {
      memoryLogoUrl = dataUrl;
      try {
        localStorage.setItem(LOGO_CACHE_KEY, dataUrl);
      } catch {
        // Storage quota full
      }
      return dataUrl;
    }
  } catch {
    // Ignore fetch error
  }
  return AGHA_LOGO_PATH;
}

export function useCachedLogo(): string {
  const [src, setSrc] = useState<string>(() => getCachedLogoSync());

  useEffect(() => {
    let active = true;
    warmAghaImageCache().then((cached) => {
      if (active && cached && cached !== src) {
        setSrc(cached);
      }
    });
    return () => {
      active = false;
    };
  }, [src]);

  return src;
}

/**
 * Converts the Agha Pizza WebP logo into a crisp 256x256 PNG and valid Windows .ICO
 * so the compiled Electron .exe displays the real Agha Pizza icon on Windows Desktop.
 */
export async function buildPngAndIcoFromLogo(): Promise<{
  pngBytes: Uint8Array | null;
  icoBytes: Uint8Array | null;
}> {
  try {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Logo load failed'));
      img.src = getCachedLogoSync();
    });

    const size = 256;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    if (!ctx) return { pngBytes: null, icoBytes: null };

    ctx.clearRect(0, 0, size, size);
    const scale = Math.min(size / img.naturalWidth, size / img.naturalHeight);
    const w = img.naturalWidth * scale;
    const h = img.naturalHeight * scale;
    ctx.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);

    const pngBlob = await new Promise<Blob | null>((resolve) =>
      canvas.toBlob((b) => resolve(b), 'image/png')
    );
    if (!pngBlob) return { pngBytes: null, icoBytes: null };

    const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());

    const headerSize = 6 + 16;
    const icoBytes = new Uint8Array(headerSize + pngBytes.length);
    const view = new DataView(icoBytes.buffer);
    view.setUint16(0, 0, true);
    view.setUint16(2, 1, true);
    view.setUint16(4, 1, true);
    icoBytes[6] = 0;
    icoBytes[7] = 0;
    icoBytes[8] = 0;
    icoBytes[9] = 0;
    view.setUint16(10, 1, true);
    view.setUint16(12, 32, true);
    view.setUint32(14, pngBytes.length, true);
    view.setUint32(18, headerSize, true);
    icoBytes.set(pngBytes, headerSize);

    return { pngBytes, icoBytes };
  } catch {
    return { pngBytes: null, icoBytes: null };
  }
}
