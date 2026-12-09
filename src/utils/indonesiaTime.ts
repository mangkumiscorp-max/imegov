export const INDONESIA_TIME_ZONE = 'Asia/Jakarta';

/**
 * Mengembalikan string tanggal YYYY-MM-DD sesuai zona waktu Indonesia (WIB / Asia/Jakarta).
 */
export function getIndonesiaDateString(input: Date | number = Date.now()): string {
  const date = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(date.getTime())) {
    return new Date().toISOString().slice(0, 10);
  }
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDONESIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).formatToParts(date);
  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  const day = parts.find((p) => p.type === 'day')?.value ?? '01';
  return `${year}-${month}-${day}`;
}

/**
 * Memformat jam singkat dalam zona waktu Indonesia (contoh: "19:08 WIB").
 */
export function formatIndonesiaTimeShort(isoOrDate: string | Date | number | null | undefined): string {
  if (!isoOrDate) return '—';
  const d = isoOrDate instanceof Date ? isoOrDate : new Date(isoOrDate);
  if (Number.isNaN(d.getTime())) return typeof isoOrDate === 'string' ? isoOrDate : '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(/\./g, ':');
  return `${formatted} WIB`;
}

/**
 * Memformat jam lengkap dengan detik dalam zona waktu Indonesia (contoh: "19:08:14 WIB").
 */
export function formatIndonesiaTimeWithSeconds(input: Date | number | string = Date.now()): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return '—';
  const formatted = new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
    .format(d)
    .replace(/\./g, ':');
  return `${formatted} WIB`;
}

/**
 * Memformat tanggal lengkap berbahasa Indonesia sesuai WIB (contoh: "Selasa, 8 Des 2026").
 */
export function formatIndonesiaDateFull(input: Date | number | string = Date.now()): string {
  const d = input instanceof Date ? input : new Date(input);
  if (Number.isNaN(d.getTime())) return typeof input === 'string' ? input : '—';
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    weekday: 'long',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(d);
}

/**
 * Memformat string tanggal YYYY-MM-DD ke format tanggal Indonesia (contoh: "8 Des 2026").
 */
export function formatIndonesiaDateLabel(dateStr: string | null | undefined): string {
  if (!dateStr) return '—';
  const trimmed = dateStr.trim();
  const match = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (match) {
    const [, y, m, d] = match;
    const utcAnchor = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), 5, 0, 0));
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: INDONESIA_TIME_ZONE,
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(utcAnchor);
  }
  const parsed = new Date(trimmed);
  if (Number.isNaN(parsed.getTime())) return trimmed;
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(parsed);
}

/**
 * Menghitung durasi elapsed HH:MM:SS sejak clockInIso.
 */
export function formatDurationClock(clockInIso: string, nowMs: number): string {
  const start = new Date(clockInIso).getTime();
  if (Number.isNaN(start)) return '00:00:00';
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}
