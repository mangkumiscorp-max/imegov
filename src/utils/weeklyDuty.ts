import type { AttendanceRecord } from '../types/hr.ts';
import { getIndonesiaDateString, INDONESIA_TIME_ZONE } from './indonesiaTime.ts';

export const WEEKLY_MIN_DUTY_HOURS = 14;

export interface MonthOption {
  key: string; // YYYY-MM
  label: string; // e.g. "Desember 2026"
}

export interface WeekOption {
  weekNumber: number; // 1-based index inside the selected month
  mondayYmd: string; // YYYY-MM-DD (Senin)
  sundayYmd: string; // YYYY-MM-DD (Minggu)
  rangeLabel: string; // e.g. "14 Des – 20 Des"
  label: string; // e.g. "Minggu 3 · 14 Des – 20 Des"
  isCurrentWeek: boolean;
}

export interface DailyDutyBucket {
  dayIndex: number; // 0 = Senin ... 6 = Minggu
  dayLabel: string; // Senin, Selasa, ...
  shortLabel: string; // SEN, SEL, ...
  dateYmd: string;
  dateLabel: string; // e.g. "21 Des"
  completedHours: number;
  liveHours: number;
  totalHours: number;
  shiftCount: number;
  isToday: boolean;
  hasActiveShift: boolean;
}

export interface WeeklyDutyRecapResult {
  mondayYmd: string;
  sundayYmd: string;
  rangeLabel: string;
  days: DailyDutyBucket[];
  totalCompletedHours: number;
  totalLiveHours: number;
  totalHours: number;
  totalShifts: number;
  activeDaysCount: number;
  weekLogs: AttendanceRecord[];
  monthlyCompletedHours: number;
  monthlyLiveHours: number;
  monthlyShifts: number;
}

const DAY_LABELS = ['Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu', 'Minggu'] as const;
const DAY_SHORT_LABELS = ['SEN', 'SEL', 'RAB', 'KAM', 'JUM', 'SAB', 'MIN'] as const;

function parseYmdParts(ymd: string): { year: number; month: number; day: number } {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    const fallback = getIndonesiaDateString(Date.now()).split('-');
    return {
      year: Number(fallback[0]) || 2026,
      month: Number(fallback[1]) || 1,
      day: Number(fallback[2]) || 1,
    };
  }
  return {
    year: Number(match[1]),
    month: Number(match[2]),
    day: Number(match[3]),
  };
}

function utcAnchorFromYmd(ymd: string): Date {
  const { year, month, day } = parseYmdParts(ymd);
  // Noon UTC avoids any midnight boundary drift when formatting in Asia/Jakarta (+7)
  return new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
}

function ymdFromUtcDate(date: Date): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function addDaysYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmdParts(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays, 5, 0, 0));
  return ymdFromUtcDate(dt);
}

/**
 * Mengembalikan hari Senin (YYYY-MM-DD) dari minggu berjalan untuk tanggal YYYY-MM-DD.
 * Siklus minggu: Senin (index 0) s/d Minggu (index 6).
 */
export function getMondayOfWeekYmd(ymd: string): string {
  const { year, month, day } = parseYmdParts(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day, 5, 0, 0));
  const jsDay = dt.getUTCDay(); // 0=Sun, 1=Mon, ..., 6=Sat
  const offsetFromMonday = jsDay === 0 ? -6 : 1 - jsDay;
  return addDaysYmd(ymd, offsetFromMonday);
}

export function getSundayOfWeekYmd(mondayYmd: string): string {
  return addDaysYmd(mondayYmd, 6);
}

export function getMonthKeyFromYmd(ymd: string): string {
  const { year, month } = parseYmdParts(ymd);
  return `${year}-${String(month).padStart(2, '0')}`;
}

export function formatMonthLabel(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const anchor = new Date(Date.UTC(Number(match[1]), Number(match[2]) - 1, 15, 5, 0, 0));
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    month: 'long',
    year: 'numeric',
  }).format(anchor);
}

export function formatShortDayDate(ymd: string): string {
  return new Intl.DateTimeFormat('id-ID', {
    timeZone: INDONESIA_TIME_ZONE,
    day: 'numeric',
    month: 'short',
  }).format(utcAnchorFromYmd(ymd));
}

export function formatWeekRangeLabel(mondayYmd: string, sundayYmd?: string): string {
  const end = sundayYmd ?? getSundayOfWeekYmd(mondayYmd);
  return `${formatShortDayDate(mondayYmd)} – ${formatShortDayDate(end)}`;
}

/**
 * Mengambil tanggal kalender WIB (YYYY-MM-DD) yang akurat untuk satu baris absensi.
 */
export function getAttendanceLogDateYmd(log: AttendanceRecord): string {
  if (log.clockInIso) {
    const d = new Date(log.clockInIso);
    if (!Number.isNaN(d.getTime())) {
      return getIndonesiaDateString(d);
    }
  }
  if (/^\d{4}-\d{2}-\d{2}$/.test(log.date || '')) {
    return log.date;
  }
  return getIndonesiaDateString(Date.now());
}

/**
 * Menghasilkan daftar opsi bulan (YYYY-MM), terbaru di atas.
 * Selalu mencakup bulan sekarang, 2 bulan sebelumnya, serta bulan dari riwayat absensi pegawai.
 */
export function getAvailableMonthOptions(
  logs: AttendanceRecord[],
  todayYmd: string
): MonthOption[] {
  const keys = new Set<string>();
  const { year: curY, month: curM } = parseYmdParts(todayYmd);

  // Current month + previous 2 months as baseline options
  for (let i = 0; i < 3; i++) {
    const dt = new Date(Date.UTC(curY, curM - 1 - i, 15, 5, 0, 0));
    keys.add(`${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}`);
  }

  for (const log of logs) {
    const ymd = getAttendanceLogDateYmd(log);
    keys.add(getMonthKeyFromYmd(ymd));
  }

  return Array.from(keys)
    .sort((a, b) => b.localeCompare(a))
    .map((key) => ({
      key,
      label: formatMonthLabel(key),
    }));
}

/**
 * Menghasilkan daftar minggu (Senin – Minggu) yang beririsan dengan bulan terpilih.
 */
export function getWeekOptionsForMonth(
  monthKey: string,
  todayYmd: string
): WeekOption[] {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return [];
  const year = Number(match[1]);
  const month = Number(match[2]);

  const firstDayYmd = `${year}-${String(month).padStart(2, '0')}-01`;
  const lastDayNum = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const lastDayYmd = `${year}-${String(month).padStart(2, '0')}-${String(lastDayNum).padStart(2, '0')}`;

  const currentMondayYmd = getMondayOfWeekYmd(todayYmd);
  let cursorMonday = getMondayOfWeekYmd(firstDayYmd);
  const weeks: WeekOption[] = [];
  let weekNumber = 1;

  while (cursorMonday <= lastDayYmd && weekNumber <= 6) {
    const sundayYmd = getSundayOfWeekYmd(cursorMonday);
    const rangeLabel = formatWeekRangeLabel(cursorMonday, sundayYmd);
    const isCurrentWeek = cursorMonday === currentMondayYmd;
    weeks.push({
      weekNumber,
      mondayYmd: cursorMonday,
      sundayYmd,
      rangeLabel,
      label: `Minggu ${weekNumber} · ${rangeLabel}${isCurrentWeek ? ' (Minggu Ini)' : ''}`,
      isCurrentWeek,
    });
    cursorMonday = addDaysYmd(cursorMonday, 7);
    weekNumber += 1;
  }

  return weeks;
}

/**
 * Menghitung rekap durasi shift (jam desimal) dan log harian Senin–Minggu untuk 1 pegawai.
 */
export function computeWeeklyDutyRecap(
  logs: AttendanceRecord[],
  employeeId: string,
  mondayYmd: string,
  monthKey: string,
  nowMs: number
): WeeklyDutyRecapResult {
  const todayYmd = getIndonesiaDateString(nowMs);
  const sundayYmd = getSundayOfWeekYmd(mondayYmd);

  const buckets: DailyDutyBucket[] = Array.from({ length: 7 }, (_, i) => {
    const dateYmd = addDaysYmd(mondayYmd, i);
    return {
      dayIndex: i,
      dayLabel: DAY_LABELS[i],
      shortLabel: DAY_SHORT_LABELS[i],
      dateYmd,
      dateLabel: formatShortDayDate(dateYmd),
      completedHours: 0,
      liveHours: 0,
      totalHours: 0,
      shiftCount: 0,
      isToday: dateYmd === todayYmd,
      hasActiveShift: false,
    };
  });

  const bucketByDate = new Map<string, DailyDutyBucket>(
    buckets.map((b) => [b.dateYmd, b])
  );

  const weekLogs: AttendanceRecord[] = [];
  let totalCompletedHours = 0;
  let totalLiveHours = 0;
  let monthlyCompletedHours = 0;
  let monthlyLiveHours = 0;
  let monthlyShifts = 0;

  for (const log of logs) {
    if (log.employeeId !== employeeId) continue;

    const logDateYmd = getAttendanceLogDateYmd(log);
    const inSelectedMonth = getMonthKeyFromYmd(logDateYmd) === monthKey;
    const bucket = bucketByDate.get(logDateYmd);

    let completedDur = 0;
    let liveDur = 0;

    if (log.status === 'on_duty') {
      const startMs = new Date(log.clockInIso).getTime();
      if (!Number.isNaN(startMs) && nowMs > startMs) {
        liveDur = (nowMs - startMs) / 3600000;
      }
    } else if (typeof log.durationHours === 'number' && log.durationHours > 0) {
      completedDur = log.durationHours;
    } else if (log.clockInIso && log.clockOutIso) {
      const startMs = new Date(log.clockInIso).getTime();
      const endMs = new Date(log.clockOutIso).getTime();
      if (!Number.isNaN(startMs) && !Number.isNaN(endMs) && endMs > startMs) {
        completedDur = (endMs - startMs) / 3600000;
      }
    }

    if (inSelectedMonth) {
      monthlyCompletedHours += completedDur;
      monthlyLiveHours += liveDur;
      monthlyShifts += 1;
    }

    if (bucket) {
      weekLogs.push(log);
      bucket.completedHours += completedDur;
      bucket.liveHours += liveDur;
      bucket.totalHours = bucket.completedHours + bucket.liveHours;
      bucket.shiftCount += 1;
      if (log.status === 'on_duty') {
        bucket.hasActiveShift = true;
      }
      totalCompletedHours += completedDur;
      totalLiveHours += liveDur;
    }
  }

  weekLogs.sort((a, b) => b.clockInIso.localeCompare(a.clockInIso));
  const activeDaysCount = buckets.filter((b) => b.shiftCount > 0).length;

  return {
    mondayYmd,
    sundayYmd,
    rangeLabel: formatWeekRangeLabel(mondayYmd, sundayYmd),
    days: buckets,
    totalCompletedHours: Number(totalCompletedHours.toFixed(2)),
    totalLiveHours: Number(totalLiveHours.toFixed(2)),
    totalHours: Number((totalCompletedHours + totalLiveHours).toFixed(2)),
    totalShifts: weekLogs.length,
    activeDaysCount,
    weekLogs,
    monthlyCompletedHours: Number(monthlyCompletedHours.toFixed(2)),
    monthlyLiveHours: Number(monthlyLiveHours.toFixed(2)),
    monthlyShifts,
  };
}

/**
 * Format jam desimal menjadi teks ringkas "Xj Ym" (contoh: 3.96 -> "3j 58m").
 */
export function formatHoursMinutes(hours: number): string {
  const safe = Math.max(0, Number.isFinite(hours) ? hours : 0);
  const totalMinutes = Math.round(safe * 60);
  const h = Math.floor(totalMinutes / 60);
  const m = totalMinutes % 60;
  if (h === 0) return `${m}m`;
  if (m === 0) return `${h}j`;
  return `${h}j ${m}m`;
}
