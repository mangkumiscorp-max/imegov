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
import {
  AttendanceRecord,
  DepartmentId,
  EmployeeRecord,
  HrAccountCredential,
  WorkspaceSheetConfig,
} from '../types/hr';

interface GoogleSheetsDatabaseViewProps {
  accessToken: string | null;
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
  onPushAllToSheets: () => void;
  onPullFromSheets: () => Promise<LiveSheetSnapshot | null>;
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
}

export const GoogleSheetsDatabaseView: React.FC<GoogleSheetsDatabaseViewProps> = ({
  accessToken,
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
  onPushAllToSheets,
  onPullFromSheets,
  onToggleAutoPull,
  onApplyEmployeeUpdatesFromSheet,
  onSaveInlineEmployeeAndPush,
  onCreateHrAccount,
  onToggleHrAccountActive,
  onDeleteHrAccount,
  onChangeAdminPassword,
}) => {
  const [activeSheetTab, setActiveSheetTab] = useState<
    'pegawai' | 'absensi' | 'asesmen' | 'akun_hr'
  >('pegawai');
  const [editingRowId, setEditingRowId] = useState<string | null>(null);
  const [draftEmployee, setDraftEmployee] = useState<EmployeeRecord | null>(null);
  const [pullNotice, setPullNotice] = useState<string | null>(null);
  const [pullError, setPullError] = useState<string | null>(null);

  // HR Account & Password creation state (Admin-only)
  const [newUsername, setNewUsername] = useState('');
  const [newDisplayName, setNewDisplayName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRole, setNewRole] = useState<'hr' | 'admin'>('hr');
  const [accountBusy, setAccountBusy] = useState(false);
  const [accountMsg, setAccountMsg] = useState<string | null>(null);
  const [accountErr, setAccountErr] = useState<string | null>(null);

  // Admin password change state
  const [curAdminPw, setCurAdminPw] = useState('');
  const [nextAdminPw, setNextAdminPw] = useState('');
  const [adminPwMsg, setAdminPwMsg] = useState<string | null>(null);
  const [adminPwErr, setAdminPwErr] = useState<string | null>(null);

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
    <div className="space-y-5">
      {/* Drive & Sheets Connection Header */}
      <div className="bg-white border border-slate-200 p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-emerald-700 text-white flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-bold uppercase tracking-wider text-slate-500">
                <Shield className="w-3.5 h-3.5 text-slate-900" />
                Akses Terbatas Khusus Admin
              </div>
              <h2 className="text-sm font-bold text-slate-900">
                Database Spreadsheet &amp; Kredensial — Google Drive Admin
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Seluruh data pegawai, asesmen, absensi, serta hash password akun HR/Admin tersimpan di Google Drive Admin dan terbuka otomatis ke web.
              </p>
            </div>
          </div>

          {workspaceConfig?.spreadsheetUrl &&
            workspaceConfig.spreadsheetUrl.startsWith('https://') && (
              <a
                href={workspaceConfig.spreadsheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka di Google Sheets
              </a>
            )}
        </div>

        {/* Access Token / Spreadsheet Linking States */}
        {!accessToken ? (
          <div className="p-4 bg-amber-50 border border-amber-200 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-amber-900 max-w-xl">
              <div className="font-bold flex items-center gap-1.5">
                <Unplug className="w-4 h-4" />
                Hubungkan Akun Google Drive Admin
              </div>
              <p>
                Masuk dengan akun Google Admin Anda agar file Spreadsheet database di Google Drive terbuka otomatis ke web dan setiap penambahan akun/password HR tersinkron ke Drive.
              </p>
            </div>
            <div className="w-64 shrink-0">
              <GoogleSignInButton
                onClick={onConnectGoogleWorkspace}
                label="Hubungkan Google Drive Admin"
              />
            </div>
          </div>
        ) : !workspaceConfig ? (
          <div className="p-4 bg-slate-50 border border-slate-200 flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-slate-700 max-w-xl">
              <div className="font-bold text-slate-900">
                Siapkan File Spreadsheet di Google Drive Admin
              </div>
              <p>
                Aplikasi akan mencari atau membuat file bernama{' '}
                <strong>{SPREADSHEET_TITLE}</strong> dengan tab{' '}
                <code className="font-mono">{TAB_PEGAWAI}</code>,{' '}
                <code className="font-mono">{TAB_ABSENSI}</code>,{' '}
                <code className="font-mono">{TAB_ASESMEN}</code>, dan{' '}
                <code className="font-mono">{TAB_AKUN_HR}</code>.
              </p>
            </div>
            <button
              type="button"
              disabled={syncing}
              onClick={onInitializeOrAttachSpreadsheet}
              className="px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {syncing ? 'Menyiapkan...' : 'Hubungkan / Buat File Spreadsheet Drive'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-5 space-y-1 text-xs">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                File Google Drive Terhubung
              </div>
              <div className="font-bold text-slate-900 truncate">
                {workspaceConfig.spreadsheetTitle}
              </div>
              <div className="font-mono text-[11px] text-slate-500 truncate">
                ID: {workspaceConfig.spreadsheetId} · Sinkron terakhir:{' '}
                {workspaceConfig.lastSyncedAt
                  ? new Date(workspaceConfig.lastSyncedAt).toLocaleTimeString('id-ID')
                  : 'Baru dimuat'}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-wrap items-center justify-end gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 border border-slate-200 bg-slate-50 text-xs font-medium text-slate-800 cursor-pointer">
                <input
                  type="checkbox"
                  checked={workspaceConfig.autoPullEnabled}
                  onChange={(e) => onToggleAutoPull(e.target.checked)}
                  className="w-3.5 h-3.5 accent-slate-900"
                />
                Sinkron Otomatis Real-Time
              </label>

              <button
                type="button"
                disabled={syncing}
                onClick={handleManualPull}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-slate-300 bg-white text-xs font-semibold text-slate-800 hover:bg-slate-50 cursor-pointer disabled:opacity-50"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                Tarik dari Drive
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={onPushAllToSheets}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
                  hasPendingSync
                    ? 'bg-emerald-700 hover:bg-emerald-800'
                    : 'bg-slate-900 hover:bg-slate-800'
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                {hasPendingSync ? 'Sinkronkan Perubahan' : 'Sinkronkan Manual'}
              </button>
            </div>
          </div>
        )}

        {pullError && (
          <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
            {pullError}
          </div>
        )}

        {pullNotice && (
          <div className="p-3 bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {pullNotice}
            </span>
            {detectedDiffs.length > 0 && (
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="px-3 py-1 bg-emerald-800 text-white font-semibold hover:bg-emerald-900 cursor-pointer"
              >
                Terapkan {detectedDiffs.length} Perubahan ke Web
              </button>
            )}
          </div>
        )}

        {detectedDiffs.length > 0 && (
          <div className="border border-amber-200 bg-amber-50 p-3 text-xs space-y-2">
            <div className="font-bold text-amber-900 flex items-center justify-between">
              <span>Perubahan Terdeteksi Langsung dari File Google Sheets:</span>
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="inline-flex items-center gap-1 px-2.5 py-1 bg-slate-900 text-white font-semibold cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Impor ke Basis Data Web
              </button>
            </div>
            <ul className="space-y-1 text-amber-900 list-disc pl-4">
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
        <div className="lg:col-span-7 bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <UserPlus className="w-4 h-4 text-slate-900" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Kelola Akun &amp; Password HR (Otomatis Masuk Tab {TAB_AKUN_HR} Drive)
              </h3>
              <p className="text-[11px] text-slate-500">
                Password dienkripsi satu arah (scrypt) di server sebelum disimpan ke Firestore &amp; Google Drive.
              </p>
            </div>
          </div>

          <form onSubmit={handleAddAccountSubmit} className="grid grid-cols-1 sm:grid-cols-12 gap-2 text-xs">
            <input
              type="text"
              value={newUsername}
              onChange={(e) => setNewUsername(e.target.value)}
              placeholder="Username (cth: hr.sarah)"
              className="sm:col-span-3 px-2.5 py-2 border border-slate-300 font-mono text-slate-900"
              required
            />
            <input
              type="text"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Nama Lengkap"
              className="sm:col-span-3 px-2.5 py-2 border border-slate-300 text-slate-900"
              required
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (min. 6)"
              className="sm:col-span-3 px-2.5 py-2 border border-slate-300 text-slate-900"
              required
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'hr' | 'admin')}
              className="sm:col-span-1 px-2 py-2 border border-slate-300 bg-white text-slate-900"
            >
              <option value="hr">HR</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              disabled={accountBusy}
              className="sm:col-span-2 px-3 py-2 bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-50"
            >
              {accountBusy ? '...' : '+ Tambah'}
            </button>
          </form>

          {accountErr && (
            <div className="p-2.5 bg-red-50 border border-red-200 text-xs text-red-800">
              {accountErr}
            </div>
          )}
          {accountMsg && (
            <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-xs text-emerald-900">
              {accountMsg}
            </div>
          )}

          <div className="border border-slate-200 overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-3">Username</th>
                  <th className="py-2 px-3">Nama</th>
                  <th className="py-2 px-3">Peran</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-5 text-center text-slate-500">
                      Belum ada akun HR tambahan. Tambahkan di atas untuk login staf HR.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
                    <tr key={acc.id}>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                        {acc.username}
                      </td>
                      <td className="py-2 px-3 text-slate-800">{acc.displayName}</td>
                      <td className="py-2 px-3 font-mono uppercase text-[11px]">
                        {acc.role}
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => onToggleHrAccountActive(acc)}
                          className={`px-2 py-0.5 text-[11px] font-semibold border cursor-pointer ${
                            acc.active
                              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                              : 'bg-slate-100 border-slate-300 text-slate-600'
                          }`}
                        >
                          {acc.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteHrAccount(acc.id)}
                          className="p-1 text-slate-400 hover:text-red-700 cursor-pointer"
                          title="Hapus akun"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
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
        <div className="lg:col-span-5 bg-white border border-slate-200 p-5 space-y-4">
          <div className="flex items-center gap-2 border-b border-slate-200 pb-3">
            <KeyRound className="w-4 h-4 text-slate-900" />
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Keamanan Password Admin Utama
              </h3>
              <p className="text-[11px] text-slate-500">
                Hanya Admin yang dapat membuka menu Database &amp; Google Drive Sheets.
              </p>
            </div>
          </div>

          {hasEnvAdminPasscode ? (
            <div className="p-3 bg-slate-50 border border-slate-200 text-xs text-slate-700">
              Password Admin utama saat ini diatur melalui variabel lingkungan{' '}
              <code className="font-mono font-semibold">ADMIN_PASSCODE</code> pada pengaturan Secrets server.
            </div>
          ) : (
            <form onSubmit={handleAdminPwSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Password Admin Saat Ini
                </label>
                <input
                  type="password"
                  value={curAdminPw}
                  onChange={(e) => setCurAdminPw(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 text-slate-900"
                  required
                />
              </div>
              <div>
                <label className="block font-semibold text-slate-700 mb-1">
                  Password Admin Baru (Min. 8 Karakter)
                </label>
                <input
                  type="password"
                  value={nextAdminPw}
                  onChange={(e) => setNextAdminPw(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-300 text-slate-900"
                  required
                />
              </div>

              {adminPwErr && (
                <div className="p-2.5 bg-red-50 border border-red-200 text-red-800">
                  {adminPwErr}
                </div>
              )}
              {adminPwMsg && (
                <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-emerald-900">
                  {adminPwMsg}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2 bg-slate-900 text-white font-semibold hover:bg-slate-800 cursor-pointer"
              >
                Perbarui Password Admin
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Interactive Web Spreadsheet Editor */}
      <div className="bg-white border border-slate-200">
        <div className="px-4 py-3 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <button
              type="button"
              onClick={() => setActiveSheetTab('pegawai')}
              className={`px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                activeSheetTab === 'pegawai'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Tab: {TAB_PEGAWAI} ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('absensi')}
              className={`px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                activeSheetTab === 'absensi'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Tab: {TAB_ABSENSI} ({attendanceLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('asesmen')}
              className={`px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                activeSheetTab === 'asesmen'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Tab: {TAB_ASESMEN} ({assessments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('akun_hr')}
              className={`px-3 py-1.5 text-xs font-semibold border cursor-pointer ${
                activeSheetTab === 'akun_hr'
                  ? 'bg-slate-900 text-white border-slate-900'
                  : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
              }`}
            >
              Tab: {TAB_AKUN_HR} ({hrAccounts.length})
            </button>
          </div>

          <div className="text-[11px] text-slate-500">
            Klik <strong>Edit Baris</strong> untuk menyunting sel langsung dari web lalu menyinkronkan ke Google Sheets.
          </div>
        </div>

        {activeSheetTab === 'pegawai' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-3">{PEGAWAI_HEADERS[1]}</th>
                  <th className="py-2 px-3">{PEGAWAI_HEADERS[2]}</th>
                  <th className="py-2 px-3">Jabatan</th>
                  <th className="py-2 px-3">Divisi</th>
                  <th className="py-2 px-3 text-right">Masa (Hari)</th>
                  <th className="py-2 px-3 text-right">Jam Duty</th>
                  <th className="py-2 px-3 text-right">Etik</th>
                  <th className="py-2 px-3">Status SP</th>
                  <th className="py-2 px-3">Catatan HR</th>
                  <th className="py-2 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {employees.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-slate-500">
                      Belum ada baris pegawai.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => {
                    const isEditing = editingRowId === emp.id && draftEmployee;
                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70">
                        <td className="py-2 px-3 font-mono text-slate-600">{emp.nip}</td>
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
                              className="w-full px-2 py-1 border border-slate-400 bg-white text-xs"
                            />
                          ) : (
                            <span className="font-semibold text-slate-900">{emp.fullName}</span>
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
                              className="px-2 py-1 border border-slate-400 bg-white text-xs"
                            >
                              {RANKS.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.title}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-slate-700">{emp.rankId}</span>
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
                              className="px-2 py-1 border border-slate-400 bg-white text-xs"
                            >
                              <option value="">— Kosong —</option>
                              {DEPARTMENTS.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.shortName}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-slate-700">
                              {emp.departmentId || '—'}
                            </span>
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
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
                              className="w-16 px-2 py-1 border border-slate-400 bg-white text-right text-xs"
                            />
                          ) : (
                            emp.activeDaysInRank
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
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
                              className="w-16 px-2 py-1 border border-slate-400 bg-white text-right text-xs"
                            />
                          ) : (
                            emp.weeklyDutyHours.toFixed(2)
                          )}
                        </td>
                        <td className="py-2 px-3 text-right font-mono">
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
                              className="w-16 px-2 py-1 border border-slate-400 bg-white text-right text-xs"
                            />
                          ) : (
                            emp.ethicsDeductionPoints
                          )}
                        </td>
                        <td className="py-2 px-3">
                          {isEditing ? (
                            <select
                              value={draftEmployee.activeSP}
                              onChange={(e) =>
                                setDraftEmployee({
                                  ...draftEmployee,
                                  activeSP: e.target.value as EmployeeRecord['activeSP'],
                                })
                              }
                              className="px-2 py-1 border border-slate-400 bg-white text-xs"
                            >
                              <option value="None">None</option>
                              <option value="SP1">SP1</option>
                              <option value="SP2">SP2</option>
                              <option value="SP3">SP3</option>
                            </select>
                          ) : (
                            emp.activeSP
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
                              className="w-full px-2 py-1 border border-slate-400 bg-white text-xs"
                            />
                          ) : (
                            <span className="text-slate-600">{emp.notes || '—'}</span>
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-emerald-700 text-white font-semibold cursor-pointer"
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
                                className="px-2 py-1 border border-slate-300 text-slate-700 cursor-pointer"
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
                              className="text-slate-700 font-semibold hover:text-slate-950 underline cursor-pointer"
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
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-3">NIP</th>
                  <th className="py-2 px-3">Nama Lengkap</th>
                  <th className="py-2 px-3">Tanggal</th>
                  <th className="py-2 px-3">Jam Masuk</th>
                  <th className="py-2 px-3">Jam Pulang</th>
                  <th className="py-2 px-3 text-right">Durasi (Jam)</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3">Metode Tap ID</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {attendanceLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-slate-500">
                      Belum ada catatan absensi.
                    </td>
                  </tr>
                ) : (
                  attendanceLogs.map((log) => (
                    <tr key={log.id}>
                      <td className="py-2 px-3 font-mono text-slate-600">{log.nip}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{log.employeeName}</td>
                      <td className="py-2 px-3 font-mono">{log.date}</td>
                      <td className="py-2 px-3 font-mono">{log.clockInIso}</td>
                      <td className="py-2 px-3 font-mono">{log.clockOutIso || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono">{log.durationHours.toFixed(2)}</td>
                      <td className="py-2 px-3">{log.status === 'on_duty' ? 'SEDANG BERTUGAS' : 'SELESAI'}</td>
                      <td className="py-2 px-3 font-mono">{log.tapMethod}</td>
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
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-3">NIP</th>
                  <th className="py-2 px-3">Nama Lengkap</th>
                  <th className="py-2 px-3">Profil DISC</th>
                  <th className="py-2 px-3">Archetype</th>
                  <th className="py-2 px-3 text-right">Skor Akhir</th>
                  <th className="py-2 px-3">Divisi Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {assessments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Belum ada hasil asesmen.
                    </td>
                  </tr>
                ) : (
                  assessments.map((a) => (
                    <tr key={a.id}>
                      <td className="py-2 px-3 font-mono text-slate-600">{a.nip}</td>
                      <td className="py-2 px-3 font-semibold text-slate-900">{a.employeeName}</td>
                      <td className="py-2 px-3 font-mono font-bold">{a.discResult.profileCode}</td>
                      <td className="py-2 px-3">{a.discResult.archetypeTitle}</td>
                      <td className="py-2 px-3 text-right font-mono">{a.competencyScores.overall}/100</td>
                      <td className="py-2 px-3 font-mono">{a.recommendedDepartmentId}</td>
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
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-3">ID Akun</th>
                  <th className="py-2 px-3">Username</th>
                  <th className="py-2 px-3">Nama Lengkap</th>
                  <th className="py-2 px-3">Peran</th>
                  <th className="py-2 px-3">Hash Password (scrypt)</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200">
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-slate-500">
                      Belum ada akun HR pada tab {TAB_AKUN_HR}.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
                    <tr key={acc.id}>
                      <td className="py-2 px-3 font-mono text-slate-500">{acc.id}</td>
                      <td className="py-2 px-3 font-mono font-semibold text-slate-900">
                        {acc.username}
                      </td>
                      <td className="py-2 px-3">{acc.displayName}</td>
                      <td className="py-2 px-3 font-mono uppercase">{acc.role}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-slate-500 truncate max-w-[260px]">
                        {acc.passwordHash}
                      </td>
                      <td className="py-2 px-3">{acc.active ? 'YA' : 'TIDAK'}</td>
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
