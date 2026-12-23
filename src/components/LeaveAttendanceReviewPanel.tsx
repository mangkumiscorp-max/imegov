import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Database,
  Download,
  Eye,
  FileSpreadsheet,
  FileText,
  Search,
} from 'lucide-react';
import type {
  AttendanceRecord,
  EmployeeRecord,
  LeaveRequestRecord,
} from '../types/hr';
import {
  addDaysYmd,
  buildAttendanceLeaveReview,
  formatHoursLabel,
  formatYmdIndonesian,
  getMondayOfWeekYmd,
  type EmployeeReviewSummary,
} from '../utils/attendanceReview';
import {
  downloadReviewCsv,
  downloadSingleEmployeeReviewPdf,
  downloadTeamReviewPdf,
} from '../utils/exportReviewPdf';
import { getIndonesiaDateString } from '../utils/indonesiaTime';

interface LeaveAttendanceReviewPanelProps {
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  leaveRequests: LeaveRequestRecord[];
  signerName: string;
  onSyncToSheet: () => Promise<{
    ok: boolean;
    tabSynced?: boolean;
    count?: number;
    tabWarning?: string;
    error?: string;
  }>;
}

export const LeaveAttendanceReviewPanel: React.FC<
  LeaveAttendanceReviewPanelProps
> = ({ employees, attendanceLogs, leaveRequests, signerName, onSyncToSheet }) => {
  const todayYmd = useMemo(() => getIndonesiaDateString(Date.now()), []);
  const thisMondayYmd = useMemo(() => getMondayOfWeekYmd(todayYmd), [todayYmd]);

  const [periodMode, setPeriodMode] = useState<'week' | 'custom'>('week');
  const [selectedWeekMonday, setSelectedWeekMonday] = useState<string>(thisMondayYmd);
  const [customStart, setCustomStart] = useState<string>(thisMondayYmd);
  const [customEnd, setCustomEnd] = useState<string>(addDaysYmd(thisMondayYmd, 6));

  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>('all');
  const [search, setSearch] = useState('');
  const [includeDailyDetails, setIncludeDailyDetails] = useState<boolean>(true);
  const [expandedEmpId, setExpandedEmpId] = useState<string | null>(null);

  const [syncingSheet, setSyncingSheet] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const effectiveStart =
    periodMode === 'week' ? selectedWeekMonday : customStart || todayYmd;
  const effectiveEnd =
    periodMode === 'week'
      ? addDaysYmd(selectedWeekMonday, 6)
      : customEnd && customEnd >= effectiveStart
      ? customEnd
      : effectiveStart;

  const review = useMemo(
    () =>
      buildAttendanceLeaveReview({
        employees,
        attendanceLogs,
        leaveRequests,
        startDate: effectiveStart,
        endDate: effectiveEnd,
      }),
    [employees, attendanceLogs, leaveRequests, effectiveStart, effectiveEnd]
  );

  const filteredSummaries = useMemo(() => {
    const q = search.trim().toLowerCase();
    return review.summaries.filter((s) => {
      if (selectedEmployeeId !== 'all' && s.employee.id !== selectedEmployeeId) {
        return false;
      }
      if (q) {
        const hay = `${s.employee.fullName} ${s.employee.nip} ${s.rankTitle} ${s.departmentName}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [review.summaries, selectedEmployeeId, search]);

  const filteredTotals = useMemo(() => {
    return filteredSummaries.reduce(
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
  }, [filteredSummaries]);

  const activeSingleSummary: EmployeeReviewSummary | null = useMemo(() => {
    if (selectedEmployeeId !== 'all') {
      return filteredSummaries[0] ?? null;
    }
    return null;
  }, [selectedEmployeeId, filteredSummaries]);

  const periodLabel = `${formatYmdIndonesian(effectiveStart)} – ${formatYmdIndonesian(effectiveEnd)}`;

  const handleSyncSheet = async () => {
    setFeedback(null);
    setSyncingSheet(true);
    try {
      const res = await onSyncToSheet();
      if (!res.ok) {
        setFeedback({
          type: 'error',
          message: res.error || 'Gagal menyinkronkan database izin & dinas luar ke Google Sheet.',
        });
      } else if (res.tabWarning) {
        setFeedback({
          type: 'warning',
          message: `Tersinkron (${res.count ?? 0} data): ${res.tabWarning}`,
        });
      } else {
        setFeedback({
          type: 'success',
          message: `Berhasil! Seluruh ${res.count ?? 0} data Surat Izin & Dinas Luar (Web & Discord) telah tersimpan ke tab "Izin_Dinas_Luar" di Google Sheet.`,
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menyinkronkan ke Google Sheet.',
      });
    } finally {
      setSyncingSheet(false);
    }
  };

  const handleDownloadMainPdf = () => {
    if (filteredSummaries.length === 0) return;
    if (activeSingleSummary) {
      downloadSingleEmployeeReviewPdf({
        summary: activeSingleSummary,
        periodStart: effectiveStart,
        periodEnd: effectiveEnd,
        signerName,
      });
      return;
    }
    downloadTeamReviewPdf({
      summaries: filteredSummaries,
      totals: filteredTotals,
      periodStart: effectiveStart,
      periodEnd: effectiveEnd,
      evaluatedDays: review.evaluatedDays,
      includeDailyDetails,
      signerName,
    });
  };

  const handleDownloadCsv = () => {
    if (filteredSummaries.length === 0) return;
    downloadReviewCsv({
      summaries: filteredSummaries,
      periodStart: effectiveStart,
      periodEnd: effectiveEnd,
    });
  };

  const renderDailyTable = (summary: EmployeeReviewSummary) => (
    <div className="border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] overflow-x-auto">
      <table className="w-full text-left border-collapse text-xs">
        <thead>
          <tr className="bg-[#111113] text-[#F8F7F4] font-mono text-[10px] uppercase tracking-wider">
            <th className="py-2 px-3">Tanggal</th>
            <th className="py-2 px-3">Hari</th>
            <th className="py-2 px-3 text-center">Status</th>
            <th className="py-2 px-3 text-right">Jam Duty</th>
            <th className="py-2 px-3">Keterangan / Alasan / Tujuan</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
          {summary.dailyEntries.map((row) => (
            <tr
              key={row.dateYmd}
              className="hover:bg-white/80 dark:hover:bg-[#161B22]"
            >
              <td className="py-2 px-3 font-mono whitespace-nowrap">
                {formatYmdIndonesian(row.dateYmd)}
              </td>
              <td className="py-2 px-3 font-mono whitespace-nowrap text-[#111113]/75 dark:text-[#F3F1EC]/75">
                {row.dayName}
              </td>
              <td className="py-2 px-3 text-center whitespace-nowrap">
                {row.status === 'masuk' && (
                  <span className="inline-block px-2 py-0.5 border border-[#15803d] bg-emerald-50 dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300 font-mono text-[10px] font-bold">
                    MASUK
                  </span>
                )}
                {row.status === 'masuk_izin' && (
                  <span className="inline-block px-2 py-0.5 border border-[#15803d] bg-emerald-50 dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300 font-mono text-[10px] font-bold">
                    MASUK/IZIN
                  </span>
                )}
                {row.status === 'izin' && (
                  <span className="inline-block px-2 py-0.5 border border-blue-700 bg-blue-50 dark:bg-blue-950/50 text-blue-700 dark:text-blue-300 font-mono text-[10px] font-bold">
                    IZIN
                  </span>
                )}
                {row.status === 'dinas_luar' && (
                  <span className="inline-block px-2 py-0.5 border border-[#d35400] bg-[#fff7ed] dark:bg-amber-950/50 text-[#d35400] dark:text-[#fb923c] font-mono text-[10px] font-bold">
                    DINAS LUAR
                  </span>
                )}
                {row.status === 'alpa' && (
                  <span className="inline-block px-2 py-0.5 border border-[#b91c1c] bg-red-50 dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300 font-mono text-[10px] font-bold">
                    TANPA KET.
                  </span>
                )}
                {row.status === 'mendatang' && (
                  <span className="inline-block px-2 py-0.5 border border-[#111113]/25 dark:border-[#3B4659] text-[#111113]/50 dark:text-[#F3F1EC]/50 font-mono text-[10px]">
                    MENDATANG
                  </span>
                )}
              </td>
              <td className="py-2 px-3 font-mono text-right tabular-nums whitespace-nowrap">
                {row.dutyHours > 0 ? `${row.dutyHours.toFixed(2)} j` : '-'}
              </td>
              <td className="py-2 px-3 text-[11px] text-[#111113]/85 dark:text-[#F3F1EC]/85">
                {row.note}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );

  return (
    <div className="space-y-4">
      {/* Control Card */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4 sm:p-5 space-y-4">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div>
            <div className="v1-label flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c]" />
              Review Kehadiran, Duty &amp; Izin Per Pegawai
            </div>
            <div className="font-display text-lg font-bold uppercase text-[#111113] dark:text-[#F3F1EC] mt-0.5">
              Periode: {periodLabel}
            </div>
            <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
              {review.totalCalendarDays} hari kalender · {review.evaluatedDays} hari sudah berjalan &amp; dievaluasi (s/d {formatYmdIndonesian(review.todayYmd)})
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={syncingSheet}
              onClick={() => void handleSyncSheet()}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#3B4659] transition-colors cursor-pointer disabled:opacity-50"
            >
              <Database className={`w-3.5 h-3.5 ${syncingSheet ? 'animate-pulse' : ''}`} />
              {syncingSheet ? 'Menyimpan...' : 'Sinkron ke Google Sheet'}
            </button>
            <button
              type="button"
              disabled={filteredSummaries.length === 0}
              onClick={handleDownloadCsv}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#15803d] dark:text-emerald-400 hover:bg-[#15803d] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
            >
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Export CSV
            </button>
            <button
              type="button"
              disabled={filteredSummaries.length === 0}
              onClick={handleDownloadMainPdf}
              className="min-h-[40px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#d35400] hover:bg-[#111113] text-white border-2 border-[#111113] dark:border-[#fb923c] font-display uppercase tracking-wider text-xs font-bold shadow-[3px_3px_0px_#111113] dark:shadow-[3px_3px_0px_#000000] transition-colors cursor-pointer disabled:opacity-40"
            >
              <Download className="w-4 h-4" />
              {activeSingleSummary ? 'Unduh PDF Pegawai' : 'Unduh PDF Review'}
            </button>
          </div>
        </div>

        {/* Period Picker Row */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 pt-3 border-t border-[#111113]/15 dark:border-[#3B4659]">
          <div className="lg:col-span-3 flex border-2 border-[#111113] dark:border-[#3B4659]">
            <button
              type="button"
              onClick={() => setPeriodMode('week')}
              className={`flex-1 min-h-[40px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                periodMode === 'week'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                  : 'bg-[#F8F7F4] dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC]'
              }`}
            >
              Per Minggu
            </button>
            <button
              type="button"
              onClick={() => setPeriodMode('custom')}
              className={`flex-1 min-h-[40px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                periodMode === 'custom'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                  : 'bg-[#F8F7F4] dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC]'
              }`}
            >
              Pilih Tanggal
            </button>
          </div>

          {periodMode === 'week' ? (
            <div className="lg:col-span-5 flex flex-wrap items-center gap-2">
              <button
                type="button"
                aria-label="Minggu sebelumnya"
                onClick={() => setSelectedWeekMonday(addDaysYmd(selectedWeekMonday, -7))}
                className="min-h-[40px] px-2.5 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] hover:bg-[#111113] hover:text-white cursor-pointer"
              >
                <ChevronLeft className="w-4 h-4" />
              </button>
              <input
                type="date"
                aria-label="Pilih tanggal dalam minggu"
                value={selectedWeekMonday}
                onChange={(e) => {
                  if (e.target.value) {
                    setSelectedWeekMonday(getMondayOfWeekYmd(e.target.value));
                  }
                }}
                className="flex-1 min-w-[140px] min-h-[40px] px-3 py-1.5 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
              />
              <button
                type="button"
                aria-label="Minggu berikutnya"
                onClick={() => setSelectedWeekMonday(addDaysYmd(selectedWeekMonday, 7))}
                className="min-h-[40px] px-2.5 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] hover:bg-[#111113] hover:text-white cursor-pointer"
              >
                <ChevronRight className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => setSelectedWeekMonday(thisMondayYmd)}
                className="min-h-[40px] px-3 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase hover:bg-[#111113] hover:text-white cursor-pointer"
              >
                Minggu Ini
              </button>
            </div>
          ) : (
            <div className="lg:col-span-5 grid grid-cols-2 gap-2">
              <input
                type="date"
                aria-label="Tanggal mulai review"
                value={customStart}
                onChange={(e) => setCustomStart(e.target.value)}
                className="min-h-[40px] px-2.5 py-1.5 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
              />
              <input
                type="date"
                aria-label="Tanggal selesai review"
                min={customStart}
                value={customEnd}
                onChange={(e) => setCustomEnd(e.target.value)}
                className="min-h-[40px] px-2.5 py-1.5 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
              />
            </div>
          )}

          <div className="lg:col-span-4">
            <select
              aria-label="Filter pegawai"
              value={selectedEmployeeId}
              onChange={(e) => setSelectedEmployeeId(e.target.value)}
              className="w-full min-h-[40px] px-3 py-1.5 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC]"
            >
              <option value="all">Semua Pegawai ({employees.length})</option>
              {[...employees]
                .sort((a, b) => a.fullName.localeCompare(b.fullName))
                .map((emp) => (
                  <option key={emp.id} value={emp.id}>
                    {emp.fullName} ({emp.nip})
                  </option>
                ))}
            </select>
          </div>
        </div>

        {/* Search + PDF detail option */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#111113]/50 dark:text-[#F3F1EC]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama pegawai, NIP, atau divisi..."
              className="w-full min-h-[38px] pl-9 pr-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
            />
          </div>
          {!activeSingleSummary && (
            <label className="inline-flex items-center gap-2 font-mono text-[11px] text-[#111113]/85 dark:text-[#F3F1EC]/85 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={includeDailyDetails}
                onChange={(e) => setIncludeDailyDetails(e.target.checked)}
                className="w-4 h-4 accent-[#d35400]"
              />
              Sertakan lampiran rincian harian tiap pegawai di PDF
            </label>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`p-3.5 border-2 text-xs font-mono flex items-start gap-2 ${
            feedback.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
              : feedback.type === 'warning'
              ? 'bg-[#fff7ed] dark:bg-amber-950/50 border-[#d35400] dark:border-amber-700 text-[#111113] dark:text-amber-200'
              : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
          }`}
        >
          {feedback.type === 'success' ? (
            <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
          ) : (
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          )}
          <span className="leading-relaxed">{feedback.message}</span>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Pegawai</div>
          <div className="font-display text-2xl font-bold tabular-nums mt-0.5 text-[#111113] dark:text-[#F3F1EC]">
            {filteredTotals.employees}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Total Masuk</div>
          <div className="font-display text-2xl font-bold tabular-nums mt-0.5 text-[#15803d] dark:text-emerald-400">
            {filteredTotals.presentDays} hr
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Jam Duty</div>
          <div className="font-display text-2xl font-bold tabular-nums mt-0.5 text-[#d35400] dark:text-[#fb923c]">
            {filteredTotals.dutyHours.toFixed(1)} j
          </div>
          <div className="font-mono text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
            {formatHoursLabel(filteredTotals.dutyHours)}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Izin Disetujui</div>
          <div className="font-display text-2xl font-bold tabular-nums mt-0.5 text-blue-700 dark:text-blue-400">
            {filteredTotals.izinDaysApproved} hr
          </div>
          {filteredTotals.izinDaysPending > 0 && (
            <div className="font-mono text-[10px] text-amber-700 dark:text-amber-400">
              +{filteredTotals.izinDaysPending} hr pending
            </div>
          )}
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Dinas Luar</div>
          <div className="font-display text-2xl font-bold tabular-nums mt-0.5 text-[#d35400] dark:text-amber-400">
            {filteredTotals.dinasLuarCount}x
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-3.5">
          <div className="v1-label">Tanpa Ket.</div>
          <div
            className={`font-display text-2xl font-bold tabular-nums mt-0.5 ${
              filteredTotals.absentNoNoticeDays > 0
                ? 'text-[#b91c1c] dark:text-red-400'
                : 'text-[#15803d] dark:text-emerald-400'
            }`}
          >
            {filteredTotals.absentNoNoticeDays} hr
          </div>
        </div>
      </div>

      {/* Single Employee Detailed Card */}
      {activeSingleSummary ? (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="font-display text-lg font-bold uppercase text-[#111113] dark:text-[#F3F1EC]">
                {activeSingleSummary.employee.fullName}
              </h3>
              <p className="font-mono text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70">
                {activeSingleSummary.employee.nip} · {activeSingleSummary.rankTitle} ·{' '}
                {activeSingleSummary.departmentName}
              </p>
            </div>
            <span
              className={`px-3 py-1 border font-mono text-xs font-bold uppercase ${
                activeSingleSummary.absentNoNoticeDays >= 3
                  ? 'border-[#b91c1c] bg-red-50 dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300'
                  : activeSingleSummary.absentNoNoticeDays >= 1
                  ? 'border-[#d35400] bg-[#fff7ed] dark:bg-amber-950/50 text-[#d35400] dark:text-amber-300'
                  : 'border-[#15803d] bg-emerald-50 dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300'
              }`}
            >
              Evaluasi: {activeSingleSummary.disciplineLabel}
            </span>
          </div>
          {renderDailyTable(activeSingleSummary)}
        </div>
      ) : (
        /* Team Summary Table */
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] overflow-x-auto">
          {filteredSummaries.length === 0 ? (
            <div className="p-8 text-center font-mono text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65">
              Tidak ada data pegawai sesuai filter pencarian.
            </div>
          ) : (
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-[#111113] text-[#F8F7F4] font-mono text-[10px] uppercase tracking-wider">
                  <th className="py-3 px-3">Pegawai</th>
                  <th className="py-3 px-3">Jabatan / Divisi</th>
                  <th className="py-3 px-2.5 text-center">Masuk</th>
                  <th className="py-3 px-2.5 text-right">Jam Duty</th>
                  <th className="py-3 px-2.5 text-center">Izin</th>
                  <th className="py-3 px-2.5 text-center">Dinas Luar</th>
                  <th className="py-3 px-2.5 text-center">Tanpa Ket.</th>
                  <th className="py-3 px-3 text-center">Evaluasi</th>
                  <th className="py-3 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
                {filteredSummaries.map((s) => {
                  const isExpanded = expandedEmpId === s.employee.id;
                  return (
                    <React.Fragment key={s.employee.id}>
                      <tr className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]/60 transition-colors">
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                            {s.employee.fullName}
                          </div>
                          <div className="font-mono text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                            {s.employee.nip}
                          </div>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="text-[#111113] dark:text-[#F3F1EC]">
                            {s.rankTitle}
                          </div>
                          <div className="font-mono text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                            {s.departmentName}
                          </div>
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-bold text-[#15803d] dark:text-emerald-400 tabular-nums">
                          {s.presentDays} hr
                        </td>
                        <td className="py-2.5 px-2.5 text-right font-mono font-bold tabular-nums whitespace-nowrap">
                          {s.dutyHours.toFixed(2)} j
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono tabular-nums whitespace-nowrap">
                          <span className="font-bold text-blue-700 dark:text-blue-400">
                            {s.izinDaysApproved} hr
                          </span>
                          {s.izinDaysPending > 0 && (
                            <span className="block text-[9px] text-amber-700 dark:text-amber-400">
                              +{s.izinDaysPending} pending
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono font-bold text-[#d35400] dark:text-amber-400 tabular-nums">
                          {s.dinasLuarCount}x
                        </td>
                        <td className="py-2.5 px-2.5 text-center font-mono tabular-nums">
                          <span
                            className={`inline-block px-2 py-0.5 border font-bold ${
                              s.absentNoNoticeDays > 0
                                ? 'border-[#b91c1c] bg-red-50 dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300'
                                : 'border-[#15803d]/40 text-[#15803d] dark:text-emerald-400'
                            }`}
                          >
                            {s.absentNoNoticeDays} hr
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-center whitespace-nowrap">
                          <span
                            className={`font-mono text-[10px] font-bold uppercase ${
                              s.absentNoNoticeDays >= 3
                                ? 'text-[#b91c1c] dark:text-red-400'
                                : s.absentNoNoticeDays >= 1
                                ? 'text-[#d35400] dark:text-amber-400'
                                : 'text-[#15803d] dark:text-emerald-400'
                            }`}
                          >
                            {s.disciplineLabel}
                          </span>
                        </td>
                        <td className="py-2.5 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() =>
                                setExpandedEmpId(isExpanded ? null : s.employee.id)
                              }
                              className="px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer hover:bg-[#111113] hover:text-white"
                            >
                              <Eye className="w-3 h-3" />
                              {isExpanded ? 'Tutup' : 'Detail'}
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                downloadSingleEmployeeReviewPdf({
                                  summary: s,
                                  periodStart: effectiveStart,
                                  periodEnd: effectiveEnd,
                                  signerName,
                                })
                              }
                              className="px-2 py-1 border border-[#d35400] bg-[#d35400] text-white font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer hover:bg-[#111113]"
                            >
                              <FileText className="w-3 h-3" />
                              PDF
                            </button>
                          </div>
                        </td>
                      </tr>
                      {isExpanded && (
                        <tr>
                          <td colSpan={9} className="p-3 bg-[#F8F7F4] dark:bg-[#0D1117]">
                            {renderDailyTable(s)}
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
};
