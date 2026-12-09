import { AuthSessionUser } from '../types/hr';

export function makeUniqueId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 10)
      : Math.random().toString(36).slice(2, 10);
  return `${prefix}_${Date.now()}_${rand}`;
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

export type LocalUnused = AuthSessionUser;
