import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  History,
  RotateCcw,
  Save,
  UserPlus,
} from 'lucide-react';
import { CATEGORY_LABELS, COMPETENCY_QUESTIONS, DISC_BLOCKS } from '../data/assessmentQuestions';
import { DEPARTMENTS, DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import {
  CompetencyCategory,
  CompetencyScores,
  DepartmentId,
  DISCBlockAnswer,
  DISCDimension,
  DISCProfileResult,
  EmployeeRecord,
} from '../types/hr';
import { computeCareerRecommendations } from '../utils/careerMapping';
import { calculateDISCProfile } from '../utils/discScoring';
import { DISCProfileBars, DISCSvgLineGraph } from './DISCRadarChart';
import { GovIdOcrPayload, GovIdUploadScanner } from './GovIdUploadScanner';

export interface SavedAssessmentSession {
  id: string;
  employeeId: string;
  employeeName: string;
  nip: string;
  discResult: DISCProfileResult;
  competencyScores: CompetencyScores;
  recommendedDepartmentId: DepartmentId | null;
  createdAt?: unknown;
}

interface AssessmentViewProps {
  employees: EmployeeRecord[];
  assessments: SavedAssessmentSession[];
  onSaveAssessment: (payload: {
    mode: 'existing' | 'new';
    existingEmployeeId?: string;
    newEmployee?: {
      fullName: string;
      nip: string;
      departmentId: DepartmentId | null;
    };
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
  }) => Promise<void>;
  onNavigateToCareer: (employeeId: string) => void;
}

type SubTab = 'runner' | 'bank' | 'history';
type RunnerStep = 'setup' | 'disc' | 'competency' | 'report';

export const AssessmentView: React.FC<AssessmentViewProps> = ({
  employees,
  assessments,
  onSaveAssessment,
  onNavigateToCareer,
}) => {
  const [subTab, setSubTab] = useState<SubTab>('runner');
  const [step, setStep] = useState<RunnerStep>('setup');

  // Setup state
  const [candidateMode, setCandidateMode] = useState<'existing' | 'new'>(
    employees.length > 0 ? 'existing' : 'new'
  );
  const [selectedEmployeeId, setSelectedEmployeeId] = useState<string>(
    employees[0]?.id ?? ''
  );
  const [newName, setNewName] = useState('');
  const [newNip, setNewNip] = useState('');
  const [initialDeptId, setInitialDeptId] = useState<DepartmentId | ''>('');
  const [leaveActiveDeptEmpty, setLeaveActiveDeptEmpty] = useState(true);
  const [quizScope, setQuizScope] = useState<'onboarding' | 'full'>('onboarding');

  // DISC state
  const [discAnswers, setDiscAnswers] = useState<
    Record<string, { most?: DISCDimension; least?: DISCDimension }>
  >({});

  // Competency Quiz state
  const [compAnswers, setCompAnswers] = useState<Record<string, number>>({});
  const [selectedRecommendedDept, setSelectedRecommendedDept] = useState<DepartmentId | null>(null);
  const [saving, setSaving] = useState(false);
  const [savedSuccessMsg, setSavedSuccessMsg] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

  const effectiveSelectedEmployeeId = employees.some((e) => e.id === selectedEmployeeId)
    ? selectedEmployeeId
    : employees[0]?.id ?? '';

  // Question bank filter state
  const [bankCategoryFilter, setBankCategoryFilter] = useState<'all' | CompetencyCategory>('all');
  const [bankStageFilter, setBankStageFilter] = useState<string>('all');
  const [showDiscBank, setShowDiscBank] = useState(false);

  const activeQuestions = useMemo(() => {
    if (quizScope === 'full') return COMPETENCY_QUESTIONS;
    return COMPETENCY_QUESTIONS.filter(
      (q) => q.targetStage === 'Onboarding / Intern' || q.targetStage === 'Semua Jenjang'
    ).slice(0, 12);
  }, [quizScope]);

  const completedDiscCount = DISC_BLOCKS.filter(
    (b) => discAnswers[b.id]?.most && discAnswers[b.id]?.least
  ).length;

  const completedCompCount = activeQuestions.filter(
    (q) => compAnswers[q.id] !== undefined
  ).length;

  const computedDISC = useMemo<DISCProfileResult | null>(() => {
    if (completedDiscCount < DISC_BLOCKS.length) return null;
    const list: DISCBlockAnswer[] = DISC_BLOCKS.map((b) => ({
      blockId: b.id,
      most: discAnswers[b.id].most!,
      least: discAnswers[b.id].least!,
    }));
    return calculateDISCProfile(list);
  }, [completedDiscCount, discAnswers]);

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
      const catQs = activeQuestions.filter((q) => q.category === cat);
      if (catQs.length === 0) {
        result[cat] = 75;
        return;
      }
      const correct = catQs.filter((q) => compAnswers[q.id] === q.correctIndex).length;
      totalCorrect += correct;
      result[cat] = Math.round((correct / catQs.length) * 100);
    });

    const overall =
      activeQuestions.length > 0
        ? Math.round((totalCorrect / activeQuestions.length) * 100)
        : 0;

    return {
      ...result,
      overall,
    };
  }, [activeQuestions, compAnswers]);

  const careerMatches = useMemo(() => {
    if (!computedDISC) return [];
    return computeCareerRecommendations(computedDISC, computedCompetency);
  }, [computedDISC, computedCompetency]);

  const effectiveRecommendedDept: DepartmentId | null =
    selectedRecommendedDept ?? careerMatches[0]?.department.id ?? (initialDeptId || null);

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

  const handleResetRunner = () => {
    setDiscAnswers({});
    setCompAnswers({});
    setSelectedRecommendedDept(null);
    setSavedSuccessMsg(null);
    setSaveError(null);
    setStep('setup');
  };

  const handlePersistResult = async () => {
    if (!computedDISC) return;
    setSaving(true);
    setSavedSuccessMsg(null);
    setSaveError(null);
    try {
      await onSaveAssessment({
        mode: candidateMode,
        existingEmployeeId: candidateMode === 'existing' ? effectiveSelectedEmployeeId : undefined,
        newEmployee:
          candidateMode === 'new'
            ? {
                fullName: newName.trim(),
                nip: newNip.trim().toUpperCase(),
                departmentId: leaveActiveDeptEmpty ? null : effectiveRecommendedDept,
              }
            : undefined,
        discResult: computedDISC,
        competencyScores: computedCompetency,
        recommendedDepartmentId: effectiveRecommendedDept,
      });
      setSavedSuccessMsg(
        `Hasil asesmen DISC (${computedDISC.profileCode}) dan skor kompetensi (${computedCompetency.overall}/100) berhasil disimpan ke profil pegawai.`
      );
    } catch (err) {
      let friendly = 'Gagal menyimpan hasil asesmen ke database.';
      if (err instanceof Error) {
        try {
          const parsed = JSON.parse(err.message);
          if (parsed?.error) {
            friendly = `Gagal menyimpan (${parsed.operationType} pada ${parsed.path}): ${parsed.error}`;
          }
        } catch {
          friendly = err.message || friendly;
        }
      }
      setSaveError(friendly);
      throw err;
    } finally {
      setSaving(false);
    }
  };

  const filteredBankQuestions = COMPETENCY_QUESTIONS.filter((q) => {
    if (bankCategoryFilter !== 'all' && q.category !== bankCategoryFilter) return false;
    if (bankStageFilter !== 'all' && q.targetStage !== bankStageFilter) return false;
    return true;
  });

  const trimmedNip = newNip.trim();
  const trimmedName = newName.trim();
  const isNewNipValid =
    trimmedNip.length >= 3 &&
    trimmedNip.length <= 32 &&
    /^[A-Z0-9-]+$/i.test(trimmedNip);
  const isNewNameValid = trimmedName.length >= 2 && trimmedName.length <= 100;

  const canStartRunner =
    candidateMode === 'existing'
      ? Boolean(effectiveSelectedEmployeeId)
      : isNewNameValid && isNewNipValid;

  const candidateDisplayName =
    candidateMode === 'existing'
      ? employees.find((e) => e.id === effectiveSelectedEmployeeId)?.fullName ?? 'Pegawai'
      : newName || 'Kandidat Baru';

  return (
    <div className="space-y-6">
      {/* Sub-navigation bar */}
      <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] px-5 py-3.5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('runner')}
            className={`px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'runner'
                ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
            }`}
          >
            Pelaksanaan Asesmen DISC &amp; Kompetensi
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bank')}
            className={`px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'bank'
                ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
            }`}
          >
            Bank Soal Karyawan Baru ({COMPETENCY_QUESTIONS.length + DISC_BLOCKS.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'history'
                ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
            }`}
          >
            Riwayat Asesmen ({assessments.length})
          </button>
        </div>

        {subTab === 'runner' && step !== 'setup' && (
          <button
            type="button"
            onClick={handleResetRunner}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#111113] hover:text-[#F8F7F4] transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Ulangi Sesi
          </button>
        )}
      </div>

      {/* SUBTAB 1: ASSESSMENT RUNNER */}
      {subTab === 'runner' && (
        <div className="space-y-6">
          {/* Stepper header */}
          <div className="bg-white border-2 border-[#111113] px-5 py-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
            {[
              { id: 'setup', num: '01', label: 'Identitas Kandidat' },
              { id: 'disc', num: '02', label: 'Profil Kepribadian DISC' },
              { id: 'competency', num: '03', label: 'Uji Buku Pedoman' },
              { id: 'report', num: '04', label: 'Hasil & Mapping Karir' },
            ].map((s) => {
              const active = step === s.id;
              return (
                <div
                  key={s.id}
                  className={`flex items-center gap-2.5 px-3 py-2.5 border ${
                    active
                      ? 'border-[#111113] bg-[#111113] text-[#F8F7F4] shadow-[3px_3px_0px_#d35400]'
                      : 'border-[#111113]/30 bg-[#F8F7F4] text-[#111113]/70'
                  }`}
                >
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      active ? 'text-[#d35400]' : 'text-[#111113]/50'
                    }`}
                  >
                    {s.num}
                  </span>
                  <span className="font-mono text-[11px] font-bold uppercase tracking-wider truncate">
                    {s.label}
                  </span>
                </div>
              );
            })}
          </div>

          {step === 'setup' && (
            <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-6 max-w-3xl">
              <div className="v1-label">Tahap 01 · Persiapan Asesmen</div>
              <h2 className="text-xl font-bold text-[#111113] mt-1">
                Pengaturan Sesi Asesmen Karyawan Baru / Fit &amp; Proper Test
              </h2>
              <p className="text-xs text-[#111113]/70 mt-1.5 leading-relaxed">
                Asesmen ini menggabungkan 16 blok pemetaan kepribadian &amp; gaya komunikasi DISC (Most/Least) dengan soal kompetensi operasional Pemerintah San Andreas untuk menentukan rekomendasi penempatan divisi.
              </p>

              <div className="mt-6 space-y-5">
                <div>
                  <label className="block v1-label mb-2">Target Peserta Asesmen</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setCandidateMode('new')}
                      className={`p-3.5 border text-left transition-colors cursor-pointer ${
                        candidateMode === 'new'
                          ? 'border-2 border-[#111113] bg-[#F8F7F4] shadow-[4px_4px_0px_#111113]'
                          : 'border-[#111113]/30 bg-white hover:border-[#111113]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]">
                        <UserPlus className="w-4 h-4 text-[#d35400]" />
                        Daftarkan Karyawan Baru (Intern)
                      </div>
                      <p className="text-xs text-[#111113]/65 mt-1">
                        Otomatis membuat profil Intern baru beserta hasil DISC &amp; pemetaan divisi.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={employees.length === 0}
                      onClick={() => setCandidateMode('existing')}
                      className={`p-3.5 border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                        candidateMode === 'existing'
                          ? 'border-2 border-[#111113] bg-[#F8F7F4] shadow-[4px_4px_0px_#111113]'
                          : 'border-[#111113]/30 bg-white hover:border-[#111113]'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]">
                        <ClipboardList className="w-4 h-4 text-[#d35400]" />
                        Pilih Pegawai Terdaftar ({employees.length})
                      </div>
                      <p className="text-xs text-[#111113]/65 mt-1">
                        Perbarui hasil DISC atau uji ulang Fit &amp; Proper Test pegawai yang sudah ada.
                      </p>
                    </button>
                  </div>
                </div>

                {candidateMode === 'existing' ? (
                  <div>
                    <label className="block v1-label mb-1.5">Pilih Pegawai</label>
                    <select
                      value={effectiveSelectedEmployeeId}
                      onChange={(e) => setSelectedEmployeeId(e.target.value)}
                      className="w-full px-3 py-2.5 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
                    >
                      {employees.map((emp) => (
                        <option key={emp.id} value={emp.id}>
                          {emp.fullName} ({emp.nip}) — {RANK_MAP[emp.rankId].title} ·{' '}
                          {emp.departmentId
                            ? DEPARTMENT_MAP[emp.departmentId]?.shortName ?? '—'
                            : 'Tanpa Divisi'}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="space-y-4">
                    <GovIdUploadScanner
                      compact
                      onExtracted={(ocr: GovIdOcrPayload) => {
                        if (ocr.fullName) setNewName(ocr.fullName);
                        if (ocr.nip) setNewNip(ocr.nip);
                      }}
                    />
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                      <div className="sm:col-span-2">
                        <label className="block v1-label mb-1.5">Nama Lengkap Kandidat</label>
                        <input
                          type="text"
                          value={newName}
                          onChange={(e) => setNewName(e.target.value)}
                          placeholder="Contoh: Lucio Kalyca Fernandes"
                          className="w-full px-3 py-2 border border-[#111113] bg-white font-mono text-sm text-[#111113]"
                        />
                      </div>
                      <div>
                        <label className="block v1-label mb-1.5">Citizen ID / NIP</label>
                        <input
                          type="text"
                          value={newNip}
                          onChange={(e) => setNewNip(e.target.value.toUpperCase())}
                          placeholder="Contoh: ETVWV64O"
                          className="w-full px-3 py-2 border border-[#111113] bg-white text-sm font-mono text-[#111113]"
                        />
                        {!isNewNipValid && (
                          <p className="font-mono text-[10px] text-[#b91c1c] mt-1">
                            Min. 3 karakter (A-Z, 0-9, atau -)
                          </p>
                        )}
                      </div>
                      <div className="sm:col-span-3">
                        <label className="block v1-label mb-1.5">
                          Divisi Aktif Awal (Opsional — Boleh Kosong)
                        </label>
                        <select
                          value={initialDeptId}
                          onChange={(e) => {
                            const val = e.target.value as DepartmentId | '';
                            setInitialDeptId(val);
                            setLeaveActiveDeptEmpty(!val);
                            if (val) {
                              setSelectedRecommendedDept(val);
                            }
                          }}
                          className="w-full px-3 py-2.5 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
                        >
                          <option value="">— Kosong / Belum Ditentukan —</option>
                          {DEPARTMENTS.map((d) => (
                            <option key={d.id} value={d.id}>
                              {d.name}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  </div>
                )}

                <div>
                  <label className="block v1-label mb-2">
                    Paket Uji Kompetensi Buku Pedoman
                  </label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setQuizScope('onboarding')}
                      className={`p-3.5 border text-left cursor-pointer ${
                        quizScope === 'onboarding'
                          ? 'border-2 border-[#111113] bg-[#F8F7F4] shadow-[4px_4px_0px_#111113]'
                          : 'border-[#111113]/30 bg-white hover:border-[#111113]'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]">
                        Paket Onboarding Intern (12 Soal)
                      </div>
                      <div className="text-xs text-[#111113]/65 mt-1">
                        Fokus pemahaman dasar gov, SOP ID Card/Ganti Foto, radio, kode etik, &amp; 7 divisi.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizScope('full')}
                      className={`p-3.5 border text-left cursor-pointer ${
                        quizScope === 'full'
                          ? 'border-2 border-[#111113] bg-[#F8F7F4] shadow-[4px_4px_0px_#111113]'
                          : 'border-[#111113]/30 bg-white hover:border-[#111113]'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]">
                        Paket Lengkap Fit &amp; Proper Test (20 Soal)
                      </div>
                      <div className="text-xs text-[#111113]/65 mt-1">
                        Mencakup seluruh soal jenjang lanjutan, syarat Proker, pemutihan Pasal 4, &amp; Brankas.
                      </div>
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t-2 border-[#111113] flex justify-end">
                  <button
                    type="button"
                    disabled={!canStartRunner}
                    onClick={() => setStep('disc')}
                    className="inline-flex items-center gap-2 px-5 py-3 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                  >
                    Mulai Tes Kepribadian DISC
                    <ArrowRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            </div>
          )}

          {step === 'disc' && (
            <div className="space-y-5">
              <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="v1-label">Bagian A · Asesmen Kepribadian</div>
                  <h2 className="text-lg font-bold text-[#111113] mt-0.5">
                    Profil Kepribadian &amp; Gaya Komunikasi DISC — {candidateDisplayName}
                  </h2>
                  <p className="text-xs text-[#111113]/70 mt-1">
                    Pada setiap blok situasi kerja, pilih satu pernyataan yang{' '}
                    <strong className="text-[#111113]">Paling Menggambarkan (M)</strong> dan satu
                    pernyataan yang{' '}
                    <strong className="text-[#d35400]">Paling Tidak Menggambarkan (L)</strong> diri Anda.
                  </p>
                </div>
                <div className="border border-[#111113] bg-[#F8F7F4] px-3.5 py-2">
                  <span className="font-mono text-xs font-bold text-[#111113] tabular-nums">
                    {completedDiscCount}/{DISC_BLOCKS.length} BLOK
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {DISC_BLOCKS.map((block, bIdx) => {
                  const ans = discAnswers[block.id] ?? {};
                  const isComplete = Boolean(ans.most && ans.least);
                  return (
                    <div
                      key={block.id}
                      className={`bg-white border-2 p-4 space-y-3 ${
                        isComplete
                          ? 'border-[#111113] shadow-[4px_4px_0px_#111113]'
                          : 'border-[#111113]/40'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-xs font-semibold text-[#111113] leading-snug">
                          <span className="font-mono font-bold text-[#d35400] mr-2 tabular-nums">
                            {String(bIdx + 1).padStart(2, '0')}
                          </span>
                          {block.context}
                        </div>
                        {isComplete && <Check className="w-4 h-4 text-[#15803d] shrink-0" />}
                      </div>

                      <div className="divide-y divide-[#111113]/20 border border-[#111113]">
                        {block.items.map((item) => {
                          const isMost = ans.most === item.dimension;
                          const isLeast = ans.least === item.dimension;
                          return (
                            <div
                              key={item.dimension}
                              className="px-3 py-2 flex items-center justify-between gap-3 text-xs bg-white hover:bg-[#F8F7F4]"
                            >
                              <span className="text-[#111113]/85 leading-snug flex-1">
                                {item.statement}
                              </span>
                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectMostLeast(block.id, 'most', item.dimension)
                                  }
                                  title="Paling Menggambarkan (Most)"
                                  className={`w-7 h-7 font-mono text-[11px] font-bold border transition-colors cursor-pointer ${
                                    isMost
                                      ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                                      : 'bg-white text-[#111113]/60 border-[#111113]/40 hover:border-[#111113]'
                                  }`}
                                >
                                  M
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectMostLeast(block.id, 'least', item.dimension)
                                  }
                                  title="Paling Tidak Menggambarkan (Least)"
                                  className={`w-7 h-7 font-mono text-[11px] font-bold border transition-colors cursor-pointer ${
                                    isLeast
                                      ? 'bg-[#d35400] text-white border-[#d35400]'
                                      : 'bg-white text-[#111113]/60 border-[#111113]/40 hover:border-[#111113]'
                                  }`}
                                >
                                  L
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

              <div className="bg-white border-2 border-[#111113] p-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#F8F7F4] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={completedDiscCount < DISC_BLOCKS.length}
                  onClick={() => setStep('competency')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Lanjut ke Uji Buku Pedoman ({activeQuestions.length} Soal)
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 'competency' && (
            <div className="space-y-5">
              <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="v1-label">Bagian B · Uji Buku Pedoman</div>
                  <h2 className="text-lg font-bold text-[#111113] mt-0.5">
                    Uji Kompetensi Karyawan Baru &amp; Fit &amp; Proper Test
                  </h2>
                  <p className="text-xs text-[#111113]/70 mt-1">
                    Soal disusun langsung dari Buku Pedoman Pemerintah San Andreas (Struktur Jabatan, SOP Pelayanan, Kode Etik, dan Mandat Divisi).
                  </p>
                </div>
                <div className="border border-[#111113] bg-[#F8F7F4] px-3.5 py-2">
                  <span className="font-mono text-xs font-bold text-[#111113] tabular-nums">
                    {completedCompCount}/{activeQuestions.length} TERJAWAB
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {activeQuestions.map((q, idx) => {
                  const chosen = compAnswers[q.id];
                  return (
                    <div
                      key={q.id}
                      className="bg-white border-2 border-[#111113] p-5 space-y-3"
                    >
                      <div className="flex items-baseline justify-between gap-3">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400]">
                          Soal {String(idx + 1).padStart(2, '0')} · {CATEGORY_LABELS[q.category]}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#111113]/55">
                          {q.targetStage}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#111113] leading-relaxed">
                        {q.question}
                      </p>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5 pt-1">
                        {q.options.map((opt, optIdx) => {
                          const isSelected = chosen === optIdx;
                          return (
                            <button
                              key={optIdx}
                              type="button"
                              onClick={() =>
                                setCompAnswers((prev) => ({ ...prev, [q.id]: optIdx }))
                              }
                              className={`px-3.5 py-2.5 border text-left text-xs transition-colors flex items-start gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'border-[#111113] bg-[#111113] text-[#F8F7F4] shadow-[3px_3px_0px_#d35400]'
                                  : 'border-[#111113]/35 bg-white text-[#111113] hover:border-[#111113]'
                              }`}
                            >
                              <span
                                className={`font-mono font-bold shrink-0 ${
                                  isSelected ? 'text-[#d35400]' : 'text-[#111113]'
                                }`}
                              >
                                {String.fromCharCode(65 + optIdx)}.
                              </span>
                              <span className="leading-snug">{opt}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>

              <div className="bg-white border-2 border-[#111113] p-4 flex items-center justify-between">
                <button
                  type="button"
                  onClick={() => setStep('disc')}
                  className="inline-flex items-center gap-2 px-4 py-2 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#F8F7F4] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali ke DISC
                </button>
                <button
                  type="button"
                  disabled={completedCompCount < activeQuestions.length}
                  onClick={() => setStep('report')}
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Lihat Profil DISC &amp; Pemetaan Karir
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 'report' && computedDISC && (
            <div className="space-y-6">
              {saveError && (
                <div className="bg-[#fef2f2] border-2 border-[#b91c1c] px-5 py-3.5 text-xs text-[#b91c1c]">
                  <strong>Penyimpanan gagal:</strong> {saveError}
                </div>
              )}

              {savedSuccessMsg && (
                <div className="bg-[#f0fdf4] border-2 border-[#15803d] px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-[#15803d]">
                    <CheckCircle2 className="w-4 h-4 text-[#15803d] shrink-0" />
                    {savedSuccessMsg}
                  </div>
                  {candidateMode === 'existing' && (
                    <button
                      type="button"
                      onClick={() => onNavigateToCareer(effectiveSelectedEmployeeId)}
                      className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#15803d] underline cursor-pointer"
                    >
                      Buka Detail Jenjang Karir →
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* DISC Personality & Communication Report */}
                <section className="xl:col-span-6 bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] divide-y-2 divide-[#111113]">
                  <div className="p-5 flex items-start justify-between gap-4">
                    <div>
                      <div className="v1-label">
                        Profil Kepribadian &amp; Gaya Komunikasi · {candidateDisplayName}
                      </div>
                      <h3 className="text-xl font-bold text-[#111113] mt-1">
                        {computedDISC.archetypeTitle}
                      </h3>
                      <p className="text-xs text-[#111113]/75 mt-1.5 leading-relaxed">
                        {computedDISC.summary}
                      </p>
                    </div>
                    <div className="border-2 border-[#111113] bg-[#F8F7F4] px-3.5 py-2 text-center shrink-0">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#111113]/65">
                        Kode DISC
                      </div>
                      <div className="font-display text-2xl font-bold text-[#d35400]">
                        {computedDISC.profileCode}
                      </div>
                    </div>
                  </div>

                  <div className="p-5 space-y-5">
                    <DISCProfileBars
                      scores={computedDISC.scores}
                      adaptedScores={computedDISC.adaptedScores}
                      naturalScores={computedDISC.naturalScores}
                    />
                    <div className="pt-3 border-t border-[#111113]/20">
                      <DISCSvgLineGraph
                        adapted={computedDISC.adaptedScores}
                        natural={computedDISC.naturalScores}
                      />
                    </div>
                  </div>

                  <div className="p-5 space-y-4 text-xs">
                    <div>
                      <div className="v1-label">Gaya Komunikasi Utama</div>
                      <p className="text-[#111113]/80 mt-1 leading-relaxed">
                        {computedDISC.communicationStyle}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <div className="v1-label">Lingkungan Kerja Ideal</div>
                        <p className="text-[#111113]/80 mt-1 leading-relaxed">
                          {computedDISC.idealEnvironment}
                        </p>
                      </div>
                      <div>
                        <div className="v1-label">Respon Di Bawah Tekanan</div>
                        <p className="text-[#111113]/80 mt-1 leading-relaxed">
                          {computedDISC.stressBehavior}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#111113]/20">
                      <div>
                        <div className="v1-label mb-1.5">Kekuatan Utama</div>
                        <ul className="space-y-1 text-[#111113]/80 list-disc pl-4">
                          {computedDISC.strengths.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="v1-label mb-1.5">Rekomendasi Supervisi HR</div>
                        <ul className="space-y-1 text-[#111113]/80 list-disc pl-4">
                          {computedDISC.supervisionTips.map((t, idx) => (
                            <li key={idx}>{t}</li>
                          ))}
                        </ul>
                      </div>
                    </div>
                  </div>
                </section>

                {/* Competency Breakdown + Division Career Mapping */}
                <section className="xl:col-span-6 space-y-6">
                  <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 space-y-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-[#111113]">
                          Hasil Uji Kompetensi Buku Pedoman
                        </h3>
                        <p className="text-xs text-[#111113]/65 mt-0.5">
                          Ambang kelulusan Fit &amp; Proper Test dasar: &ge; 70/100
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums">
                        <span
                          className={`font-display text-3xl font-bold ${
                            computedCompetency.overall >= 70
                              ? 'text-[#15803d]'
                              : 'text-[#d35400]'
                          }`}
                        >
                          {computedCompetency.overall}
                        </span>
                        <span className="text-xs text-[#111113]/50">/100</span>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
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
                          className="border border-[#111113] bg-[#F8F7F4] p-3"
                        >
                          <div className="v1-label">{CATEGORY_LABELS[cat]}</div>
                          <div className="font-display text-2xl font-bold text-[#111113] mt-1 tabular-nums">
                            {computedCompetency[cat]}%
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
                    <div className="px-5 py-4 border-b-2 border-[#111113]">
                      <h3 className="text-base font-bold text-[#111113]">
                        Pemetaan Penempatan Divisi Terbaik (DISC 60% + Kompetensi 40%)
                      </h3>
                      <p className="text-xs text-[#111113]/65 mt-0.5">
                        Pilih divisi penempatan akhir sebelum menyimpan hasil asesmen ke profil pegawai.
                      </p>
                    </div>

                    <div className="divide-y divide-[#111113]/20">
                      {careerMatches.slice(0, 4).map((match, idx) => {
                        const isChosen =
                          !leaveActiveDeptEmpty &&
                          effectiveRecommendedDept === match.department.id;
                        return (
                          <div
                            key={match.department.id}
                            onClick={() => {
                              setLeaveActiveDeptEmpty(false);
                              setSelectedRecommendedDept(match.department.id);
                            }}
                            className={`p-4 transition-colors cursor-pointer ${
                              isChosen ? 'bg-[#F8F7F4]' : 'hover:bg-[#F8F7F4]/70'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-[#d35400]">
                                    #{idx + 1}
                                  </span>
                                  <span className="text-sm font-bold text-[#111113]">
                                    {match.department.name}
                                  </span>
                                </div>
                                <p className="text-xs text-[#111113]/70 leading-relaxed">
                                  {match.matchReasons[0]} {match.matchReasons[1]}
                                </p>
                              </div>
                              <div className="text-right shrink-0 font-mono tabular-nums">
                                <div className="font-display text-2xl font-bold text-[#111113]">
                                  {match.overallFit}%
                                </div>
                                <div className="text-[11px] text-[#111113]/60">
                                  DISC {match.discFit}% · Komp {match.competencyFit}%
                                </div>
                              </div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between text-xs">
                              <span className="text-[#111113]/65">{match.developmentGap}</span>
                              <span
                                className={`font-mono text-[11px] font-bold uppercase tracking-wider shrink-0 ml-3 ${
                                  isChosen ? 'text-[#d35400]' : 'text-[#111113]/45'
                                }`}
                              >
                                {isChosen ? '✓ Dipilih sebagai penempatan' : 'Pilih divisi'}
                              </span>
                            </div>
                          </div>
                        );
                      })}

                      {candidateMode === 'new' && (
                        <div
                          onClick={() => setLeaveActiveDeptEmpty(true)}
                          className={`p-4 transition-colors cursor-pointer flex items-center justify-between gap-3 text-xs ${
                            leaveActiveDeptEmpty ? 'bg-[#F8F7F4]' : 'hover:bg-[#F8F7F4]/60'
                          }`}
                        >
                          <div>
                            <div className="font-bold text-[#111113]">
                              Biarkan Divisi Aktif Kosong (Belum Ditentukan)
                            </div>
                            <div className="text-[#111113]/65 mt-0.5">
                              Pegawai tetap didaftarkan dan hasil rekomendasi DISC disimpan, divisi aktif dapat diisi nanti.
                            </div>
                          </div>
                          <span
                            className={`font-mono text-[11px] font-bold uppercase tracking-wider shrink-0 ${
                              leaveActiveDeptEmpty ? 'text-[#d35400]' : 'text-[#111113]/45'
                            }`}
                          >
                            {leaveActiveDeptEmpty ? '✓ Divisi Dikosongkan' : 'Kosongkan Divisi'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-4 bg-[#F8F7F4] border-t-2 border-[#111113] space-y-3">
                      {saveError && (
                        <div className="p-3 bg-[#fef2f2] border border-[#b91c1c] text-xs text-[#b91c1c]">
                          <strong>Penyimpanan gagal:</strong> {saveError}
                        </div>
                      )}
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setStep('competency')}
                          className="px-3.5 py-2 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#111113] hover:text-[#F8F7F4] transition-colors cursor-pointer"
                        >
                          Tinjau Jawaban
                        </button>
                        <button
                          type="button"
                          disabled={saving || Boolean(savedSuccessMsg)}
                          onClick={handlePersistResult}
                          className="inline-flex items-center gap-2 px-4 py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
                        >
                          <Save className="w-3.5 h-3.5" />
                          {saving
                            ? 'Menyimpan ke Database...'
                            : savedSuccessMsg
                            ? 'Sudah Tersimpan'
                            : 'Simpan Hasil Asesmen ke Basis Data'}
                        </button>
                      </div>
                    </div>
                  </div>
                </section>
              </div>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 2: QUESTION BANK FOR HR */}
      {subTab === 'bank' && (
        <div className="space-y-5">
          <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#111113]">
                Bank Soal Karyawan Baru, Fit &amp; Proper Test, dan Blok DISC
              </h2>
              <p className="text-xs text-[#111113]/65 mt-1">
                Digunakan HR untuk seleksi tertulis maupun wawancara langsung berdasarkan Buku Pedoman Pemerintah San Andreas.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDiscBank(false)}
                className={`px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                  !showDiscBank
                    ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                    : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
                }`}
              >
                Soal Kompetensi ({COMPETENCY_QUESTIONS.length})
              </button>
              <button
                type="button"
                onClick={() => setShowDiscBank(true)}
                className={`px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                  showDiscBank
                    ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                    : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
                }`}
              >
                Instrumen Kepribadian DISC ({DISC_BLOCKS.length} Blok)
              </button>
            </div>
          </div>

          {!showDiscBank ? (
            <>
              <div className="bg-white border-2 border-[#111113] px-5 py-3.5 flex flex-wrap items-center gap-4">
                <div className="flex items-center gap-2 text-xs">
                  <span className="v1-label">Kategori:</span>
                  <select
                    value={bankCategoryFilter}
                    onChange={(e) =>
                      setBankCategoryFilter(e.target.value as 'all' | CompetencyCategory)
                    }
                    className="px-3 py-1.5 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
                  >
                    <option value="all">Semua Pilar (4 Kategori)</option>
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex items-center gap-2 text-xs">
                  <span className="v1-label">Jenjang Target:</span>
                  <select
                    value={bankStageFilter}
                    onChange={(e) => setBankStageFilter(e.target.value)}
                    className="px-3 py-1.5 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
                  >
                    <option value="all">Semua Jenjang</option>
                    <option value="Onboarding / Intern">Onboarding / Intern</option>
                    <option value="Staff Office → Senior Staff">Staff Office → Senior Staff</option>
                    <option value="Semua Jenjang">Semua Jenjang</option>
                  </select>
                </div>
              </div>

              <div className="divide-y-2 divide-[#111113] bg-white border-2 border-[#111113]">
                {filteredBankQuestions.map((q, idx) => (
                  <div key={q.id} className="p-5 space-y-3">
                    <div className="flex flex-wrap items-baseline justify-between gap-2 text-xs">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]/65">
                        <span className="text-[#d35400] mr-2">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        {CATEGORY_LABELS[q.category]} · {q.targetStage}
                      </span>
                      <span className="font-mono text-[11px] text-[#111113]/65 inline-flex items-center gap-1">
                        <BookOpen className="w-3.5 h-3.5" />
                        {q.handbookRef}
                      </span>
                    </div>

                    <p className="text-sm font-semibold text-[#111113]">{q.question}</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      {q.options.map((opt, optIdx) => {
                        const isAnswer = optIdx === q.correctIndex;
                        return (
                          <div
                            key={optIdx}
                            className={`px-3 py-2 border flex items-start gap-2 ${
                              isAnswer
                                ? 'border-[#15803d] bg-[#f0fdf4] text-[#15803d] font-semibold'
                                : 'border-[#111113]/25 text-[#111113]/75'
                            }`}
                          >
                            <span className="font-mono font-bold">
                              {String.fromCharCode(65 + optIdx)}.
                            </span>
                            <span>{opt}</span>
                          </div>
                        );
                      })}
                    </div>

                    <p className="text-xs text-[#111113]/80 bg-[#F8F7F4] border border-[#111113] px-3.5 py-2.5">
                      <strong className="text-[#111113] font-mono uppercase text-[11px]">
                        Kunci Evaluasi HR:
                      </strong>{' '}
                      {q.explanation}
                    </p>
                  </div>
                ))}
              </div>
            </>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {DISC_BLOCKS.map((block, idx) => (
                <div
                  key={block.id}
                  className="bg-white border-2 border-[#111113] p-4 space-y-2.5"
                >
                  <div className="text-xs font-semibold text-[#111113]">
                    <span className="font-mono font-bold text-[#d35400] mr-2">
                      BLOK {String(idx + 1).padStart(2, '0')}
                    </span>
                    {block.context}
                  </div>
                  <div className="divide-y divide-[#111113]/20 border border-[#111113] text-xs">
                    {block.items.map((it) => (
                      <div key={it.dimension} className="px-3 py-2 flex items-start gap-2.5">
                        <span className="font-mono font-bold text-[#111113] w-7 shrink-0">
                          [{it.dimension}]
                        </span>
                        <span className="text-[#111113]/80">{it.statement}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: ASSESSMENT HISTORY */}
      {subTab === 'history' && (
        <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
          <div className="px-5 py-4 border-b-2 border-[#111113] flex items-center justify-between">
            <div>
              <h2 className="text-base font-bold text-[#111113]">
                Log Riwayat Asesmen DISC &amp; Uji Kompetensi
              </h2>
              <p className="text-xs text-[#111113]/65 mt-0.5">
                Rekaman hasil evaluasi yang tersimpan secara permanen untuk audit pengembangan karir.
              </p>
            </div>
            <History className="w-4 h-4 text-[#d35400]" />
          </div>

          {assessments.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#111113]/65">
              Belum ada sesi asesmen yang disimpan. Jalankan asesmen pada tab pertama untuk merekam hasil.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold text-[#111113]/75 uppercase tracking-[0.12em]">
                    <th className="py-2.5 px-4">Kandidat / NIP</th>
                    <th className="py-2.5 px-3">Tipe DISC &amp; Gaya Komunikasi</th>
                    <th className="py-2.5 px-3 text-right">Skor D/I/S/C</th>
                    <th className="py-2.5 px-3 text-right">Kompetensi</th>
                    <th className="py-2.5 px-4">Rekomendasi Divisi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#111113]/20 text-xs">
                  {assessments.map((item) => (
                    <tr key={item.id} className="hover:bg-[#F8F7F4]/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-[#111113]">{item.employeeName}</div>
                        <div className="font-mono text-[#111113]/60">{item.nip}</div>
                      </td>
                      <td className="py-3 px-3">
                        <div className="font-semibold text-[#111113]">
                          <span className="font-mono text-[#d35400]">
                            {item.discResult.profileCode}
                          </span>{' '}
                          — {item.discResult.archetypeTitle}
                        </div>
                        <div className="text-[#111113]/60 line-clamp-1">
                          {item.discResult.communicationStyle}
                        </div>
                      </td>
                      <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111113]/80">
                        {item.discResult.scores.D}/{item.discResult.scores.I}/
                        {item.discResult.scores.S}/{item.discResult.scores.C}
                      </td>
                      <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#111113]">
                        {item.competencyScores.overall}/100
                      </td>
                      <td className="py-3 px-4 font-semibold text-[#111113]">
                        {item.recommendedDepartmentId
                          ? DEPARTMENT_MAP[item.recommendedDepartmentId]?.name
                          : '—'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
