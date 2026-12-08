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
      <div className="bg-white border border-slate-200 p-10 text-center max-w-2xl mx-auto mt-6">
        <Users className="w-8 h-8 text-slate-400 mx-auto mb-3" />
        <h2 className="text-lg font-semibold text-slate-900">
          Basis Data Kepegawaian Belum Terisi
        </h2>
        <p className="text-sm text-slate-600 mt-1.5 leading-relaxed">
          Mulai dengan menjalankan asesmen kepribadian DISC &amp; uji kompetensi Buku Pedoman untuk karyawan baru Pemerintah San Andreas.
        </p>
        <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
          <button
            type="button"
            onClick={onStartNewAssessment}
            className="px-4 py-2 bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 transition-colors cursor-pointer"
          >
            Mulai Asesmen Karyawan Baru
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* KPI Strip — single flat panel with clean dividers */}
      <section className="bg-white border border-slate-200 grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 divide-y sm:divide-y-0 sm:divide-x divide-slate-200">
        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Total Pegawai Terdata</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">{totalEmployees}</span>
            <span className="text-xs text-slate-500 tabular-nums">
              {employees.filter((e) => e.rankId === 'intern').length} Intern aktif
            </span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Siap Promosi Jenjang</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-emerald-700 tabular-nums">
              {promotionReadyCount}
            </span>
            <span className="text-xs text-slate-500">Memenuhi syarat BAB V</span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Rata-rata Kompetensi</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {avgCompetency}
              <span className="text-sm font-normal text-slate-400">/100</span>
            </span>
            <span className="text-xs text-slate-500">Uji Buku Pedoman</span>
          </div>
        </div>

        <div className="p-5">
          <p className="text-xs font-medium text-slate-500">Kepatuhan Jam Duty</p>
          <div className="mt-2 flex items-baseline justify-between">
            <span className="text-2xl font-bold text-slate-900 tabular-nums">
              {dutyComplianceRate}%
            </span>
            <span className="text-xs text-slate-500 tabular-nums">
              {dutyCompliantCount}/{totalEmployees} capai ≥14j/mgg
            </span>
          </div>
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Promotion Pipeline Table */}
        <section className="xl:col-span-8 bg-white border border-slate-200">
          <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Pipeline Evaluasi &amp; Kelayakan Kenaikan Jenjang
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Pemantauan otomatis terhadap syarat masa aktif, jam duty, poin kode etik (&lt;90), dan Fit &amp; Proper Test.
              </p>
            </div>
            <span className="text-xs font-mono text-slate-500 whitespace-nowrap tabular-nums">
              {readinessList.length} personel
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-3">Jabatan &amp; Target</th>
                  <th className="py-2.5 px-3 text-right">Duty</th>
                  <th className="py-2.5 px-3 text-right">DISC</th>
                  <th className="py-2.5 px-3 text-right">Kesiapan</th>
                  <th className="py-2.5 px-4 text-right">Tindakan</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-sm">
                {readinessList.map(({ employee, readiness }) => {
                  const dept = employee.departmentId
                    ? DEPARTMENT_MAP[employee.departmentId]
                    : null;
                  const rank = RANK_MAP[employee.rankId];
                  return (
                    <tr key={employee.id} className="hover:bg-slate-50/80 transition-colors">
                      <td className="py-2.5 px-4">
                        <div className="font-medium text-slate-900">{employee.fullName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {employee.nip} · {dept ? dept.shortName : 'Belum Ada Divisi'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3">
                        <div className="text-xs font-medium text-slate-900 flex items-center gap-1.5">
                          <span
                            className="w-2 h-2 inline-block shrink-0"
                            style={{ backgroundColor: rank.tieSwatchHex }}
                          />
                          {rank.title}
                        </div>
                        <div className="text-xs text-slate-500">
                          {readiness.nextRank ? `→ ${readiness.nextRank.title}` : 'Jabatan Puncak'}
                        </div>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs tabular-nums">
                        <span
                          className={
                            employee.weeklyDutyHours >= 14
                              ? 'text-slate-900 font-medium'
                              : 'text-amber-700 font-semibold'
                          }
                        >
                          {employee.weeklyDutyHours.toFixed(1)}j
                        </span>
                      </td>
                      <td className="py-2.5 px-3 text-right font-mono text-xs font-semibold text-slate-800">
                        {employee.discResult ? employee.discResult.profileCode : '—'}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <div className="inline-flex items-center gap-1.5 text-xs font-mono tabular-nums">
                          {readiness.isReady && readiness.nextRank ? (
                            <span className="text-emerald-700 font-semibold inline-flex items-center gap-1">
                              <CheckCircle2 className="w-3.5 h-3.5" />
                              100%
                            </span>
                          ) : (
                            <span className="text-slate-600">{readiness.readinessPercentage}%</span>
                          )}
                        </div>
                      </td>
                      <td className="py-2.5 px-4 text-right">
                        <button
                          type="button"
                          onClick={() => onInspectCareer(employee.id)}
                          className="inline-flex items-center gap-1 text-xs font-medium text-slate-700 hover:text-slate-950 cursor-pointer"
                        >
                          Pemetaan
                          <ArrowRight className="w-3.5 h-3.5" />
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
          <section className="bg-white border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200">
              <h2 className="text-sm font-semibold text-slate-900">
                Sebaran Personel 7 Divisi Resmi
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Jumlah aparatur &amp; profil DISC ideal per divisi.
              </p>
            </div>
            <div className="divide-y divide-slate-100">
              {DEPARTMENTS.map((dept) => {
                const count = employees.filter((e) => e.departmentId === dept.id).length;
                const pct = totalEmployees > 0 ? Math.round((count / totalEmployees) * 100) : 0;
                return (
                  <div key={dept.id} className="px-5 py-3 space-y-1.5">
                    <div className="flex items-baseline justify-between gap-2 text-xs">
                      <span className="font-medium text-slate-900 truncate">{dept.shortName}</span>
                      <span className="font-mono text-slate-600 tabular-nums shrink-0">
                        {count} org · ideal {dept.preferredCodes.slice(0, 2).join('/')}
                      </span>
                    </div>
                    <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
                      <div
                        className="h-full bg-slate-800"
                        style={{ width: `${Math.max(pct, count > 0 ? 8 : 0)}%` }}
                      />
                    </div>
                  </div>
                );
              })}
            </div>
          </section>

          <section className="bg-white border border-slate-200">
            <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-900">
                Catatan Pembinaan &amp; Disiplin
              </h2>
              <ClipboardCheck className="w-4 h-4 text-slate-400" />
            </div>
            <div className="divide-y divide-slate-100">
              {activeAlerts.length === 0 ? (
                <div className="px-5 py-4 text-xs text-slate-500">
                  Seluruh pegawai aktif berada dalam batas kepatuhan jam duty dan bebas surat peringatan.
                </div>
              ) : (
                activeAlerts.map((emp) => (
                  <div key={emp.id} className="px-5 py-3 flex items-start justify-between gap-3">
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900 flex items-center gap-1.5">
                        <ShieldAlert className="w-3.5 h-3.5 text-amber-600 shrink-0" />
                        {emp.fullName}
                      </div>
                      <p className="text-xs text-slate-600">
                        {emp.activeSP !== 'None'
                          ? `Status ${emp.activeSP} (${emp.ethicsDeductionPoints} poin pelanggaran)`
                          : `Jam duty ${emp.weeklyDutyHours.toFixed(1)}j/mgg di bawah target Intern`}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onInspectCareer(emp.id)}
                      className="text-xs font-medium text-slate-700 hover:text-slate-900 shrink-0 cursor-pointer"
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
