import { useEffect, useState } from 'react';
import { AGHA_LOGO_PATH, AGHA_PRODUCT_IMAGES } from '../data/aghaMenu';

const LOGO_CACHE_KEY = 'agha_pos_logo_dataurl_v1';
const CACHE_NAME = 'agha-pos-assets-v1';

let memoryLogoUrl: string | null = null;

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

export async function resolveCachedProductImageUrl(url?: string): Promise<string | undefined> {
  if (!url) return undefined;
  if (url.startsWith('data:') || url.startsWith('blob:')) return url;
  if (typeof caches === 'undefined') return url;
  try {
    const cache = await caches.open(CACHE_NAME);
    const match = await cache.match(url);
    if (match && match.type !== 'opaque' && match.ok) {
      const blob = await match.blob();
      if (blob.size > 0) {
        return URL.createObjectURL(blob);
      }
    }
  } catch {
    // Fall back to direct URL
  }
  return url;
}

export function warmProductImageUrls(urls: string[], forceRefresh = false): void {
  const unique = Array.from(new Set(urls.map((u) => u.trim()).filter(Boolean)));
  if (unique.length === 0) return;

  if (typeof caches !== 'undefined') {
    caches
      .open(CACHE_NAME)
      .then(async (cache) => {
        if (forceRefresh) {
          await Promise.allSettled(
            unique.map(async (u) => {
              await cache.delete(u);
              const req = new Request(u, { cache: 'reload', mode: 'cors' });
              try {
                const res = await fetch(req);
                if (res.ok) {
                  await cache.put(u, res);
                  return;
                }
              } catch {
                // Retry opaque no-cors cache if server restricts CORS on images
              }
              const opaqueRes = await fetch(new Request(u, { cache: 'reload', mode: 'no-cors' }));
              await cache.put(u, opaqueRes);
            })
          );
        } else {
          await Promise.allSettled(
            unique.map(async (u) => {
              const existing = await cache.match(u);
              if (existing) return;
              try {
                const corsRes = await fetch(new Request(u, { mode: 'cors' }));
                if (corsRes.ok) {
                  await cache.put(u, corsRes);
                  return;
                }
              } catch {
                // Fall back to no-cors cache
              }
              await cache.add(u);
            })
          );
        }
      })
      .catch(() => {});
  }

  for (const url of unique) {
    const img = new Image();
    img.referrerPolicy = 'no-referrer';
    img.decoding = 'async';
    img.src = url;
  }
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

  warmProductImageUrls(urlsToWarm);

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

    // Build a valid Windows ICO container wrapping the 256x256 PNG payload
    const headerSize = 6 + 16;
    const icoBytes = new Uint8Array(headerSize + pngBytes.length);
    const view = new DataView(icoBytes.buffer);
    view.setUint16(0, 0, true); // Reserved
    view.setUint16(2, 1, true); // Type: 1 = ICO
    view.setUint16(4, 1, true); // Image count: 1
    // ICONDIRENTRY (16 bytes)
    icoBytes[6] = 0; // Width (0 means 256)
    icoBytes[7] = 0; // Height (0 means 256)
    icoBytes[8] = 0; // Color count
    icoBytes[9] = 0; // Reserved
    view.setUint16(10, 1, true); // Color planes
    view.setUint16(12, 32, true); // Bits per pixel
    view.setUint32(14, pngBytes.length, true); // Image size in bytes
    view.setUint32(18, headerSize, true); // Offset to PNG payload
    icoBytes.set(pngBytes, headerSize);

    return { pngBytes, icoBytes };
  } catch {
    return { pngBytes: null, icoBytes: null };
  }
}
