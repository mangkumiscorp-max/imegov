import fs from 'fs';
import path from 'path';
import type { SavedAssessmentSession } from '../components/AssessmentView.tsx';
import {
  assessmentToSheetRow,
  attendanceToSheetRow,
  employeeToSheetRow,
  getDefaultQuestionBank,
  hrAccountToSheetRow,
  parseAbsensiRowsToAttendance,
  parseAsesmenRowsToAssessments,
  parseHrAccountsFromSheetRows,
  parsePegawaiRowsToEmployees,
  parseQuestionBankFromSettings,
  sanitizeCompetencyQuestions,
  sanitizeDiscBlocks,
  validateAppsScriptWebAppUrl,
} from './sheetScriptClient.ts';
import type {
  AssessmentQuestionBank,
  AttendanceMethod,
  AttendanceRecord,
  CompetencyScores,
  DepartmentId,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HrAccountCredential,
  LeaveRequestRecord,
  WorkspaceSheetConfig,
} from '../types/hr.ts';

export class DomainError extends Error {
  statusCode: number;
  constructor(statusCode: number, message: string) {
    super(message);
    this.statusCode = statusCode;
  }
}

export interface AppsScriptSnapshotPayload {
  ok: boolean;
  statusCode?: number;
  error?: string;
  spreadsheetId: string;
  spreadsheetTitle: string;
  spreadsheetUrl: string;
  pegawaiRows: string[][];
  absensiRows: string[][];
  asesmenRows: string[][];
  akunRows: string[][];
  suratIzinRows: string[][];
  dinasLuarRows: string[][];
  izinRows: string[][];
  supportsSplitLeaveTabs: boolean;
  settings: Record<string, string>;
  fetchedAt: string;
}

const CONNECTOR_FILE_PATH = path.resolve(process.cwd(), '.sheet-connector.json');
let runtimeMemoryScriptUrl = '';
let explicitlyDisconnectedAt = 0;

const snapshotCache = new Map<
  string,
  { data: AppsScriptSnapshotPayload; expiresAt: number }
>();
const CACHE_TTL_MS = 2000;

function readSavedConnectorFile(): string {
  try {
    if (!fs.existsSync(CONNECTOR_FILE_PATH)) return '';
    const raw = fs.readFileSync(CONNECTOR_FILE_PATH, 'utf8');
    const parsed = JSON.parse(raw) as { scriptUrl?: string };
    const check = validateAppsScriptWebAppUrl(parsed?.scriptUrl || '');
    return check.valid ? check.normalizedUrl : '';
  } catch {
    return '';
  }
}

function writeSavedConnectorFile(scriptUrl: string): boolean {
  try {
    if (!scriptUrl) {
      if (fs.existsSync(CONNECTOR_FILE_PATH)) {
        fs.unlinkSync(CONNECTOR_FILE_PATH);
      }
      return true;
    }
    fs.writeFileSync(
      CONNECTOR_FILE_PATH,
      JSON.stringify({ scriptUrl, updatedAt: new Date().toISOString() }, null, 2),
      'utf8'
    );
    return true;
  } catch {
    return false;
  }
}

export function resolveSheetScriptConnection(headerScriptUrl?: string): {
  scriptUrl: string | null;
  source: 'env' | 'server' | 'client' | 'none';
} {
  const envUrlRaw = (
    process.env.GOOGLE_SHEET_WEBAPP_URL ||
    process.env.APPS_SCRIPT_URL ||
    ''
  ).trim();
  if (envUrlRaw) {
    const check = validateAppsScriptWebAppUrl(envUrlRaw);
    if (check.valid) {
      return { scriptUrl: check.normalizedUrl, source: 'env' };
    }
  }

  const fileUrl = readSavedConnectorFile();
  if (fileUrl) {
    return { scriptUrl: fileUrl, source: 'server' };
  }

  if (runtimeMemoryScriptUrl) {
    return { scriptUrl: runtimeMemoryScriptUrl, source: 'server' };
  }

  if (headerScriptUrl && headerScriptUrl.trim()) {
    const recentlyDisconnected =
      explicitlyDisconnectedAt > 0 && Date.now() - explicitlyDisconnectedAt < 30000;
    if (!recentlyDisconnected) {
      const check = validateAppsScriptWebAppUrl(headerScriptUrl);
      if (check.valid) {
        runtimeMemoryScriptUrl = check.normalizedUrl;
        writeSavedConnectorFile(check.normalizedUrl);
        return { scriptUrl: check.normalizedUrl, source: 'server' };
      }
    }
  }

  return { scriptUrl: null, source: 'none' };
}

export function clearSnapshotCache(scriptUrl?: string | null) {
  if (scriptUrl) {
    snapshotCache.delete(scriptUrl);
  } else {
    snapshotCache.clear();
  }
}

function assertSnapshotValid(json: unknown): AppsScriptSnapshotPayload {
  const data = json as AppsScriptSnapshotPayload | null;
  if (!data || typeof data !== 'object' || !data.ok) {
    const code = typeof data?.statusCode === 'number' ? data.statusCode : 500;
    const msg =
      typeof data?.error === 'string' && data.error.trim()
        ? data.error.trim()
        : 'Gagal membaca data dari Google Sheet Apps Script.';
    throw new DomainError(code, msg);
  }
  return {
    ok: true,
    spreadsheetId: String(data.spreadsheetId || ''),
    spreadsheetTitle: String(data.spreadsheetTitle || 'Database Google Sheet'),
    spreadsheetUrl: String(data.spreadsheetUrl || ''),
    pegawaiRows: Array.isArray(data.pegawaiRows) ? data.pegawaiRows : [],
    absensiRows: Array.isArray(data.absensiRows) ? data.absensiRows : [],
    asesmenRows: Array.isArray(data.asesmenRows) ? data.asesmenRows : [],
    akunRows: Array.isArray(data.akunRows) ? data.akunRows : [],
    suratIzinRows: Array.isArray(data.suratIzinRows) ? data.suratIzinRows : [],
    dinasLuarRows: Array.isArray(data.dinasLuarRows) ? data.dinasLuarRows : [],
    izinRows: Array.isArray(data.izinRows) ? data.izinRows : [],
    supportsSplitLeaveTabs:
      Array.isArray(data.suratIzinRows) && Array.isArray(data.dinasLuarRows),
    settings: data.settings && typeof data.settings === 'object' ? data.settings : {},
    fetchedAt: String(data.fetchedAt || new Date().toISOString()),
  };
}

async function parseAppsScriptHttpResponse(res: Response): Promise<Record<string, unknown>> {
  const rawText = await res.text();
  const trimmed = rawText.trim();
  if (!trimmed) {
    throw new DomainError(
      502,
      'Google Apps Script mengembalikan respons kosong. Periksa kembali deployment Web App Anda.'
    );
  }
  if (trimmed.startsWith('<')) {
    throw new DomainError(
      400,
      'Deployment Apps Script mengembalikan halaman HTML/login Google. Pastikan saat Deploy → Web App di Google Sheet, "Yang memiliki akses (Who has access)" disetel ke "Siapa saja (Anyone)".'
    );
  }
  try {
    return JSON.parse(trimmed) as Record<string, unknown>;
  } catch {
    throw new DomainError(
      502,
      'Respons dari link Apps Script bukan JSON yang valid. Pastikan script Code.gs sudah ditempel lengkap dan di-deploy ulang sebagai Versi Baru.'
    );
  }
}

export async function fetchSheetSnapshot(
  scriptUrl: string,
  bypassCache = false
): Promise<AppsScriptSnapshotPayload> {
  if (!bypassCache) {
    const cached = snapshotCache.get(scriptUrl);
    if (cached && cached.expiresAt > Date.now()) {
      return cached.data;
    }
  }

  let res: Response;
  try {
    res = await fetch(scriptUrl, {
      method: 'GET',
      redirect: 'follow',
      signal: AbortSignal.timeout(20000),
    });
  } catch (err) {
    throw new DomainError(
      502,
      err instanceof Error
        ? `Tidak dapat menghubungi Google Sheet Apps Script: ${err.message}`
        : 'Tidak dapat menghubungi Google Sheet Apps Script.'
    );
  }

  const parsed = await parseAppsScriptHttpResponse(res);
  const snap = assertSnapshotValid(parsed);
  snapshotCache.set(scriptUrl, {
    data: snap,
    expiresAt: Date.now() + CACHE_TTL_MS,
  });
  return snap;
}

async function callSheetAction<T extends object = Record<string, unknown>>(
  scriptUrl: string,
  payload: Record<string, unknown>,
  timeoutMs = 30000
): Promise<T & { snapshot?: AppsScriptSnapshotPayload }> {
  let res: Response;
  try {
    res = await fetch(scriptUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'text/plain;charset=utf-8',
      },
      body: JSON.stringify(payload),
      redirect: 'follow',
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (err) {
    throw new DomainError(
      502,
      err instanceof Error
        ? `Gagal mengirim data ke Google Sheet: ${err.message}`
        : 'Gagal mengirim data ke Google Sheet.'
    );
  }

  const parsed = await parseAppsScriptHttpResponse(res);
  if (!parsed.ok) {
    const status = typeof parsed.statusCode === 'number' ? parsed.statusCode : 400;
    const message =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error.trim()
        : 'Operasi Google Sheet ditolak.';
    throw new DomainError(status, message);
  }

  if (parsed.snapshot && typeof parsed.snapshot === 'object') {
    const validatedSnap = assertSnapshotValid(parsed.snapshot);
    snapshotCache.set(scriptUrl, {
      data: validatedSnap,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    return {
      ...(parsed as T),
      snapshot: validatedSnap,
    };
  }

  clearSnapshotCache(scriptUrl);
  return parsed as T & { snapshot?: AppsScriptSnapshotPayload };
}

function requireScriptUrl(headerScriptUrl?: string): string {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    throw new DomainError(
      503,
      'Database Google Sheet belum dihubungkan. Masuk sebagai Admin lalu tempel link Web App Google Apps Script di menu Database Google Sheet.'
    );
  }
  return resolved.scriptUrl;
}

export async function connectSheetScriptUrl(rawUrl: string): Promise<{
  scriptUrl: string;
  source: 'env' | 'server' | 'client' | 'none';
  snapshot: AppsScriptSnapshotPayload;
}> {
  const check = validateAppsScriptWebAppUrl(rawUrl);
  if (!check.valid) {
    throw new DomainError(400, check.error || 'Link Google Apps Script tidak valid.');
  }
  const normalizedUrl = check.normalizedUrl;
  const result = await callSheetAction<AppsScriptSnapshotPayload>(normalizedUrl, {
    action: 'init',
  });
  const snap = result.snapshot ?? (await fetchSheetSnapshot(normalizedUrl, true));

  explicitlyDisconnectedAt = 0;
  runtimeMemoryScriptUrl = normalizedUrl;
  writeSavedConnectorFile(normalizedUrl);
  const resolved = resolveSheetScriptConnection(normalizedUrl);
  return {
    scriptUrl: normalizedUrl,
    source: resolved.source,
    snapshot: snap,
  };
}

export async function disconnectSheetScriptUrl(): Promise<void> {
  explicitlyDisconnectedAt = Date.now();
  runtimeMemoryScriptUrl = '';
  writeSavedConnectorFile('');
  clearSnapshotCache();
}

export async function getConnectorStatus(headerScriptUrl?: string): Promise<{
  connected: boolean;
  scriptUrl: string | null;
  source: 'env' | 'server' | 'client' | 'none';
  workspaceConfig: WorkspaceSheetConfig | null;
  snapshotError?: string;
}> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return {
      connected: false,
      scriptUrl: null,
      source: 'none',
      workspaceConfig: null,
    };
  }
  try {
    const snap = await fetchSheetSnapshot(resolved.scriptUrl);
    return {
      connected: true,
      scriptUrl: resolved.scriptUrl,
      source: resolved.source,
      workspaceConfig: {
        id: 'primary_workspace',
        spreadsheetId: snap.spreadsheetId,
        spreadsheetTitle: snap.spreadsheetTitle,
        spreadsheetUrl: snap.spreadsheetUrl,
        scriptUrl: resolved.scriptUrl,
        source: resolved.source,
        autoPullEnabled: snap.settings?.auto_pull_enabled !== 'false',
        supportsSplitLeaveTabs: snap.supportsSplitLeaveTabs,
        lastSyncedAt: snap.fetchedAt,
        ownerUid: 'admin_primary',
      },
    };
  } catch (err) {
    return {
      connected: true,
      scriptUrl: resolved.scriptUrl,
      source: resolved.source,
      workspaceConfig: {
        id: 'primary_workspace',
        spreadsheetId: 'Menghubungkan ulang...',
        spreadsheetTitle: 'Database Google Sheet Tersimpan',
        spreadsheetUrl: '',
        scriptUrl: resolved.scriptUrl,
        source: resolved.source,
        autoPullEnabled: true,
        lastSyncedAt: '',
        ownerUid: 'admin_primary',
      },
      snapshotError: err instanceof Error ? err.message : 'Gagal terhubung ke Google Sheet.',
    };
  }
}

export async function getSessionEpoch(headerScriptUrl?: string): Promise<string> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return '1';
  }
  try {
    const snap = await fetchSheetSnapshot(resolved.scriptUrl);
    return (snap.settings?.session_epoch || '1').trim() || '1';
  } catch {
    return '1';
  }
}

export async function rotateSessionEpoch(headerScriptUrl?: string): Promise<string> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const res = await callSheetAction<{ sessionEpoch?: string }>(scriptUrl, {
    action: 'rotateSessionEpoch',
  });
  return String(res.sessionEpoch || '2');
}

export async function listHrAccounts(headerScriptUrl?: string): Promise<HrAccountCredential[]> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) return [];
  const snap = await fetchSheetSnapshot(resolved.scriptUrl);
  return parseHrAccountsFromSheetRows(snap.akunRows, 'admin_primary');
}

export async function findHrAccountByUsername(
  username: string,
  headerScriptUrl?: string
): Promise<HrAccountCredential | null> {
  const target = username.trim().toLowerCase();
  if (!target) return null;
  const accounts = await listHrAccounts(headerScriptUrl);
  return accounts.find((a) => a.username.toLowerCase() === target) ?? null;
}

export async function upsertHrAccountRecord(
  account: HrAccountCredential,
  headerScriptUrl?: string
): Promise<HrAccountCredential> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const normalized: HrAccountCredential = {
    ...account,
    username: account.username.trim().toLowerCase(),
    ownerUid: account.ownerUid || 'admin_primary',
  };
  await callSheetAction(scriptUrl, {
    action: 'upsertHrAccount',
    row: hrAccountToSheetRow(normalized),
  });
  return normalized;
}

export async function setHrAccountActiveStatus(
  id: string,
  active: boolean,
  headerScriptUrl?: string
): Promise<HrAccountCredential> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  await callSheetAction(scriptUrl, {
    action: 'toggleHrAccount',
    accountId: id,
    active,
  });
  const accounts = await listHrAccounts(scriptUrl);
  const updated = accounts.find((a) => a.id === id);
  if (!updated) {
    throw new DomainError(404, 'Akun HR tidak ditemukan.');
  }
  return updated;
}

export async function deleteHrAccountRecord(
  id: string,
  headerScriptUrl?: string
): Promise<void> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  await callSheetAction(scriptUrl, {
    action: 'deleteHrAccount',
    accountId: id,
  });
}

export async function toggleEmployeeHrAccess(
  params: {
    employeeId: string;
    enabled: boolean;
    customPassword?: string;
    ownerUid?: string;
    hashPassword: (rawPassword: string) => string;
  },
  headerScriptUrl?: string
): Promise<{
  employee: EmployeeRecord;
  account: HrAccountCredential | null;
  isNewlyCreated: boolean;
  defaultPassword: string | null;
}> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const snap = await fetchSheetSnapshot(scriptUrl, true);
  const employees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');
  const employee = employees.find((e) => e.id === params.employeeId);
  if (!employee) {
    throw new DomainError(404, 'Data pegawai tidak ditemukan di Google Sheet.');
  }

  const accounts = parseHrAccountsFromSheetRows(snap.akunRows, 'admin_primary');
  const empAccountId = `hr_emp_${employee.id}`;
  const cleanNipUser = employee.nip
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  const fallbackNameUser = employee.fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48);
  const targetUsername =
    cleanNipUser.length >= 2
      ? cleanNipUser
      : fallbackNameUser.length >= 2
      ? fallbackNameUser
      : `hr.${employee.id.slice(-6).toLowerCase()}`;

  const existing = accounts.find(
    (a) =>
      a.id === empAccountId ||
      (a.role === 'hr' && a.username.toLowerCase() === targetUsername)
  );

  if (!params.enabled) {
    if (!existing) {
      return {
        employee,
        account: null,
        isNewlyCreated: false,
        defaultPassword: null,
      };
    }
    const updated = await setHrAccountActiveStatus(existing.id, false, scriptUrl);
    return {
      employee,
      account: updated,
      isNewlyCreated: false,
      defaultPassword: null,
    };
  }

  const customPw = typeof params.customPassword === 'string' ? params.customPassword.trim() : '';
  const defaultNipPw = employee.nip.trim().toUpperCase() || targetUsername.toUpperCase();

  if (existing) {
    const nextHash = customPw ? params.hashPassword(customPw) : existing.passwordHash;
    const updated = await upsertHrAccountRecord(
      {
        ...existing,
        username: existing.username || targetUsername,
        displayName: employee.fullName,
        role: 'hr',
        passwordHash: nextHash,
        active: true,
        ownerUid: params.ownerUid || existing.ownerUid || 'admin_primary',
      },
      scriptUrl
    );
    return {
      employee,
      account: updated,
      isNewlyCreated: false,
      defaultPassword: customPw || null,
    };
  }

  const initialPassword = customPw || defaultNipPw;
  const created = await upsertHrAccountRecord(
    {
      id: empAccountId,
      username: targetUsername,
      displayName: employee.fullName,
      role: 'hr',
      passwordHash: params.hashPassword(initialPassword),
      active: true,
      ownerUid: params.ownerUid || 'admin_primary',
    },
    scriptUrl
  );
  return {
    employee,
    account: created,
    isNewlyCreated: true,
    defaultPassword: initialPassword,
  };
}

function normalizeNipStrict(nip: string): string {
  return nip.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
}

export function findActiveHrInSnapshot(
  snap: AppsScriptSnapshotPayload,
  employeeId: string,
  nip?: string
): {
  employee: EmployeeRecord;
  hrAccount: HrAccountCredential;
  sessionEpoch: string;
} | null {
  const cleanId = employeeId.trim();
  if (!cleanId) return null;

  const employees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');
  const normalizedNip = nip ? normalizeNipStrict(nip) : '';
  const employee = employees.find((e) => {
    if (e.id !== cleanId) return false;
    if (normalizedNip && normalizeNipStrict(e.nip) !== normalizedNip) return false;
    return true;
  });
  if (!employee) {
    return null;
  }

  const accounts = parseHrAccountsFromSheetRows(snap.akunRows, 'admin_primary');
  const empAccountId = `hr_emp_${employee.id}`;
  const cleanNipUser = employee.nip
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9._-]/g, '');
  const fallbackNameUser = employee.fullName
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '.')
    .replace(/^\.+|\.+$/g, '')
    .slice(0, 48);
  const normalizedFullName = employee.fullName.trim().toLowerCase();

  // Strictly match active HR accounts only (never auto-login Admin accounts)
  const hrAccount = accounts.find(
    (a) =>
      a.active &&
      a.role === 'hr' &&
      (a.id === empAccountId ||
        (cleanNipUser.length >= 2 && a.username.toLowerCase() === cleanNipUser) ||
        (fallbackNameUser.length >= 2 && a.username.toLowerCase() === fallbackNameUser) ||
        (normalizedFullName.length >= 2 &&
          a.displayName.trim().toLowerCase() === normalizedFullName))
  );
  if (!hrAccount) {
    return null;
  }

  const sessionEpoch = (snap.settings?.session_epoch || '1').trim() || '1';
  return {
    employee,
    hrAccount,
    sessionEpoch,
  };
}

// Ranks corresponding to the Discord approval role tags:
// @Head of Ministry (Gov), @Head of Oversight (Gov), @Secretary (Gov)
const LEAVE_APPROVER_RANK_LABELS: Partial<Record<string, string>> = {
  head_of_ministry: 'Head of Ministry (Gov)',
  deputy_of_ministry: 'Head of Ministry (Gov)',
  inspector_general: 'Head of Oversight (Gov)',
  deputy_inspector_general: 'Head of Oversight (Gov)',
  executive_secretary: 'Secretary (Gov)',
  deputy_executive_secretary: 'Secretary (Gov)',
  secretary_department: 'Secretary (Gov)',
};

export interface PortalAutoLoginMatch {
  role: 'hr' | 'approver';
  employee: EmployeeRecord;
  sessionEpoch: string;
  accountId: string;
  username: string;
  displayName: string;
  approverTitle?: string;
}

export function findLeaveApproverInSnapshot(
  snap: AppsScriptSnapshotPayload,
  employeeId: string,
  nip?: string
): PortalAutoLoginMatch | null {
  const cleanId = employeeId.trim();
  if (!cleanId) return null;

  const employees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');
  const normalizedNip = nip ? normalizeNipStrict(nip) : '';
  const employee = employees.find((e) => {
    if (e.id !== cleanId) return false;
    if (normalizedNip && normalizeNipStrict(e.nip) !== normalizedNip) return false;
    return true;
  });
  if (!employee) return null;

  const approverLabel = LEAVE_APPROVER_RANK_LABELS[employee.rankId];
  if (!approverLabel) return null;

  const sessionEpoch = (snap.settings?.session_epoch || '1').trim() || '1';
  const cleanNip = employee.nip.trim().toLowerCase().replace(/[^a-z0-9._-]/g, '');
  return {
    role: 'approver',
    employee,
    sessionEpoch,
    accountId: `approver_emp_${employee.id}`,
    username: cleanNip || employee.id,
    displayName: employee.fullName,
    approverTitle: approverLabel,
  };
}

export function findPortalAccessInSnapshot(
  snap: AppsScriptSnapshotPayload,
  employeeId: string,
  nip?: string
): PortalAutoLoginMatch | null {
  const hrMatch = findActiveHrInSnapshot(snap, employeeId, nip);
  if (hrMatch) {
    return {
      role: 'hr',
      employee: hrMatch.employee,
      sessionEpoch: hrMatch.sessionEpoch,
      accountId: hrMatch.hrAccount.id,
      username: hrMatch.hrAccount.username,
      displayName: hrMatch.hrAccount.displayName || hrMatch.employee.fullName,
    };
  }
  return findLeaveApproverInSnapshot(snap, employeeId, nip);
}

export async function findActiveHrForEmployee(
  employeeId: string,
  nip: string,
  headerScriptUrl?: string
): Promise<{
  employee: EmployeeRecord;
  hrAccount: HrAccountCredential;
  sessionEpoch: string;
} | null> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return null;
  }
  const cleanId = employeeId.trim();
  const cleanNipUpper = normalizeNipStrict(nip);
  if (!cleanId || !cleanNipUpper) {
    return null;
  }

  const snap = await fetchSheetSnapshot(resolved.scriptUrl);
  const matched = findActiveHrInSnapshot(snap, cleanId, cleanNipUpper);
  if (matched) {
    return matched;
  }

  // Bypass 2s cache once in case Admin just checked this employee as HR moments ago
  const freshSnap = await fetchSheetSnapshot(resolved.scriptUrl, true);
  return findActiveHrInSnapshot(freshSnap, cleanId, cleanNipUpper);
}

export async function findPortalAccessForEmployee(
  employeeId: string,
  nip: string,
  headerScriptUrl?: string
): Promise<PortalAutoLoginMatch | null> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return null;
  }
  const cleanId = employeeId.trim();
  const cleanNipUpper = normalizeNipStrict(nip);
  if (!cleanId || !cleanNipUpper) {
    return null;
  }

  const snap = await fetchSheetSnapshot(resolved.scriptUrl);
  const matched = findPortalAccessInSnapshot(snap, cleanId, cleanNipUpper);
  if (matched) {
    return matched;
  }

  const freshSnap = await fetchSheetSnapshot(resolved.scriptUrl, true);
  return findPortalAccessInSnapshot(freshSnap, cleanId, cleanNipUpper);
}

export async function resolveHrAutoLoginFromClockAction(
  employeeId: string,
  snapshot?: AppsScriptSnapshotPayload,
  headerScriptUrl?: string
): Promise<{
  employee: EmployeeRecord;
  hrAccount: HrAccountCredential;
  sessionEpoch: string;
} | null> {
  if (snapshot) {
    return findActiveHrInSnapshot(snapshot, employeeId);
  }
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return null;
  }
  const freshSnap = await fetchSheetSnapshot(resolved.scriptUrl, true);
  return findActiveHrInSnapshot(freshSnap, employeeId);
}

export async function resolvePortalAutoLoginFromClockAction(
  employeeId: string,
  snapshot?: AppsScriptSnapshotPayload,
  headerScriptUrl?: string
): Promise<PortalAutoLoginMatch | null> {
  if (snapshot) {
    return findPortalAccessInSnapshot(snapshot, employeeId);
  }
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return null;
  }
  const freshSnap = await fetchSheetSnapshot(resolved.scriptUrl, true);
  return findPortalAccessInSnapshot(freshSnap, employeeId);
}

export async function getWorkspaceConfigRecord(
  headerScriptUrl?: string
): Promise<WorkspaceSheetConfig | null> {
  const status = await getConnectorStatus(headerScriptUrl);
  return status.workspaceConfig;
}

export async function updateWorkspaceAutoPull(
  enabled: boolean,
  headerScriptUrl?: string
): Promise<WorkspaceSheetConfig> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const res = await callSheetAction(scriptUrl, {
    action: 'setSetting',
    key: 'auto_pull_enabled',
    value: enabled ? 'true' : 'false',
  });
  const snap = res.snapshot ?? (await fetchSheetSnapshot(scriptUrl, true));
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  return {
    id: 'primary_workspace',
    spreadsheetId: snap.spreadsheetId,
    spreadsheetTitle: snap.spreadsheetTitle,
    spreadsheetUrl: snap.spreadsheetUrl,
    scriptUrl,
    source: resolved.source,
    autoPullEnabled: snap.settings?.auto_pull_enabled !== 'false',
    supportsSplitLeaveTabs: snap.supportsSplitLeaveTabs,
    lastSyncedAt: snap.fetchedAt,
    ownerUid: 'admin_primary',
  };
}

export async function getAssessmentQuestionBank(
  headerScriptUrl?: string
): Promise<AssessmentQuestionBank> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return getDefaultQuestionBank();
  }
  try {
    const snap = await fetchSheetSnapshot(resolved.scriptUrl);
    return parseQuestionBankFromSettings(snap.settings);
  } catch {
    return getDefaultQuestionBank();
  }
}

export async function saveAssessmentQuestionBank(
  input: {
    competencyQuestions?: unknown;
    discBlocks?: unknown;
    resetToDefault?: boolean;
  },
  headerScriptUrl?: string
): Promise<AssessmentQuestionBank> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const nowIso = new Date().toISOString();

  if (input.resetToDefault) {
    const defaults = getDefaultQuestionBank();
    await callSheetAction(scriptUrl, {
      action: 'setSetting',
      key: 'custom_competency_questions',
      value: '',
    });
    await callSheetAction(scriptUrl, {
      action: 'setSetting',
      key: 'custom_disc_blocks',
      value: '',
    });
    await callSheetAction(scriptUrl, {
      action: 'setSetting',
      key: 'question_bank_updated_at',
      value: nowIso,
    });
    return {
      ...defaults,
      updatedAt: nowIso,
    };
  }

  const competencyQuestions = sanitizeCompetencyQuestions(input.competencyQuestions);
  const discBlocks = sanitizeDiscBlocks(input.discBlocks);

  if (competencyQuestions.length < 1) {
    throw new DomainError(
      400,
      'Minimal harus ada 1 soal kompetensi yang lengkap (pertanyaan & 4 pilihan jawaban).'
    );
  }
  if (discBlocks.length < 1) {
    throw new DomainError(
      400,
      'Minimal harus ada 1 blok DISC yang lengkap (konteks & 4 pernyataan D, I, S, C).'
    );
  }

  const compJson = JSON.stringify(competencyQuestions);
  const discJson = JSON.stringify(discBlocks);

  if (compJson.length > 45000) {
    throw new DomainError(
      400,
      'Total ukuran Bank Soal Kompetensi melebihi batas sel Google Sheet (45.000 karakter). Kurangi sebagian teks atau jumlah soal.'
    );
  }
  if (discJson.length > 45000) {
    throw new DomainError(
      400,
      'Total ukuran Blok DISC melebihi batas sel Google Sheet (45.000 karakter).'
    );
  }

  await callSheetAction(scriptUrl, {
    action: 'setSetting',
    key: 'custom_competency_questions',
    value: compJson,
  });
  await callSheetAction(scriptUrl, {
    action: 'setSetting',
    key: 'custom_disc_blocks',
    value: discJson,
  });
  await callSheetAction(scriptUrl, {
    action: 'setSetting',
    key: 'question_bank_updated_at',
    value: nowIso,
  });

  return {
    competencyQuestions,
    discBlocks,
    updatedAt: nowIso,
  };
}

export async function getPublicTerminalSnapshot(headerScriptUrl?: string) {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return {
      sheetConnected: false,
      scriptUrl: null,
      sheetSource: 'none' as const,
      employees: [],
      attendanceLogs: [],
      questionBank: getDefaultQuestionBank(),
    };
  }
  const snap = await fetchSheetSnapshot(resolved.scriptUrl);
  const employees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');
  const attendanceLogs = parseAbsensiRowsToAttendance(snap.absensiRows, 'admin_primary');
  const questionBank = parseQuestionBankFromSettings(snap.settings);
  return {
    sheetConnected: true,
    scriptUrl: resolved.scriptUrl,
    sheetSource: resolved.source,
    employees: employees.map((e) => ({
      id: e.id,
      nip: e.nip,
      fullName: e.fullName,
      rankId: e.rankId,
      departmentId: e.departmentId,
      weeklyDutyHours: e.weeklyDutyHours,
      ownerUid: e.ownerUid,
      assessmentCompletedCount: e.assessmentCompletedCount ?? 0,
      assessmentRetakeAllowed: Boolean(e.assessmentRetakeAllowed),
      lastAssessmentAt: e.lastAssessmentAt ?? null,
      fitAndProperStatus: e.fitAndProperStatus,
      discProfileCode: e.discResult?.profileCode ?? null,
      competencyOverall: e.competencyScores?.overall ?? 0,
    })),
    attendanceLogs: attendanceLogs.slice(0, 2000),
    questionBank,
  };
}

export async function getWorkspaceSnapshot(
  headerScriptUrl?: string,
  bypassCache = false
) {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return {
      sheetConnected: false,
      scriptUrl: null,
      sheetSource: 'none' as const,
      employees: [] as EmployeeRecord[],
      attendanceLogs: [] as AttendanceRecord[],
      assessments: [] as SavedAssessmentSession[],
      questionBank: getDefaultQuestionBank(),
      rawSnapshot: null,
    };
  }
  const snap = await fetchSheetSnapshot(resolved.scriptUrl, bypassCache);
  return {
    sheetConnected: true,
    scriptUrl: resolved.scriptUrl,
    sheetSource: resolved.source,
    employees: parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary'),
    attendanceLogs: parseAbsensiRowsToAttendance(snap.absensiRows, 'admin_primary'),
    assessments: parseAsesmenRowsToAssessments(snap.asesmenRows),
    questionBank: parseQuestionBankFromSettings(snap.settings),
    rawSnapshot: {
      info: {
        spreadsheetId: snap.spreadsheetId,
        spreadsheetTitle: snap.spreadsheetTitle,
        spreadsheetUrl: snap.spreadsheetUrl,
        sheetTitles: [
          'Pegawai',
          'Absensi_Harian',
          'Asesmen_DISC',
          'Surat_Izin',
          'Dinas_Luar',
          'Akun_HR',
          'Pengaturan',
        ],
      },
      pegawaiRows: snap.pegawaiRows,
      absensiRows: snap.absensiRows,
      asesmenRows: snap.asesmenRows,
      akunRows: snap.akunRows,
      suratIzinRows: snap.suratIzinRows,
      dinasLuarRows: snap.dinasLuarRows,
      izinRows: snap.izinRows,
      settings: snap.settings,
      fetchedAt: snap.fetchedAt,
    },
  };
}

export async function createEmployeeRecord(
  emp: EmployeeRecord,
  headerScriptUrl?: string
): Promise<EmployeeRecord> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const cleanNip = emp.nip.trim().toUpperCase().slice(0, 32);
  const cleanCitizenId = (emp.citizenId || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
  const cleanEmp: EmployeeRecord = {
    ...emp,
    nip: cleanNip,
    citizenId: cleanCitizenId,
    employmentStatus: emp.employmentStatus === 'NON AKTIF' ? 'NON AKTIF' : 'AKTIF',
    fullName: emp.fullName.trim().slice(0, 100),
  };
  await callSheetAction(scriptUrl, {
    action: 'upsertEmployee',
    mode: 'create',
    row: employeeToSheetRow(cleanEmp),
  });
  return cleanEmp;
}

export async function updateEmployeeRecord(
  emp: EmployeeRecord,
  headerScriptUrl?: string
): Promise<EmployeeRecord> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const cleanNip = emp.nip.trim().toUpperCase().slice(0, 32);
  const cleanCitizenId = (emp.citizenId || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32);
  const cleanEmp: EmployeeRecord = {
    ...emp,
    nip: cleanNip,
    citizenId: cleanCitizenId,
    employmentStatus: emp.employmentStatus === 'NON AKTIF' ? 'NON AKTIF' : 'AKTIF',
    fullName: emp.fullName.trim().slice(0, 100),
  };
  await callSheetAction(scriptUrl, {
    action: 'upsertEmployee',
    mode: 'update',
    row: employeeToSheetRow(cleanEmp),
  });
  return cleanEmp;
}

export async function deleteEmployeeRecord(
  id: string,
  headerScriptUrl?: string
): Promise<void> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  await callSheetAction(scriptUrl, {
    action: 'deleteEmployee',
    employeeId: id,
  });
}

export async function batchImportEmployees(
  list: EmployeeRecord[],
  headerScriptUrl?: string
): Promise<number> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const rows = list.map((e) =>
    employeeToSheetRow({
      ...e,
      nip: e.nip.trim().toUpperCase().slice(0, 32),
      citizenId: (e.citizenId || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 32),
      employmentStatus: e.employmentStatus === 'NON AKTIF' ? 'NON AKTIF' : 'AKTIF',
      fullName: e.fullName.trim().slice(0, 100),
    })
  );
  const res = await callSheetAction<{ count?: number }>(
    scriptUrl,
    {
      action: 'batchUpsertEmployees',
      rows,
    },
    45000
  );
  return typeof res.count === 'number' ? res.count : rows.length;
}

export async function saveAssessmentTransactional(
  params: {
    mode: 'existing' | 'new';
    employeeId: string;
    assessmentId: string;
    newEmployee?: {
      fullName: string;
      nip: string;
      departmentId: DepartmentId | null;
      joinDate: string;
    };
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
    passedStatus: FitAndProperStatus;
    ownerUid: string;
  },
  headerScriptUrl?: string
): Promise<SavedAssessmentSession> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const snap = await fetchSheetSnapshot(scriptUrl, true);
  const existingEmployees = parsePegawaiRowsToEmployees(snap.pegawaiRows, params.ownerUid);

  const nowIso = new Date().toISOString();
  let targetEmp: EmployeeRecord;
  if (params.mode === 'new' && params.newEmployee) {
    const cleanNip = params.newEmployee.nip.trim().toUpperCase().slice(0, 32);
    const cleanName = params.newEmployee.fullName.trim().slice(0, 100);
    targetEmp = {
      id: params.employeeId,
      nip: cleanNip,
      fullName: cleanName,
      rankId: 'intern',
      departmentId: params.newEmployee.departmentId ?? params.recommendedDepartmentId ?? null,
      joinDate: params.newEmployee.joinDate || new Date().toISOString().slice(0, 10),
      activeDaysInRank: 0,
      weeklyDutyHours: 0,
      ethicsDeductionPoints: 0,
      activeSP: 'None',
      fitAndProperStatus: params.passedStatus,
      prokerPresented: false,
      homRecommendation: 'Belum Ada',
      discResult: params.discResult,
      competencyScores: params.competencyScores,
      recommendedDepartmentId: params.recommendedDepartmentId ?? null,
      infractionHistory: [],
      notes: `Onboarding DISC ${params.discResult.profileCode} (${params.discResult.archetypeTitle}). Rekomendasi divisi: ${params.recommendedDepartmentId ?? '-'}.`,
      assessmentCompletedCount: 1,
      assessmentRetakeAllowed: false,
      lastAssessmentAt: nowIso,
      ownerUid: params.ownerUid || 'admin_primary',
    };
  } else {
    const found = existingEmployees.find((e) => e.id === params.employeeId);
    if (!found) {
      throw new DomainError(404, 'Pegawai yang dinilai tidak ditemukan di Google Sheet.');
    }
    const prevCount = found.assessmentCompletedCount ?? 0;
    targetEmp = {
      ...found,
      discResult: params.discResult,
      competencyScores: params.competencyScores,
      recommendedDepartmentId: params.recommendedDepartmentId ?? found.recommendedDepartmentId,
      fitAndProperStatus: params.passedStatus,
      assessmentCompletedCount: prevCount + 1,
      assessmentRetakeAllowed: false,
      lastAssessmentAt: nowIso,
    };
  }

  const assessment: SavedAssessmentSession = {
    id: params.assessmentId,
    employeeId: targetEmp.id,
    employeeName: targetEmp.fullName,
    nip: targetEmp.nip,
    discResult: params.discResult,
    competencyScores: params.competencyScores,
    recommendedDepartmentId: params.recommendedDepartmentId ?? null,
  };

  await callSheetAction(scriptUrl, {
    action: 'saveAssessment',
    employeeRow: employeeToSheetRow(targetEmp),
    assessmentRow: assessmentToSheetRow(assessment),
  });

  return assessment;
}

export async function setEmployeeAssessmentRetakePermission(
  employeeId: string,
  allowed: boolean,
  headerScriptUrl?: string
): Promise<EmployeeRecord> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const snap = await fetchSheetSnapshot(scriptUrl, true);
  const employees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');
  const existing = employees.find((e) => e.id === employeeId);
  if (!existing) {
    throw new DomainError(404, 'Data pegawai tidak ditemukan di Google Sheet.');
  }

  const updated: EmployeeRecord = {
    ...existing,
    assessmentRetakeAllowed: Boolean(allowed),
  };

  await callSheetAction(scriptUrl, {
    action: 'upsertEmployee',
    mode: 'update',
    row: employeeToSheetRow(updated),
  });

  return updated;
}

export async function submitSelfAssessmentTransactional(
  params: {
    employeeId: string;
    nip: string;
    assessmentId: string;
    discResult: DISCProfileResult;
    competencyScores: CompetencyScores;
    recommendedDepartmentId: DepartmentId | null;
  },
  headerScriptUrl?: string
): Promise<{ assessment: SavedAssessmentSession; employee: EmployeeRecord }> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const snap = await fetchSheetSnapshot(scriptUrl, true);
  const existingEmployees = parsePegawaiRowsToEmployees(snap.pegawaiRows, 'admin_primary');

  const cleanNip = params.nip.trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
  const found = existingEmployees.find(
    (e) => e.id === params.employeeId && e.nip.toUpperCase() === cleanNip
  );

  if (!found) {
    throw new DomainError(
      404,
      'Identitas pegawai tidak ditemukan atau NIP tidak cocok dengan database.'
    );
  }

  const completedCount = found.assessmentCompletedCount ?? 0;
  const retakeAllowed = Boolean(found.assessmentRetakeAllowed);

  if (completedCount >= 1 && !retakeAllowed) {
    throw new DomainError(
      403,
      'Anda sudah mengisi asesmen wajib. Asesmen mandiri hanya dapat diisi 1 kali sebelum HR memberikan izin asesmen ulang.'
    );
  }

  const overall = Math.max(0, Math.min(100, Math.round(Number(params.competencyScores.overall) || 0)));
  const passedStatus: FitAndProperStatus =
    overall >= 75 ? 'Lulus' : overall >= 60 ? 'Lulus Bersyarat' : 'Tidak Lulus';
  const nowIso = new Date().toISOString();

  const updatedEmp: EmployeeRecord = {
    ...found,
    discResult: params.discResult,
    competencyScores: {
      pemahaman_dasar: Math.max(0, Math.min(100, Math.round(Number(params.competencyScores.pemahaman_dasar) || 0))),
      sop_pelayanan: Math.max(0, Math.min(100, Math.round(Number(params.competencyScores.sop_pelayanan) || 0))),
      etika_disiplin: Math.max(0, Math.min(100, Math.round(Number(params.competencyScores.etika_disiplin) || 0))),
      pengetahuan_divisi: Math.max(0, Math.min(100, Math.round(Number(params.competencyScores.pengetahuan_divisi) || 0))),
      overall,
    },
    recommendedDepartmentId: params.recommendedDepartmentId ?? found.recommendedDepartmentId,
    fitAndProperStatus: passedStatus,
    assessmentCompletedCount: completedCount + 1,
    assessmentRetakeAllowed: false,
    lastAssessmentAt: nowIso,
  };

  const assessment: SavedAssessmentSession = {
    id: params.assessmentId,
    employeeId: updatedEmp.id,
    employeeName: updatedEmp.fullName,
    nip: updatedEmp.nip,
    discResult: params.discResult,
    competencyScores: updatedEmp.competencyScores,
    recommendedDepartmentId: updatedEmp.recommendedDepartmentId,
  };

  await callSheetAction(scriptUrl, {
    action: 'saveAssessment',
    employeeRow: employeeToSheetRow(updatedEmp),
    assessmentRow: assessmentToSheetRow(assessment),
  });

  return { assessment, employee: updatedEmp };
}

export async function clockInTransactional(
  params: {
    logId: string;
    employeeId: string;
    tapMethod: AttendanceMethod;
    rawTapSummary: string;
    dateStr: string;
    clockInIso: string;
  },
  headerScriptUrl?: string
): Promise<{ log: AttendanceRecord; snapshot?: AppsScriptSnapshotPayload }> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const log: AttendanceRecord = {
    id: params.logId,
    employeeId: params.employeeId,
    nip: '',
    employeeName: '',
    departmentId: null,
    rankId: 'intern',
    date: params.dateStr,
    clockInIso: params.clockInIso,
    clockOutIso: null,
    durationHours: 0,
    status: 'on_duty',
    tapMethod: params.tapMethod,
    rawTapSummary: params.rawTapSummary,
    ownerUid: 'admin_primary',
  };
  const res = await callSheetAction<{ row?: string[] }>(scriptUrl, {
    action: 'clockIn',
    row: attendanceToSheetRow(log),
  });
  let finalLog = log;
  if (Array.isArray(res.row)) {
    const parsed = parseAbsensiRowsToAttendance([[], res.row], 'admin_primary');
    if (parsed[0]) finalLog = parsed[0];
  }
  return {
    log: finalLog,
    snapshot: res.snapshot,
  };
}

export async function clockOutTransactional(
  params: {
    employeeId: string;
    logId?: string;
    clockOutIso: string;
  },
  headerScriptUrl?: string
): Promise<{
  log: AttendanceRecord;
  weeklyDutyHours: number;
  snapshot?: AppsScriptSnapshotPayload;
}> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const res = await callSheetAction<{
    row?: string[];
    weeklyDutyHours?: number;
  }>(scriptUrl, {
    action: 'clockOut',
    employeeId: params.employeeId,
    logId: params.logId || '',
    clockOutIso: params.clockOutIso,
  });

  let parsedLog: AttendanceRecord | undefined;
  if (Array.isArray(res.row)) {
    parsedLog = parseAbsensiRowsToAttendance([[], res.row], 'admin_primary')[0];
  }
  if (!parsedLog) {
    throw new DomainError(404, 'Sesi tugas aktif tidak ditemukan atau sudah selesai.');
  }
  return {
    log: parsedLog,
    weeklyDutyHours:
      typeof res.weeklyDutyHours === 'number'
        ? res.weeklyDutyHours
        : parsedLog.durationHours,
    snapshot: res.snapshot,
  };
}

export async function replaceAllSheetData(
  params: {
    employees: EmployeeRecord[];
    attendanceLogs: AttendanceRecord[];
    assessments: SavedAssessmentSession[];
    hrAccounts: HrAccountCredential[];
    leaveRequests?: LeaveRequestRecord[];
  },
  headerScriptUrl?: string
) {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const payload: Record<string, unknown> = {
    action: 'replaceAll',
    pegawaiRows: params.employees.map(employeeToSheetRow),
    absensiRows: params.attendanceLogs.map(attendanceToSheetRow),
    asesmenRows: params.assessments.map(assessmentToSheetRow),
    akunRows: params.hrAccounts.map(hrAccountToSheetRow),
  };
  if (Array.isArray(params.leaveRequests)) {
    const sorted = [...params.leaveRequests].sort((a, b) =>
      (b.submittedAt || '').localeCompare(a.submittedAt || '')
    );
    payload.suratIzinRows = sorted
      .filter((r) => r.type === 'izin')
      .map(suratIzinToSheetRow);
    payload.dinasLuarRows = sorted
      .filter((r) => r.type === 'dinas_luar')
      .map(dinasLuarToSheetRow);
  }
  const res = await callSheetAction(scriptUrl, payload);
  return res.snapshot ?? (await fetchSheetSnapshot(scriptUrl, true));
}

const LEAVE_REQUESTS_SETTING_KEY = 'leave_requests_json';
const MAX_LEAVE_REQUESTS = 80;

function parseLeaveRequestsJson(raw: string | undefined): LeaveRequestRecord[] {
  if (!raw || !raw.trim()) return [];
  try {
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is LeaveRequestRecord =>
          Boolean(item) &&
          typeof item === 'object' &&
          typeof item.id === 'string' &&
          (item.type === 'izin' || item.type === 'dinas_luar') &&
          typeof item.employeeName === 'string'
      )
      .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
  } catch {
    return [];
  }
}

export function parseIzinRowsToLeaveRequests(izinRows: string[][]): LeaveRequestRecord[] {
  if (!Array.isArray(izinRows) || izinRows.length <= 1) return [];
  const out: LeaveRequestRecord[] = [];
  for (let i = 1; i < izinRows.length; i++) {
    const row = izinRows[i];
    if (!Array.isArray(row)) continue;
    const id = String(row[0] || '').trim();
    const employeeName = String(row[3] || '').trim();
    if (!id || !employeeName) continue;

    const rawType = String(row[1] || '').trim().toUpperCase();
    const type: 'izin' | 'dinas_luar' = rawType.includes('DINAS') ? 'dinas_luar' : 'izin';
    const rawSource = String(row[2] || '').trim().toUpperCase();
    const source: 'web' | 'discord' = rawSource === 'DISCORD' ? 'discord' : 'web';
    const jobTitle = String(row[4] || '').trim() || '-';
    const dateCell = String(row[5] || '').trim();

    let startDate = '';
    let endDate: string | undefined;
    let dateLabel: string | undefined;
    const isoRange = dateCell.match(/^(\d{4}-\d{2}-\d{2})\s*s\/d\s*(\d{4}-\d{2}-\d{2})$/i);
    if (isoRange) {
      startDate = isoRange[1];
      endDate = isoRange[2];
    } else if (/^\d{4}-\d{2}-\d{2}$/.test(dateCell)) {
      startDate = dateCell;
    } else if (dateCell && dateCell !== '-') {
      dateLabel = dateCell;
    }

    const reasonIc = String(row[6] || '').trim() || '-';
    const col7 = String(row[7] || '').trim();
    const reasonOoc = type === 'izin' && col7 && col7 !== '-' ? col7 : undefined;
    const location = type === 'dinas_luar' && col7 && col7 !== '-' ? col7 : undefined;
    const notes = String(row[8] || '').trim() || undefined;
    const rawDiscordUser = String(row[9] || '').trim();
    const discordUsername =
      rawDiscordUser && rawDiscordUser !== '-' ? rawDiscordUser.replace(/^@+/, '') : '';

    const rawStatus = String(row[10] || '').trim().toUpperCase();
    const status: 'approved' | 'rejected' | 'pending' = rawStatus.includes('SETUJU')
      ? 'approved'
      : rawStatus.includes('TOLAK')
      ? 'rejected'
      : 'pending';

    const decisionBy = String(row[11] || '').trim() || undefined;
    const decisionAt = String(row[12] || '').trim() || undefined;
    const decisionNote = String(row[13] || '').trim() || null;
    const discordMessageId = String(row[14] || '').trim() || null;
    const submittedAt = String(row[15] || '').trim() || '';

    out.push({
      id,
      type,
      source,
      employeeName,
      jobTitle,
      startDate,
      endDate,
      dateLabel,
      reasonIc,
      reasonOoc,
      location,
      notes,
      discordUserId: '',
      discordUsername,
      discordDisplayName: discordUsername || employeeName,
      discordMessageId,
      status,
      decisionBy,
      decisionAt,
      decisionNote,
      submittedAt,
    });
  }
  return out;
}

function parseDateCell(dateCell: string): {
  startDate: string;
  endDate?: string;
  dateLabel?: string;
} {
  let startDate = '';
  let endDate: string | undefined;
  let dateLabel: string | undefined;
  const isoRange = dateCell.match(/^(\d{4}-\d{2}-\d{2})\s*s\/d\s*(\d{4}-\d{2}-\d{2})$/i);
  if (isoRange) {
    startDate = isoRange[1];
    endDate = isoRange[2];
  } else if (/^\d{4}-\d{2}-\d{2}$/.test(dateCell)) {
    startDate = dateCell;
  } else if (dateCell && dateCell !== '-') {
    dateLabel = dateCell;
  }
  return { startDate, endDate, dateLabel };
}

function parseSplitLeaveTabRows(
  rows: string[][],
  type: 'izin' | 'dinas_luar'
): LeaveRequestRecord[] {
  if (!Array.isArray(rows) || rows.length <= 1) return [];
  const out: LeaveRequestRecord[] = [];
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!Array.isArray(row)) continue;
    const id = String(row[0] || '').trim();
    const employeeName = String(row[2] || '').trim();
    if (!id || !employeeName) continue;

    const rawSource = String(row[1] || '').trim().toUpperCase();
    const source: 'web' | 'discord' = rawSource === 'DISCORD' ? 'discord' : 'web';
    const jobTitle = String(row[3] || '').trim() || '-';
    const { startDate, endDate, dateLabel } = parseDateCell(String(row[4] || '').trim());

    const col5 = String(row[5] || '').trim();
    const col6 = String(row[6] || '').trim();
    const reasonIc = type === 'izin' ? col5 || '-' : col6 || '-';
    const reasonOoc = type === 'izin' && col6 && col6 !== '-' ? col6 : undefined;
    const location = type === 'dinas_luar' && col5 && col5 !== '-' ? col5 : undefined;
    const notes = String(row[7] || '').trim() || undefined;
    const rawDiscordUser = String(row[8] || '').trim();
    const discordUsername =
      rawDiscordUser && rawDiscordUser !== '-' ? rawDiscordUser.replace(/^@+/, '') : '';

    const rawStatus = String(row[9] || '').trim().toUpperCase();
    const status: 'approved' | 'rejected' | 'pending' = rawStatus.includes('SETUJU')
      ? 'approved'
      : rawStatus.includes('TOLAK')
      ? 'rejected'
      : 'pending';

    const decisionBy = String(row[10] || '').trim() || undefined;
    const decisionAt = String(row[11] || '').trim() || undefined;
    const decisionNote = String(row[12] || '').trim() || null;
    const discordMessageId = String(row[13] || '').trim() || null;
    const submittedAt = String(row[14] || '').trim() || '';

    out.push({
      id,
      type,
      source,
      employeeName,
      jobTitle,
      startDate,
      endDate,
      dateLabel,
      reasonIc,
      reasonOoc,
      location,
      notes,
      discordUserId: '',
      discordUsername,
      discordDisplayName: discordUsername || employeeName,
      discordMessageId,
      status,
      decisionBy,
      decisionAt,
      decisionNote,
      submittedAt,
    });
  }
  return out;
}

export async function listLeaveRequests(
  headerScriptUrl?: string,
  bypassCache = false
): Promise<LeaveRequestRecord[]> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return [];
  }
  const snap = await fetchSheetSnapshot(resolved.scriptUrl, bypassCache);
  const fromJson = parseLeaveRequestsJson(snap.settings?.[LEAVE_REQUESTS_SETTING_KEY]);
  const fromSuratIzin = parseSplitLeaveTabRows(snap.suratIzinRows, 'izin');
  const fromDinasLuar = parseSplitLeaveTabRows(snap.dinasLuarRows, 'dinas_luar');
  const fromLegacy = parseIzinRowsToLeaveRequests(snap.izinRows);

  const fromTabs = [...fromSuratIzin, ...fromDinasLuar];
  const primaryRows = fromTabs.length > 0 ? fromTabs : fromLegacy;

  if (primaryRows.length === 0) return fromJson;

  // Merge: JSON provides rich metadata (avatars, channel IDs, exact ISO dates),
  // while the Surat_Izin & Dinas_Luar tabs act as the unlimited database source of truth.
  const jsonById = new Map<string, LeaveRequestRecord>();
  const jsonByMsgId = new Map<string, LeaveRequestRecord>();
  for (const j of fromJson) {
    jsonById.set(j.id, j);
    if (j.discordMessageId) jsonByMsgId.set(j.discordMessageId, j);
  }

  const merged: LeaveRequestRecord[] = [];
  const seenIds = new Set<string>();
  const seenMsgIds = new Set<string>();

  for (const row of primaryRows) {
    if (seenIds.has(row.id)) continue;
    if (row.discordMessageId && seenMsgIds.has(row.discordMessageId)) continue;
    const rich =
      jsonById.get(row.id) ?? (row.discordMessageId ? jsonByMsgId.get(row.discordMessageId) : undefined);
    const combined: LeaveRequestRecord = rich
      ? {
          ...rich,
          status: row.status,
          decisionBy: row.decisionBy ?? rich.decisionBy,
          decisionAt: row.decisionAt ?? rich.decisionAt,
          decisionNote: row.decisionNote ?? rich.decisionNote,
          dateLabel: rich.dateLabel || row.dateLabel,
          startDate: rich.startDate || row.startDate,
          endDate: rich.endDate || row.endDate,
          notes: row.notes ?? rich.notes,
        }
      : row;
    merged.push(combined);
    seenIds.add(combined.id);
    if (combined.discordMessageId) seenMsgIds.add(combined.discordMessageId);
  }

  // Include any legacy rows not yet migrated into Surat_Izin / Dinas_Luar
  if (fromTabs.length > 0 && fromLegacy.length > 0) {
    for (const old of fromLegacy) {
      if (seenIds.has(old.id)) continue;
      if (old.discordMessageId && seenMsgIds.has(old.discordMessageId)) continue;
      merged.push(old);
      seenIds.add(old.id);
      if (old.discordMessageId) seenMsgIds.add(old.discordMessageId);
    }
  }

  for (const j of fromJson) {
    if (seenIds.has(j.id)) continue;
    if (j.discordMessageId && seenMsgIds.has(j.discordMessageId)) continue;
    merged.push(j);
  }

  return merged.sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''));
}

function serializeBoundedLeaveRequests(records: LeaveRequestRecord[]): string {
  const sorted = [...records]
    .sort((a, b) => (b.submittedAt || '').localeCompare(a.submittedAt || ''))
    .slice(0, MAX_LEAVE_REQUESTS);

  // Keep payload comfortably inside Google Sheets' 50,000-character single-cell limit
  let json = JSON.stringify(sorted);
  while (json.length > 46000 && sorted.length > 1) {
    sorted.pop();
    json = JSON.stringify(sorted);
  }
  return json;
}

function formatLeaveDateCell(rec: LeaveRequestRecord): string {
  if (rec.dateLabel && rec.dateLabel.trim() && rec.dateLabel.trim() !== '-') {
    return rec.dateLabel.trim();
  }
  if (rec.startDate && rec.endDate && rec.endDate !== rec.startDate) {
    return `${rec.startDate} s/d ${rec.endDate}`;
  }
  return rec.startDate || '-';
}

function formatStatusLabel(status: LeaveRequestRecord['status']): string {
  return status === 'approved'
    ? 'DISETUJUI'
    : status === 'rejected'
    ? 'DITOLAK'
    : 'MENUNGGU';
}

export function suratIzinToSheetRow(rec: LeaveRequestRecord): string[] {
  return [
    rec.id,
    rec.source === 'discord' ? 'DISCORD' : 'WEB',
    rec.employeeName || '-',
    rec.jobTitle || '-',
    formatLeaveDateCell(rec),
    rec.reasonIc || '-',
    rec.reasonOoc || '-',
    rec.notes || '',
    rec.discordUsername ? `@${rec.discordUsername}` : '-',
    formatStatusLabel(rec.status),
    rec.decisionBy || '',
    rec.decisionAt || '',
    rec.decisionNote || '',
    rec.discordMessageId || '',
    rec.submittedAt || '',
  ];
}

export function dinasLuarToSheetRow(rec: LeaveRequestRecord): string[] {
  return [
    rec.id,
    rec.source === 'discord' ? 'DISCORD' : 'WEB',
    rec.employeeName || '-',
    rec.jobTitle || '-',
    formatLeaveDateCell(rec),
    rec.location || '-',
    rec.reasonIc || '-',
    rec.notes || '',
    rec.discordUsername ? `@${rec.discordUsername}` : '-',
    formatStatusLabel(rec.status),
    rec.decisionBy || '',
    rec.decisionAt || '',
    rec.decisionNote || '',
    rec.discordMessageId || '',
    rec.submittedAt || '',
  ];
}

export async function syncAllLeaveRequestsToSheet(
  records: LeaveRequestRecord[],
  headerScriptUrl?: string
): Promise<{
  saved: boolean;
  tabSynced: boolean;
  count: number;
  suratIzinCount?: number;
  dinasLuarCount?: number;
  tabWarning?: string;
}> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return {
      saved: false,
      tabSynced: false,
      count: records.length,
      tabWarning: 'Google Sheet belum terhubung.',
    };
  }
  const sorted = [...records].sort((a, b) =>
    (b.submittedAt || '').localeCompare(a.submittedAt || '')
  );
  const suratIzinRows = sorted
    .filter((r) => r.type === 'izin')
    .map(suratIzinToSheetRow);
  const dinasLuarRows = sorted
    .filter((r) => r.type === 'dinas_luar')
    .map(dinasLuarToSheetRow);

  // Always update Pengaturan JSON backup first (works on older Apps Script versions too)
  await callSheetAction(resolved.scriptUrl, {
    action: 'setSetting',
    key: LEAVE_REQUESTS_SETTING_KEY,
    value: serializeBoundedLeaveRequests(sorted),
  });

  // Write cleanly to the two separate database tabs: Surat_Izin and Dinas_Luar
  try {
    const tabRes = await callSheetAction(resolved.scriptUrl, {
      action: 'replaceLeaveRequests',
      suratIzinRows,
      dinasLuarRows,
    });
    if (tabRes.snapshot && !tabRes.snapshot.supportsSplitLeaveTabs) {
      return {
        saved: true,
        tabSynced: false,
        count: sorted.length,
        suratIzinCount: suratIzinRows.length,
        dinasLuarCount: dinasLuarRows.length,
        tabWarning:
          'Data sudah tersimpan di tab Pengaturan (leave_requests_json), namun Apps Script Anda masih versi lama. Buka Script Code.gs → salin → tempel di Ekstensi → Apps Script → Simpan → Terapkan → Kelola deployment → Edit (ikon pensil) → Versi: "Versi baru" → Terapkan, lalu klik Sinkron lagi.',
      };
    }
    return {
      saved: true,
      tabSynced: true,
      count: sorted.length,
      suratIzinCount: suratIzinRows.length,
      dinasLuarCount: dinasLuarRows.length,
    };
  } catch (err) {
    return {
      saved: true,
      tabSynced: false,
      count: sorted.length,
      suratIzinCount: suratIzinRows.length,
      dinasLuarCount: dinasLuarRows.length,
      tabWarning:
        err instanceof Error && err.message.includes('Aksi tidak dikenal')
          ? 'Data sudah tersimpan sementara di tab Pengaturan (leave_requests_json), TETAPI tab "Surat_Izin" dan "Dinas_Luar" belum terbuat karena Apps Script di Google Sheet Anda masih versi lama. Buka Database Google Sheet → Script Code.gs → salin kode → tempel di Ekstensi → Apps Script → Simpan → Terapkan → Kelola deployment → Edit (ikon pensil) → Versi: "Versi baru" → Terapkan, lalu klik Sinkron lagi.'
          : err instanceof Error
          ? err.message
          : 'Gagal menulis ke tab Surat_Izin & Dinas_Luar.',
    };
  }
}

export async function saveLeaveRequestRecord(
  record: LeaveRequestRecord,
  headerScriptUrl?: string
): Promise<{ saved: boolean; records: LeaveRequestRecord[] }> {
  const resolved = resolveSheetScriptConnection(headerScriptUrl);
  if (!resolved.scriptUrl) {
    return { saved: false, records: [record] };
  }
  const existing = await listLeaveRequests(resolved.scriptUrl, true);
  const next = [record, ...existing.filter((r) => r.id !== record.id)];
  await callSheetAction(resolved.scriptUrl, {
    action: 'setSetting',
    key: LEAVE_REQUESTS_SETTING_KEY,
    value: serializeBoundedLeaveRequests(next),
  });
  // Sync directly to the matching separate tab (Surat_Izin or Dinas_Luar)
  await callSheetAction(resolved.scriptUrl, {
    action: 'upsertLeaveRequest',
    targetTab: record.type === 'dinas_luar' ? 'Dinas_Luar' : 'Surat_Izin',
    row:
      record.type === 'dinas_luar'
        ? dinasLuarToSheetRow(record)
        : suratIzinToSheetRow(record),
  }).catch(() => {});
  return { saved: true, records: next };
}

export async function updateLeaveRequestDecisionRecord(
  id: string,
  patch: {
    status: 'approved' | 'rejected';
    decisionBy: string;
    decisionAt: string;
    decisionNote?: string | null;
    discordSyncMode?: 'reaction' | 'message_edit' | 'none';
  },
  headerScriptUrl?: string
): Promise<LeaveRequestRecord> {
  const scriptUrl = requireScriptUrl(headerScriptUrl);
  const existing = await listLeaveRequests(scriptUrl, true);
  const idx = existing.findIndex((r) => r.id === id);
  if (idx === -1) {
    throw new DomainError(404, 'Data pengajuan izin / dinas luar tidak ditemukan.');
  }
  const updated: LeaveRequestRecord = {
    ...existing[idx],
    status: patch.status,
    decisionBy: patch.decisionBy,
    decisionAt: patch.decisionAt,
    decisionNote: patch.decisionNote ?? null,
    discordSyncMode: patch.discordSyncMode ?? existing[idx].discordSyncMode ?? 'none',
  };
  const next = existing.map((item, i) => (i === idx ? updated : item));
  await callSheetAction(scriptUrl, {
    action: 'setSetting',
    key: LEAVE_REQUESTS_SETTING_KEY,
    value: serializeBoundedLeaveRequests(next),
  });
  // Sync directly to the matching separate tab (Surat_Izin or Dinas_Luar)
  await callSheetAction(scriptUrl, {
    action: 'upsertLeaveRequest',
    targetTab: updated.type === 'dinas_luar' ? 'Dinas_Luar' : 'Surat_Izin',
    row:
      updated.type === 'dinas_luar'
        ? dinasLuarToSheetRow(updated)
        : suratIzinToSheetRow(updated),
  }).catch(() => {});
  return updated;
}
