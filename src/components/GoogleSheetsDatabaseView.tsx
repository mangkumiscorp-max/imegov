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
    <div className="space-y-6">
      {/* Drive & Sheets Connection Header */}
      <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-4 border-b-2 border-[#111113] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-[#111113] text-[#F8F7F4] flex items-center justify-center shrink-0">
              <FileSpreadsheet className="w-5 h-5 text-[#d35400]" />
            </div>
            <div>
              <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#d35400]">
                <Shield className="w-3.5 h-3.5 text-[#111113]" />
                Akses Terbatas Khusus Admin
              </div>
              <h2 className="text-lg font-bold text-[#111113]">
                Database Spreadsheet &amp; Kredensial — Google Drive Admin
              </h2>
              <p className="text-xs text-[#111113]/65 mt-0.5">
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
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#111113] hover:text-[#F8F7F4] transition-colors shrink-0"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Buka di Google Sheets
              </a>
            )}
        </div>

        {/* Access Token / Spreadsheet Linking States */}
        {!accessToken ? (
          <div className="p-4 bg-[#fff7ed] border-2 border-[#d35400] flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-[#111113] max-w-xl">
              <div className="font-bold flex items-center gap-1.5 text-[#d35400]">
                <Unplug className="w-4 h-4" />
                Hubungkan Akun Google Drive Admin
              </div>
              <p className="text-[#111113]/80">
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
          <div className="p-4 bg-[#F8F7F4] border border-[#111113] flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-[#111113]/80 max-w-xl">
              <div className="font-bold text-[#111113]">
                Siapkan File Spreadsheet di Google Drive Admin
              </div>
              <p>
                Aplikasi akan mencari atau membuat file bernama{' '}
                <strong className="text-[#111113]">{SPREADSHEET_TITLE}</strong> dengan tab{' '}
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
              className="px-4 py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {syncing ? 'Menyiapkan...' : 'Hubungkan / Buat File Spreadsheet Drive'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-center">
            <div className="lg:col-span-5 space-y-1 text-xs">
              <div className="v1-label">File Google Drive Terhubung</div>
              <div className="font-bold text-[#111113] truncate">
                {workspaceConfig.spreadsheetTitle}
              </div>
              <div className="font-mono text-[11px] text-[#111113]/60 truncate">
                ID: {workspaceConfig.spreadsheetId} · Sinkron terakhir:{' '}
                {workspaceConfig.lastSyncedAt
                  ? new Date(workspaceConfig.lastSyncedAt).toLocaleTimeString('id-ID')
                  : 'Baru dimuat'}
              </div>
            </div>

            <div className="lg:col-span-7 flex flex-wrap items-center justify-end gap-2">
              <label className="inline-flex items-center gap-2 px-3 py-2 border border-[#111113] bg-[#F8F7F4] font-mono text-[11px] font-bold text-[#111113] cursor-pointer">
                <input
                  type="checkbox"
                  checked={workspaceConfig.autoPullEnabled}
                  onChange={(e) => onToggleAutoPull(e.target.checked)}
                  className="w-3.5 h-3.5 accent-[#d35400]"
                />
                Sinkron Otomatis Real-Time
              </label>

              <button
                type="button"
                disabled={syncing}
                onClick={handleManualPull}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 border border-[#111113] bg-white font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:bg-[#F8F7F4] cursor-pointer disabled:opacity-50"
              >
                <ArrowDownToLine className="w-3.5 h-3.5" />
                Tarik dari Drive
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={onPushAllToSheets}
                className={`inline-flex items-center gap-1.5 px-3.5 py-2 font-display uppercase tracking-wider text-xs font-bold text-white cursor-pointer disabled:opacity-50 ${
                  hasPendingSync
                    ? 'bg-[#15803d] hover:bg-[#166534]'
                    : 'bg-[#111113] hover:bg-[#d35400]'
                }`}
              >
                <ArrowUpFromLine className="w-3.5 h-3.5" />
                {hasPendingSync ? 'Sinkronkan Perubahan' : 'Sinkronkan Manual'}
              </button>
            </div>
          </div>
        )}

        {pullError && (
          <div className="p-3 bg-[#fef2f2] border border-[#b91c1c] text-xs text-[#b91c1c]">
            {pullError}
          </div>
        )}

        {pullNotice && (
          <div className="p-3 bg-[#f0fdf4] border border-[#15803d] text-xs text-[#15803d] flex flex-wrap items-center justify-between gap-3">
            <span className="flex items-center gap-2 font-semibold">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {pullNotice}
            </span>
            {detectedDiffs.length > 0 && (
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="px-3 py-1.5 bg-[#15803d] text-white font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#111113] cursor-pointer"
              >
                Terapkan {detectedDiffs.length} Perubahan ke Web
              </button>
            )}
          </div>
        )}

        {detectedDiffs.length > 0 && (
          <div className="border-2 border-[#d35400] bg-[#fff7ed] p-3 text-xs space-y-2">
            <div className="font-bold text-[#111113] flex items-center justify-between gap-3">
              <span>Perubahan Terdeteksi Langsung dari File Google Sheets:</span>
              <button
                type="button"
                onClick={handleApplySheetDiffs}
                className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#111113] text-[#F8F7F4] font-mono text-[11px] font-bold uppercase tracking-wider hover:bg-[#d35400] hover:text-white cursor-pointer"
              >
                <RefreshCw className="w-3 h-3" />
                Impor ke Basis Data Web
              </button>
            </div>
            <ul className="space-y-1 text-[#111113]/85 list-disc pl-4">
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
        <div className="lg:col-span-7 bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-[#111113] pb-3">
            <UserPlus className="w-4 h-4 text-[#d35400]" />
            <div>
              <h3 className="text-base font-bold text-[#111113]">
                Kelola Akun &amp; Password HR (Otomatis Masuk Tab {TAB_AKUN_HR} Drive)
              </h3>
              <p className="text-[11px] text-[#111113]/65">
                Password dienkripsi satu arah (scrypt) di server sebelum disimpan ke Firestore &amp; Google Drive.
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
              className="sm:col-span-3 px-2.5 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
              required
            />
            <input
              type="text"
              value={newDisplayName}
              onChange={(e) => setNewDisplayName(e.target.value)}
              placeholder="Nama Lengkap"
              className="sm:col-span-3 px-2.5 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
              required
            />
            <input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Password (min. 6)"
              className="sm:col-span-3 px-2.5 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
              required
            />
            <select
              value={newRole}
              onChange={(e) => setNewRole(e.target.value as 'hr' | 'admin')}
              className="sm:col-span-1 px-2 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
            >
              <option value="hr">HR</option>
              <option value="admin">Admin</option>
            </select>
            <button
              type="submit"
              disabled={accountBusy}
              className="sm:col-span-2 px-3 py-2 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
            >
              {accountBusy ? '...' : '+ Tambah'}
            </button>
          </form>

          {accountErr && (
            <div className="p-2.5 bg-[#fef2f2] border border-[#b91c1c] text-xs text-[#b91c1c]">
              {accountErr}
            </div>
          )}
          {accountMsg && (
            <div className="p-2.5 bg-[#f0fdf4] border border-[#15803d] text-xs text-[#15803d]">
              {accountMsg}
            </div>
          )}

          <div className="border border-[#111113] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75">
                  <th className="py-2 px-3">Username</th>
                  <th className="py-2 px-3">Nama</th>
                  <th className="py-2 px-3">Peran</th>
                  <th className="py-2 px-3">Status</th>
                  <th className="py-2 px-3 text-right">Aksi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20">
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-5 text-center text-[#111113]/60">
                      Belum ada akun HR tambahan. Tambahkan di atas untuk login staf HR.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-[#F8F7F4]/60">
                      <td className="py-2 px-3 font-mono font-bold text-[#111113]">
                        {acc.username}
                      </td>
                      <td className="py-2 px-3 text-[#111113]">{acc.displayName}</td>
                      <td className="py-2 px-3 font-mono uppercase text-[11px] font-semibold">
                        {acc.role}
                      </td>
                      <td className="py-2 px-3">
                        <button
                          type="button"
                          onClick={() => onToggleHrAccountActive(acc)}
                          className={`px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider border cursor-pointer ${
                            acc.active
                              ? 'bg-[#f0fdf4] border-[#15803d] text-[#15803d]'
                              : 'bg-[#F8F7F4] border-[#111113]/40 text-[#111113]/60'
                          }`}
                        >
                          {acc.active ? 'Aktif' : 'Nonaktif'}
                        </button>
                      </td>
                      <td className="py-2 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => onDeleteHrAccount(acc.id)}
                          className="p-1 text-[#111113]/50 hover:text-[#b91c1c] cursor-pointer"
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
        <div className="lg:col-span-5 bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113] p-5 space-y-4">
          <div className="flex items-center gap-2 border-b-2 border-[#111113] pb-3">
            <KeyRound className="w-4 h-4 text-[#d35400]" />
            <div>
              <h3 className="text-base font-bold text-[#111113]">
                Keamanan Password Admin Utama
              </h3>
              <p className="text-[11px] text-[#111113]/65">
                Hanya Admin yang dapat membuka menu Database &amp; Google Drive Sheets.
              </p>
            </div>
          </div>

          {hasEnvAdminPasscode ? (
            <div className="p-3 bg-[#F8F7F4] border border-[#111113] text-xs text-[#111113]/80">
              Password Admin utama saat ini diatur melalui variabel lingkungan{' '}
              <code className="font-mono font-bold text-[#111113]">ADMIN_PASSCODE</code> pada pengaturan Secrets server.
            </div>
          ) : (
            <form onSubmit={handleAdminPwSubmit} className="space-y-3 text-xs">
              <div>
                <label className="block v1-label mb-1">Password Admin Saat Ini</label>
                <input
                  type="password"
                  value={curAdminPw}
                  onChange={(e) => setCurAdminPw(e.target.value)}
                  className="w-full px-3 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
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
                  className="w-full px-3 py-2 border border-[#111113] bg-white font-mono text-[#111113]"
                  required
                />
              </div>

              {adminPwErr && (
                <div className="p-2.5 bg-[#fef2f2] border border-[#b91c1c] text-[#b91c1c]">
                  {adminPwErr}
                </div>
              )}
              {adminPwMsg && (
                <div className="p-2.5 bg-[#f0fdf4] border border-[#15803d] text-[#15803d]">
                  {adminPwMsg}
                </div>
              )}

              <button
                type="submit"
                className="w-full py-2.5 bg-[#111113] text-[#F8F7F4] font-display uppercase tracking-wider font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
              >
                Perbarui Password Admin
              </button>
            </form>
          )}
        </div>
      </div>

      {/* Interactive Web Spreadsheet Editor */}
      <div className="bg-white border-2 border-[#111113] shadow-[6px_6px_0px_#111113]">
        <div className="px-4 py-3 border-b-2 border-[#111113] flex flex-wrap items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveSheetTab('pegawai')}
              className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'pegawai'
                  ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                  : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
              }`}
            >
              Tab: {TAB_PEGAWAI} ({employees.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('absensi')}
              className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'absensi'
                  ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                  : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
              }`}
            >
              Tab: {TAB_ABSENSI} ({attendanceLogs.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('asesmen')}
              className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'asesmen'
                  ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                  : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
              }`}
            >
              Tab: {TAB_ASESMEN} ({assessments.length})
            </button>
            <button
              type="button"
              onClick={() => setActiveSheetTab('akun_hr')}
              className={`px-3 py-1.5 font-mono text-[11px] font-bold uppercase tracking-wider border cursor-pointer ${
                activeSheetTab === 'akun_hr'
                  ? 'bg-[#111113] text-[#F8F7F4] border-[#111113]'
                  : 'bg-white text-[#111113] border-[#111113] hover:bg-[#F8F7F4]'
              }`}
            >
              Tab: {TAB_AKUN_HR} ({hrAccounts.length})
            </button>
          </div>

          <div className="font-mono text-[11px] text-[#111113]/65">
            Klik <strong className="text-[#111113]">Edit Baris</strong> untuk menyunting sel langsung dari web lalu menyinkronkan ke Google Sheets.
          </div>
        </div>

        {activeSheetTab === 'pegawai' && (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75">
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
              <tbody className="divide-y divide-[#111113]/20">
                {employees.length === 0 ? (
                  <tr>
                    <td colSpan={10} className="py-8 text-center text-[#111113]/60">
                      Belum ada baris pegawai.
                    </td>
                  </tr>
                ) : (
                  employees.map((emp) => {
                    const isEditing = editingRowId === emp.id && draftEmployee;
                    return (
                      <tr key={emp.id} className="hover:bg-[#F8F7F4]/70">
                        <td className="py-2 px-3 font-mono text-[#111113]/75">{emp.nip}</td>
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
                              className="w-full px-2 py-1 border border-[#111113] bg-white font-mono text-xs"
                            />
                          ) : (
                            <span className="font-semibold text-[#111113]">{emp.fullName}</span>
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
                              className="px-2 py-1 border border-[#111113] bg-white font-mono text-xs"
                            >
                              {RANKS.map((r) => (
                                <option key={r.id} value={r.id}>
                                  {r.title}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-[#111113]/80">{emp.rankId}</span>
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
                              className="px-2 py-1 border border-[#111113] bg-white font-mono text-xs"
                            >
                              <option value="">— Kosong —</option>
                              {DEPARTMENTS.map((d) => (
                                <option key={d.id} value={d.id}>
                                  {d.shortName}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <span className="font-mono text-[#111113]/80">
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
                              className="w-16 px-2 py-1 border border-[#111113] bg-white text-right font-mono text-xs"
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
                              className="w-16 px-2 py-1 border border-[#111113] bg-white text-right font-mono text-xs"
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
                              className="w-16 px-2 py-1 border border-[#111113] bg-white text-right font-mono text-xs"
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
                              className="px-2 py-1 border border-[#111113] bg-white font-mono text-xs"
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
                              className="w-full px-2 py-1 border border-[#111113] bg-white font-mono text-xs"
                            />
                          ) : (
                            <span className="text-[#111113]/65">{emp.notes || '—'}</span>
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
                                className="inline-flex items-center gap-1 px-2.5 py-1 bg-[#15803d] text-white font-mono text-[10px] font-bold uppercase tracking-wider cursor-pointer"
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
                                className="px-2 py-1 border border-[#111113] bg-white font-mono text-[10px] font-bold uppercase text-[#111113] cursor-pointer"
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
                              className="font-mono text-[11px] font-bold uppercase tracking-wider text-[#111113] hover:text-[#d35400] underline cursor-pointer"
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
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75">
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
              <tbody className="divide-y divide-[#111113]/20">
                {attendanceLogs.length === 0 ? (
                  <tr>
                    <td colSpan={8} className="py-8 text-center text-[#111113]/60">
                      Belum ada catatan absensi.
                    </td>
                  </tr>
                ) : (
                  attendanceLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-[#F8F7F4]/70">
                      <td className="py-2 px-3 font-mono text-[#111113]/75">{log.nip}</td>
                      <td className="py-2 px-3 font-semibold text-[#111113]">
                        {log.employeeName}
                      </td>
                      <td className="py-2 px-3 font-mono">{log.date}</td>
                      <td className="py-2 px-3 font-mono">{log.clockInIso}</td>
                      <td className="py-2 px-3 font-mono">{log.clockOutIso || '—'}</td>
                      <td className="py-2 px-3 text-right font-mono font-semibold">
                        {log.durationHours.toFixed(2)}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold text-[11px]">
                        {log.status === 'on_duty' ? (
                          <span className="text-[#15803d]">SEDANG BERTUGAS</span>
                        ) : (
                          <span className="text-[#111113]/70">SELESAI</span>
                        )}
                      </td>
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
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75">
                  <th className="py-2.5 px-3">NIP</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Profil DISC</th>
                  <th className="py-2.5 px-3">Archetype</th>
                  <th className="py-2.5 px-3 text-right">Skor Akhir</th>
                  <th className="py-2.5 px-3">Divisi Rekomendasi</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20">
                {assessments.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#111113]/60">
                      Belum ada hasil asesmen.
                    </td>
                  </tr>
                ) : (
                  assessments.map((a) => (
                    <tr key={a.id} className="hover:bg-[#F8F7F4]/70">
                      <td className="py-2 px-3 font-mono text-[#111113]/75">{a.nip}</td>
                      <td className="py-2 px-3 font-semibold text-[#111113]">{a.employeeName}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[#d35400]">
                        {a.discResult.profileCode}
                      </td>
                      <td className="py-2 px-3">{a.discResult.archetypeTitle}</td>
                      <td className="py-2 px-3 text-right font-mono font-bold">
                        {a.competencyScores.overall}/100
                      </td>
                      <td className="py-2 px-3 font-mono">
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
                <tr className="border-b-2 border-[#111113] bg-[#F8F7F4] font-mono text-[10px] font-bold uppercase tracking-[0.12em] text-[#111113]/75">
                  <th className="py-2.5 px-3">ID Akun</th>
                  <th className="py-2.5 px-3">Username</th>
                  <th className="py-2.5 px-3">Nama Lengkap</th>
                  <th className="py-2.5 px-3">Peran</th>
                  <th className="py-2.5 px-3">Hash Password (scrypt)</th>
                  <th className="py-2.5 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/20">
                {hrAccounts.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-[#111113]/60">
                      Belum ada akun HR pada tab {TAB_AKUN_HR}.
                    </td>
                  </tr>
                ) : (
                  hrAccounts.map((acc) => (
                    <tr key={acc.id} className="hover:bg-[#F8F7F4]/70">
                      <td className="py-2 px-3 font-mono text-[#111113]/60">{acc.id}</td>
                      <td className="py-2 px-3 font-mono font-bold text-[#111113]">
                        {acc.username}
                      </td>
                      <td className="py-2 px-3">{acc.displayName}</td>
                      <td className="py-2 px-3 font-mono uppercase">{acc.role}</td>
                      <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/60 truncate max-w-[260px]">
                        {acc.passwordHash}
                      </td>
                      <td className="py-2 px-3 font-mono font-bold">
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
