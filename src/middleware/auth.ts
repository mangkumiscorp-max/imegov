import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { getSessionEpoch } from '../services/googleSheetBackend.ts';

const SESSION_SECRET =
  process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');

export interface SessionClaims {
  sub: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr' | 'approver';
  approverTitle?: string;
  ver: string;
  exp: number;
}

export interface AuthRequest extends Request {
  session?: SessionClaims;
  sheetScriptUrlHeader?: string;
}

export function extractSheetScriptUrlHeader(
  headers: Record<string, string | string[] | undefined>
): string | undefined {
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === 'x-sheet-script-url') {
      return Array.isArray(v) ? v[0] : v;
    }
  }
  return undefined;
}

export function signSessionToken(claims: Omit<SessionClaims, 'exp'>): string {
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

export function verifySessionToken(token: string, expectedEpoch?: string): SessionClaims | null {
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
    if (decoded.role !== 'admin' && decoded.role !== 'hr' && decoded.role !== 'approver') {
      return null;
    }
    if (expectedEpoch && (!decoded.ver || decoded.ver !== expectedEpoch)) {
      return null;
    }
    return decoded;
  } catch {
    return null;
  }
}

export function extractBearerToken(req: Request): string | null {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) return null;
  const token = authHeader.slice(7).trim();
  return token || null;
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({ error: 'Autentikasi diperlukan. Silakan login terlebih dahulu.' });
    return;
  }

  const headerUrl = extractSheetScriptUrlHeader(req.headers);
  req.sheetScriptUrlHeader = headerUrl;

  let currentEpoch: string;
  try {
    currentEpoch = await getSessionEpoch(headerUrl);
  } catch {
    res.status(500).json({ error: 'Gagal memvalidasi sesi server.' });
    return;
  }

  const portalSession = verifySessionToken(token, currentEpoch);
  if (!portalSession) {
    res.status(401).json({ error: 'Sesi telah direset atau berakhir. Silakan login kembali.' });
    return;
  }

  req.session = portalSession;
  next();
};

export const requireHrOrAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    if (!req.session || (req.session.role !== 'admin' && req.session.role !== 'hr')) {
      res.status(403).json({
        error: 'Akses ditolak. Akun Approver hanya memiliki akses persetujuan Izin & Dinas Luar.',
      });
      return;
    }
    next();
  });
};

export const requireAdmin = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  await requireAuth(req, res, () => {
    if (!req.session || req.session.role !== 'admin') {
      res.status(403).json({
        error: 'Akses ditolak. Hanya Admin yang dapat mengakses database dan kredensial.',
      });
      return;
    }
    next();
  });
};
