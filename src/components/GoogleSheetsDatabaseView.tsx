import React, { useEffect, useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Code2,
  Copy,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  Link2,
  LogOut,
  RefreshCw,
  Save,
  Search,
  Shield,
  Trash2,
  Unplug,
  UserCheck,
  UserPlus,
} from 'lucide-react';
import { GOOGLE_APPS_SCRIPT_CODE } from '../data/appsScriptTemplate';
import { DEPARTMENTS, RANKS } from '../data/handbookData';
import {
  PEGAWAI_HEADERS,
  TAB_ABSENSI,
  TAB_AKUN_HR,
  TAB_ASESMEN,
  TAB_DINAS_LUAR,
  TAB_PEGAWAI,
  TAB_PENGATURAN,
  TAB_SURAT_IZIN,
} from '../services/sheetScriptClient';
import { SavedAssessmentSession } from './AssessmentView';
import {
  formatIndonesiaDateLabel,
  formatIndonesiaTimeShort,
  formatIndonesiaTimeWithSeconds,
} from '../utils/indonesiaTime';
import {
  AttendanceRecord,
  DepartmentId,
  EmployeeRecord,
  HrAccountCredential,
  LeaveRequestRecord,
  WorkspaceSheetConfig,
} from '../types/hr';

interface GoogleSheetsDatabaseViewProps {
  sheetConnected: boolean;
  activeScriptUrl: string;
  connectorSource: 'env' | 'server' | 'client' | 'none';
  workspaceConfig: WorkspaceSheetConfig | null;
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  assessments: SavedAssessmentSession[];
  hrAccounts: HrAccountCredential[];
  leaveRequests: LeaveRequestRecord[];
  syncing: boolean;
  onSyncLeaveRequestsToSheet?: () => Promise<{
    ok: boolean;
    tabSynced?: boolean;
    count?: number;
    suratIzinCount?: number;
    dinasLuarCount?: number;
    tabWarning?: string;
    error?: string;
  }>;
  hasEnvAdminPasscode: boolean;
  onConnectScriptUrl: (scriptUrl: string) => Promise<void>;
  onDisconnectScriptUrl: () => Promise<void>;
  onRefreshFromSheet: () => Promise<void>;
  onPushReplaceAllToSheet: () => Promise<{
    warning?: string;
    supportsSplitLeaveTabs?: boolean;
  } | void>;
  onToggleAutoPull: (enabled: boolean) => Promise<void>;
  onSaveInlineEmployee: (updated: EmployeeRecord) => Promise<void>;
  onCreateHrAccount: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'hr' | 'admin';
  }) => Promise<void>;
  onToggleEmployeeHrAccess: (
    employeeId: string,
    enabled: boolean,
    customPassword?: string
  ) => Promise<{
    account: HrAccountCredential | null;
    isNewlyCreated: boolean;
    defaultPassword: string | null;
  }>;
  onToggleHrAccountActive: (account: HrAccountCredential) => Promise<void>;
  onDeleteHrAccount: (accountId: string) => Promise<void>;
  onChangeAdminPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onResetAllSessions: () => Promise<void>;
}

export const GoogleSheetsDatabaseView: React.FC<GoogleSheetsDatabaseViewProps> = ({
  sheetConnected,
  activeScriptUrl,
  connectorSource,
  workspaceConfig,
  employees,
  attendanceLogs,
  assessments,
  hrAccounts,
  leaveRequests,
  syncing,
  onSyncLeaveRequestsToSheet,
  hasEnvAdminPasscode,
  onConnectScriptUrl,
  onDisconnectScriptUrl,
  onRefreshFromSheet,
  onPushReplaceAllToSheet,
  onToggleAutoPull,
  onSaveInlineEmployee,
  onCreateHrAccount,
  onToggleEmployeeHrAccess,
  onToggleHrAccountActive,
  onDeleteHrAccount,
  onChangeAdminPassword,
  onResetAllSessions,
}) => {
  const [activeSheetTab, setActiveSheetTab] = useState<
    'pegawai' | 'absensi' | 'asesmen' | 'surat_izin' | 'dinas_luar' | 'akun_hr' | 'pengaturan'
  >('pegawai');
  const [syncingLeaveTab, setSyncingLeaveTab] = useState(false);

  const suratIzinList = useMemo(
    () => leaveRequests.filter((lr) => lr.type === 'izin'),
    [leaveRequests]
  );
  const dinasLuarList = useMemo(
    () => leaveRequests.filter((lr) => lr.type === 'dinas_luar'),
    [leaveRequests]
  );
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [draftEmployee, setDraftEmployee] = useState<EmployeeRecord | null>(null);
  const [savingRow, setSavingRow] = useState(false);

  // Apps Script Link Connector UI
  const [scriptUrlInput, setScriptUrlInput] = useState(activeScriptUrl || '');
  const [showScriptCode, setShowScriptCode] = useState(false);
  const [copiedScript, setCopiedScript] = useState(false);
  const [copiedEnvLine, setCopiedEnvLine] = useState(false);
  const [connectBusy, setConnectBusy] = useState(false);
  const [connectError, setConnectError] = useState<string | null>(null);
  const [connectNotice, setConnectNotice] = useState<string | null>(null);
  const [confirmDisconnectSheet, setConfirmDisconnectSheet] = useState(false);

  // HR Checklist from Existing Employees state (Primary Admin HR Assignment)
  const [hrSearchQuery, setHrSearchQuery] = useState('');
  const [hrFilterMode, setHrFilterMode] = useState<'all' | 'hr_only' | 'non_hr'>('all');
  const [togglingEmployeeId, setTogglingEmployeeId] = useState<string | null>(null);
  const [editingPassEmpId, setEditingPassEmpId] = useState<string | null>(null);
  const [customEmpHrPass, setCustomEmpHrPass] = useState('');
  const [showManualHrSection, setShowManualHrSection] = useState(false);

  // Manual HR Account & Password creation state (Optional fallback)
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'hr' | 'admin'>('hr');
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountErr, setAccountErr] = useState<string | null>(null);

  // Admin password change & session reset state
  const [curAdminPw, setCurAdminPw] = useState('');
  const [nextAdminPw, setNextAdminPw] = useState('');
  const [adminPwMsg, setAdminPwMsg] = useState<string | null>(null);
  const [adminPwErr, setAdminPwErr] = useState<string | null>(null);
  const [resetSessionsBusy, setResetSessionsBusy] = useState(false);
  const [confirmResetSessions, setConfirmResetSessions] = useState(false);

  useEffect(() => {
    if (activeScriptUrl && !scriptUrlInput) {
      setScriptUrlInput(activeScriptUrl);
    }
  }, [activeScriptUrl, scriptUrlInput]);

  useEffect(() => {
    if (sheetConnected) {
      setShowScriptCode(false);
      setConfirmDisconnectSheet(false);
    }
  }, [sheetConnected]);

  // Match each registered employee with their HR account record (by hr_emp_<id> or NIP username)
  const employeeHrMap = useMemo(() => {
    const map = new Map<string, HrAccountCredential>();
    for (const emp of employees) {
      const empAccId = `hr_emp_${emp.id}`;
      const cleanNip = emp.nip.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
      const found = hrAccounts.find(
        (acc) =>
          acc.id === empAccId ||
          (acc.role === 'hr' && cleanNip.length >= 2 && acc.username.toLowerCase() === cleanNip)
      );
      if (found) {
        map.set(emp.id, found);
      }
    }
    return map;
  }, [employees, hrAccounts]);

  const activeEmployeeHrCount = useMemo(() => {
    let count = 0;
    for (const emp of employees) {
      const acc = employeeHrMap.get(emp.id);
      if (acc && acc.active) count += 1;
    }
    return count;
  }, [employees, employeeHrMap]);

  const filteredEmployeesForHr = useMemo(() => {
    const q = hrSearchQuery.trim().toLowerCase();
    return employees.filter((emp) => {
      const acc = employeeHrMap.get(emp.id);
      const isHrActive = Boolean(acc && acc.active);
      if (hrFilterMode === 'hr_only' && !isHrActive) return false;
      if (hrFilterMode === 'non_hr' && isHrActive) return false;
      if (!q) return true;
      return (
        emp.fullName.toLowerCase().includes(q) ||
        emp.nip.toLowerCase().includes(q)
      );
    });
  }, [employees, employeeHrMap, hrFilterMode, hrSearchQuery]);

  const manualOnlyHrAccounts = useMemo(() => {
    const linkedIds = new Set<string>();
    for (const acc of employeeHrMap.values()) {
      linkedIds.add(acc.id);
    }
    return hrAccounts.filter((acc) => !linkedIds.has(acc.id));
  }, [hrAccounts, employeeHrMap]);

  const handleToggleEmployeeChecklist = async (emp: EmployeeRecord, nextChecked: boolean) => {
    setAccountErr(null);
    setAccountMsg(null);
    setTogglingEmployeeId(emp.id);
    try {
      const res = await onToggleEmployeeHrAccess(emp.id, nextChecked);
      if (nextChecked) {
        const uname = res.account?.username || emp.nip.toLowerCase();
        if (res.defaultPassword) {
          setAccountMsg(
            `Akses HR diaktifkan untuk ${emp.fullName}. Login HR: Username "${uname}" · Password bawaan "${res.defaultPassword}".`
          );
        } else {
          setAccountMsg(
            `Akses HR diaktifkan kembali untuk ${emp.fullName} (Username: "${uname}").`
          );
        }
      } else {
        setAccountMsg(`Akses HR untuk ${emp.fullName} telah dicabut (nonaktif).`);
      }
    } catch (err) {
      setAccountErr(
        err instanceof Error ? err.message : `Gagal mengubah akses HR untuk ${emp.fullName}.`
      );
    } finally {
      setTogglingEmployeeId(null);
    }
  };

  const handleSaveCustomEmpHrPassword = async (emp: EmployeeRecord) => {
    const pw = customEmpHrPass.trim();
    if (pw.length < 4) {
      setAccountErr('Password khusus HR minimal 4 karakter.');
      return;
    }
    setAccountErr(null);
    setAccountMsg(null);
    setTogglingEmployeeId(emp.id);
    try {
      const res = await onToggleEmployeeHrAccess(emp.id, true, pw);
      setEditingPassEmpId(null);
      setCustomEmpHrPass('');
      setAccountMsg(
        `Password HR untuk ${emp.fullName} (Username: "${res.account?.username || emp.nip.toLowerCase()}") berhasil diperbarui.`
      );
    } catch (err) {
      setAccountErr(err instanceof Error ? err.message : 'Gagal memperbarui password HR.');
    } finally {
      setTogglingEmployeeId(null);
    }
  };

  const handleCopyScript = async () => {
    try {
      await navigator.clipboard.writeText(GOOGLE_APPS_SCRIPT_CODE);
      setCopiedScript(true);
      window.setTimeout(() => setCopiedScript(false), 2500);
    } catch {
      setConnectError('Gagal menyalin otomatis. Buka pratinjau script lalu salin secara manual.');
      setShowScriptCode(true);
    }
  };

  const handleCopyEnvLine = async () => {
    if (!activeScriptUrl) return;
    try {
      await navigator.clipboard.writeText(`GOOGLE_SHEET_WEBAPP_URL=${activeScriptUrl}`);
      setCopiedEnvLine(true);
      window.setTimeout(() => setCopiedEnvLine(false), 2500);
    } catch {
      // ignore
    }
  };

  const handleConnectSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setConnectError(null);
    setConnectNotice(null);
    setConnectBusy(true);
    try {
      await onConnectScriptUrl(scriptUrlInput.trim());
      setConnectNotice(
        'Google Sheet berhasil terhubung dan terkunci aktif! Tidak perlu memasukkan link lagi sebelum di-logout oleh Admin.'
      );
      setShowScriptCode(false);
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Gagal menghubungkan link Web App Google Sheet.'
      );
    } finally {
      setConnectBusy(false);
    }
  };

  const handleManualRefresh = async () => {
    setConnectError(null);
    setConnectNotice(null);
    try {
      await onRefreshFromSheet();
      setConnectNotice('Data terbaru berhasil ditarik langsung dari Google Sheet Anda.');
    } catch (err) {
      setConnectError(
        err instanceof Error ? err.message : 'Gagal membaca data dari Google Sheet.'
      );
    }
  };

  const handleAddAccountSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAccountErr(null);
    setAccountMsg(null);
    const uname = newUsername.trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,64}$/.test(uname)) {
      setAccountErr('Username minimal 2 karakter (huruf kecil, angka, titik, _ atau -).');
      return;
    }
    if (newDisplayName.trim().length < 2) {
      setAccountErr('Nama lengkap wajib diisi minimal 2 karakter.');
      return;
    }
    if (newPassword.length < 6) {
      setAccountErr('Password minimal 6 karakter.');
      return;
    }
    setAccountBusy(true);
    try {
      await onCreateHrAccount({
        username: uname,
        displayName: newDisplayName.trim(),
        password: newPassword,
        role: newRole,
      });
      setNewUsername('');
      setNewDisplayName('');
      setNewPassword('');
      setAccountMsg(
        `Akun ${newRole.toUpperCase()} "${uname}" tersimpan langsung ke tab ${TAB_AKUN_HR} Google Sheet Anda.`
      );
    } catch (err) {
      setAccountErr(err instanceof Error ? err.message : 'Gagal membuat akun.');
    } finally {
      setAccountBusy(false);
    }
  };

  const handleAdminPwSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setAdminPwErr(null);
    setAdminPwMsg(null);
    if (nextAdminPw.length < 8) {
      setAdminPwErr('Password Admin baru minimal 8 karakter.');
      return;
    }
    try {
      await onChangeAdminPassword(curAdminPw, nextAdminPw);
      setCurAdminPw('');
      setNextAdminPw('');
      setAdminPwMsg('Password Admin berhasil diperbarui di Google Sheet.');
    } catch (err) {
      setAdminPwErr(err instanceof Error ? err.message : 'Gagal mengubah password Admin.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Main Google Sheet Zero-Login Connector Card */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#111113] dark:border-[#3B4659] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-[#111113] dark:bg-[#1E2530] border border-transparent dark:border-[#3B4659] text-[#F8F7F4] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-[#d35400] dark:text-[#fb923c]" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                <Shield className="w-3.5 h-3.5 text-[#111113] dark:text-[#F3F1EC]" />
                Database Tunggal Google Sheet · Tanpa Login Google
              </div>
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                Hubungkan Google Sheet via Link Apps Script
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Semua database lama (SQL/Firebase) sudah dihapus. Web ini membaca dan menulis langsung ke Google Sheet Anda hanya dengan 1 link Web App Apps Script.
              </p>
            </div>
          </div>

          {workspaceConfig?.spreadsheetUrl &&
            workspaceConfig.spreadsheetUrl.startsWith('https://') && (
              <a
                href={workspaceConfig.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="w-full sm:w-auto min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] dark:hover:bg-[#ea6c1f] hover:text-[#F8F7F4] dark:hover:text-white transition-colors shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka Google Sheet
              </a>
            )}
        </div>

        {/* Status Bar when connected — Locked until Admin explicitly logs out database */}
        {sheetConnected && workspaceConfig ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center p-4 bg-[#f0fdf4] dark:bg-emerald-950/30 border-2 border-[#15803d] dark:border-emerald-700">
              <div className="lg:col-span-6 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#15803d] dark:text-emerald-300 flex items-center gap-1">
                    <CheckCircle2 className="w-3.5 h-3.5" />
                    Google Sheet Terhubung &amp; Tersimpan Otomatis
                  </span>
                  <span className="px-1.5 py-0.5 bg-white dark:bg-[#0D1117] border border-[#15803d] dark:border-emerald-700 font-mono text-[10px] font-bold uppercase text-[#15803d] dark:text-emerald-300">
                    {connectorSource === 'env'
                      ? 'Permanen ENV Server'
                      : 'Terkunci Sampai Admin Logout DB'}
                  </span>
                </div>
                <div className="font-bold text-sm text-[#111113] dark:text-[#F3F1EC] truncate">
                  {workspaceConfig.spreadsheetTitle}
                </div>
                <div className="font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 truncate">
                  ID: {workspaceConfig.spreadsheetId} · Tarik terakhir:{' '}
                  {workspaceConfig.lastSyncedAt
                    ? formatIndonesiaTimeWithSeconds(workspaceConfig.lastSyncedAt)
                    : 'Baru dimuat'}
                </div>
                <p className="text-[11px] text-[#15803d] dark:text-emerald-300/90 pt-0.5">
                  Link database tidak perlu dimasukkan ulang saat login/refresh. Koneksi tetap aktif sampai Admin menekan tombol <strong>Logout Database Sheet</strong>.
                </p>
              </div>

              <div className="lg:col-span-6 flex flex-wrap items-center justify-start lg:justify-end gap-2">
                <label className="min-h-[42px] inline-flex items-center gap-2 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={workspaceConfig.autoPullEnabled}
                    onChange={(e) => onToggleAutoPull(e.target.checked)}
                    className="w-4 h-4 accent-[#d35400]"
                  />
                  Auto-Refresh Real-Time
                </label>

                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleManualRefresh}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] cursor-pointer disabled:opacity-50"
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                  Tarik Terbaru
                </button>

                <button
                  type="button"
                  onClick={() => setShowScriptCode((prev) => !prev)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#3B4659] cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  {showScriptCode ? 'Tutup Script' : 'Script Code.gs'}
                </button>

                {connectorSource !== 'env' && (
                  <button
                    type="button"
                    disabled={connectBusy}
                    onClick={() => setConfirmDisconnectSheet((prev) => !prev)}
                    className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#b91c1c] bg-white dark:bg-[#161B22] font-mono text-[11px] font-bold uppercase tracking-wider text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    Logout Database Sheet
                  </button>
                )}
              </div>
            </div>

            {confirmDisconnectSheet && connectorSource !== 'env' && (
              <div className="p-3.5 bg-[#fef2f2] dark:bg-red-950/50 border-2 border-[#b91c1c] dark:border-red-700 text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                <div className="text-[#991b1b] dark:text-red-200 font-semibold">
                  Konfirmasi Logout Database Google Sheet? Koneksi akan diputus dan Admin harus memasukkan link Sheet baru lagi.
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={connectBusy}
                    onClick={async () => {
                      setConnectBusy(true);
                      try {
                        await onDisconnectScriptUrl();
                        setScriptUrlInput('');
                        setConfirmDisconnectSheet(false);
                        setConnectNotice('Database Google Sheet telah di-logout oleh Admin.');
                      } finally {
                        setConnectBusy(false);
                      }
                    }}
                    className="min-h-[38px] px-3.5 py-1.5 bg-[#b91c1c] text-white font-display uppercase tracking-wider text-[11px] font-bold hover:bg-[#111113] cursor-pointer disabled:opacity-50"
                  >
                    {connectBusy ? 'Memutus...' : 'Ya, Logout Database'}
                  </button>
                  <button
                    type="button"
                    disabled={connectBusy}
                    onClick={() => setConfirmDisconnectSheet(false)}
                    className="min-h-[38px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-display uppercase tracking-wider text-[11px] font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}

            {workspaceConfig.supportsSplitLeaveTabs === false && (
              <div className="p-3.5 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-600 text-xs space-y-2">
                <div className="font-bold text-[#d35400] dark:text-[#fb923c]">
                  Apps Script Google Sheet Masih Versi Lama — Tab Surat_Izin &amp; Dinas_Luar Belum Aktif
                </div>
                <p className="text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">
                  Saat ini data Surat Izin &amp; Dinas Luar baru tersimpan sementara di tab <strong>Pengaturan</strong> (baris <code className="font-mono">leave_requests_json</code>). Untuk memunculkan tab terpisah <strong>Surat_Izin</strong> dan <strong>Dinas_Luar</strong>:
                </p>
                <ol className="list-decimal pl-4 space-y-1 text-[#111113]/85 dark:text-[#F3F1EC]/85">
                  <li>Klik <strong>Salin Script Terbaru</strong> di bawah, lalu buka Google Sheet Anda → <strong>Ekstensi → Apps Script</strong>.</li>
                  <li>Hapus semua kode lama, <strong>Tempel</strong> kode baru, lalu tekan <strong>Simpan (Ctrl+S)</strong>.</li>
                  <li>Klik <strong>Terapkan → Kelola deployment → ikon pensil (Edit) → Versi: &ldquo;Versi baru&rdquo; → Terapkan</strong> (agar link <code className="font-mono">/exec</code> tetap sama).</li>
                  <li>Kembali ke sini lalu klik <strong>Sinkron Surat Izin &amp; Dinas Luar</strong>.</li>
                </ol>
                <div className="flex flex-wrap gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleCopyScript}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#d35400] text-white font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-[#111113] cursor-pointer"
                  >
                    {copiedScript ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedScript ? 'Script Terbaru Tersalin!' : 'Salin Script Terbaru (Code.gs)'}
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowScriptCode(true)}
                    className="min-h-[36px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                  >
                    <Code2 className="w-3.5 h-3.5" />
                    Lihat Kode Script
                  </button>
                </div>
              </div>
            )}

            {/* Permanent Server ENV Helper (optional for Cloud Run / Netlify) */}
            {activeScriptUrl && connectorSource !== 'env' && (
              <div className="p-3.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-xs space-y-2">
                <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Opsional (ENV Permanen Cloud Run / Netlify):
                </div>
                <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  Agar koneksi tetap permanen bahkan saat server di-redeploy ulang, simpan 1 baris Environment Variable ini di pengaturan hosting Anda:
                </p>
                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                  <code className="flex-1 px-3 py-2 bg-white dark:bg-[#0D1117] border border-[#111113] dark:border-[#3B4659] font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC] break-all">
                    GOOGLE_SHEET_WEBAPP_URL={activeScriptUrl}
                  </code>
                  <button
                    type="button"
                    onClick={handleCopyEnvLine}
                    className="min-h-[38px] inline-flex items-center justify-center gap-1.5 px-3 py-1.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#d35400] cursor-pointer shrink-0"
                  >
                    {copiedEnvLine ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    {copiedEnvLine ? 'Tersalin' : 'Salin ENV'}
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="p-4 bg-[#fff7ed] dark:bg-amber-950/35 border-2 border-[#d35400] dark:border-amber-700 text-xs space-y-1.5">
            <div className="font-bold text-[#d35400] dark:text-[#fb923c] flex items-center gap-1.5">
              <Unplug className="w-4 h-4" />
              Google Sheet Belum Terhubung
            </div>
            <p className="text-[#111113]/85 dark:text-[#F3F1EC]/85">
              Ikuti 2 langkah singkat di bawah: salin script ke Google Sheet Anda, lalu tempel link Web App (<code className="font-mono font-bold">/exec</code>) sekali saja untuk langsung menjadikan Google Sheet sebagai database web ini.
            </p>
          </div>
        )}

        {/* Step 1 & Step 2: Only shown when Google Sheet is NOT connected (until Admin logs out DB) */}
        {!sheetConnected && (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4">
            {/* Step 1: Copy Apps Script */}
            <div className="lg:col-span-6 p-4 bg-[#F8F7F4] dark:bg-[#1E2530] border-2 border-[#111113] dark:border-[#3B4659] space-y-3 text-xs">
              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                Langkah 1 · Pasang Script di Google Sheet Anda
              </div>
              <ol className="list-decimal pl-4 space-y-1.5 text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">
                <li>
                  Buka Google Sheet baru atau milik Anda, lalu klik menu <strong>Ekstensi (Extensions) → Apps Script</strong>.
                </li>
                <li>
                  Hapus seluruh isi editor, lalu <strong>Tempel (Paste)</strong> script di bawah dan tekan <strong>Simpan (Ctrl+S)</strong>.
                </li>
                <li>
                  Klik <strong>Terapkan (Deploy) → Deployment Baru</strong>, pilih jenis <strong>Aplikasi Web (Web App)</strong>:
                  <br />• Jalankan sebagai (<em>Execute as</em>): <strong>Saya (Me)</strong>
                  <br />• Yang memiliki akses (<em>Who has access</em>): <strong>Siapa saja (Anyone)</strong>
                </li>
                <li>
                  Klik <strong>Terapkan (Deploy)</strong>, beri izin akses Google sekali saja, lalu <strong>Salin URL Web App</strong> yang berakhiran <code className="font-mono font-bold">/exec</code>.
                </li>
              </ol>

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  onClick={handleCopyScript}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-4 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] transition-colors cursor-pointer"
                >
                  {copiedScript ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                  {copiedScript ? 'Script Tersalin!' : 'Salin Script Google Sheet (Code.gs)'}
                </button>

                <button
                  type="button"
                  onClick={() => setShowScriptCode((prev) => !prev)}
                  className="min-h-[42px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                >
                  <Code2 className="w-3.5 h-3.5" />
                  {showScriptCode ? 'Sembunyikan Kode' : 'Lihat Kode Script'}
                </button>
              </div>
            </div>

            {/* Step 2: Paste Web App URL */}
            <form
              onSubmit={handleConnectSubmit}
              className="lg:col-span-6 p-4 bg-white dark:bg-[#0D1117] border-2 border-[#111113] dark:border-[#3B4659] space-y-3 text-xs flex flex-col justify-between"
            >
              <div className="space-y-3">
                <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                  Langkah 2 · Tempel Link Web App (/exec) di Sini
                </div>
                <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
                  Tidak perlu login akun Google di website ini. Cukup tempel link Web App dari Langkah 1, lalu sistem akan otomatis membuat 7 tab database (<code className="font-mono">{TAB_PEGAWAI}</code>, <code className="font-mono">{TAB_ABSENSI}</code>, <code className="font-mono">{TAB_ASESMEN}</code>, <code className="font-mono">{TAB_SURAT_IZIN}</code>, <code className="font-mono">{TAB_DINAS_LUAR}</code>, <code className="font-mono">{TAB_AKUN_HR}</code>, <code className="font-mono">{TAB_PENGATURAN}</code>).
                </p>
                <div>
                  <label className="block v1-label mb-1">
                    URL Web App Google Apps Script
                  </label>
                  <input
                    type="url"
                    value={scriptUrlInput}
                    onChange={(e) => setScriptUrlInput(e.target.value)}
                    placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                    className="w-full min-h-[44px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                    required
                  />
                </div>
              </div>

              <button
                type="submit"
                disabled={connectBusy || !scriptUrlInput.trim()}
                className="w-full min-h-[44px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#15803d] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer disabled:opacity-50"
              >
                <Link2 className="w-4 h-4" />
                {connectBusy ? 'Menghubungkan & Memverifikasi Sheet...' : 'Hubungkan & Jadikan Database'}
              </button>
            </form>
          </div>
        )}

        {/* Expandable Script Preview Box */}
        {showScriptCode && (
          <div className="border-2 border-[#111113] dark:border-[#3B4659] bg-[#111113] text-[#F8F7F4]">
            <div className="px-3.5 py-2 border-b border-white/15 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#fb923c]">
                Code.gs — Google Apps Script Database Backend
              </span>
              <button
                type="button"
                onClick={handleCopyScript}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#d35400] text-white font-mono text-[10px] font-bold uppercase tracking-wider hover:bg-white hover:text-[#111113] cursor-pointer"
              >
                {copiedScript ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                {copiedScript ? 'Tersalin' : 'Salin Semua'}
              </button>
            </div>
            <pre className="p-3.5 text-[11px] font-mono overflow-x-auto max-h-80 leading-relaxed select-all">
              {GOOGLE_APPS_SCRIPT_CODE}
            </pre>
          </div>
        )}

        {connectError && (
          <div className="p-3 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs text-[#b91c1c] dark:text-red-300">
            {connectError}
          </div>
        )}

        {connectNotice && (
          <div className="p-3 bg-[#f0fdf4] dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-xs text-[#15803d] dark:text-emerald-300 flex items-center gap-2 font-semibold">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{connectNotice}</span>
          </div>
        )}
      </div>

      {/* Admin-Only HR Access Checklist from Existing Employees + Optional Manual Accounts */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
            <div className="flex items-start gap-2">
              <UserCheck className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-1" />
              <div>
                <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Akses Staf HR · Ceklis dari Data Pegawai
                </h3>
                <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                  Cukup ceklis pegawai yang sudah diinput untuk langsung memberi akses login Staf HR (login bawaan memakai NIP / Citizen ID sebagai Username &amp; Password).
                </p>
              </div>
            </div>
            <span className="px-2.5 py-1 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-[11px] font-bold text-[#d35400] dark:text-[#fb923c] shrink-0">
              {activeEmployeeHrCount} / {employees.length} PEGAWAI HR
            </span>
          </div>

          {/* Search & Filter Bar for Employee HR Checklist */}
          <div className="flex flex-col sm:flex-row gap-2 text-xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-[#111113]/50 dark:text-[#F3F1EC]/50 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={hrSearchQuery}
                onChange={(e) => setHrSearchQuery(e.target.value)}
                placeholder="Cari nama atau NIP pegawai..."
                disabled={!sheetConnected}
                className="w-full min-h-[40px] pl-8 pr-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
              />
            </div>
            <div className="grid grid-cols-3 border border-[#111113] dark:border-[#3B4659] shrink-0">
              {(
                [
                  { id: 'all', label: 'Semua' },
                  { id: 'hr_only', label: 'Aktif HR' },
                  { id: 'non_hr', label: 'Belum HR' },
                ] as const
              ).map((tab, idx) => (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setHrFilterMode(tab.id)}
                  className={`min-h-[40px] px-2.5 py-1.5 font-mono text-[10px] uppercase font-bold cursor-pointer transition-colors ${
                    idx > 0 ? 'border-l border-[#111113] dark:border-[#3B4659]' : ''
                  } ${
                    hrFilterMode === tab.id
                      ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white'
                      : 'bg-white dark:bg-[#161B22] text-[#111113]/70 dark:text-[#F3F1EC]/70'
                  }`}
                >
                  {tab.label}
                </button>
              ))}
            </div>
          </div>

          {accountErr && (
            <div className="p-2.5 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs text-[#b91c1c] dark:text-red-300">
              {accountErr}
            </div>
          )}
          {accountMsg && (
            <div className="p-2.5 bg-[#f0fdf4] dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-xs text-[#15803d] dark:text-emerald-300 font-medium">
              {accountMsg}
            </div>
          )}

          {/* Employee Checklist Table */}
          <div className="border border-[#111113] dark:border-[#3B4659] overflow-x-auto max-h-[380px] overflow-y-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead className="sticky top-0 z-10">
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3 w-14 text-center">HR</th>
                  <th className="py-2.5 px-3">Pegawai &amp; NIP</th>
                  <th className="py-2.5 px-3">Jabatan</th>
                  <th className="py-2.5 px-3 text-right">Status &amp; Password</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {!sheetConnected ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Hubungkan link Google Sheet terlebih dahulu untuk menceklis staf HR dari data pegawai.
                    </td>
                  </tr>
                ) : employees.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-6 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada data pegawai yang diinput. Tambahkan pegawai di menu <strong>Pegawai &amp; Kode Etik</strong> terlebih dahulu, lalu ceklis di sini.
                    </td>
                  </tr>
                ) : filteredEmployeesForHr.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-5 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Tidak ada pegawai yang cocok dengan pencarian/filter saat ini.
                    </td>
                  </tr>
                ) : (
                  filteredEmployeesForHr.map((emp) => {
                    const linkedAcc = employeeHrMap.get(emp.id);
                    const isHrActive = Boolean(linkedAcc && linkedAcc.active);
                    const isBusy = togglingEmployeeId === emp.id;
                    const rankTitle =
                      RANKS.find((r) => r.id === emp.rankId)?.title ?? emp.rankId;
                    const isEditingPw = editingPassEmpId === emp.id;

                    return (
                      <tr
                        key={emp.id}
                        className={`transition-colors ${
                          isHrActive
                            ? 'bg-[#f0fdf4]/70 dark:bg-emerald-950/20'
                            : 'hover:bg-[#F8F7F4]/60 dark:hover:bg-[#1E2530]/60'
                        }`}
                      >
                        <td className="py-2.5 px-3 text-center align-middle">
                          <label className="inline-flex items-center justify-center min-w-[36px] min-h-[36px] cursor-pointer">
                            <input
                              type="checkbox"
                              checked={isHrActive}
                              disabled={isBusy}
                              onChange={(e) =>
                                handleToggleEmployeeChecklist(emp, e.target.checked)
                              }
                              aria-label={`Jadikan ${emp.fullName} sebagai Staf HR`}
                              className="w-5 h-5 accent-[#d35400] cursor-pointer disabled:opacity-50"
                            />
                          </label>
                        </td>
                        <td className="py-2.5 px-3">
                          <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                            {emp.fullName}
                          </div>
                          <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                            NIP: {emp.nip}
                          </div>
                        </td>
                        <td className="py-2.5 px-3 text-[#111113]/80 dark:text-[#F3F1EC]/80">
                          {rankTitle}
                        </td>
                        <td className="py-2.5 px-3 text-right">
                          {isBusy ? (
                            <span className="font-mono text-[10px] uppercase text-[#d35400] dark:text-[#fb923c] font-bold">
                              Menyimpan...
                            </span>
                          ) : isHrActive ? (
                            <div className="flex flex-col items-end gap-1.5">
                              <div className="flex items-center gap-1.5 flex-wrap justify-end">
                                <span className="px-2 py-0.5 bg-[#f0fdf4] dark:bg-emerald-950/60 border border-[#15803d] dark:border-emerald-700 font-mono text-[10px] font-bold uppercase text-[#15803d] dark:text-emerald-300">
                                  AKTIF HR
                                </span>
                                <button
                                  type="button"
                                  onClick={() => {
                                    if (isEditingPw) {
                                      setEditingPassEmpId(null);
                                      setCustomEmpHrPass('');
                                    } else {
                                      setEditingPassEmpId(emp.id);
                                      setCustomEmpHrPass('');
                                    }
                                  }}
                                  className="px-2 py-0.5 border border-[#111113]/40 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer"
                                >
                                  {isEditingPw ? 'Batal' : 'Ubah Pass'}
                                </button>
                              </div>
                              <div className="font-mono text-[10px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                                User: <strong>{linkedAcc?.username || emp.nip.toLowerCase()}</strong>
                              </div>
                              {isEditingPw && (
                                <div className="flex items-center gap-1 mt-1">
                                  <input
                                    type="password"
                                    value={customEmpHrPass}
                                    onChange={(e) => setCustomEmpHrPass(e.target.value)}
                                    placeholder="Pass baru (min. 4)"
                                    className="w-32 px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC]"
                                  />
                                  <button
                                    type="button"
                                    onClick={() => handleSaveCustomEmpHrPassword(emp)}
                                    className="px-2 py-1 bg-[#111113] dark:bg-[#ea6c1f] text-white font-mono text-[10px] font-bold uppercase cursor-pointer"
                                  >
                                    Simpan
                                  </button>
                                </div>
                              )}
                            </div>
                          ) : (
                            <span className="font-mono text-[10px] uppercase text-[#111113]/45 dark:text-[#F3F1EC]/45">
                              Pegawai Biasa
                            </span>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>

          {/* Collapsible Manual HR Accounts (Optional fallback for non-employee accounts) */}
          <div className="border-t border-[#111113]/20 dark:border-[#3B4659] pt-3">
            <button
              type="button"
              onClick={() => setShowManualHrSection((prev) => !prev)}
              className="w-full flex items-center justify-between gap-2 text-left font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer py-1"
            >
              <span className="inline-flex items-center gap-1.5">
                <UserPlus className="w-3.5 h-3.5" />
                Kelola Akun Manual / Admin Tambahan ({manualOnlyHrAccounts.length})
              </span>
              {showManualHrSection ? (
                <ChevronUp className="w-4 h-4 shrink-0" />
              ) : (
                <ChevronDown className="w-4 h-4 shrink-0" />
              )}
            </button>

            {showManualHrSection && (
              <div className="mt-3 space-y-3">
                <form
                  onSubmit={handleAddAccountSubmit}
                  className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs"
                >
                  <input
                    type="text"
                    value={newUsername}
                    onChange={(e) => setNewUsername(e.target.value)}
                    placeholder="Username (cth: hr.sarah)"
                    disabled={!sheetConnected}
                    className="sm:col-span-3 min-h-[42px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                    required
                  />
                  <input
                    type="text"
                    value={newDisplayName}
                    onChange={(e) => setNewDisplayName(e.target.value)}
                    placeholder="Nama Lengkap"
                    disabled={!sheetConnected}
                    className="sm:col-span-3 min-h-[42px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                    required
                  />
                  <input
                    type="password"
                    value={newPassword}
                    onChange={(e) => setNewPassword(e.target.value)}
                    placeholder="Password (min. 6)"
                    disabled={!sheetConnected}
                    className="sm:col-span-3 min-h-[42px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                    required
                  />
                  <select
                    value={newRole}
                    onChange={(e) => setNewRole(e.target.value as 'hr' | 'admin')}
                    disabled={!sheetConnected}
                    className="sm:col-span-1 min-h-[42px] sm:min-h-[38px] px-2 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                  >
                    <option value="hr">HR</option>
                    <option value="admin">Admin</option>
                  </select>
                  <button
                    type="submit"
                    disabled={accountBusy || !sheetConnected}
                    className="sm:col-span-2 min-h-[42px] sm:min-h-[38px] px-3 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                  >
                    {accountBusy ? '...' : '+ Tambah'}
                  </button>
                </form>

                {manualOnlyHrAccounts.length > 0 && (
                  <div className="border border-[#111113] dark:border-[#3B4659] overflow-x-auto">
                    <table className="w-full text-left border-collapse text-xs">
                      <thead>
                        <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                          <th className="py-2 px-3">Username</th>
                          <th className="py-2 px-3">Nama</th>
                          <th className="py-2 px-3">Peran</th>
                          <th className="py-2 px-3">Status</th>
                          <th className="py-2 px-3 text-right">Aksi</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                        {manualOnlyHrAccounts.map((acc) => (
                          <tr key={acc.id} className="hover:bg-[#F8F7F4]/60 dark:hover:bg-[#1E2530]/60">
                            <td className="py-2 px-3 font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                              {acc.username}
                            </td>
                            <td className="py-2 px-3 text-[#111113] dark:text-[#F3F1EC]">{acc.displayName}</td>
                            <td className="py-2 px-3 font-mono uppercase text-[11px] font-semibold text-[#111113] dark:text-[#F3F1EC]">
                              {acc.role}
                            </td>
                            <td className="py-2 px-3">
                              <button
                                type="button"
                                onClick={() => onToggleHrAccountActive(acc)}
                                className={`px-2 py-1 font-mono text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
                                  acc.active
                                    ? 'bg-[#f0fdf4] dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-[#15803d] dark:text-emerald-300'
                                    : 'bg-[#F8F7F4] dark:bg-[#1E2530] border-[#111113]/40 dark:border-[#3B4659] text-[#111113]/60 dark:text-[#F3F1EC]/60'
                                }`}
                              >
                                {acc.active ? 'Aktif' : 'Nonaktif'}
                              </button>
                            </td>
                            <td className="py-2 px-3 text-right">
                              <button
                                type="button"
                                onClick={() => onDeleteHrAccount(acc.id)}
                                className="p-2 text-[#111113]/50 dark:text-[#F3F1EC]/50 hover:text-[#b91c1c] dark:hover:text-red-400 cursor-pointer"
                                title="Hapus akun"
                              >
                                <Trash2 className="w-4 h-4" />
                              </button>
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
        </div>

        {/* Admin Password Settings & Global Session Reset */}
        <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
            <KeyRound className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
            <div>
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Keamanan Password &amp; Reset Sesi
              </h3>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                Hanya Admin yang dapat mengubah link database dan mereset sesi perangkat lain.
              </p>
            </div>
          </div>

          {hasEnvAdminPasscode ? (
            <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80">
              Password Admin utama saat ini diatur melalui variabel lingkungan{' '}
              <code className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">ADMIN_PASSCODE</code> pada pengaturan Secrets server / Netlify.
            </div>
          ) : (
            <form onSubmit={handleAdminPwSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block v1-label mb-1">Password Admin Saat Ini</label>
                <input
                  type="password"
                  value={curAdminPw}
                  onChange={(e) => setCurAdminPw(e.target.value)}
                  disabled={!sheetConnected}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                  required
                />
              </div>
              <div>
                <label className="block v1-label mb-1">
                  Password Admin Baru (Min. 8 Karakter)
                </label>
                <input
                  type="password"
                  value={nextAdminPw}
                  onChange={(e) => setNextAdminPw(e.target.value)}
                  disabled={!sheetConnected}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC] disabled:opacity-50"
                  required
                />
              </div>

              {adminPwErr && (
                <div className="p-2.5 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-[#b91c1c] dark:text-red-300">
                  {adminPwErr}
                </div>
              )}
              {adminPwMsg && (
                <div className="p-2.5 bg-[#f0fdf4] dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-[#15803d] dark:text-emerald-300">
                  {adminPwMsg}
                </div>
              )}

              <button
                type="submit"
                disabled={!sheetConnected}
                className="w-full min-h-[44px] py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                Perbarui Password Admin
              </button>
            </form>
          )}

          {/* Session Lock & Global Reset */}
          <div className="pt-4 border-t-2 border-[#111113]/20 dark:border-[#3B4659] space-y-2.5">
            <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#b91c1c] dark:text-red-400">
              Kontrol Sesi &amp; Reset Paksa (Khusus Admin)
            </div>
            <p className="text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 leading-relaxed">
              Gunakan tombol ini untuk memutus seluruh sesi Admin &amp; Staf HR yang sedang aktif di semua kota/perangkat sekaligus.
            </p>
            {!confirmResetSessions ? (
              <button
                type="button"
                disabled={!sheetConnected}
                onClick={() => setConfirmResetSessions(true)}
                className="w-full min-h-[44px] py-2.5 px-3 border-2 border-[#b91c1c] dark:border-red-600 bg-[#fef2f2] dark:bg-red-950/40 text-[#b91c1c] dark:text-red-300 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                Reset Semua Sesi Aktif Sekarang
              </button>
            ) : (
              <div className="p-3 bg-[#fef2f2] dark:bg-red-950/60 border-2 border-[#b91c1c] dark:border-red-700 space-y-2.5 text-xs">
                <div className="font-bold text-[#991b1b] dark:text-red-200">
                  Konfirmasi Reset Semua Sesi? Seluruh perangkat HR &amp; Admin akan keluar ke terminal Absensi Goverment dan wajib login ulang.
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={resetSessionsBusy}
                    onClick={async () => {
                      setResetSessionsBusy(true);
                      try {
                        await onResetAllSessions();
                      } finally {
                        setResetSessionsBusy(false);
                        setConfirmResetSessions(false);
                      }
                    }}
                    className="flex-1 min-h-[40px] px-3 py-2 bg-[#b91c1c] text-white font-display uppercase tracking-wider font-bold hover:bg-[#7f1d1d] cursor-pointer disabled:opacity-50"
                  >
                    {resetSessionsBusy ? 'Mereset...' : 'Ya, Reset Semua Sesi'}
                  </button>
                  <button
                    type="button"
                    disabled={resetSessionsBusy}
                    onClick={() => setConfirmResetSessions(false)}
                    className="min-h-[40px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[11px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Interactive Live Spreadsheet Editor */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
        <div className="px-4 py-3 border-b-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSheetTab('pegawai')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'pegawai'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_PEGAWAI} ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('absensi')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'absensi'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_ABSENSI} ({attendanceLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('asesmen')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'asesmen'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_ASESMEN} ({assessments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('surat_izin')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'surat_izin'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_SURAT_IZIN} ({suratIzinList.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('dinas_luar')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'dinas_luar'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_DINAS_LUAR} ({dinasLuarList.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('akun_hr')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'akun_hr'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_AKUN_HR} ({hrAccounts.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('pengaturan')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'pengaturan'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_PENGATURAN}
            </button>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {sheetConnected && onSyncLeaveRequestsToSheet && (
              <button
                type="button"
                disabled={syncingLeaveTab || syncing}
                onClick={async () => {
                  setConnectError(null);
                  setConnectNotice(null);
                  setSyncingLeaveTab(true);
                  try {
                    const res = await onSyncLeaveRequestsToSheet();
                    if (!res.ok) {
                      setConnectError(res.error || 'Gagal menyinkronkan Surat Izin & Dinas Luar ke Google Sheet.');
                    } else if (res.tabWarning) {
                      setConnectError(res.tabWarning);
                    } else {
                      setConnectNotice(
                        `Berhasil! ${res.suratIzinCount ?? 0} data tersimpan ke tab ${TAB_SURAT_IZIN} dan ${res.dinasLuarCount ?? 0} data tersimpan ke tab ${TAB_DINAS_LUAR} di Google Sheet.`
                      );
                    }
                  } catch (err) {
                    setConnectError(
                      err instanceof Error ? err.message : 'Gagal menyinkronkan Surat Izin & Dinas Luar.'
                    );
                  } finally {
                    setSyncingLeaveTab(false);
                  }
                }}
                className="min-h-[36px] px-3 py-1 border border-[#d35400] bg-[#fff7ed] dark:bg-amber-950/40 font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c] hover:bg-[#d35400] hover:text-white cursor-pointer disabled:opacity-50"
              >
                {syncingLeaveTab ? 'Menyimpan...' : 'Sinkron Surat Izin & Dinas Luar'}
              </button>
            )}
            {sheetConnected && (
              <button
                type="button"
                disabled={syncing}
                onClick={async () => {
                  setConnectError(null);
                  setConnectNotice(null);
                  try {
                    const result = await onPushReplaceAllToSheet();
                    if (result && result.warning) {
                      setConnectError(result.warning);
                    } else {
                      setConnectNotice('Seluruh 7 tab database (termasuk Surat_Izin & Dinas_Luar terpisah) berhasil disinkronkan ulang ke Google Sheet.');
                    }
                  } catch (err) {
                    setConnectError(
                      err instanceof Error ? err.message : 'Gagal menulis ulang Google Sheet.'
                    );
                  }
                }}
                className="min-h-[36px] px-3 py-1 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer disabled:opacity-50"
              >
                Tulis Ulang Semua Tab Sheet
              </button>
            )}
          </div>
        </div>

        {activeSheetTab === 'pegawai' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">{PEGAWAI_HEADERS[1]} / Citizen ID</th>
                  <th className="py-2.5 px-3">{PEGAWAI_HEADERS[2]}</th>
                  <th className="py-2.5 px-3">Jabatan</th>
                  <th className="py-2.5 px-3">Divisi</th>
                  <th className="py-2.5 px-3 text-right">Masa (Hari)</th>
                  <th className="py-2.5 px-3 text-right">Jam Duty</th>
                  <th className="py-2.5 px-3 text-right">Etik</th>
                  <th className="py-2.5 px-3">Status SP</th>
                  <th className="py-2.5 px-3">Catatan HR</th>
                  <th className="py-2.5 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {employees.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada baris pegawai di Google Sheet.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => {
                    const isEditing = editingRowId === emp.id && draftEmployee;
                    return (
                      <tr key={emp.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                        <td className="py-2 px-3 font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75">
                          {isEditing ? (
                            <div className="space-y-1 min-w-[115px]">
                              <input
                                type="text"
                                value={draftEmployee.nip}
                                onChange={(e) =>
                                  setDraftEmployee({
                                    ...draftEmployee,
                                    nip: e.target.value.toUpperCase(),
                                  })
                                }
                                placeholder="NIP"
                                className="w-full min-h-[30px] px-1.5 py-0.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC]"
                              />
                              <input
                                type="text"
                                value={draftEmployee.citizenId || ''}
                                onChange={(e) =>
                                  setDraftEmployee({
                                    ...draftEmployee,
                                    citizenId: e.target.value.toUpperCase(),
                                  })
                                }
                                placeholder="Citizen ID"
                                className="w-full min-h-[30px] px-1.5 py-0.5 border border-[#111113]/60 dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[11px] text-[#111113] dark:text-[#F3F1EC]"
                              />
                            </div>
                          ) : (
                            <div className="space-y-0.5">
                              <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">{emp.nip}</div>
                              <div className="text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/60">
                                CID: {emp.citizenId || '—'}
                              </div>
                            </div>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isEditing ? (
                            <input
                              type="text"
                              value={draftEmployee.fullName}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  fullName: e.target.value,
                                })
                              }
                              className="w-full min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            />
                          ) : (
                            <span className="font-semibold text-[#111113] dark:text-[#F3F1EC]">{emp.fullName}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isEditing ? (
                            <select
                              value={draftEmployee.rankId}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  rankId: e.target.value as EmployeeRecord['rankId'],
                                })
                              }
                              className="min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            >
                              {RANKS.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.title}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-[#111113]/80 dark:text-[#F3F1EC]/80">{emp.rankId}</span>
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isEditing ? (
                            <select
                              value={draftEmployee.departmentId ?? ''}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  departmentId: (e.target.value || null) as DepartmentId | null,
                                })
                              }
                              className="min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            >
                              <option value="">— Kosong —</option>
                              {DEPARTMENTS.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.shortName}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-[#111113]/80 dark:text-[#F3F1EC]/80">
                              {emp.departmentId || '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={5000}
                              value={draftEmployee.activeDaysInRank}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  activeDaysInRank: Number(e.target.value) || 0,
                                })
                              }
                              className="w-16 min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-right font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            />
                          ) : (
                            emp.activeDaysInRank
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {isEditing ? (
                            <input
                              type="number"
                              step="0.25"
                              min={0}
                              max={168}
                              value={draftEmployee.weeklyDutyHours}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  weeklyDutyHours: Number(e.target.value) || 0,
                                })
                              }
                              className="w-16 min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-right font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            />
                          ) : (
                            emp.weeklyDutyHours.toFixed(2)
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono text-[#111113] dark:text-[#F3F1EC]">
                          {isEditing ? (
                            <input
                              type="number"
                              min={0}
                              max={500}
                              value={draftEmployee.ethicsDeductionPoints}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  ethicsDeductionPoints: Number(e.target.value) || 0,
                                })
                              }
                              className="w-16 min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-right font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            />
                          ) : (
                            emp.ethicsDeductionPoints
                          )}
                        </td>
                        <td className="py-2 px-3 text-[#111113] dark:text-[#F3F1EC]">
                          {isEditing ? (
                            <select
                              value={draftEmployee.activeSP}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  activeSP: e.target.value as EmployeeRecord['activeSP'],
                                })
                              }
                              className="min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            >
                              <option value="None">None</option>
                              <option value="SP1">SP1</option>
                              <option value="SP2">SP2</option>
                              <option value="SP3">SP3</option>
                            </select>
                          ) : (
                            <span className="font-mono font-semibold">{emp.activeSP}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 max-w-[200px] truncate">
                          {isEditing ? (
                            <input
                              type="text"
                              value={draftEmployee.notes}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  notes: e.target.value,
                                })
                              }
                              className="w-full min-h-[36px] px-2 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                            />
                          ) : (
                            <span className="text-[#111113]/65 dark:text-[#F3F1EC]/65">{emp.notes || '—'}</span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          {isEditing ? (
                            <div className="inline-flex items-center gap-1.5">
                              <button
                                type="button"
                                disabled={savingRow}
                                onClick={async () => {
                                  setSavingRow(true);
                                  setConnectError(null);
                                  try {
                                    await onSaveInlineEmployee(draftEmployee);
                                    setEditingRowId(null);
                                    setDraftEmployee(null);
                                  } catch (err) {
                                    setConnectError(
                                      err instanceof Error ? err.message : 'Gagal menyimpan baris.'
                                    );
                                  } finally {
                                    setSavingRow(false);
                                  }
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#15803d] text-white font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer disabled:opacity-50"
                              >
                                <Save className="w-3 h-3" />
                                {savingRow ? '...' : 'Simpan'}
                              </button>
                              <button
                                type="button"
                                disabled={savingRow}
                                onClick={() => {
                                  setEditingRowId(null);
                                  setDraftEmployee(null);
                                }}
                                className="px-2 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                              >
                                Batal
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRowId(emp.id);
                                setDraftEmployee({ ...emp });
                              }}
                              className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:text-[#d35400] dark:hover:text-[#fb923c] underline cursor-pointer py-1"
                            >
                              Edit Baris
                            </button>
                          )}
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSheetTab === 'absensi' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">NIP</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Tanggal</th>
                  <th className="py-2.5 px-3">Jam Masuk</th>
                  <th className="py-2.5 px-3">Jam Pulang</th>
                  <th className="py-2.5 px-3 text-right">Durasi (Jam)</th>
                  <th className="py-2.5 px-3">Status</th>
                  <th className="py-2.5 px-3">Metode Absensi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {attendanceLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada catatan absensi di Google Sheet.
                    </td>
                  </tr>
                ) : (
                  attendanceLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                      <td className="py-2 px-3 font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75">{log.nip}</td>
                      <td className="py-2 px-3 font-semibold text-[#111113] dark:text-[#F3F1EC]">
                        {log.employeeName}
                      </td>
                      <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                        {formatIndonesiaDateLabel(log.date)}
                      </td>
                      <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                        {formatIndonesiaTimeShort(log.clockInIso)}
                      </td>
                      <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                        {formatIndonesiaTimeShort(log.clockOutIso)}
                      </td>
                      <td className="py-2 px-3 text-right font-mono font-semibold text-[#111113] dark:text-[#F3F1EC]">
                        {log.durationHours.toFixed(2)}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-[11px]">
                        {log.status === 'on_duty' ? (
                          <span className="text-[#15803d] dark:text-emerald-400">SEDANG BERTUGAS</span>
                        ) : (
                          <span className="text-[#111113]/70 dark:text-[#F3F1EC]/70">SELESAI</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">{log.tapMethod}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSheetTab === 'asesmen' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">NIP</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Profil DISC</th>
                  <th className="py-2.5 px-3">Archetype</th>
                  <th className="py-2.5 px-3 text-right">Skor Akhir</th>
                  <th className="py-2.5 px-3">Divisi Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {assessments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada hasil asesmen di Google Sheet.
                    </td>
                  </tr>
                ) : (
                  assessments.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                      <td className="py-2 px-3 font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75">{a.nip}</td>
                      <td className="py-2 px-3 font-semibold text-[#111113] dark:text-[#F3F1EC]">{a.employeeName}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[#d35400] dark:text-[#fb923c]">
                        {a.discResult.profileCode}
                      </td>
                      <td className="py-2 px-3 text-[#111113] dark:text-[#F3F1EC]">{a.discResult.archetypeTitle}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {a.competencyScores.overall}/100
                      </td>
                      <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                        {a.recommendedDepartmentId ?? '—'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSheetTab === 'surat_izin' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">Sumber</th>
                  <th className="py-2.5 px-3">Nama Pegawai</th>
                  <th className="py-2.5 px-3">Jabatan</th>
                  <th className="py-2.5 px-3">Tanggal / Periode</th>
                  <th className="py-2.5 px-3">Alasan IC</th>
                  <th className="py-2.5 px-3">Alasan OOC</th>
                  <th className="py-2.5 px-3">Discord</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3">Diputuskan Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {suratIzinList.length === 0 ? (
                  <tr>
                    <td colSpan={9} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada data pada tab {TAB_SURAT_IZIN}.
                    </td>
                  </tr>
                ) : (
                  suratIzinList.map((lr) => (
                    <tr key={lr.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                      <td className="py-2 px-3 font-mono uppercase text-[10px] text-[#111113]/70 dark:text-[#F3F1EC]/70 whitespace-nowrap">
                        {lr.source === 'discord' ? 'DISCORD' : 'WEB'}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[#111113] dark:text-[#F3F1EC] whitespace-nowrap">
                        {lr.employeeName}
                      </td>
                      <td className="py-2 px-3 text-[#111113]/80 dark:text-[#F3F1EC]/80">
                        {lr.jobTitle || '-'}
                      </td>
                      <td className="py-2 px-3 font-mono whitespace-nowrap text-[#111113] dark:text-[#F3F1EC]">
                        {lr.dateLabel && lr.dateLabel !== '-'
                          ? lr.dateLabel
                          : lr.startDate && lr.endDate && lr.endDate !== lr.startDate
                          ? `${lr.startDate} s/d ${lr.endDate}`
                          : lr.startDate || '-'}
                      </td>
                      <td className="py-2 px-3 text-[#111113]/85 dark:text-[#F3F1EC]/85 max-w-[220px]">
                        {lr.reasonIc || '-'}
                      </td>
                      <td className="py-2 px-3 text-[#111113]/85 dark:text-[#F3F1EC]/85 max-w-[200px]">
                        {lr.reasonOoc || '-'}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 whitespace-nowrap">
                        {lr.discordUsername ? `@${lr.discordUsername}` : '-'}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 border font-mono text-[10px] font-bold ${
                            lr.status === 'approved'
                              ? 'border-[#15803d] bg-emerald-50 dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300'
                              : lr.status === 'rejected'
                              ? 'border-[#b91c1c] bg-red-50 dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300'
                              : 'border-[#d35400] bg-[#fff7ed] dark:bg-amber-950/50 text-[#d35400] dark:text-amber-300'
                          }`}
                        >
                          {lr.status === 'approved'
                            ? 'DISETUJUI'
                            : lr.status === 'rejected'
                            ? 'DITOLAK'
                            : 'MENUNGGU'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75 whitespace-nowrap">
                        {lr.decisionBy || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSheetTab === 'dinas_luar' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">Sumber</th>
                  <th className="py-2.5 px-3">Nama Pegawai</th>
                  <th className="py-2.5 px-3">Tanggal / Periode</th>
                  <th className="py-2.5 px-3">Tujuan Lokasi</th>
                  <th className="py-2.5 px-3">Tujuan Kunjungan</th>
                  <th className="py-2.5 px-3">Discord</th>
                  <th className="py-2.5 px-3 text-center">Status</th>
                  <th className="py-2.5 px-3">Diputuskan Oleh</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {dinasLuarList.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada data pada tab {TAB_DINAS_LUAR}.
                    </td>
                  </tr>
                ) : (
                  dinasLuarList.map((lr) => (
                    <tr key={lr.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                      <td className="py-2 px-3 font-mono uppercase text-[10px] text-[#111113]/70 dark:text-[#F3F1EC]/70 whitespace-nowrap">
                        {lr.source === 'discord' ? 'DISCORD' : 'WEB'}
                      </td>
                      <td className="py-2 px-3 font-semibold text-[#111113] dark:text-[#F3F1EC]">
                        {lr.employeeName}
                      </td>
                      <td className="py-2 px-3 font-mono whitespace-nowrap text-[#111113] dark:text-[#F3F1EC]">
                        {lr.dateLabel && lr.dateLabel !== '-'
                          ? lr.dateLabel
                          : lr.startDate && lr.endDate && lr.endDate !== lr.startDate
                          ? `${lr.startDate} s/d ${lr.endDate}`
                          : lr.startDate || '-'}
                      </td>
                      <td className="py-2 px-3 text-[#111113]/85 dark:text-[#F3F1EC]/85 max-w-[180px]">
                        {lr.location || '-'}
                      </td>
                      <td className="py-2 px-3 text-[#111113]/85 dark:text-[#F3F1EC]/85 max-w-[260px]">
                        {lr.reasonIc || '-'}
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/70 dark:text-[#F3F1EC]/70 whitespace-nowrap">
                        {lr.discordUsername ? `@${lr.discordUsername}` : '-'}
                      </td>
                      <td className="py-2 px-3 text-center whitespace-nowrap">
                        <span
                          className={`inline-block px-2 py-0.5 border font-mono text-[10px] font-bold ${
                            lr.status === 'approved'
                              ? 'border-[#15803d] bg-emerald-50 dark:bg-emerald-950/50 text-[#15803d] dark:text-emerald-300'
                              : lr.status === 'rejected'
                              ? 'border-[#b91c1c] bg-red-50 dark:bg-red-950/50 text-[#b91c1c] dark:text-red-300'
                              : 'border-[#d35400] bg-[#fff7ed] dark:bg-amber-950/50 text-[#d35400] dark:text-amber-300'
                          }`}
                        >
                          {lr.status === 'approved'
                            ? 'DISETUJUI'
                            : lr.status === 'rejected'
                            ? 'DITOLAK'
                            : 'MENUNGGU'}
                        </span>
                      </td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75 whitespace-nowrap">
                        {lr.decisionBy || '-'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}

        {activeSheetTab === 'pengaturan' && (
          <div className="p-4 sm:p-5 space-y-3 text-xs">
            <div className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113]/70 dark:text-[#F3F1EC]/70">
              Ringkasan Penyimpanan Pengaturan &amp; Bank Soal di Tab {TAB_PENGATURAN}
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
              <div className="p-3 border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117]">
                <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">
                  Auto-Refresh
                </div>
                <div className="font-mono font-bold mt-0.5">
                  {workspaceConfig?.autoPullEnabled ? 'AKTIF' : 'NONAKTIF'}
                </div>
              </div>
              <div className="p-3 border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117]">
                <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">
                  Bank Soal &amp; DISC
                </div>
                <div className="font-mono font-bold mt-0.5">
                  Tersimpan di Google Sheet
                </div>
              </div>
              <div className="p-3 border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117]">
                <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">
                  Cadangan Izin &amp; Dinas
                </div>
                <div className="font-mono font-bold mt-0.5">
                  {leaveRequests.length} data tersinkron
                </div>
              </div>
              <div className="p-3 border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117]">
                <div className="font-mono text-[10px] uppercase text-[#111113]/60 dark:text-[#F3F1EC]/60">
                  Total Tab Database
                </div>
                <div className="font-mono font-bold mt-0.5 text-[#15803d] dark:text-emerald-400">
                  7 Tab Terpisah
                </div>
              </div>
            </div>
            <p className="text-[#111113]/75 dark:text-[#F3F1EC]/75 leading-relaxed">
              Seluruh data portal tersimpan di Google Sheet Anda dalam 7 tab terpisah: <strong>{TAB_PEGAWAI}</strong>, <strong>{TAB_ABSENSI}</strong>, <strong>{TAB_ASESMEN}</strong>, <strong>{TAB_SURAT_IZIN}</strong>, <strong>{TAB_DINAS_LUAR}</strong>, <strong>{TAB_AKUN_HR}</strong>, dan <strong>{TAB_PENGATURAN}</strong> (termasuk Bank Soal Kompetensi, Blok DISC, sesi keamanan, dan pengaturan sinkronisasi).
            </p>
          </div>
        )}

        {activeSheetTab === 'akun_hr' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">ID Akun</th>
                  <th className="py-2.5 px-3">Username</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Peran</th>
                  <th className="py-2.5 px-3">Hash Password (scrypt)</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20 dark:divide-[#3B4659]">
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada akun HR pada tab {TAB_AKUN_HR}.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                      <td className="py-2 px-3 font-mono text-[#111113]/60 dark:text-[#F3F1EC]/60">{acc.id}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {acc.username}
                      </td>
                      <td className="py-2 px-3 text-[#111113] dark:text-[#F3F1EC]">{acc.displayName}</td>
                      <td className="py-2 px-3 font-mono uppercase text-[#111113] dark:text-[#F3F1EC]">{acc.role}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60 truncate max-w-[260px]">
                        {acc.passwordHash}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                        {acc.active ? 'YA' : 'TIDAK'}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
};
