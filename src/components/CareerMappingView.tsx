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
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-8 text-center text-sm text-[#111113]/75 dark:text-[#F3F1EC]/75">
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
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-3 w-full lg:w-auto">
          <label className="v1-label">Pegawai yang Dipetakan:</label>
          <select
            value={selectedEmployee.id}
            onChange={(e) => onSelectEmployee(e.target.value)}
            className="w-full sm:w-auto min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC]"
          >
            {employees.map((emp) => (
              <option key={emp.id} value={emp.id}>
                {emp.fullName} ({emp.nip}) — {RANK_MAP[emp.rankId].title}
              </option>
            ))}
          </select>
          <div className="flex flex-wrap items-center gap-3 text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70">
            <span>
              Divisi saat ini:{' '}
              <strong className="text-[#111113] dark:text-[#F3F1EC] font-mono">
                {currentDept ? currentDept.shortName : 'Belum Ditentukan (Kosong)'}
              </strong>
            </span>
            {currentDept && (
              <button
                type="button"
                disabled={updating}
                onClick={() => handleAssignDept(null)}
                className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] dark:hover:text-[#fb923c] underline cursor-pointer disabled:opacity-40 py-1"
              >
                Kosongkan Divisi
              </button>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={onStartAssessmentForEmployee}
          className="w-full lg:w-auto min-h-[44px] px-4 py-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] dark:hover:bg-[#ea6c1f] hover:text-[#F8F7F4] dark:hover:text-white transition-colors cursor-pointer"
        >
          Jalankan Ulang Tes DISC / Kompetensi
        </button>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
        {/* Left: Promotion Gate Checklist + Career Ladder */}
        <div className="xl:col-span-5 space-y-6">
          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="p-4 sm:p-5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-start justify-between gap-3">
              <div>
                <div className="v1-label">
                  Gerbang Promosi · {readiness.handbookRef}
                </div>
                <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                  {readiness.gateTitle}
                </h2>
              </div>
              <span
                className={`font-display text-3xl font-bold tabular-nums ${
                  readiness.isReady ? 'text-[#15803d] dark:text-emerald-400' : 'text-[#d35400] dark:text-[#fb923c]'
                }`}
              >
                {readiness.readinessPercentage}%
              </span>
            </div>

            <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
              {readiness.checks.map((chk, idx) => (
                <div key={idx} className="px-4 sm:px-5 py-3 flex items-start justify-between gap-3">
                  <div className="flex items-start gap-2.5">
                    {chk.passed ? (
                      <CheckCircle2 className="w-4 h-4 text-[#15803d] dark:text-emerald-400 shrink-0 mt-0.5" />
                    ) : (
                      <XCircle className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="text-xs font-bold text-[#111113] dark:text-[#F3F1EC]">{chk.label}</div>
                      <div className="font-mono text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/60 mt-0.5">
                        Syarat: {chk.requiredValue}
                      </div>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-[#111113] dark:text-[#F3F1EC] text-right shrink-0 tabular-nums">
                    {chk.currentValue}
                  </span>
                </div>
              ))}
            </div>

            <div className="p-4 sm:p-5 bg-[#F8F7F4] dark:bg-[#1E2530] border-t-2 border-[#111113] dark:border-[#3B4659] space-y-3">
              <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed">{readiness.hrActionNote}</p>
              {readiness.nextRank && (
                <button
                  type="button"
                  disabled={!readiness.isReady || updating}
                  onClick={handlePromote}
                  className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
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
          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
            <div className="flex items-baseline justify-between gap-2">
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Profil Kepribadian &amp; Komunikasi DISC
              </h3>
              <span className="font-display text-lg font-bold text-[#d35400] dark:text-[#fb923c] shrink-0">
                {selectedEmployee.discResult ? selectedEmployee.discResult.profileCode : 'Belum Tes'}
              </span>
            </div>

            {selectedEmployee.discResult ? (
              <>
                <div className="text-xs text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <strong className="text-[#111113] dark:text-[#F3F1EC]">
                    {selectedEmployee.discResult.archetypeTitle}:
                  </strong>{' '}
                  {selectedEmployee.discResult.communicationStyle}
                </div>
                <DISCProfileBars scores={selectedEmployee.discResult.scores} compact />
              </>
            ) : (
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65">
                Pegawai ini belum memiliki hasil tes DISC. Jalankan asesmen DISC untuk mengaktifkan pemetaan gaya komunikasi ke 7 divisi.
              </p>
            )}
          </section>

          {/* Official 15-Rank Ladder Position */}
          <section className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between">
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Posisi pada Hierarki 15 Jabatan Resmi
              </h3>
              <GitBranch className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
            </div>
            <div className="divide-y divide-[#111113]/15 dark:divide-[#3B4659] max-h-80 overflow-y-auto">
              {[...RANKS].reverse().map((r) => {
                const isCurrent = r.id === currentRank.id;
                const isNext = readiness.nextRank?.id === r.id;
                const isPassed = r.level > currentRank.level;
                return (
                  <div
                    key={r.id}
                    className={`px-4 py-2.5 flex items-center justify-between gap-2 text-xs ${
                      isCurrent
                        ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                        : isNext
                        ? 'bg-[#f0fdf4] dark:bg-emerald-950/40'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-2.5 h-2.5 border border-[#111113]/40 dark:border-white/40 shrink-0"
                        style={{ backgroundColor: r.tieSwatchHex }}
                      />
                      <span className="font-mono w-5 tabular-nums opacity-70 shrink-0">
                        {String(r.level).padStart(2, '0')}
                      </span>
                      <span
                        className={`truncate ${
                          isCurrent
                            ? 'font-bold text-[#F8F7F4] dark:text-white'
                            : 'font-semibold text-[#111113] dark:text-[#F3F1EC]'
                        }`}
                      >
                        {r.title}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-mono shrink-0 ${
                        isCurrent
                          ? 'text-[#d35400] dark:text-amber-200 font-bold'
                          : isNext
                          ? 'text-[#15803d] dark:text-emerald-300 font-bold'
                          : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                      }`}
                    >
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
        <div className="xl:col-span-7 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-start justify-between gap-4">
            <div>
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Peringkat Kesesuaian Penempatan pada 7 Divisi Pemerintah San Andreas
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Dihitung otomatis dari kecocokan vektor komunikasi DISC (60%) dan skor kompetensi Buku Pedoman (40%).
              </p>
            </div>
            <ShieldCheck className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-1" />
          </div>

          <div className="divide-y-2 divide-[#111113] dark:divide-[#3B4659]">
            {divisionFits.map((fit, index) => {
              const isCurrentDept = selectedEmployee.departmentId === fit.department.id;
              return (
                <div key={fit.department.id} className="p-4 sm:p-5 space-y-3">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-xs font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums">
                          #{index + 1}
                        </span>
                        <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                          {fit.department.name}
                        </h3>
                        {isCurrentDept && (
                          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#15803d] dark:text-emerald-300 border border-[#15803d] dark:border-emerald-700 px-1.5 py-0.5 bg-[#f0fdf4] dark:bg-emerald-950/50">
                            Divisi Aktif
                          </span>
                        )}
                      </div>
                      <div className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                        {fit.department.indonesianTitle} · Profil ideal:{' '}
                        <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                          {fit.department.preferredCodes.join(', ')}
                        </span>
                      </div>
                    </div>

                    <div className="text-right font-mono tabular-nums">
                      <div className="font-display text-2xl font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {fit.overallFit}%
                      </div>
                      <div className="text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                        DISC {fit.discFit}% · Komp {fit.competencyFit}%
                      </div>
                    </div>
                  </div>

                  <div className="h-2 w-full bg-[#F8F7F4] dark:bg-[#0D1117] border border-[#111113] dark:border-[#3B4659] overflow-hidden">
                    <div
                      className={`h-full ${
                        fit.overallFit >= 80
                          ? 'bg-[#15803d] dark:bg-emerald-500'
                          : fit.overallFit >= 65
                          ? 'bg-[#111113] dark:bg-[#F3F1EC]'
                          : 'bg-[#d35400] dark:bg-[#ea6c1f]'
                      }`}
                      style={{ width: `${fit.overallFit}%` }}
                    />
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs pt-1">
                    <div className="space-y-1">
                      <div className="v1-label">Alasan Kecocokan:</div>
                      {fit.matchReasons.map((reason, rIdx) => (
                        <p key={rIdx} className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                          • {reason}
                        </p>
                      ))}
                    </div>
                    <div className="space-y-2 flex flex-col justify-between">
                      <div>
                        <div className="v1-label">Catatan Pengembangan:</div>
                        <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed mt-0.5">
                          {fit.developmentGap}
                        </p>
                      </div>
                      {!isCurrentDept && (
                        <div className="pt-1 flex justify-end">
                          <button
                            type="button"
                            disabled={updating}
                            onClick={() => handleAssignDept(fit.department.id)}
                            className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] dark:hover:bg-[#ea6c1f] hover:text-[#F8F7F4] dark:hover:text-white transition-colors cursor-pointer disabled:opacity-40"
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
