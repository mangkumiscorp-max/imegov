import { DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import type {
  AttendanceRecord,
  EmployeeRecord,
  LeaveRequestRecord,
} from '../types/hr';
import { getIndonesiaDateString } from './indonesiaTime';

const ID_MONTH_MAP: Record<string, number> = {
  januari: 1,
  jan: 1,
  februari: 2,
  feb: 2,
  maret: 3,
  mar: 3,
  april: 4,
  apr: 4,
  mei: 5,
  may: 5,
  juni: 6,
  jun: 6,
  juli: 7,
  jul: 7,
  agustus: 8,
  agu: 8,
  aug: 8,
  september: 9,
  sep: 9,
  sept: 9,
  oktober: 10,
  okt: 10,
  oct: 10,
  november: 11,
  nov: 11,
  desember: 12,
  des: 12,
  dec: 12,
};

const ID_DAY_NAMES = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const ID_MONTH_NAMES = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function toYmd(year: number, month: number, day: number): string {
  return `${year}-${pad2(month)}-${pad2(day)}`;
}

function isValidYmd(ymd: string): boolean {
  const m = ymd.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

export function addDaysYmd(ymd: string, days: number): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function getMondayOfWeekYmd(ymd: string): string {
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const day = dt.getUTCDay(); // 0=Sun..6=Sat
  const diffToMonday = day === 0 ? -6 : 1 - day;
  dt.setUTCDate(dt.getUTCDate() + diffToMonday);
  return toYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

export function enumerateDatesYmd(startYmd: string, endYmd: string): string[] {
  if (!isValidYmd(startYmd) || !isValidYmd(endYmd) || endYmd < startYmd) {
    return [];
  }
  const out: string[] = [];
  let cursor = startYmd;
  let guard = 0;
  while (cursor <= endYmd && guard < 400) {
    out.push(cursor);
    cursor = addDaysYmd(cursor, 1);
    guard += 1;
  }
  return out;
}

export function formatYmdIndonesian(ymd: string, withDayName = false): string {
  if (!isValidYmd(ymd)) return ymd;
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const monthName = ID_MONTH_NAMES[m - 1] || '';
  const base = `${d} ${monthName} ${y}`;
  return withDayName ? `${ID_DAY_NAMES[dt.getUTCDay()]}, ${base}` : base;
}

export function getDayNameId(ymd: string): string {
  if (!isValidYmd(ymd)) return '';
  const [y, m, d] = ymd.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return ID_DAY_NAMES[dt.getUTCDay()] || '';
}

export function formatHoursLabel(hours: number): string {
  const safe = Math.max(0, Number.isFinite(hours) ? hours : 0);
  const totalMins = Math.round(safe * 60);
  const h = Math.floor(totalMins / 60);
  const m = totalMins % 60;
  if (h === 0 && m === 0) return '0j';
  if (m === 0) return `${h}j`;
  return `${h}j ${m}m`;
}

/**
 * Parses leave date ranges from ISO fields or Indonesian Discord text labels like:
 * - "23 Desember 2026"
 * - "24 - 30 Desember 2026"
 * - "28 Des - 2 Jan 2027"
 * - "28 Desember 2026 - 2 Januari 2027"
 */
export function resolveLeaveDateRange(
  req: LeaveRequestRecord
): { startYmd: string; endYmd: string } | null {
  if (req.startDate && isValidYmd(req.startDate.trim())) {
    const start = req.startDate.trim();
    const end =
      req.endDate && isValidYmd(req.endDate.trim()) && req.endDate.trim() >= start
        ? req.endDate.trim()
        : start;
    return { startYmd: start, endYmd: end };
  }

  const label = (req.dateLabel || '').trim();
  if (label && label !== '-') {
    const normalized = label
      .replace(/[–—]/g, '-')
      .replace(/\s+/g, ' ')
      .toLowerCase();

    // Case 1: "28 desember 2026 - 2 januari 2027"
    const mFullRange = normalized.match(
      /^(\d{1,2})\s+([a-z]+)\s+(\d{4})\s*-\s*(\d{1,2})\s+([a-z]+)\s+(\d{4})$/
    );
    if (mFullRange) {
      const mo1 = ID_MONTH_MAP[mFullRange[2]];
      const mo2 = ID_MONTH_MAP[mFullRange[5]];
      if (mo1 && mo2) {
        const s = toYmd(Number(mFullRange[3]), mo1, Number(mFullRange[1]));
        const e = toYmd(Number(mFullRange[6]), mo2, Number(mFullRange[4]));
        if (isValidYmd(s) && isValidYmd(e)) {
          return s <= e ? { startYmd: s, endYmd: e } : { startYmd: e, endYmd: s };
        }
      }
    }

    // Case 2: "28 des - 2 jan 2027"
    const mCrossMonth = normalized.match(
      /^(\d{1,2})\s+([a-z]+)\s*-\s*(\d{1,2})\s+([a-z]+)\s+(\d{4})$/
    );
    if (mCrossMonth) {
      const mo1 = ID_MONTH_MAP[mCrossMonth[2]];
      const mo2 = ID_MONTH_MAP[mCrossMonth[4]];
      const y2 = Number(mCrossMonth[5]);
      if (mo1 && mo2) {
        const y1 = mo1 > mo2 ? y2 - 1 : y2;
        const s = toYmd(y1, mo1, Number(mCrossMonth[1]));
        const e = toYmd(y2, mo2, Number(mCrossMonth[3]));
        if (isValidYmd(s) && isValidYmd(e)) {
          return { startYmd: s, endYmd: e };
        }
      }
    }

    // Case 3: "24 - 30 desember 2026"
    const mSameMonth = normalized.match(
      /^(\d{1,2})\s*-\s*(\d{1,2})\s+([a-z]+)\s+(\d{4})$/
    );
    if (mSameMonth) {
      const mo = ID_MONTH_MAP[mSameMonth[3]];
      const y = Number(mSameMonth[4]);
      if (mo) {
        const s = toYmd(y, mo, Number(mSameMonth[1]));
        const e = toYmd(y, mo, Number(mSameMonth[2]));
        if (isValidYmd(s) && isValidYmd(e)) {
          return s <= e ? { startYmd: s, endYmd: e } : { startYmd: e, endYmd: s };
        }
      }
    }

    // Case 4: "23 desember 2026"
    const mSingle = normalized.match(/^(\d{1,2})\s+([a-z]+)\s+(\d{4})$/);
    if (mSingle) {
      const mo = ID_MONTH_MAP[mSingle[2]];
      if (mo) {
        const s = toYmd(Number(mSingle[3]), mo, Number(mSingle[1]));
        if (isValidYmd(s)) return { startYmd: s, endYmd: s };
      }
    }
  }

  // Fallback to submission date (especially for Dinas Luar messages without explicit Tanggal line)
  if (req.submittedAt) {
    const ms = new Date(req.submittedAt).getTime();
    if (Number.isFinite(ms)) {
      const ymd = getIndonesiaDateString(ms);
      if (isValidYmd(ymd)) return { startYmd: ymd, endYmd: ymd };
    }
  }

  return null;
}

function normalizeName(str: string): string {
  return str
    .toLowerCase()
    .replace(/^gov\s*-\s*/i, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function doesLeaveMatchEmployee(
  req: LeaveRequestRecord,
  emp: EmployeeRecord
): boolean {
  const empNorm = normalizeName(emp.fullName);
  if (!empNorm) return false;
  const empFirst = empNorm.split(' ')[0] || '';

  // Support multi-name Dinas Luar like "Aura, Genji, Luna"
  const rawNames = (req.employeeName || '')
    .split(/[,&;/]+/)
    .map((n) => normalizeName(n))
    .filter(Boolean);

  for (const part of rawNames) {
    if (part === empNorm) return true;
    if (part.length >= 3 && (empNorm.includes(part) || part.includes(empNorm))) {
      return true;
    }
    // Single first-name token in multi-name Dinas Luar list (e.g., "Genji" matches "Genji Kazuhira")
    if (
      req.type === 'dinas_luar' &&
      rawNames.length > 1 &&
      part.length >= 3 &&
      !part.includes(' ') &&
      empFirst === part
    ) {
      return true;
    }
  }

  return false;
}

export type DailyReviewStatus =
  | 'masuk'
  | 'masuk_izin'
  | 'izin'
  | 'dinas_luar'
  | 'alpa'
  | 'mendatang';

export interface DailyReviewEntry {
  dateYmd: string;
  dayName: string;
  status: DailyReviewStatus;
  dutyHours: number;
  sessionsCount: number;
  note: string;
  leaveStatus?: 'approved' | 'pending' | 'rejected';
}

export interface EmployeeReviewSummary {
  employee: EmployeeRecord;
  rankTitle: string;
  departmentName: string;
  periodStart: string;
  periodEnd: string;
  evaluatedDaysCount: number;
  presentDays: number;
  dutyHours: number;
  dutySessionsCount: number;
  izinDaysApproved: number;
  izinDaysPending: number;
  izinRequestsCount: number;
  dinasLuarCount: number;
  dinasLuarDays: number;
  absentNoNoticeDays: number;
  disciplineLabel: 'Sangat Baik' | 'Baik' | 'Perlu Evaluasi' | 'Perlu Pembinaan';
  dailyEntries: DailyReviewEntry[];
}

export function buildAttendanceLeaveReview(params: {
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  leaveRequests: LeaveRequestRecord[];
  startDate: string;
  endDate: string;
  nowMs?: number;
}): {
  periodStart: string;
  periodEnd: string;
  todayYmd: string;
  totalCalendarDays: number;
  evaluatedDays: number;
  summaries: EmployeeReviewSummary[];
  totals: {
    employees: number;
    presentDays: number;
    dutyHours: number;
    izinDaysApproved: number;
    izinDaysPending: number;
    dinasLuarCount: number;
    absentNoNoticeDays: number;
  };
} {
  const nowMs = params.nowMs ?? Date.now();
  const todayYmd = getIndonesiaDateString(nowMs);
  const dates = enumerateDatesYmd(params.startDate, params.endDate);
  const evaluatedDates = dates.filter((d) => d <= todayYmd);

  const summaries: EmployeeReviewSummary[] = params.employees.map((emp) => {
    const rankTitle = RANK_MAP[emp.rankId]?.title ?? emp.rankId;
    const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
    const departmentName = dept ? dept.name : 'Belum Ditempatkan';

    // Group attendance logs by date for this employee
    const attByDate = new Map<
      string,
      { hours: number; count: number; onDuty: boolean }
    >();
    let totalDutyHours = 0;
    let totalDutySessions = 0;

    for (const log of params.attendanceLogs) {
      if (log.employeeId !== emp.id) continue;
      const logDate = (log.date || '').trim();
      if (!isValidYmd(logDate) || logDate < params.startDate || logDate > params.endDate) {
        continue;
      }
      let sessionHrs = Number(log.durationHours || 0);
      if (log.status === 'on_duty' && log.clockInIso) {
        const startMs = new Date(log.clockInIso).getTime();
        if (Number.isFinite(startMs) && nowMs > startMs) {
          sessionHrs = Math.max(sessionHrs, (nowMs - startMs) / 3600000);
        }
      }
      const prev = attByDate.get(logDate) ?? { hours: 0, count: 0, onDuty: false };
      attByDate.set(logDate, {
        hours: prev.hours + Math.max(0, sessionHrs),
        count: prev.count + 1,
        onDuty: prev.onDuty || log.status === 'on_duty',
      });
      totalDutyHours += Math.max(0, sessionHrs);
      totalDutySessions += 1;
    }

    // Match leave requests & dinas luar for this employee
    const izinByDate = new Map<string, LeaveRequestRecord>();
    const dinasByDate = new Map<string, LeaveRequestRecord[]>();
    const matchedIzinIds = new Set<string>();
    const matchedDinasIds = new Set<string>();

    for (const req of params.leaveRequests) {
      if (!doesLeaveMatchEmployee(req, emp)) continue;
      const range = resolveLeaveDateRange(req);
      if (!range) continue;

      const overlaps =
        range.endYmd >= params.startDate && range.startYmd <= params.endDate;
      if (!overlaps) continue;

      const clampedStart =
        range.startYmd < params.startDate ? params.startDate : range.startYmd;
      const clampedEnd =
        range.endYmd > params.endDate ? params.endDate : range.endYmd;
      const coveredDays = enumerateDatesYmd(clampedStart, clampedEnd);

      if (req.type === 'izin') {
        if (req.status !== 'rejected') {
          matchedIzinIds.add(req.id);
          for (const d of coveredDays) {
            const existing = izinByDate.get(d);
            if (!existing || (existing.status === 'pending' && req.status === 'approved')) {
              izinByDate.set(d, req);
            }
          }
        }
      } else {
        if (req.status !== 'rejected') {
          matchedDinasIds.add(req.id);
          for (const d of coveredDays) {
            const arr = dinasByDate.get(d) ?? [];
            arr.push(req);
            dinasByDate.set(d, arr);
          }
        }
      }
    }

    let presentDays = 0;
    let izinDaysApproved = 0;
    let izinDaysPending = 0;
    let dinasLuarDays = 0;
    let absentNoNoticeDays = 0;

    const dailyEntries: DailyReviewEntry[] = dates.map((d) => {
      const att = attByDate.get(d);
      const izin = izinByDate.get(d);
      const dinas = dinasByDate.get(d);
      const isFuture = d > todayYmd;

      if (att && att.count > 0) {
        presentDays += 1;
        const notes: string[] = [];
        if (att.onDuty) notes.push('Sedang On Duty');
        if (dinas && dinas.length > 0) {
          notes.push(`Dinas Luar: ${dinas.map((x) => x.location || '-').join(', ')}`);
          dinasLuarDays += 1;
        }
        const dutyNote = notes.join(' · ') || `${att.count} sesi absensi`;

        if (izin) {
          if (izin.status === 'approved') izinDaysApproved += 1;
          else izinDaysPending += 1;
          const izinNote = `${izin.status === 'approved' ? '✅ ' : '⏳ '}${izin.reasonIc || 'Izin'}${
            izin.reasonOoc && izin.reasonOoc !== '-' ? ` (OOC: ${izin.reasonOoc})` : ''
          }`;
          return {
            dateYmd: d,
            dayName: getDayNameId(d),
            status: 'masuk_izin',
            dutyHours: Number(att.hours.toFixed(2)),
            sessionsCount: att.count,
            note: `${dutyNote} / ${izinNote}`,
            leaveStatus: izin.status,
          };
        }

        return {
          dateYmd: d,
          dayName: getDayNameId(d),
          status: 'masuk',
          dutyHours: Number(att.hours.toFixed(2)),
          sessionsCount: att.count,
          note: dutyNote,
        };
      }

      if (dinas && dinas.length > 0) {
        dinasLuarDays += 1;
        return {
          dateYmd: d,
          dayName: getDayNameId(d),
          status: 'dinas_luar',
          dutyHours: 0,
          sessionsCount: 0,
          note: dinas
            .map((x) => `${x.location || '-'} — ${x.reasonIc || ''}`)
            .join('; '),
          leaveStatus: dinas[0].status,
        };
      }

      if (izin) {
        if (izin.status === 'approved') izinDaysApproved += 1;
        else izinDaysPending += 1;
        return {
          dateYmd: d,
          dayName: getDayNameId(d),
          status: 'izin',
          dutyHours: 0,
          sessionsCount: 0,
          note: `${izin.status === 'approved' ? '✅ ' : '⏳ '}${izin.reasonIc || 'Izin'}${
            izin.reasonOoc && izin.reasonOoc !== '-' ? ` (OOC: ${izin.reasonOoc})` : ''
          }`,
          leaveStatus: izin.status,
        };
      }

      if (isFuture) {
        return {
          dateYmd: d,
          dayName: getDayNameId(d),
          status: 'mendatang',
          dutyHours: 0,
          sessionsCount: 0,
          note: '-',
        };
      }

      absentNoNoticeDays += 1;
      return {
        dateYmd: d,
        dayName: getDayNameId(d),
        status: 'alpa',
        dutyHours: 0,
        sessionsCount: 0,
        note: 'Tidak masuk & tidak ada surat izin',
      };
    });

    let disciplineLabel: EmployeeReviewSummary['disciplineLabel'] = 'Sangat Baik';
    if (absentNoNoticeDays >= 3) disciplineLabel = 'Perlu Pembinaan';
    else if (absentNoNoticeDays >= 1) disciplineLabel = 'Perlu Evaluasi';
    else if (presentDays === 0 && izinDaysApproved === 0 && dinasLuarDays === 0) {
      disciplineLabel = 'Perlu Evaluasi';
    } else if (presentDays >= Math.max(1, evaluatedDates.length - 1)) {
      disciplineLabel = 'Sangat Baik';
    } else {
      disciplineLabel = 'Baik';
    }

    return {
      employee: emp,
      rankTitle,
      departmentName,
      periodStart: params.startDate,
      periodEnd: params.endDate,
      evaluatedDaysCount: evaluatedDates.length,
      presentDays,
      dutyHours: Number(totalDutyHours.toFixed(2)),
      dutySessionsCount: totalDutySessions,
      izinDaysApproved,
      izinDaysPending,
      izinRequestsCount: matchedIzinIds.size,
      dinasLuarCount: matchedDinasIds.size,
      dinasLuarDays,
      absentNoNoticeDays,
      disciplineLabel,
      dailyEntries,
    };
  });

  summaries.sort((a, b) => {
    if (b.dutyHours !== a.dutyHours) return b.dutyHours - a.dutyHours;
    if (b.presentDays !== a.presentDays) return b.presentDays - a.presentDays;
    return a.employee.fullName.localeCompare(b.employee.fullName);
  });

  const totals = summaries.reduce(
    (acc, s) => ({
      employees: acc.employees + 1,
      presentDays: acc.presentDays + s.presentDays,
      dutyHours: Number((acc.dutyHours + s.dutyHours).toFixed(2)),
      izinDaysApproved: acc.izinDaysApproved + s.izinDaysApproved,
      izinDaysPending: acc.izinDaysPending + s.izinDaysPending,
      dinasLuarCount: acc.dinasLuarCount + s.dinasLuarCount,
      absentNoNoticeDays: acc.absentNoNoticeDays + s.absentNoNoticeDays,
    }),
    {
      employees: 0,
      presentDays: 0,
      dutyHours: 0,
      izinDaysApproved: 0,
      izinDaysPending: 0,
      dinasLuarCount: 0,
      absentNoNoticeDays: 0,
    }
  );

  return {
    periodStart: params.startDate,
    periodEnd: params.endDate,
    todayYmd,
    totalCalendarDays: dates.length,
    evaluatedDays: evaluatedDates.length,
    summaries,
    totals,
  };
}
