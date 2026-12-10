import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowRight,
  Check,
  CheckCircle2,
  ClipboardCheck,
  Lock,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS } from '../data/assessmentQuestions';
import { DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import {
  CompetencyCategory,
  CompetencyQuestion,
  CompetencyScores,
  DepartmentId,
  DISCBlock,
  DISCBlockAnswer,
  DISCDimension,
  DISCProfileResult,
  EmployeeRecord,
} from '../types/hr';
import { computeCareerRecommendations } from '../utils/careerMapping';
import { calculateDISCProfile } from '../utils/discScoring';
import { DISCProfileBars } from './DISCRadarChart';

interface SelfAssessmentModalProps {
  employee: EmployeeRecord;
  competencyQuestions: CompetencyQuestion[];
  discBlocks: DISCBlock[];
  onClose: () => void;
  onSubmitSelfAssessment: (payload: {
    employeeId: string;
    nip: string;
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
  }) => Promise<EmployeeRecord>;
}

type SelfStep = 'intro' | 'disc' | 'competency' | 'done';

export const SelfAssessmentModal: React.FC<SelfAssessmentModalProps> = ({
  employee,
  competencyQuestions,
  discBlocks,
  onClose,
  onSubmitSelfAssessment,
}) => {
  const completedCount =
    employee.assessmentCompletedCount ??
    (employee.discResult || employee.fitAndProperStatus !== 'Belum Tes' ? 1 : 0);
  const retakeAllowed = Boolean(employee.assessmentRetakeAllowed);
  const isLocked = completedCount >= 1 && !retakeAllowed;

  const [step, setStep] = useState<SelfStep>('intro');
  const [discAnswers, setDiscAnswers] = useState<
    Record<string, { most?: DISCDimension; least?: DISCDimension }>
  >({});
  const [compAnswers, setCompAnswers] = useState<Record<string, number>>({});
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submittedSummary, setSubmittedSummary] = useState<{
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
    updatedEmployee: EmployeeRecord;
  } | null>(null);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [onClose, submitting]);

  const rank = RANK_MAP[employee.rankId];
  const dept = employee.departmentId ? DEPARTMENT_MAP[employee.departmentId] : null;

  const completedDiscCount = discBlocks.filter(
    (b) => discAnswers[b.id]?.most && discAnswers[b.id]?.least
  ).length;

  const completedCompCount = competencyQuestions.filter(
    (q) => compAnswers[q.id] !== undefined
  ).length;

  const computedDISC = useMemo<DISCProfileResult | null>(() => {
    if (discBlocks.length === 0 || completedDiscCount < discBlocks.length) return null;
    const list: DISCBlockAnswer[] = discBlocks.map((b) => ({
      blockId: b.id,
      most: discAnswers[b.id].most!,
      least: discAnswers[b.id].least!,
    }));
    return calculateDISCProfile(list);
  }, [completedDiscCount, discAnswers, discBlocks]);

  const computedCompetency = useMemo<CompetencyScores>(() => {
    const categories: CompetencyCategory[] = [
      'pemahaman_dasar',
      'sop_pelayanan',
      'etika_disiplin',
      'pengetahuan_divisi',
    ];
    const result: Record<CompetencyCategory, number> = {
      pemahaman_dasar: 0,
      sop_pelayanan: 0,
      etika_disiplin: 0,
      pengetahuan_divisi: 0,
    };

    let totalCorrect = 0;
    categories.forEach((cat) => {
      const catQs = competencyQuestions.filter((q) => q.category === cat);
      if (catQs.length === 0) {
        result[cat] = 75;
        return;
      }
      const correct = catQs.filter((q) => compAnswers[q.id] === q.correctIndex).length;
      totalCorrect += correct;
      result[cat] = Math.round((correct / catQs.length) * 100);
    });

    const overall =
      competencyQuestions.length > 0
        ? Math.round((totalCorrect / competencyQuestions.length) * 100)
        : 0;

    return {
      ...result,
      overall,
    };
  }, [competencyQuestions, compAnswers]);

  const handleSelectMostLeast = (
    blockId: string,
    role: 'most' | 'least',
    dim: DISCDimension
  ) => {
    setDiscAnswers((prev) => {
      const current = prev[blockId] ?? {};
      const otherRole = role === 'most' ? 'least' : 'most';
      return {
        ...prev,
        [blockId]: {
          ...current,
          [role]: dim,
          [otherRole]: current[otherRole] === dim ? undefined : current[otherRole],
        },
      };
    });
  };

  const handleFinalSubmit = async () => {
    if (!computedDISC || completedCompCount < competencyQuestions.length) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const matches = computeCareerRecommendations(computedDISC, computedCompetency);
      const recommendedDepartmentId = matches[0]?.department.id ?? employee.departmentId ?? null;
      const updatedEmployee = await onSubmitSelfAssessment({
        employeeId: employee.id,
        nip: employee.nip,
        discResult: computedDISC,
        competencyScores: computedCompetency,
        recommendedDepartmentId,
      });
      setSubmittedSummary({
        discResult: computedDISC,
        competencyScores: computedCompetency,
        recommendedDepartmentId,
        updatedEmployee,
      });
      setStep('done');
    } catch (err) {
      setSubmitError(
        err instanceof Error
          ? err.message
          : 'Gagal mengirim hasil asesmen mandiri ke database Google Sheet.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#111113]/75 dark:bg-black/85 backdrop-blur-xs overflow-y-auto flex items-start justify-center p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="self-assessment-modal-title"
        className="w-full max-w-4xl my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] overflow-hidden"
      >
        {/* Top Modal Header */}
        <div className="px-4 sm:px-6 py-4 bg-[#111113] dark:bg-[#0D1117] text-[#F8F7F4] border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="font-mono text-[10px] uppercase tracking-[0.14em] text-[#fb923c] font-bold">
              Asesmen Mandiri Wajib Pegawai · 1x Pengisian
            </div>
            <h2
              id="self-assessment-modal-title"
              className="text-lg sm:text-xl font-bold truncate leading-tight mt-0.5"
            >
              {employee.fullName} ({employee.nip})
            </h2>
            <div className="font-mono text-[11px] text-[#F8F7F4]/70 truncate">
              {rank?.title ?? employee.rankId} · {dept ? dept.shortName : 'Divisi Belum Ditentukan'}
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            aria-label="Tutup jendela asesmen mandiri"
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center border border-[#F8F7F4]/30 bg-white/10 text-white hover:bg-[#d35400] transition-colors cursor-pointer shrink-0 disabled:opacity-50"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Locked Guard Screen (if already completed 1x and HR hasn't unlocked retake) */}
        {isLocked && step !== 'done' ? (
          <div className="p-5 sm:p-8 space-y-5">
            <div className="p-5 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 space-y-3">
              <div className="flex items-center gap-2.5 text-[#d35400] dark:text-[#fb923c] font-display uppercase tracking-wider text-sm font-bold">
                <Lock className="w-5 h-5 shrink-0" />
                Asesmen Mandiri Terkunci (Sudah Mengisi {completedCount}x)
              </div>
              <p className="text-xs sm:text-sm text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">
                Anda telah menyelesaikan Asesmen Wajib Pegawai. Sesuai ketentuan sistem, setiap karyawan hanya dapat mengisi asesmen mandiri <strong>1 kali</strong>. Jika perlu melakukan asesmen ulang, silakan hubungi <strong>Staf HR / Administrator</strong> untuk membuka izin asesmen ulang Anda.
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530]">
                <div className="v1-label">Status Evaluasi</div>
                <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC] mt-1">
                  {employee.fitAndProperStatus}
                </div>
              </div>
              <div className="p-3.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530]">
                <div className="v1-label">Profil DISC Terakhir</div>
                <div className="font-mono font-bold text-sm text-[#d35400] dark:text-[#fb923c] mt-1">
                  {employee.discResult?.profileCode ?? 'Tercatat'}
                </div>
              </div>
              <div className="p-3.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530]">
                <div className="v1-label">Skor Kompetensi</div>
                <div className="font-mono font-bold text-sm text-[#111113] dark:text-[#F3F1EC] mt-1 tabular-nums">
                  {employee.competencyScores?.overall ?? 0} / 100
                </div>
              </div>
            </div>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
              >
                Tutup &amp; Kembali
              </button>
            </div>
          </div>
        ) : (
          <div className="p-4 sm:p-6 space-y-5">
            {/* Stepper Header */}
            {step !== 'done' && (
              <div className="grid grid-cols-3 border border-[#111113] dark:border-[#3B4659] text-xs font-mono uppercase">
                {[
                  { id: 'intro', label: '1. Petunjuk' },
                  { id: 'disc', label: `2. DISC (${completedDiscCount}/${discBlocks.length})` },
                  {
                    id: 'competency',
                    label: `3. Soal (${completedCompCount}/${competencyQuestions.length})`,
                  },
                ].map((s, idx) => {
                  const active = step === s.id;
                  return (
                    <div
                      key={s.id}
                      className={`py-2.5 px-2 sm:px-3 text-center font-bold tracking-wider truncate ${
                        idx > 0 ? 'border-l border-[#111113] dark:border-[#3B4659]' : ''
                      } ${
                        active
                          ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                          : 'bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113]/65 dark:text-[#F3F1EC]/65'
                      }`}
                    >
                      {s.label}
                    </div>
                  );
                })}
              </div>
            )}

            {/* STEP 0: INTRO & MANDATORY NOTICE */}
            {step === 'intro' && (
              <div className="space-y-5">
                <div className="p-4 sm:p-5 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 space-y-2.5">
                  <div className="flex items-center gap-2 font-display uppercase tracking-wider text-sm font-bold text-[#d35400] dark:text-[#fb923c]">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    {retakeAllowed
                      ? 'Izin Asesmen Ulang Dibuka oleh HR'
                      : 'Asesmen Wajib Seluruh Karyawan'}
                  </div>
                  <p className="text-xs sm:text-sm text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">
                    {retakeAllowed
                      ? 'HR telah memberikan izin khusus agar Anda dapat mengisi asesmen ulang 1 kali. Setelah Anda mengirim hasil ini, formulir akan otomatis terkunci kembali.'
                      : 'Seluruh karyawan Pemerintah San Andreas wajib mengisi asesmen ini secara mandiri. Formulir hanya dapat dikirim 1 kali dan akan terkunci otomatis setelah pengiriman berhasil.'}
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="p-4 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] space-y-1">
                    <div className="v1-label">Bagian 1 · Kepribadian DISC</div>
                    <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC]">
                      {discBlocks.length} Blok Pernyataan (Paling &amp; Kurang)
                    </div>
                    <p className="text-[#111113]/70 dark:text-[#F3F1EC]/70">
                      Pilih 1 pernyataan yang paling menggambarkan diri Anda (+) dan 1 yang paling kurang (−) pada setiap blok.
                    </p>
                  </div>
                  <div className="p-4 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] space-y-1">
                    <div className="v1-label">Bagian 2 · Uji Kompetensi</div>
                    <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC]">
                      {competencyQuestions.length} Soal Pilihan Ganda
                    </div>
                    <p className="text-[#111113]/70 dark:text-[#F3F1EC]/70">
                      Soal dikelola langsung oleh HR &amp; Admin berdasarkan SOP, etika pegawai, dan pemahaman tugas instansi.
                    </p>
                  </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-2 border-t border-[#111113]/20 dark:border-[#3B4659]">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[44px] px-4 py-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-xs font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                  >
                    Nanti Saja
                  </button>
                  <button
                    type="button"
                    onClick={() => setStep('disc')}
                    className="min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    Mulai Asesmen Sekarang
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 1: DISC BLOCKS */}
            {step === 'disc' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#111113]/75 dark:text-[#F3F1EC]/75">
                    Untuk setiap blok, pilih <strong>1 Paling Sesuai (+)</strong> dan{' '}
                    <strong>1 Paling Kurang (−)</strong> pada pernyataan yang berbeda.
                  </span>
                  <span className="font-mono font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums">
                    {completedDiscCount} / {discBlocks.length} Selesai
                  </span>
                </div>

                <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
                  {discBlocks.map((block, idx) => {
                    const ans = discAnswers[block.id] ?? {};
                    const blockDone = Boolean(ans.most && ans.least);
                    return (
                      <div
                        key={block.id}
                        className={`border-2 p-3.5 sm:p-4 space-y-2.5 ${
                          blockDone
                            ? 'border-[#15803d] dark:border-emerald-700 bg-emerald-50/40 dark:bg-emerald-950/20'
                            : 'border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530]'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2 text-xs">
                          <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                            <span className="font-mono text-[#d35400] dark:text-[#fb923c] mr-2">
                              BLOK {String(idx + 1).padStart(2, '0')}
                            </span>
                            {block.context}
                          </div>
                          {blockDone && (
                            <CheckCircle2 className="w-4 h-4 text-[#15803d] dark:text-emerald-400 shrink-0" />
                          )}
                        </div>

                        <div className="divide-y divide-[#111113]/15 dark:divide-[#3B4659] border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22]">
                          {block.items.map((item) => {
                            const isMost = ans.most === item.dimension;
                            const isLeast = ans.least === item.dimension;
                            return (
                              <div
                                key={item.dimension}
                                className="px-3 py-2.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs"
                              >
                                <span className="text-[#111113] dark:text-[#F3F1EC] leading-snug">
                                  {item.statement}
                                </span>
                                <div className="flex items-center gap-2 shrink-0">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSelectMostLeast(block.id, 'most', item.dimension)
                                    }
                                    className={`min-h-[38px] px-3 py-1 border font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                                      isMost
                                        ? 'bg-[#15803d] text-white border-[#15803d]'
                                        : 'bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113]/40 dark:border-[#3B4659] hover:border-[#15803d]'
                                    }`}
                                  >
                                    {isMost ? '✓ Paling (+)' : 'Paling (+)'}
                                  </button>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      handleSelectMostLeast(block.id, 'least', item.dimension)
                                    }
                                    className={`min-h-[38px] px-3 py-1 border font-mono text-[11px] font-bold uppercase cursor-pointer transition-colors ${
                                      isLeast
                                        ? 'bg-[#b91c1c] text-white border-[#b91c1c]'
                                        : 'bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113]/40 dark:border-[#3B4659] hover:border-[#b91c1c]'
                                    }`}
                                  >
                                    {isLeast ? '✓ Kurang (−)' : 'Kurang (−)'}
                                  </button>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-[#111113]/20 dark:border-[#3B4659]">
                  <button
                    type="button"
                    onClick={() => setStep('intro')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-xs font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kembali
                  </button>
                  <button
                    type="button"
                    disabled={completedDiscCount < discBlocks.length}
                    onClick={() => setStep('competency')}
                    className="min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer disabled:opacity-40"
                  >
                    Lanjut ke Uji Kompetensi
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}

            {/* STEP 2: COMPETENCY QUIZ */}
            {step === 'competency' && (
              <div className="space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[#111113]/75 dark:text-[#F3F1EC]/75">
                    Jawab seluruh pertanyaan kompetensi berikut sebelum mengirim hasil final.
                  </span>
                  <span className="font-mono font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums">
                    {completedCompCount} / {competencyQuestions.length} Terjawab
                  </span>
                </div>

                {submitError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/50 border-2 border-[#b91c1c] text-xs font-mono text-[#991b1b] dark:text-red-300">
                    {submitError}
                  </div>
                )}

                <div className="space-y-4 max-h-[55vh] overflow-y-auto pr-1">
                  {competencyQuestions.map((q, idx) => {
                    const selected = compAnswers[q.id];
                    return (
                      <div
                        key={q.id}
                        className={`border-2 p-4 space-y-3 ${
                          selected !== undefined
                            ? 'border-[#15803d] dark:border-emerald-700 bg-emerald-50/30 dark:bg-emerald-950/20'
                            : 'border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530]'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono uppercase text-[#111113]/65 dark:text-[#F3F1EC]/65">
                          <span>
                            <strong className="text-[#d35400] dark:text-[#fb923c] mr-1.5">
                              #{String(idx + 1).padStart(2, '0')}
                            </strong>
                            {CATEGORY_LABELS[q.category]}
                          </span>
                          <span>{q.targetStage}</span>
                        </div>
                        <p className="text-sm font-semibold text-[#111113] dark:text-[#F3F1EC] leading-snug">
                          {q.question}
                        </p>
                        <div className="grid grid-cols-1 gap-2">
                          {q.options.map((opt, optIdx) => {
                            const isPicked = selected === optIdx;
                            return (
                              <button
                                key={optIdx}
                                type="button"
                                onClick={() =>
                                  setCompAnswers((prev) => ({
                                    ...prev,
                                    [q.id]: optIdx,
                                  }))
                                }
                                className={`min-h-[44px] w-full text-left px-3.5 py-2.5 border text-xs flex items-start gap-2.5 transition-colors cursor-pointer ${
                                  isPicked
                                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white border-[#111113] dark:border-[#ea6c1f] font-semibold'
                                    : 'bg-white dark:bg-[#161B22] text-[#111113] dark:text-[#F3F1EC] border-[#111113]/30 dark:border-[#3B4659] hover:border-[#111113] dark:hover:border-[#fb923c]'
                                }`}
                              >
                                <span className="font-mono font-bold shrink-0">
                                  {String.fromCharCode(65 + optIdx)}.
                                </span>
                                <span className="flex-1">{opt}</span>
                                {isPicked && <Check className="w-4 h-4 shrink-0 mt-0.5" />}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    );
                  })}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3 pt-3 border-t border-[#111113]/20 dark:border-[#3B4659]">
                  <button
                    type="button"
                    disabled={submitting}
                    onClick={() => setStep('disc')}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-xs font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer disabled:opacity-50"
                  >
                    <ArrowLeft className="w-3.5 h-3.5" />
                    Kembali ke DISC
                  </button>
                  <button
                    type="button"
                    disabled={
                      submitting ||
                      !computedDISC ||
                      completedCompCount < competencyQuestions.length
                    }
                    onClick={handleFinalSubmit}
                    className="min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#15803d] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer disabled:opacity-40"
                  >
                    <Send className="w-4 h-4" />
                    {submitting
                      ? 'Menyimpan ke Google Sheet...'
                      : 'Kirim Hasil Asesmen (Final 1x)'}
                  </button>
                </div>
              </div>
            )}

            {/* STEP 3: DONE & LOCKED CONFIRMATION */}
            {step === 'done' && submittedSummary && (
              <div className="space-y-5">
                <div className="p-4 sm:p-5 bg-emerald-50 dark:bg-emerald-950/40 border-2 border-[#15803d] dark:border-emerald-700 space-y-2">
                  <div className="flex items-center gap-2 text-[#15803d] dark:text-emerald-400 font-display uppercase tracking-wider text-sm font-bold">
                    <ShieldCheck className="w-5 h-5 shrink-0" />
                    Asesmen Mandiri Berhasil Disimpan &amp; Terkunci
                  </div>
                  <p className="text-xs text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">
                    Terima kasih, <strong>{employee.fullName}</strong>. Hasil profil DISC dan uji kompetensi Anda telah tercatat di Google Sheet HR. Akses pengisian ulang kini dikunci otomatis hingga HR memberikan izin asesmen ulang.
                  </p>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="p-4 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] space-y-3">
                    <div>
                      <div className="v1-label">Profil Kepribadian DISC</div>
                      <div className="font-display text-2xl font-bold text-[#d35400] dark:text-[#fb923c]">
                        {submittedSummary.discResult.profileCode} —{' '}
                        {submittedSummary.discResult.archetypeTitle}
                      </div>
                    </div>
                    <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed">
                      {submittedSummary.discResult.summary}
                    </p>
                    <DISCProfileBars scores={submittedSummary.discResult.scores} />
                  </div>

                  <div className="p-4 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] space-y-3">
                    <div>
                      <div className="v1-label">Skor Kompetensi &amp; Rekomendasi</div>
                      <div className="font-display text-3xl font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                        {submittedSummary.competencyScores.overall} / 100
                      </div>
                      <div className="font-mono text-xs font-bold text-[#15803d] dark:text-emerald-400 mt-0.5">
                        Status: {submittedSummary.updatedEmployee.fitAndProperStatus}
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2 text-xs">
                      {(
                        [
                          'pemahaman_dasar',
                          'sop_pelayanan',
                          'etika_disiplin',
                          'pengetahuan_divisi',
                        ] as CompetencyCategory[]
                      ).map((cat) => (
                        <div
                          key={cat}
                          className="p-2.5 border border-[#111113]/30 dark:border-[#3B4659] bg-white dark:bg-[#161B22]"
                        >
                          <div className="text-[10px] font-mono uppercase text-[#111113]/65 dark:text-[#F3F1EC]/65">
                            {CATEGORY_LABELS[cat]}
                          </div>
                          <div className="font-mono font-bold text-sm text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                            {submittedSummary.competencyScores[cat]}%
                          </div>
                        </div>
                      ))}
                    </div>

                    <div className="p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] text-xs">
                      <div className="v1-label">Rekomendasi Divisi</div>
                      <div className="font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                        {submittedSummary.recommendedDepartmentId
                          ? DEPARTMENT_MAP[submittedSummary.recommendedDepartmentId]?.name
                          : 'Menunggu Penetapan HR'}
                      </div>
                    </div>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={onClose}
                    className="min-h-[46px] px-6 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
                  >
                    Selesai &amp; Kembali ke Terminal
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
};
