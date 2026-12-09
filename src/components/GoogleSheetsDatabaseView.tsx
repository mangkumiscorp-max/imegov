import React, { useEffect, useState } from 'react';
import {
  ArrowDownToLine,
  ArrowUpFromLine,
  CheckCircle2,
  ExternalLink,
  FileSpreadsheet,
  KeyRound,
  RefreshCw,
  Save,
  Shield,
  Trash2,
  Unplug,
  UserPlus,
} from 'lucide-react';
import { DEPARTMENTS, RANKS } from '../data/handbookData';
import {
  diffPegawaiRowsWithEmployees,
  LiveSheetSnapshot,
  PEGAWAI_HEADERS,
  SPREADSHEET_TITLE,
  TAB_ABSENSI,
  TAB_AKUN_HR,
  TAB_ASESMEN,
  TAB_PEGAWAI,
} from '../services/googleWorkspaceSync';
import { SavedAssessmentSession } from './AssessmentView';
import { GoogleSignInButton } from './GoogleSignInButton';
import { getActiveFirebaseProjectInfo } from '../firebase';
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
  WorkspaceSheetConfig,
} from '../types/hr';

interface GoogleSheetsDatabaseViewProps {
  accessToken: string | null;
  connectedGoogleEmail?: string | null;
  driveAutoSyncConfirmed?: boolean;
  workspaceConfig: WorkspaceSheetConfig | null;
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  assessments: SavedAssessmentSession[];
  hrAccounts: HrAccountCredential[];
  liveSnapshot: LiveSheetSnapshot | null;
  syncing: boolean;
  hasPendingSync: boolean;
  hasEnvAdminPasscode: boolean;
  onConnectGoogleWorkspace: () => Promise<void>;
  onInitializeOrAttachSpreadsheet: () => void;
  onAttachCustomSpreadsheet?: (urlOrId: string) => void;
  onPushAllToSheets: () => void;
  onPullFromSheets: () => Promise<LiveSheetSnapshot | null>;
  onHydrateFromSheetReplace?: () => Promise<void>;
  onToggleAutoPull: (enabled: boolean) => Promise<void>;
  onApplyEmployeeUpdatesFromSheet: (
    updates: Array<{ employee: EmployeeRecord; fields: Partial<EmployeeRecord> }>
  ) => Promise<void>;
  onSaveInlineEmployeeAndPush: (updated: EmployeeRecord) => void;
  onCreateHrAccount: (payload: {
    username: string;
    displayName: string;
    password: string;
    role: 'hr' | 'admin';
  }) => Promise<void>;
  onToggleHrAccountActive: (account: HrAccountCredential) => Promise<void>;
  onDeleteHrAccount: (accountId: string) => Promise<void>;
  onChangeAdminPassword: (currentPassword: string, newPassword: string) => Promise<void>;
  onResetAllSessions: () => Promise<void>;
}

export const GoogleSheetsDatabaseView: React.FC<GoogleSheetsDatabaseViewProps> = ({
  accessToken,
  connectedGoogleEmail,
  driveAutoSyncConfirmed = false,
  workspaceConfig,
  employees,
  attendanceLogs,
  assessments,
  hrAccounts,
  liveSnapshot,
  syncing,
  hasPendingSync,
  hasEnvAdminPasscode,
  onConnectGoogleWorkspace,
  onInitializeOrAttachSpreadsheet,
  onAttachCustomSpreadsheet,
  onPushAllToSheets,
  onPullFromSheets,
  onHydrateFromSheetReplace,
  onToggleAutoPull,
  onApplyEmployeeUpdatesFromSheet,
  onSaveInlineEmployeeAndPush,
  onCreateHrAccount,
  onToggleHrAccountActive,
  onDeleteHrAccount,
  onChangeAdminPassword,
  onResetAllSessions,
}) => {
  const [activeSheetTab, setActiveSheetTab] = useState<
    'pegawai' | 'absensi' | 'asesmen' | 'akun_hr'
  >('pegawai');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [draftEmployee, setDraftEmployee] = useState<EmployeeRecord | null>(null);
  const [pullNotice, setPullNotice] = useState<string | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);
  const [customSheetInput, setCustomSheetInput] = useState('');
  const [showSwitchSheet, setShowSwitchSheet] = useState(false);

  // HR Account & Password creation state (Admin-only)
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

  const detectedDiffs = liveSnapshot
    ? diffPegawaiRowsWithEmployees(liveSnapshot.pegawaiRows, employees)
    : [];

  useEffect(() => {
    setPullNotice(null);
  }, [workspaceConfig?.spreadsheetId]);

  const handleManualPull = async () => {
    setPullError(null);
    setPullNotice(null);
    try {
      const snap = await onPullFromSheets();
      if (!snap) return;
      const diffs = diffPegawaiRowsWithEmployees(snap.pegawaiRows, employees);
      const akunCount = snap.akunRows.length > 1 ? snap.akunRows.length - 1 : 0;
      if (diffs.length === 0) {
        setPullNotice(
          `Database otomatis terbuka dari Google Sheets (${
            snap.pegawaiRows.length > 0 ? snap.pegawaiRows.length - 1 : 0
          } pegawai, ${akunCount} akun HR). Sudah sinkron dengan web.`
        );
      } else {
        setPullNotice(
          `Ditemukan ${diffs.length} perubahan baris Pegawai dari Google Sheets yang siap diterapkan ke web.`
        );
      }
    } catch (err) {
      setPullError(
        err instanceof Error ? err.message : 'Gagal membaca data dari Google Sheets.'
      );
    }
  };

  const handleApplySheetDiffs = async () => {
    if (detectedDiffs.length === 0) return;
    setPullError(null);
    await onApplyEmployeeUpdatesFromSheet(
      detectedDiffs.map((d) => ({
        employee: d.employee,
        fields: d.updatedFields,
      }))
    );
    setPullNotice(
      `${detectedDiffs.length} pembaruan dari Google Sheets berhasil disinkronkan ke web secara real-time.`
    );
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
        `Akun ${newRole.toUpperCase()} "${uname}" berhasil dibuat dengan hash scrypt dan siap disinkronkan ke Google Drive.`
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
      setAdminPwMsg('Password Admin berhasil diperbarui dan dicadangkan ke Google Drive.');
    } catch (err) {
      setAdminPwErr(err instanceof Error ? err.message : 'Gagal mengubah password Admin.');
    }
  };

  return (
    <div className="space-y-6">
      {/* Drive & Sheets Connection Header */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#111113] dark:border-[#3B4659] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-[#111113] dark:bg-[#1E2530] border border-transparent dark:border-[#3B4659] text-[#F8F7F4] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-[#d35400] dark:text-[#fb923c]" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400] dark:text-[#fb923c]">
                <Shield className="w-3.5 h-3.5 text-[#111113] dark:text-[#F3F1EC]" />
                Akses Terbatas Khusus Admin
              </div>
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                Database Utama Google Sheet Admin &amp; Kredensial
              </h2>
              <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                Seluruh data pegawai, asesmen, absensi, serta akun HR menjadikan Google Sheet Admin sebagai sumber utama dan tersinkron otomatis ke seluruh kota.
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
                Buka di Google Sheets
              </a>
            )}
        </div>

        {/* Access Token / Spreadsheet Linking States */}
        {!accessToken ? (
          <div className="p-4 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs text-[#111113] dark:text-[#F3F1EC] max-w-xl">
                <div className="font-bold flex items-center gap-1.5 text-[#d35400] dark:text-[#fb923c]">
                  <Unplug className="w-4 h-4" />
                  Hubungkan Akun Google Drive Admin
                </div>
                <p className="text-[#111113]/80 dark:text-[#F3F1EC]/80">
                  Masuk dengan akun Google Admin Anda agar file Spreadsheet database di Google Drive terbuka otomatis ke web dan setiap penambahan akun/password HR tersinkron ke Drive.
                </p>
              </div>
              <div className="w-full sm:w-64 shrink-0">
                <GoogleSignInButton
                  onClick={onConnectGoogleWorkspace}
                  label="Hubungkan Google Drive Admin"
                />
              </div>
            </div>
            {(() => {
              const fbInfo = getActiveFirebaseProjectInfo();
              if (!fbInfo.currentHostname || fbInfo.currentHostname === 'localhost') return null;
              return (
                <div className="pt-2.5 border-t border-[#d35400]/30 font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  Catatan Deploy Netlify: Pastikan domain{' '}
                  <strong className="text-[#111113] dark:text-[#F3F1EC]">
                    {fbInfo.currentHostname}
                  </strong>{' '}
                  terdaftar pada{' '}
                  <strong>Firebase Console ({fbInfo.projectId}) → Authentication → Settings → Authorized domains</strong>{' '}
                  agar login Google Drive tidak memunculkan <code>auth/unauthorized-domain</code>.
                </div>
              );
            })()}
          </div>
        ) : !workspaceConfig ? (
          <div className="p-4 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1 text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 max-w-xl">
                {connectedGoogleEmail && (
                  <div className="font-mono text-[11px] font-bold text-[#15803d] dark:text-emerald-300">
                    Drive Terhubung: {connectedGoogleEmail}
                  </div>
                )}
                <div className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Siapkan File Spreadsheet di Google Drive Anda
                </div>
                <p>
                  Buat file baru bernama{' '}
                  <strong className="text-[#111113] dark:text-[#F3F1EC]">{SPREADSHEET_TITLE}</strong> dengan tab{' '}
                  <code className="font-mono font-bold">{TAB_PEGAWAI}</code>,{' '}
                  <code className="font-mono font-bold">{TAB_ABSENSI}</code>,{' '}
                  <code className="font-mono font-bold">{TAB_ASESMEN}</code>, dan{' '}
                  <code className="font-mono font-bold">{TAB_AKUN_HR}</code>.
                </p>
              </div>
              <button
                type="button"
                disabled={syncing}
                onClick={onInitializeOrAttachSpreadsheet}
                className="w-full sm:w-auto min-h-[44px] px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] dark:hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
              >
                {syncing ? 'Menyiapkan...' : 'Buat / Temukan Otomatis di Drive Saya'}
              </button>
            </div>

            {onAttachCustomSpreadsheet && (
              <div className="pt-3 border-t border-[#111113]/20 dark:border-[#3B4659] flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customSheetInput}
                  onChange={(e) => setCustomSheetInput(e.target.value)}
                  placeholder="Atau tempel URL / ID Google Spreadsheet milik Anda di sini..."
                  className="flex-1 min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
                <button
                  type="button"
                  disabled={syncing || !customSheetInput.trim()}
                  onClick={() => {
                    onAttachCustomSpreadsheet(customSheetInput);
                  }}
                  className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] dark:hover:text-white transition-colors cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Tautkan Spreadsheet Ini
                </button>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
              <div className="lg:col-span-5 space-y-1 text-xs">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="v1-label">File Google Drive Terhubung</span>
                  {driveAutoSyncConfirmed && workspaceConfig.autoPullEnabled && (
                    <span className="px-1.5 py-0.5 bg-[#f0fdf4] dark:bg-emerald-950/60 border border-[#15803d] dark:border-emerald-700 font-mono text-[10px] font-bold uppercase text-[#15803d] dark:text-emerald-300">
                      Auto-Sinkron Aktif
                    </span>
                  )}
                </div>
                <div className="font-bold text-[#111113] dark:text-[#F3F1EC] truncate">
                  {workspaceConfig.spreadsheetTitle}
                </div>
                <div className="font-mono text-[11px] text-[#111113]/60 dark:text-[#F3F1EC]/60 truncate">
                  {connectedGoogleEmail ? `${connectedGoogleEmail} · ` : ''}
                  ID: {workspaceConfig.spreadsheetId} · Sinkron terakhir:{' '}
                  {workspaceConfig.lastSyncedAt
                    ? formatIndonesiaTimeWithSeconds(workspaceConfig.lastSyncedAt)
                    : 'Baru dimuat'}
                </div>
              </div>

              <div className="lg:col-span-7 flex flex-wrap items-center justify-start lg:justify-end gap-2">
                <label className="min-h-[44px] inline-flex items-center gap-2 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[11px] font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={workspaceConfig.autoPullEnabled}
                    onChange={(e) => onToggleAutoPull(e.target.checked)}
                    className="w-4 h-4 accent-[#d35400]"
                  />
                  Sinkron Otomatis Real-Time
                </label>

                <button
                  type="button"
                  disabled={syncing}
                  onClick={handleManualPull}
                  className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117] cursor-pointer disabled:opacity-50"
                >
                  <ArrowDownToLine className="w-3.5 h-3.5" />
                  Tarik dari Sheet Admin
                </button>

                {onHydrateFromSheetReplace && (
                  <button
                    type="button"
                    disabled={syncing}
                    onClick={async () => {
                      setPullError(null);
                      setPullNotice(null);
                      try {
                        await onHydrateFromSheetReplace();
                        setPullNotice(
                          'Seluruh data web (Pegawai, Absensi, Asesmen, Akun HR) telah disamakan persis dengan isi Google Sheet Admin.'
                        );
                      } catch (err) {
                        setPullError(
                          err instanceof Error ? err.message : 'Gagal memuat penuh dari Google Sheet.'
                        );
                      }
                    }}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#fff7ed] dark:bg-amber-950/50 font-mono text-[11px] font-bold uppercase tracking-wider text-[#d35400] dark:text-amber-300 hover:bg-[#d35400] hover:text-white cursor-pointer disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
                    Muat Penuh dari Sheet
                  </button>
                )}

                <button
                  type="button"
                  disabled={syncing}
                  onClick={onPushAllToSheets}
                  className={`min-h-[44px] inline-flex items-center gap-1.5 px-3.5 py-2 font-display uppercase tracking-wider text-xs font-bold text-white cursor-pointer disabled:opacity-50 ${
                    hasPendingSync
                      ? 'bg-[#15803d] hover:bg-[#166534]'
                      : 'bg-[#111113] dark:bg-[#ea6c1f] hover:bg-[#d35400]'
                  }`}
                >
                  <ArrowUpFromLine className="w-3.5 h-3.5" />
                  {hasPendingSync ? 'Sinkronkan Perubahan' : 'Kirim ke Sheet Admin'}
                </button>

                {onAttachCustomSpreadsheet && (
                  <button
                    type="button"
                    onClick={() => setShowSwitchSheet((prev) => !prev)}
                    className="min-h-[44px] px-3 py-2 border border-[#111113]/40 dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-wider text-[#111113]/75 dark:text-[#F3F1EC]/75 hover:border-[#111113] hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer"
                  >
                    {showSwitchSheet ? 'Tutup Ganti Sheet' : 'Ganti Sheet'}
                  </button>
                )}
              </div>
            </div>

            {showSwitchSheet && onAttachCustomSpreadsheet && (
              <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={customSheetInput}
                  onChange={(e) => setCustomSheetInput(e.target.value)}
                  placeholder="Tempel URL atau ID Google Spreadsheet baru milik Anda..."
                  className="flex-1 min-h-[40px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-xs text-[#111113] dark:text-[#F3F1EC]"
                />
                <button
                  type="button"
                  disabled={syncing || !customSheetInput.trim()}
                  onClick={() => {
                    onAttachCustomSpreadsheet(customSheetInput);
                    setShowSwitchSheet(false);
                  }}
                  className="min-h-[40px] px-4 py-1.5 bg-[#111113] dark:bg-[#ea6c1f] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] cursor-pointer disabled:opacity-50 whitespace-nowrap"
                >
                  Tautkan Spreadsheet Ini
                </button>
              </div>
            )}
          </div>
        )}

        {pullError && (
          <div className="p-3 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs text-[#b91c1c] dark:text-red-300">
            {pullError}
          </div>
        )}

        {pullNotice && (
          <div className="p-3 bg-[#f0fdf4] dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-xs text-[#15803d] dark:text-emerald-300 flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {pullNotice}
            </span>
            {detectedDiffs.length > 0 && (
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="min-h-[40px] px-3 py-1.5 bg-[#15803d] text-white font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#111113] cursor-pointer"
              >
                Terapkan {detectedDiffs.length} Perubahan ke Web
              </button>
            )}
          </div>
        )}

        {detectedDiffs.length > 0 && (
          <div className="border-2 border-[#d35400] dark:border-amber-700 bg-[#fff7ed] dark:bg-amber-950/40 p-3 text-xs space-y-2">
            <div className="font-bold text-[#111113] dark:text-[#F3F1EC] flex flex-wrap items-center justify-between gap-3">
              <span>Perubahan Terdeteksi Langsung dari File Google Sheets:</span>
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="min-h-[40px] inline-flex items-center gap-1 px-3 py-1.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#d35400] hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Impor ke Basis Data Web
              </button>
            </div>
            <ul className="space-y-1 text-[#111113]/85 dark:text-[#F3F1EC]/85 list-disc pl-4">
              {detectedDiffs.map((d) => (
                <li key={d.employee.id}>
                  <strong>{d.employee.fullName}</strong> ({d.employee.nip}):{' '}
                  {d.changedLabels.join('; ')}
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>

      {/* Admin-Only HR Account & Password Management */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
            <UserPlus className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
            <div>
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Kelola Akun &amp; Password HR (Otomatis Masuk Tab {TAB_AKUN_HR} Drive)
              </h3>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                Password dienkripsi satu arah (scrypt) di server dan otomatis tersimpan ke tab {TAB_AKUN_HR} Google Sheet Admin. Staf HR tidak dapat logout sendiri tanpa otorisasi Admin.
              </p>
            </div>
          </div>

          <form
            onSubmit={handleAddAccountSubmit}
            className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs"
          >
            <input
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Username (cth: hr.sarah)"
              className="sm:col-span-3 min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
              required
            />
            <input
              type="text"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Nama Lengkap"
              className="sm:col-span-3 min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
              required
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (min. 6)"
              className="sm:col-span-3 min-h-[44px] sm:min-h-[38px] px-2.5 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
              required
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'hr' | 'admin')}
              className="sm:col-span-1 min-h-[44px] sm:min-h-[38px] px-2 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
            >
              <option value="hr">HR</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              disabled={accountBusy}
              className="sm:col-span-2 min-h-[44px] sm:min-h-[38px] px-3 py-2 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {accountBusy ? '...' : '+ Tambah'}
            </button>
          </form>

          {accountErr && (
            <div className="p-2.5 bg-[#fef2f2] dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 text-xs text-[#b91c1c] dark:text-red-300">
              {accountErr}
            </div>
          )}
          {accountMsg && (
            <div className="p-2.5 bg-[#f0fdf4] dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-xs text-[#15803d] dark:text-emerald-300">
              {accountMsg}
            </div>
          )}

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
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-5 text-center text-[#111113]/60 dark:text-[#F3F1EC]/60">
                      Belum ada akun HR tambahan. Tambahkan di atas untuk login staf HR.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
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
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* Admin Password Settings */}
        <div className="lg:col-span-5 bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-5 space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
            <KeyRound className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
            <div>
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC]">
                Keamanan Password Admin Utama
              </h3>
              <p className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                Hanya Admin yang dapat membuka menu Database &amp; Google Drive Sheets.
              </p>
            </div>
          </div>

          {hasEnvAdminPasscode ? (
            <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80">
              Password Admin utama saat ini diatur melalui variabel lingkungan{' '}
              <code className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">ADMIN_PASSCODE</code> pada pengaturan Secrets server.
            </div>
          ) : (
            <form onSubmit={handleAdminPwSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block v1-label mb-1">Password Admin Saat Ini</label>
                <input
                  type="password"
                  value={curAdminPw}
                  onChange={(e) => setCurAdminPw(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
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
                  className="w-full min-h-[44px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] font-mono text-[#111113] dark:text-[#F3F1EC]"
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
                className="w-full min-h-[44px] py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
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
              Staf HR tidak memiliki tombol logout. Gunakan tombol ini untuk memutus seluruh sesi Admin &amp; Staf HR yang sedang aktif di semua perangkat.
            </p>
            {!confirmResetSessions ? (
              <button
                type="button"
                onClick={() => setConfirmResetSessions(true)}
                className="w-full min-h-[44px] py-2.5 px-3 border-2 border-[#b91c1c] dark:border-red-600 bg-[#fef2f2] dark:bg-red-950/40 text-[#b91c1c] dark:text-red-300 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer"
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

      {/* Interactive Web Spreadsheet Editor */}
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
              onClick={() => setActiveSheetTab('akun_hr')}
              className={`min-h-[44px] sm:min-h-[38px] px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'akun_hr'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white border-[#111113] dark:border-[#ea6c1f]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] border-[#111113] dark:border-[#3B4659] hover:bg-[#F8F7F4] dark:hover:bg-[#0D1117]'
              }`}
            >
              Tab: {TAB_AKUN_HR} ({hrAccounts.length})
            </button>
          </div>

          <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
            Klik <strong className="text-[#111113] dark:text-[#F3F1EC]">Edit Baris</strong> untuk menyunting sel langsung dari web lalu menyinkronkan ke Google Sheets.
          </div>
        </div>

        {activeSheetTab === 'pegawai' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <th className="py-2.5 px-3">{PEGAWAI_HEADERS[1]}</th>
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
                      Belum ada baris pegawai.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => {
                    const isEditing = editingRowId === emp.id && draftEmployee;
                    return (
                      <tr key={emp.id} className="hover:bg-[#F8F7F4]/70 dark:hover:bg-[#1E2530]/60">
                        <td className="py-2 px-3 font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75">{emp.nip}</td>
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
                                onClick={() => {
                                  onSaveInlineEmployeeAndPush(draftEmployee);
                                  setEditingRowId(null);
                                  setDraftEmployee(null);
                                }}
                                className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#15803d] text-white font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer"
                              >
                                <Save className="w-3 h-3" />
                                Simpan
                              </button>
                              <button
                                type="button"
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
                      Belum ada catatan absensi.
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
                      Belum ada hasil asesmen.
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
