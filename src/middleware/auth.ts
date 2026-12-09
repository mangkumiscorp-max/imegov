import crypto from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import firebaseConfig from '../../firebase-applet-config.json';
import { getSessionEpoch } from '../db/repository.ts';
import { getOrCreateUser } from '../db/users.ts';
import { adminAuth } from '../lib/firebase-admin.ts';

const DETERMINISTIC_SEED = `${firebaseConfig.projectId || 'summer-grail-fw2pc'}|${firebaseConfig.appId || ''}|${firebaseConfig.apiKey || ''}`;

const SESSION_SECRET =
  process.env.SESSION_SECRET ||
  crypto
    .createHmac('sha256', 'sa-hr-portal-session-secret-v1')
    .update(DETERMINISTIC_SEED)
    .digest('hex');

export interface SessionClaims {
  sub: string;
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  ver: string;
  exp: number;
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  session?: SessionClaims;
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
    if (decoded.role !== 'admin' && decoded.role !== 'hr') return null;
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

export async function verifyOptionalFirebaseUser(req: AuthRequest): Promise<DecodedIdToken | null> {
  const rawFirebaseHeader = req.headers['x-firebase-token'];
  const fbToken =
    typeof rawFirebaseHeader === 'string' && rawFirebaseHeader.trim()
      ? rawFirebaseHeader.trim()
      : null;
  if (!fbToken) return null;
  try {
    const decoded = await adminAuth.verifyIdToken(fbToken);
    req.user = decoded;
    await getOrCreateUser(decoded.uid, decoded.email || 'admin@sanandreas.gov', 'admin').catch(
      () => {}
    );
    return decoded;
  } catch {
    return null;
  }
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

  let currentEpoch: string;
  try {
    currentEpoch = await getSessionEpoch();
  } catch {
    res.status(500).json({ error: 'Gagal memvalidasi sesi server.' });
    return;
  }

  const portalSession = verifySessionToken(token, currentEpoch);
  if (portalSession) {
    req.session = portalSession;
    await verifyOptionalFirebaseUser(req);
    next();
    return;
  }

  try {
    const decodedToken = await adminAuth.verifyIdToken(token);
    req.user = decodedToken;
    await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || 'admin@sanandreas.gov',
      'admin'
    );
    req.session = {
      sub: decodedToken.uid,
      username: decodedToken.email || 'admin',
      displayName: decodedToken.name || decodedToken.email || 'Administrator',
      role: 'admin',
      ver: currentEpoch,
      exp: Date.now() + 60 * 60 * 1000,
    };
    next();
  } catch (error) {
    console.error('Error verifying authentication token:', error);
    res.status(401).json({ error: 'Sesi telah direset atau berakhir. Silakan login kembali.' });
  }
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
