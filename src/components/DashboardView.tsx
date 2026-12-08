import React from 'react';
import { ArrowRight, CheckCircle2, ClipboardCheck, ShieldAlert, Users } from 'lucide-react';
import { DEPARTMENTS, DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import { EmployeeRecord } from '../types/hr';
import { evaluatePromotionReadiness } from '../utils/careerMapping';

interface DashboardViewProps {
  employees: EmployeeRecord[];
  onStartNewAssessment: () => void;
  onInspectCareer: (employeeId: string) => void;
}

export const DashboardView: React.FC<DashboardViewProps> = ({
  employees,
  onStartNewAssessment,
  onInspectCareer,
}) => {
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
      <div className="bg-white border-2 border-[#111113] shadow-[8px_8px_0px_#111113] p-10 text-center max-w-2xl mx-auto mt-6">
        <Users className="w-8 h-8 text-[#d35400] mx-auto mb-3" />
        <div className="v1-label">Pemerintah San Andreas</div>
        <h2 className="text-2xl font-bold text-[#111113] mt-1">
          Basis Data Kepegawaian Belum Terisi
        </h2>
        <p className="text-sm text-[#111113]/75 mt-2 leading-relaxed">
          Mulai dengan menjalankan asesmen kepribadian DISC &amp; uji kompetensi Buku Pedoman untuk karyawan baru Pemerintah San Andreas.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStartNewAssessment}
            className="px-5 py-3 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
          >
            Mulai Asesmen Karyawan Baru
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip — archival brutalist framed grid */}
      <section className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y-2 sm:divide-y-0 sm:divide-x-2 divide-[#111113]">
        <div className="p-5">
          <p className="v1-label">Total Pegawai Terdata</p>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-4xl font-bold text-[#111113] tabular-nums leading-none">
              {totalEmployees}
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 tabular-nums">
              {employees.filter((e) => e.rankId === 'intern').length} Intern
            </span>
          </div>
        </div>

        <div className="p-5">
          <p className="v1-label">Siap Promosi Jenjang</p>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-4xl font-bold text-[#d35400] tabular-nums leading-none">
              {promotionReadyCount}
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65">Syarat BAB V</span>
          </div>
        </div>

        <div className="p-5">
          <p className="v1-label">Rata-rata Kompetensi</p>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-4xl font-bold text-[#111113] tabular-nums leading-none">
              {avgCompetency}
              <span className="font-mono text-sm font-normal text-[#111113]/45">/100</span>
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65">Uji Pedoman</span>
          </div>
        </div>

        <div className="p-5">
          <p className="v1-label">Kepatuhan Jam Duty</p>
          <div className="mt-2.5 flex items-baseline justify-between gap-2">
            <span className="font-display text-4xl font-bold text-[#111113] tabular-nums leading-none">
              {dutyComplianceRate}%
            </span>
            <span className="font-mono text-[11px] text-[#111113]/65 tabular-nums">
              {dutyCompliantCount}/{totalEmployees} &ge;14j
            </span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Promotion Pipeline Table */}
        <section className="xl:col-span-8 bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
          <div className="px-5 py-4 border-b-2 border-[#111113] flex items-center justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#111113]">
                Pipeline Evaluasi &amp; Kelayakan Kenaikan Jenjang
              </h2>
              <p className="text-xs text-[#111113]/65 mt-0.5">
                Pemantauan otomatis masa aktif, jam duty, poin kode etik (&lt;90), dan Fit &amp; Proper Test.
              </p>
            </div>
            <span className="font-mono text-xs font-bold text-[#111113] whitespace-nowrap tabular-nums">
              {readinessList.length} PERSONEL
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold text-[#111113]/75 uppercase tracking-[0.12em]">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-3">Jabatan &amp; Target</th>
                  <th className="py-2.5 px-3 text-right">Duty</th>
                  <th className="py-2.5 px-3 text-right">DISC</th>
                  <th className="py-2.5 px-3 text-right">Kesiapan</th>
                  <th className="py-2.5 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 text-sm">
                {readinessList.map(({ employee, readiness }) => {
                  const dept = employee.departmentId
                    ? DEPARTMENT_MAP[employee.departmentId]
                    : null;
                  const rank = RANK_MAP[employee.rankId];
                  return (
                    <tr key={employee.id} className="hover:bg-[#F8F7F4] transition-colors">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#111113]">{employee.fullName}</div>
                        <div className="text-[11px] text-[#111113]/60 font-mono tabular-nums">
                          {employee.nip} · {dept ? dept.shortName : 'Tanpa Divisi'}
                        </div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="text-xs font-semibold text-[#111113] flex items-center gap-1.5">
                          <span
                            className="w-2.5 h-2.5 border border-[#111113] inline-block shrink-0"
                            style={{ backgroundColor: rank.tieSwatchHex }}
                          />
                          {rank.title}
                        </div>
                        <div className="text-[11px] font-mono text-[#111113]/60">
                          {readiness.nextRank ? `→ ${readiness.nextRank.title}` : 'Jabatan Puncak'}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs tabular-nums">
                        <span
                          className={
                            employee.weeklyDutyHours >= 14
                              ? 'text-[#111113] font-bold'
                              : 'text-[#d35400] font-bold'
                          }
                        >
                          {employee.weeklyDutyHours.toFixed(1)}j
                        </span>
                      </td>
                      <td className="py-3 px-3 text-right font-mono text-xs font-bold text-[#111113]">
                        {employee.discResult ? employee.discResult.profileCode : '—'}
                      </td>
                      <td className="py-3 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums">
                          {readiness.isReady && readiness.nextRank ? (
                            <span className="text-emerald-800 font-bold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              100%
                            </span>
                          ) : (
                            <span className="text-[#111113]/75 font-bold">
                              {readiness.readinessPercentage}%
                            </span>
                          )}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectCareer(employee.id)}
                          className="inline-flex items-center gap-1 font-mono text-[11px] uppercase tracking-wider font-bold text-[#111113] hover:text-[#d35400] underline underline-offset-4 cursor-pointer"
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
        <div className="xl:col-span-4 space-y-6">
          <section className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
            <div className="px-5 py-4 border-b-2 border-[#111113]">
              <h2 className="text-base font-bold text-[#111113]">
                Sebaran Personel 7 Divisi
              </h2>
              <p className="text-xs text-[#111113]/65 mt-0.5">
                Jumlah aparatur &amp; profil DISC ideal per divisi.
              </p>
            </div>
            <div className="divide-y divide-[#111113]/15">
              {DEPARTMENTS.map((dept) => {
                const count = employees.filter((e) => e.departmentId === dept.id).length;
                const pct = totalEmployees > 0 ? Math.round((count / totalEmployees) * 100) : 0;
                return (
                  <div key={dept.id} className="px-5 py-3 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-semibold text-[#111113] truncate">{dept.shortName}</span>
                      <span className="font-mono text-[11px] text-[#111113]/70 tabular-nums shrink-0">
                        {count} ORG · {dept.preferredCodes.slice(0, 2).join('/')}
                      </span>
                    </div>
                    <div className="h-2 w-full bg-[#F8F7F4] border border-[#111113] overflow-hidden">
                      <div
                        className="h-full bg-[#111113]"
                        style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
            <div className="px-5 py-4 border-b-2 border-[#111113] flex items-center justify-between">
              <h2 className="text-base font-bold text-[#111113]">
                Pembinaan &amp; Disiplin
              </h2>
              <ClipboardCheck className="w-4 h-4 text-[#d35400]" />
            </div>
            <div className="divide-y divide-[#111113]/15">
              {activeAlerts.length === 0 ? (
                <div className="px-5 py-4 text-xs text-[#111113]/70">
                  Seluruh pegawai aktif berada dalam batas kepatuhan jam duty dan bebas surat peringatan.
                </div>
              ) : (
                activeAlerts.map((emp) => (
                  <div key={emp.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-bold text-[#111113] flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-[#d35400] shrink-0" />
                        {emp.fullName}
                      </div>
                      <p className="text-xs text-[#111113]/70">
                        {emp.activeSP !== 'None'
                          ? `Status ${emp.activeSP} (${emp.ethicsDeductionPoints} poin pelanggaran)`
                          : `Jam duty ${emp.weeklyDutyHours.toFixed(1)}j/mgg di bawah target Intern`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectCareer(emp.id)}
                      className="font-mono text-[11px] uppercase font-bold text-[#111113] hover:text-[#d35400] underline shrink-0 cursor-pointer"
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
