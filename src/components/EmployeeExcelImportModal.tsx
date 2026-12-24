import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Link2,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import { DEPARTMENTS, DEPARTMENT_MAP, RANKS, RANK_MAP } from '../data/handbookData';
import type { DepartmentId, EmployeeRecord, RankId } from '../types/hr';
import {
  ParsedEmployeeImportRow,
  base64ToArrayBuffer,
  buildEmployeeRecordsFromImport,
  downloadEmployeeExcelTemplate,
  exportEmployeesToExcel,
  parseEmployeeWorkbook,
  sanitizeCitizenId,
  sanitizeNip,
} from '../utils/employeeExcelImport';
import { safeFetchJson } from '../utils/portalAuth';

interface EmployeeExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  employees: EmployeeRecord[];
  authHeaders: Record<string, string>;
  onBatchImportEmployees: (list: EmployeeRecord[]) => Promise<void>;
}

type FilterTab = 'all' | 'issues' | 'create' | 'update' | 'inactive';

export const EmployeeExcelImportModal: React.FC<EmployeeExcelImportModalProps> = ({
  open,
  onClose,
  employees,
  authHeaders,
  onBatchImportEmployees,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [inputMode, setInputMode] = useState<'file' | 'link'>('file');
  const [sheetUrl, setSheetUrl] = useState('');
  const [sourceLabel, setSourceLabel] = useState<string | null>(null);
  const [rows, setRows] = useState<ParsedEmployeeImportRow[]>([]);
  const [parseWarnings, setParseWarnings] = useState<string[]>([]);
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [successMsg, setSuccessMsg] = useState<string | null>(null);
  const [filterTab, setFilterTab] = useState<FilterTab>('all');

  const stats = useMemo(() => {
    const total = rows.length;
    const selected = rows.filter((r) => r.selected);
    const createCount = rows.filter((r) => r.mode === 'create' && !r.isVacant).length;
    const updateCount = rows.filter((r) => r.mode === 'update').length;
    const issueCount = rows.filter(
      (r) =>
        !r.rankMatched ||
        !r.deptMatched ||
        (r.selected && (sanitizeNip(r.nip).length < 2 || !r.fullName.trim()))
    ).length;
    const inactiveOrVacant = rows.filter(
      (r) => r.isVacant || r.employmentStatus === 'NON AKTIF'
    ).length;

    // Duplicate NIP detection among selected rows
    const nipCounts = new Map<string, number>();
    for (const r of selected) {
      const clean = sanitizeNip(r.nip);
      if (clean) {
        nipCounts.set(clean, (nipCounts.get(clean) || 0) + 1);
      }
    }
    const duplicateNips = new Set<string>();
    for (const [k, count] of nipCounts.entries()) {
      if (count > 1) duplicateNips.add(k);
    }

    const rankMismatchCount = rows.filter((r) => !r.rankMatched).length;
    const deptMismatchCount = rows.filter((r) => !r.deptMatched).length;

    return {
      total,
      selectedCount: selected.length,
      createCount,
      updateCount,
      issueCount,
      inactiveOrVacant,
      duplicateNips,
      rankMismatchCount,
      deptMismatchCount,
    };
  }, [rows]);

  const filteredRows = useMemo(() => {
    return rows.filter((r) => {
      if (filterTab === 'issues') {
        const dup = r.selected && stats.duplicateNips.has(sanitizeNip(r.nip));
        const badNip = r.selected && sanitizeNip(r.nip).length < 2;
        return !r.rankMatched || !r.deptMatched || dup || badNip;
      }
      if (filterTab === 'create') return r.mode === 'create' && !r.isVacant;
      if (filterTab === 'update') return r.mode === 'update';
      if (filterTab === 'inactive') return r.isVacant || r.employmentStatus === 'NON AKTIF';
      return true;
    });
  }, [rows, filterTab, stats.duplicateNips]);

  if (!open) return null;

  const updateRow = (
    rowKey: string,
    patch: Partial<ParsedEmployeeImportRow>
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r))
    );
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const buffer = await file.arrayBuffer();
      const parsed = parseEmployeeWorkbook(buffer, employees);
      setRows(parsed.rows);
      setParseWarnings(parsed.warnings);
      setSourceLabel(`${file.name} (${parsed.sheetName})`);
      setFilterTab('all');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membaca file Excel/CSV.'
      );
      setRows([]);
    } finally {
      setLoading(false);
      if (fileInputRef.current) {
        fileInputRef.current.value = '';
      }
    }
  };

  const handleFetchFromLink = async (e: React.FormEvent) => {
    e.preventDefault();
    const url = sheetUrl.trim();
    if (!url) {
      setError('Tempel link Google Sheet atau file Excel terlebih dahulu.');
      return;
    }
    setError(null);
    setSuccessMsg(null);
    setLoading(true);
    try {
      const res = await safeFetchJson<{
        ok?: boolean;
        fileName?: string;
        contentType?: string;
        isBinaryExcel?: boolean;
        base64?: string;
        resolvedUrl?: string;
        error?: string;
      }>('/api/hr/employees/fetch-sheet-url', {
        method: 'POST',
        headers: {
          ...authHeaders,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ url }),
      });

      if (!res.ok || !res.json?.ok || !res.json.base64) {
        throw new Error(
          res.json?.error ||
            'Gagal mengunduh data dari link. Pastikan link Google Sheet disetel "Siapa saja yang memiliki link dapat melihat".'
        );
      }

      const buffer = base64ToArrayBuffer(res.json.base64);
      const parsed = parseEmployeeWorkbook(buffer, employees);
      setRows(parsed.rows);
      setParseWarnings(parsed.warnings);
      setSourceLabel(res.json.fileName || 'Link Google Sheet');
      setFilterTab('all');
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal mengambil data dari link Google Sheet.'
      );
      setRows([]);
    } finally {
      setLoading(false);
    }
  };

  const handleToggleAllVisible = (checked: boolean) => {
    const visibleKeys = new Set(filteredRows.map((r) => r.rowKey));
    setRows((prev) =>
      prev.map((r) => (visibleKeys.has(r.rowKey) ? { ...r, selected: checked } : r))
    );
  };

  const handleCommitImport = async () => {
    setError(null);
    setSuccessMsg(null);

    const selected = rows.filter((r) => r.selected);
    if (selected.length === 0) {
      setError('Pilih minimal 1 baris pegawai untuk disimpan.');
      return;
    }

    const missingNip = selected.find((r) => sanitizeNip(r.nip).length < 2);
    if (missingNip) {
      setError(
        `Baris #${missingNip.rowNumber} (${missingNip.fullName || 'Tanpa Nama'}) belum memiliki NIP yang valid (minimal 2 karakter). Lengkapi NIP atau hapus centang baris tersebut.`
      );
      setFilterTab('issues');
      return;
    }

    const missingName = selected.find((r) => r.fullName.trim().length < 2);
    if (missingName) {
      setError(
        `Baris #${missingName.rowNumber} belum memiliki Nama Lengkap yang valid.`
      );
      setFilterTab('issues');
      return;
    }

    if (stats.duplicateNips.size > 0) {
      setError(
        `Ditemukan NIP duplikat pada baris yang dicentang: ${Array.from(stats.duplicateNips).join(', ')}. Perbaiki atau hapus centang salah satu baris.`
      );
      setFilterTab('issues');
      return;
    }

    setSaving(true);
    try {
      const payload = buildEmployeeRecordsFromImport(selected);
      const addedCount = selected.filter((r) => r.mode === 'create').length;
      const updatedCount = selected.filter((r) => r.mode === 'update').length;

      await onBatchImportEmployees(payload);
      setSuccessMsg(
        `Berhasil menyimpan ${payload.length} pegawai ke database Google Sheet (${addedCount} ditambahkan baru, ${updatedCount} diperbaiki/diperbarui).`
      );
      setRows([]);
      setSourceLabel(null);
      setParseWarnings([]);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal mengimpor data pegawai ke Google Sheet.'
      );
    } finally {
      setSaving(false);
    }
  };

  const hasDiff = (oldVal: string | null | undefined, newVal: string | null | undefined) => {
    return (oldVal || '').trim().toUpperCase() !== (newVal || '').trim().toUpperCase();
  };

  return (
    <div className="fixed inset-0 z-50 bg-[#111113]/70 dark:bg-black/80 backdrop-blur-xs flex items-center justify-center p-2.5 sm:p-4 overflow-y-auto">
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] w-full max-w-6xl max-h-[94dvh] flex flex-col">
        {/* Header */}
        <div className="px-4 sm:px-6 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-start justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
              <FileSpreadsheet className="w-3.5 h-3.5" />
              Sinkronisasi Pegawai · Excel / CSV / Link Google Sheet
            </div>
            <h3 className="text-lg sm:text-xl font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
              Import &amp; Perbarui Data Pegawai
            </h3>
            <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-0.5">
              Pegawai yang belum ada akan <strong>ditambahkan</strong>, yang sudah ada akan <strong>diperbaiki NIP, Citizen ID, Jabatan, Divisi, &amp; Status</strong> tanpa menghapus riwayat DISC, jam duty, atau catatan etik.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal import"
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#111113]/60 dark:text-[#F3F1EC]/65 hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer shrink-0"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {/* Quick template & export bar */}
          <div className="flex flex-wrap items-center justify-between gap-2.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/30 dark:border-[#3B4659] p-3">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setInputMode('file');
                  setError(null);
                }}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] font-mono text-[11px] font-bold uppercase cursor-pointer ${
                  inputMode === 'file'
                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                    : 'bg-white dark:bg-[#161B22] text-[#111113] dark:text-[#F3F1EC]'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                Upload File Excel / CSV
              </button>
              <button
                type="button"
                onClick={() => {
                  setInputMode('link');
                  setError(null);
                }}
                className={`min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] font-mono text-[11px] font-bold uppercase cursor-pointer ${
                  inputMode === 'link'
                    ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                    : 'bg-white dark:bg-[#161B22] text-[#111113] dark:text-[#F3F1EC]'
                }`}
              >
                <Link2 className="w-3.5 h-3.5" />
                Tempel Link Google Sheet
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={downloadEmployeeExcelTemplate}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                Template Excel
              </button>
              <button
                type="button"
                onClick={() => exportEmployeesToExcel(employees)}
                disabled={employees.length === 0}
                className="min-h-[38px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer disabled:opacity-40"
              >
                <FileSpreadsheet className="w-3.5 h-3.5" />
                Export Pegawai (.xlsx)
              </button>
            </div>
          </div>

          {/* Input Source Card */}
          {inputMode === 'file' ? (
            <div className="border-2 border-dashed border-[#111113]/50 dark:border-[#3B4659] bg-[#F8F7F4]/60 dark:bg-[#0D1117] p-5 text-center space-y-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".xlsx,.xls,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                onChange={handleFileChange}
                className="hidden"
                id="employee-excel-upload-input"
              />
              <div className="font-mono text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80">
                Format kolom yang dibaca otomatis: <strong>NIP, Citizen ID, Nama, Jabatan, Division, Status</strong>
              </div>
              <label
                htmlFor="employee-excel-upload-input"
                className="inline-flex items-center gap-2 min-h-[44px] px-5 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
              >
                {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Upload className="w-4 h-4" />}
                {loading ? 'Membaca File...' : 'Pilih File Excel (.xlsx / .xls / .csv)'}
              </label>
              {sourceLabel && (
                <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-400">
                  Sumber aktif: {sourceLabel}
                </div>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleFetchFromLink}
              className="border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] p-4 space-y-3"
            >
              <div className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed">
                Tempel link Google Sheets (pastikan akses disetel <strong>&ldquo;Siapa saja yang memiliki link dapat melihat&rdquo;</strong>) atau link langsung ke file <code className="font-mono">.xlsx</code> / <code className="font-mono">.csv</code>.
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="url"
                  value={sheetUrl}
                  onChange={(e) => setSheetUrl(e.target.value)}
                  placeholder="https://docs.google.com/spreadsheets/d/..."
                  className="flex-1 min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                  required
                />
                <button
                  type="submit"
                  disabled={loading || !sheetUrl.trim()}
                  className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer disabled:opacity-50 shrink-0"
                >
                  {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Link2 className="w-4 h-4" />}
                  {loading ? 'Mengambil Data...' : 'Tarik dari Link'}
                </button>
              </div>
              {sourceLabel && (
                <div className="font-mono text-[11px] text-emerald-800 dark:text-emerald-400">
                  Sumber aktif: {sourceLabel}
                </div>
              )}
            </form>
          )}

          {/* Feedback Banners */}
          {error && (
            <div className="p-3 bg-red-50 dark:bg-red-950/50 border-2 border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300 flex items-start gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {successMsg && (
            <div className="p-3.5 bg-emerald-50 dark:bg-emerald-950/50 border-2 border-[#15803d] dark:border-emerald-700 font-mono text-xs text-emerald-900 dark:text-emerald-300 flex items-start gap-2 font-bold">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{successMsg}</span>
            </div>
          )}

          {parseWarnings.length > 0 && (
            <div className="p-3 bg-amber-50 dark:bg-amber-950/40 border border-[#d35400] dark:border-amber-600 text-xs text-amber-950 dark:text-amber-200 space-y-1">
              {parseWarnings.map((w, idx) => (
                <div key={idx} className="flex items-start gap-1.5">
                  <AlertTriangle className="w-3.5 h-3.5 text-[#d35400] shrink-0 mt-0.5" />
                  <span>{w}</span>
                </div>
              ))}
            </div>
          )}

          {/* Preview Section */}
          {rows.length > 0 && (
            <div className="space-y-3">
              {/* KPI Strip */}
              <div className="grid grid-cols-2 sm:grid-cols-5 gap-2">
                <div className="p-2.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659]">
                  <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">Total Baris</div>
                  <div className="font-mono text-lg font-bold text-[#111113] dark:text-[#F3F1EC] tabular-nums">{stats.total}</div>
                </div>
                <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-[#15803d] dark:border-emerald-700">
                  <div className="font-mono text-[10px] uppercase text-emerald-800 dark:text-emerald-300">Tambah Baru</div>
                  <div className="font-mono text-lg font-bold text-emerald-900 dark:text-emerald-200 tabular-nums">{stats.createCount}</div>
                </div>
                <div className="p-2.5 bg-sky-50 dark:bg-sky-950/40 border border-sky-700 dark:border-sky-600">
                  <div className="font-mono text-[10px] uppercase text-sky-800 dark:text-sky-300">Perbaiki/Update</div>
                  <div className="font-mono text-lg font-bold text-sky-900 dark:text-sky-200 tabular-nums">{stats.updateCount}</div>
                </div>
                <div className={`p-2.5 border ${stats.issueCount > 0 || stats.duplicateNips.size > 0 ? 'bg-amber-50 dark:bg-amber-950/50 border-[#d35400] dark:border-amber-500' : 'bg-[#F8F7F4] dark:bg-[#1E2530] border-[#111113] dark:border-[#3B4659]'}`}>
                  <div className="font-mono text-[10px] uppercase text-[#d35400] dark:text-[#fb923c]">Perlu Koreksi</div>
                  <div className="font-mono text-lg font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums">
                    {stats.issueCount + stats.duplicateNips.size}
                  </div>
                </div>
                <div className="p-2.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/50 dark:border-[#3B4659]">
                  <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">Non Aktif / Vacant</div>
                  <div className="font-mono text-lg font-bold text-[#111113]/80 dark:text-[#F3F1EC]/80 tabular-nums">{stats.inactiveOrVacant}</div>
                </div>
              </div>

              {/* Prominent Notification Banner for Unrecognized Ranks/Divisions */}
              {(stats.rankMismatchCount > 0 || stats.deptMismatchCount > 0 || stats.duplicateNips.size > 0) && (
                <div className="p-3.5 bg-[#fff7ed] dark:bg-amber-950/45 border-2 border-[#d35400] dark:border-amber-500 text-xs space-y-1.5">
                  <div className="font-bold text-[#d35400] dark:text-[#fb923c] flex items-center gap-1.5">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    Notifikasi: Ditemukan Nama Jabatan / Divisi / NIP yang Tidak Sesuai Standar Web
                  </div>
                  <ul className="list-disc pl-5 text-[#111113]/85 dark:text-[#F3F1EC]/85 space-y-0.5">
                    {stats.rankMismatchCount > 0 && (
                      <li>
                        <strong>{stats.rankMismatchCount} baris</strong> memiliki nama <strong>Jabatan</strong> di luar standar (contoh: Executive Chancelor, Advisor of Division) — silakan pilih jabatan yang benar lewat dropdown di bawah.
                      </li>
                    )}
                    {stats.deptMismatchCount > 0 && (
                      <li>
                        <strong>{stats.deptMismatchCount} baris</strong> memiliki nama <strong>Divisi</strong> yang tidak dikenali — silakan benarkan lewat dropdown Divisi.
                      </li>
                    )}
                    {stats.duplicateNips.size > 0 && (
                      <li className="text-[#b91c1c] dark:text-red-300 font-semibold">
                        NIP duplikat pada baris dicentang: {Array.from(stats.duplicateNips).join(', ')}.
                      </li>
                    )}
                  </ul>
                  <button
                    type="button"
                    onClick={() => setFilterTab('issues')}
                    className="mt-1 px-2.5 py-1 bg-[#d35400] text-white font-mono text-[10px] font-bold uppercase cursor-pointer hover:bg-[#111113]"
                  >
                    Tampilkan Baris yang Perlu Dikoreksi
                  </button>
                </div>
              )}

              {/* Filter pills + bulk select */}
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'all', label: `Semua (${stats.total})` },
                      { id: 'issues', label: `Perlu Koreksi (${stats.issueCount})` },
                      { id: 'create', label: `Baru (${stats.createCount})` },
                      { id: 'update', label: `Update (${stats.updateCount})` },
                      { id: 'inactive', label: `Non Aktif / Vacant (${stats.inactiveOrVacant})` },
                    ] as { id: FilterTab; label: string }[]
                  ).map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setFilterTab(tab.id)}
                      className={`min-h-[34px] px-2.5 py-1 border border-[#111113] dark:border-[#3B4659] font-mono text-[10px] font-bold uppercase cursor-pointer ${
                        filterTab === tab.id
                          ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                          : 'bg-white dark:bg-[#0D1117] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4]'
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 text-[11px] font-mono">
                  <button
                    type="button"
                    onClick={() => handleToggleAllVisible(true)}
                    className="underline font-bold text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] cursor-pointer"
                  >
                    Centang Semua
                  </button>
                  <span className="text-[#111113]/40 dark:text-[#F3F1EC]/40">|</span>
                  <button
                    type="button"
                    onClick={() => handleToggleAllVisible(false)}
                    className="underline font-bold text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:text-[#b91c1c] cursor-pointer"
                  >
                    Kosongkan
                  </button>
                </div>
              </div>

              {/* Editable Review Table */}
              <div className="border-2 border-[#111113] dark:border-[#3B4659] overflow-x-auto max-h-[420px] overflow-y-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-wider text-[#111113]/80 dark:text-[#F3F1EC]/80">
                      <th className="py-2 px-2 w-10 text-center">Pilih</th>
                      <th className="py-2 px-2 w-28">Aksi</th>
                      <th className="py-2 px-2 min-w-[160px]">Nama Lengkap</th>
                      <th className="py-2 px-2 min-w-[115px]">NIP</th>
                      <th className="py-2 px-2 min-w-[115px]">Citizen ID</th>
                      <th className="py-2 px-2 min-w-[185px]">Jabatan (Bisa Diubah)</th>
                      <th className="py-2 px-2 min-w-[195px]">Divisi (Bisa Diubah)</th>
                      <th className="py-2 px-2 min-w-[100px]">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
                    {filteredRows.length === 0 ? (
                      <tr>
                        <td
                          colSpan={8}
                          className="py-6 text-center font-mono text-xs text-[#111113]/60 dark:text-[#F3F1EC]/60"
                        >
                          Tidak ada baris pada filter ini.
                        </td>
                      </tr>
                    ) : (
                      filteredRows.map((row) => {
                        const existing = row.matchedEmployee;
                        const cleanNip = sanitizeNip(row.nip);
                        const isDupNip = row.selected && cleanNip.length > 0 && stats.duplicateNips.has(cleanNip);
                        const isBadNip = row.selected && cleanNip.length < 2;
                        const nipChanged = existing ? hasDiff(existing.nip, row.nip) : false;
                        const cidChanged = existing ? hasDiff(existing.citizenId, row.citizenId) : false;
                        const rankChanged = existing ? existing.rankId !== row.rankId : false;
                        const deptChanged = existing ? existing.departmentId !== row.departmentId : false;

                        return (
                          <tr
                            key={row.rowKey}
                            className={`align-top ${
                              !row.selected
                                ? 'bg-[#F8F7F4]/60 dark:bg-[#0D1117]/60 opacity-65'
                                : !row.rankMatched || !row.deptMatched || isDupNip || isBadNip
                                ? 'bg-[#fff7ed] dark:bg-amber-950/25'
                                : 'bg-white dark:bg-[#161B22]'
                            }`}
                          >
                            <td className="py-2 px-2 text-center">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { selected: e.target.checked })
                                }
                                className="w-4 h-4 accent-[#d35400] cursor-pointer mt-2"
                              />
                            </td>

                            <td className="py-2 px-2">
                              <div className="flex flex-col gap-1 pt-1">
                                {row.isVacant ? (
                                  <span className="px-1.5 py-0.5 bg-zinc-200 dark:bg-zinc-800 text-zinc-800 dark:text-zinc-200 font-mono text-[10px] font-bold uppercase w-fit">
                                    VACANT
                                  </span>
                                ) : row.mode === 'update' ? (
                                  <span className="px-1.5 py-0.5 bg-sky-100 dark:bg-sky-950/70 border border-sky-600 text-sky-900 dark:text-sky-300 font-mono text-[10px] font-bold uppercase w-fit">
                                    UPDATE
                                  </span>
                                ) : (
                                  <span className="px-1.5 py-0.5 bg-emerald-100 dark:bg-emerald-950/70 border border-emerald-600 text-emerald-900 dark:text-emerald-300 font-mono text-[10px] font-bold uppercase w-fit">
                                    BARU
                                  </span>
                                )}
                                <span className="font-mono text-[9px] text-[#111113]/55 dark:text-[#F3F1EC]/55">
                                  Baris #{row.rowNumber}
                                </span>
                                {row.employmentStatus === 'NON AKTIF' && (
                                  <span className="px-1 py-0.5 bg-red-100 dark:bg-red-950/70 text-[#991b1b] dark:text-red-300 font-mono text-[9px] font-bold uppercase w-fit">
                                    NON AKTIF
                                  </span>
                                )}
                              </div>
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <input
                                type="text"
                                value={row.fullName}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { fullName: e.target.value })
                                }
                                className="w-full min-h-[34px] px-2 py-1 border border-[#111113]/40 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-semibold text-[#111113] dark:text-[#F3F1EC]"
                              />
                              {existing && (
                                <div className="font-mono text-[9px] text-sky-800 dark:text-sky-300">
                                  Cocok via {row.matchReason === 'citizen_id' ? 'Citizen ID' : row.matchReason === 'nip' ? 'NIP' : 'Nama'}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <input
                                type="text"
                                value={row.nip}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    nip: e.target.value.toUpperCase(),
                                  })
                                }
                                placeholder="Wajib NIP"
                                className={`w-full min-h-[34px] px-2 py-1 border bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC] ${
                                  isBadNip || isDupNip
                                    ? 'border-[#b91c1c] dark:border-red-500'
                                    : 'border-[#111113]/40 dark:border-[#3B4659]'
                                }`}
                              />
                              {isBadNip && (
                                <div className="font-mono text-[9px] text-[#b91c1c] dark:text-red-400">
                                  NIP wajib diisi
                                </div>
                              )}
                              {isDupNip && (
                                <div className="font-mono text-[9px] text-[#b91c1c] dark:text-red-400">
                                  NIP duplikat!
                                </div>
                              )}
                              {!isBadNip && !isDupNip && nipChanged && existing && (
                                <div className="font-mono text-[9px] text-[#d35400] dark:text-[#fb923c]">
                                  {existing.nip} → {cleanNip}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <input
                                type="text"
                                value={row.citizenId}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    citizenId: e.target.value.toUpperCase(),
                                  })
                                }
                                placeholder="Opsional CID"
                                className="w-full min-h-[34px] px-2 py-1 border border-[#111113]/40 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                              />
                              {cidChanged && existing && (
                                <div className="font-mono text-[9px] text-[#d35400] dark:text-[#fb923c]">
                                  {existing.citizenId || '—'} → {sanitizeCitizenId(row.citizenId) || '—'}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <select
                                value={row.rankId}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    rankId: e.target.value as RankId,
                                    rankMatched: true,
                                    rankNote: null,
                                  })
                                }
                                className={`w-full min-h-[34px] px-2 py-1 border bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC] ${
                                  !row.rankMatched
                                    ? 'border-2 border-[#d35400] dark:border-amber-500'
                                    : 'border-[#111113]/40 dark:border-[#3B4659]'
                                }`}
                              >
                                {[...RANKS].reverse().map((r) => (
                                  <option key={r.id} value={r.id}>
                                    {r.title}
                                  </option>
                                ))}
                              </select>
                              {row.rankNote && (
                                <div
                                  className={`font-mono text-[9px] leading-tight ${
                                    !row.rankMatched
                                      ? 'text-[#b91c1c] dark:text-amber-300 font-bold'
                                      : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                                  }`}
                                >
                                  {row.rankNote}
                                </div>
                              )}
                              {rankChanged && existing && (
                                <div className="font-mono text-[9px] text-[#d35400] dark:text-[#fb923c]">
                                  {RANK_MAP[existing.rankId]?.title} → {RANK_MAP[row.rankId]?.title}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-2 space-y-1">
                              <select
                                value={row.departmentId ?? ''}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    departmentId: (e.target.value || null) as DepartmentId | null,
                                    deptMatched: true,
                                    deptNote: null,
                                  })
                                }
                                className={`w-full min-h-[34px] px-2 py-1 border bg-white dark:bg-[#0D1117] text-xs text-[#111113] dark:text-[#F3F1EC] ${
                                  !row.deptMatched
                                    ? 'border-2 border-[#d35400] dark:border-amber-500'
                                    : 'border-[#111113]/40 dark:border-[#3B4659]'
                                }`}
                              >
                                <option value="">— Tanpa Divisi —</option>
                                {DEPARTMENTS.map((d) => (
                                  <option key={d.id} value={d.id}>
                                    {d.shortName}
                                  </option>
                                ))}
                              </select>
                              {row.deptNote && (
                                <div
                                  className={`font-mono text-[9px] leading-tight ${
                                    !row.deptMatched
                                      ? 'text-[#b91c1c] dark:text-amber-300 font-bold'
                                      : 'text-[#111113]/60 dark:text-[#F3F1EC]/60'
                                  }`}
                                >
                                  {row.deptNote}
                                </div>
                              )}
                              {deptChanged && existing && (
                                <div className="font-mono text-[9px] text-[#d35400] dark:text-[#fb923c]">
                                  {existing.departmentId ? DEPARTMENT_MAP[existing.departmentId]?.shortName : '—'} →{' '}
                                  {row.departmentId ? DEPARTMENT_MAP[row.departmentId]?.shortName : '—'}
                                </div>
                              )}
                            </td>

                            <td className="py-2 px-2">
                              <select
                                value={row.employmentStatus}
                                onChange={(e) =>
                                  updateRow(row.rowKey, {
                                    employmentStatus: e.target.value as 'AKTIF' | 'NON AKTIF',
                                  })
                                }
                                className="w-full min-h-[34px] px-1.5 py-1 border border-[#111113]/40 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[10px] text-[#111113] dark:text-[#F3F1EC]"
                              >
                                <option value="AKTIF">AKTIF</option>
                                <option value="NON AKTIF">NON AKTIF</option>
                              </select>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div className="px-4 sm:px-6 py-3.5 border-t-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="font-mono text-xs text-[#111113]/75 dark:text-[#F3F1EC]/75">
            {rows.length > 0 ? (
              <span>
                Dipilih: <strong>{stats.selectedCount}</strong> dari {stats.total} baris siap disinkronkan
              </span>
            ) : (
              <span>Upload file Excel/CSV atau tempel link Google Sheet untuk memulai pratinjau.</span>
            )}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] cursor-pointer"
            >
              Tutup
            </button>
            {rows.length > 0 && (
              <button
                type="button"
                disabled={saving || stats.selectedCount === 0}
                onClick={handleCommitImport}
                className="min-h-[42px] inline-flex items-center gap-2 px-5 py-2 bg-[#15803d] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer disabled:opacity-50"
              >
                {saving ? <Loader2 className="w-4 h-4 animate-spin" /> : <CheckCircle2 className="w-4 h-4" />}
                {saving ? 'Menyimpan ke Sheet...' : `Simpan ${stats.selectedCount} Pegawai`}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
