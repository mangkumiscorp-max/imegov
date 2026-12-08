import { doc, getDoc } from 'firebase/firestore';
import { scrypt } from 'scrypt-js';
import firebaseConfig from '../../firebase-applet-config.json';
import { db } from '../firebase';
import { AuthSessionUser } from '../types/hr';

const SESSION_DURATION_MS = 30 * 24 * 60 * 60 * 1000;

export function makeUniqueId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
}

async function hmacSha256Hex(keyText: string, message: string): Promise<string> {
  const enc = new TextEncoder();
  const key = await crypto.subtle.importKey(
    'raw',
    enc.encode(keyText),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign']
  );
  const sig = await crypto.subtle.sign('HMAC', key, enc.encode(message));
  return Array.from(new Uint8Array(sig))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function getDeterministicPortalSyncKey(): Promise<string> {
  const seed = `${firebaseConfig.projectId || 'summer-grail-fw2pc'}|${firebaseConfig.appId || ''}|${firebaseConfig.apiKey || ''}`;
  const hex = await hmacSha256Hex('sa-hr-portal-sync-key-v1', seed);
  return hex.slice(0, 48);
}

function hexToBytes(hex: string): Uint8Array {
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function hashPasswordScryptClient(rawPassword: string): Promise<string> {
  const enc = new TextEncoder();
  const saltBytes = crypto.getRandomValues(new Uint8Array(16));
  const saltHex = bytesToHex(saltBytes);
  // Compatible with Node's crypto.scryptSync(rawPassword, saltHex, 64) defaults: N=16384, r=8, p=1
  const derived = await scrypt(enc.encode(rawPassword), enc.encode(saltHex), 16384, 8, 1, 64);
  return `scrypt$${saltHex}$${bytesToHex(derived)}`;
}

export async function verifyScryptHashClient(
  rawPassword: string,
  storedHash: string
): Promise<boolean> {
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, saltHex, expectedHex] = parts;
  if (!saltHex || !expectedHex) return false;
  try {
    const enc = new TextEncoder();
    const derived = await scrypt(enc.encode(rawPassword), enc.encode(saltHex), 16384, 8, 1, 64);
    const expected = hexToBytes(expectedHex);
    if (derived.length !== expected.length) return false;
    let diff = 0;
    for (let i = 0; i < derived.length; i++) {
      diff |= derived[i] ^ expected[i];
    }
    return diff === 0;
  } catch {
    return false;
  }
}

export function createLocalClientToken(user: AuthSessionUser): string {
  const payload = {
    sub: user.id,
    username: user.username,
    displayName: user.displayName,
    role: user.role,
    exp: Date.now() + SESSION_DURATION_MS,
    localClient: true,
  };
  const json = JSON.stringify(payload);
  const encoded = btoa(unescape(encodeURIComponent(json)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
  return `${encoded}.localclient`;
}

export function decodeLocalClientToken(token: string): AuthSessionUser | null {
  if (!token.endsWith('.localclient')) return null;
  const payloadB64 = token.slice(0, -'.localclient'.length);
  try {
    const padded = payloadB64.replace(/-/g, '+').replace(/_/g, '/');
    const json = decodeURIComponent(escape(atob(padded)));
    const parsed = JSON.parse(json) as {
      sub?: string;
      username?: string;
      displayName?: string;
      role?: 'admin' | 'hr';
      exp?: number;
    };
    if (!parsed.exp || Date.now() > parsed.exp) return null;
    if (parsed.role !== 'admin' && parsed.role !== 'hr') return null;
    if (!parsed.username || !parsed.sub) return null;
    return {
      id: parsed.sub,
      username: parsed.username,
      displayName: parsed.displayName || parsed.username,
      role: parsed.role,
    };
  } catch {
    return null;
  }
}

export async function safeFetchJson<T>(
  input: RequestInfo | URL,
  init?: RequestInit
): Promise<{ ok: boolean; status: number; json: T | null; apiUnavailable: boolean }> {
  try {
    const res = await fetch(input, init);
    const contentType = (res.headers.get('content-type') || '').toLowerCase();
    if (!contentType.includes('application/json')) {
      return { ok: false, status: res.status, json: null, apiUnavailable: true };
    }
    const json = (await res.json()) as T;
    return { ok: res.ok, status: res.status, json, apiUnavailable: false };
  } catch {
    return { ok: false, status: 0, json: null, apiUnavailable: true };
  }
}

export interface AuthLookupDoc {
  username: string;
  displayName: string;
  role: 'admin' | 'hr';
  passwordHash: string;
  active: boolean;
  ownerUid?: string;
}

export async function fetchAuthLookupFromFirestore(
  usernameKey: string
): Promise<AuthLookupDoc | null> {
  const clean = usernameKey.trim().toLowerCase();
  if (!/^[a-z0-9._-]{2,64}$/.test(clean)) return null;
  try {
    const snap = await getDoc(doc(db, 'authLookup', clean));
    if (!snap.exists()) return null;
    return snap.data() as AuthLookupDoc;
  } catch {
    return null;
  }
}
