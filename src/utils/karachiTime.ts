import { useEffect, useState } from 'react';

const KARACHI_TZ = 'Asia/Karachi';

export function formatKarachiTime(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-PK', {
    timeZone: KARACHI_TZ,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).format(date);
}

export function formatKarachiDate(date: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: KARACHI_TZ,
    day: '2-digit',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function formatKarachiBillStamp(date: Date = new Date()): string {
  const datePart = new Intl.DateTimeFormat('en-GB', {
    timeZone: KARACHI_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  }).format(date);
  const timePart = new Intl.DateTimeFormat('en-PK', {
    timeZone: KARACHI_TZ,
    hour: '2-digit',
    minute: '2-digit',
    hour12: true,
  }).format(date);
  return `${datePart} · ${timePart} PKT`;
}

export function formatKarachiOrderTime(raw?: string): string {
  if (!raw) return formatKarachiBillStamp();
  // If already formatted with PKT, return directly
  if (raw.includes('PKT')) return raw;
  const trimmed = raw.trim();
  // If ISO string includes timezone offset (e.g. Z or +00:00), convert via Date to Asia/Karachi
  if (/[zZ]$|[+-]\d{2}:?\d{2}$/.test(trimmed)) {
    const parsed = new Date(trimmed);
    if (!Number.isNaN(parsed.getTime())) {
      return formatKarachiBillStamp(parsed);
    }
  }
  // Parse YYYY-MM-DD HH:MM(:SS) returned from MySQL (already +05:00 PKT)
  const clean = trimmed.replace('T', ' ');
  const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})/);
  if (m) {
    const [, y, mo, d, hhStr, mm] = m;
    const h24 = Number(hhStr);
    const suffix = h24 >= 12 ? 'PM' : 'AM';
    const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
    return `${d}/${mo}/${y} · ${String(h12).padStart(2, '0')}:${mm} ${suffix} PKT`;
  }
  return `${raw} PKT`;
}

export function formatKarachiReceiptStamp(raw?: string): string {
  const now = new Date();
  if (raw) {
    const clean = raw.trim().replace('T', ' ');
    const m = clean.match(/^(\d{4})-(\d{2})-(\d{2})\s+(\d{2}):(\d{2})(?::(\d{2}))?/);
    if (m) {
      const [, y, mo, d, hhStr, mm, ss = '00'] = m;
      const h24 = Number(hhStr);
      const suffix = h24 >= 12 ? 'PM' : 'AM';
      const h12 = h24 % 12 === 0 ? 12 : h24 % 12;
      return `${d}/${mo}/${y} ${h12}:${mm}:${ss}${suffix}`;
    }
  }
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: KARACHI_TZ,
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
    hour12: true,
  }).formatToParts(now);
  const get = (t: string) => parts.find((p) => p.type === t)?.value || '';
  const dayPeriod = get('dayPeriod').toUpperCase().replace(/\s+/g, '');
  return `${get('day')}/${get('month')}/${get('year')} ${get('hour')}:${get('minute')}:${get('second')}${dayPeriod}`;
}

export function useKarachiClock() {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

  return {
    timeStr: formatKarachiTime(now),
    dateStr: formatKarachiDate(now),
    billStamp: formatKarachiBillStamp(now),
  };
}
