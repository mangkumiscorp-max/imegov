import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Edit3,
  Plus,
  Search,
  Trash2,
  X,
} from 'lucide-react';
import { DEPARTMENTS, DEPARTMENT_MAP, RANKS, RANK_MAP } from '../data/handbookData';
import {
  DepartmentId,
  EmployeeRecord,
  FitAndProperStatus,
  HOMRecommendationStatus,
  InfractionItem,
  RankId,
  SPStatus,
} from '../types/hr';
import { GovIdOcrPayload, GovIdUploadScanner } from './GovIdUploadScanner';
import { makeUniqueId } from '../utils/portalAuth';

interface EmployeesViewProps {
  employees: EmployeeRecord[];
  onCreateEmployee: (
    payload: Omit<EmployeeRecord, 'id' | 'ownerUid' | 'createdAt' | 'updatedAt'>
  ) => Promise<void>;
  onUpdateEmployee: (employee: EmployeeRecord) => Promise<void>;
  onDeleteEmployee: (employeeId: string) => Promise<void>;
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
  onCreateEmployee,
  onUpdateEmployee,
  onDeleteEmployee,
  onInspectCareer,
}) => {
  const [search, setSearch] = useState('');
  const [deptFilter, setDeptFilter] = useState<string>('all');
  const [rankFilter, setRankFilter] = useState<string>('all');

  const [showAddModal, setShowAddModal] = useState(false);
  const [editingEmployee, setEditingEmployee] = useState<EmployeeRecord | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [editError, setEditError] = useState<string | null>(null);

  // Add Form State
  const [newName, setNewName] = useState('');
  const [newNip, setNewNip] = useState('');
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
    return employees.filter((emp) => {
      if (deptFilter === 'none') {
        if (emp.departmentId !== null) return false;
      } else if (deptFilter !== 'all' && emp.departmentId !== deptFilter) {
        return false;
      }
      if (rankFilter !== 'all' && emp.rankId !== rankFilter) return false;
      if (
        q &&
        !emp.fullName.toLowerCase().includes(q) &&
        !emp.nip.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
  }, [employees, search, deptFilter, rankFilter]);

  const handleGovIdExtracted = (ocr: GovIdOcrPayload) => {
    if (ocr.fullName) setNewName(ocr.fullName);
    if (ocr.nip) setNewNip(ocr.nip);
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
    if (trimmedName.length < 2 || trimmedName.length > 100) {
      setFormError('Nama lengkap harus terdiri dari 2 sampai 100 karakter.');
      return;
    }
    if (trimmedNip.length < 3 || trimmedNip.length > 32 || !/^[A-Z0-9-]+$/.test(trimmedNip)) {
      setFormError('NIP harus 3–32 karakter dan hanya menggunakan huruf kapital, angka, atau tanda hubung (-).');
      return;
    }
    setSaving(true);
    try {
      await onCreateEmployee({
        nip: trimmedNip,
        fullName: trimmedName,
        rankId: newRankId,
        departmentId: newDeptId || null,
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
    setSaving(true);
    try {
      await onUpdateEmployee(editingEmployee);
      setEditingEmployee(null);
    } catch (err) {
      setEditError(err instanceof Error ? err.message : 'Gagal memperbarui data pegawai.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Filter & Action Toolbar */}
      <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3 flex-1 min-w-[260px]">
          <div className="relative flex-1 max-w-xs">
            <Search className="w-4 h-4 text-[#111113]/50 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Cari nama atau NIP..."
              className="w-full pl-9 pr-3 py-2 border border-[#111113] bg-[#F8F7F4] font-mono text-xs text-[#111113]"
            />
          </div>

          <select
            value={deptFilter}
            onChange={(e) => setDeptFilter(e.target.value)}
            className="px-3 py-2 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
          >
            <option value="all">Semua Divisi (7)</option>
            <option value="none">Tanpa Divisi (Kosong)</option>
            {DEPARTMENTS.map((d) => (
              <option key={d.id} value={d.id}>
                {d.shortName}
              </option>
            ))}
          </select>

          <select
            value={rankFilter}
            onChange={(e) => setRankFilter(e.target.value)}
            className="px-3 py-2 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
          >
            <option value="all">Semua Jabatan (15)</option>
            {RANKS.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </select>
        </div>

        <button
          type="button"
          onClick={() => setShowAddModal(true)}
          className="inline-flex items-center gap-1.5 px-4 py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          Tambah Pegawai Baru
        </button>
      </div>

      {/* Employee Data Table */}
      <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] overflow-x-auto">
        <table className="w-full text-left border-collapse">
          <thead>
            <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold text-[#111113]/75 uppercase tracking-[0.12em]">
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
          <tbody className="divide-y divide-[#111113]/20 text-xs">
            {filteredEmployees.length === 0 ? (
              <tr>
                <td colSpan={9} className="py-8 text-center font-mono text-[#111113]/60">
                  Tidak ada data pegawai yang sesuai dengan filter saat ini.
                </td>
              </tr>
            ) : (
              filteredEmployees.map((emp) => {
                const rank = RANK_MAP[emp.rankId];
                const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
                return (
                  <tr key={emp.id} className="hover:bg-[#F8F7F4] transition-colors">
                    <td className="py-3 px-4">
                      <div className="font-semibold text-[#111113]">{emp.fullName}</div>
                      <div className="font-mono text-[#111113]/60">{emp.nip}</div>
                    </td>
                    <td className="py-3 px-3">
                      <div className="font-semibold text-[#111113] flex items-center gap-1.5">
                        <span
                          className="w-2.5 h-2.5 border border-[#111113] shrink-0"
                          style={{ backgroundColor: rank.tieSwatchHex }}
                        />
                        {rank.title}
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/60">
                        Dasi {rank.tieColor}
                      </div>
                    </td>
                    <td className="py-3 px-3">
                      <div className={`font-semibold ${dept ? 'text-[#111113]' : 'text-[#111113]/45 italic'}`}>
                        {dept ? dept.shortName : 'Belum Ditentukan'}
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/60">
                        {emp.fitAndProperStatus}
                      </div>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#111113]/75">
                      {emp.activeDaysInRank}h
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          emp.weeklyDutyHours >= 14
                            ? 'text-[#111113] font-bold'
                            : 'text-[#d35400] font-bold'
                        }
                      >
                        {emp.weeklyDutyHours.toFixed(1)}j
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums">
                      <span
                        className={
                          emp.ethicsDeductionPoints >= 90
                            ? 'text-[#b91c1c] font-bold'
                            : emp.ethicsDeductionPoints > 0
                            ? 'text-[#d35400] font-bold'
                            : 'text-emerald-800 font-bold'
                        }
                      >
                        {emp.ethicsDeductionPoints}
                        {emp.activeSP !== 'None' ? ` · ${emp.activeSP}` : ''}
                      </span>
                    </td>
                    <td className="py-3 px-3 text-right font-mono font-bold text-[#111113]">
                      {emp.discResult ? emp.discResult.profileCode : '—'}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums font-bold text-[#111113]">
                      {emp.competencyScores.overall}/100
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-2.5">
                        <button
                          type="button"
                          onClick={() => onInspectCareer(emp.id)}
                          className="font-mono text-[11px] uppercase font-bold text-[#111113] hover:text-[#d35400] underline underline-offset-4 cursor-pointer"
                        >
                          Karir
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingEmployee({ ...emp })}
                          title="Edit Evaluasi & Etika"
                          className="p-1 text-[#111113]/70 hover:text-[#d35400] cursor-pointer"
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
                            className="font-mono text-[11px] uppercase text-[#b91c1c] font-bold underline cursor-pointer"
                          >
                            Hapus?
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(emp.id)}
                            title="Hapus Pegawai"
                            className="p-1 text-[#111113]/50 hover:text-[#b91c1c] cursor-pointer"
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
        <div className="fixed inset-0 z-50 bg-[#111113]/65 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleAddSubmit}
            className="bg-white border-2 border-[#111113] shadow-[8px_8px_0px_#111113] w-full max-w-xl p-6 space-y-4 my-8"
          >
            <div className="flex items-center justify-between border-b-2 border-[#111113] pb-3">
              <h3 className="text-lg font-bold text-[#111113]">Tambah Data Pegawai Baru</h3>
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="text-[#111113]/60 hover:text-[#111113] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {formError && (
              <div className="p-3 bg-red-50 border border-[#b91c1c] font-mono text-xs text-[#991b1b]">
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
                  className="w-full p-2.5 border border-[#111113] bg-white text-sm text-[#111113]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Citizen ID / NIP</label>
                <input
                  type="text"
                  required
                  value={newNip}
                  onChange={(e) => setNewNip(e.target.value.toUpperCase())}
                  placeholder="Contoh: ETVWV64O"
                  className="w-full p-2.5 border border-[#111113] bg-white font-mono text-sm text-[#111113]"
                />
              </div>

              <div>
                <label className="v1-label block mb-1">Jabatan Awal</label>
                <select
                  value={newRankId}
                  onChange={(e) => setNewRankId(e.target.value as RankId)}
                  className="w-full p-2.5 border border-[#111113] bg-white text-sm text-[#111113]"
                >
                  {[...RANKS].reverse().map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.title}
                    </option>
                  ))}
                </select>
              </div>

              <div className="sm:col-span-2">
                <label className="v1-label block mb-1">
                  Divisi Aktif / Penempatan (Opsional — Bisa Kosong)
                </label>
                <select
                  value={newDeptId}
                  onChange={(e) => setNewDeptId(e.target.value as DepartmentId | '')}
                  className="w-full p-2.5 border border-[#111113] bg-white text-sm text-[#111113]"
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
                  className="w-full p-2.5 border border-[#111113] bg-white font-mono text-sm text-[#111113]"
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
                  className="w-full p-2.5 border border-[#111113] bg-white font-mono text-sm text-[#111113]"
                />
              </div>
            </div>

            <div className="pt-4 border-t-2 border-[#111113] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setShowAddModal(false)}
                className="px-4 py-2 border border-[#111113] bg-white font-display uppercase tracking-wider text-xs font-bold text-[#111113] hover:bg-[#F8F7F4] cursor-pointer"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Pegawai'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* EDIT EVALUATION & ETHICS LOG MODAL */}
      {editingEmployee && (
        <div className="fixed inset-0 z-50 bg-[#111113]/65 flex items-center justify-center p-4 overflow-y-auto">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white border-2 border-[#111113] shadow-[8px_8px_0px_#111113] w-full max-w-2xl p-6 space-y-5 my-8"
          >
            <div className="flex items-start justify-between border-b-2 border-[#111113] pb-3">
              <div>
                <h3 className="text-lg font-bold text-[#111113]">
                  Evaluasi Kinerja &amp; Kode Etik — {editingEmployee.fullName}
                </h3>
                <p className="font-mono text-xs text-[#111113]/65 mt-0.5">{editingEmployee.nip}</p>
              </div>
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="text-[#111113]/60 hover:text-[#111113] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {editError && (
              <div className="p-3 bg-red-50 border border-[#b91c1c] font-mono text-xs text-[#991b1b]">
                {editError}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div>
                <label className="v1-label block mb-1">Jabatan Saat Ini</label>
                <select
                  value={editingEmployee.rankId}
                  onChange={(e) =>
                    setEditingEmployee({ ...editingEmployee, rankId: e.target.value as RankId })
                  }
                  className="w-full p-2 border border-[#111113] bg-white text-xs text-[#111113]"
                >
                  {[...RANKS].reverse().map((r) => (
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
                  className="w-full p-2 border border-[#111113] bg-white text-xs text-[#111113]"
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
                  className="w-full p-2 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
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
                  className="w-full p-2 border border-[#111113] bg-white font-mono text-xs text-[#111113]"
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
                  className="w-full p-2 border border-[#111113] bg-white text-xs text-[#111113]"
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
                  className="w-full p-2 border border-[#111113] bg-white text-xs text-[#111113]"
                >
                  <option value="Belum Ada">Belum Ada</option>
                  <option value="Direkomendasikan">Direkomendasikan</option>
                  <option value="Revisi Proker">Revisi Proker</option>
                </select>
              </div>

              <div className="sm:col-span-2 flex items-center gap-2 pt-1">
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
                  className="w-4 h-4 accent-[#111113]"
                />
                <label htmlFor="proker-check" className="text-xs font-semibold text-[#111113]">
                  Sudah melaksanakan Presentasi Program Kerja (Proker) di hadapan staf divisi (BAB V §5.3)
                </label>
              </div>
            </div>

            {/* Ethics & Pemutihan section */}
            <div className="border-t-2 border-[#111113] pt-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="font-mono text-xs font-bold uppercase text-[#111113] flex items-center gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#d35400]" />
                  Catatan Pelanggaran Etika &amp; Pemutihan (Pasal 4)
                </div>
                <div className="font-mono text-xs font-bold text-[#111113] tabular-nums">
                  AKTIF: {editingEmployee.ethicsDeductionPoints} POIN · {editingEmployee.activeSP}
                </div>
              </div>

              {editingEmployee.infractionHistory.length > 0 && (
                <div className="divide-y divide-[#111113]/20 border border-[#111113] text-xs max-h-36 overflow-y-auto">
                  {editingEmployee.infractionHistory.map((inf) => (
                    <div
                      key={inf.id}
                      className="px-3 py-2 flex items-center justify-between gap-3"
                    >
                      <div className={inf.clearedViaApresiasi ? 'line-through text-[#111113]/45' : 'text-[#111113]'}>
                        <span className="font-mono font-bold">[{inf.category} -{inf.pointsDeducted}]</span>{' '}
                        {inf.description}{' '}
                        <span className="font-mono text-[#111113]/55">({inf.pasalRef})</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleTogglePemutihan(inf.id)}
                        className={`px-2 py-1 border border-[#111113] font-mono text-[10px] uppercase font-bold shrink-0 cursor-pointer ${
                          inf.clearedViaApresiasi
                            ? 'bg-emerald-50 text-emerald-900'
                            : 'bg-white text-[#111113] hover:bg-[#F8F7F4]'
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

              <div className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs bg-[#F8F7F4] border border-[#111113] p-3">
                <select
                  value={infCategory}
                  onChange={(e) => {
                    const cat = e.target.value as 'Ringan' | 'Sedang' | 'Berat';
                    setInfCategory(cat);
                    setInfPoints(cat === 'Ringan' ? 15 : cat === 'Sedang' ? 60 : 110);
                  }}
                  className="sm:col-span-3 px-2 py-1.5 border border-[#111113] bg-white"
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
                  className="sm:col-span-2 px-2 py-1.5 border border-[#111113] font-mono bg-white"
                  title="Poin pengurangan"
                />
                <input
                  type="text"
                  value={infPasal}
                  onChange={(e) => setInfPasal(e.target.value)}
                  placeholder="Pasal"
                  className="sm:col-span-2 px-2 py-1.5 border border-[#111113] bg-white font-mono"
                />
                <input
                  type="text"
                  value={infDesc}
                  onChange={(e) => setInfDesc(e.target.value)}
                  placeholder="Uraian pelanggaran..."
                  className="sm:col-span-3 px-2 py-1.5 border border-[#111113] bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddInfraction}
                  className="sm:col-span-2 px-2 py-1.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider font-bold hover:bg-[#d35400] cursor-pointer"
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
                className="w-full p-2.5 border border-[#111113] bg-white text-xs text-[#111113]"
              />
            </div>

            <div className="pt-4 border-t-2 border-[#111113] flex justify-end gap-2.5">
              <button
                type="button"
                onClick={() => setEditingEmployee(null)}
                className="px-4 py-2 border border-[#111113] bg-white font-display uppercase tracking-wider text-xs font-bold text-[#111113] hover:bg-[#F8F7F4] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving}
                className="px-5 py-2 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? 'Menyimpan...' : 'Simpan Perubahan'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
