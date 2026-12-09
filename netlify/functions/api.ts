import crypto from 'crypto';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import firebaseConfig from '../../firebase-applet-config.json';

interface NetlifyEvent {
  path: string;
  rawUrl?: string;
  httpMethod: string;
  headers: Record<string, string | undefined>;
  body: string | null;
  isBase64Encoded?: boolean;
}

interface SessionClaims {
  sub: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  exp: number;
}

const configAny = firebaseConfig as typeof firebaseConfig & { firestoreDatabaseId?: string };
const envProjectId = (
  process.env.VITE_FIREBASE_PROJECT_ID ||
  process.env.FIREBASE_PROJECT_ID ||
  ''
).trim();
const FB_PROJECT_ID = envProjectId || configAny.projectId || 'summer-grail-fw2pc';
const FB_API_KEY = (
  process.env.VITE_FIREBASE_API_KEY ||
  process.env.FIREBASE_API_KEY ||
  configAny.apiKey ||
  ''
).trim();
const FB_APP_ID = (
  process.env.VITE_FIREBASE_APP_ID ||
  process.env.FIREBASE_APP_ID ||
  configAny.appId ||
  ''
).trim();
const envDbId = (
  process.env.VITE_FIREBASE_DATABASE_ID ||
  process.env.FIREBASE_DATABASE_ID ||
  ''
).trim();
const FB_DATABASE_ID =
  envDbId ||
  (envProjectId
    ? '(default)'
    : configAny.firestoreDatabaseId ||
      (FB_PROJECT_ID === 'summer-grail-fw2pc'
        ? 'ai-studio-f0adb2c7-02dd-413a-9002-40cec4b27e81'
        : '(default)'));
const DETERMINISTIC_SEED = `${FB_PROJECT_ID}|${FB_APP_ID}|${FB_API_KEY}`;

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

function extractSessionFromHeaders(headers: Record<string, string | undefined>): SessionClaims | null {
  const authHeader = headers.authorization || headers.Authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  if (!token) return null;
  return verifySessionToken(token);
}

function decodeFirestoreValue(val: Record<string, unknown> | undefined): unknown {
  if (!val) return null;
  if ('stringValue' in val) return String(val.stringValue ?? '');
  if ('integerValue' in val) return Number(val.integerValue);
  if ('doubleValue' in val) return Number(val.doubleValue);
  if ('booleanValue' in val) return Boolean(val.booleanValue);
  if ('nullValue' in val) return null;
  if ('timestampValue' in val) return String(val.timestampValue ?? '');
  return null;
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
    const decoded: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(json.fields)) {
      decoded[k] = decodeFirestoreValue(v);
    }
    return decoded;
  } catch {
    return null;
  }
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

export const handler = async (event: NetlifyEvent) => {
  const method = (event.httpMethod || 'GET').toUpperCase();
  const normalizedPath = event.path
    .replace(/^\/\.netlify\/functions\/api/, '')
    .replace(/^\/api/, '');

  if (method === 'GET' && normalizedPath === '/health') {
    return jsonResponse(200, { ok: true, runtime: 'netlify' });
  }

  if (method === 'GET' && normalizedPath === '/auth/status') {
    const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
    const firestoreAdmin = await fetchFirestoreDocRest('authLookup/admin');
    const adminClaimed = Boolean(
      firestoreAdmin &&
        firestoreAdmin.active === true &&
        firestoreAdmin.role === 'admin' &&
        typeof firestoreAdmin.passwordHash === 'string' &&
        firestoreAdmin.passwordHash.startsWith('scrypt$')
    );
    return jsonResponse(200, {
      adminClaimed,
      hasEnvAdminPasscode,
      hrAccountCount: 0,
    });
  }

  if (method === 'GET' && normalizedPath === '/auth/session') {
    const session = extractSessionFromHeaders(event.headers);
    if (!session) {
      return jsonResponse(401, {
        error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.',
      });
    }
    let workspaceOwnerUid = 'workspace_mirror';
    const lookupKey = session.username.toLowerCase();
    if (/^[a-z0-9._-]+$/.test(lookupKey)) {
      const fsAcc = await fetchFirestoreDocRest(`authLookup/${encodeURIComponent(lookupKey)}`);
      if (session.role === 'hr' && fsAcc && fsAcc.active === false) {
        return jsonResponse(401, {
          error: 'Akun HR Anda telah dinonaktifkan oleh Administrator.',
        });
      }
      if (fsAcc && typeof fsAcc.ownerUid === 'string' && fsAcc.ownerUid) {
        workspaceOwnerUid = fsAcc.ownerUid;
      }
    }
    return jsonResponse(200, {
      user: {
        id: session.sub,
        username: session.username,
        displayName: session.displayName,
        role: session.role,
      },
      portalSyncKey: PORTAL_SYNC_KEY,
      workspaceOwnerUid,
    });
  }

  if (method === 'POST' && normalizedPath === '/auth/claim-admin') {
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    const firestoreAdmin = !envPasscode ? await fetchFirestoreDocRest('authLookup/admin') : null;
    if (
      envPasscode ||
      (firestoreAdmin &&
        firestoreAdmin.active === true &&
        typeof firestoreAdmin.passwordHash === 'string' &&
        firestoreAdmin.passwordHash.startsWith('scrypt$'))
    ) {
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
    });

    return jsonResponse(200, {
      token,
      user,
      adminAccountHash: adminHash,
      portalSyncKey: PORTAL_SYNC_KEY,
    });
  }

  if (method === 'POST' && normalizedPath === '/auth/login') {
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

    if (loginType === 'admin') {
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      let authenticated = false;
      let displayName = 'Administrator Utama';
      let workspaceOwnerUid = 'workspace_mirror';

      if (envPasscode) {
        authenticated = verifyEnvPasscode(password, envPasscode);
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
            if (typeof fsAdmin.displayName === 'string' && fsAdmin.displayName) {
              displayName = fsAdmin.displayName;
            }
            if (typeof fsAdmin.ownerUid === 'string' && fsAdmin.ownerUid) {
              workspaceOwnerUid = fsAdmin.ownerUid;
            }
          }
        }
      }

      if (!authenticated) {
        return jsonResponse(401, { error: 'Username atau password Admin tidak valid.' });
      }

      const user = {
        id: 'admin_primary',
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
      return jsonResponse(200, {
        token,
        user,
        portalSyncKey: PORTAL_SYNC_KEY,
        workspaceOwnerUid,
      });
    }

    if (!username) {
      return jsonResponse(400, { error: 'Username HR wajib diisi.' });
    }
    const lowerUser = username.toLowerCase();
    if (!/^[a-z0-9._-]+$/.test(lowerUser)) {
      return jsonResponse(401, { error: 'Username atau password HR tidak valid.' });
    }

    const fsAcc = await fetchFirestoreDocRest(`authLookup/${encodeURIComponent(lowerUser)}`);
    if (
      !fsAcc ||
      fsAcc.active !== true ||
      fsAcc.role !== 'hr' ||
      typeof fsAcc.passwordHash !== 'string' ||
      !verifyScryptHash(password, fsAcc.passwordHash)
    ) {
      return jsonResponse(401, {
        error: 'Username atau password HR tidak valid atau akun nonaktif.',
      });
    }

    const user = {
      id: `hr_${lowerUser}`,
      username: typeof fsAcc.username === 'string' ? fsAcc.username : lowerUser,
      displayName: typeof fsAcc.displayName === 'string' ? fsAcc.displayName : username,
      role: 'hr' as const,
    };
    const token = signSessionToken({
      sub: user.id,
      username: user.username,
      displayName: user.displayName,
      role: 'hr',
    });
    return jsonResponse(200, {
      token,
      user,
      portalSyncKey: PORTAL_SYNC_KEY,
      workspaceOwnerUid:
        typeof fsAcc.ownerUid === 'string' && fsAcc.ownerUid
          ? fsAcc.ownerUid
          : 'workspace_mirror',
    });
  }

  if (method === 'POST' && normalizedPath === '/auth/hash-password') {
    const session = extractSessionFromHeaders(event.headers);
    if (!session || session.role !== 'admin') {
      return jsonResponse(403, { error: 'Akses ditolak. Khusus Admin.' });
    }
    const body = parseJsonBody<{ password?: string }>(event);
    const password = typeof body?.password === 'string' ? body.password : '';
    if (password.length < 6 || password.length > 128) {
      return jsonResponse(400, {
        error: 'Password harus terdiri dari 6 sampai 128 karakter.',
      });
    }
    return jsonResponse(200, { passwordHash: hashPassword(password) });
  }

  if (method === 'POST' && normalizedPath === '/admin/change-password') {
    const session = extractSessionFromHeaders(event.headers);
    if (!session || session.role !== 'admin') {
      return jsonResponse(403, { error: 'Autentikasi Admin diperlukan.' });
    }
    const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
    if (envPasscode) {
      return jsonResponse(400, {
        error: 'Password Admin dikelola melalui ADMIN_PASSCODE di environment server.',
      });
    }
    const body = parseJsonBody<{ currentPassword?: string; newPassword?: string }>(event);
    const currentPassword = typeof body?.currentPassword === 'string' ? body.currentPassword : '';
    const newPassword = typeof body?.newPassword === 'string' ? body.newPassword : '';
    const fsAdmin = await fetchFirestoreDocRest('authLookup/admin');
    if (
      fsAdmin &&
      typeof fsAdmin.passwordHash === 'string' &&
      !verifyScryptHash(currentPassword, fsAdmin.passwordHash)
    ) {
      return jsonResponse(401, { error: 'Password Admin saat ini tidak sesuai.' });
    }
    if (newPassword.length < 8 || newPassword.length > 128) {
      return jsonResponse(400, { error: 'Password Admin baru minimal 8 karakter.' });
    }
    return jsonResponse(200, { ok: true, adminHash: hashPassword(newPassword) });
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
      if (!body?.imageBase64) {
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
              text: 'Transkripsikan seluruh teks kartu ID Pemerintah San Andreas ke "rawText", lalu ekstrak firstName, lastName, fullName (Title Case), dob, sex, rankTitle (POSITION), departmentName, nip (CITIZEN ID di kanan bawah, contoh ETVWV64O), dan confidence.',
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
      return jsonResponse(200, parsed);
    } catch (err) {
      return jsonResponse(500, {
        error: err instanceof Error ? err.message : 'OCR gagal.',
      });
    }
  }

  return jsonResponse(404, { error: 'Endpoint API tidak ditemukan.' });
};
