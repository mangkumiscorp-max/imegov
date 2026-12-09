import 'dotenv/config';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import type { SavedAssessmentSession } from './src/components/AssessmentView.tsx';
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
} from './src/db/repository.ts';
import {
  type AuthRequest,
  requireAdmin,
  requireAuth,
  signSessionToken,
} from './src/middleware/auth.ts';
import type {
  AttendanceMethod,
  AttendanceRecord,
  CompetencyScores,
  DepartmentId,
  DISCProfileResult,
  EmployeeRecord,
  FitAndProperStatus,
  HrAccountCredential,
} from './src/types/hr.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(200);

function broadcastChange(
  scope: 'attendance' | 'employees' | 'assessments' | 'admin' | 'session_reset' | 'all'
) {
  realtimeBus.emit('change', {
    scope,
    at: new Date().toISOString(),
  });
}

const ai = new GoogleGenAI({
  apiKey: process.env.GEMINI_API_KEY,
  httpOptions: {
    headers: {
      'User-Agent': 'aistudio-build',
    },
  },
});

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

function handleRouteError(res: express.Response, error: unknown, fallbackMsg: string) {
  if (error instanceof DomainError) {
    res.status(error.statusCode).json({ error: error.message });
    return;
  }
  console.error(fallbackMsg, error);
  res.status(500).json({
    error: error instanceof Error ? error.message : fallbackMsg,
  });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      database: 'postgresql',
      runtime: 'node',
      realtime: 'sse',
    });
  });

  // Real-time Server-Sent Events stream across all cities & sessions
  app.get('/api/events', (req, res) => {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const onChange = (payload: { scope: string; at: string }) => {
      res.write(`data: ${JSON.stringify(payload)}\n\n`);
    };
    realtimeBus.on('change', onChange);

    const heartbeat = setInterval(() => {
      res.write(': ping\n\n');
    }, 25000);

    req.on('close', () => {
      clearInterval(heartbeat);
      realtimeBus.off('change', onChange);
    });
  });

  // Auth status check backed by PostgreSQL hr_accounts
  app.get('/api/auth/status', async (_req, res) => {
    try {
      const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
      const accounts = await listHrAccounts();
      const adminClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      const hrAccountCount = accounts.filter((a) => a.active && a.role === 'hr').length;
      res.json({
        adminClaimed,
        hasEnvAdminPasscode,
        hrAccountCount,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memeriksa status autentikasi.');
    }
  });

  app.get('/api/auth/session', requireAuth, async (req: AuthRequest, res) => {
    try {
      const session = req.session!;
      if (session.role === 'hr') {
        const dbAcc = await findHrAccountByUsername(session.username);
        if (dbAcc && !dbAcc.active) {
          res.status(401).json({ error: 'Akun HR Anda telah dinonaktifkan oleh Administrator.' });
          return;
        }
      }
      res.json({
        user: {
          id: session.sub,
          username: session.username,
          displayName: session.displayName,
          role: session.role,
        },
        workspaceOwnerUid: req.user?.uid || session.sub,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memverifikasi sesi.');
    }
  });

  app.post('/api/auth/claim-admin', async (req, res) => {
    try {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      const accounts = await listHrAccounts();
      const hasClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      if (envPasscode || hasClaimed) {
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
        role: user.role,
        ver,
      });
      broadcastChange('admin');
      res.json({ token, user });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengaktifkan password Admin.');
    }
  });

  app.post('/api/auth/login', async (req, res) => {
    try {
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
          ver,
        });
        res.json({ token, user });
        return;
      }

      if (!username) {
        res.status(400).json({ error: 'Username HR wajib diisi.' });
        return;
      }
      const matchedHr = await findHrAccountByUsername(username);
      if (
        !matchedHr ||
        matchedHr.role !== 'hr' ||
        !matchedHr.active ||
        !verifyScryptHash(password, matchedHr.passwordHash)
      ) {
        res.status(401).json({
          error: 'Username atau password HR tidak valid atau akun nonaktif.',
        });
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
        ver,
      });
      res.json({ token, user, workspaceOwnerUid: matchedHr.ownerUid });
    } catch (error) {
      handleRouteError(res, error, 'Gagal login ke portal.');
    }
  });

  // Verify Admin credentials before allowing logout on a locked HR terminal/session
  app.post('/api/auth/admin-logout-override', async (req, res) => {
    try {
      const body = req.body as { username?: string; password?: string };
      const username = typeof body?.username === 'string' && body.username.trim()
        ? body.username.trim()
        : 'admin';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!password) {
        res.status(400).json({ error: 'Password Admin wajib diisi untuk logout.' });
        return;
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
        res.status(401).json({ error: 'Otorisasi Admin ditolak. Password Admin tidak sesuai.' });
        return;
      }
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memverifikasi otorisasi Admin.');
    }
  });

  app.post('/api/admin/change-password', requireAdmin, async (req, res) => {
    try {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      if (envPasscode) {
        res.status(400).json({
          error: 'Password Admin dikelola melalui ADMIN_PASSCODE di environment server.',
        });
        return;
      }
      const body = req.body as { currentPassword?: string; newPassword?: string };
      const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
      const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
      if (newPassword.length < 8 || newPassword.length > 128) {
        res.status(400).json({ error: 'Password Admin baru minimal 8 karakter.' });
        return;
      }

      const currentAdmin = await findHrAccountByUsername('admin');
      if (currentAdmin && !verifyScryptHash(currentPassword, currentAdmin.passwordHash)) {
        res.status(401).json({ error: 'Password Admin saat ini tidak sesuai.' });
        return;
      }

      const adminHash = hashPassword(newPassword);
      await upsertHrAccountRecord({
        id: currentAdmin?.id || 'admin_primary',
        username: 'admin',
        displayName: currentAdmin?.displayName || 'Administrator Utama',
        role: 'admin',
        passwordHash: adminHash,
        active: true,
        ownerUid: currentAdmin?.ownerUid || 'admin_primary',
      });
      broadcastChange('admin');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memperbarui password Admin.');
    }
  });

  // Admin-only: HR Accounts & Workspace Config (PostgreSQL)
  app.get('/api/admin/bootstrap', requireAdmin, async (_req, res) => {
    try {
      const [accounts, workspaceConfig] = await Promise.all([
        listHrAccounts(),
        getWorkspaceConfigRecord(),
      ]);
      res.json({ hrAccounts: accounts, workspaceConfig });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat konfigurasi Admin.');
    }
  });

  app.post('/api/admin/hr-accounts', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        id?: string;
        username?: string;
        displayName?: string;
        password?: string;
        role?: 'hr' | 'admin';
      };
      const cleanUsername = (body?.username || '').trim().toLowerCase();
      if (!/^[a-z0-9._-]{2,64}$/.test(cleanUsername)) {
        res.status(400).json({
          error: 'Username minimal 2 karakter (huruf kecil, angka, titik, _ atau -).',
        });
        return;
      }
      const displayName = (body?.displayName || '').trim();
      if (displayName.length < 2) {
        res.status(400).json({ error: 'Nama lengkap wajib diisi minimal 2 karakter.' });
        return;
      }
      const password = typeof body?.password === 'string' ? body.password : '';
      if (password.length < 6 || password.length > 128) {
        res.status(400).json({ error: 'Password harus terdiri dari 6 sampai 128 karakter.' });
        return;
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
        ownerUid: req.user?.uid || req.session?.sub || 'admin_primary',
      });
      broadcastChange('admin');
      res.json({ account: created });
    } catch (error) {
      handleRouteError(res, error, 'Gagal membuat akun HR.');
    }
  });

  app.patch('/api/admin/hr-accounts/:id/toggle', requireAdmin, async (req, res) => {
    try {
      const body = req.body as { active?: boolean };
      const updated = await setHrAccountActiveStatus(req.params.id, Boolean(body?.active));
      broadcastChange('admin');
      res.json({ account: updated });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengubah status akun HR.');
    }
  });

  app.delete('/api/admin/hr-accounts/:id', requireAdmin, async (req, res) => {
    try {
      await deleteHrAccountRecord(req.params.id);
      broadcastChange('admin');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menghapus akun HR.');
    }
  });

  app.post('/api/admin/sync-accounts-from-sheet', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { accounts?: HrAccountCredential[] };
      if (!Array.isArray(body?.accounts)) {
        res.status(400).json({ error: 'Daftar akun tidak valid.' });
        return;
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
            ownerUid: req.user?.uid || acc.ownerUid || 'admin_primary',
          });
        }
      }
      const accounts = await listHrAccounts();
      broadcastChange('admin');
      res.json({ hrAccounts: accounts });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyinkronkan akun dari Google Sheets.');
    }
  });

  app.post('/api/admin/workspace-config', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        spreadsheetId?: string;
        spreadsheetTitle?: string;
        spreadsheetUrl?: string;
        autoPullEnabled?: boolean;
        lastSyncedAt?: string;
      };
      if (!body?.spreadsheetId || !body?.spreadsheetTitle || !body?.spreadsheetUrl) {
        res.status(400).json({ error: 'Data konfigurasi Google Drive tidak lengkap.' });
        return;
      }
      const ownerUid = req.user?.uid || req.session?.sub || 'admin_primary';
      const saved = await saveWorkspaceConfigRecord({
        id: 'primary_workspace',
        spreadsheetId: body.spreadsheetId,
        spreadsheetTitle: body.spreadsheetTitle,
        spreadsheetUrl: body.spreadsheetUrl,
        autoPullEnabled: body.autoPullEnabled ?? true,
        lastSyncedAt: body.lastSyncedAt ?? '',
        ownerUid,
      });
      res.json({ workspaceConfig: saved });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan konfigurasi Google Drive.');
    }
  });

  app.patch('/api/admin/workspace-config/auto-pull', requireAdmin, async (req, res) => {
    try {
      const body = req.body as { autoPullEnabled?: boolean };
      const existing = await getWorkspaceConfigRecord();
      if (!existing) {
        res.status(404).json({ error: 'Konfigurasi Google Drive belum disiapkan.' });
        return;
      }
      const updated = await updateWorkspaceAutoPull(existing.id, Boolean(body?.autoPullEnabled));
      res.json({ workspaceConfig: updated });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengubah pengaturan sinkron otomatis.');
    }
  });

  app.post('/api/admin/reset-all-sessions', requireAdmin, async (_req, res) => {
    try {
      const nextEpoch = await rotateSessionEpoch();
      broadcastChange('session_reset');
      res.json({ ok: true, sessionEpoch: nextEpoch });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mereset seluruh sesi aktif.');
    }
  });

  app.post('/api/admin/hydrate-from-sheet', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
        replaceMissing?: boolean;
      };
      if (!Array.isArray(body?.employees)) {
        res.status(400).json({ error: 'Data Pegawai dari Google Sheet tidak valid.' });
        return;
      }
      const ownerUid = req.user?.uid || req.session?.sub || 'admin_primary';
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
      broadcastChange('all');
      res.json({
        ok: true,
        ...workspaceSnap,
        hrAccounts: hrList,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyinkronkan data Google Sheet Admin ke portal.');
    }
  });

  // Public non-sensitive Tap ID terminal endpoints (PostgreSQL)
  app.get('/api/public/terminal-data', async (_req, res) => {
    try {
      const snap = await getPublicTerminalSnapshot();
      res.json(snap);
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat terminal absensi.');
    }
  });

  app.post('/api/public/clock-in', async (req, res) => {
    try {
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
      broadcastChange('attendance');
      res.json({ ok: true, log });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Masuk.');
    }
  });

  app.post('/api/public/clock-out', async (req, res) => {
    try {
      const body = req.body as { employeeId?: string; logId?: string };
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
      }
      const result = await clockOutTransactional({
        employeeId,
        logId: typeof body?.logId === 'string' ? body.logId : undefined,
        clockOutIso: new Date().toISOString(),
      });
      broadcastChange('attendance');
      res.json({
        ok: true,
        log: result.log,
        weeklyDutyHours: result.weeklyDutyHours,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Pulang.');
    }
  });

  // Authenticated HR & Admin Operational Data Endpoints (PostgreSQL)
  app.get('/api/hr/workspace-data', requireAuth, async (_req, res) => {
    try {
      const snap = await getWorkspaceSnapshot();
      res.json(snap);
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat data workspace SDM.');
    }
  });

  app.post('/api/hr/employee', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { mode?: 'create' | 'update'; employee?: EmployeeRecord };
      const emp = body?.employee;
      if (!emp || typeof emp.id !== 'string' || typeof emp.nip !== 'string') {
        res.status(400).json({ error: 'Data pegawai tidak valid.' });
        return;
      }
      const ownerUid = req.user?.uid || emp.ownerUid || req.session?.sub || 'admin_primary';
      const saved =
        body.mode === 'update'
          ? await updateEmployeeRecord({ ...emp, ownerUid })
          : await createEmployeeRecord({ ...emp, ownerUid });
      broadcastChange('employees');
      res.json({ ok: true, employee: saved });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan data pegawai.');
    }
  });

  app.delete('/api/hr/employee/:id', requireAuth, async (req, res) => {
    try {
      await deleteEmployeeRecord(req.params.id);
      broadcastChange('employees');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menghapus pegawai.');
    }
  });

  app.post('/api/hr/employees/import', requireAdmin, async (req, res) => {
    try {
      const body = req.body as { employees?: EmployeeRecord[] };
      if (!Array.isArray(body?.employees)) {
        res.status(400).json({ error: 'Data impor pegawai tidak valid.' });
        return;
      }
      const count = await batchImportEmployees(body.employees);
      broadcastChange('employees');
      res.json({ ok: true, importedCount: count });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengimpor data pegawai.');
    }
  });

  app.post('/api/hr/employees/sheet-updates', requireAdmin, async (req, res) => {
    try {
      const body = req.body as {
        updates?: Array<{ id: string; fields: Partial<EmployeeRecord> }>;
      };
      if (!Array.isArray(body?.updates)) {
        res.status(400).json({ error: 'Format pembaruan tidak valid.' });
        return;
      }
      await applySheetEmployeeFieldUpdates(body.updates);
      broadcastChange('employees');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menerapkan pembaruan Sheets.');
    }
  });

  app.post('/api/hr/assessment', requireAuth, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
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
      };
      if (!body?.employeeId || !body?.assessmentId || !body?.discResult || !body?.competencyScores) {
        res.status(400).json({ error: 'Data asesmen tidak lengkap.' });
        return;
      }
      const ownerUid = req.user?.uid || req.session?.sub || 'admin_primary';
      const assessment = await saveAssessmentTransactional({
        ...body,
        ownerUid,
      });
      broadcastChange('assessments');
      res.json({ ok: true, assessment });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan hasil asesmen.');
    }
  });

  app.post('/api/hr/clock-in', requireAuth, async (req, res) => {
    try {
      const body = req.body as {
        logId?: string;
        employeeId?: string;
        tapMethod?: AttendanceMethod;
        rawTapSummary?: string;
      };
      if (!body?.employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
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
      broadcastChange('attendance');
      res.json({ ok: true, log });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Masuk.');
    }
  });

  app.post('/api/hr/clock-out', requireAuth, async (req, res) => {
    try {
      const body = req.body as { employeeId?: string; logId?: string };
      if (!body?.employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
      }
      const result = await clockOutTransactional({
        employeeId: body.employeeId,
        logId: body.logId,
        clockOutIso: new Date().toISOString(),
      });
      broadcastChange('attendance');
      res.json({ ok: true, ...result });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Pulang.');
    }
  });

  const extractNipFromRawText = (rawText: string): string => {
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
  };

  const toTitleCase = (str: string): string =>
    str
      .trim()
      .toLowerCase()
      .replace(/\b\w/g, (ch) => ch.toUpperCase());

  app.post('/api/ocr-gov-id', async (req, res) => {
    try {
      if (!process.env.GEMINI_API_KEY) {
        res.status(503).json({
          error: 'GEMINI_API_KEY belum dikonfigurasi.',
          code: 'GEMINI_KEY_MISSING',
        });
        return;
      }
      const body = req.body as { imageBase64?: string; mimeType?: string };
      if (!body || typeof body.imageBase64 !== 'string' || body.imageBase64.trim().length === 0) {
        res.status(400).json({ error: 'Data gambar kartu ID tidak ditemukan.' });
        return;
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

      const jsonStr = (response.text ?? '{}').trim();
      const parsed = JSON.parse(jsonStr) as Record<string, string>;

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

      res.json({
        ...parsed,
        nip: cleanNip,
        fullName: cleanFullName,
      });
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
      server: { middlewareMode: true },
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
    console.log(`Server running on http://localhost:${PORT}`);
  });
}

startServer();
