import crypto from 'node:crypto';

const STATE_TTL_MS = 10 * 60 * 1000; // 10 minutes
const MAX_PENDING_STATES = 1000;
const SESSION_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
const MAX_SESSIONS = 5000;

export interface DiscordUserProfile {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
}

interface PendingStateEntry {
  nonceHash: string;
  expiresAt: number;
}

interface DiscordSessionEntry {
  accessToken: string;
  user: DiscordUserProfile;
  expiresAt: number;
}

const globalStore = globalThis as typeof globalThis & {
  __discordOAuthPendingStates?: Map<string, PendingStateEntry>;
  __discordOAuthSessions?: Map<string, DiscordSessionEntry>;
};

const pendingStates = (globalStore.__discordOAuthPendingStates ??= new Map());
const sessions = (globalStore.__discordOAuthSessions ??= new Map());

export const STATE_COOKIE_NAME = 'oauth_state_nonce';
export const SESSION_COOKIE_NAME = 'oauth_session';

export const DISCORD_AUTHORIZE_URL = 'https://discord.com/oauth2/authorize';
export const DISCORD_TOKEN_URL = 'https://discord.com/api/oauth2/token';
export const DISCORD_USER_ME_URL = 'https://discord.com/api/users/@me';
export const DISCORD_OAUTH_SCOPE = 'identify';

const ALLOWED_DISCORD_WEBHOOK_HOSTS = new Set([
  'discord.com',
  'discordapp.com',
  'ptb.discord.com',
  'canary.discord.com',
]);

const INDONESIAN_MONTHS = [
  'Januari',
  'Februari',
  'Maret',
  'April',
  'Mei',
  'Juni',
  'Juli',
  'Agustus',
  'September',
  'Oktober',
  'November',
  'Desember',
];

export function getAppUrl(): string {
  const raw = process.env['APP_URL'] || 'http://localhost:3000';
  return raw.replace(/\/+$/, '');
}

export function getExpectedOrigin(): string {
  return new URL(getAppUrl()).origin;
}

export function isAllowedRequestOrigin(originHeader: string | undefined): boolean {
  if (!originHeader) return false;
  try {
    return originHeader === getExpectedOrigin();
  } catch {
    return false;
  }
}

export function getRedirectUri(callbackPath = '/auth/callback'): string {
  return `${getAppUrl()}${callbackPath}`;
}

function sha256Hex(value: string): string {
  return crypto.createHash('sha256').update(value, 'utf8').digest('hex');
}

export function createOAuthState(): { state: string; nonce: string } {
  const now = Date.now();
  for (const [key, entry] of pendingStates.entries()) {
    if (entry.expiresAt <= now) pendingStates.delete(key);
  }
  while (pendingStates.size >= MAX_PENDING_STATES) {
    const oldestKey = pendingStates.keys().next().value;
    if (!oldestKey) break;
    pendingStates.delete(oldestKey);
  }
  const state = crypto.randomBytes(32).toString('hex');
  const nonce = crypto.randomBytes(32).toString('hex');
  pendingStates.set(state, {
    nonceHash: sha256Hex(nonce),
    expiresAt: now + STATE_TTL_MS,
  });
  return { state, nonce };
}

export function consumeOAuthState(
  incomingState: string | undefined,
  cookieNonce: string | undefined
): boolean {
  if (!incomingState || !cookieNonce) return false;
  const entry = pendingStates.get(incomingState);
  if (!entry) return false;
  pendingStates.delete(incomingState); // Single-use
  if (entry.expiresAt <= Date.now()) return false;

  const expectedBuf = Buffer.from(entry.nonceHash, 'utf8');
  const actualBuf = Buffer.from(sha256Hex(cookieNonce), 'utf8');
  return (
    expectedBuf.length === actualBuf.length &&
    crypto.timingSafeEqual(expectedBuf, actualBuf)
  );
}

export function saveDiscordSession(
  sessionId: string,
  accessToken: string,
  user: DiscordUserProfile
): void {
  const now = Date.now();
  for (const [key, entry] of sessions.entries()) {
    if (entry.expiresAt <= now) sessions.delete(key);
  }
  while (sessions.size >= MAX_SESSIONS) {
    const oldestKey = sessions.keys().next().value;
    if (!oldestKey) break;
    sessions.delete(oldestKey);
  }
  sessions.set(sessionId, {
    accessToken,
    user,
    expiresAt: now + SESSION_TTL_MS,
  });
}

export function getDiscordSession(
  sessionId: string | undefined
): DiscordSessionEntry | null {
  if (!sessionId) return null;
  const entry = sessions.get(sessionId);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    sessions.delete(sessionId);
    return null;
  }
  return entry;
}

export function deleteDiscordSession(sessionId: string | undefined): void {
  if (sessionId) sessions.delete(sessionId);
}

export function buildDiscordAvatarUrl(
  userId: string,
  avatarHash: string | null | undefined,
  discriminator?: string | null
): string {
  if (avatarHash && /^[a-zA-Z0-9_]+$/.test(avatarHash)) {
    const ext = avatarHash.startsWith('a_') ? 'gif' : 'png';
    return `https://cdn.discordapp.com/avatars/${encodeURIComponent(userId)}/${encodeURIComponent(avatarHash)}.${ext}?size=128`;
  }
  const discNum = Number(discriminator || '0');
  const idx = Number.isFinite(discNum) && discNum > 0 ? discNum % 5 : 0;
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

export function validateDiscordWebhookUrl(rawUrl: string | undefined): string | null {
  const trimmed = (rawUrl || '').trim();
  if (!trimmed) return null;
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }
  if (parsed.protocol !== 'https:') return null;
  if (!ALLOWED_DISCORD_WEBHOOK_HOSTS.has(parsed.hostname.toLowerCase())) {
    return null;
  }
  if (!/^\/api\/webhooks\/\d+\/[A-Za-z0-9._-]+$/.test(parsed.pathname)) {
    return null;
  }
  return parsed.toString();
}

export function sanitizeCodeBlockText(raw: string, maxLength = 500): string {
  return String(raw || '')
    .replace(/```/g, "'''")
    .replace(/\r?\n/g, ' ')
    .trim()
    .slice(0, maxLength);
}

export function formatIndonesianDateYmd(ymd: string): string {
  const match = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) return ymd.trim();
  const year = Number(match[1]);
  const monthIdx = Number(match[2]) - 1;
  const day = Number(match[3]);
  const monthName = INDONESIAN_MONTHS[monthIdx];
  if (!monthName || day < 1 || day > 31) return ymd.trim();
  return `${day} ${monthName} ${year}`;
}

export function formatIndonesianDateRange(startYmd: string, endYmd?: string): string {
  const start = startYmd.trim();
  const end = (endYmd || '').trim();
  if (!end || end === start) {
    return formatIndonesianDateYmd(start);
  }
  const sMatch = start.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const eMatch = end.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!sMatch || !eMatch) {
    return `${formatIndonesianDateYmd(start)} - ${formatIndonesianDateYmd(end)}`;
  }
  const sYear = Number(sMatch[1]);
  const sMonth = Number(sMatch[2]) - 1;
  const sDay = Number(sMatch[3]);
  const eYear = Number(eMatch[1]);
  const eMonth = Number(eMatch[2]) - 1;
  const eDay = Number(eMatch[3]);

  if (sYear === eYear && sMonth === eMonth) {
    return `${sDay} - ${eDay} ${INDONESIAN_MONTHS[sMonth]} ${sYear}`;
  }
  if (sYear === eYear) {
    return `${sDay} ${INDONESIAN_MONTHS[sMonth]} - ${eDay} ${INDONESIAN_MONTHS[eMonth]} ${sYear}`;
  }
  return `${sDay} ${INDONESIAN_MONTHS[sMonth]} ${sYear} - ${eDay} ${INDONESIAN_MONTHS[eMonth]} ${eYear}`;
}

export interface DiscordLeaveFormPayload {
  type: 'izin' | 'dinas_luar';
  employeeName: string;
  jobTitle: string;
  startDate: string;
  endDate?: string;
  reasonIc: string;
  reasonOoc?: string;
  location?: string;
  notes?: string;
}

export function isValidDiscordSnowflake(value: string | null | undefined): value is string {
  return Boolean(value && /^\d{15,22}$/.test(value.trim()));
}

export interface DiscordDecisionMeta {
  decision: 'approved' | 'rejected';
  decisionBy: string;
  decisionNote?: string | null;
}

export const DINAS_LUAR_APPROVER_ROLE_LABELS = [
  '@Head of Ministry (Gov)',
  '@Head of Oversight (Gov)',
  '@Secretary (Gov)',
] as const;

export function formatDiscordMessageCodeBlock(
  form: DiscordLeaveFormPayload,
  decisionMeta?: DiscordDecisionMeta
): string {
  const nama = sanitizeCodeBlockText(form.employeeName, 200);
  const jabatan = sanitizeCodeBlockText(form.jobTitle, 140);
  const tanggal = sanitizeCodeBlockText(
    formatIndonesianDateRange(form.startDate, form.endDate),
    80
  );

  const lines =
    form.type === 'izin'
      ? [
          `Nama       : ${nama}`,
          `Jabatan    : ${jabatan}`,
          `Tanggal    : ${tanggal}`,
          `Alasan IC  : ${sanitizeCodeBlockText(form.reasonIc, 400)}`,
          `Alasan OOC : ${sanitizeCodeBlockText(form.reasonOoc || '-', 400) || '-'}`,
        ]
      : [
          `Nama             : ${nama}`,
          `Tujuan Lokasi    : ${sanitizeCodeBlockText(form.location || '-', 200) || '-'}`,
          `Tujuan kunjungan : ${sanitizeCodeBlockText(form.reasonIc, 400)}`,
        ];

  if (decisionMeta) {
    const label =
      decisionMeta.decision === 'approved'
        ? `✅ DISETUJUI (${sanitizeCodeBlockText(decisionMeta.decisionBy, 60)})`
        : `❌ DITOLAK (${sanitizeCodeBlockText(decisionMeta.decisionBy, 60)})`;
    lines.push(
      form.type === 'izin' ? `Status     : ${label}` : `Status           : ${label}`
    );
    if (decisionMeta.decisionNote && decisionMeta.decisionNote.trim()) {
      lines.push(
        form.type === 'izin'
          ? `Catatan HR : ${sanitizeCodeBlockText(decisionMeta.decisionNote, 200)}`
          : `Catatan          : ${sanitizeCodeBlockText(decisionMeta.decisionNote, 200)}`
      );
    }
  }

  return ['```', ...lines, '```'].join('\n');
}

export function buildDiscordWebhookBody(
  form: DiscordLeaveFormPayload,
  user: DiscordUserProfile,
  options?: {
    mentionSuffix?: string;
    allowedRoleIds?: string[];
  }
) {
  const rawSenderName =
    (form.employeeName || '').split(',')[0]?.trim() ||
    user.globalName ||
    user.username;
  const displayName = sanitizeCodeBlockText(rawSenderName, 72);
  const webhookUsername = `GOV - ${displayName}`.slice(0, 80);
  const codeBlock = formatDiscordMessageCodeBlock(form);
  const content =
    options?.mentionSuffix && options.mentionSuffix.trim()
      ? `${codeBlock}\n${options.mentionSuffix.trim()}`
      : codeBlock;
  const safeRoles = (options?.allowedRoleIds || []).filter((id) =>
    isValidDiscordSnowflake(id)
  );
  return {
    username: webhookUsername,
    avatar_url: user.avatarUrl || undefined,
    content,
    allowed_mentions:
      safeRoles.length > 0
        ? {
            parse: [] as string[],
            roles: safeRoles,
          }
        : {
            parse: [] as string[],
          },
  };
}

export const DISCORD_BOT_REQUIRED_PERMISSIONS = '66624'; // VIEW_CHANNEL (1024) + READ_MESSAGE_HISTORY (65536) + ADD_REACTIONS (64)
const DISCORD_BOT_USER_AGENT = 'DiscordBot (https://discord.com, 1.0)';

export function buildDiscordBotInviteUrl(botClientId: string | undefined): string | null {
  const id = (botClientId || '').trim();
  if (!isValidDiscordSnowflake(id)) return null;
  return `https://discord.com/oauth2/authorize?client_id=${encodeURIComponent(id)}&scope=bot&permissions=${DISCORD_BOT_REQUIRED_PERMISSIONS}`;
}

export interface DiscordBotInfo {
  id: string;
  username: string;
}

const botInfoCache = ((
  globalThis as typeof globalThis & {
    __discordBotInfoCache?: Map<string, { info: DiscordBotInfo; expiresAt: number }>;
  }
).__discordBotInfoCache ??= new Map());

export async function getDiscordBotInfo(botToken: string): Promise<DiscordBotInfo | null> {
  const token = botToken.trim();
  if (!token) return null;
  const key = sha256Hex(token).slice(0, 16);
  const cached = botInfoCache.get(key);
  if (cached && cached.expiresAt > Date.now()) {
    return cached.info;
  }
  try {
    const resp = await fetch('https://discord.com/api/v10/users/@me', {
      method: 'GET',
      headers: {
        Authorization: `Bot ${token}`,
        'User-Agent': DISCORD_BOT_USER_AGENT,
      },
    });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => ({}))) as {
      id?: string;
      username?: string;
      global_name?: string | null;
    };
    if (!isValidDiscordSnowflake(data.id)) return null;
    const info: DiscordBotInfo = {
      id: data.id,
      username: data.global_name || data.username || 'Bot Discord',
    };
    botInfoCache.set(key, {
      info,
      expiresAt: Date.now() + 10 * 60 * 1000,
    });
    return info;
  } catch {
    return null;
  }
}

export function formatDiscordBotApiError(
  actionLabel: string,
  status: number,
  rawDetail: string
): string {
  let code: number | undefined;
  let message = '';
  try {
    const parsed = JSON.parse(rawDetail) as { code?: number; message?: string };
    if (typeof parsed.code === 'number') code = parsed.code;
    if (typeof parsed.message === 'string') message = parsed.message;
  } catch {
    message = rawDetail.slice(0, 120);
  }

  if (status === 401) {
    return `${actionLabel} (HTTP 401): DISCORD_BOT_TOKEN tidak valid atau sudah di-reset. Salin ulang Token dari Discord Developer Portal → Bot → Reset Token, lalu perbarui di Settings > Secrets.`;
  }
  if (code === 50001) {
    return `${actionLabel} (Missing Access / 50001): Bot belum masuk ke server Discord atau belum diberi izin Lihat Channel (View Channel), Baca Riwayat Pesan (Read Message History), dan Tambah Reaksi (Add Reactions) pada channel tersebut.`;
  }
  if (code === 50013) {
    return `${actionLabel} (Missing Permissions / 50013): Izin role Bot di channel ini belum lengkap. Aktifkan View Channel, Read Message History, dan Add Reactions pada pengaturan izin channel.`;
  }
  if (code === 10008) {
    return `${actionLabel} (Unknown Message / 10008): Pesan tersebut sudah dihapus di Discord.`;
  }
  if (code === 10003) {
    return `${actionLabel} (Unknown Channel / 10003): Channel Discord tidak ditemukan atau sudah dihapus.`;
  }
  const suffix = message ? `${message}${code ? ` (code ${code})` : ''}` : rawDetail.slice(0, 120);
  return `${actionLabel} (HTTP ${status}): ${suffix}`;
}

function sleepMs(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchDiscordWithRateLimitRetry(
  url: string,
  init: RequestInit,
  maxRetries = 2
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const resp = await fetch(url, init);
    if (resp.status !== 429 || attempt >= maxRetries) {
      return resp;
    }
    const body = (await resp.clone().json().catch(() => ({}))) as {
      retry_after?: number;
    };
    const retryAfterSec =
      typeof body.retry_after === 'number' && Number.isFinite(body.retry_after)
        ? body.retry_after
        : 0.4;
    const waitMs = Math.min(5000, Math.max(250, Math.ceil(retryAfterSec * 1000) + 150));
    await sleepMs(waitMs);
    attempt += 1;
  }
}

export async function applyDiscordDecisionReaction(params: {
  channelId: string;
  messageId: string;
  decision: 'approved' | 'rejected';
  previousStatus?: 'pending' | 'approved' | 'rejected';
  botToken: string;
}): Promise<{ ok: boolean; error?: string }> {
  if (!isValidDiscordSnowflake(params.channelId) || !isValidDiscordSnowflake(params.messageId)) {
    return { ok: false, error: 'ID channel/pesan Discord tidak valid.' };
  }
  const token = params.botToken.trim();
  if (!token) {
    return { ok: false, error: 'DISCORD_BOT_TOKEN belum dikonfigurasi.' };
  }

  const targetEmoji = params.decision === 'approved' ? '✅' : '❌';
  const oppositeDecision = params.decision === 'approved' ? 'rejected' : 'approved';
  const oppositeEmoji = params.decision === 'approved' ? '❌' : '✅';
  const baseUrl = `https://discord.com/api/v10/channels/${encodeURIComponent(params.channelId)}/messages/${encodeURIComponent(params.messageId)}/reactions`;
  const headers = {
    Authorization: `Bot ${token}`,
    'User-Agent': DISCORD_BOT_USER_AGENT,
  };

  try {
    // Only remove opposite reaction when flipping an already-decided status.
    // Skipping unnecessary DELETE avoids hitting Discord's 1-req/0.3s reaction rate limit!
    if (params.previousStatus === oppositeDecision) {
      await fetchDiscordWithRateLimitRetry(
        `${baseUrl}/${encodeURIComponent(oppositeEmoji)}/@me`,
        {
          method: 'DELETE',
          headers,
        },
        1
      ).catch(() => {});
      await sleepMs(350);
    }

    const addResp = await fetchDiscordWithRateLimitRetry(
      `${baseUrl}/${encodeURIComponent(targetEmoji)}/@me`,
      {
        method: 'PUT',
        headers,
      },
      2
    );

    if (!addResp.ok) {
      const detail = await addResp.text().catch(() => '');
      return {
        ok: false,
        error: formatDiscordBotApiError(
          `Bot gagal memberi reaksi ${targetEmoji}`,
          addResp.status,
          detail
        ),
      };
    }

    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi API reaksi Discord.',
    };
  }
}

const webhookMetaCache = ((
  globalThis as typeof globalThis & {
    __discordWebhookMetaCache?: Map<
      string,
      { channelId: string; guildId: string | null; expiresAt: number }
    >;
  }
).__discordWebhookMetaCache ??= new Map());

const guildRolesCache = ((
  globalThis as typeof globalThis & {
    __discordGuildRolesCache?: Map<
      string,
      { roles: { id: string; name: string }[]; expiresAt: number }
    >;
  }
).__discordGuildRolesCache ??= new Map());

export async function getWebhookMetadata(
  rawWebhookUrl: string | undefined
): Promise<{ channelId: string; guildId: string | null } | null> {
  const safeWebhook = validateDiscordWebhookUrl(rawWebhookUrl);
  if (!safeWebhook) return null;

  const cached = webhookMetaCache.get(safeWebhook);
  if (cached && cached.expiresAt > Date.now()) {
    return { channelId: cached.channelId, guildId: cached.guildId };
  }

  try {
    const resp = await fetch(safeWebhook, { method: 'GET' });
    if (!resp.ok) return null;
    const data = (await resp.json().catch(() => ({}))) as {
      channel_id?: string;
      guild_id?: string;
    };
    if (isValidDiscordSnowflake(data.channel_id)) {
      const guildId = isValidDiscordSnowflake(data.guild_id) ? data.guild_id : null;
      webhookMetaCache.set(safeWebhook, {
        channelId: data.channel_id,
        guildId,
        expiresAt: Date.now() + 10 * 60 * 1000,
      });
      return { channelId: data.channel_id, guildId };
    }
    return null;
  } catch {
    return null;
  }
}

export async function getWebhookChannelId(
  rawWebhookUrl: string | undefined
): Promise<string | null> {
  const meta = await getWebhookMetadata(rawWebhookUrl);
  return meta?.channelId ?? null;
}

function findMatchingGuildRoleId(
  roles: { id: string; name: string }[],
  target: 'head_of_ministry' | 'head_of_oversight' | 'secretary'
): string | null {
  const normalized = roles.map((r) => ({
    id: r.id,
    name: r.name.trim().toLowerCase(),
  }));

  if (target === 'head_of_ministry') {
    return (
      normalized.find((r) => r.name === 'head of ministry (gov)')?.id ??
      normalized.find((r) => r.name === 'head of ministry')?.id ??
      normalized.find((r) => r.name.includes('head of ministry'))?.id ??
      null
    );
  }
  if (target === 'head_of_oversight') {
    return (
      normalized.find((r) => r.name === 'head of oversight (gov)')?.id ??
      normalized.find((r) => r.name === 'head of oversight')?.id ??
      normalized.find((r) => r.name.includes('head of oversight'))?.id ??
      null
    );
  }
  // Secretary (Gov)
  return (
    normalized.find((r) => r.name === 'secretary (gov)')?.id ??
    normalized.find((r) => r.name === 'secretary')?.id ??
    normalized.find(
      (r) =>
        r.name.includes('secretary') &&
        !r.name.includes('deputy') &&
        !r.name.includes('executive')
    )?.id ??
    normalized.find((r) => r.name.includes('secretary'))?.id ??
    null
  );
}

export async function resolveDinasLuarApproverMentionLine(params: {
  webhookUrl: string;
  botToken?: string;
}): Promise<{ mentionSuffix: string; allowedRoleIds: string[] }> {
  const envRoleIds: Record<
    'head_of_ministry' | 'head_of_oversight' | 'secretary',
    string | null
  > = {
    head_of_ministry: isValidDiscordSnowflake(process.env['DISCORD_ROLE_HEAD_OF_MINISTRY'])
      ? process.env['DISCORD_ROLE_HEAD_OF_MINISTRY']!.trim()
      : null,
    head_of_oversight: isValidDiscordSnowflake(process.env['DISCORD_ROLE_HEAD_OF_OVERSIGHT'])
      ? process.env['DISCORD_ROLE_HEAD_OF_OVERSIGHT']!.trim()
      : null,
    secretary: isValidDiscordSnowflake(process.env['DISCORD_ROLE_SECRETARY'])
      ? process.env['DISCORD_ROLE_SECRETARY']!.trim()
      : null,
  };

  const needsLookup =
    !envRoleIds.head_of_ministry ||
    !envRoleIds.head_of_oversight ||
    !envRoleIds.secretary;

  if (needsLookup && params.botToken?.trim()) {
    const meta = await getWebhookMetadata(params.webhookUrl);
    if (meta?.guildId) {
      let roles: { id: string; name: string }[] = [];
      const cached = guildRolesCache.get(meta.guildId);
      if (cached && cached.expiresAt > Date.now()) {
        roles = cached.roles;
      } else {
        try {
          const resp = await fetchDiscordWithRateLimitRetry(
            `https://discord.com/api/v10/guilds/${encodeURIComponent(meta.guildId)}/roles`,
            {
              method: 'GET',
              headers: {
                Authorization: `Bot ${params.botToken.trim()}`,
                'User-Agent': DISCORD_BOT_USER_AGENT,
              },
            },
            1
          );
          if (resp.ok) {
            const raw = (await resp.json().catch(() => [])) as {
              id?: string;
              name?: string;
            }[];
            if (Array.isArray(raw)) {
              roles = raw
                .filter((r): r is { id: string; name: string } =>
                  Boolean(isValidDiscordSnowflake(r.id) && typeof r.name === 'string')
                )
                .map((r) => ({ id: r.id, name: r.name }));
              guildRolesCache.set(meta.guildId, {
                roles,
                expiresAt: Date.now() + 10 * 60 * 1000,
              });
            }
          }
        } catch {
          // Non-fatal fallback to plain labels
        }
      }

      if (roles.length > 0) {
        if (!envRoleIds.head_of_ministry) {
          envRoleIds.head_of_ministry = findMatchingGuildRoleId(roles, 'head_of_ministry');
        }
        if (!envRoleIds.head_of_oversight) {
          envRoleIds.head_of_oversight = findMatchingGuildRoleId(roles, 'head_of_oversight');
        }
        if (!envRoleIds.secretary) {
          envRoleIds.secretary = findMatchingGuildRoleId(roles, 'secretary');
        }
      }
    }
  }

  const parts: string[] = [];
  const allowedRoleIds: string[] = [];
  const entries: [string | null, string][] = [
    [envRoleIds.head_of_ministry, DINAS_LUAR_APPROVER_ROLE_LABELS[0]],
    [envRoleIds.head_of_oversight, DINAS_LUAR_APPROVER_ROLE_LABELS[1]],
    [envRoleIds.secretary, DINAS_LUAR_APPROVER_ROLE_LABELS[2]],
  ];

  for (const [roleId, fallbackLabel] of entries) {
    if (roleId && isValidDiscordSnowflake(roleId)) {
      parts.push(`<@&${roleId}>`);
      if (!allowedRoleIds.includes(roleId)) allowedRoleIds.push(roleId);
    } else {
      parts.push(fallbackLabel);
    }
  }

  return {
    mentionSuffix: parts.join(' '),
    allowedRoleIds,
  };
}

export interface SyncedDiscordChannelMessage {
  messageId: string;
  channelId: string;
  type: 'izin' | 'dinas_luar';
  employeeName: string;
  jobTitle: string;
  dateLabel: string;
  reasonIc: string;
  reasonOoc?: string;
  location?: string;
  notes?: string;
  rawContent: string;
  discordUserId: string;
  discordUsername: string;
  discordDisplayName: string;
  discordAvatarUrl: string | null;
  isWebhook: boolean;
  reactionStatus: 'pending' | 'approved' | 'rejected';
  submittedAt: string;
  contentMissing: boolean;
}

export function parseDiscordLeaveMessageContent(
  rawContent: string,
  type: 'izin' | 'dinas_luar',
  fallbackAuthor: string
): {
  employeeName: string;
  jobTitle: string;
  dateLabel: string;
  reasonIc: string;
  reasonOoc?: string;
  location?: string;
  notes?: string;
} {
  const cleaned = String(rawContent || '')
    .replace(/```[a-zA-Z]*\s*/g, '')
    .replace(/```/g, '')
    .replace(/<@&\d+>/g, '')
    .replace(/<@!?\d+>/g, '')
    .replace(/@Head of Ministry\s*\(Gov\)/gi, '')
    .replace(/@Head of Oversight\s*\(Gov\)/gi, '')
    .replace(/@Secretary\s*\(Gov\)/gi, '')
    .trim();

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  let nama = '';
  let jabatan = '';
  let tanggal = '';
  let alasanIc = '';
  let alasanOoc = '';
  let lokasi = '';
  let keperluan = '';
  let catatan = '';

  for (const line of lines) {
    const m = line.match(/^([^:]{2,32}):\s*(.*)$/);
    if (!m) continue;
    const key = m[1].trim().toLowerCase().replace(/\s+/g, ' ');
    const val = m[2].trim();
    if (!val) continue;

    if (key === 'nama' || key === 'nama lengkap') nama = val;
    else if (key === 'jabatan' || key === 'posisi' || key === 'divisi') jabatan = val;
    else if (key === 'tanggal' || key === 'tgl' || key === 'hari/tanggal') tanggal = val;
    else if (key === 'alasan ic' || key === 'ic') alasanIc = val;
    else if (key === 'alasan ooc' || key === 'ooc') alasanOoc = val;
    else if (
      key === 'tujuan lokasi' ||
      key === 'lokasi' ||
      key === 'tujuan' ||
      key === 'tempat'
    )
      lokasi = val;
    else if (
      key === 'tujuan kunjungan' ||
      key === 'keperluan' ||
      key === 'agenda' ||
      key === 'kegiatan'
    )
      keperluan = val;
    else if (key === 'catatan' || key === 'pendamping' || key === 'keterangan') catatan = val;
  }

  const normalizedAuthor = fallbackAuthor.replace(/^GOV\s*-\s*/i, '').trim() || 'Pegawai Discord';
  const fallbackReason =
    cleaned.length > 0 ? cleaned.slice(0, 400) : '(Isi pesan kosong — aktifkan Message Content Intent pada Bot Discord)';

  if (type === 'izin') {
    return {
      employeeName: nama || normalizedAuthor,
      jobTitle: jabatan || '-',
      dateLabel: tanggal || '-',
      reasonIc: alasanIc || keperluan || fallbackReason,
      reasonOoc: alasanOoc || '-',
    };
  }

  return {
    employeeName: nama || normalizedAuthor,
    jobTitle: jabatan || '-',
    dateLabel: tanggal || '-',
    location: lokasi || '-',
    reasonIc: keperluan || alasanIc || fallbackReason,
    notes: catatan || undefined,
  };
}

interface RawDiscordMessage {
  id?: string;
  channel_id?: string;
  content?: string;
  timestamp?: string;
  webhook_id?: string;
  author?: {
    id?: string;
    username?: string;
    global_name?: string | null;
    avatar?: string | null;
    discriminator?: string | null;
  };
  reactions?: {
    emoji?: { name?: string };
    count?: number;
    me?: boolean;
  }[];
}

export async function fetchDiscordChannelLeaveMessages(params: {
  channelId: string;
  type: 'izin' | 'dinas_luar';
  botToken: string;
  limit?: number;
}): Promise<{
  ok: boolean;
  messages: SyncedDiscordChannelMessage[];
  missingContentCount: number;
  error?: string;
}> {
  if (!isValidDiscordSnowflake(params.channelId)) {
    return { ok: false, messages: [], missingContentCount: 0, error: 'Channel ID tidak valid.' };
  }
  const token = params.botToken.trim();
  if (!token) {
    return {
      ok: false,
      messages: [],
      missingContentCount: 0,
      error: 'DISCORD_BOT_TOKEN belum dikonfigurasi.',
    };
  }

  const limit = Math.min(100, Math.max(1, params.limit ?? 50));
  const url = `https://discord.com/api/v10/channels/${encodeURIComponent(params.channelId)}/messages?limit=${limit}`;

  try {
    const resp = await fetchDiscordWithRateLimitRetry(
      url,
      {
        method: 'GET',
        headers: {
          Authorization: `Bot ${token}`,
          'User-Agent': DISCORD_BOT_USER_AGENT,
        },
      },
      2
    );

    if (!resp.ok) {
      const detail = await resp.text().catch(() => '');
      return {
        ok: false,
        messages: [],
        missingContentCount: 0,
        error: formatDiscordBotApiError('Gagal membaca channel Discord', resp.status, detail),
      };
    }

    const rawList = (await resp.json().catch(() => [])) as RawDiscordMessage[];
    if (!Array.isArray(rawList)) {
      return { ok: true, messages: [], missingContentCount: 0 };
    }

    let missingContentCount = 0;
    const messages: SyncedDiscordChannelMessage[] = [];

    for (const msg of rawList) {
      if (!isValidDiscordSnowflake(msg.id)) continue;
      const authorId = msg.author?.id || '';
      const authorUsername = msg.author?.username || 'discord_user';
      const authorDisplay = msg.author?.global_name || authorUsername;
      const avatarUrl = isValidDiscordSnowflake(authorId)
        ? buildDiscordAvatarUrl(authorId, msg.author?.avatar, msg.author?.discriminator)
        : null;

      const rawContent = typeof msg.content === 'string' ? msg.content : '';
      const contentMissing = rawContent.trim().length === 0;
      if (contentMissing && !msg.webhook_id) {
        missingContentCount += 1;
      }

      const reactions = Array.isArray(msg.reactions) ? msg.reactions : [];
      const hasCheck = reactions.some((r) => r.emoji?.name === '✅' && (r.count ?? 0) > 0);
      const hasCross = reactions.some((r) => r.emoji?.name === '❌' && (r.count ?? 0) > 0);
      const reactionStatus: 'pending' | 'approved' | 'rejected' = hasCheck
        ? 'approved'
        : hasCross
        ? 'rejected'
        : 'pending';

      const parsed = parseDiscordLeaveMessageContent(rawContent, params.type, authorDisplay);
      messages.push({
        messageId: msg.id,
        channelId: msg.channel_id || params.channelId,
        type: params.type,
        employeeName: parsed.employeeName,
        jobTitle: parsed.jobTitle,
        dateLabel: parsed.dateLabel,
        reasonIc: parsed.reasonIc,
        reasonOoc: parsed.reasonOoc,
        location: parsed.location,
        notes: parsed.notes,
        rawContent,
        discordUserId: authorId,
        discordUsername: authorUsername,
        discordDisplayName: authorDisplay,
        discordAvatarUrl: avatarUrl,
        isWebhook: Boolean(msg.webhook_id),
        reactionStatus,
        submittedAt: msg.timestamp || new Date().toISOString(),
        contentMissing,
      });
    }

    return {
      ok: true,
      messages,
      missingContentCount,
    };
  } catch (err) {
    return {
      ok: false,
      messages: [],
      missingContentCount: 0,
      error: err instanceof Error ? err.message : 'Gagal menghubungi Discord API.',
    };
  }
}

export async function editDiscordWebhookMessage(params: {
  webhookUrl: string;
  messageId: string;
  content: string;
}): Promise<{ ok: boolean; error?: string }> {
  const safeWebhook = validateDiscordWebhookUrl(params.webhookUrl);
  if (!safeWebhook) {
    return { ok: false, error: 'Webhook URL Discord tidak valid.' };
  }
  if (!isValidDiscordSnowflake(params.messageId)) {
    return { ok: false, error: 'ID pesan Discord tidak valid.' };
  }

  try {
    const parsed = new URL(safeWebhook);
    parsed.pathname = `${parsed.pathname.replace(/\/+$/, '')}/messages/${encodeURIComponent(params.messageId)}`;
    const resp = await fetch(parsed.toString(), {
      method: 'PATCH',
      headers: {
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        content: params.content,
        allowed_mentions: { parse: [] },
      }),
    });
    if (!resp.ok) {
      return {
        ok: false,
        error: `Gagal memperbarui pesan webhook (HTTP ${resp.status}).`,
      };
    }
    return { ok: true };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'Gagal menghubungi webhook Discord.',
    };
  }
}

export function renderOAuthCallbackHtml(
  success: boolean,
  errorMessage?: string
): string {
  const payload = success
    ? { type: 'OAUTH_AUTH_SUCCESS' }
    : { type: 'OAUTH_AUTH_ERROR', error: errorMessage || 'Autentikasi Discord gagal' };
  const safeJson = JSON.stringify(payload).replace(/</g, '\\u003c');
  const titleText = success
    ? 'Login Discord Berhasil'
    : 'Login Discord Gagal';
  const statusText = success
    ? 'Akun Discord berhasil terhubung. Jendela ini akan tertutup otomatis.'
    : 'Autentikasi gagal. Anda dapat menutup jendela ini dan mencoba lagi.';

  return `<!doctype html>
<html lang="id">
  <head>
    <meta charset="utf-8" />
    <title>${titleText}</title>
    <style>
      body { font-family: system-ui, sans-serif; background: #0D1117; color: #F3F1EC; display: flex; align-items: center; justify-content: center; min-height: 100vh; margin: 0; padding: 24px; text-align: center; }
      .box { border: 2px solid #3B4659; background: #161B22; padding: 24px 28px; max-width: 380px; }
      h1 { font-size: 16px; margin: 0 0 8px; text-transform: uppercase; letter-spacing: 0.06em; }
      p { font-size: 13px; margin: 0; opacity: 0.85; line-height: 1.5; }
    </style>
  </head>
  <body>
    <div class="box">
      <h1>${titleText}</h1>
      <p>${statusText}</p>
    </div>
    <script>
      (function () {
        var msg = ${safeJson};
        if (window.opener) {
          window.opener.postMessage(msg, window.location.origin);
          window.close();
        } else {
          window.location.href = '/';
        }
      })();
    </script>
  </body>
</html>`;
}
