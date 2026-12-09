import React, { useEffect, useMemo, useState } from 'react';
import { ArrowRight, CheckCircle2, ClipboardCheck, Clock, Radio, ShieldAlert, Users } from 'lucide-react';
import { DEPARTMENTS, DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import { AttendanceRecord, EmployeeRecord } from '../types/hr';
import { evaluatePromotionReadiness } from '../utils/careerMapping';
import {
  formatDurationClock,
  formatIndonesiaDateFull,
  formatIndonesiaTimeShort,
  formatIndonesiaTimeWithSeconds,
} from '../utils/indonesiaTime';

interface DashboardViewProps {
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  onStartNewAssessment: () => void;
  onInspectCareer: (employeeId: string) => void;
  onOpenAttendance?: () => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  employees,
  attendanceLogs,
  onStartNewAssessment,
  onInspectCareer,
  onOpenAttendance,
}) => {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const onDutyLogs = useMemo(() => {
    const byEmp = new Map<string, AttendanceRecord>();
    const activeSorted = [...attendanceLogs]
      .filter((log) => log.status === 'on_duty')
      .sort((a, b) => b.clockInIso.localeCompare(a.clockInIso));
    for (const log of activeSorted) {
      if (!byEmp.has(log.employeeId)) {
        byEmp.set(log.employeeId, log);
      }
    }
    return Array.from(byEmp.values()).sort((a, b) =>
      b.clockInIso.localeCompare(a.clockInIso)
    );
  }, [attendanceLogs]);
  const totalEmployees = employees.length;

  const readinessList = employees.map((emp) => ({
    employee: emp,
    readiness: evaluatePromotionReadiness(emp),
  }));

  const promotionReadyCount = readinessList.filter(
    (item) => item.readiness.isReady && item.readiness.nextRank !== null
  ).length;

  const avgCompetency =
    totalEmployees > 0
      ? Math.round(
          employees.reduce((sum, e) => sum + e.competencyScores.overall, 0) / totalEmployees
        )
      : 0;

  const dutyCompliantCount = employees.filter((e) => e.weeklyDutyHours >= 14).length;
  const dutyComplianceRate =
    totalEmployees > 0 ? Math.round((dutyCompliantCount / totalEmployees) * 100) : 0;

  const activeAlerts = employees.filter(
    (e) => e.activeSP !== 'None' || (e.rankId === 'intern' && e.weeklyDutyHours < 14)
  );

  if (totalEmployees === 0) {
    return (
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] sm:shadow-[8px_8px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-6 sm:p-10 text-center max-w-2xl mx-auto mt-4 sm:mt-6">
        <Users className="w-8 h-8 text-[#d35400] dark:text-[#fb923c] mx-auto mb-3" />
        <div className="v1-label">Pemerintah San Andreas</div>
        <h2 className="text-xl sm:text-2xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1">
          Basis Data Kepegawaian Belum Terisi
        </h2>
        <p className="text-sm text-[#111113]/75 dark:text-[#F3F1EC]/75 mt-2 leading-relaxed">
          Mulai dengan menjalankan asesmen kepribadian DISC &amp; uji kompetensi Buku Pedoman untuk karyawan baru Pemerintah San Andreas.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStartNewAssessment}
            className="min-h-[44px] w-full sm:w-auto px-5 py-3 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
          >
            Mulai Asesmen Karyawan Baru
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* KPI Strip — archival brutalist framed grid */}
      <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] grid grid-cols-2 lg:grid-cols-5 divide-x divide-y lg:divide-y-0 sm:divide-x-2 divide-[#111113] dark:divide-[#3B4659]">
        <div className="p-4 sm:p-5 bg-emerald-50/60 dark:bg-emerald-950/25 col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between gap-2">
            <p className="v1-label text-emerald-900 dark:text-emerald-300">On Duty Real-Time</p>
            <span className="relative flex h-2.5 w-2.5 shrink-0">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
              <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600" />
            </span>
          </div>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-display text-3xl sm:text-4xl font-bold text-emerald-700 dark:text-emerald-400 tabular-nums leading-none">
              {onDutyLogs.length}
            </span>
            <span className="font-mono text-[11px] text-emerald-900/75 dark:text-emerald-300/80 tabular-nums">
              /{totalEmployees} Bertugas
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <p className="v1-label">Total Pegawai</p>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-display text-3xl sm:text-4xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {totalEmployees}
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 tabular-nums">
              {employees.filter((e) => e.rankId === 'intern').length} Intern
            </span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <p className="v1-label">Siap Promosi</p>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-display text-3xl sm:text-4xl font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums leading-none">
              {promotionReadyCount}
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">Syarat BAB V</span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <p className="v1-label">Rata Kompetensi</p>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-display text-3xl sm:text-4xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {avgCompetency}
              <span className="font-mono text-xs sm:text-sm font-normal text-[#111113]/45 dark:text-[#F3F1EC]/50">/100</span>
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">Uji Pedoman</span>
          </div>
        </div>

        <div className="p-4 sm:p-5">
          <p className="v1-label">Kepatuhan Duty</p>
          <div className="mt-2 flex flex-wrap items-baseline justify-between gap-1.5">
            <span className="font-display text-3xl sm:text-4xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums leading-none">
              {dutyComplianceRate}%
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 tabular-nums">
              {dutyCompliantCount}/{totalEmployees} &ge;14j
            </span>
          </div>
        </div>
      </section>

      {/* Real-Time On Duty Live Panel */}
      <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
        <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <Radio className="w-4 h-4 text-emerald-700 dark:text-emerald-400 shrink-0" />
            <div>
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Personel Sedang On Duty (Real-Time)
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65">
                {formatIndonesiaDateFull(nowMs)} ·{' '}
                <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                  {formatIndonesiaTimeWithSeconds(nowMs)}
                </span>
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2.5">
            <span className="px-3 py-1 bg-emerald-50 dark:bg-emerald-950/60 border border-[#15803d] dark:border-emerald-700 font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
              {onDutyLogs.length} ORANG ON DUTY
            </span>
            {onOpenAttendance && (
              <button
                type="button"
                onClick={onOpenAttendance}
                className="min-h-[38px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer"
              >
                Buka Absensi
              </button>
            )}
          </div>
        </div>

        {onDutyLogs.length === 0 ? (
          <div className="px-4 sm:px-5 py-5 text-xs font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 flex items-center gap-2">
            <Clock className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
            Saat ini terdapat 0 pegawai yang sedang On Duty. Daftar ini otomatis terbarui secara real-time saat pegawai melakukan Absen Masuk.
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 p-4 sm:p-5 bg-[#F8F7F4] dark:bg-[#0D1117]">
            {onDutyLogs.map((log) => {
              const rank = RANK_MAP[log.rankId];
              const dept = log.departmentId ? DEPARTMENT_MAP[log.departmentId] : null;
              return (
                <div
                  key={log.id}
                  className="bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] p-3.5 flex items-start justify-between gap-3"
                >
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5 truncate">
                      <span
                        className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 shrink-0"
                        style={{ backgroundColor: rank?.tieSwatchHex ?? '#111113' }}
                      />
                      <span className="truncate">{log.employeeName}</span>
                    </div>
                    <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5 truncate">
                      {log.nip} · {dept ? dept.shortName : 'Tanpa Divisi'}
                    </div>
                    <div className="font-mono text-[10px] text-[#111113]/55 dark:text-[#F3F1EC]/55 mt-0.5 truncate">
                      {rank?.title ?? log.rankId}
                    </div>
                  </div>

                  <div className="text-right font-mono tabular-nums shrink-0">
                    <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                      {formatDurationClock(log.clockInIso, nowMs)}
                    </div>
                    <div className="text-[10px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                      Masuk {formatIndonesiaTimeShort(log.clockInIso)}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 sm:gap-6">
        {/* Promotion Pipeline */}
        <section className="xl:col-span-8 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Pipeline Evaluasi &amp; Kelayakan Kenaikan Jenjang
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Pemantauan otomatis masa aktif, jam duty, poin kode etik (&lt;90), dan Fit &amp; Proper Test.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] whitespace-nowrap tabular-nums">
              {readinessList.length} PERSONEL
            </span>
          </div>

          {/* Mobile Card List */}
          <div className="md:hidden divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
            {readinessList.map(({ employee, readiness }) => {
              const dept = employee.departmentId ? DEPARTMENT_MAP[employee.departmentId] : null;
              const rank = RANK_MAP[employee.rankId];
              return (
                <div key={employee.id} className="p-4 space-y-3">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="font-semibold text-sm text-[#111113] dark:text-[#F3F1EC] truncate">
                        {employee.fullName}
                      </div>
                      <div className="text-[11px] font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 tabular-nums">
                        {employee.nip} · {dept ? dept.shortName : 'Tanpa Divisi'}
                      </div>
                    </div>
                    <div className="shrink-0 font-mono text-xs tabular-nums">
                      {readiness.isReady && readiness.nextRank ? (
                        <span className="text-emerald-800 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          100%
                        </span>
                      ) : (
                        <span className="text-[#111113]/80 dark:text-[#F3F1EC]/80 font-bold">
                          {readiness.readinessPercentage}%
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-3 gap-2 text-xs bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/25 dark:border-[#3B4659] p-2.5">
                    <div className="col-span-2 min-w-0">
                      <div className="font-semibold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5 truncate">
                        <span
                          className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 inline-block shrink-0"
                          style={{ backgroundColor: rank.tieSwatchHex }}
                        />
                        <span className="truncate">{rank.title}</span>
                      </div>
                      <div className="text-[10px] font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60 truncate">
                        {readiness.nextRank ? `→ ${readiness.nextRank.title}` : 'Jabatan Puncak'}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums">
                      <div
                        className={
                          employee.weeklyDutyHours >= 14
                            ? 'text-[#111113] dark:text-[#F3F1EC] font-bold'
                            : 'text-[#d35400] dark:text-[#fb923c] font-bold'
                        }
                      >
                        {employee.weeklyDutyHours.toFixed(1)}j
                      </div>
                      <div className="text-[10px] text-[#111113]/65 dark:text-[#F3F1EC]/65 font-bold">
                        DISC: {employee.discResult ? employee.discResult.profileCode : '—'}
                      </div>
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => onInspectCareer(employee.id)}
                    className="w-full min-h-[44px] inline-flex items-center justify-center gap-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-xs uppercase tracking-wider font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer"
                  >
                    Pemetaan Karir
                    <ArrowRight className="w-3.5 h-3.5" />
                  </button>
                </div>
              );
            })}
          </div>

          {/* Desktop Table */}
          <div className="hidden md:block overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold text-[#111113]/75 dark:text-[#F3F1EC]/75 uppercase tracking-[0.12em]">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-3">Jabatan &amp; Target</th>
                  <th className="py-2.5 px-3 text-right">Duty</th>
                  <th className="py-2.5 px-3 text-right">DISC</th>
                  <th className="py-2.5 px-3 text-right">Kesiapan</th>
                  <th className="py-2.5 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-sm">
                {readinessList.map(({ employee, readiness }) => {
                  const dept = employee.departmentId
                    ? DEPARTMENT_MAP[employee.departmentId]
                    : null;
                  const rank = RANK_MAP[employee.rankId];
                  return (
                    <tr key={employee.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">{employee.fullName}</div>
                        <div className="text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/65 font-mono tabular-nums">
                          {employee.nip} · {dept ? dept.shortName : 'Tanpa Divisi'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-xs font-semibold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 inline-block shrink-0"
                            style={{ backgroundColor: rank.tieSwatchHex }}
                          />
                          {rank.title}
                        </div>
                        <div className="text-[11px] font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60">
                          {readiness.nextRank ? `→ ${readiness.nextRank.title}` : 'Jabatan Puncak'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        <span
                          className={
                            employee.weeklyDutyHours >= 14
                              ? 'text-[#111113] dark:text-[#F3F1EC] font-bold'
                              : 'text-[#d35400] dark:text-[#fb923c] font-bold'
                          }
                        >
                          {employee.weeklyDutyHours.toFixed(1)}j
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {employee.discResult ? employee.discResult.profileCode : '—'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums">
                          {readiness.isReady && readiness.nextRank ? (
                            <span className="text-emerald-800 dark:text-emerald-400 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              100%
                            </span>
                          ) : (
                            <span className="text-[#111113]/75 dark:text-[#F3F1EC]/75 font-bold">
                              {readiness.readinessPercentage}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectCareer(employee.id)}
                          className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider font-bold text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] dark:hover:text-[#fb923c] underline underline-offset-4 cursor-pointer"
                        >
                          Pemetaan
                          <ArrowRight className="w-3 h-3" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>

        {/* Right column: Division Distribution & HR Alerts */}
        <div className="xl:col-span-4 space-y-5 sm:space-y-6">
          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659]">
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Sebaran Personel 7 Divisi
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Jumlah aparatur &amp; profil DISC ideal per divisi.
              </p>
            </div>
            <div className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
              {DEPARTMENTS.map((dept) => {
                const count = employees.filter((e) => e.departmentId === dept.id).length;
                const pct = totalEmployees > 0 ? Math.round((count / totalEmployees) * 100) : 0;
                return (
                  <div key={dept.id} className="px-4 sm:px-5 py-3 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#111113] dark:text-[#F3F1EC] truncate">{dept.shortName}</span>
                      <span className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 tabular-nums shrink-0">
                        {count} ORG · {dept.preferredCodes.slice(0, 2).join('/')}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[#F8F7F4] dark:bg-[#0D1117] border border-[#111113] dark:border-[#3B4659] overflow-hidden">
                      <div
                        className="h-full bg-[#111113] dark:bg-[#ea6c1f]"
                        style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Pembinaan &amp; Disiplin
              </h2>
              <ClipboardCheck className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
            </div>
            <div className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
              {activeAlerts.length === 0 ? (
                <div className="px-4 sm:px-5 py-4 text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70">
                  Seluruh pegawai aktif berada dalam batas kepatuhan jam duty dan bebas surat peringatan.
                </div>
              ) : (
                activeAlerts.map((emp) => (
                  <div key={emp.id} className="px-4 sm:px-5 py-3 flex items-center justify-between gap-3">
                    <div className="space-y-0.5 min-w-0">
                      <div className="text-xs font-bold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5 truncate">
                        <ShieldAlert className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c] shrink-0" />
                        <span className="truncate">{emp.fullName}</span>
                      </div>
                      <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70">
                        {emp.activeSP !== 'None'
                          ? `Status ${emp.activeSP} (${emp.ethicsDeductionPoints} poin pelanggaran)`
                          : `Jam duty ${emp.weeklyDutyHours.toFixed(1)}j/mgg di bawah target Intern`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectCareer(emp.id)}
                      className="min-h-[36px] px-2 font-mono text-[11px] uppercase font-bold text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] dark:hover:text-[#fb923c] underline shrink-0 cursor-pointer"
                    >
                      Tinjau
                    </button>
                  </div>
                ))
              )}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
};
