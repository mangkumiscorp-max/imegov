import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  Edit3,
  FileSpreadsheet,
  Plus,
  Search,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import {
  compareEmployeesByHierarchy,
  DEPARTMENTS,
  DEPARTMENT_MAP,
  RANKS,
  RANK_MAP,
} from '../data/handbookData';
import {
  AttendanceRecord,
  DepartmentId,
  EmployeeRecord,
  FitAndProperStatus,
  HOMRecommendationStatus,
  InfractionItem,
  LeaveRequestRecord,
  RankId,
  SPStatus,
} from '../types/hr';
import { EmployeeExcelImportModal } from './EmployeeExcelImportModal';
import { GovIdOcrPayload, GovIdUploadScanner } from './GovIdUploadScanner';
import { LeaveAttendanceReviewPanel } from './LeaveAttendanceReviewPanel';
import { makeUniqueId } from '../utils/portalAuth';

interface EmployeesViewProps {
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  leaveRequests: LeaveRequestRecord[];
  signerName: string;
  onSyncLeaveToSheet: () => Promise<{
    ok: boolean;
    tabSynced?: boolean;
    count?: number;
    tabWarning?: string;
    error?: string;
  }>;
  onCreateEmployee: (
    payload: Omit<EmployeeRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateEmployee: (employee: EmployeeRecord) => Promise<void>;
  onDeleteEmployee: (employeeId: string) => Promise<void>;
  onBatchImportEmployees: (list: EmployeeRecord[]) => Promise<void>;
  authHeaders: Record<string, string>;
  onInspectCareer: (employeeId: string) => void;
}

function computeSPFromPoints(points: number): SPStatus {
  if (points >= 151) return 'SP3';
  if (points >= 75) return 'SP2';
  if (points >= 50) return 'SP1';
  return 'None';
}

export const EmployeesView: React.FC<EmployeesViewProps> = ({
  employees,
  attendanceLogs,
  leaveRequests,
  signerName,
  onSyncLeaveToSheet,
  onCreateEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  onBatchImportEmployees,
  authHeaders,
  onInspectCareer,
}) => {
  const [activeTab, setActiveTab] = useState<'directory' | 'review'>('directory');
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [rankFilter, setRankFilter] = useState<string>('all');
  const [sortMode, setSortMode] = useState<'division_rank' | 'rank_global'>('division_rank');

  const [showAddModal, setShowAddModal] = useState(false);
  const [showExcelImportModal, setShowExcelImportModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Add Form State
  const [newName, setNewName] = useState('');
  const [newNip, setNewNip] = useState('');
  const [newCitizenId, setNewCitizenId] = useState('');
  const [newRankId, setNewRankId] = useState<RankId>('intern');
  const [newDeptId, setNewDeptId] = useState<DepartmentId | ''>('');
  const [newDutyHours, setNewDutyHours] = useState(0);
  const [newActiveDays, setNewActiveDays] = useState(1);

  // Infraction Add Form inside Edit Modal
  const [infCategory, setInfCategory] = useState<'Ringan' | 'Sedang' | 'Berat'>('Ringan');
  const [infPoints, setInfPoints] = useState(15);
  const [infDesc, setInfDesc] = useState('');
  const [infPasal, setInfPasal] = useState('BAB III & IV');

  const filteredEmployees = useMemo(() => {
    const q = search.trim().toLowerCase();
    return employees
      .filter((emp) => {
        if (deptFilter === 'none') {
          if (emp.departmentId !== null) return false;
        } else if (deptFilter !== 'all' && emp.departmentId !== deptFilter) {
          return false;
        }
        if (rankFilter !== 'all' && emp.rankId !== rankFilter) return false;
        if (
          q &&
          !emp.fullName.toLowerCase().includes(q) &&
          !emp.nip.toLowerCase().includes(q) &&
          !(emp.citizenId || '').toLowerCase().includes(q)
        ) {
          return false;
        }
        return true;
      })
      .sort((a, b) => compareEmployeesByHierarchy(a, b, sortMode));
  }, [employees, search, deptFilter, rankFilter, sortMode]);

  const handleGovIdExtracted = (ocr: GovIdOcrPayload) => {
    if (ocr.fullName) setNewName(ocr.fullName);
    if (ocr.nip) {
      setNewCitizenId(ocr.nip.toUpperCase());
      setNewNip((prev) => (prev.trim() ? prev : ocr.nip.toUpperCase()));
    }
    if (ocr.rankTitle) setNewRankId(ocr.mappedRankId);
    if (ocr.departmentName) {
      const norm = ocr.departmentName.toLowerCase();
      const matched = DEPARTMENTS.find(
        (d) =>
          d.name.toLowerCase().includes(norm) ||
          d.shortName.toLowerCase().includes(norm)
      );
      if (matched) setNewDeptId(matched.id);
    }
  };

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    const trimmedName = newName.trim();
    const trimmedNip = newNip.trim().toUpperCase();
    const trimmedCitizenId = newCitizenId.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setFormError('Nama lengkap harus terdiri dari 2 sampai 100 karakter.');
      return;
    }
    if (trimmedNip.length < 2 || trimmedNip.length > 32 || !/^[A-Z0-9-]+$/.test(trimmedNip)) {
      setFormError('NIP harus 2–32 karakter dan hanya menggunakan huruf kapital, angka, atau tanda hubung (-).');
      return;
    }
    setSaving(true);
    try {
      await onCreateEmployee({
        nip: trimmedNip,
        citizenId: trimmedCitizenId,
        fullName: trimmedName,
        rankId: newRankId,
        departmentId: newDeptId || null,
        employmentStatus: 'AKTIF',
        joinDate: new Date().toISOString().slice(0, 10),
        activeDaysInRank: Number(newActiveDays) || 0,
        weeklyDutyHours: Number(newDutyHours) || 0,
        ethicsDeductionPoints: 0,
        activeSP: 'None',
        fitAndProperStatus: 'Belum Tes',
        prokerPresented: false,
        homRecommendation: 'Belum Ada',
        discResult: null,
        competencyScores: {
          pemahaman_dasar: 0,
          sop_pelayanan: 0,
          etika_disiplin: 0,
          pengetahuan_divisi: 0,
          overall: 0,
        },
        recommendedDepartmentId: null,
        infractionHistory: [],
        notes: '',
      });
      setShowAddModal(false);
      setNewName('');
      setNewNip('');
      setNewCitizenId('');
      setNewDeptId('');
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Gagal menyimpan pegawai baru.');
    } finally {
      setSaving(false);
    }
  };

  const handleAddInfraction = () => {
    if (!editingEmployee || !infDesc.trim()) return;
    const item: InfractionItem = {
      id: makeUniqueId('inf'),
      date: new Date().toISOString().slice(0, 10),
      category: infCategory,
      description: infDesc.trim(),
      pointsDeducted: Number(infPoints) || 0,
      pasalRef: infPasal.trim() || 'BAB III',
      clearedViaApresiasi: false,
    };
    const nextHistory = [...editingEmployee.infractionHistory, item];
    const activePoints = nextHistory
      .filter((i) => !i.clearedViaApresiasi)
      .reduce((sum, i) => sum + i.pointsDeducted, 0);

    setEditingEmployee({
      ...editingEmployee,
      infractionHistory: nextHistory,
      ethicsDeductionPoints: activePoints,
      activeSP: computeSPFromPoints(activePoints),
    });
    setInfDesc('');
  };

  const handleTogglePemutihan = (infId: string) => {
    if (!editingEmployee) return;
    const nextHistory = editingEmployee.infractionHistory.map((item) =>
      item.id === infId
        ? { ...item, clearedViaApresiasi: !item.clearedViaApresiasi }
        : item
    );
    const activePoints = nextHistory
      .filter((i) => !i.clearedViaApresiasi)
      .reduce((sum, i) => sum + i.pointsDeducted, 0);

    setEditingEmployee({
      ...editingEmployee,
      infractionHistory: nextHistory,
      ethicsDeductionPoints: activePoints,
      activeSP: computeSPFromPoints(activePoints),
    });
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingEmployee) return;
    setEditError(null);
    const cleanedNip = editingEmployee.nip.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
    if (cleanedNip.length < 2) {
      setEditError('NIP wajib minimal 2 karakter (huruf kapital, angka, atau tanda hubung).');
      return;
    }
    const cleanedCitizenId = (editingEmployee.citizenId || '')
      .trim()
      .toUpperCase()
      .replace(/[^A-Z0-9-]/g, '')
      .slice(0, 32);
    setSaving(true);
    try {
      await onUpdateEmployee({
        ...editingEmployee,
        nip: cleanedNip,
        citizenId: cleanedCitizenId,
      });
      setEditingEmployee(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui data pegawai.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Sub-Tab Switcher */}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <button
          type="button"
          onClick={() => setActiveTab('directory')}
          className={`min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'directory'
              ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
              : 'bg-white dark:bg-[#161B22] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
          }`}
        >
          <Users className="w-4 h-4" />
          1. Data Pegawai &amp; Kode Etik ({employees.length})
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('review')}
          className={`min-h-[46px] flex items-center justify-center gap-2 px-4 py-2.5 border-2 border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
            activeTab === 'review'
              ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
              : 'bg-white dark:bg-[#161B22] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
          }`}
        >
          <Calendar className="w-4 h-4" />
          2. Review Kehadiran &amp; PDF
        </button>
      </div>

      {activeTab === 'review' ? (
        <LeaveAttendanceReviewPanel
          employees={employees}
          attendanceLogs={attendanceLogs}
          leaveRequests={leaveRequests}
          signerName={signerName}
          onSyncToSheet={onSyncLeaveToSheet}
        />
      ) : (
        <>
          {/* Filter & Action Toolbar */}
          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 flex flex-col md:flex-row md:items-center justify-between gap-3">
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5 flex-1">
          <div className="relative">
            <Search className="w-4 h-4 text-[#111113]/50 dark:text-[#F3F1EC]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama, NIP, atau Citizen ID..."
              className="w-full min-h-[44px] pl-9 pr-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
          >
            <option value="all">Semua Divisi (7)</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shortName}
              </option>
            ))}
            <option value="none">General / Tanpa Divisi</option>
          </select>

          <select
            value={rankFilter}
            onChange={(e) => setRankFilter(e.target.value)}
            className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
          >
            <option value="all">Semua Jabatan (15)</option>
            {RANKS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>

          <select
            value={sortMode}
            onChange={(e) =>
              setSortMode(e.target.value as 'division_rank' | 'rank_global')
            }
            className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
          >
            <option value="division_rank">Urut: Divisi &amp; Jabatan</option>
            <option value="rank_global">Urut: Jabatan Tertinggi</option>
          </select>
        </div>

        <div className="flex flex-col sm:flex-row gap-2 w-full md:w-auto shrink-0">
          <button
            type="button"
            onClick={() => setShowExcelImportModal(true)}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 border-2 border-[#111113] dark:border-[#3B4659] bg-[#fff7ed] dark:bg-amber-950/40 text-[#d35400] dark:text-[#fb923c] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <FileSpreadsheet className="w-3.5 h-3.5" />
            Import Excel / Link
          </button>

          <button
            type="button"
            onClick={() => setShowAddModal(true)}
            className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            Tambah Pegawai Baru
          </button>
        </div>
      </div>

      {/* Mobile Employee Cards */}
      <div className="md:hidden space-y-3">
        {filteredEmployees.length === 0 ? (
          <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-8 text-center font-mono text-xs text-[#111113]/60 dark:text-[#F3F1EC]/65">
            Tidak ada data pegawai yang sesuai dengan filter saat ini.
          </div>
        ) : (
          filteredEmployees.map((emp) => {
            const rank = RANK_MAP[emp.rankId];
            const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
            return (
              <div
                key={emp.id}
                className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4 space-y-3 text-xs"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC] truncate flex items-center gap-1.5">
                      <span className="truncate">{emp.fullName}</span>
                      {emp.employmentStatus === 'NON AKTIF' && (
                        <span className="px-1.5 py-0.5 bg-red-100 dark:bg-red-950/70 text-[#991b1b] dark:text-red-300 font-mono text-[9px] font-bold uppercase shrink-0">
                          NON AKTIF
                        </span>
                      )}
                    </div>
                    <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 flex flex-wrap gap-x-2">
                      <span>NIP: {emp.nip}</span>
                      <span>CID: {emp.citizenId || '—'}</span>
                    </div>
                    <div className="font-mono text-[10px] text-[#111113]/55 dark:text-[#F3F1EC]/55">
                      {dept ? dept.shortName : 'Belum Ditentukan'}
                    </div>
                  </div>
                  <span className="font-mono font-bold px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] shrink-0">
                    {emp.discResult ? emp.discResult.profileCode : '—'}
                  </span>
                </div>

                <div className="flex items-center justify-between gap-2 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/25 dark:border-[#3B4659] p-2.5">
                  <div className="flex items-center gap-1.5 font-semibold text-[#111113] dark:text-[#F3F1EC] min-w-0">
                    <span
                      className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 shrink-0"
                      style={{ backgroundColor: rank.tieSwatchHex }}
                    />
                    <span className="truncate">{rank.title}</span>
                  </div>
                  <span className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 shrink-0">
                    {emp.activeDaysInRank}h · {emp.weeklyDutyHours.toFixed(1)}j
                  </span>
                </div>

                <div className="flex items-center justify-between text-[11px] font-mono">
                  <span
                    className={
                      emp.ethicsDeductionPoints >= 90
                        ? 'text-[#b91c1c] dark:text-red-400 font-bold'
                        : emp.ethicsDeductionPoints > 0
                        ? 'text-[#d35400] dark:text-[#fb923c] font-bold'
                        : 'text-emerald-800 dark:text-emerald-400 font-bold'
                    }
                  >
                    Etik: {emp.ethicsDeductionPoints} poin{emp.activeSP !== 'None' ? ` · ${emp.activeSP}` : ''}
                  </span>
                  <span className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                    Skor {emp.competencyScores.overall}/100
                  </span>
                </div>

                <div className="grid grid-cols-3 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => onInspectCareer(emp.id)}
                    className="min-h-[44px] px-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] uppercase font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] cursor-pointer"
                  >
                    Karir
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingEmployee({ ...emp })}
                    className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] uppercase font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#d35400] hover:text-white cursor-pointer"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                    Edit
                  </button>
                  {confirmDeleteId === emp.id ? (
                    <button
                      type="button"
                      onClick={async () => {
                        await onDeleteEmployee(emp.id);
                        setConfirmDeleteId(null);
                      }}
                      className="min-h-[44px] px-2 bg-[#b91c1c] text-white font-mono text-[11px] uppercase font-bold cursor-pointer"
                    >
                      Hapus?
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => setConfirmDeleteId(emp.id)}
                      className="min-h-[44px] inline-flex items-center justify-center gap-1 px-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] uppercase font-bold text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      Hapus
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* Desktop Employee Data Table */}
      <div className="hidden md:block bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold text-[#111113]/75 dark:text-[#F3F1EC]/75 uppercase tracking-[0.12em]">
              <th className="py-3 px-4">Pegawai</th>
              <th className="py-3 px-3">Jabatan (Dasi)</th>
              <th className="py-3 px-3">Divisi</th>
              <th className="py-3 px-3 text-right">Masa</th>
              <th className="py-3 px-3 text-right">Duty</th>
              <th className="py-3 px-3 text-right">Poin Etik</th>
              <th className="py-3 px-3 text-right">DISC</th>
              <th className="py-3 px-3 text-right">Skor</th>
              <th className="py-3 px-4 text-right">Aksi</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] text-xs">
            {filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60">
                  Tidak ada data pegawai yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => {
                const rank = RANK_MAP[emp.rankId];
                const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
                return (
                  <tr key={emp.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5">
                        <span>{emp.fullName}</span>
                        {emp.employmentStatus === 'NON AKTIF' && (
                          <span className="px-1.5 py-0.5 bg-red-100 dark:bg-red-950/70 text-[#991b1b] dark:text-red-300 font-mono text-[9px] font-bold uppercase">
                            NON AKTIF
                          </span>
                        )}
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 flex flex-wrap gap-x-2.5">
                        <span>NIP: {emp.nip}</span>
                        <span>CID: {emp.citizenId || '—'}</span>
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 shrink-0"
                          style={{ backgroundColor: rank.tieSwatchHex }}
                        />
                        {rank.title}
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                        Dasi {rank.tieColor}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className={`font-semibold ${dept ? 'text-[#111113] dark:text-[#F3F1EC]' : 'text-[#111113]/45 dark:text-[#F3F1EC]/45 italic'}`}>
                        {dept ? dept.shortName : 'Belum Ditentukan'}
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                        {emp.fitAndProperStatus}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111113]/75 dark:text-[#F3F1EC]/75">
                      {emp.activeDaysInRank}h
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          emp.weeklyDutyHours >= 14
                            ? 'text-[#111113] dark:text-[#F3F1EC] font-bold'
                            : 'text-[#d35400] dark:text-[#fb923c] font-bold'
                        }
                      >
                        {emp.weeklyDutyHours.toFixed(1)}j
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          emp.ethicsDeductionPoints >= 90
                            ? 'text-[#b91c1c] dark:text-red-400 font-bold'
                            : emp.ethicsDeductionPoints > 0
                            ? 'text-[#d35400] dark:text-[#fb923c] font-bold'
                            : 'text-emerald-800 dark:text-emerald-400 font-bold'
                        }
                      >
                        {emp.ethicsDeductionPoints}
                        {emp.activeSP !== 'None' ? ` · ${emp.activeSP}` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                      {emp.discResult ? emp.discResult.profileCode : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#111113] dark:text-[#F3F1EC]">
                      {emp.competencyScores.overall}/100
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onInspectCareer(emp.id)}
                          className="font-mono text-[11px] uppercase font-bold text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] dark:hover:text-[#fb923c] underline underline-offset-4 cursor-pointer"
                        >
                          Karir
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEmployee({ ...emp })}
                          title="Edit Evaluasi & Etika"
                          className="p-1 text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:text-[#d35400] dark:hover:text-[#fb923c] cursor-pointer"
                        >
                          <Edit3 className="w-3.5 h-3.5" />
                        </button>
                        {confirmDeleteId === emp.id ? (
                          <button
                            type="button"
                            onClick={async () => {
                              await onDeleteEmployee(emp.id);
                              setConfirmDeleteId(null);
                            }}
                            className="font-mono text-[11px] uppercase text-[#b91c1c] dark:text-red-400 font-bold underline cursor-pointer"
                          >
                            Hapus?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(emp.id)}
                            title="Hapus Pegawai"
                            className="p-1 text-[#111113]/50 dark:text-[#F3F1EC]/50 hover:text-[#b91c1c] dark:hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      {/* ADD EMPLOYEE MODAL */}
      {showAddModal && (
        <div className="fixed inset-0 z-50 bg-[#111113]/65 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleAddSubmit}
            className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] w-full max-w-xl p-4 sm:p-6 space-y-4 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-center justify-between border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
              <h3 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">Tambah Data Pegawai Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#111113]/60 dark:text-[#F3F1EC]/65 hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
                {formError}
              </div>
            )}

            <GovIdUploadScanner onExtracted={handleGovIdExtracted} compact />

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="sm:col-span-2">
                <label className="v1-label block mb-1">Nama Lengkap</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="Contoh: Lucio Kalyca Fernandes"
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-sm text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">NIP *</label>
                <input
                  type="text"
                  required
                  value={newNip}
                  onChange={(e) => setNewNip(e.target.value.toUpperCase())}
                  placeholder="Contoh: 111007 / J019"
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Citizen ID (Opsional)</label>
                <input
                  type="text"
                  value={newCitizenId}
                  onChange={(e) => setNewCitizenId(e.target.value.toUpperCase())}
                  placeholder="Contoh: ETVWV64O"
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Jabatan Awal</label>
                <select
                  value={newRankId}
                  onChange={(e) => setNewRankId(e.target.value as RankId)}
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-sm text-[#111113] dark:text-[#F3F1EC]"
                >
                  {RANKS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="v1-label block mb-1">
                  Divisi Aktif (Opsional)
                </label>
                <select
                  value={newDeptId}
                  onChange={(e) => setNewDeptId(e.target.value as DepartmentId | '')}
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-sm text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="">— Kosong / Belum Ditentukan —</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>



              <div>
                <label className="v1-label block mb-1">Jam Duty / Minggu</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={168}
                  value={newDutyHours}
                  onChange={(e) => setNewDutyHours(Number(e.target.value))}
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Masa Aktif (Hari)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={newActiveDays}
                  onChange={(e) => setNewActiveDays(Number(e.target.value))}
                  className="w-full min-h-[44px] p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-sm text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>
            </div>

            <div className="pt-4 border-t-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Pegawai'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT EVALUATION & ETHICS LOG MODAL */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 bg-[#111113]/65 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] w-full max-w-2xl p-4 sm:p-6 space-y-5 max-h-[90dvh] overflow-y-auto"
          >
            <div className="flex items-start justify-between border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
              <div>
                <h3 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Evaluasi Kinerja &amp; Kode Etik — {editingEmployee.fullName}
                </h3>
                <p className="font-mono text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                  NIP: {editingEmployee.nip} · Citizen ID: {editingEmployee.citizenId || '—'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#111113]/60 dark:text-[#F3F1EC]/65 hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="v1-label block mb-1">NIP *</label>
                <input
                  type="text"
                  required
                  value={editingEmployee.nip}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      nip: e.target.value.toUpperCase(),
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Citizen ID (Opsional)</label>
                <input
                  type="text"
                  value={editingEmployee.citizenId || ''}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      citizenId: e.target.value.toUpperCase(),
                    })
                  }
                  placeholder="Contoh: ETVWV64O"
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div className="sm:col-span-2">
                <label className="v1-label block mb-1">Status Kepegawaian</label>
                <select
                  value={editingEmployee.employmentStatus || 'AKTIF'}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      employmentStatus: e.target.value as 'AKTIF' | 'NON AKTIF',
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="AKTIF">AKTIF</option>
                  <option value="NON AKTIF">NON AKTIF</option>
                </select>
              </div>

              <div>
                <label className="v1-label block mb-1">Jabatan Saat Ini</label>
                <select
                  value={editingEmployee.rankId}
                  onChange={(e) =>
                    setEditingEmployee({ ...editingEmployee, rankId: e.target.value as RankId })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  {RANKS.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="v1-label block mb-1">Divisi Aktif (Opsional)</label>
                <select
                  value={editingEmployee.departmentId ?? ''}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      departmentId: (e.target.value || null) as DepartmentId | null,
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="">— Kosong / Belum Ditentukan —</option>
                  {DEPARTMENTS.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.name}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="v1-label block mb-1">Masa Aktif pada Jabatan (Hari)</label>
                <input
                  type="number"
                  min={0}
                  max={5000}
                  value={editingEmployee.activeDaysInRank}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      activeDaysInRank: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Jam Duty Mingguan (Jam)</label>
                <input
                  type="number"
                  step="0.5"
                  min={0}
                  max={168}
                  value={editingEmployee.weeklyDutyHours}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      weeklyDutyHours: Number(e.target.value),
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Status Fit &amp; Proper Test</label>
                <select
                  value={editingEmployee.fitAndProperStatus}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      fitAndProperStatus: e.target.value as FitAndProperStatus,
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="Belum Tes">Belum Tes</option>
                  <option value="Lulus">Lulus</option>
                  <option value="Lulus Bersyarat">Lulus Bersyarat</option>
                  <option value="Tidak Lulus">Tidak Lulus</option>
                </select>
              </div>

              <div>
                <label className="v1-label block mb-1">Rekomendasi Head of Ministry (HOM)</label>
                <select
                  value={editingEmployee.homRecommendation}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      homRecommendation: e.target.value as HOMRecommendationStatus,
                    })
                  }
                  className="w-full min-h-[44px] p-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="Belum Ada">Belum Ada</option>
                  <option value="Direkomendasikan">Direkomendasikan</option>
                  <option value="Revisi Proker">Revisi Proker</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex items-center gap-2.5 pt-1">
                <input
                  id="proker-check"
                  type="checkbox"
                  checked={editingEmployee.prokerPresented}
                  onChange={(e) =>
                    setEditingEmployee({
                      ...editingEmployee,
                      prokerPresented: e.target.checked,
                    })
                  }
                  className="w-5 h-5 accent-[#111113] dark:accent-[#ea6c1f] shrink-0"
                />
                <label htmlFor="proker-check" className="text-xs font-semibold text-[#111113] dark:text-[#F3F1EC]">
                  Sudah melaksanakan Presentasi Program Kerja (Proker) di hadapan staf divisi (BAB V §5.3)
                </label>
              </div>
            </div>

            {/* Ethics & Pemutihan section */}
            <div className="border-t-2 border-[#111113] dark:border-[#3B4659] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-xs font-bold uppercase text-[#111113] dark:text-[#F3F1EC] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c]" />
                  Catatan Pelanggaran Etika &amp; Pemutihan (Pasal 4)
                </div>
                <div className="font-mono text-xs font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">
                  AKTIF: {editingEmployee.ethicsDeductionPoints} POIN · {editingEmployee.activeSP}
                </div>
              </div>

              {editingEmployee.infractionHistory.length > 0 && (
                <div className="divide-y divide-[#111113]/20 dark:divide-[#3B4659] border border-[#111113] dark:border-[#3B4659] text-xs max-h-36 overflow-y-auto">
                  {editingEmployee.infractionHistory.map((inf) => (
                    <div
                      key={inf.id}
                      className="px-3 py-2 flex items-center justify-between gap-3"
                    >
                      <div className={inf.clearedViaApresiasi ? 'line-through text-[#111113]/45 dark:text-[#F3F1EC]/45' : 'text-[#111113] dark:text-[#F3F1EC]'}>
                        <span className="font-mono font-bold">[{inf.category} -{inf.pointsDeducted}]</span>{' '}
                        {inf.description}{' '}
                        <span className="font-mono text-[#111113]/55 dark:text-[#F3F1EC]/55">({inf.pasalRef})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleTogglePemutihan(inf.id)}
                        className={`min-h-[34px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] font-mono text-[10px] uppercase font-bold shrink-0 cursor-pointer ${
                          inf.clearedViaApresiasi
                            ? 'bg-emerald-50 dark:bg-emerald-950/50 text-emerald-900 dark:text-emerald-300'
                            : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4]'
                        }`}
                      >
                        {inf.clearedViaApresiasi ? (
                          <span className="inline-flex items-center gap-1">
                            <CheckCircle2 className="w-3 h-3" />
                            Diputihkan
                          </span>
                        ) : (
                          'Pemutihan Pasal 4'
                        )}
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] p-3">
                <select
                  value={infCategory}
                  onChange={(e) => {
                    const cat = e.target.value as 'Ringan' | 'Sedang' | 'Berat';
                    setInfCategory(cat);
                    setInfPoints(cat === 'Ringan' ? 15 : cat === 'Sedang' ? 60 : 110);
                  }}
                  className="sm:col-span-3 min-h-[40px] px-2 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="Ringan">Ringan (-5..30)</option>
                  <option value="Sedang">Sedang (-50..75)</option>
                  <option value="Berat">Berat (-100..150)</option>
                </select>
                <input
                  type="number"
                  min={5}
                  max={200}
                  value={infPoints}
                  onChange={(e) => setInfPoints(Number(e.target.value))}
                  className="sm:col-span-2 min-h-[40px] px-2 py-1.5 border border-[#111113] dark:border-[#3B4659] font-mono bg-white dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC]"
                  title="Poin pengurangan"
                />
                <input
                  type="text"
                  value={infPasal}
                  onChange={(e) => setInfPasal(e.target.value)}
                  placeholder="Pasal"
                  className="sm:col-span-2 min-h-[40px] px-2 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
                />
                <input
                  type="text"
                  value={infDesc}
                  onChange={(e) => setInfDesc(e.target.value)}
                  placeholder="Uraian pelanggaran..."
                  className="sm:col-span-3 min-h-[40px] px-2 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC]"
                />
                <button
                  type="button"
                  onClick={handleAddInfraction}
                  className="sm:col-span-2 min-h-[40px] px-2 py-1.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider font-bold hover:bg-[#d35400] cursor-pointer"
                >
                  + Catat
                </button>
              </div>
            </div>

            <div>
              <label className="v1-label block mb-1">Catatan Evaluasi HR</label>
              <textarea
                rows={2}
                value={editingEmployee.notes}
                onChange={(e) =>
                  setEditingEmployee({ ...editingEmployee, notes: e.target.value })
                }
                className="w-full p-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC]"
              />
            </div>

            <div className="pt-4 border-t-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving}
                className="min-h-[44px] px-5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}
      <EmployeeExcelImportModal
        open={showExcelImportModal}
        onClose={() => setShowExcelImportModal(false)}
        employees={employees}
        authHeaders={authHeaders}
        onBatchImportEmployees={onBatchImportEmployees}
      />
        </>
      )}
    </div>
  );
};
