import React, { useEffect, useMemo, useState } from 'react';
import {
  Calendar,
  ChevronLeft,
  ChevronRight,
  Clock,
  RotateCcw,
} from 'lucide-react';
import { AttendanceRecord, EmployeeRecord } from '../types/hr';
import {
  formatDurationClock,
  formatIndonesiaDateLabel,
  formatIndonesiaTimeShort,
  getIndonesiaDateString,
} from '../utils/indonesiaTime';
import {
  addDaysYmd,
  computeWeeklyDutyRecap,
  formatHoursMinutes,
  formatMonthLabel,
  getAttendanceLogDateYmd,
  getAvailableMonthOptions,
  getMondayOfWeekYmd,
  getMonthKeyFromYmd,
  getWeekOptionsForMonth,
  WEEKLY_MIN_DUTY_HOURS,
} from '../utils/weeklyDuty';

interface WeeklyDutyRecapPanelProps {
  employee: EmployeeRecord;
  attendanceLogs: AttendanceRecord[];
  nowMs?: number;
  title?: string;
  compact?: boolean;
}

export const WeeklyDutyRecapPanel: React.FC<WeeklyDutyRecapPanelProps> = ({
  employee,
  attendanceLogs,
  nowMs: externalNowMs,
  title = 'Rekap Jam Duty Mingguan (Senin – Minggu)',
  compact = false,
}) => {
  const [internalNowMs, setInternalNowMs] = useState<number>(() => Date.now());
  const nowMs = externalNowMs ?? internalNowMs;

  useEffect(() => {
    if (externalNowMs !== undefined) return;
    const id = window.setInterval(() => setInternalNowMs(Date.now()), 15000);
    return () => window.clearInterval(id);
  }, [externalNowMs]);

  const todayYmd = useMemo(() => getIndonesiaDateString(nowMs), [nowMs]);
  const currentMondayYmd = useMemo(() => getMondayOfWeekYmd(todayYmd), [todayYmd]);
  const currentMonthKey = useMemo(() => getMonthKeyFromYmd(todayYmd), [todayYmd]);

  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonthKey);
  const [selectedMonday, setSelectedMonday] = useState<string>(currentMondayYmd);
  const [focusedDateYmd, setFocusedDateYmd] = useState<string | null>(null);

  const employeeLogs = useMemo(
    () => attendanceLogs.filter((l) => l.employeeId === employee.id),
    [attendanceLogs, employee.id]
  );

  // Reset to current week when switching employee
  useEffect(() => {
    setSelectedMonth(currentMonthKey);
    setSelectedMonday(currentMondayYmd);
    setFocusedDateYmd(null);
  }, [employee.id, currentMonthKey, currentMondayYmd]);

  const monthOptions = useMemo(
    () => getAvailableMonthOptions(employeeLogs, todayYmd),
    [employeeLogs, todayYmd]
  );

  const weekOptions = useMemo(
    () => getWeekOptionsForMonth(selectedMonth, todayYmd),
    [selectedMonth, todayYmd]
  );

  // Keep selectedMonday valid inside selectedMonth
  useEffect(() => {
    if (weekOptions.length === 0) return;
    if (!weekOptions.some((w) => w.mondayYmd === selectedMonday)) {
      const currentInMonth = weekOptions.find((w) => w.isCurrentWeek);
      setSelectedMonday(currentInMonth ? currentInMonth.mondayYmd : weekOptions[0].mondayYmd);
      setFocusedDateYmd(null);
    }
  }, [weekOptions, selectedMonday]);

  const handleSelectMonth = (nextMonthKey: string) => {
    setSelectedMonth(nextMonthKey);
    setFocusedDateYmd(null);
    const nextWeeks = getWeekOptionsForMonth(nextMonthKey, todayYmd);
    if (nextWeeks.length > 0) {
      const currentInNext = nextWeeks.find((w) => w.isCurrentWeek);
      setSelectedMonday(
        currentInNext ? currentInNext.mondayYmd : nextWeeks[nextWeeks.length - 1].mondayYmd
      );
    }
  };

  const handleStepWeek = (deltaWeeks: number) => {
    const nextMonday = addDaysYmd(selectedMonday, deltaWeeks * 7);
    const nextMonth = getMonthKeyFromYmd(addDaysYmd(nextMonday, 3)); // Thursday decides primary month cleanly
    setSelectedMonth(nextMonth);
    setSelectedMonday(nextMonday);
    setFocusedDateYmd(null);
  };

  const handleJumpToCurrentWeek = () => {
    setSelectedMonth(currentMonthKey);
    setSelectedMonday(currentMondayYmd);
    setFocusedDateYmd(null);
  };

  const recap = useMemo(
    () =>
      computeWeeklyDutyRecap(
        employeeLogs,
        employee.id,
        selectedMonday,
        selectedMonth,
        nowMs
      ),
    [employeeLogs, employee.id, selectedMonday, selectedMonth, nowMs]
  );

  const activeWeekOption = weekOptions.find((w) => w.mondayYmd === selectedMonday);
  const isViewingCurrentWeek = selectedMonday === currentMondayYmd;

  const maxDayHours = useMemo(() => {
    const peak = Math.max(...recap.days.map((d) => d.totalHours), 0);
    return Math.max(4, peak);
  }, [recap.days]);

  const displayedLogs = useMemo(() => {
    if (!focusedDateYmd) return recap.weekLogs;
    return recap.weekLogs.filter((l) => getAttendanceLogDateYmd(l) === focusedDateYmd);
  }, [recap.weekLogs, focusedDateYmd]);

  const targetPct = Math.min(100, Math.round((recap.totalHours / WEEKLY_MIN_DUTY_HOURS) * 100));
  const selectedMonthLabel = formatMonthLabel(selectedMonth);

  return (
    <div
      className={
        compact
          ? 'space-y-4'
          : 'bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]'
      }
    >
      {/* Header & Month/Week Filter Controls */}
      <div
        className={
          compact
            ? 'space-y-3 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3.5'
            : 'px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] space-y-3.5'
        }
      >
        <div className="flex flex-wrap items-start justify-between gap-2.5">
          <div className="flex items-start gap-2.5 min-w-0">
            <div className="w-8 h-8 bg-[#111113] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] flex items-center justify-center shrink-0 mt-0.5">
              <Calendar className="w-4 h-4 text-[#ea6c1f]" />
            </div>
            <div className="min-w-0">
              <h3 className="text-sm sm:text-base font-bold text-[#111113] dark:text-[#F3F1EC] leading-snug">
                {title}
              </h3>
              <p className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                {employee.fullName} ({employee.nip}) · Periode:{' '}
                <strong className="text-[#111113] dark:text-[#F3F1EC]">
                  Sen {recap.rangeLabel} Min
                </strong>{' '}
                (WIB)
              </p>
            </div>
          </div>

          {!isViewingCurrentWeek && (
            <button
              type="button"
              onClick={handleJumpToCurrentWeek}
              className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#d35400] text-white font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#111113] transition-colors cursor-pointer shrink-0"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Minggu Ini
            </button>
          )}
        </div>

        {/* Filter Bar: Month + Week + Prev/Next */}
        <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
          <div className="sm:col-span-4">
            <label
              htmlFor={`duty-month-${employee.id}`}
              className="v1-label block mb-1"
            >
              Filter Bulan
            </label>
            <select
              id={`duty-month-${employee.id}`}
              value={selectedMonth}
              onChange={(e) => handleSelectMonth(e.target.value)}
              className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
            >
              {monthOptions.map((opt) => (
                <option key={opt.key} value={opt.key}>
                  {opt.label}
                </option>
              ))}
            </select>
          </div>

          <div className="sm:col-span-8">
            <label
              htmlFor={`duty-week-${employee.id}`}
              className="v1-label block mb-1"
            >
              Filter Minggu (Senin – Minggu)
            </label>
            <div className="flex items-stretch gap-1.5">
              <button
                type="button"
                onClick={() => handleStepWeek(-1)}
                title="Minggu Sebelumnya"
                aria-label="Minggu sebelumnya"
                className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer shrink-0"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>

              <select
                id={`duty-week-${employee.id}`}
                value={selectedMonday}
                onChange={(e) => {
                  setSelectedMonday(e.target.value);
                  setFocusedDateYmd(null);
                }}
                className="flex-1 min-w-0 min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
              >
                {weekOptions.map((opt) => (
                  <option key={opt.mondayYmd} value={opt.mondayYmd}>
                    {opt.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                onClick={() => handleStepWeek(1)}
                title="Minggu Berikutnya"
                aria-label="Minggu berikutnya"
                className="min-w-[42px] min-h-[42px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer shrink-0"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      </div>

      {/* Body Content */}
      <div className={compact ? 'space-y-4' : 'p-4 sm:p-5 space-y-5'}>
        {/* KPI Summary Strip */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div className="p-3.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] space-y-1">
            <div className="v1-label">Total {activeWeekOption ? `Minggu ${activeWeekOption.weekNumber}` : 'Minggu Ini'}</div>
            <div className="font-mono text-xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {recap.totalHours.toFixed(2)}{' '}
              <span className="text-xs font-semibold text-[#111113]/65 dark:text-[#F3F1EC]/65">
                JAM
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70">
              ≈ {formatHoursMinutes(recap.totalHours)}
              {recap.totalLiveHours > 0 && (
                <span className="text-emerald-700 dark:text-emerald-400 font-bold">
                  {' '}
                  · +{recap.totalLiveHours.toFixed(2)}j aktif
                </span>
              )}
            </div>
          </div>

          <div className="p-3.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] space-y-1">
            <div className="v1-label">Aktivitas Shift (Sen–Min)</div>
            <div className="font-mono text-xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {recap.totalShifts}{' '}
              <span className="text-xs font-semibold text-[#111113]/65 dark:text-[#F3F1EC]/65">
                SHIFT
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70">
              Aktif {recap.activeDaysCount} dari 7 hari
            </div>
          </div>

          <div className="p-3.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] space-y-1">
            <div className="v1-label">Akumulasi {selectedMonthLabel}</div>
            <div className="font-mono text-xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {(recap.monthlyCompletedHours + recap.monthlyLiveHours).toFixed(2)}{' '}
              <span className="text-xs font-semibold text-[#111113]/65 dark:text-[#F3F1EC]/65">
                JAM
              </span>
            </div>
            <div className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70">
              {recap.monthlyShifts} shift tercatat bulan ini
            </div>
          </div>
        </div>

        {/* Target Indicator Bar (14 Jam Minimum Standar Pedoman) */}
        <div className="space-y-1.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono">
            <span className="font-bold text-[#111113] dark:text-[#F3F1EC]">
              PROGRES TARGET MINGGUAN ({WEEKLY_MIN_DUTY_HOURS} JAM)
            </span>
            <span
              className={`font-bold tabular-nums ${
                recap.totalHours >= WEEKLY_MIN_DUTY_HOURS
                  ? 'text-[#15803d] dark:text-emerald-400'
                  : 'text-[#d35400] dark:text-[#fb923c]'
              }`}
            >
              {recap.totalHours.toFixed(2)} / {WEEKLY_MIN_DUTY_HOURS} JAM ({targetPct}%)
            </span>
          </div>
          <div className="w-full h-2.5 bg-[#111113]/10 dark:bg-[#0D1117] border border-[#111113] dark:border-[#3B4659] overflow-hidden">
            <div
              className={`h-full transition-all duration-300 ${
                recap.totalHours >= WEEKLY_MIN_DUTY_HOURS ? 'bg-[#15803d]' : 'bg-[#d35400]'
              }`}
              style={{ width: `${targetPct}%` }}
            />
          </div>
        </div>

        {/* 7-Day Monday–Sunday Interactive Breakdown */}
        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="v1-label">
              Rincian Harian (Senin – Minggu) · Klik hari untuk memfilter shift
            </div>
            {focusedDateYmd && (
              <button
                type="button"
                onClick={() => setFocusedDateYmd(null)}
                className="font-mono text-[10px] font-bold uppercase text-[#d35400] dark:text-[#fb923c] underline cursor-pointer"
              >
                Tampilkan Semua Hari
              </button>
            )}
          </div>

          <div className="grid grid-cols-7 gap-1.5 sm:gap-2.5">
            {recap.days.map((day) => {
              const heightPct =
                day.totalHours > 0
                  ? Math.max(10, Math.min(100, (day.totalHours / maxDayHours) * 100))
                  : 0;
              const isSelected = focusedDateYmd === day.dateYmd;

              return (
                <button
                  key={day.dateYmd}
                  type="button"
                  onClick={() =>
                    setFocusedDateYmd((prev) =>
                      prev === day.dateYmd ? null : day.dateYmd
                    )
                  }
                  className={`flex flex-col items-center p-1.5 sm:p-2.5 border transition-colors cursor-pointer text-center ${
                    isSelected
                      ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white border-[#111113] dark:border-[#fb923c] shadow-[2px_2px_0px_#d35400] dark:shadow-[2px_2px_0px_#000000]'
                      : day.isToday
                      ? 'bg-[#fff7ed] dark:bg-amber-950/35 border-2 border-[#d35400] dark:border-[#fb923c] text-[#111113] dark:text-[#F3F1EC]'
                      : 'bg-[#F8F7F4] dark:bg-[#1E2530] border-[#111113]/40 dark:border-[#3B4659] text-[#111113] dark:text-[#F3F1EC] hover:border-[#111113] dark:hover:border-[#F3F1EC]'
                  }`}
                >
                  <span className="font-mono text-[10px] sm:text-[11px] font-bold tracking-wider">
                    {day.shortLabel}
                  </span>
                  <span
                    className={`font-mono text-[9px] sm:text-[10px] mt-0.5 whitespace-nowrap ${
                      isSelected
                        ? 'text-white/80'
                        : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                    }`}
                  >
                    {day.dateLabel.replace(' ', '\u00A0').split('\u00A0')[0]}
                    <span className="hidden sm:inline">
                      {' '}
                      {day.dateLabel.split(' ')[1] || ''}
                    </span>
                  </span>

                  {/* Vertical Bar */}
                  <div
                    className={`w-full max-w-[34px] h-16 sm:h-20 my-2 border flex items-end justify-center overflow-hidden ${
                      isSelected
                        ? 'bg-white/15 border-white/40'
                        : 'bg-white dark:bg-[#0D1117] border-[#111113]/25 dark:border-[#3B4659]'
                    }`}
                  >
                    {heightPct > 0 && (
                      <div
                        className={`w-full transition-all duration-300 ${
                          day.hasActiveShift
                            ? 'bg-emerald-500'
                            : isSelected
                            ? 'bg-[#fb923c]'
                            : day.isToday
                            ? 'bg-[#d35400]'
                            : 'bg-[#111113] dark:bg-[#ea6c1f]'
                        }`}
                        style={{ height: `${heightPct}%` }}
                      />
                    )}
                  </div>

                  <span className="font-mono text-[10px] sm:text-[11px] font-bold tabular-nums leading-none flex items-center gap-0.5">
                    {day.hasActiveShift && (
                      <span
                        className="w-1.5 h-1.5 rounded-full bg-emerald-500 inline-block animate-pulse"
                        title="Sedang bertugas"
                      />
                    )}
                    {day.totalHours > 0 ? `${day.totalHours.toFixed(1)}j` : '—'}
                  </span>
                </button>
              );
            })}
          </div>
        </div>

        {/* Filtered Shift Table / List for Selected Week */}
        <div className="border border-[#111113] dark:border-[#3B4659]">
          <div className="px-3.5 py-2.5 bg-[#F8F7F4] dark:bg-[#1E2530] border-b border-[#111113] dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5">
              <Clock className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c]" />
              {focusedDateYmd
                ? `Log Shift · ${formatIndonesiaDateLabel(focusedDateYmd)}`
                : `Detail Shift · ${recap.rangeLabel}`}
            </span>
            <span className="font-mono text-[10px] font-bold text-[#111113]/65 dark:text-[#F3F1EC]/65">
              {displayedLogs.length} CATATAN
            </span>
          </div>

          {displayedLogs.length === 0 ? (
            <div className="p-5 text-center text-xs font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60">
              {focusedDateYmd
                ? 'Tidak ada catatan duty pada hari ini.'
                : `Belum ada catatan duty pada periode Senin – Minggu (${recap.rangeLabel}).`}
            </div>
          ) : (
            <>
              {/* Mobile cards */}
              <div className="sm:hidden divide-y divide-[#111113]/15 dark:divide-[#3B4659] max-h-60 overflow-y-auto">
                {displayedLogs.map((log) => (
                  <div key={log.id} className="p-3 space-y-1 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {formatIndonesiaDateLabel(getAttendanceLogDateYmd(log))}
                      </span>
                      <span
                        className={`font-mono text-[10px] font-bold uppercase ${
                          log.status === 'on_duty'
                            ? 'text-emerald-700 dark:text-emerald-400'
                            : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                        }`}
                      >
                        {log.status === 'on_duty' ? 'BERTUGAS' : 'SELESAI'}
                      </span>
                    </div>
                    <div className="flex items-center justify-between font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                      <span>
                        {formatIndonesiaTimeShort(log.clockInIso)} →{' '}
                        {formatIndonesiaTimeShort(log.clockOutIso)}
                      </span>
                      <span className="font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                        {log.status === 'on_duty'
                          ? formatDurationClock(log.clockInIso, nowMs)
                          : `${(log.durationHours || 0).toFixed(2)}j`}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop table */}
              <div className="hidden sm:block overflow-x-auto max-h-60 overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="border-b border-[#111113]/25 dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase tracking-[0.1em] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                      <th className="py-2 px-3.5">Tanggal</th>
                      <th className="py-2 px-3">Masuk (WIB)</th>
                      <th className="py-2 px-3">Pulang (WIB)</th>
                      <th className="py-2 px-3 text-right">Durasi</th>
                      <th className="py-2 px-3.5 text-right">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
                    {displayedLogs.map((log) => (
                      <tr key={log.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]">
                        <td className="py-2 px-3.5 font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {formatIndonesiaDateLabel(getAttendanceLogDateYmd(log))}
                        </td>
                        <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {formatIndonesiaTimeShort(log.clockInIso)}
                        </td>
                        <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {formatIndonesiaTimeShort(log.clockOutIso)}
                        </td>
                        <td className="py-2 px-3 text-right font-mono font-bold tabular-nums text-[#111113] dark:text-[#F3F1EC]">
                          {log.status === 'on_duty'
                            ? formatDurationClock(log.clockInIso, nowMs)
                            : `${(log.durationHours || 0).toFixed(2)}j`}
                        </td>
                        <td className="py-2 px-3.5 text-right">
                          <span
                            className={`font-mono text-[10px] font-bold uppercase ${
                              log.status === 'on_duty'
                                ? 'text-emerald-700 dark:text-emerald-400'
                                : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                            }`}
                          >
                            {log.status === 'on_duty' ? 'BERTUGAS' : 'SELESAI'}
                          </span>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
