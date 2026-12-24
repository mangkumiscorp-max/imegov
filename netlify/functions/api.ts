import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SavedAssessmentSession } from '../../src/components/AssessmentView.tsx';
import {
  batchImportEmployees,
  clearSnapshotCache,
  clockInTransactional,
  clockOutTransactional,
  connectSheetScriptUrl,
  createEmployeeRecord,
  deleteEmployeeRecord,
  deleteHrAccountRecord,
  disconnectSheetScriptUrl,
  DomainError,
  findActiveHrForEmployee,
  findHrAccountByUsername,
  getAssessmentQuestionBank,
  getConnectorStatus,
  getPublicTerminalSnapshot,
  getSessionEpoch,
  getWorkspaceSnapshot,
  listHrAccounts,
  replaceAllSheetData,
  resolveHrAutoLoginFromClockAction,
  rotateSessionEpoch,
  saveAssessmentQuestionBank,
  saveAssessmentTransactional,
  setEmployeeAssessmentRetakePermission,
  setHrAccountActiveStatus,
  submitSelfAssessmentTransactional,
  toggleEmployeeHrAccess,
  updateEmployeeRecord,
  updateWorkspaceAutoPull,
  upsertHrAccountRecord,
} from '../../src/services/googleSheetBackend.ts';
import {
  type SessionClaims,
  signSessionToken,
  verifySessionToken,
} from '../../src/middleware/auth.ts';
import type {
  AttendanceMethod,
  AttendanceRecord,
  CompetencyScores,
  DepartmentId,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HrAccountCredential,
} from '../../src/types/hr.ts';

interface NetlifyEvent {
  path: string;
  rawUrl?: string;
  queryStringParameters?: Record<string, string | undefined>;
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

function jsonResponse(statusCode: number, data: unknown) {
  return {
    statusCode,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
    body: JSON.stringify(data),
  };
}

function handleNetlifyError(error: unknown, fallbackMsg: string) {
  if (error instanceof DomainError) {
    return jsonResponse(error.statusCode, { error: error.message });
  }
  console.error(fallbackMsg, error);
  return jsonResponse(500, {
    error: error instanceof Error ? error.message : fallbackMsg,
  });
}

function hashPassword(rawPassword: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(rawPassword, salt, 64).toString('hex');
  return `scrypt$${salt}$${derived}`;
}

function verifyScryptHash(rawPassword: string, storedHash: string): boolean {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) return false;
  try {
    const derivedBuf = crypto.scryptSync(rawPassword, salt, 64);
    const expectedBuf = Buffer.from(expectedHex, 'hex');
    if (derivedBuf.length !== expectedBuf.length) return false;
    return crypto.timingSafeEqual(derivedBuf, expectedBuf);
  } catch {
    return false;
  }
}

function verifyEnvPasscode(rawPassword: string, envPasscode: string): boolean {
  const a = crypto.createHash('sha256').update(rawPassword).digest();
  const b = crypto.createHash('sha256').update(envPasscode).digest();
  return crypto.timingSafeEqual(a, b);
}

function getHeader(headers: Record<string, string | undefined>, name: string): string | undefined {
  const lower = name.toLowerCase();
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower) return v;
  }
  return undefined;
}

function extractBearerToken(headers: Record<string, string | undefined>): string | null {
  const authHeader = getHeader(headers, 'authorization');
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

async function authenticateRequest(
  headers: Record<string, string | undefined>
): Promise<{
  session?: SessionClaims;
  headerScriptUrl?: string;
  errorResponse?: ReturnType<typeof jsonResponse>;
}> {
  const token = extractBearerToken(headers);
  if (!token) {
    return {
      errorResponse: jsonResponse(401, {
        error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
      }),
    };
  }

  const headerScriptUrl = getHeader(headers, 'x-sheet-script-url');
  let currentEpoch: string;
  try {
    currentEpoch = await getSessionEpoch(headerScriptUrl);
  } catch {
    return {
      errorResponse: jsonResponse(500, { error: 'Gagal memvalidasi sesi server.' }),
    };
  }

  const portalSession = verifySessionToken(token, currentEpoch);
  if (!portalSession) {
    return {
      errorResponse: jsonResponse(401, {
        error: 'Sesi telah direset atau berakhir. Silakan login kembali.',
      }),
    };
  }

  return { session: portalSession, headerScriptUrl };
}

async function authenticateAdmin(headers: Record<string, string | undefined>) {
  const res = await authenticateRequest(headers);
  if (res.errorResponse) return res;
  if (!res.session || res.session.role !== 'admin') {
    return {
      errorResponse: jsonResponse(403, {
        error: 'Akses ditolak. Hanya Admin yang dapat mengakses database dan kredensial.',
      }),
    };
  }
  return res;
}

function parseJsonBody<T>(event: NetlifyEvent): T | null {
  if (!event.body) return null;
  try {
    const raw = event.isBase64Encoded
      ? Buffer.from(event.body, 'base64').toString('utf8')
      : event.body;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function extractNipFromRawText(rawText: string): string {
  if (!rawText) return '';
  const ignored = new Set([
    'LAST',
    'NAME',
    'FIRST',
    'DOB',
    'SEX',
    'MALE',
    'FEMALE',
    'POSITION',
    'STAFF',
    'INTERN',
    'CITIZEN',
    'SAN',
    'ANDREAS',
    'GOVERNMENT',
    'NONE',
    'TIDAK',
    'TERBACA',
  ]);
  const labeledSameLineMatch = rawText.match(
    /(?:CITIZEN[ \t]*ID|CITIZENID|NIP|NO\.?[ \t]*PEGAWAI|STATE[ \t]*ID|ID[ \t]*NUMBER|ID[ \t]*NO|CID)[ \t]*[:=\-]?[ \t]+([A-Z0-9][A-Z0-9 \t-]{2,28})/i
  );
  if (labeledSameLineMatch?.[1]) {
    const candidate = labeledSameLineMatch[1].toUpperCase().replace(/[^A-Z0-9-]/g, '');
    if (candidate.length >= 3 && !ignored.has(candidate)) {
      return candidate;
    }
  }
  const sagovMatch = rawText.match(/\b(SA-GOV-[A-Z0-9-]+)\b/i);
  if (sagovMatch?.[1]) {
    return sagovMatch[1].toUpperCase().replace(/[^A-Z0-9-]/g, '');
  }
  const tokens = rawText.toUpperCase().split(/[^A-Z0-9-]+/);
  for (const token of tokens) {
    if (
      token.length >= 6 &&
      token.length <= 16 &&
      /[A-Z]/.test(token) &&
      /\d/.test(token) &&
      !/^\d{4}-\d{2}-\d{2}$/.test(token) &&
      !ignored.has(token)
    ) {
      return token;
    }
  }
  return '';
}

function toTitleCase(str: string): string {
  return str
    .trim()
    .toLowerCase()
    .replace(/\b\w/g, (ch) => ch.toUpperCase());
}

export const handler = async (event: NetlifyEvent) => {
  const method = (event.httpMethod || 'GET').toUpperCase();
  const normalizedPath = event.path
    .replace(/^\/\.netlify\/functions\/api/, '')
    .replace(/^\/api/, '');
  const headerScriptUrl = getHeader(event.headers, 'x-sheet-script-url');

  if (method === 'GET' && normalizedPath === '/health') {
    const status = await getConnectorStatus(headerScriptUrl).catch(() => ({
      connected: false,
      source: 'none' as const,
    }));
    return jsonResponse(200, {
      ok: true,
      database: 'google_sheets_apps_script',
      sheetConnected: status.connected,
      runtime: 'netlify',
      realtime: 'polling',
    });
  }

  if (method === 'GET' && normalizedPath === '/events') {
    return jsonResponse(200, { ok: true, realtime: 'polling' });
  }

  // Sheet Connector endpoints
  if (method === 'GET' && normalizedPath === '/sheet-connector/status') {
    try {
      const status = await getConnectorStatus(headerScriptUrl);
      return jsonResponse(200, status);
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memeriksa koneksi Google Sheet.');
    }
  }

  if (method === 'POST' && normalizedPath === '/sheet-connector/connect') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ scriptUrl?: string }>(event);
      const result = await connectSheetScriptUrl(body?.scriptUrl || '');
      return jsonResponse(200, {
        ok: true,
        connected: true,
        scriptUrl: result.scriptUrl,
        source: result.source,
        workspaceConfig: {
          id: 'primary_workspace',
          spreadsheetId: result.snapshot.spreadsheetId,
          spreadsheetTitle: result.snapshot.spreadsheetTitle,
          spreadsheetUrl: result.snapshot.spreadsheetUrl,
          scriptUrl: result.scriptUrl,
          source: result.source,
          autoPullEnabled: result.snapshot.settings?.auto_pull_enabled !== 'false',
          lastSyncedAt: result.snapshot.fetchedAt,
          ownerUid: 'admin_primary',
        },
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menghubungkan link Web App Google Sheet.');
    }
  }

  if (method === 'POST' && normalizedPath === '/sheet-connector/disconnect') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      await disconnectSheetScriptUrl();
      return jsonResponse(200, { ok: true, connected: false });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memutuskan koneksi Google Sheet.');
    }
  }

  // Auth endpoints
  if (method === 'GET' && normalizedPath === '/auth/status') {
    try {
      const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
      const connector = await getConnectorStatus(headerScriptUrl);
      const accounts = connector.connected
        ? await listHrAccounts(headerScriptUrl).catch(() => [])
        : [];
      const adminClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      const hrAccountCount = accounts.filter((a) => a.active && a.role === 'hr').length;
      return jsonResponse(200, {
        adminClaimed,
        hasEnvAdminPasscode,
        hrAccountCount,
        sheetConnected: connector.connected,
        sheetSource: connector.source,
        scriptUrl: connector.scriptUrl,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memeriksa status autentikasi.');
    }
  }

  if (method === 'GET' && normalizedPath === '/auth/session') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const session = authRes.session!;
    try {
      if (session.role === 'hr') {
        const dbAcc = await findHrAccountByUsername(session.username, authRes.headerScriptUrl);
        if (dbAcc && !dbAcc.active) {
          return jsonResponse(401, {
            error: 'Akun HR Anda telah dinonaktifkan oleh Administrator.',
          });
        }
      }
      return jsonResponse(200, {
        user: {
          id: session.sub,
          username: session.username,
          displayName: session.displayName,
          role: session.role,
        },
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memverifikasi sesi.');
    }
  }

  if (method === 'POST' && normalizedPath === '/auth/claim-admin') {
    try {
      const body = parseJsonBody<{
        password?: string;
        displayName?: string;
        scriptUrl?: string;
      }>(event);
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      if (body?.scriptUrl && body.scriptUrl.trim()) {
        await connectSheetScriptUrl(body.scriptUrl.trim());
      }
      const effectiveUrl = body?.scriptUrl?.trim() || headerScriptUrl;
      const accounts = await listHrAccounts(effectiveUrl);
      const hasClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      if (envPasscode || hasClaimed) {
        return jsonResponse(409, {
          error: 'Password Admin sudah dikonfigurasi. Silakan masuk menggunakan password Admin.',
        });
      }
      const password = typeof body?.password === 'string' ? body.password : '';
      const displayName =
        typeof body?.displayName === 'string' && body.displayName.trim().length >= 2
          ? body.displayName.trim().slice(0, 80)
          : 'Administrator Utama';

      if (password.length < 8 || password.length > 128) {
        return jsonResponse(400, {
          error: 'Password Admin harus terdiri dari 8 sampai 128 karakter.',
        });
      }

      await upsertHrAccountRecord(
        {
          id: 'admin_primary',
          username: 'admin',
          displayName,
          role: 'admin',
          passwordHash: hashPassword(password),
          active: true,
          ownerUid: 'admin_primary',
        },
        effectiveUrl
      );

      const ver = await getSessionEpoch(effectiveUrl);
      const user = {
        id: 'admin_primary',
        username: 'admin',
        displayName,
        role: 'admin' as const,
      };
      const token = signSessionToken({
        sub: user.id,
        username: user.username,
        displayName: user.displayName,
        role: 'admin',
        ver,
      });
      return jsonResponse(200, { token, user });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengaktifkan password Admin.');
    }
  }

  if (method === 'POST' && normalizedPath === '/auth/login') {
    try {
      const body = parseJsonBody<{
        username?: string;
        password?: string;
        loginType?: 'admin' | 'hr';
      }>(event);
      const username = typeof body?.username === 'string' ? body.username.trim() : '';
      const password = typeof body?.password === 'string' ? body.password : '';
      const loginType = body?.loginType === 'hr' ? 'hr' : 'admin';

      if (!password) {
        return jsonResponse(400, { error: 'Password wajib diisi.' });
      }

      const ver = await getSessionEpoch(headerScriptUrl);

      if (loginType === 'admin') {
        const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
        let authenticated = false;
        let displayName = 'Administrator Utama';
        let accountId = 'admin_primary';

        if (envPasscode && verifyEnvPasscode(password, envPasscode)) {
          authenticated = true;
        }
        if (!authenticated) {
          const lookup = await findHrAccountByUsername(username || 'admin', headerScriptUrl);
          if (
            lookup &&
            lookup.active &&
            lookup.role === 'admin' &&
            verifyScryptHash(password, lookup.passwordHash)
          ) {
            authenticated = true;
            displayName = lookup.displayName;
            accountId = lookup.id;
          }
        }

        if (!authenticated) {
          return jsonResponse(401, { error: 'Username atau password Admin tidak valid.' });
        }

        const user = {
          id: accountId,
          username: username || 'admin',
          displayName,
          role: 'admin' as const,
        };
        const token = signSessionToken({
          sub: user.id,
          username: user.username,
          displayName: user.displayName,
          role: 'admin',
          ver,
        });
        return jsonResponse(200, { token, user });
      }

      if (!username) {
        return jsonResponse(400, { error: 'Username HR wajib diisi.' });
      }
      const matchedHr = await findHrAccountByUsername(username, headerScriptUrl);
      const hrPasswordValid =
        matchedHr &&
        (verifyScryptHash(password, matchedHr.passwordHash) ||
          (matchedHr.id.startsWith('hr_emp_') &&
            verifyScryptHash(password.trim().toUpperCase(), matchedHr.passwordHash)));
      if (
        !matchedHr ||
        matchedHr.role !== 'hr' ||
        !matchedHr.active ||
        !hrPasswordValid
      ) {
        return jsonResponse(401, {
          error: 'Username/NIP atau password HR tidak valid atau akun nonaktif.',
        });
      }

      const user = {
        id: matchedHr.id,
        username: matchedHr.username,
        displayName: matchedHr.displayName,
        role: 'hr' as const,
      };
      const token = signSessionToken({
        sub: user.id,
        username: user.username,
        displayName: user.displayName,
        role: 'hr',
        ver,
      });
      return jsonResponse(200, { token, user });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal login ke portal.');
    }
  }

  if (method === 'POST' && normalizedPath === '/auth/admin-logout-override') {
    try {
      const body = parseJsonBody<{ username?: string; password?: string }>(event);
      const username =
        typeof body?.username === 'string' && body.username.trim()
          ? body.username.trim()
          : 'admin';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!password) {
        return jsonResponse(400, { error: 'Password Admin wajib diisi untuk logout.' });
      }
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      let authorized = false;
      if (envPasscode && verifyEnvPasscode(password, envPasscode)) {
        authorized = true;
      }
      if (!authorized) {
        const lookup = await findHrAccountByUsername(username, headerScriptUrl);
        if (
          lookup &&
          lookup.active &&
          lookup.role === 'admin' &&
          verifyScryptHash(password, lookup.passwordHash)
        ) {
          authorized = true;
        }
      }
      if (!authorized) {
        return jsonResponse(401, {
          error: 'Otorisasi Admin ditolak. Password Admin tidak sesuai.',
        });
      }
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memverifikasi otorisasi Admin.');
    }
  }

  // Admin endpoints
  if (method === 'POST' && normalizedPath === '/admin/change-password') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPasscode) {
        return jsonResponse(400, {
          error: 'Password Admin dikelola melalui ADMIN_PASSCODE di environment server.',
        });
      }
      const body = parseJsonBody<{ currentPassword?: string; newPassword?: string }>(event);
      const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (newPassword.length < 8 || newPassword.length > 128) {
        return jsonResponse(400, { error: 'Password Admin baru minimal 8 karakter.' });
      }
      const currentAdmin = await findHrAccountByUsername('admin', authRes.headerScriptUrl);
      if (currentAdmin && !verifyScryptHash(currentPassword, currentAdmin.passwordHash)) {
        return jsonResponse(401, { error: 'Password Admin saat ini tidak sesuai.' });
      }
      await upsertHrAccountRecord(
        {
          id: currentAdmin?.id || 'admin_primary',
          username: 'admin',
          displayName: currentAdmin?.displayName || 'Administrator Utama',
          role: 'admin',
          passwordHash: hashPassword(newPassword),
          active: true,
          ownerUid: 'admin_primary',
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memperbarui password Admin.');
    }
  }

  if (method === 'GET' && normalizedPath === '/admin/bootstrap') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const connector = await getConnectorStatus(authRes.headerScriptUrl);
      const accounts = connector.connected ? await listHrAccounts(authRes.headerScriptUrl) : [];
      return jsonResponse(200, {
        hrAccounts: accounts,
        workspaceConfig: connector.workspaceConfig,
        connector,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat konfigurasi Admin.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/hr-accounts') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        id?: string;
        username?: string;
        displayName?: string;
        password?: string;
        role?: 'hr' | 'admin';
      }>(event);
      const cleanUsername = (body?.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,64}$/.test(cleanUsername)) {
        return jsonResponse(400, {
          error: 'Username minimal 2 karakter (huruf kecil, angka, titik, _ atau -).',
        });
      }
      const displayName = (body?.displayName || '').trim();
      if (displayName.length < 2) {
        return jsonResponse(400, { error: 'Nama lengkap wajib diisi minimal 2 karakter.' });
      }
      const password = typeof body?.password === 'string' ? body.password : '';
      if (password.length < 6 || password.length > 128) {
        return jsonResponse(400, { error: 'Password harus terdiri dari 6 sampai 128 karakter.' });
      }
      const role = body?.role === 'admin' ? 'admin' : 'hr';
      const id =
        typeof body?.id === 'string' && body.id.trim()
          ? body.id.trim()
          : `hr_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const created = await upsertHrAccountRecord(
        {
          id,
          username: cleanUsername,
          displayName,
          role,
          passwordHash: hashPassword(password),
          active: true,
          ownerUid: authRes.session?.sub || 'admin_primary',
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { account: created });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal membuat akun HR.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/hr-from-employee') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        employeeId?: string;
        enabled?: boolean;
        customPassword?: string;
      }>(event);
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        return jsonResponse(400, { error: 'ID pegawai wajib disertakan.' });
      }
      const customPassword =
        typeof body?.customPassword === 'string' ? body.customPassword.trim() : '';
      if (customPassword && (customPassword.length < 4 || customPassword.length > 128)) {
        return jsonResponse(400, { error: 'Password HR minimal 4 karakter.' });
      }
      const result = await toggleEmployeeHrAccess(
        {
          employeeId,
          enabled: Boolean(body?.enabled),
          customPassword: customPassword || undefined,
          ownerUid: authRes.session?.sub || 'admin_primary',
          hashPassword,
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true, ...result });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memperbarui akses HR dari data pegawai.');
    }
  }

  const toggleHrMatch = normalizedPath.match(/^\/admin\/hr-accounts\/([^/]+)\/toggle$/);
  if (method === 'PATCH' && toggleHrMatch) {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const accountId = decodeURIComponent(toggleHrMatch[1]);
      const body = parseJsonBody<{ active?: boolean }>(event);
      const updated = await setHrAccountActiveStatus(
        accountId,
        Boolean(body?.active),
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { account: updated });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengubah status akun HR.');
    }
  }

  const deleteHrMatch = normalizedPath.match(/^\/admin\/hr-accounts\/([^/]+)$/);
  if (method === 'DELETE' && deleteHrMatch) {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const accountId = decodeURIComponent(deleteHrMatch[1]);
      await deleteHrAccountRecord(accountId, authRes.headerScriptUrl);
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menghapus akun HR.');
    }
  }

  if (method === 'PATCH' && normalizedPath === '/admin/workspace-config/auto-pull') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ autoPullEnabled?: boolean }>(event);
      const updated = await updateWorkspaceAutoPull(
        Boolean(body?.autoPullEnabled),
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { workspaceConfig: updated });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengubah pengaturan sinkron otomatis.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/reset-all-sessions') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const nextEpoch = await rotateSessionEpoch(authRes.headerScriptUrl);
      return jsonResponse(200, { ok: true, sessionEpoch: nextEpoch });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mereset seluruh sesi aktif.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/replace-all-sheet') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
      }>(event);
      await replaceAllSheetData(
        {
          employees: Array.isArray(body?.employees) ? body.employees : [],
          attendanceLogs: Array.isArray(body?.attendanceLogs) ? body.attendanceLogs : [],
          assessments: Array.isArray(body?.assessments) ? body.assessments : [],
          hrAccounts: Array.isArray(body?.hrAccounts) ? body.hrAccounts : [],
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyinkronkan ulang seluruh data ke Google Sheet.');
    }
  }

  // Public Tap ID Terminal endpoints
  if (method === 'GET' && normalizedPath === '/public/terminal-data') {
    try {
      const snap = await getPublicTerminalSnapshot(headerScriptUrl);
      return jsonResponse(200, snap);
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat terminal absensi.');
    }
  }

  if (method === 'POST' && normalizedPath === '/public/clock-in') {
    try {
      const body = parseJsonBody<{
        employeeId?: string;
        tapMethod?: string;
        rawTapSummary?: string;
      }>(event);
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        return jsonResponse(400, { error: 'ID pegawai wajib disertakan.' });
      }
      const tapMethod: AttendanceMethod =
        body?.tapMethod === 'camera' ||
        body?.tapMethod === 'upload' ||
        body?.tapMethod === 'copy_paste' ||
        body?.tapMethod === 'manual_hr'
          ? body.tapMethod
          : 'upload';
      const rawTapSummary =
        typeof body?.rawTapSummary === 'string' ? body.rawTapSummary.trim() : 'Tap ID';

      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      const logId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const clockResult = await clockInTransactional(
        {
          logId,
          employeeId,
          tapMethod,
          rawTapSummary,
          dateStr,
          clockInIso: nowIso,
        },
        headerScriptUrl
      );

      let hrAutoLogin: {
        token: string;
        user: { id: string; username: string; displayName: string; role: 'hr' };
      } | null = null;
      try {
        const matchedHr = await resolveHrAutoLoginFromClockAction(
          employeeId,
          clockResult.snapshot,
          headerScriptUrl
        );
        if (matchedHr) {
          const user = {
            id: matchedHr.hrAccount.id,
            username: matchedHr.hrAccount.username,
            displayName: matchedHr.hrAccount.displayName || matchedHr.employee.fullName,
            role: 'hr' as const,
          };
          const token = signSessionToken({
            sub: user.id,
            username: user.username,
            displayName: user.displayName,
            role: 'hr',
            ver: matchedHr.sessionEpoch,
          });
          hrAutoLogin = { token, user };
        }
      } catch {
        // Never block attendance confirmation if HR lookup fails
      }

      return jsonResponse(200, { ok: true, log: clockResult.log, hrAutoLogin });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mencatat Absen Masuk.');
    }
  }

  if (method === 'POST' && normalizedPath === '/public/clock-out') {
    try {
      const body = parseJsonBody<{ employeeId?: string; logId?: string }>(event);
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        return jsonResponse(400, { error: 'ID pegawai wajib disertakan.' });
      }
      const result = await clockOutTransactional(
        {
          employeeId,
          logId: typeof body?.logId === 'string' ? body.logId : undefined,
          clockOutIso: new Date().toISOString(),
        },
        headerScriptUrl
      );

      let hrAutoLogin: {
        token: string;
        user: { id: string; username: string; displayName: string; role: 'hr' };
      } | null = null;
      try {
        const matchedHr = await resolveHrAutoLoginFromClockAction(
          employeeId,
          result.snapshot,
          headerScriptUrl
        );
        if (matchedHr) {
          const user = {
            id: matchedHr.hrAccount.id,
            username: matchedHr.hrAccount.username,
            displayName: matchedHr.hrAccount.displayName || matchedHr.employee.fullName,
            role: 'hr' as const,
          };
          const token = signSessionToken({
            sub: user.id,
            username: user.username,
            displayName: user.displayName,
            role: 'hr',
            ver: matchedHr.sessionEpoch,
          });
          hrAutoLogin = { token, user };
        }
      } catch {
        // Never block attendance confirmation if HR lookup fails
      }

      return jsonResponse(200, {
        ok: true,
        log: result.log,
        weeklyDutyHours: result.weeklyDutyHours,
        hrAutoLogin,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mencatat Absen Pulang.');
    }
  }

  if (method === 'GET' && normalizedPath === '/public/assessment-bank') {
    try {
      const questionBank = await getAssessmentQuestionBank(headerScriptUrl);
      return jsonResponse(200, { ok: true, questionBank });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat bank soal asesmen.');
    }
  }

  if (method === 'POST' && normalizedPath === '/public/self-assessment') {
    try {
      const body = parseJsonBody<{
        employeeId?: string;
        nip?: string;
        assessmentId?: string;
        discResult?: DISCProfileResult;
        competencyScores?: CompetencyScores;
        recommendedDepartmentId?: DepartmentId | null;
      }>(event);
      if (
        !body?.employeeId ||
        !body?.nip ||
        !body?.discResult ||
        !body?.competencyScores
      ) {
        return jsonResponse(400, { error: 'Data asesmen mandiri tidak lengkap.' });
      }
      const assessmentId =
        typeof body.assessmentId === 'string' && body.assessmentId.trim()
          ? body.assessmentId.trim()
          : `asmt_self_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const result = await submitSelfAssessmentTransactional(
        {
          employeeId: body.employeeId.trim(),
          nip: body.nip.trim(),
          assessmentId,
          discResult: body.discResult,
          competencyScores: body.competencyScores,
          recommendedDepartmentId: body.recommendedDepartmentId ?? null,
        },
        headerScriptUrl
      );
      return jsonResponse(200, { ok: true, ...result });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan hasil asesmen mandiri.');
    }
  }

  if (method === 'POST' && normalizedPath === '/public/employee-hr-auto-login') {
    try {
      const body = parseJsonBody<{ employeeId?: string; nip?: string }>(event);
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      const nip = typeof body?.nip === 'string' ? body.nip.trim() : '';
      if (!employeeId || !nip || employeeId.length > 120 || nip.length > 64) {
        return jsonResponse(400, { error: 'ID pegawai dan NIP wajib disertakan.' });
      }

      const matched = await findActiveHrForEmployee(employeeId, nip, headerScriptUrl);
      if (!matched) {
        return jsonResponse(200, { ok: true, isHr: false });
      }

      const user = {
        id: matched.hrAccount.id,
        username: matched.hrAccount.username,
        displayName: matched.hrAccount.displayName || matched.employee.fullName,
        role: 'hr' as const,
      };
      const token = signSessionToken({
        sub: user.id,
        username: user.username,
        displayName: user.displayName,
        role: 'hr',
        ver: matched.sessionEpoch,
      });
      return jsonResponse(200, { ok: true, isHr: true, token, user });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memeriksa akses HR pegawai.');
    }
  }

  // Authenticated HR & Admin Operational Data Endpoints
  if (method === 'GET' && normalizedPath === '/hr/workspace-data') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const refreshParam = event.queryStringParameters?.refresh;
      const forceRefresh = refreshParam === '1' || refreshParam === 'true';
      if (forceRefresh) clearSnapshotCache();
      const snap = await getWorkspaceSnapshot(authRes.headerScriptUrl, forceRefresh);
      return jsonResponse(200, snap);
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat data workspace SDM.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/employee') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ mode?: 'create' | 'update'; employee?: EmployeeRecord }>(event);
      const emp = body?.employee;
      if (!emp || typeof emp.id !== 'string' || typeof emp.nip !== 'string') {
        return jsonResponse(400, { error: 'Data pegawai tidak valid.' });
      }
      const ownerUid = emp.ownerUid || authRes.session?.sub || 'admin_primary';
      const saved =
        body?.mode === 'update'
          ? await updateEmployeeRecord({ ...emp, ownerUid }, authRes.headerScriptUrl)
          : await createEmployeeRecord({ ...emp, ownerUid }, authRes.headerScriptUrl);
      return jsonResponse(200, { ok: true, employee: saved });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan data pegawai.');
    }
  }

  const deleteEmpMatch = normalizedPath.match(/^\/hr\/employee\/([^/]+)$/);
  if (method === 'DELETE' && deleteEmpMatch) {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const empId = decodeURIComponent(deleteEmpMatch[1]);
      await deleteEmployeeRecord(empId, authRes.headerScriptUrl);
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menghapus pegawai.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/employees/import') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ employees?: EmployeeRecord[] }>(event);
      if (!Array.isArray(body?.employees)) {
        return jsonResponse(400, { error: 'Data impor pegawai tidak valid.' });
      }
      const count = await batchImportEmployees(body.employees, authRes.headerScriptUrl);
      return jsonResponse(200, { ok: true, importedCount: count });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengimpor data pegawai.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/assessment') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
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
      }>(event);
      if (!body?.employeeId || !body?.assessmentId || !body?.discResult || !body?.competencyScores) {
        return jsonResponse(400, { error: 'Data asesmen tidak lengkap.' });
      }
      const ownerUid = authRes.session?.sub || 'admin_primary';
      const assessment = await saveAssessmentTransactional(
        {
          ...body,
          ownerUid,
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true, assessment });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan hasil asesmen.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/assessment-bank') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        competencyQuestions?: unknown;
        discBlocks?: unknown;
        resetToDefault?: boolean;
      }>(event);
      const questionBank = await saveAssessmentQuestionBank(
        {
          competencyQuestions: body?.competencyQuestions,
          discBlocks: body?.discBlocks,
          resetToDefault: Boolean(body?.resetToDefault),
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true, questionBank });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan perubahan bank soal asesmen.');
    }
  }

  const retakeEmpMatch = normalizedPath.match(/^\/hr\/employee\/([^/]+)\/assessment-retake$/);
  if (method === 'PATCH' && retakeEmpMatch) {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const empId = decodeURIComponent(retakeEmpMatch[1]);
      const body = parseJsonBody<{ allowed?: boolean }>(event);
      const updated = await setEmployeeAssessmentRetakePermission(
        empId,
        Boolean(body?.allowed),
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true, employee: updated });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memperbarui izin asesmen ulang pegawai.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/clock-in') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        logId?: string;
        employeeId?: string;
        tapMethod?: AttendanceMethod;
        rawTapSummary?: string;
      }>(event);
      if (!body?.employeeId) {
        return jsonResponse(400, { error: 'ID pegawai wajib disertakan.' });
      }
      const now = new Date();
      const nowIso = now.toISOString();
      const dateStr = new Intl.DateTimeFormat('en-CA', {
        timeZone: 'Asia/Jakarta',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
      }).format(now);
      const clockResult = await clockInTransactional(
        {
          logId: body.logId || `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          employeeId: body.employeeId,
          tapMethod: body.tapMethod || 'manual_hr',
          rawTapSummary: body.rawTapSummary || 'Absen Masuk HR',
          dateStr,
          clockInIso: nowIso,
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, { ok: true, log: clockResult.log });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mencatat Absen Masuk.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/clock-out') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ employeeId?: string; logId?: string }>(event);
      if (!body?.employeeId) {
        return jsonResponse(400, { error: 'ID pegawai wajib disertakan.' });
      }
      const result = await clockOutTransactional(
        {
          employeeId: body.employeeId,
          logId: body.logId,
          clockOutIso: new Date().toISOString(),
        },
        authRes.headerScriptUrl
      );
      return jsonResponse(200, {
        ok: true,
        log: result.log,
        weeklyDutyHours: result.weeklyDutyHours,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mencatat Absen Pulang.');
    }
  }

  if (method === 'POST' && normalizedPath === '/ocr-gov-id') {
    if (!process.env.GEMINI_API_KEY) {
      return jsonResponse(503, {
        error: 'GEMINI_API_KEY belum dikonfigurasi di server.',
        code: 'GEMINI_KEY_MISSING',
      });
    }
    try {
      const body = parseJsonBody<{ imageBase64?: string; mimeType?: string }>(event);
      if (!body || typeof body.imageBase64 !== 'string' || body.imageBase64.trim().length === 0) {
        return jsonResponse(400, { error: 'Data gambar kartu ID tidak ditemukan.' });
      }
      const dataUrlMatch = body.imageBase64.match(
        /^data:(image\/[a-zA-Z0-9+.-]+);base64,(.+)$/s
      );
      const rawBase64 = dataUrlMatch
        ? dataUrlMatch[2]
        : body.imageBase64.includes(',')
        ? body.imageBase64.split(',')[1]
        : body.imageBase64;
      const candidateMime = (dataUrlMatch?.[1] || body.mimeType || 'image/jpeg').toLowerCase();
      const mimeType =
        candidateMime === 'image/jpg'
          ? 'image/jpeg'
          : /^image\/(png|jpeg|webp|gif)$/.test(candidateMime)
          ? candidateMime
          : 'image/jpeg';

      const ai = new GoogleGenAI({
        apiKey: process.env.GEMINI_API_KEY,
        httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
      });

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            { inlineData: { mimeType, data: rawBase64 } },
            {
              text:
                'Lakukan OCR presisi tinggi pada Kartu ID Pemerintah San Andreas (SAN ANDREAS GOVERNMENT) atau kartu identitas pegawai. Langkah 1: Transkripsikan SEMUA baris teks yang terlihat pada gambar ke dalam field "rawText" dari atas ke bawah, termasuk label di kolom kiri dan nilai sejajar di kolom kanan (LAST NAME, FIRST NAME, DOB, SEX, POSITION, CITIZEN ID / NIP). Langkah 2: Pada kartu resmi San Andreas Government, baris paling bawah berisi label "CITIZEN ID" di tengah-kiri dan kode alfanumerik (contoh: ETVWV64O) sejajar di paling kanan — pastikan kode tersebut diekstrak utuh tanpa spasi dan tanpa mengubah huruf/angka ke field "nip" (juga mendukung format NIP seperti SA-GOV-101). Langkah 3: Gabungkan FIRST NAME + LAST NAME ke "fullName" dalam format Title Case. Langkah 4: Ekstrak POSITION ke "rankTitle" (contoh: STAFF, INTERN, SENIOR STAFF). Jika divisi tidak tertera, biarkan "departmentName" kosong "".',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rawText: { type: Type.STRING },
              firstName: { type: Type.STRING },
              lastName: { type: Type.STRING },
              fullName: { type: Type.STRING },
              dob: { type: Type.STRING },
              sex: { type: Type.STRING },
              rankTitle: { type: Type.STRING },
              departmentName: { type: Type.STRING },
              nip: { type: Type.STRING },
              confidence: { type: Type.STRING },
            },
            required: [
              'rawText',
              'firstName',
              'lastName',
              'fullName',
              'dob',
              'sex',
              'rankTitle',
              'departmentName',
              'nip',
              'confidence',
            ],
          },
        },
      });
      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, string>;
      let cleanNip = (parsed.nip || '')
        .trim()
        .toUpperCase()
        .replace(/^(CITIZEN\s*ID|CITIZENID|NIP|CID|ID)\s*[:=\-]?\s*/i, '')
        .replace(/[^A-Z0-9-]/g, '');

      if (cleanNip.length < 3) {
        const fromRaw = extractNipFromRawText(parsed.rawText || '');
        if (fromRaw.length >= 3) {
          cleanNip = fromRaw;
        }
      }

      let cleanFullName = (parsed.fullName || '').trim();
      if (!cleanFullName && (parsed.firstName || parsed.lastName)) {
        cleanFullName = toTitleCase(`${parsed.firstName || ''} ${parsed.lastName || ''}`);
      }

      return jsonResponse(200, {
        ...parsed,
        nip: cleanNip,
        fullName: cleanFullName,
      });
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'OCR gagal.',
      });
    }
  }

  return jsonResponse(404, { error: 'Endpoint API tidak ditemukan.' });
};
