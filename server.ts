import 'dotenv/config';
import crypto from 'crypto';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

interface FirebaseConfigFile {
  projectId?: string;
  appId?: string;
  apiKey?: string;
  firestoreDatabaseId?: string;
}

let firebaseConfigJson: FirebaseConfigFile = {};
try {
  const cfgText = fs.readFileSync(
    path.resolve(__dirname, 'firebase-applet-config.json'),
    'utf8'
  );
  firebaseConfigJson = JSON.parse(cfgText) as FirebaseConfigFile;
} catch {
  firebaseConfigJson = {};
}

const FB_PROJECT_ID = firebaseConfigJson.projectId || 'summer-grail-fw2pc';
const FB_API_KEY = firebaseConfigJson.apiKey || '';
const FB_DATABASE_ID =
  firebaseConfigJson.firestoreDatabaseId ||
  'ai-studio-f0adb2c7-02dd-413a-9002-40cec4b27e81';
const DETERMINISTIC_SEED = `${FB_PROJECT_ID}|${firebaseConfigJson.appId || ''}|${FB_API_KEY}`;

const PORT = Number(process.env.PORT || 3000);
const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto
    .createHmac('sha256', 'sa-hr-portal-session-secret-v1')
    .update(DETERMINISTIC_SEED)
    .digest('hex');

const PORTAL_SYNC_KEY =
  process.env.PORTAL_SYNC_KEY ||
  crypto
    .createHmac('sha256', 'sa-hr-portal-sync-key-v1')
    .update(DETERMINISTIC_SEED)
    .digest('hex')
    .slice(0, 48);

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

function decodeFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return String(val.timestampValue ?? '');
  if ('mapValue' in val && val.mapValue && typeof val.mapValue === 'object') {
    const fields = (val.mapValue as { fields?: Record<string, Record<string, unknown>> }).fields ?? {};
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(fields)) {
      out[k] = decodeFirestoreValue(v);
    }
    return out;
  }
  if ('arrayValue' in val && val.arrayValue && typeof val.arrayValue === 'object') {
    const values = (val.arrayValue as { values?: Array<Record<string, unknown>> }).values ?? [];
    return values.map((v) => decodeFirestoreValue(v));
  }
  return null;
}

function decodeFirestoreDocument(docObj: {
  name?: string;
  fields?: Record<string, Record<string, unknown>>;
}): Record<string, unknown> {
  const nameParts = typeof docObj.name === 'string' ? docObj.name.split('/') : [];
  const docId = nameParts[nameParts.length - 1] || '';
  const decoded: Record<string, unknown> = { id: docId };
  const fields = docObj.fields ?? {};
  for (const [k, v] of Object.entries(fields)) {
    decoded[k] = decodeFirestoreValue(v);
  }
  return decoded;
}

async function fetchFirestoreDocRest(docPath: string): Promise<Record<string, unknown> | null> {
  if (!FB_API_KEY) return null;
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FB_PROJECT_ID
    )}/databases/${encodeURIComponent(FB_DATABASE_ID)}/documents/${docPath}?key=${encodeURIComponent(
      FB_API_KEY
    )}`;
    const res = await fetch(url);
    if (!res.ok) return null;
    const json = (await res.json()) as {
      name?: string;
      fields?: Record<string, Record<string, unknown>>;
    };
    if (!json?.fields) return null;
    return decodeFirestoreDocument(json);
  } catch {
    return null;
  }
}

async function queryPublicFirestoreRest(
  collectionId: 'publicRoster' | 'publicAttendance'
): Promise<Record<string, unknown>[]> {
  if (!FB_API_KEY) return [];
  try {
    const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(
      FB_PROJECT_ID
    )}/databases/${encodeURIComponent(FB_DATABASE_ID)}/documents:runQuery?key=${encodeURIComponent(
      FB_API_KEY
    )}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        structuredQuery: {
          from: [{ collectionId }],
          where: {
            fieldFilter: {
              field: { fieldPath: 'visibility' },
              op: 'EQUAL',
              value: { stringValue: 'public' },
            },
          },
          limit: 200,
        },
      }),
    });
    if (!res.ok) return [];
    const rows = (await res.json()) as Array<{
      document?: { name?: string; fields?: Record<string, Record<string, unknown>> };
    }>;
    if (!Array.isArray(rows)) return [];
    return rows
      .filter((r) => Boolean(r?.document?.fields))
      .map((r) => decodeFirestoreDocument(r.document!));
  } catch {
    return [];
  }
}

function signSessionToken(claims: Omit<SessionClaims, 'exp'>): string {
  const fullClaims: SessionClaims = {
    ...claims,
    exp: Date.now() + 30 * 24 * 60 * 60 * 1000,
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
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true });
  });

  // Public non-sensitive auth setup check
  app.get('/api/auth/status', async (_req, res) => {
    const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const hasSyncedAdminRow = hrAccountsStore.some(
      (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
    );
    let adminClaimed = Boolean(claimedAdminHash) || hasSyncedAdminRow;
    if (!adminClaimed) {
      const firestoreAdmin = await fetchFirestoreDocRest('authLookup/admin');
      if (
        firestoreAdmin &&
        firestoreAdmin.active === true &&
        firestoreAdmin.role === 'admin' &&
        typeof firestoreAdmin.passwordHash === 'string' &&
        firestoreAdmin.passwordHash.startsWith('scrypt$')
      ) {
        claimedAdminHash = firestoreAdmin.passwordHash;
        adminClaimed = true;
      }
    }
    res.json({
      adminClaimed,
      hasEnvAdminPasscode,
      hrAccountCount: hrAccountsStore.filter((a) => a.active && a.role === 'hr').length,
    });
  });

  // Verify persisted session token & return live portalSyncKey
  app.get('/api/auth/session', requireAuth, async (req: AuthedRequest, res) => {
    const session = req.session!;
    let workspaceOwnerUid = 'workspace_mirror';
    const lookupKey = session.username.toLowerCase();
    if (/^[a-z0-9._-]+$/.test(lookupKey)) {
      const fsAcc = await fetchFirestoreDocRest(`authLookup/${encodeURIComponent(lookupKey)}`);
      if (session.role === 'hr' && fsAcc && fsAcc.active === false) {
        res.status(401).json({ error: 'Akun HR Anda telah dinonaktifkan oleh Administrator.' });
        return;
      }
      if (fsAcc && typeof fsAcc.ownerUid === 'string' && fsAcc.ownerUid) {
        workspaceOwnerUid = fsAcc.ownerUid;
      }
    }
    res.json({
      user: {
        id: session.sub,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
      },
      portalSyncKey: PORTAL_SYNC_KEY,
      workspaceOwnerUid,
    });
  });

  // First-run inline Admin password claim (only when ADMIN_PASSCODE unset and unclaimed)
  app.post('/api/auth/claim-admin', async (req, res) => {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const hasSyncedAdmin = hrAccountsStore.some(
      (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
    );
    const firestoreAdmin =
      !envPasscode && !claimedAdminHash && !hasSyncedAdmin
        ? await fetchFirestoreDocRest('authLookup/admin')
        : null;
    if (
      envPasscode ||
      claimedAdminHash ||
      hasSyncedAdmin ||
      (firestoreAdmin &&
        firestoreAdmin.active === true &&
        typeof firestoreAdmin.passwordHash === 'string' &&
        firestoreAdmin.passwordHash.startsWith('scrypt$'))
    ) {
      if (
        firestoreAdmin &&
        typeof firestoreAdmin.passwordHash === 'string' &&
        firestoreAdmin.passwordHash.startsWith('scrypt$')
      ) {
        claimedAdminHash = firestoreAdmin.passwordHash;
      }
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
      portalSyncKey: PORTAL_SYNC_KEY,
    });
  });

  // Password login for Admin or HR (checks RAM store + Firestore authLookup across computers)
  app.post('/api/auth/login', async (req, res) => {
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

      if (!authenticated && !envPasscode) {
        const lookupKey = (username || 'admin').toLowerCase();
        if (/^[a-z0-9._-]+$/.test(lookupKey)) {
          const fsAdmin = await fetchFirestoreDocRest(`authLookup/${encodeURIComponent(lookupKey)}`);
          if (
            fsAdmin &&
            fsAdmin.active === true &&
            fsAdmin.role === 'admin' &&
            typeof fsAdmin.passwordHash === 'string' &&
            verifyScryptHash(password, fsAdmin.passwordHash)
          ) {
            authenticated = true;
            displayName =
              typeof fsAdmin.displayName === 'string' && fsAdmin.displayName
                ? fsAdmin.displayName
                : 'Administrator Utama';
            if (lookupKey === 'admin') {
              claimedAdminHash = fsAdmin.passwordHash;
            }
          }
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
      res.json({ token, user, portalSyncKey: PORTAL_SYNC_KEY });
      return;
    }

    // HR Login: check Firestore authLookup first so updates/revocations propagate across computers, then RAM mirror
    if (!username) {
      res.status(400).json({ error: 'Username HR wajib diisi.' });
      return;
    }

    const lowerUser = username.toLowerCase();
    let matchedHr: {
      id: string;
      username: string;
      displayName: string;
      role: 'admin' | 'hr';
      passwordHash: string;
      active: boolean;
      ownerUid?: string;
    } | null = null;

    if (/^[a-z0-9._-]+$/.test(lowerUser)) {
      const fsAcc = await fetchFirestoreDocRest(`authLookup/${encodeURIComponent(lowerUser)}`);
      if (
        fsAcc &&
        fsAcc.role === 'hr' &&
        typeof fsAcc.passwordHash === 'string' &&
        fsAcc.passwordHash.startsWith('scrypt$')
      ) {
        matchedHr = {
          id: `hr_${lowerUser}`,
          username: typeof fsAcc.username === 'string' ? fsAcc.username : lowerUser,
          displayName: typeof fsAcc.displayName === 'string' ? fsAcc.displayName : username,
          role: 'hr',
          passwordHash: fsAcc.passwordHash,
          active: fsAcc.active === true,
          ownerUid: typeof fsAcc.ownerUid === 'string' ? fsAcc.ownerUid : undefined,
        };
      }
    }

    if (!matchedHr) {
      const localHr = hrAccountsStore.find(
        (a) => a.role === 'hr' && a.username.toLowerCase() === lowerUser
      );
      if (localHr) {
        matchedHr = localHr;
      }
    }

    if (!matchedHr || !matchedHr.active || !verifyScryptHash(password, matchedHr.passwordHash)) {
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
    res.json({
      token,
      user,
      portalSyncKey: PORTAL_SYNC_KEY,
      workspaceOwnerUid: matchedHr.ownerUid || 'workspace_mirror',
    });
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
  app.get('/api/public/terminal-data', async (_req, res) => {
    let rosterList = workspaceMirror.employees.map(toPublicRosterItem);
    if (rosterList.length === 0) {
      const fsRoster = await queryPublicFirestoreRest('publicRoster');
      if (fsRoster.length > 0) {
        workspaceMirror.employees = fsRoster;
        rosterList = fsRoster.map(toPublicRosterItem);
      }
    }

    let logsList = workspaceMirror.attendanceLogs;
    if (logsList.length === 0) {
      const fsAtt = await queryPublicFirestoreRest('publicAttendance');
      if (fsAtt.length > 0) {
        logsList = fsAtt.sort((a, b) =>
          String(b.clockInIso ?? '').localeCompare(String(a.clockInIso ?? ''))
        );
        workspaceMirror.attendanceLogs = logsList;
      }
    }

    res.json({
      employees: rosterList,
      attendanceLogs: logsList,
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
    const dateStr = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Asia/Jakarta',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
    const logId = `att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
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
      date: dateStr,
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
                'Lakukan OCR presisi tinggi pada Kartu ID Pemerintah San Andreas (SAN ANDREAS GOVERNMENT) atau kartu identitas pegawai. Langkah 1: Transkripsikan SEMUA baris teks yang terlihat pada gambar ke dalam field "rawText" dari atas ke bawah, termasuk label di kolom kiri dan nilai sejajar di kolom kanan (LAST NAME, FIRST NAME, DOB, SEX, POSITION, CITIZEN ID / NIP). Langkah 2: Pada kartu resmi San Andreas Government, baris paling bawah berisi label "CITIZEN ID" di tengah-kiri dan kode alfanumerik (contoh: ETVWV64O) sejajar di paling kanan — pastikan kode tersebut diekstrak utuh tanpa spasi dan tanpa mengubah huruf/angka ke field "nip" (juga mendukung format NIP seperti SA-GOV-101). Langkah 3: Gabungkan FIRST NAME + LAST NAME ke "fullName" dalam format Title Case (contoh: FIRST NAME "LUCIO KALYCA" + LAST NAME "FERNANDES" -> "Lucio Kalyca Fernandes"). Langkah 4: Ekstrak POSITION ke "rankTitle" (contoh: STAFF, INTERN, SENIOR STAFF). Jika divisi tidak tertera, biarkan "departmentName" kosong "".',
            },
          ],
        },
        config: {
          thinkingConfig: { thinkingLevel: ThinkingLevel.MEDIUM },
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              rawText: {
                type: Type.STRING,
                description:
                  'Transkripsi lengkap seluruh teks yang terlihat pada kartu ID baris demi baris termasuk baris CITIZEN ID / NIP.',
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
              dob: {
                type: Type.STRING,
                description: 'Tanggal lahir (DOB) pada kartu ID jika tertera.',
              },
              sex: {
                type: Type.STRING,
                description: 'Jenis kelamin (SEX) pada kartu ID jika tertera.',
              },
              rankTitle: {
                type: Type.STRING,
                description: 'POSITION atau jabatan/pangkat pada kartu ID (contoh: STAFF, INTERN).',
              },
              departmentName: {
                type: Type.STRING,
                description: 'Nama divisi atau kementerian jika tertera pada kartu ID, kosong jika tidak ada.',
              },
              nip: {
                type: Type.STRING,
                description:
                  'Kode CITIZEN ID (baris bawah di kanan) atau NIP pada kartu ID dalam huruf kapital tanpa spasi (contoh: ETVWV64O atau SA-GOV-101).',
              },
              confidence: {
                type: Type.STRING,
                description: 'Tingkat kejelasan pembacaan: tinggi, sedang, atau rendah.',
              },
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
      server: {
        middlewareMode: true,
        allowedHosts: true,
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
