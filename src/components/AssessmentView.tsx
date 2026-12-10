import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ClipboardList,
  Edit3,
  History,
  Lock,
  Plus,
  RotateCcw,
  Save,
  Search,
  Trash2,
  Unlock,
  UserPlus,
  X,
} from 'lucide-react';
import { CATEGORY_LABELS, COMPETENCY_QUESTIONS, DISC_BLOCKS } from '../data/assessmentQuestions';
import { DEPARTMENTS, DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import {
  AssessmentQuestionBank,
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
import { DISCProfileBars, DISCSvgLineGraph } from './DISCRadarChart';
import { GovIdOcrPayload, GovIdUploadScanner } from './GovIdUploadScanner';
import { makeUniqueId } from '../utils/portalAuth';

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
  competencyQuestions?: CompetencyQuestion[];
  discBlocks?: DISCBlock[];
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
  onSaveQuestionBank?: (payload: {
    competencyQuestions?: CompetencyQuestion[];
    discBlocks?: DISCBlock[];
    resetToDefault?: boolean;
  }) => Promise<AssessmentQuestionBank>;
  onToggleEmployeeRetake?: (employeeId: string, allowed: boolean) => Promise<void>;
  onNavigateToCareer: (employeeId: string) => void;
}

type SubTab = 'runner' | 'permissions' | 'bank' | 'history';
type RunnerStep = 'setup' | 'disc' | 'competency' | 'report';

export const AssessmentView: React.FC<AssessmentViewProps> = ({
  employees,
  assessments,
  competencyQuestions = COMPETENCY_QUESTIONS,
  discBlocks = DISC_BLOCKS,
  onSaveAssessment,
  onSaveQuestionBank,
  onToggleEmployeeRetake,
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

  // Question bank filter & editor state (Admin & HR)
  const [bankCategoryFilter, setBankCategoryFilter] = useState<'all' | CompetencyCategory>('all');
  const [bankStageFilter, setBankStageFilter] = useState<string>('all');
  const [showDiscBank, setShowDiscBank] = useState(false);
  const [bankBusy, setBankBusy] = useState(false);
  const [bankStatusMsg, setBankStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);
  const [confirmResetBank, setConfirmResetBank] = useState(false);

  // Competency Question Editor Modal state
  const [editingQuestion, setEditingQuestion] = useState<CompetencyQuestion | null>(null);
  const [isAddingQuestion, setIsAddingQuestion] = useState(false);
  const [qFormCategory, setQFormCategory] = useState<CompetencyCategory>('pemahaman_dasar');
  const [qFormStage, setQFormStage] =
    useState<CompetencyQuestion['targetStage']>('Semua Jenjang');
  const [qFormQuestion, setQFormQuestion] = useState('');
  const [qFormOptions, setQFormOptions] = useState<[string, string, string, string]>([
    '',
    '',
    '',
    '',
  ]);
  const [qFormCorrectIndex, setQFormCorrectIndex] = useState<number>(0);
  const [qFormHandbookRef, setQFormHandbookRef] = useState('Buku Pedoman Pemerintah');
  const [qFormExplanation, setQFormExplanation] = useState('');

  // DISC Block Editor Modal state
  const [editingDiscBlock, setEditingDiscBlock] = useState<DISCBlock | null>(null);
  const [isAddingDiscBlock, setIsAddingDiscBlock] = useState(false);
  const [dFormContext, setDFormContext] = useState('');
  const [dFormStatements, setDFormStatements] = useState<Record<DISCDimension, string>>({
    D: '',
    I: '',
    S: '',
    C: '',
  });

  // Employee retake permissions tab state
  const [permSearch, setPermSearch] = useState('');
  const [permFilter, setPermFilter] = useState<'all' | 'pending' | 'locked' | 'retake'>('all');
  const [busyRetakeEmpId, setBusyRetakeEmpId] = useState<string | null>(null);
  const [permStatusMsg, setPermStatusMsg] = useState<{
    type: 'success' | 'error';
    text: string;
  } | null>(null);

  const activeQuestions = useMemo(() => {
    if (quizScope === 'full') return competencyQuestions;
    const filtered = competencyQuestions.filter(
      (q) => q.targetStage === 'Onboarding / Intern' || q.targetStage === 'Semua Jenjang'
    );
    return (filtered.length > 0 ? filtered : competencyQuestions).slice(0, 12);
  }, [quizScope, competencyQuestions]);

  const completedDiscCount = discBlocks.filter(
    (b) => discAnswers[b.id]?.most && discAnswers[b.id]?.least
  ).length;

  const completedCompCount = activeQuestions.filter(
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

  const filteredBankQuestions = competencyQuestions.filter((q) => {
    if (bankCategoryFilter !== 'all' && q.category !== bankCategoryFilter) return false;
    if (bankStageFilter !== 'all' && q.targetStage !== bankStageFilter) return false;
    return true;
  });

  const employeeAssessmentStats = useMemo(() => {
    let pending = 0;
    let locked = 0;
    let retake = 0;
    for (const emp of employees) {
      const done =
        (emp.assessmentCompletedCount ??
          (emp.discResult || emp.fitAndProperStatus !== 'Belum Tes' ? 1 : 0)) >= 1;
      if (!done) {
        pending += 1;
      } else if (emp.assessmentRetakeAllowed) {
        retake += 1;
      } else {
        locked += 1;
      }
    }
    return { pending, locked, retake };
  }, [employees]);

  const filteredPermissionEmployees = useMemo(() => {
    const q = permSearch.trim().toLowerCase();
    return employees.filter((emp) => {
      const done =
        (emp.assessmentCompletedCount ??
          (emp.discResult || emp.fitAndProperStatus !== 'Belum Tes' ? 1 : 0)) >= 1;
      const isRetake = done && Boolean(emp.assessmentRetakeAllowed);
      const isLocked = done && !emp.assessmentRetakeAllowed;
      if (permFilter === 'pending' && done) return false;
      if (permFilter === 'locked' && !isLocked) return false;
      if (permFilter === 'retake' && !isRetake) return false;
      if (q && !emp.fullName.toLowerCase().includes(q) && !emp.nip.toLowerCase().includes(q)) {
        return false;
      }
      return true;
    });
  }, [employees, permSearch, permFilter]);

  const openAddQuestionModal = () => {
    setEditingQuestion(null);
    setIsAddingQuestion(true);
    setQFormCategory('pemahaman_dasar');
    setQFormStage('Semua Jenjang');
    setQFormQuestion('');
    setQFormOptions(['', '', '', '']);
    setQFormCorrectIndex(0);
    setQFormHandbookRef('Buku Pedoman Pemerintah');
    setQFormExplanation('');
    setBankStatusMsg(null);
  };

  const openEditQuestionModal = (q: CompetencyQuestion) => {
    setEditingQuestion(q);
    setIsAddingQuestion(false);
    setQFormCategory(q.category);
    setQFormStage(q.targetStage);
    setQFormQuestion(q.question);
    setQFormOptions([
      q.options[0] || '',
      q.options[1] || '',
      q.options[2] || '',
      q.options[3] || '',
    ]);
    setQFormCorrectIndex(q.correctIndex);
    setQFormHandbookRef(q.handbookRef);
    setQFormExplanation(q.explanation);
    setBankStatusMsg(null);
  };

  const handleSubmitQuestionEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveQuestionBank) return;
    const cleanQ = qFormQuestion.trim();
    const cleanOpts = qFormOptions.map((o) => o.trim());
    if (cleanQ.length < 5 || cleanOpts.some((o) => !o)) {
      setBankStatusMsg({
        type: 'error',
        text: 'Pertanyaan (min. 5 karakter) dan seluruh 4 pilihan jawaban A–D wajib diisi.',
      });
      return;
    }

    const nextItem: CompetencyQuestion = {
      id: editingQuestion ? editingQuestion.id : makeUniqueId('q'),
      category: qFormCategory,
      targetStage: qFormStage,
      question: cleanQ,
      options: cleanOpts,
      correctIndex: qFormCorrectIndex,
      handbookRef: qFormHandbookRef.trim() || 'Buku Pedoman Pemerintah',
      explanation:
        qFormExplanation.trim() || 'Sesuai standar evaluasi HR Pemerintah San Andreas.',
    };

    const nextList = editingQuestion
      ? competencyQuestions.map((item) => (item.id === editingQuestion.id ? nextItem : item))
      : [...competencyQuestions, nextItem];

    setBankBusy(true);
    setBankStatusMsg(null);
    try {
      await onSaveQuestionBank({
        competencyQuestions: nextList,
        discBlocks,
      });
      setEditingQuestion(null);
      setIsAddingQuestion(false);
      setBankStatusMsg({
        type: 'success',
        text: editingQuestion
          ? 'Soal kompetensi berhasil diperbarui di Google Sheet dan langsung aktif untuk seluruh karyawan.'
          : 'Soal kompetensi baru berhasil ditambahkan ke Google Sheet dan langsung aktif untuk seluruh karyawan.',
      });
    } catch (err) {
      setBankStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan perubahan soal kompetensi.',
      });
    } finally {
      setBankBusy(false);
    }
  };

  const handleDeleteCompetencyQuestion = async (questionId: string) => {
    if (!onSaveQuestionBank) return;
    if (competencyQuestions.length <= 1) {
      setBankStatusMsg({
        type: 'error',
        text: 'Minimal harus tersisa 1 soal kompetensi di bank soal.',
      });
      return;
    }
    setBankBusy(true);
    setBankStatusMsg(null);
    try {
      await onSaveQuestionBank({
        competencyQuestions: competencyQuestions.filter((q) => q.id !== questionId),
        discBlocks,
      });
      setBankStatusMsg({
        type: 'success',
        text: 'Soal kompetensi berhasil dihapus dari Google Sheet.',
      });
    } catch (err) {
      setBankStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus soal kompetensi.',
      });
    } finally {
      setBankBusy(false);
    }
  };

  const openAddDiscModal = () => {
    setEditingDiscBlock(null);
    setIsAddingDiscBlock(true);
    setDFormContext('');
    setDFormStatements({ D: '', I: '', S: '', C: '' });
    setBankStatusMsg(null);
  };

  const openEditDiscModal = (block: DISCBlock) => {
    setEditingDiscBlock(block);
    setIsAddingDiscBlock(false);
    setDFormContext(block.context);
    const map: Record<DISCDimension, string> = { D: '', I: '', S: '', C: '' };
    block.items.forEach((it) => {
      map[it.dimension] = it.statement;
    });
    setDFormStatements(map);
    setBankStatusMsg(null);
  };

  const handleSubmitDiscEditor = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onSaveQuestionBank) return;
    const cleanCtx = dFormContext.trim();
    const dims: DISCDimension[] = ['D', 'I', 'S', 'C'];
    if (cleanCtx.length < 3 || dims.some((d) => dFormStatements[d].trim().length < 3)) {
      setBankStatusMsg({
        type: 'error',
        text: 'Konteks situasi dan ke-4 pernyataan (D, I, S, C) wajib diisi.',
      });
      return;
    }

    const nextBlock: DISCBlock = {
      id: editingDiscBlock ? editingDiscBlock.id : makeUniqueId('disc'),
      context: cleanCtx,
      items: dims.map((d) => ({
        dimension: d,
        statement: dFormStatements[d].trim(),
      })),
    };

    const nextList = editingDiscBlock
      ? discBlocks.map((b) => (b.id === editingDiscBlock.id ? nextBlock : b))
      : [...discBlocks, nextBlock];

    setBankBusy(true);
    setBankStatusMsg(null);
    try {
      await onSaveQuestionBank({
        competencyQuestions,
        discBlocks: nextList,
      });
      setEditingDiscBlock(null);
      setIsAddingDiscBlock(false);
      setBankStatusMsg({
        type: 'success',
        text: editingDiscBlock
          ? 'Blok DISC berhasil diperbarui di Google Sheet.'
          : 'Blok DISC baru berhasil ditambahkan ke Google Sheet.',
      });
    } catch (err) {
      setBankStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menyimpan blok DISC.',
      });
    } finally {
      setBankBusy(false);
    }
  };

  const handleDeleteDiscBlock = async (blockId: string) => {
    if (!onSaveQuestionBank) return;
    if (discBlocks.length <= 1) {
      setBankStatusMsg({
        type: 'error',
        text: 'Minimal harus tersisa 1 blok DISC di instrumen asesmen.',
      });
      return;
    }
    setBankBusy(true);
    setBankStatusMsg(null);
    try {
      await onSaveQuestionBank({
        competencyQuestions,
        discBlocks: discBlocks.filter((b) => b.id !== blockId),
      });
      setBankStatusMsg({
        type: 'success',
        text: 'Blok DISC berhasil dihapus dari Google Sheet.',
      });
    } catch (err) {
      setBankStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal menghapus blok DISC.',
      });
    } finally {
      setBankBusy(false);
    }
  };

  const handleResetBankToDefaults = async () => {
    if (!onSaveQuestionBank) return;
    setBankBusy(true);
    setBankStatusMsg(null);
    try {
      await onSaveQuestionBank({ resetToDefault: true });
      setConfirmResetBank(false);
      setBankStatusMsg({
        type: 'success',
        text: 'Bank soal kompetensi dan blok DISC berhasil dikembalikan ke pertanyaan bawaan.',
      });
    } catch (err) {
      setBankStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal mereset bank soal.',
      });
    } finally {
      setBankBusy(false);
    }
  };

  const handleToggleRetakeClick = async (emp: EmployeeRecord, allowed: boolean) => {
    if (!onToggleEmployeeRetake) return;
    setBusyRetakeEmpId(emp.id);
    setPermStatusMsg(null);
    try {
      await onToggleEmployeeRetake(emp.id, allowed);
      setPermStatusMsg({
        type: 'success',
        text: allowed
          ? `Izin asesmen ulang dibuka untuk ${emp.fullName} (${emp.nip}). Pegawai kini dapat mengisi asesmen ulang 1 kali.`
          : `Izin asesmen ulang untuk ${emp.fullName} (${emp.nip}) telah dikunci kembali.`,
      });
    } catch (err) {
      setPermStatusMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Gagal memperbarui izin asesmen ulang.',
      });
    } finally {
      setBusyRetakeEmpId(null);
    }
  };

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
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] px-4 sm:px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubTab('runner')}
            className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'runner'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
            }`}
          >
            Pelaksanaan Asesmen
          </button>
          <button
            type="button"
            onClick={() => setSubTab('permissions')}
            className={`min-h-[44px] inline-flex items-center gap-2 px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'permissions'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
            }`}
          >
            <span>Status &amp; Izin Ulang</span>
            {employeeAssessmentStats.pending > 0 && (
              <span className="px-1.5 py-0.5 bg-[#d35400] text-white text-[10px] font-bold tabular-nums">
                {employeeAssessmentStats.pending} BELUM
              </span>
            )}
          </button>
          <button
            type="button"
            onClick={() => setSubTab('bank')}
            className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'bank'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
            }`}
          >
            Kelola &amp; Edit Soal ({competencyQuestions.length + discBlocks.length})
          </button>
          <button
            type="button"
            onClick={() => setSubTab('history')}
            className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border transition-colors cursor-pointer ${
              subTab === 'history'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
            }`}
          >
            Riwayat ({assessments.length})
          </button>
        </div>

        {subTab === 'runner' && step !== 'setup' && (
          <button
            type="button"
            onClick={handleResetRunner}
            className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] dark:hover:bg-[#ea6c1f] hover:text-[#F8F7F4] dark:hover:text-white transition-colors cursor-pointer"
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
          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] px-4 sm:px-5 py-4 grid grid-cols-2 md:grid-cols-4 gap-3 text-xs">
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
                      ? 'border-[#111113] dark:border-[#ea6c1f] bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                      : 'border-[#111113]/30 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113]/70 dark:text-[#F3F1EC]/70'
                  }`}
                >
                  <span
                    className={`font-mono font-bold tabular-nums ${
                      active ? 'text-[#d35400] dark:text-amber-200' : 'text-[#111113]/50 dark:text-[#F3F1EC]/50'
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
            <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-6 max-w-3xl">
              <div className="v1-label">Tahap 01 · Persiapan Asesmen</div>
              <h2 className="text-xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1">
                Pengaturan Sesi Asesmen Karyawan Baru / Fit &amp; Proper Test
              </h2>
              <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-1.5 leading-relaxed">
                Asesmen ini menggabungkan 16 blok pemetaan kepribadian &amp; gaya komunikasi DISC (Most/Least) dengan soal kompetensi operasional Pemerintah San Andreas untuk menentukan rekomendasi penempatan divisi.
              </p>

              <div className="mt-6 space-y-5">
                <div>
                  <label className="block v1-label mb-2">Target Peserta Asesmen</label>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <button
                      type="button"
                      onClick={() => setCandidateMode('new')}
                      className={`min-h-[44px] p-3.5 border text-left transition-colors cursor-pointer ${
                        candidateMode === 'new'
                          ? 'border-2 border-[#111113] dark:border-[#ea6c1f] bg-[#F8F7F4] dark:bg-[#1E2530] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000]'
                          : 'border-[#111113]/30 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] hover:border-[#111113] dark:hover:border-[#F3F1EC]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC]">
                        <UserPlus className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
                        Daftarkan Karyawan Baru (Intern)
                      </div>
                      <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                        Otomatis membuat profil Intern baru beserta hasil DISC &amp; pemetaan divisi.
                      </p>
                    </button>

                    <button
                      type="button"
                      disabled={employees.length === 0}
                      onClick={() => setCandidateMode('existing')}
                      className={`min-h-[44px] p-3.5 border text-left transition-colors cursor-pointer disabled:opacity-50 ${
                        candidateMode === 'existing'
                          ? 'border-2 border-[#111113] dark:border-[#ea6c1f] bg-[#F8F7F4] dark:bg-[#1E2530] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000]'
                          : 'border-[#111113]/30 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] hover:border-[#111113] dark:hover:border-[#F3F1EC]/60'
                      }`}
                    >
                      <div className="flex items-center gap-2 font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC]">
                        <ClipboardList className="w-4 h-4 text-[#d35400] dark:text-[#fb923c]" />
                        Pilih Pegawai Terdaftar ({employees.length})
                      </div>
                      <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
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
                      className="w-full min-h-[44px] px-3 py-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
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
                          className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                        />
                      </div>
                      <div>
                        <label className="block v1-label mb-1.5">Citizen ID / NIP</label>
                        <input
                          type="text"
                          value={newNip}
                          onChange={(e) => setNewNip(e.target.value.toUpperCase())}
                          placeholder="Contoh: ETVWV64O"
                          className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-sm font-mono text-[#111113] dark:text-[#F3F1EC]"
                        />
                        {!isNewNipValid && (
                          <p className="font-mono text-[10px] text-[#b91c1c] dark:text-red-400 mt-1">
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
                          className="w-full min-h-[44px] px-3 py-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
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
                      className={`min-h-[44px] p-3.5 border text-left cursor-pointer ${
                        quizScope === 'onboarding'
                          ? 'border-2 border-[#111113] dark:border-[#ea6c1f] bg-[#F8F7F4] dark:bg-[#1E2530] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000]'
                          : 'border-[#111113]/30 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] hover:border-[#111113] dark:hover:border-[#F3F1EC]/60'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC]">
                        Paket Onboarding Intern (12 Soal)
                      </div>
                      <div className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                        Fokus pemahaman dasar gov, SOP ID Card/Ganti Foto, radio, kode etik, &amp; 7 divisi.
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => setQuizScope('full')}
                      className={`min-h-[44px] p-3.5 border text-left cursor-pointer ${
                        quizScope === 'full'
                          ? 'border-2 border-[#111113] dark:border-[#ea6c1f] bg-[#F8F7F4] dark:bg-[#1E2530] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000]'
                          : 'border-[#111113]/30 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] hover:border-[#111113] dark:hover:border-[#F3F1EC]/60'
                      }`}
                    >
                      <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC]">
                        Paket Lengkap Fit &amp; Proper Test ({competencyQuestions.length} Soal)
                      </div>
                      <div className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                        Mencakup seluruh soal jenjang lanjutan, syarat Proker, pemutihan Pasal 4, &amp; Brankas.
                      </div>
                    </button>
                  </div>
                </div>

                <div className="pt-4 border-t-2 border-[#111113] dark:border-[#3B4659] flex justify-end">
                  <button
                    type="button"
                    disabled={!canStartRunner}
                    onClick={() => setStep('disc')}
                    className="w-full sm:w-auto min-h-[46px] inline-flex items-center justify-center gap-2 px-5 py-3 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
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
              <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="v1-label">Bagian A · Asesmen Kepribadian</div>
                  <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                    Profil Kepribadian &amp; Gaya Komunikasi DISC — {candidateDisplayName}
                  </h2>
                  <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-1">
                    Pada setiap blok situasi kerja, pilih satu pernyataan yang{' '}
                    <strong className="text-[#111113] dark:text-[#F3F1EC]">Paling Menggambarkan (M)</strong> dan satu
                    pernyataan yang{' '}
                    <strong className="text-[#d35400] dark:text-[#fb923c]">Paling Tidak Menggambarkan (L)</strong> diri Anda.
                  </p>
                </div>
                <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] px-3.5 py-2">
                  <span className="font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                    {completedDiscCount}/{discBlocks.length} BLOK
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
                {discBlocks.map((block, bIdx) => {
                  const ans = discAnswers[block.id] ?? {};
                  const isComplete = Boolean(ans.most && ans.least);
                  return (
                    <div
                      key={block.id}
                      className={`bg-white dark:bg-[#161B22] border-2 p-4 space-y-3 ${
                        isComplete
                          ? 'border-[#111113] dark:border-[#ea6c1f] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000]'
                          : 'border-[#111113]/40 dark:border-[#3B4659]'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-3">
                        <div className="text-xs font-semibold text-[#111113] dark:text-[#F3F1EC] leading-snug">
                          <span className="font-mono font-bold text-[#d35400] dark:text-[#fb923c] mr-2 tabular-nums">
                            {String(bIdx + 1).padStart(2, '0')}
                          </span>
                          {block.context}
                        </div>
                        {isComplete && <Check className="w-4 h-4 text-[#15803d] dark:text-emerald-400 shrink-0" />}
                      </div>

                      <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] border border-[#111113] dark:border-[#3B4659]">
                        {block.items.map((item) => {
                          const isMost = ans.most === item.dimension;
                          const isLeast = ans.least === item.dimension;
                          return (
                            <div
                              key={item.dimension}
                              className="px-3 py-2.5 flex items-center justify-between gap-3 text-xs bg-white dark:bg-[#161B22] hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]"
                            >
                              <span className="text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-snug flex-1">
                                {item.statement}
                              </span>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() =>
                                    handleSelectMostLeast(block.id, 'most', item.dimension)
                                  }
                                  title="Paling Menggambarkan (Most)"
                                  className={`w-10 h-10 sm:w-8 sm:h-8 font-mono text-xs sm:text-[11px] font-bold border transition-colors cursor-pointer ${
                                    isMost
                                      ? 'bg-[#111113] dark:bg-[#F3F1EC] text-[#F8F7F4] dark:text-[#0D1117] border-[#111113] dark:border-[#F3F1EC]'
                                      : 'bg-white dark:bg-[#0D1117] text-[#111113]/70 dark:text-[#F3F1EC]/70 border-[#111113]/40 dark:border-[#3B4659] hover:border-[#111113] dark:hover:border-[#F3F1EC]'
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
                                  className={`w-10 h-10 sm:w-8 sm:h-8 font-mono text-xs sm:text-[11px] font-bold border transition-colors cursor-pointer ${
                                    isLeast
                                      ? 'bg-[#d35400] dark:bg-[#ea6c1f] text-white border-[#d35400] dark:border-[#ea6c1f]'
                                      : 'bg-white dark:bg-[#0D1117] text-[#111113]/70 dark:text-[#F3F1EC]/70 border-[#111113]/40 dark:border-[#3B4659] hover:border-[#111113] dark:hover:border-[#F3F1EC]'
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

              <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep('setup')}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali
                </button>
                <button
                  type="button"
                  disabled={completedDiscCount < discBlocks.length}
                  onClick={() => setStep('competency')}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
                >
                  Lanjut ke Uji Buku Pedoman ({activeQuestions.length} Soal)
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          )}

          {step === 'competency' && (
            <div className="space-y-5">
              <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <div className="v1-label">Bagian B · Uji Buku Pedoman</div>
                  <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                    Uji Kompetensi Karyawan Baru &amp; Fit &amp; Proper Test
                  </h2>
                  <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-1">
                    Soal disusun langsung dari Buku Pedoman Pemerintah San Andreas (Struktur Jabatan, SOP Pelayanan, Kode Etik, dan Mandat Divisi).
                  </p>
                </div>
                <div className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] px-3.5 py-2">
                  <span className="font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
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
                      className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-4 sm:p-5 space-y-3"
                    >
                      <div className="flex flex-wrap items-baseline justify-between gap-3">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                          Soal {String(idx + 1).padStart(2, '0')} · {CATEGORY_LABELS[q.category]}
                        </span>
                        <span className="font-mono text-[10px] uppercase tracking-wider text-[#111113]/55 dark:text-[#F3F1EC]/55">
                          {q.targetStage}
                        </span>
                      </div>
                      <p className="text-sm font-semibold text-[#111113] dark:text-[#F3F1EC] leading-relaxed">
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
                              className={`min-h-[44px] px-3.5 py-2.5 border text-left text-xs transition-colors flex items-start gap-2.5 cursor-pointer ${
                                isSelected
                                  ? 'border-[#111113] dark:border-[#ea6c1f] bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                                  : 'border-[#111113]/35 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC] hover:border-[#111113] dark:hover:border-[#F3F1EC]/60'
                              }`}
                            >
                              <span
                                className={`font-mono font-bold shrink-0 ${
                                  isSelected ? 'text-[#d35400] dark:text-amber-200' : 'text-[#111113] dark:text-[#F3F1EC]'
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

              <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-4 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                <button
                  type="button"
                  onClick={() => setStep('disc')}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117] cursor-pointer"
                >
                  <ArrowLeft className="w-3.5 h-3.5" />
                  Kembali ke DISC
                </button>
                <button
                  type="button"
                  disabled={completedCompCount < activeQuestions.length}
                  onClick={() => setStep('report')}
                  className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-40 cursor-pointer"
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
                <div className="bg-[#fef2f2] dark:bg-red-950/50 border-2 border-[#b91c1c] dark:border-red-700 px-5 py-3.5 text-xs text-[#b91c1c] dark:text-red-300">
                  <strong>Penyimpanan gagal:</strong> {saveError}
                </div>
              )}

              {savedSuccessMsg && (
                <div className="bg-[#f0fdf4] dark:bg-emerald-950/50 border-2 border-[#15803d] dark:border-emerald-700 px-5 py-3.5 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-2.5 text-xs font-semibold text-[#15803d] dark:text-emerald-300">
                    <CheckCircle2 className="w-4 h-4 text-[#15803d] dark:text-emerald-400 shrink-0" />
                    {savedSuccessMsg}
                  </div>
                  {candidateMode === 'existing' && (
                    <button
                      type="button"
                      onClick={() => onNavigateToCareer(effectiveSelectedEmployeeId)}
                      className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#15803d] dark:text-emerald-300 underline cursor-pointer py-1"
                    >
                      Buka Detail Jenjang Karir →
                    </button>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 xl:grid-cols-12 gap-6">
                {/* DISC Personality & Communication Report */}
                <section className="xl:col-span-6 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] divide-y-2 divide-[#111113] dark:divide-[#3B4659]">
                  <div className="p-4 sm:p-5 flex items-start justify-between gap-4">
                    <div>
                      <div className="v1-label">
                        Profil Kepribadian &amp; Gaya Komunikasi · {candidateDisplayName}
                      </div>
                      <h3 className="text-xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1">
                        {computedDISC.archetypeTitle}
                      </h3>
                      <p className="text-xs text-[#111113]/75 dark:text-[#F3F1EC]/75 mt-1.5 leading-relaxed">
                        {computedDISC.summary}
                      </p>
                    </div>
                    <div className="border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] px-3.5 py-2 text-center shrink-0">
                      <div className="font-mono text-[10px] uppercase tracking-wider text-[#111113]/65 dark:text-[#F3F1EC]/65">
                        Kode DISC
                      </div>
                      <div className="font-display text-2xl font-bold text-[#d35400] dark:text-[#fb923c]">
                        {computedDISC.profileCode}
                      </div>
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-5">
                    <DISCProfileBars
                      scores={computedDISC.scores}
                      adaptedScores={computedDISC.adaptedScores}
                      naturalScores={computedDISC.naturalScores}
                    />
                    <div className="pt-3 border-t border-[#111113]/20 dark:border-[#3B4659]">
                      <DISCSvgLineGraph
                        adapted={computedDISC.adaptedScores}
                        natural={computedDISC.naturalScores}
                      />
                    </div>
                  </div>

                  <div className="p-4 sm:p-5 space-y-4 text-xs">
                    <div>
                      <div className="v1-label">Gaya Komunikasi Utama</div>
                      <p className="text-[#111113]/80 dark:text-[#F3F1EC]/80 mt-1 leading-relaxed">
                        {computedDISC.communicationStyle}
                      </p>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                      <div>
                        <div className="v1-label">Lingkungan Kerja Ideal</div>
                        <p className="text-[#111113]/80 dark:text-[#F3F1EC]/80 mt-1 leading-relaxed">
                          {computedDISC.idealEnvironment}
                        </p>
                      </div>
                      <div>
                        <div className="v1-label">Respon Di Bawah Tekanan</div>
                        <p className="text-[#111113]/80 dark:text-[#F3F1EC]/80 mt-1 leading-relaxed">
                          {computedDISC.stressBehavior}
                        </p>
                      </div>
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-3 border-t border-[#111113]/20 dark:border-[#3B4659]">
                      <div>
                        <div className="v1-label mb-1.5">Kekuatan Utama</div>
                        <ul className="space-y-1 text-[#111113]/80 dark:text-[#F3F1EC]/80 list-disc pl-4">
                          {computedDISC.strengths.map((s, idx) => (
                            <li key={idx}>{s}</li>
                          ))}
                        </ul>
                      </div>
                      <div>
                        <div className="v1-label mb-1.5">Rekomendasi Supervisi HR</div>
                        <ul className="space-y-1 text-[#111113]/80 dark:text-[#F3F1EC]/80 list-disc pl-4">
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
                  <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
                    <div className="flex items-baseline justify-between gap-3">
                      <div>
                        <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                          Hasil Uji Kompetensi Buku Pedoman
                        </h3>
                        <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                          Ambang kelulusan Fit &amp; Proper Test dasar: &ge; 70/100
                        </p>
                      </div>
                      <div className="text-right font-mono tabular-nums shrink-0">
                        <span
                          className={`font-display text-3xl font-bold ${
                            computedCompetency.overall >= 70
                              ? 'text-[#15803d] dark:text-emerald-400'
                              : 'text-[#d35400] dark:text-[#fb923c]'
                          }`}
                        >
                          {computedCompetency.overall}
                        </span>
                        <span className="text-xs text-[#111113]/50 dark:text-[#F3F1EC]/50">/100</span>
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
                          className="border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-3"
                        >
                          <div className="v1-label">{CATEGORY_LABELS[cat]}</div>
                          <div className="font-display text-2xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1 tabular-nums">
                            {computedCompetency[cat]}%
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
                    <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659]">
                      <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                        Pemetaan Penempatan Divisi Terbaik (DISC 60% + Kompetensi 40%)
                      </h3>
                      <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                        Pilih divisi penempatan akhir sebelum menyimpan hasil asesmen ke profil pegawai.
                      </p>
                    </div>

                    <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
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
                              isChosen
                                ? 'bg-[#F8F7F4] dark:bg-[#1E2530]'
                                : 'hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60'
                            }`}
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="space-y-1">
                                <div className="flex items-center gap-2">
                                  <span className="font-mono text-xs font-bold text-[#d35400] dark:text-[#fb923c]">
                                    #{idx + 1}
                                  </span>
                                  <span className="text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
                                    {match.department.name}
                                  </span>
                                </div>
                                <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 leading-relaxed">
                                  {match.matchReasons[0]} {match.matchReasons[1]}
                                </p>
                              </div>
                              <div className="text-right shrink-0 font-mono tabular-nums">
                                <div className="font-display text-2xl font-bold text-[#111113] dark:text-[#F3F1EC]">
                                  {match.overallFit}%
                                </div>
                                <div className="text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                                  DISC {match.discFit}% · Komp {match.competencyFit}%
                                </div>
                              </div>
                            </div>
                            <div className="mt-2.5 flex items-center justify-between text-xs">
                              <span className="text-[#111113]/65 dark:text-[#F3F1EC]/65">{match.developmentGap}</span>
                              <span
                                className={`font-mono text-[11px] font-bold uppercase tracking-wider shrink-0 ml-3 ${
                                  isChosen
                                    ? 'text-[#d35400] dark:text-[#fb923c]'
                                    : 'text-[#111113]/45 dark:text-[#F3F1EC]/45'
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
                            leaveActiveDeptEmpty
                              ? 'bg-[#F8F7F4] dark:bg-[#1E2530]'
                              : 'hover:bg-[#F8F7F4]/60 dark:hover:bg-[#1E2530]/60'
                          }`}
                        >
                          <div>
                            <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                              Biarkan Divisi Aktif Kosong (Belum Ditentukan)
                            </div>
                            <div className="text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                              Pegawai tetap didaftarkan dan hasil rekomendasi DISC disimpan, divisi aktif dapat diisi nanti.
                            </div>
                          </div>
                          <span
                            className={`font-mono text-[11px] font-bold uppercase tracking-wider shrink-0 ${
                              leaveActiveDeptEmpty
                                ? 'text-[#d35400] dark:text-[#fb923c]'
                                : 'text-[#111113]/45 dark:text-[#F3F1EC]/45'
                            }`}
                          >
                            {leaveActiveDeptEmpty ? '✓ Divisi Dikosongkan' : 'Kosongkan Divisi'}
                          </span>
                        </div>
                      )}
                    </div>

                    <div className="p-4 bg-[#F8F7F4] dark:bg-[#1E2530] border-t-2 border-[#111113] dark:border-[#3B4659] space-y-3">
                      {saveError && (
                        <div className="p-3 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs text-[#b91c1c] dark:text-red-300">
                          <strong>Penyimpanan gagal:</strong> {saveError}
                        </div>
                      )}
                      <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-3">
                        <button
                          type="button"
                          onClick={() => setStep('competency')}
                          className="w-full sm:w-auto min-h-[44px] px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] dark:hover:bg-[#ea6c1f] hover:text-[#F8F7F4] dark:hover:text-white transition-colors cursor-pointer"
                        >
                          Tinjau Jawaban
                        </button>
                        <button
                          type="button"
                          disabled={saving || Boolean(savedSuccessMsg)}
                          onClick={handlePersistResult}
                          className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors disabled:opacity-50 cursor-pointer"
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

      {/* SUBTAB: STATUS & RETAKE PERMISSIONS FOR ALL EMPLOYEES */}
      {subTab === 'permissions' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="bg-white dark:bg-[#161B22] border-2 border-[#d35400] dark:border-amber-600 shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
              <div className="v1-label text-[#d35400] dark:text-[#fb923c]">
                Belum Mengisi (Wajib)
              </div>
              <div className="font-display text-3xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1 tabular-nums">
                {employeeAssessmentStats.pending}
              </div>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                Akan menerima notifikasi wajib saat login / verifikasi ID.
              </p>
            </div>
            <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
              <div className="v1-label text-[#15803d] dark:text-emerald-400">
                Selesai 1x (Terkunci)
              </div>
              <div className="font-display text-3xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1 tabular-nums">
                {employeeAssessmentStats.locked}
              </div>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                Tidak bisa mengisi ulang sebelum HR membuka izin.
              </p>
            </div>
            <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
              <div className="v1-label">Izin Asesmen Ulang Aktif</div>
              <div className="font-display text-3xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-1 tabular-nums">
                {employeeAssessmentStats.retake}
              </div>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                Dapat mengisi ulang 1 kali lalu terkunci otomatis kembali.
              </p>
            </div>
          </div>

          {permStatusMsg && (
            <div
              className={`p-3.5 border-2 text-xs font-mono flex items-center justify-between gap-2 ${
                permStatusMsg.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
              }`}
            >
              <span>{permStatusMsg.text}</span>
              <button
                type="button"
                onClick={() => setPermStatusMsg(null)}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
            <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Kontrol Kewajiban &amp; Izin Asesmen Ulang Pegawai
                </h2>
                <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                  Pantau karyawan yang belum mengisi asesmen wajib dan berikan izin asesmen ulang secara terkontrol.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-[#111113]/50 dark:text-[#F3F1EC]/50" />
                  <input
                    type="text"
                    value={permSearch}
                    onChange={(e) => setPermSearch(e.target.value)}
                    placeholder="Cari nama / NIP..."
                    className="min-h-[40px] pl-8 pr-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>
                <select
                  value={permFilter}
                  onChange={(e) =>
                    setPermFilter(e.target.value as 'all' | 'pending' | 'locked' | 'retake')
                  }
                  className="min-h-[40px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="all">Semua Pegawai ({employees.length})</option>
                  <option value="pending">Belum Mengisi ({employeeAssessmentStats.pending})</option>
                  <option value="locked">Terkunci 1x ({employeeAssessmentStats.locked})</option>
                  <option value="retake">Izin Ulang Aktif ({employeeAssessmentStats.retake})</option>
                </select>
              </div>
            </div>

            {filteredPermissionEmployees.length === 0 ? (
              <div className="p-8 text-center text-xs font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65">
                Tidak ada pegawai yang sesuai filter saat ini.
              </div>
            ) : (
              <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {filteredPermissionEmployees.map((emp) => {
                  const completedCount =
                    emp.assessmentCompletedCount ??
                    (emp.discResult || emp.fitAndProperStatus !== 'Belum Tes' ? 1 : 0);
                  const retakeAllowed = Boolean(emp.assessmentRetakeAllowed);
                  const isBusy = busyRetakeEmpId === emp.id;
                  const rank = RANK_MAP[emp.rankId];
                  const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
                  return (
                    <div
                      key={emp.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs hover:bg-[#F8F7F4]/60 dark:hover:bg-[#1E2530]/60"
                    >
                      <div className="min-w-0 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC]">
                            {emp.fullName}
                          </span>
                          <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                            ({emp.nip})
                          </span>
                          {completedCount === 0 ? (
                            <span className="px-2 py-0.5 bg-[#fff7ed] dark:bg-amber-950/60 border border-[#d35400] text-[#d35400] dark:text-[#fb923c] font-mono text-[10px] font-bold uppercase">
                              WAJIB ISI · BELUM
                            </span>
                          ) : retakeAllowed ? (
                            <span className="px-2 py-0.5 bg-emerald-50 dark:bg-emerald-950/60 border border-[#15803d] text-[#15803d] dark:text-emerald-300 font-mono text-[10px] font-bold uppercase">
                              IZIN ULANG AKTIF ({completedCount}x)
                            </span>
                          ) : (
                            <span className="px-2 py-0.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/40 dark:border-[#3B4659] text-[#111113]/80 dark:text-[#F3F1EC]/80 font-mono text-[10px] font-bold uppercase">
                              TERKUNCI · SELESAI {completedCount}x
                            </span>
                          )}
                        </div>
                        <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                          {rank?.title ?? emp.rankId} · {dept ? dept.shortName : 'Tanpa Divisi'}
                          {emp.discResult
                            ? ` · DISC ${emp.discResult.profileCode} · Skor ${emp.competencyScores?.overall ?? 0}/100`
                            : ' · Belum ada hasil asesmen'}
                        </div>
                      </div>

                      <div className="flex items-center gap-2 shrink-0">
                        {completedCount === 0 ? (
                          <span className="px-3 py-2 border border-[#d35400]/40 bg-[#fff7ed] dark:bg-amber-950/30 font-mono text-[11px] font-bold text-[#d35400] dark:text-[#fb923c]">
                            Menunggu Pengisian Mandiri
                          </span>
                        ) : retakeAllowed ? (
                          <button
                            type="button"
                            disabled={isBusy || !onToggleEmployeeRetake}
                            onClick={() => handleToggleRetakeClick(emp, false)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 font-mono text-[11px] font-bold uppercase hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Lock className="w-3.5 h-3.5" />
                            {isBusy ? 'Menyimpan...' : 'Kunci Kembali'}
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={isBusy || !onToggleEmployeeRetake}
                            onClick={() => handleToggleRetakeClick(emp, true)}
                            className="min-h-[40px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-mono text-[11px] font-bold uppercase hover:bg-[#15803d] transition-colors cursor-pointer disabled:opacity-50"
                          >
                            <Unlock className="w-3.5 h-3.5" />
                            {isBusy ? 'Membuka Izin...' : 'Izinkan Asesmen Ulang'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: QUESTION BANK (EDITABLE BY ADMIN & HR) */}
      {subTab === 'bank' && (
        <div className="space-y-5">
          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                Kelola &amp; Edit Bank Soal Asesmen (Admin &amp; HR)
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                Tambah, ubah, atau hapus pertanyaan kompetensi dan blok DISC. Semua perubahan tersimpan ke Google Sheet dan langsung tampil pada asesmen mandiri seluruh karyawan.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setShowDiscBank(false)}
                className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                  !showDiscBank
                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                    : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
                }`}
              >
                Soal Kompetensi ({competencyQuestions.length})
              </button>
              <button
                type="button"
                onClick={() => setShowDiscBank(true)}
                className={`min-h-[44px] px-3.5 py-2 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                  showDiscBank
                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                    : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
                }`}
              >
                Blok DISC ({discBlocks.length})
              </button>
              {onSaveQuestionBank && (
                <>
                  <button
                    type="button"
                    disabled={bankBusy}
                    onClick={() => (showDiscBank ? openAddDiscModal() : openAddQuestionModal())}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#15803d] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer disabled:opacity-50"
                  >
                    <Plus className="w-4 h-4" />
                    {showDiscBank ? 'Tambah Blok DISC' : 'Tambah Soal Baru'}
                  </button>
                  {!confirmResetBank ? (
                    <button
                      type="button"
                      disabled={bankBusy}
                      onClick={() => setConfirmResetBank(true)}
                      className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:border-[#b91c1c] hover:text-[#b91c1c] cursor-pointer disabled:opacity-50"
                    >
                      <RotateCcw className="w-3.5 h-3.5" />
                      Reset Bawaan
                    </button>
                  ) : (
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={bankBusy}
                        onClick={handleResetBankToDefaults}
                        className="min-h-[44px] px-3 py-2 bg-[#b91c1c] text-white font-mono text-[11px] font-bold uppercase cursor-pointer disabled:opacity-50"
                      >
                        Ya, Reset Semua
                      </button>
                      <button
                        type="button"
                        disabled={bankBusy}
                        onClick={() => setConfirmResetBank(false)}
                        className="min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                      >
                        Batal
                      </button>
                    </div>
                  )}
                </>
              )}
            </div>
          </div>

          {bankStatusMsg && (
            <div
              className={`p-3.5 border-2 text-xs font-mono flex items-center justify-between gap-2 ${
                bankStatusMsg.type === 'success'
                  ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
                  : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
              }`}
            >
              <span>{bankStatusMsg.text}</span>
              <button
                type="button"
                onClick={() => setBankStatusMsg(null)}
                className="font-bold underline cursor-pointer shrink-0"
              >
                Tutup
              </button>
            </div>
          )}

          {!showDiscBank ? (
            <>
              <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] px-4 sm:px-5 py-3.5 flex flex-col sm:flex-row sm:flex-wrap sm:items-center gap-4">
                <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
                  <span className="v1-label">Kategori:</span>
                  <select
                    value={bankCategoryFilter}
                    onChange={(e) =>
                      setBankCategoryFilter(e.target.value as 'all' | CompetencyCategory)
                    }
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                  >
                    <option value="all">Semua Pilar (4 Kategori)</option>
                    {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="flex flex-col sm:flex-row sm:items-center gap-2 text-xs">
                  <span className="v1-label">Jenjang Target:</span>
                  <select
                    value={bankStageFilter}
                    onChange={(e) => setBankStageFilter(e.target.value)}
                    className="min-h-[44px] sm:min-h-[38px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                  >
                    <option value="all">Semua Jenjang</option>
                    <option value="Onboarding / Intern">Onboarding / Intern</option>
                    <option value="Staff Office → Senior Staff">Staff Office → Senior Staff</option>
                    <option value="Semua Jenjang">Semua Jenjang</option>
                  </select>
                </div>
              </div>

              <div className="divide-y-2 divide-[#111113] dark:divide-[#3B4659] bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659]">
                {filteredBankQuestions.map((q, idx) => (
                  <div key={q.id} className="p-4 sm:p-5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]/65 dark:text-[#F3F1EC]/65">
                        <span className="text-[#d35400] dark:text-[#fb923c] mr-2">
                          #{String(idx + 1).padStart(2, '0')}
                        </span>
                        {CATEGORY_LABELS[q.category]} · {q.targetStage}
                      </span>
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 inline-flex items-center gap-1">
                          <BookOpen className="w-3.5 h-3.5" />
                          {q.handbookRef}
                        </span>
                        {onSaveQuestionBank && (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              disabled={bankBusy}
                              onClick={() => openEditQuestionModal(q)}
                              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] cursor-pointer disabled:opacity-50"
                            >
                              <Edit3 className="w-3 h-3" />
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={bankBusy || competencyQuestions.length <= 1}
                              onClick={() => handleDeleteCompetencyQuestion(q.id)}
                              className="min-h-[36px] inline-flex items-center gap-1 px-2.5 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white cursor-pointer disabled:opacity-40"
                            >
                              <Trash2 className="w-3 h-3" />
                              Hapus
                            </button>
                          </div>
                        )}
                      </div>
                    </div>

                    <p className="text-sm font-semibold text-[#111113] dark:text-[#F3F1EC]">{q.question}</p>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
                      {q.options.map((opt, optIdx) => {
                        const isAnswer = optIdx === q.correctIndex;
                        return (
                          <div
                            key={optIdx}
                            className={`px-3 py-2 border flex items-start gap-2 ${
                              isAnswer
                                ? 'border-[#15803d] dark:border-emerald-700 bg-[#f0fdf4] dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300 font-semibold'
                                : 'border-[#111113]/25 dark:border-[#3B4659] text-[#111113]/75 dark:text-[#F3F1EC]/75'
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

                    <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] px-3.5 py-2.5">
                      <strong className="text-[#111113] dark:text-[#F3F1EC] font-mono uppercase text-[11px]">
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
              {discBlocks.map((block, idx) => (
                <div
                  key={block.id}
                  className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-4 space-y-2.5"
                >
                  <div className="flex items-start justify-between gap-2 text-xs">
                    <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">
                      <span className="font-mono font-bold text-[#d35400] dark:text-[#fb923c] mr-2">
                        BLOK {String(idx + 1).padStart(2, '0')}
                      </span>
                      {block.context}
                    </div>
                    {onSaveQuestionBank && (
                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={bankBusy}
                          onClick={() => openEditDiscModal(block)}
                          className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer"
                        >
                          <Edit3 className="w-3 h-3" />
                          Edit
                        </button>
                        <button
                          type="button"
                          disabled={bankBusy || discBlocks.length <= 1}
                          onClick={() => handleDeleteDiscBlock(block.id)}
                          className="min-h-[32px] inline-flex items-center gap-1 px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white cursor-pointer disabled:opacity-40"
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] border border-[#111113] dark:border-[#3B4659] text-xs">
                    {block.items.map((it) => (
                      <div key={it.dimension} className="px-3 py-2 flex items-start gap-2.5">
                        <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC] w-7 shrink-0">
                          [{it.dimension}]
                        </span>
                        <span className="text-[#111113]/80 dark:text-[#F3F1EC]/80">{it.statement}</span>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* MODAL: ADD / EDIT COMPETENCY QUESTION */}
          {(isAddingQuestion || editingQuestion) && (
            <div className="fixed inset-0 z-50 bg-[#111113]/75 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3.5 sm:p-6">
              <form
                onSubmit={handleSubmitQuestionEditor}
                className="w-full max-w-2xl my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
                  <div>
                    <div className="v1-label">Editor Bank Soal Kompetensi</div>
                    <h3 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                      {editingQuestion ? 'Edit Pertanyaan Asesmen' : 'Tambah Pertanyaan Asesmen Baru'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={bankBusy}
                    onClick={() => {
                      setIsAddingQuestion(false);
                      setEditingQuestion(null);
                    }}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="v1-label block mb-1">Kategori Kompetensi</label>
                    <select
                      value={qFormCategory}
                      onChange={(e) => setQFormCategory(e.target.value as CompetencyCategory)}
                      className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                    >
                      {Object.entries(CATEGORY_LABELS).map(([k, label]) => (
                        <option key={k} value={k}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label className="v1-label block mb-1">Jenjang Target</label>
                    <select
                      value={qFormStage}
                      onChange={(e) =>
                        setQFormStage(e.target.value as CompetencyQuestion['targetStage'])
                      }
                      className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                    >
                      <option value="Semua Jenjang">Semua Jenjang</option>
                      <option value="Onboarding / Intern">Onboarding / Intern</option>
                      <option value="Staff Office → Senior Staff">Staff Office → Senior Staff</option>
                    </select>
                  </div>
                </div>

                <div>
                  <label className="v1-label block mb-1">Teks Pertanyaan</label>
                  <textarea
                    rows={3}
                    value={qFormQuestion}
                    onChange={(e) => setQFormQuestion(e.target.value)}
                    placeholder="Tuliskan pertanyaan asesmen untuk karyawan..."
                    required
                    className="w-full p-3 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>

                <div className="space-y-2.5">
                  <div className="v1-label">Pilihan Jawaban (A–D) &amp; Kunci Benar</div>
                  {[0, 1, 2, 3].map((optIdx) => (
                    <div key={optIdx} className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setQFormCorrectIndex(optIdx)}
                        title="Jadikan Kunci Jawaban Benar"
                        className={`min-h-[42px] w-11 shrink-0 font-mono text-xs font-bold border cursor-pointer ${
                          qFormCorrectIndex === optIdx
                            ? 'bg-[#15803d] text-white border-[#15803d]'
                            : 'bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659]'
                        }`}
                      >
                        {String.fromCharCode(65 + optIdx)}
                        {qFormCorrectIndex === optIdx ? ' ✓' : ''}
                      </button>
                      <input
                        type="text"
                        value={qFormOptions[optIdx]}
                        onChange={(e) => {
                          const next: [string, string, string, string] = [...qFormOptions];
                          next[optIdx] = e.target.value;
                          setQFormOptions(next);
                        }}
                        placeholder={`Teks pilihan ${String.fromCharCode(65 + optIdx)}`}
                        required
                        className="flex-1 min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                      />
                    </div>
                  ))}
                  <p className="text-[11px] font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65">
                    Klik huruf A/B/C/D di sebelah kiri untuk memilih kunci jawaban yang benar (berwarna hijau).
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="v1-label block mb-1">Referensi Pedoman / SOP</label>
                    <input
                      type="text"
                      value={qFormHandbookRef}
                      onChange={(e) => setQFormHandbookRef(e.target.value)}
                      placeholder="Contoh: BAB III Kode Etik"
                      className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                  <div>
                    <label className="v1-label block mb-1">Penjelasan Kunci Evaluasi HR</label>
                    <input
                      type="text"
                      value={qFormExplanation}
                      onChange={(e) => setQFormExplanation(e.target.value)}
                      placeholder="Ringkasan alasan jawaban benar..."
                      className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-[#111113]/20 dark:border-[#3B4659]">
                  <button
                    type="button"
                    disabled={bankBusy}
                    onClick={() => {
                      setIsAddingQuestion(false);
                      setEditingQuestion(null);
                    }}
                    className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] font-mono text-xs font-bold uppercase cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={bankBusy}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {bankBusy ? 'Menyimpan ke Sheet...' : 'Simpan Pertanyaan'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {/* MODAL: ADD / EDIT DISC BLOCK */}
          {(isAddingDiscBlock || editingDiscBlock) && (
            <div className="fixed inset-0 z-50 bg-[#111113]/75 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3.5 sm:p-6">
              <form
                onSubmit={handleSubmitDiscEditor}
                className="w-full max-w-xl my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-5 sm:p-6 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
                  <div>
                    <div className="v1-label">Editor Instrumen DISC</div>
                    <h3 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                      {editingDiscBlock ? 'Edit Blok Pernyataan DISC' : 'Tambah Blok DISC Baru'}
                    </h3>
                  </div>
                  <button
                    type="button"
                    disabled={bankBusy}
                    onClick={() => {
                      setIsAddingDiscBlock(false);
                      setEditingDiscBlock(null);
                    }}
                    className="min-h-[40px] min-w-[40px] inline-flex items-center justify-center border border-[#111113] dark:border-[#3B4659] cursor-pointer"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div>
                  <label className="v1-label block mb-1">Konteks Situasi Kerja</label>
                  <input
                    type="text"
                    value={dFormContext}
                    onChange={(e) => setDFormContext(e.target.value)}
                    placeholder="Contoh: Saat menangani antrean warga yang padat..."
                    required
                    className="w-full min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>

                <div className="space-y-2.5">
                  <div className="v1-label">4 Pernyataan Per Dimensi (D, I, S, C)</div>
                  {(['D', 'I', 'S', 'C'] as DISCDimension[]).map((dim) => (
                    <div key={dim} className="flex items-center gap-2">
                      <span className="min-h-[42px] w-10 shrink-0 inline-flex items-center justify-center bg-[#111113] dark:bg-[#ea6c1f] text-white font-mono text-xs font-bold">
                        {dim}
                      </span>
                      <input
                        type="text"
                        value={dFormStatements[dim]}
                        onChange={(e) =>
                          setDFormStatements((prev) => ({
                            ...prev,
                            [dim]: e.target.value,
                          }))
                        }
                        placeholder={`Pernyataan perilaku tipe ${dim}...`}
                        required
                        className="flex-1 min-h-[42px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                      />
                    </div>
                  ))}
                </div>

                <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-2 border-t border-[#111113]/20 dark:border-[#3B4659]">
                  <button
                    type="button"
                    disabled={bankBusy}
                    onClick={() => {
                      setIsAddingDiscBlock(false);
                      setEditingDiscBlock(null);
                    }}
                    className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] font-mono text-xs font-bold uppercase cursor-pointer"
                  >
                    Batal
                  </button>
                  <button
                    type="submit"
                    disabled={bankBusy}
                    className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] cursor-pointer disabled:opacity-50"
                  >
                    <Save className="w-4 h-4" />
                    {bankBusy ? 'Menyimpan...' : 'Simpan Blok DISC'}
                  </button>
                </div>
              </form>
            </div>
          )}
        </div>
      )}

      {/* SUBTAB 3: ASSESSMENT HISTORY */}
      {subTab === 'history' && (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between gap-3">
            <div>
              <h2 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Log Riwayat Asesmen DISC &amp; Uji Kompetensi
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Rekaman hasil evaluasi yang tersimpan secara permanen untuk audit pengembangan karir.
              </p>
            </div>
            <History className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
          </div>

          {assessments.length === 0 ? (
            <div className="p-8 text-center text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65">
              Belum ada sesi asesmen yang disimpan. Jalankan asesmen pada tab pertama untuk merekam hasil.
            </div>
          ) : (
            <>
              {/* Mobile History Cards */}
              <div className="md:hidden divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {assessments.map((item) => (
                  <div key={item.id} className="p-4 space-y-2 text-xs">
                    <div className="flex items-start justify-between gap-3">
                      <div>
                        <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC]">
                          {item.employeeName}
                        </div>
                        <div className="font-mono text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                          {item.nip}
                        </div>
                      </div>
                      <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC] bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/40 dark:border-[#3B4659] px-2 py-1 tabular-nums shrink-0">
                        {item.competencyScores.overall}/100
                      </span>
                    </div>
                    <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">
                      <span className="font-mono text-[#d35400] dark:text-[#fb923c]">
                        {item.discResult.profileCode}
                      </span>{' '}
                      — {item.discResult.archetypeTitle}
                    </div>
                    <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70">
                      <span className="font-mono">
                        D/I/S/C: {item.discResult.scores.D}/{item.discResult.scores.I}/
                        {item.discResult.scores.S}/{item.discResult.scores.C}
                      </span>
                      <span className="font-semibold text-[#111113] dark:text-[#F3F1EC]">
                        {item.recommendedDepartmentId
                          ? DEPARTMENT_MAP[item.recommendedDepartmentId]?.shortName
                          : '—'}
                      </span>
                    </div>
                  </div>
                ))}
              </div>

              {/* Desktop History Table */}
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold text-[#111113]/75 dark:text-[#F3F1EC]/75 uppercase tracking-[0.12em]">
                      <th className="py-2.5 px-4">Kandidat / NIP</th>
                      <th className="py-2.5 px-3">Tipe DISC &amp; Gaya Komunikasi</th>
                      <th className="py-2.5 px-3 text-right">Skor D/I/S/C</th>
                      <th className="py-2.5 px-3 text-right">Kompetensi</th>
                      <th className="py-2.5 px-4">Rekomendasi Divisi</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
                    {assessments.map((item) => (
                      <tr key={item.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">{item.employeeName}</div>
                          <div className="font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60">{item.nip}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-semibold text-[#111113] dark:text-[#F3F1EC]">
                            <span className="font-mono text-[#d35400] dark:text-[#fb923c]">
                              {item.discResult.profileCode}
                            </span>{' '}
                            — {item.discResult.archetypeTitle}
                          </div>
                          <div className="text-[#111113]/60 dark:text-[#F3F1EC]/60 line-clamp-1">
                            {item.discResult.communicationStyle}
                          </div>
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111113]/80 dark:text-[#F3F1EC]/80">
                          {item.discResult.scores.D}/{item.discResult.scores.I}/
                          {item.discResult.scores.S}/{item.discResult.scores.C}
                        </td>
                        <td className="py-3 px-3 text-right font-mono font-bold tabular-nums text-[#111113] dark:text-[#F3F1EC]">
                          {item.competencyScores.overall}/100
                        </td>
                        <td className="py-3 px-4 font-semibold text-[#111113] dark:text-[#F3F1EC]">
                          {item.recommendedDepartmentId
                            ? DEPARTMENT_MAP[item.recommendedDepartmentId]?.name
                            : '—'}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
};
