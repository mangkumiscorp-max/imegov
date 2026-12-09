import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SavedAssessmentSession } from '../../src/components/AssessmentView.tsx';
import {
  applySheetEmployeeFieldUpdates,
  batchImportEmployees,
  clockInTransactional,
  clockOutTransactional,
  createEmployeeRecord,
  deleteEmployeeRecord,
  deleteHrAccountRecord,
  DomainError,
  findHrAccountByUsername,
  getPublicTerminalSnapshot,
  getSessionEpoch,
  getWorkspaceConfigRecord,
  getWorkspaceSnapshot,
  hydrateFromGoogleSheetTransactional,
  listHrAccounts,
  rotateSessionEpoch,
  saveAssessmentTransactional,
  saveWorkspaceConfigRecord,
  setHrAccountActiveStatus,
  updateEmployeeRecord,
  updateWorkspaceAutoPull,
  upsertHrAccountRecord,
} from '../../src/db/repository.ts';
import { getOrCreateUser } from '../../src/db/users.ts';
import { adminAuth } from '../../src/lib/firebase-admin.ts';
import {
  type SessionClaims,
  signSessionToken,
  verifySessionToken,
} from '../../src/middleware/auth.ts';
import type {
  AttendanceMethod,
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
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

interface VerifiedIdentity {
  session: SessionClaims;
  firebaseUid?: string;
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
): Promise<{ identity?: VerifiedIdentity; errorResponse?: ReturnType<typeof jsonResponse> }> {
  const token = extractBearerToken(headers);
  if (!token) {
    return {
      errorResponse: jsonResponse(401, {
        error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
      }),
    };
  }

  let currentEpoch: string;
  try {
    currentEpoch = await getSessionEpoch();
  } catch {
    return {
      errorResponse: jsonResponse(500, { error: 'Gagal memvalidasi sesi server.' }),
    };
  }

  const portalSession = verifySessionToken(token, currentEpoch);
  if (portalSession) {
    let firebaseUid: string | undefined;
    const fbToken = (getHeader(headers, 'x-firebase-token') || '').trim();
    if (fbToken) {
      try {
        const decoded = await adminAuth.verifyIdToken(fbToken);
        firebaseUid = decoded.uid;
        await getOrCreateUser(decoded.uid, decoded.email || 'admin@sanandreas.gov', 'admin').catch(
          () => {}
        );
      } catch {
        // Optional Firebase token failed; portal session remains valid
      }
    }
    return { identity: { session: portalSession, firebaseUid } };
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || 'admin@sanandreas.gov',
      'admin'
    );
    return {
      identity: {
        firebaseUid: decodedToken.uid,
        session: {
          sub: decodedToken.uid,
          username: decodedToken.email || 'admin',
          displayName: decodedToken.name || decodedToken.email || 'Administrator',
          role: 'admin',
          ver: currentEpoch,
          exp: Date.now() + 60 * 60 * 1000,
        },
      },
    };
  } catch {
    return {
      errorResponse: jsonResponse(401, {
        error: 'Sesi telah direset atau berakhir. Silakan login kembali.',
      }),
    };
  }
}

async function authenticateAdmin(headers: Record<string, string | undefined>) {
  const res = await authenticateRequest(headers);
  if (res.errorResponse) return res;
  if (!res.identity || res.identity.session.role !== 'admin') {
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

  if (method === 'GET' && normalizedPath === '/health') {
    return jsonResponse(200, {
      ok: true,
      database: 'postgresql',
      runtime: 'netlify',
      realtime: 'polling',
    });
  }

  if (method === 'GET' && normalizedPath === '/events') {
    return jsonResponse(200, { ok: true, realtime: 'polling' });
  }

  // Auth endpoints
  if (method === 'GET' && normalizedPath === '/auth/status') {
    try {
      const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
      const accounts = await listHrAccounts();
      const adminClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      const hrAccountCount = accounts.filter((a) => a.active && a.role === 'hr').length;
      return jsonResponse(200, {
        adminClaimed,
        hasEnvAdminPasscode,
        hrAccountCount,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memeriksa status autentikasi.');
    }
  }

  if (method === 'GET' && normalizedPath === '/auth/session') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
    try {
      if (session.role === 'hr') {
        const dbAcc = await findHrAccountByUsername(session.username);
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
        workspaceOwnerUid: firebaseUid || session.sub,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memverifikasi sesi.');
    }
  }

  if (method === 'POST' && normalizedPath === '/auth/claim-admin') {
    try {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      const accounts = await listHrAccounts();
      const hasClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      if (envPasscode || hasClaimed) {
        return jsonResponse(409, {
          error: 'Password Admin sudah dikonfigurasi. Silakan masuk menggunakan password Admin.',
        });
      }
      const body = parseJsonBody<{ password?: string; displayName?: string }>(event);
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

      const adminHash = hashPassword(password);
      await upsertHrAccountRecord({
        id: 'admin_primary',
        username: 'admin',
        displayName,
        role: 'admin',
        passwordHash: adminHash,
        active: true,
        ownerUid: 'admin_primary',
      });

      const ver = await getSessionEpoch();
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

      const ver = await getSessionEpoch();

      if (loginType === 'admin') {
        const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
        let authenticated = false;
        let displayName = 'Administrator Utama';
        let accountId = 'admin_primary';

        if (envPasscode) {
          authenticated = verifyEnvPasscode(password, envPasscode);
        } else {
          const lookup = await findHrAccountByUsername(username || 'admin');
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
      const matchedHr = await findHrAccountByUsername(username);
      if (
        !matchedHr ||
        matchedHr.role !== 'hr' ||
        !matchedHr.active ||
        !verifyScryptHash(password, matchedHr.passwordHash)
      ) {
        return jsonResponse(401, {
          error: 'Username atau password HR tidak valid atau akun nonaktif.',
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
      return jsonResponse(200, { token, user, workspaceOwnerUid: matchedHr.ownerUid });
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
      if (envPasscode) {
        authorized = verifyEnvPasscode(password, envPasscode);
      } else {
        const lookup = await findHrAccountByUsername(username);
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
      const currentAdmin = await findHrAccountByUsername('admin');
      if (currentAdmin && !verifyScryptHash(currentPassword, currentAdmin.passwordHash)) {
        return jsonResponse(401, { error: 'Password Admin saat ini tidak sesuai.' });
      }
      await upsertHrAccountRecord({
        id: currentAdmin?.id || 'admin_primary',
        username: 'admin',
        displayName: currentAdmin?.displayName || 'Administrator Utama',
        role: 'admin',
        passwordHash: hashPassword(newPassword),
        active: true,
        ownerUid: currentAdmin?.ownerUid || 'admin_primary',
      });
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memperbarui password Admin.');
    }
  }

  if (method === 'GET' && normalizedPath === '/admin/bootstrap') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const [accounts, workspaceConfig] = await Promise.all([
        listHrAccounts(),
        getWorkspaceConfigRecord(),
      ]);
      return jsonResponse(200, { hrAccounts: accounts, workspaceConfig });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat konfigurasi Admin.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/hr-accounts') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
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

      const created = await upsertHrAccountRecord({
        id,
        username: cleanUsername,
        displayName,
        role,
        passwordHash: hashPassword(password),
        active: true,
        ownerUid: firebaseUid || session.sub || 'admin_primary',
      });
      return jsonResponse(200, { account: created });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal membuat akun HR.');
    }
  }

  const toggleHrMatch = normalizedPath.match(/^\/admin\/hr-accounts\/([^/]+)\/toggle$/);
  if (method === 'PATCH' && toggleHrMatch) {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const accountId = decodeURIComponent(toggleHrMatch[1]);
      const body = parseJsonBody<{ active?: boolean }>(event);
      const updated = await setHrAccountActiveStatus(accountId, Boolean(body?.active));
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
      await deleteHrAccountRecord(accountId);
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menghapus akun HR.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/sync-accounts-from-sheet') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { firebaseUid } = authRes.identity!;
    try {
      const body = parseJsonBody<{ accounts?: HrAccountCredential[] }>(event);
      if (!Array.isArray(body?.accounts)) {
        return jsonResponse(400, { error: 'Daftar akun tidak valid.' });
      }
      for (const acc of body.accounts) {
        if (
          acc &&
          acc.id &&
          acc.username &&
          acc.displayName &&
          (acc.role === 'admin' || acc.role === 'hr') &&
          typeof acc.passwordHash === 'string' &&
          acc.passwordHash.startsWith('scrypt$')
        ) {
          await upsertHrAccountRecord({
            ...acc,
            ownerUid: firebaseUid || acc.ownerUid || 'admin_primary',
          });
        }
      }
      const accounts = await listHrAccounts();
      return jsonResponse(200, { hrAccounts: accounts });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyinkronkan akun dari Google Sheets.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/workspace-config') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
    try {
      const body = parseJsonBody<{
        spreadsheetId?: string;
        spreadsheetTitle?: string;
        spreadsheetUrl?: string;
        autoPullEnabled?: boolean;
        lastSyncedAt?: string;
      }>(event);
      if (!body?.spreadsheetId || !body?.spreadsheetTitle || !body?.spreadsheetUrl) {
        return jsonResponse(400, { error: 'Data konfigurasi Google Drive tidak lengkap.' });
      }
      const ownerUid = firebaseUid || session.sub || 'admin_primary';
      const saved = await saveWorkspaceConfigRecord({
        id: 'primary_workspace',
        spreadsheetId: body.spreadsheetId,
        spreadsheetTitle: body.spreadsheetTitle,
        spreadsheetUrl: body.spreadsheetUrl,
        autoPullEnabled: body.autoPullEnabled ?? true,
        lastSyncedAt: body.lastSyncedAt ?? '',
        ownerUid,
      });
      return jsonResponse(200, { workspaceConfig: saved });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan konfigurasi Google Drive.');
    }
  }

  if (method === 'PATCH' && normalizedPath === '/admin/workspace-config/auto-pull') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ autoPullEnabled?: boolean }>(event);
      const existing = await getWorkspaceConfigRecord();
      if (!existing) {
        return jsonResponse(404, { error: 'Konfigurasi Google Drive belum disiapkan.' });
      }
      const updated = await updateWorkspaceAutoPull(existing.id, Boolean(body?.autoPullEnabled));
      return jsonResponse(200, { workspaceConfig: updated });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengubah pengaturan sinkron otomatis.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/reset-all-sessions') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const nextEpoch = await rotateSessionEpoch();
      return jsonResponse(200, { ok: true, sessionEpoch: nextEpoch });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mereset seluruh sesi aktif.');
    }
  }

  if (method === 'POST' && normalizedPath === '/admin/hydrate-from-sheet') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
    try {
      const body = parseJsonBody<{
        employees?: EmployeeRecord[];
        attendanceLogs?: import('../../src/types/hr.ts').AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
        replaceMissing?: boolean;
      }>(event);
      if (!Array.isArray(body?.employees)) {
        return jsonResponse(400, { error: 'Data Pegawai dari Google Sheet tidak valid.' });
      }
      const ownerUid = firebaseUid || session.sub || 'admin_primary';
      await hydrateFromGoogleSheetTransactional({
        employees: body.employees,
        attendanceLogs: Array.isArray(body.attendanceLogs) ? body.attendanceLogs : undefined,
        assessments: Array.isArray(body.assessments) ? body.assessments : undefined,
        hrAccounts: Array.isArray(body.hrAccounts) ? body.hrAccounts : undefined,
        replaceMissing: Boolean(body.replaceMissing),
        ownerUid,
      });
      const [workspaceSnap, hrList] = await Promise.all([
        getWorkspaceSnapshot(),
        listHrAccounts(),
      ]);
      return jsonResponse(200, {
        ok: true,
        ...workspaceSnap,
        hrAccounts: hrList,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyinkronkan data Google Sheet Admin ke portal.');
    }
  }

  // Public Tap ID Terminal endpoints
  if (method === 'GET' && normalizedPath === '/public/terminal-data') {
    try {
      const snap = await getPublicTerminalSnapshot();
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

      const log = await clockInTransactional({
        logId,
        employeeId,
        tapMethod,
        rawTapSummary,
        dateStr,
        clockInIso: nowIso,
      });
      return jsonResponse(200, { ok: true, log });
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
      const result = await clockOutTransactional({
        employeeId,
        logId: typeof body?.logId === 'string' ? body.logId : undefined,
        clockOutIso: new Date().toISOString(),
      });
      return jsonResponse(200, {
        ok: true,
        log: result.log,
        weeklyDutyHours: result.weeklyDutyHours,
      });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mencatat Absen Pulang.');
    }
  }

  // Authenticated HR & Admin Operational Data Endpoints
  if (method === 'GET' && normalizedPath === '/hr/workspace-data') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const snap = await getWorkspaceSnapshot();
      return jsonResponse(200, snap);
    } catch (error) {
      return handleNetlifyError(error, 'Gagal memuat data workspace SDM.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/employee') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
    try {
      const body = parseJsonBody<{ mode?: 'create' | 'update'; employee?: EmployeeRecord }>(event);
      const emp = body?.employee;
      if (!emp || typeof emp.id !== 'string' || typeof emp.nip !== 'string') {
        return jsonResponse(400, { error: 'Data pegawai tidak valid.' });
      }
      const ownerUid = firebaseUid || emp.ownerUid || session.sub || 'admin_primary';
      const saved =
        body?.mode === 'update'
          ? await updateEmployeeRecord({ ...emp, ownerUid })
          : await createEmployeeRecord({ ...emp, ownerUid });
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
      await deleteEmployeeRecord(empId);
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menghapus pegawai.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/employees/import') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{ employees?: EmployeeRecord[] }>(event);
      if (!Array.isArray(body?.employees)) {
        return jsonResponse(400, { error: 'Data impor pegawai tidak valid.' });
      }
      const count = await batchImportEmployees(body.employees);
      return jsonResponse(200, { ok: true, importedCount: count });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal mengimpor data pegawai.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/employees/sheet-updates') {
    const authRes = await authenticateAdmin(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    try {
      const body = parseJsonBody<{
        updates?: Array<{ id: string; fields: Partial<EmployeeRecord> }>;
      }>(event);
      if (!Array.isArray(body?.updates)) {
        return jsonResponse(400, { error: 'Format pembaruan tidak valid.' });
      }
      await applySheetEmployeeFieldUpdates(body.updates);
      return jsonResponse(200, { ok: true });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menerapkan pembaruan Sheets.');
    }
  }

  if (method === 'POST' && normalizedPath === '/hr/assessment') {
    const authRes = await authenticateRequest(event.headers);
    if (authRes.errorResponse) return authRes.errorResponse;
    const { session, firebaseUid } = authRes.identity!;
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
      const ownerUid = firebaseUid || session.sub || 'admin_primary';
      const assessment = await saveAssessmentTransactional({
        ...body,
        ownerUid,
      });
      return jsonResponse(200, { ok: true, assessment });
    } catch (error) {
      return handleNetlifyError(error, 'Gagal menyimpan hasil asesmen.');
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
      const log = await clockInTransactional({
        logId: body.logId || `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        employeeId: body.employeeId,
        tapMethod: body.tapMethod || 'manual_hr',
        rawTapSummary: body.rawTapSummary || 'Absen Masuk HR',
        dateStr,
        clockInIso: nowIso,
      });
      return jsonResponse(200, { ok: true, log });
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
      const result = await clockOutTransactional({
        employeeId: body.employeeId,
        logId: body.logId,
        clockOutIso: new Date().toISOString(),
      });
      return jsonResponse(200, { ok: true, ...result });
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
