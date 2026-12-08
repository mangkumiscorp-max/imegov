import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

interface SessionClaims {
  sub: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  exp: number;
}

interface ServerHrAccount {
  id: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  passwordHash: string;
  active: boolean;
}

interface MirrorWorkspaceState {
  employees: Record<string, unknown>[];
  attendanceLogs: Record<string, unknown>[];
  assessments: Record<string, unknown>[];
  updatedAt: string;
}

// Runtime credential & operational mirror state (never writes plaintext files to disk)
let claimedAdminHash: string | null = null;
let hrAccountsStore: ServerHrAccount[] = [];
let workspaceMirror: MirrorWorkspaceState = {
  employees: [],
  attendanceLogs: [],
  assessments: [],
  updatedAt: '',
};
const publicModifiedLogIds = new Set<string>();
const publicEmployeeHoursOverrides = new Map<string, number>();

function toPublicRosterItem(emp: Record<string, unknown>) {
  return {
    id: String(emp.id ?? ''),
    nip: String(emp.nip ?? ''),
    fullName: String(emp.fullName ?? ''),
    rankId: String(emp.rankId ?? 'intern'),
    departmentId:
      typeof emp.departmentId === 'string' && emp.departmentId.trim().length > 0
        ? emp.departmentId
        : null,
    weeklyDutyHours:
      typeof emp.weeklyDutyHours === 'number' && !Number.isNaN(emp.weeklyDutyHours)
        ? emp.weeklyDutyHours
        : 0,
  };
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

function signSessionToken(claims: Omit<SessionClaims, 'exp'>): string {
  const fullClaims: SessionClaims = {
    ...claims,
    exp: Date.now() + 12 * 60 * 60 * 1000,
  };
  const payload = Buffer.from(JSON.stringify(fullClaims), 'utf8').toString('base64url');
  const sig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  return `${payload}.${sig}`;
}

function verifySessionToken(token: string): SessionClaims | null {
  const parts = token.split('.');
  if (parts.length !== 2) return null;
  const [payload, sig] = parts;
  if (!payload || !sig) return null;
  const expectedSig = crypto
    .createHmac('sha256', SESSION_SECRET)
    .update(payload)
    .digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const decoded = JSON.parse(
      Buffer.from(payload, 'base64url').toString('utf8')
    ) as SessionClaims;
    if (!decoded || typeof decoded.exp !== 'number' || Date.now() > decoded.exp) {
      return null;
    }
    if (decoded.role !== 'admin' && decoded.role !== 'hr') return null;
    return decoded;
  } catch {
    return null;
  }
}

function extractSession(req: Request): SessionClaims | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifySessionToken(token);
}

interface AuthedRequest extends Request {
  session?: SessionClaims;
}

function requireAuth(req: AuthedRequest, res: Response, next: NextFunction) {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.' });
    return;
  }
  req.session = session;
  next();
}

function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const session = extractSession(req);
  if (!session) {
    res.status(401).json({ error: 'Autentikasi Admin diperlukan.' });
    return;
  }
  if (session.role !== 'admin') {
    res.status(403).json({
      error: 'Akses ditolak. Hanya Admin yang dapat mengakses database dan kredensial.',
    });
    return;
  }
  req.session = session;
  next();
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '12mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public non-sensitive auth setup check
  app.get('/api/auth/status', (_req, res) => {
    const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const hasSyncedAdminRow = hrAccountsStore.some(
      (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
    );
    res.json({
      adminClaimed: Boolean(claimedAdminHash) || hasSyncedAdminRow,
      hasEnvAdminPasscode,
      hrAccountCount: hrAccountsStore.filter((a) => a.active && a.role === 'hr').length,
    });
  });

  // First-run inline Admin password claim (only when ADMIN_PASSCODE unset and unclaimed)
  app.post('/api/auth/claim-admin', (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const hasSyncedAdmin = hrAccountsStore.some(
      (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
    );
    if (envPasscode || claimedAdminHash || hasSyncedAdmin) {
      res.status(409).json({
        error: 'Password Admin sudah dikonfigurasi. Silakan masuk menggunakan password Admin.',
      });
      return;
    }

    const body = req.body as { password?: string; displayName?: string };
    const password = typeof body?.password === 'string' ? body.password : '';
    const displayName =
      typeof body?.displayName === 'string' && body.displayName.trim().length >= 2
        ? body.displayName.trim().slice(0, 80)
        : 'Administrator Utama';

    if (password.length < 8 || password.length > 128) {
      res.status(400).json({
        error: 'Password Admin harus terdiri dari 8 sampai 128 karakter.',
      });
      return;
    }

    claimedAdminHash = hashPassword(password);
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
      role: user.role,
    });

    res.json({
      token,
      user,
      adminAccountHash: claimedAdminHash,
    });
  });

  // Password login for Admin or HR
  app.post('/api/auth/login', (req, res) => {
    const body = req.body as {
      username?: string;
      password?: string;
      loginType?: 'admin' | 'hr';
    };
    const username = typeof body?.username === 'string' ? body.username.trim() : '';
    const password = typeof body?.password === 'string' ? body.password : '';
    const loginType = body?.loginType === 'hr' ? 'hr' : 'admin';

    if (!password) {
      res.status(400).json({ error: 'Password wajib diisi.' });
      return;
    }

    if (loginType === 'admin') {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      let authenticated = false;
      let displayName = 'Administrator Utama';
      let accountId = 'admin_primary';

      if (envPasscode) {
        authenticated = verifyEnvPasscode(password, envPasscode);
      } else if (claimedAdminHash && (!username || username.toLowerCase() === 'admin')) {
        authenticated = verifyScryptHash(password, claimedAdminHash);
      }

      if (!authenticated && !envPasscode) {
        const matchedAdmin = hrAccountsStore.find(
          (a) =>
            a.active &&
            a.role === 'admin' &&
            (!username || a.username.toLowerCase() === username.toLowerCase()) &&
            verifyScryptHash(password, a.passwordHash)
        );
        if (matchedAdmin) {
          authenticated = true;
          displayName = matchedAdmin.displayName;
          accountId = matchedAdmin.id;
        }
      }

      if (!authenticated) {
        res.status(401).json({ error: 'Username atau password Admin tidak valid.' });
        return;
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
      });
      res.json({ token, user });
      return;
    }

    // HR Login
    if (!username) {
      res.status(400).json({ error: 'Username HR wajib diisi.' });
      return;
    }

    const matchedHr = hrAccountsStore.find(
      (a) =>
        a.active &&
        a.role === 'hr' &&
        a.username.toLowerCase() === username.toLowerCase()
    );

    if (!matchedHr || !verifyScryptHash(password, matchedHr.passwordHash)) {
      res.status(401).json({ error: 'Username atau password HR tidak valid atau akun nonaktif.' });
      return;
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
    });
    res.json({ token, user });
  });

  // Admin-only: hash password on server before saving to Firestore & Drive Akun_HR
  app.post('/api/auth/hash-password', requireAdmin, (req, res) => {
    const body = req.body as { password?: string };
    const password = typeof body?.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 128) {
      res.status(400).json({ error: 'Password harus terdiri dari 6 sampai 128 karakter.' });
      return;
    }
    res.json({ passwordHash: hashPassword(password) });
  });

  // Admin-only: change claimed Admin password
  app.post('/api/admin/change-password', requireAdmin, (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      res.status(400).json({
        error: 'Password Admin dikelola melalui ADMIN_PASSCODE di panel Secrets.',
      });
      return;
    }
    const body = req.body as { currentPassword?: string; newPassword?: string };
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';

    if (claimedAdminHash && !verifyScryptHash(currentPassword, claimedAdminHash)) {
      res.status(401).json({ error: 'Password Admin saat ini tidak sesuai.' });
      return;
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      res.status(400).json({ error: 'Password Admin baru minimal 8 karakter.' });
      return;
    }

    claimedAdminHash = hashPassword(newPassword);
    res.json({ ok: true, adminHash: claimedAdminHash });
  });

  // Admin-only: sync HR accounts + operational mirror from Firestore/Google Drive into server memory
  app.post('/api/admin/sync-state', requireAdmin, (req, res) => {
    const body = req.body as {
      hrAccounts?: ServerHrAccount[];
      employees?: Record<string, unknown>[];
      attendanceLogs?: Record<string, unknown>[];
      assessments?: Record<string, unknown>[];
    };

    if (Array.isArray(body?.hrAccounts)) {
      hrAccountsStore = body.hrAccounts.filter(
        (acc) =>
          acc &&
          typeof acc.id === 'string' &&
          typeof acc.username === 'string' &&
          typeof acc.passwordHash === 'string' &&
          acc.passwordHash.startsWith('scrypt$') &&
          (acc.role === 'admin' || acc.role === 'hr')
      );

      const syncedAdmin = hrAccountsStore.find(
        (acc) => acc.role === 'admin' && acc.active && acc.username.toLowerCase() === 'admin'
      );
      if (syncedAdmin && !claimedAdminHash) {
        claimedAdminHash = syncedAdmin.passwordHash;
      }
    }

    if (Array.isArray(body?.employees)) {
      workspaceMirror.employees = body.employees.map((emp) => {
        const empId = typeof emp.id === 'string' ? emp.id : '';
        const overrideHours = empId ? publicEmployeeHoursOverrides.get(empId) : undefined;
        if (overrideHours !== undefined) {
          const currentHours = typeof emp.weeklyDutyHours === 'number' ? emp.weeklyDutyHours : 0;
          return { ...emp, weeklyDutyHours: Math.max(currentHours, overrideHours) };
        }
        return emp;
      });
    }
    if (Array.isArray(body?.attendanceLogs)) {
      const incomingById = new Map<string, Record<string, unknown>>();
      for (const l of body.attendanceLogs) {
        if (l && typeof l.id === 'string') {
          incomingById.set(l.id, l);
        }
      }
      const preservedPublicLogs = workspaceMirror.attendanceLogs.filter(
        (l) => typeof l.id === 'string' && publicModifiedLogIds.has(l.id)
      );
      const mergedMap = new Map<string, Record<string, unknown>>(incomingById);
      for (const pubLog of preservedPublicLogs) {
        mergedMap.set(String(pubLog.id), pubLog);
      }
      workspaceMirror.attendanceLogs = Array.from(mergedMap.values()).sort((a, b) =>
        String(b.clockInIso ?? '').localeCompare(String(a.clockInIso ?? ''))
      );
    }
    if (Array.isArray(body?.assessments)) {
      workspaceMirror.assessments = body.assessments;
    }
    workspaceMirror.updatedAt = new Date().toISOString();

    const pendingPublicLogs = workspaceMirror.attendanceLogs.filter(
      (l) => typeof l.id === 'string' && publicModifiedLogIds.has(l.id)
    );
    const pendingEmployeeHours = Array.from(publicEmployeeHoursOverrides.entries()).map(
      ([employeeId, weeklyDutyHours]) => ({ employeeId, weeklyDutyHours })
    );

    res.json({
      ok: true,
      hrAccountsSynced: hrAccountsStore.length,
      employeesSynced: workspaceMirror.employees.length,
      pendingPublicLogs,
      pendingEmployeeHours,
    });
  });

  app.post('/api/admin/ack-public-logs', requireAdmin, (req, res) => {
    const body = req.body as { logIds?: string[]; employeeIds?: string[] };
    if (Array.isArray(body?.logIds)) {
      for (const id of body.logIds) {
        if (typeof id === 'string') publicModifiedLogIds.delete(id);
      }
    }
    if (Array.isArray(body?.employeeIds)) {
      for (const id of body.employeeIds) {
        if (typeof id === 'string') publicEmployeeHoursOverrides.delete(id);
      }
    }
    res.json({ ok: true });
  });

  // Public non-sensitive Tap ID terminal endpoints (works when HR/Admin is not logged in)
  app.get('/api/public/terminal-data', (_req, res) => {
    res.json({
      employees: workspaceMirror.employees.map(toPublicRosterItem),
      attendanceLogs: workspaceMirror.attendanceLogs,
      updatedAt: workspaceMirror.updatedAt,
    });
  });

  app.post('/api/public/bootstrap-roster', (req, res) => {
    if (workspaceMirror.employees.length > 0) {
      res.json({
        ok: true,
        employees: workspaceMirror.employees.map(toPublicRosterItem),
      });
      return;
    }
    const body = req.body as { employees?: Array<Record<string, unknown>> };
    if (!Array.isArray(body?.employees)) {
      res.status(400).json({ error: 'Data roster tidak valid.' });
      return;
    }
    const sanitized = body.employees
      .filter(
        (e) =>
          e &&
          typeof e.id === 'string' &&
          typeof e.nip === 'string' &&
          typeof e.fullName === 'string' &&
          e.id.length >= 1 &&
          e.nip.length >= 3
      )
      .slice(0, 200)
      .map((e) => ({
        id: String(e.id),
        nip: String(e.nip).toUpperCase(),
        fullName: String(e.fullName),
        rankId: typeof e.rankId === 'string' ? e.rankId : 'intern',
        departmentId:
          typeof e.departmentId === 'string' && e.departmentId.trim().length > 0
            ? e.departmentId
            : null,
        weeklyDutyHours:
          typeof e.weeklyDutyHours === 'number' && !Number.isNaN(e.weeklyDutyHours)
            ? e.weeklyDutyHours
            : 0,
        ownerUid: typeof e.ownerUid === 'string' ? e.ownerUid : 'workspace_mirror',
      }));
    workspaceMirror.employees = sanitized;
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({
      ok: true,
      employees: workspaceMirror.employees.map(toPublicRosterItem),
    });
  });

  app.post('/api/public/clock-in', (req, res) => {
    const body = req.body as {
      employeeId?: string;
      tapMethod?: string;
      rawTapSummary?: string;
    };
    const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
    if (!employeeId) {
      res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
      return;
    }
    const emp = workspaceMirror.employees.find((e) => e.id === employeeId);
    if (!emp) {
      res.status(404).json({
        error: 'Pegawai belum terdaftar di basis data resmi Pemerintah San Andreas.',
      });
      return;
    }
    const existingActive = workspaceMirror.attendanceLogs.find(
      (l) => l.employeeId === employeeId && l.status === 'on_duty'
    );
    if (existingActive) {
      res.status(409).json({
        error: `${String(emp.fullName ?? 'Pegawai')} saat ini masih berstatus Sedang Bertugas.`,
      });
      return;
    }

    const tapMethod =
      body?.tapMethod === 'camera' || body?.tapMethod === 'upload'
        ? body.tapMethod
        : 'upload';
    const rawTapSummary =
      typeof body?.rawTapSummary === 'string'
        ? body.rawTapSummary.trim().slice(0, 220)
        : `Tap ID (${String(emp.nip ?? '')})`;

    const now = new Date();
    const nowIso = now.toISOString();
    const logId = `att_${Date.now()}`;
    const newLog: Record<string, unknown> = {
      id: logId,
      employeeId,
      nip: String(emp.nip ?? ''),
      employeeName: String(emp.fullName ?? ''),
      departmentId:
        typeof emp.departmentId === 'string' && emp.departmentId.trim().length > 0
          ? emp.departmentId
          : null,
      rankId: String(emp.rankId ?? 'intern'),
      date: nowIso.slice(0, 10),
      clockInIso: nowIso,
      clockOutIso: null,
      durationHours: 0,
      status: 'on_duty',
      tapMethod,
      rawTapSummary,
      ownerUid: typeof emp.ownerUid === 'string' ? emp.ownerUid : 'workspace_mirror',
    };

    workspaceMirror.attendanceLogs = [newLog, ...workspaceMirror.attendanceLogs];
    workspaceMirror.updatedAt = nowIso;
    publicModifiedLogIds.add(logId);
    res.json({ ok: true, log: newLog });
  });

  app.post('/api/public/clock-out', (req, res) => {
    const body = req.body as { employeeId?: string };
    const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
    if (!employeeId) {
      res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
      return;
    }
    const emp = workspaceMirror.employees.find((e) => e.id === employeeId);
    if (!emp) {
      res.status(404).json({ error: 'Pegawai tidak ditemukan.' });
      return;
    }
    const activeLog = workspaceMirror.attendanceLogs.find(
      (l) => l.employeeId === employeeId && l.status === 'on_duty'
    );
    if (!activeLog || typeof activeLog.id !== 'string') {
      res.status(409).json({
        error: `${String(emp.fullName ?? 'Pegawai')} belum melakukan Absen Masuk.`,
      });
      return;
    }

    const now = new Date();
    const nowIso = now.toISOString();
    const startMs = new Date(String(activeLog.clockInIso ?? '')).getTime();
    const elapsedHours = Number.isNaN(startMs)
      ? 0.05
      : Math.max(0.01, Number(((now.getTime() - startMs) / 3600000).toFixed(2)));
    const prevWeeklyHours =
      typeof emp.weeklyDutyHours === 'number' && !Number.isNaN(emp.weeklyDutyHours)
        ? emp.weeklyDutyHours
        : 0;
    const nextWeeklyHours = Math.min(
      168,
      Number((prevWeeklyHours + elapsedHours).toFixed(2))
    );

    const updatedLog: Record<string, unknown> = {
      ...activeLog,
      clockOutIso: nowIso,
      durationHours: elapsedHours,
      status: 'completed',
    };

    workspaceMirror.attendanceLogs = workspaceMirror.attendanceLogs.map((l) =>
      l.id === activeLog.id ? updatedLog : l
    );
    workspaceMirror.employees = workspaceMirror.employees.map((e) =>
      e.id === employeeId ? { ...e, weeklyDutyHours: nextWeeklyHours } : e
    );
    workspaceMirror.updatedAt = nowIso;
    publicModifiedLogIds.add(String(activeLog.id));
    publicEmployeeHoursOverrides.set(employeeId, nextWeeklyHours);

    res.json({
      ok: true,
      log: updatedLog,
      weeklyDutyHours: nextWeeklyHours,
    });
  });

  // HR & Admin operational data endpoint (never exposes hrAccounts / Drive config)
  app.get('/api/hr/workspace-data', requireAuth, (_req, res) => {
    const pendingPublicLogs = workspaceMirror.attendanceLogs.filter(
      (l) => typeof l.id === 'string' && publicModifiedLogIds.has(l.id)
    );
    const pendingEmployeeHours = Array.from(publicEmployeeHoursOverrides.entries()).map(
      ([employeeId, weeklyDutyHours]) => ({ employeeId, weeklyDutyHours })
    );
    res.json({
      employees: workspaceMirror.employees,
      attendanceLogs: workspaceMirror.attendanceLogs,
      assessments: workspaceMirror.assessments,
      pendingPublicLogs,
      pendingEmployeeHours,
      updatedAt: workspaceMirror.updatedAt,
    });
  });

  app.post('/api/hr/clock-in', requireAuth, (req, res) => {
    const body = req.body as { log?: Record<string, unknown> };
    const log = body?.log;
    if (!log || typeof log.id !== 'string' || typeof log.employeeId !== 'string') {
      res.status(400).json({ error: 'Data absen masuk tidak valid.' });
      return;
    }
    workspaceMirror.attendanceLogs = [
      log,
      ...workspaceMirror.attendanceLogs.filter((l) => l.id !== log.id),
    ];
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({ ok: true });
  });

  app.post('/api/hr/clock-out', requireAuth, (req, res) => {
    const body = req.body as {
      logId?: string;
      clockOutIso?: string;
      durationHours?: number;
      employeeId?: string;
      weeklyDutyHours?: number;
    };
    if (!body?.logId || !body?.employeeId) {
      res.status(400).json({ error: 'Data absen pulang tidak valid.' });
      return;
    }
    workspaceMirror.attendanceLogs = workspaceMirror.attendanceLogs.map((l) =>
      l.id === body.logId
        ? {
            ...l,
            clockOutIso: body.clockOutIso,
            durationHours: body.durationHours,
            status: 'completed',
          }
        : l
    );
    workspaceMirror.employees = workspaceMirror.employees.map((e) =>
      e.id === body.employeeId
        ? { ...e, weeklyDutyHours: body.weeklyDutyHours }
        : e
    );
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({ ok: true });
  });

  app.post('/api/hr/employee', requireAuth, (req, res) => {
    const body = req.body as { employee?: Record<string, unknown> };
    const emp = body?.employee;
    if (!emp || typeof emp.id !== 'string') {
      res.status(400).json({ error: 'Data pegawai tidak valid.' });
      return;
    }
    const exists = workspaceMirror.employees.some((e) => e.id === emp.id);
    workspaceMirror.employees = exists
      ? workspaceMirror.employees.map((e) => (e.id === emp.id ? emp : e))
      : [...workspaceMirror.employees, emp];
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({ ok: true });
  });

  app.delete('/api/hr/employee/:id', requireAuth, (req, res) => {
    const empId = req.params.id;
    workspaceMirror.employees = workspaceMirror.employees.filter((e) => e.id !== empId);
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({ ok: true });
  });

  app.post('/api/hr/assessment', requireAuth, (req, res) => {
    const body = req.body as {
      assessment?: Record<string, unknown>;
      employee?: Record<string, unknown>;
    };
    if (body?.employee && typeof body.employee.id === 'string') {
      const exists = workspaceMirror.employees.some((e) => e.id === body.employee!.id);
      workspaceMirror.employees = exists
        ? workspaceMirror.employees.map((e) =>
            e.id === body.employee!.id ? body.employee! : e
          )
        : [...workspaceMirror.employees, body.employee];
    }
    if (body?.assessment && typeof body.assessment.id === 'string') {
      workspaceMirror.assessments = [body.assessment, ...workspaceMirror.assessments];
    }
    workspaceMirror.updatedAt = new Date().toISOString();
    res.json({ ok: true });
  });

  app.post('/api/ocr-gov-id', async (req, res) => {
    try {
      const body = req.body as { imageBase64?: string; mimeType?: string };
      if (!body || typeof body.imageBase64 !== 'string' || body.imageBase64.trim().length === 0) {
        res.status(400).json({ error: 'Data gambar kartu ID tidak ditemukan.' });
        return;
      }

      const rawBase64 = body.imageBase64.includes(',')
        ? body.imageBase64.split(',')[1]
        : body.imageBase64;

      const mimeType =
        typeof body.mimeType === 'string' &&
        /^image\/(png|jpeg|jpg|webp)$/i.test(body.mimeType)
          ? body.mimeType
          : 'image/jpeg';

      const response = await ai.models.generateContent({
        model: 'gemini-4-hydrogen',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType,
                data: rawBase64,
              },
            },
            {
              text:
                'Ekstrak informasi dari Kartu ID Pemerintah San Andreas (SAN ANDREAS GOVERNMENT). Pada kartu resmi biasanya terdapat label: LAST NAME, FIRST NAME, DOB, SEX, POSITION, dan CITIZEN ID (atau NIP seperti SA-GOV-101). Gunakan CITIZEN ID (contoh: ETVWV64O) atau NIP sebagai field "nip" dalam huruf kapital tanpa spasi. Gabungkan FIRST NAME dan LAST NAME menjadi "fullName" dengan format Title Case (contoh jika FIRST NAME: LUCIO KALYCA dan LAST NAME: FERNANDES, maka fullName adalah "Lucio Kalyca Fernandes"). Ekstrak POSITION ke "rankTitle" (contoh: STAFF, INTERN, SENIOR STAFF). Jika divisi tidak tertera pada kartu, biarkan departmentName kosong "".',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.LOW },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              nip: {
                type: Type.STRING,
                description:
                  'CITIZEN ID atau NIP pegawai dalam huruf kapital tanpa spasi (contoh: ETVWV64O atau SA-GOV-101), kosong jika tidak terbaca.',
              },
              firstName: {
                type: Type.STRING,
                description: 'First Name yang tertera pada kartu ID.',
              },
              lastName: {
                type: Type.STRING,
                description: 'Last Name yang tertera pada kartu ID.',
              },
              fullName: {
                type: Type.STRING,
                description:
                  'Nama lengkap pegawai (gabungan First Name + Last Name dalam format Title Case).',
              },
              rankTitle: {
                type: Type.STRING,
                description: 'POSITION atau jabatan/pangkat pada kartu ID (contoh: STAFF, INTERN).',
              },
              departmentName: {
                type: Type.STRING,
                description: 'Nama divisi atau kementerian jika tertera pada kartu ID, kosong jika tidak ada.',
              },
              dob: {
                type: Type.STRING,
                description: 'Tanggal lahir (DOB) pada kartu ID jika tertera.',
              },
              sex: {
                type: Type.STRING,
                description: 'Jenis kelamin (SEX) pada kartu ID jika tertera.',
              },
              rawText: {
                type: Type.STRING,
                description: 'Ringkasan teks utama yang terbaca pada kartu.',
              },
              confidence: {
                type: Type.STRING,
                description: 'Tingkat kejelasan pembacaan: tinggi, sedang, atau rendah.',
              },
            },
            required: [
              'nip',
              'firstName',
              'lastName',
              'fullName',
              'rankTitle',
              'departmentName',
              'dob',
              'sex',
              'rawText',
              'confidence',
            ],
          },
        },
      });

      const jsonStr = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonStr);
      res.json(parsed);
    } catch (err) {
      console.error('OCR Government ID error:', err);
      res.status(500).json({
        error:
          err instanceof Error
            ? `Gagal memindai kartu ID: ${err.message}`
            : 'Gagal memindai kartu ID dengan layanan OCR.',
      });
    }
  });

  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: process.env.DISABLE_HMR !== 'true',
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
