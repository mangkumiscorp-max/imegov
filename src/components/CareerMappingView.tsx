import React, { useMemo, useState } from 'react';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  CircleDashed,
  GitBranch,
  ShieldCheck,
  XCircle,
} from 'lucide-react';
import { DEPARTMENT_MAP, RANKS, RANK_MAP } from '../data/handbookData';
import { DepartmentId, EmployeeRecord, RankId } from '../types/hr';
import { computeCareerRecommendations, evaluatePromotionReadiness } from '../utils/careerMapping';
import { DISCProfileBars } from './DISCRadarChart';

interface CareerMappingViewProps {
  employees: EmployeeRecord[];
  selectedEmployeeId: string | null;
  onSelectEmployee: (id: string) => void;
  onPromoteEmployee: (employee: EmployeeRecord, nextRankId: RankId) => Promise<void>;
  onAssignDepartment: (employee: EmployeeRecord, deptId: DepartmentId | null) => Promise<void>;
  onStartAssessmentForEmployee: () => void;
}

export const CareerMappingView: React.FC<CareerMappingViewProps> = ({
  employees,
  selectedEmployeeId,
  onSelectEmployee,
  onPromoteEmployee,
  onAssignDepartment,
  onStartAssessmentForEmployee,
}) => {
  const [updating, setUpdating] = useState(false);

  const selectedEmployee = useMemo(
    () =>
      employees.find((e) => e.id === selectedEmployeeId) ?? employees[0] ?? null,
    [employees, selectedEmployeeId]
  );

  const divisionFits = useMemo(() => {
    if (!selectedEmployee) return [];
    return computeCareerRecommendations(
      selectedEmployee.discResult,
      selectedEmployee.competencyScores
    );
  }, [selectedEmployee]);

  const readiness = useMemo(() => {
    if (!selectedEmployee) return null;
    return evaluatePromotionReadiness(selectedEmployee);
  }, [selectedEmployee]);

  if (!selectedEmployee || !readiness) {
    return (
      <div className="bg-white border border-slate-200 p-8 text-center text-sm text-slate-600">
        Tambahkan pegawai atau muat data contoh terlebih dahulu untuk melihat pemetaan jenjang karir.
      </div>
    );
  }

  const currentRank = RANK_MAP[selectedEmployee.rankId];
  const currentDept = selectedEmployee.departmentId
    ? DEPARTMENT_MAP[selectedEmployee.departmentId]
    : null;

  const handlePromote = async () => {
    if (!readiness.nextRank) return;
    setUpdating(true);
    try {
      await onPromoteEmployee(selectedEmployee, readiness.nextRank.id);
    } finally {
      setUpdating(false);
    }
  };

  const handleAssignDept = async (deptId: DepartmentId | null) => {
    setUpdating(true);
    try {
      await onAssignDepartment(selectedEmployee, deptId);
    } finally {
      setUpdating(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Employee selector bar */}
      <div className="bg-white border border-slate-200 p-4 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <label className="text-xs font-semibold text-slate-600">Pegawai yang Dipetakan:</label>
          <select
            value={selectedEmployee.id}
            onChange={(e) => onSelectEmployee(e.target.value)}
            className="px-3 py-1.5 border border-slate-300 bg-white text-sm font-medium text-slate-900 focus:outline-none focus:border-slate-900"
          >
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.nip}) — {RANK_MAP[emp.rankId].title}
              </option>
            ))}
          </select>
          <span className="text-xs text-slate-500">
            Divisi saat ini:{' '}
            <strong className="text-slate-800">
              {currentDept ? currentDept.shortName : 'Belum Ditentukan (Kosong)'}
            </strong>
          </span>
          {currentDept && (
            <button
              type="button"
              disabled={updating}
              onClick={() => handleAssignDept(null)}
              className="text-[11px] font-medium text-slate-600 hover:text-slate-900 underline cursor-pointer disabled:opacity-40"
            >
              Kosongkan Divisi
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={onStartAssessmentForEmployee}
          className="px-3.5 py-1.5 border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer"
        >
          Jalankan Ulang Tes DISC / Kompetensi
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Promotion Gate Checklist + Career Ladder */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white border border-slate-200">
            <div className="p-5 border-b border-slate-200 flex items-start justify-between gap-3">
              <div>
                <div className="text-[11px] font-mono text-slate-500 uppercase">
                  Gerbang Promosi · {readiness.handbookRef}
                </div>
                <h2 className="text-base font-semibold text-slate-900 mt-0.5">
                  {readiness.gateTitle}
                </h2>
              </div>
              <span
                className={`text-lg font-bold font-mono tabular-nums ${
                  readiness.isReady ? 'text-emerald-700' : 'text-slate-900'
                }`}
              >
                {readiness.readinessPercentage}%
              </span>
            </div>

            <div className="divide-y divide-slate-100">
              {readiness.checks.map((chk, idx) => (
                <div key={idx} className="px-5 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-semibold text-slate-900">{chk.label}</div>
                      <div className="text-[11px] text-slate-500 mt-0.5">
                        Syarat: {chk.requiredValue}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-mono text-slate-800 text-right shrink-0 tabular-nums">
                    {chk.currentValue}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-5 bg-slate-50 border-t border-slate-200 space-y-3">
              <p className="text-xs text-slate-700 leading-relaxed">{readiness.hrActionNote}</p>
              {readiness.nextRank && (
                <button
                  type="button"
                  disabled={!readiness.isReady || updating}
                  onClick={handlePromote}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                >
                  <Award className="w-4 h-4" />
                  {updating
                    ? 'Memproses Promosi...'
                    : `Promosikan ke ${readiness.nextRank.title}`}
                </button>
              )}
            </div>
          </section>

          {/* DISC Snapshot */}
          <section className="bg-white border border-slate-200 p-5 space-y-4">
            <div className="flex items-baseline justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Profil Kepribadian &amp; Komunikasi DISC
              </h3>
              <span className="font-mono text-sm font-bold text-slate-900">
                {selectedEmployee.discResult ? selectedEmployee.discResult.profileCode : 'Belum Tes'}
              </span>
            </div>

            {selectedEmployee.discResult ? (
              <>
                <div className="text-xs text-slate-600">
                  <strong className="text-slate-900">
                    {selectedEmployee.discResult.archetypeTitle}:
                  </strong>{' '}
                  {selectedEmployee.discResult.communicationStyle}
                </div>
                <DISCProfileBars scores={selectedEmployee.discResult.scores} compact />
              </>
            ) : (
              <p className="text-xs text-slate-500">
                Pegawai ini belum memiliki hasil tes DISC. Jalankan asesmen DISC untuk mengaktifkan pemetaan gaya komunikasi ke 7 divisi.
              </p>
            )}
          </section>

          {/* Official 15-Rank Ladder Position */}
          <section className="bg-white border border-slate-200">
            <div className="px-5 py-3.5 border-b border-slate-200 flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Posisi pada Hierarki 15 Jabatan Resmi
              </h3>
              <GitBranch className="w-4 h-4 text-slate-400" />
            </div>
            <div className="divide-y divide-slate-100 max-h-80 overflow-y-auto">
              {[...RANKS].reverse().map((r) => {
                const isCurrent = r.id === currentRank.id;
                const isNext = readiness.nextRank?.id === r.id;
                const isPassed = r.level > currentRank.level;
                return (
                  <div
                    key={r.id}
                    className={`px-4 py-2 flex items-center justify-between text-xs ${
                      isCurrent ? 'bg-slate-900 text-white' : isNext ? 'bg-emerald-50' : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5">
                      <span
                        className="w-2 h-2 shrink-0"
                        style={{ backgroundColor: r.tieSwatchHex }}
                      />
                      <span className="font-mono w-5 tabular-nums opacity-70">
                        {String(r.level).padStart(2, '0')}
                      </span>
                      <span className={isCurrent ? 'font-semibold' : 'font-medium text-slate-800'}>
                        {r.title}
                      </span>
                    </div>
                    <span className="text-[11px] font-mono">
                      {isCurrent
                        ? 'Posisi Saat Ini'
                        : isNext
                        ? 'Target Promosi'
                        : isPassed
                        ? 'Terlampaui'
                        : `Dasi ${r.tieColor}`}
                    </span>
                  </div>
                );
              })}
            </div>
          </section>
        </div>

        {/* Right: All 7 Divisions Fit Ranking */}
        <div className="xl:col-span-7 bg-white border border-slate-200">
          <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-4">
            <div>
              <h2 className="text-sm font-semibold text-slate-900">
                Peringkat Kesesuaian Penempatan pada 7 Divisi Pemerintah San Andreas
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Dihitung otomatis dari kecocokan vektor komunikasi DISC (60%) dan skor kompetensi Buku Pedoman (40%).
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-slate-400 shrink-0 mt-1" />
          </div>

          <div className="divide-y divide-slate-200">
            {divisionFits.map((fit, index) => {
              const isCurrentDept = selectedEmployee.departmentId === fit.department.id;
              return (
                <div key={fit.department.id} className="p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex items-center gap-2">
                        <span className="font-mono text-xs font-bold text-slate-400 tabular-nums">
                          #{index + 1}
                        </span>
                        <h3 className="text-sm font-semibold text-slate-900">
                          {fit.department.name}
                        </h3>
                        {isCurrentDept && (
                          <span className="text-[11px] font-semibold text-emerald-700">
                            · Divisi Aktif
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-slate-500 mt-0.5">
                        {fit.department.indonesianTitle} · Profil ideal:{' '}
                        <span className="font-mono text-slate-700">
                          {fit.department.preferredCodes.join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="text-xl font-bold text-slate-900">{fit.overallFit}%</div>
                      <div className="text-[11px] text-slate-500">
                        DISC {fit.discFit}% · Komp {fit.competencyFit}%
                      </div>
                    </div>
                  </div>

                  <div className="h-1.5 w-full bg-slate-100 overflow-hidden">
                    <div
                      className={`h-full ${
                        fit.overallFit >= 80
                          ? 'bg-emerald-600'
                          : fit.overallFit >= 65
                          ? 'bg-slate-800'
                          : 'bg-amber-600'
                      }`}
                      style={{ width: `${fit.overallFit}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1">
                    <div className="space-y-1">
                      <div className="font-semibold text-slate-800">Alasan Kecocokan:</div>
                      {fit.matchReasons.map((reason, rIdx) => (
                        <p key={rIdx} className="text-slate-600 leading-relaxed">
                          • {reason}
                        </p>
                      ))}
                    </div>
                    <div className="space-y-2 flex flex-col justify-between">
                      <div>
                        <div className="font-semibold text-slate-800">Catatan Pengembangan:</div>
                        <p className="text-slate-600 leading-relaxed mt-0.5">
                          {fit.developmentGap}
                        </p>
                      </div>
                      {!isCurrentDept && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            disabled={updating}
                            onClick={() => handleAssignDept(fit.department.id)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-40"
                          >
                            <CircleDashed className="w-3.5 h-3.5" />
                            Tetapkan ke {fit.department.shortName}
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
