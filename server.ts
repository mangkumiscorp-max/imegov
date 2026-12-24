import 'dotenv/config';
import crypto from 'crypto';
import { EventEmitter } from 'events';
import express from 'express';
import cookieParser from 'cookie-parser';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, ThinkingLevel, Type } from '@google/genai';
import {
  applyDiscordDecisionReaction,
  buildDiscordAvatarUrl,
  buildDiscordBotInviteUrl,
  buildDiscordWebhookBody,
  consumeOAuthState,
  createOAuthState,
  deleteDiscordSession,
  DISCORD_AUTHORIZE_URL,
  DISCORD_OAUTH_SCOPE,
  DISCORD_TOKEN_URL,
  DISCORD_USER_ME_URL,
  editDiscordWebhookMessage,
  fetchDiscordChannelLeaveMessages,
  formatDiscordMessageCodeBlock,
  getDiscordBotInfo,
  getDiscordSession,
  getRedirectUri,
  getWebhookChannelId,
  isAllowedRequestOrigin,
  isValidDiscordSnowflake,
  renderOAuthCallbackHtml,
  resolveDinasLuarApproverMentionLine,
  saveDiscordSession,
  SESSION_COOKIE_NAME,
  STATE_COOKIE_NAME,
  validateDiscordWebhookUrl,
  type DiscordLeaveFormPayload,
} from './src/services/discordOAuth.ts';
import type { SavedAssessmentSession } from './src/components/AssessmentView.tsx';
import {
  batchImportEmployees,
  clearSnapshotCache,
  clockInTransactional,
  clockOutTransactional,
  connectSheetScriptUrl,
  createEmployeeRecord,
  deleteEmployeeRecord,
  deleteHrAccountRecord,
  disconnectSheetScriptUrl,
  DomainError,
  findHrAccountByUsername,
  findPortalAccessForEmployee,
  getAssessmentQuestionBank,
  getConnectorStatus,
  getPublicTerminalSnapshot,
  getSessionEpoch,
  getWorkspaceSnapshot,
  listHrAccounts,
  listLeaveRequests,
  replaceAllSheetData,
  resolvePortalAutoLoginFromClockAction,
  rotateSessionEpoch,
  saveAssessmentQuestionBank,
  saveAssessmentTransactional,
  saveLeaveRequestRecord,
  setEmployeeAssessmentRetakePermission,
  setHrAccountActiveStatus,
  submitSelfAssessmentTransactional,
  syncAllLeaveRequestsToSheet,
  toggleEmployeeHrAccess,
  updateEmployeeRecord,
  updateLeaveRequestDecisionRecord,
  updateWorkspaceAutoPull,
  upsertHrAccountRecord,
} from './src/services/googleSheetBackend.ts';
import {
  type AuthRequest,
  extractSheetScriptUrlHeader,
  requireAdmin,
  requireAuth,
  requireHrOrAdmin,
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
  LeaveRequestRecord,
} from './src/types/hr.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const PORT = Number(process.env.PORT || 3000);

const realtimeBus = new EventEmitter();
realtimeBus.setMaxListeners(200);

function broadcastChange(
  scope:
    | 'attendance'
    | 'employees'
    | 'assessments'
    | 'admin'
    | 'session_reset'
    | 'sheet_disconnected'
    | 'all'
) {
  realtimeBus.emit('change', {
    scope,
    at: new Date().toISOString(),
  });
}

let cachedAi: GoogleGenAI | null = null;
function getGeminiClient(): GoogleGenAI {
  if (!cachedAi) {
    cachedAi = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY,
      httpOptions: {
        headers: {
          'User-Agent': 'aistudio-build',
        },
      },
    });
  }
  return cachedAi;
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
  // CRITICAL: Nginx terminates TLS and forwards X-Forwarded-Proto: https.
  // Without trust proxy, Express silently drops Secure cookies inside the iframe.
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '25mb' }));
  app.use(cookieParser());

  const DISCORD_BASE_COOKIE_OPTIONS = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/',
  };

  const DISCORD_STATE_COOKIE_BASE = {
    httpOnly: true,
    secure: true,
    sameSite: 'none' as const,
    path: '/auth/callback',
  };

  // --- Discord OAuth 2.0 (Popup Flow for Izin & Dinas Luar) ---
  app.get('/api/discord/status', (req, res) => {
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getDiscordSession(sid);
    const clientId = (process.env['DISCORD_CLIENT_ID'] || '').trim();
    const clientSecret = (process.env['DISCORD_CLIENT_SECRET'] || '').trim();
    const izinWebhook = validateDiscordWebhookUrl(process.env['DISCORD_WEBHOOK_IZIN']);
    const dinasLuarWebhook = validateDiscordWebhookUrl(
      process.env['DISCORD_WEBHOOK_DINAS_LUAR']
    );
    const botTokenConfigured = Boolean((process.env['DISCORD_BOT_TOKEN'] || '').trim());

    res.json({
      connected: Boolean(session),
      oauthConfigured: Boolean(clientId && clientSecret),
      botTokenConfigured,
      webhooksConfigured: {
        izin: Boolean(izinWebhook),
        dinasLuar: Boolean(dinasLuarWebhook),
      },
      user: session ? session.user : null,
    });
  });

  app.get('/api/discord/url', (_req, res) => {
    const clientId = (process.env['DISCORD_CLIENT_ID'] || '').trim();
    const clientSecret = (process.env['DISCORD_CLIENT_SECRET'] || '').trim();
    if (!clientId || !clientSecret) {
      res.status(500).json({
        error:
          'DISCORD_CLIENT_ID / DISCORD_CLIENT_SECRET belum diisi di Settings > Secrets.',
      });
      return;
    }

    const { state, nonce } = createOAuthState();
    res.cookie(STATE_COOKIE_NAME, nonce, {
      ...DISCORD_STATE_COOKIE_BASE,
      maxAge: 10 * 60 * 1000,
    });

    const params = new URLSearchParams({
      client_id: clientId,
      redirect_uri: getRedirectUri('/auth/callback'),
      response_type: 'code',
      scope: DISCORD_OAUTH_SCOPE,
      state,
      prompt: 'consent',
    });

    res.json({ url: `${DISCORD_AUTHORIZE_URL}?${params.toString()}` });
  });

  app.get(['/auth/callback', '/auth/callback/'], async (req, res) => {
    const error = typeof req.query['error'] === 'string' ? req.query['error'] : undefined;
    const code = typeof req.query['code'] === 'string' ? req.query['code'] : undefined;
    const state = typeof req.query['state'] === 'string' ? req.query['state'] : undefined;
    const stateNonce = req.cookies?.[STATE_COOKIE_NAME] as string | undefined;

    res.clearCookie(STATE_COOKIE_NAME, DISCORD_STATE_COOKIE_BASE);

    if (error || !code || !consumeOAuthState(state, stateNonce)) {
      res
        .status(400)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            error || 'Sesi login Discord tidak valid atau kedaluwarsa.'
          )
        );
      return;
    }

    try {
      const tokenResp = await fetch(DISCORD_TOKEN_URL, {
        method: 'POST',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/x-www-form-urlencoded',
        },
        body: new URLSearchParams({
          grant_type: 'authorization_code',
          client_id: (process.env['DISCORD_CLIENT_ID'] || '').trim(),
          client_secret: (process.env['DISCORD_CLIENT_SECRET'] || '').trim(),
          code,
          redirect_uri: getRedirectUri('/auth/callback'),
        }),
      });

      const tokenData = (await tokenResp.json().catch(() => ({}))) as {
        access_token?: string;
        error_description?: string;
        error?: string;
      };

      if (!tokenResp.ok || !tokenData.access_token) {
        throw new Error(
          tokenData.error_description || tokenData.error || 'Gagal menukar kode OAuth Discord.'
        );
      }

      const profileResp = await fetch(DISCORD_USER_ME_URL, {
        headers: {
          Authorization: `Bearer ${tokenData.access_token}`,
        },
      });
      const profile = (await profileResp.json().catch(() => ({}))) as {
        id?: string;
        username?: string;
        global_name?: string | null;
        avatar?: string | null;
        discriminator?: string | null;
      };

      if (!profileResp.ok || !profile.id || !profile.username) {
        throw new Error('Gagal mengambil profil akun Discord.');
      }

      const sessionId = crypto.randomBytes(32).toString('hex');
      saveDiscordSession(sessionId, tokenData.access_token, {
        id: profile.id,
        username: profile.username,
        globalName: profile.global_name ?? null,
        avatarUrl: buildDiscordAvatarUrl(
          profile.id,
          profile.avatar,
          profile.discriminator
        ),
      });

      res.cookie(SESSION_COOKIE_NAME, sessionId, {
        ...DISCORD_BASE_COOKIE_OPTIONS,
        maxAge: 7 * 24 * 60 * 60 * 1000,
      });
      res.type('html').send(renderOAuthCallbackHtml(true));
    } catch (err) {
      console.error('Discord OAuth callback error:', err);
      // Avoid 502/503/504: AI Studio's Nginx proxy intercepts them with warmup.html.
      res
        .status(500)
        .type('html')
        .send(
          renderOAuthCallbackHtml(
            false,
            'Gagal menghubungkan akun Discord. Silakan coba kembali.'
          )
        );
    }
  });

  app.post('/api/discord/logout', (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    deleteDiscordSession(sid);
    res.clearCookie(SESSION_COOKIE_NAME, DISCORD_BASE_COOKIE_OPTIONS);
    res.json({ ok: true });
  });

  app.post('/api/discord/submit-form', async (req, res) => {
    if (!isAllowedRequestOrigin(req.headers.origin)) {
      res.status(403).json({ error: 'Origin permintaan tidak diizinkan.' });
      return;
    }
    const sid = req.cookies?.[SESSION_COOKIE_NAME] as string | undefined;
    const session = getDiscordSession(sid);
    if (!session) {
      res.status(401).json({
        error: 'Silakan login dengan Discord terlebih dahulu sebelum mengirim formulir.',
      });
      return;
    }

    const body = req.body as Partial<DiscordLeaveFormPayload> | undefined;
    const formType = body?.type;
    if (formType !== 'izin' && formType !== 'dinas_luar') {
      res.status(400).json({ error: 'Jenis formulir tidak valid.' });
      return;
    }

    const employeeName = String(body?.employeeName || '').trim();
    const jobTitle = String(body?.jobTitle || '').trim();
    const todayYmd = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const startDateRaw = String(body?.startDate || '').trim();
    const startDate =
      formType === 'dinas_luar' && !startDateRaw ? todayYmd : startDateRaw;
    const endDate = String(body?.endDate || '').trim();
    const reasonIc = String(body?.reasonIc || '').trim();
    const reasonOoc = String(body?.reasonOoc || '').trim();
    const location = String(body?.location || '').trim();
    const notes = String(body?.notes || '').trim();
    const effectiveJobTitle =
      formType === 'dinas_luar' ? jobTitle || 'Dinas Luar' : jobTitle;

    if (employeeName.length < 2 || employeeName.length > 200) {
      res.status(400).json({ error: 'Nama wajib diisi (2–200 karakter).' });
      return;
    }
    if (formType === 'izin' && (jobTitle.length < 2 || jobTitle.length > 140)) {
      res.status(400).json({ error: 'Jabatan wajib diisi (2–140 karakter).' });
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) {
      res.status(400).json({ error: 'Tanggal mulai tidak valid.' });
      return;
    }
    if (endDate && !/^\d{4}-\d{2}-\d{2}$/.test(endDate)) {
      res.status(400).json({ error: 'Tanggal selesai tidak valid.' });
      return;
    }
    if (endDate && endDate < startDate) {
      res
        .status(400)
        .json({ error: 'Tanggal selesai tidak boleh sebelum tanggal mulai.' });
      return;
    }
    if (reasonIc.length < 2 || reasonIc.length > 400) {
      res.status(400).json({
        error:
          formType === 'izin'
            ? 'Alasan IC wajib diisi (2–400 karakter).'
            : 'Tujuan kunjungan wajib diisi (2–400 karakter).',
      });
      return;
    }
    if (formType === 'izin' && reasonOoc.length < 2) {
      res.status(400).json({ error: 'Alasan OOC wajib diisi.' });
      return;
    }
    if (formType === 'dinas_luar' && location.length < 2) {
      res.status(400).json({ error: 'Tujuan lokasi dinas luar wajib diisi.' });
      return;
    }

    const rawWebhookUrl =
      formType === 'izin'
        ? process.env['DISCORD_WEBHOOK_IZIN']
        : process.env['DISCORD_WEBHOOK_DINAS_LUAR'];
    const webhookUrl = validateDiscordWebhookUrl(rawWebhookUrl);

    if (!webhookUrl) {
      const missingName =
        formType === 'izin' ? 'DISCORD_WEBHOOK_IZIN' : 'DISCORD_WEBHOOK_DINAS_LUAR';
      res.status(400).json({
        error: `Webhook channel Discord belum dikonfigurasi (${missingName} di Settings > Secrets).`,
      });
      return;
    }

    try {
      const mentionOptions =
        formType === 'dinas_luar'
          ? await resolveDinasLuarApproverMentionLine({
              webhookUrl,
              botToken: process.env['DISCORD_BOT_TOKEN'],
            })
          : undefined;

      const payload = buildDiscordWebhookBody(
        {
          type: formType,
          employeeName,
          jobTitle: effectiveJobTitle,
          startDate,
          endDate: endDate || undefined,
          reasonIc,
          reasonOoc: reasonOoc || undefined,
          location: location || undefined,
          notes: notes || undefined,
        },
        session.user,
        mentionOptions
      );

      const targetUrl = new URL(webhookUrl);
      targetUrl.searchParams.set('wait', 'true');

      const webhookResp = await fetch(targetUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(payload),
      });

      if (!webhookResp.ok) {
        const errBody = await webhookResp.text().catch(() => '');
        console.error('Discord webhook error:', webhookResp.status, errBody);
        res.status(400).json({
          error: `Discord menolak pengiriman pesan (HTTP ${webhookResp.status}). Periksa kembali Webhook URL di Settings > Secrets.`,
        });
        return;
      }

      const webhookMsg = (await webhookResp.json().catch(() => ({}))) as {
        id?: string;
        channel_id?: string;
      };

      const submittedAt = new Date().toISOString();
      const leaveRecord: LeaveRequestRecord = {
        id: `lr_${crypto.randomBytes(6).toString('hex')}`,
        type: formType,
        employeeName,
        jobTitle: effectiveJobTitle,
        startDate,
        endDate: endDate || undefined,
        reasonIc,
        reasonOoc: reasonOoc || undefined,
        location: location || undefined,
        notes: notes || undefined,
        discordUserId: session.user.id,
        discordUsername: session.user.username,
        discordDisplayName: session.user.globalName || session.user.username,
        discordAvatarUrl: session.user.avatarUrl,
        discordMessageId: isValidDiscordSnowflake(webhookMsg.id) ? webhookMsg.id : null,
        discordChannelId: isValidDiscordSnowflake(webhookMsg.channel_id)
          ? webhookMsg.channel_id
          : null,
        status: 'pending',
        discordSyncMode: 'none',
        submittedAt,
      };

      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      let savedToSheet = false;
      try {
        const saveRes = await saveLeaveRequestRecord(leaveRecord, headerUrl);
        savedToSheet = saveRes.saved;
        if (savedToSheet) {
          broadcastChange('all');
        }
      } catch (saveErr) {
        console.error('Failed to persist leave request to Google Sheet:', saveErr);
      }

      res.json({
        ok: true,
        channelType: formType,
        sentAt: submittedAt,
        sentBy: session.user.globalName || session.user.username,
        savedToSheet,
        leaveRequest: leaveRecord,
      });
    } catch (err) {
      console.error('Discord webhook submission failed:', err);
      res.status(500).json({
        error: 'Gagal mengirim formulir ke server Discord. Coba beberapa saat lagi.',
      });
    }
  });

  // HR/Admin Leave & Dinas Luar Request Review & Approval (Live Discord Channel Sync + Google Sheet)
  const autoLeaveSyncTimestamps = new Map<string, number>();
  app.get('/api/hr/leave-requests', requireAuth, async (req: AuthRequest, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const sheetRecords = await listLeaveRequests(headerUrl);
      const botToken = (process.env['DISCORD_BOT_TOKEN'] || '').trim();
      const botTokenConfigured = Boolean(botToken);

      const mergedByMessageId = new Map<string, LeaveRequestRecord>();
      const mergedList: LeaveRequestRecord[] = [];

      for (const rec of sheetRecords) {
        const enriched: LeaveRequestRecord = {
          ...rec,
          source: rec.source ?? 'web',
        };
        mergedList.push(enriched);
        if (enriched.discordMessageId) {
          mergedByMessageId.set(enriched.discordMessageId, enriched);
        }
      }

      let discordSynced = false;
      let missingMessageContentCount = 0;
      let hasNewDiscordChanges = false;
      const syncWarnings: string[] = [];
      let botUsername: string | undefined;
      let botInviteUrl: string | undefined =
        buildDiscordBotInviteUrl(process.env['DISCORD_CLIENT_ID']) || undefined;

      if (botToken) {
        const [botInfo, izinChannelId, dinasChannelId] = await Promise.all([
          getDiscordBotInfo(botToken),
          getWebhookChannelId(process.env['DISCORD_WEBHOOK_IZIN']),
          getWebhookChannelId(process.env['DISCORD_WEBHOOK_DINAS_LUAR']),
        ]);
        if (botInfo) {
          botUsername = botInfo.username;
          botInviteUrl = buildDiscordBotInviteUrl(botInfo.id) || botInviteUrl;
        }

        const syncTasks: Promise<{
          label: string;
          res: Awaited<ReturnType<typeof fetchDiscordChannelLeaveMessages>>;
        }>[] = [];

        if (izinChannelId) {
          syncTasks.push(
            fetchDiscordChannelLeaveMessages({
              channelId: izinChannelId,
              type: 'izin',
              botToken,
              limit: 50,
            }).then((r) => ({ label: '#surat-izin', res: r }))
          );
        }
        if (dinasChannelId) {
          syncTasks.push(
            fetchDiscordChannelLeaveMessages({
              channelId: dinasChannelId,
              type: 'dinas_luar',
              botToken,
              limit: 50,
            }).then((r) => ({ label: '#form-dinas-luar', res: r }))
          );
        }

        const results = await Promise.all(syncTasks);
        for (const { label, res: chRes } of results) {
          if (!chRes.ok) {
            if (chRes.error) syncWarnings.push(`${label}: ${chRes.error}`);
            continue;
          }
          discordSynced = true;
          missingMessageContentCount += chRes.missingContentCount;

          for (const msg of chRes.messages) {
            const existing = mergedByMessageId.get(msg.messageId);
            if (existing) {
              // Keep Sheet record metadata, but reflect live Discord emoji reaction status
              if (existing.status === 'pending' && msg.reactionStatus !== 'pending') {
                existing.status = msg.reactionStatus;
                existing.discordSyncMode = 'reaction';
                hasNewDiscordChanges = true;
              }
              if (!existing.discordChannelId && msg.channelId) {
                existing.discordChannelId = msg.channelId;
              }
              if (!existing.dateLabel && msg.dateLabel && msg.dateLabel !== '-') {
                existing.dateLabel = msg.dateLabel;
                hasNewDiscordChanges = true;
              }
              continue;
            }

            // Include messages posted manually directly inside Discord!
            const synthetic: LeaveRequestRecord = {
              id: `dc_${msg.messageId}`,
              type: msg.type,
              employeeName: msg.employeeName,
              jobTitle: msg.jobTitle,
              startDate: '',
              dateLabel: msg.dateLabel,
              reasonIc: msg.reasonIc,
              reasonOoc: msg.reasonOoc,
              location: msg.location,
              notes: msg.notes,
              rawContent: msg.rawContent,
              discordUserId: msg.discordUserId,
              discordUsername: msg.discordUsername,
              discordDisplayName: msg.discordDisplayName,
              discordAvatarUrl: msg.discordAvatarUrl,
              discordMessageId: msg.messageId,
              discordChannelId: msg.channelId,
              status: msg.reactionStatus,
              discordSyncMode: msg.reactionStatus !== 'pending' ? 'reaction' : 'none',
              source: msg.isWebhook ? 'web' : 'discord',
              submittedAt: msg.submittedAt,
            };
            mergedList.push(synthetic);
            mergedByMessageId.set(msg.messageId, synthetic);
            hasNewDiscordChanges = true;
          }
        }
      }

      mergedList.sort((a, b) =>
        (b.submittedAt || '').localeCompare(a.submittedAt || '')
      );

      // Auto-persist new Discord Surat Izin & Dinas Luar records to Google Sheet (throttled)
      if (hasNewDiscordChanges && mergedList.length > 0) {
        const now = Date.now();
        const key = headerUrl || '__default__';
        const lastAutoSync = autoLeaveSyncTimestamps.get(key) || 0;
        if (now - lastAutoSync > 20_000) {
          autoLeaveSyncTimestamps.set(key, now);
          void syncAllLeaveRequestsToSheet(mergedList, headerUrl).catch((err) => {
            console.warn('Auto-sync leave requests to Google Sheet failed:', err);
          });
        }
      }

      res.json({
        leaveRequests: mergedList,
        botTokenConfigured,
        botUsername,
        botInviteUrl,
        discordSynced,
        missingMessageContentCount,
        discordSyncWarning: syncWarnings.length > 0 ? syncWarnings.join(' · ') : undefined,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat daftar pengajuan izin / dinas luar.');
    }
  });

  app.post('/api/hr/leave-requests/sync-to-sheet', requireAuth, async (req: AuthRequest, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const sheetRecords = await listLeaveRequests(headerUrl, true);
      const botToken = (process.env['DISCORD_BOT_TOKEN'] || '').trim();
      const mergedByMessageId = new Map<string, LeaveRequestRecord>();
      const mergedList: LeaveRequestRecord[] = [];

      for (const rec of sheetRecords) {
        const enriched: LeaveRequestRecord = { ...rec, source: rec.source ?? 'web' };
        mergedList.push(enriched);
        if (enriched.discordMessageId) {
          mergedByMessageId.set(enriched.discordMessageId, enriched);
        }
      }

      if (botToken) {
        const [izinChannelId, dinasChannelId] = await Promise.all([
          getWebhookChannelId(process.env['DISCORD_WEBHOOK_IZIN']),
          getWebhookChannelId(process.env['DISCORD_WEBHOOK_DINAS_LUAR']),
        ]);
        const syncTasks = [
          izinChannelId
            ? fetchDiscordChannelLeaveMessages({
                channelId: izinChannelId,
                type: 'izin',
                botToken,
                limit: 100,
              })
            : Promise.resolve(null),
          dinasChannelId
            ? fetchDiscordChannelLeaveMessages({
                channelId: dinasChannelId,
                type: 'dinas_luar',
                botToken,
                limit: 100,
              })
            : Promise.resolve(null),
        ];
        const results = await Promise.all(syncTasks);
        for (const chRes of results) {
          if (!chRes || !chRes.ok) continue;
          for (const msg of chRes.messages) {
            const existing = mergedByMessageId.get(msg.messageId);
            if (existing) {
              if (existing.status === 'pending' && msg.reactionStatus !== 'pending') {
                existing.status = msg.reactionStatus;
                existing.discordSyncMode = 'reaction';
              }
              if (!existing.dateLabel && msg.dateLabel && msg.dateLabel !== '-') {
                existing.dateLabel = msg.dateLabel;
              }
              continue;
            }
            const synthetic: LeaveRequestRecord = {
              id: `dc_${msg.messageId}`,
              type: msg.type,
              employeeName: msg.employeeName,
              jobTitle: msg.jobTitle,
              startDate: '',
              dateLabel: msg.dateLabel,
              reasonIc: msg.reasonIc,
              reasonOoc: msg.reasonOoc,
              location: msg.location,
              notes: msg.notes,
              discordUserId: msg.discordUserId,
              discordUsername: msg.discordUsername,
              discordDisplayName: msg.discordDisplayName,
              discordAvatarUrl: msg.discordAvatarUrl,
              discordMessageId: msg.messageId,
              discordChannelId: msg.channelId,
              status: msg.reactionStatus,
              discordSyncMode: msg.reactionStatus !== 'pending' ? 'reaction' : 'none',
              source: msg.isWebhook ? 'web' : 'discord',
              submittedAt: msg.submittedAt,
            };
            mergedList.push(synthetic);
            mergedByMessageId.set(msg.messageId, synthetic);
          }
        }
      }

      const syncRes = await syncAllLeaveRequestsToSheet(mergedList, headerUrl);
      broadcastChange('all');
      res.json({ ok: syncRes.saved, ...syncRes });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyinkronkan data izin & dinas luar ke Google Sheet.');
    }
  });

  app.patch(
    '/api/hr/leave-requests/:id/decision',
    requireAuth,
    async (req: AuthRequest, res) => {
      try {
        const requestId = String(req.params.id || '').trim();
        const body = req.body as
          | {
              decision?: string;
              note?: string;
              fallbackRecord?: Partial<LeaveRequestRecord>;
            }
          | undefined;
        const decision = body?.decision;
        if (!requestId || (decision !== 'approved' && decision !== 'rejected')) {
          res.status(400).json({ error: 'Keputusan HR harus approved atau rejected.' });
          return;
        }
        const decisionNote = String(body?.note || '').trim().slice(0, 200);
        const decisionBy =
          req.session?.displayName || req.session?.username || 'HR Government';
        const headerUrl = extractSheetScriptUrlHeader(req.headers);

        const existingList = await listLeaveRequests(headerUrl, true);
        let target = existingList.find((r) => r.id === requestId);
        let isNewFromDiscord = false;

        if (!target && requestId.startsWith('dc_')) {
          const fb = body?.fallbackRecord;
          const msgId = requestId.slice(3);
          if (
            isValidDiscordSnowflake(msgId) &&
            isValidDiscordSnowflake(fb?.discordChannelId) &&
            (fb?.type === 'izin' || fb?.type === 'dinas_luar')
          ) {
            isNewFromDiscord = true;
            target = {
              id: requestId,
              type: fb.type,
              employeeName: String(fb.employeeName || 'Pegawai Discord').slice(0, 100),
              jobTitle: String(fb.jobTitle || '-').slice(0, 140),
              startDate: String(fb.startDate || '').slice(0, 20),
              dateLabel: fb.dateLabel ? String(fb.dateLabel).slice(0, 80) : undefined,
              reasonIc: String(fb.reasonIc || '-').slice(0, 400),
              reasonOoc: fb.reasonOoc ? String(fb.reasonOoc).slice(0, 400) : undefined,
              location: fb.location ? String(fb.location).slice(0, 200) : undefined,
              notes: fb.notes ? String(fb.notes).slice(0, 400) : undefined,
              discordUserId: String(fb.discordUserId || ''),
              discordUsername: String(fb.discordUsername || 'discord_user'),
              discordDisplayName: String(fb.discordDisplayName || fb.employeeName || 'Pegawai Discord'),
              discordAvatarUrl: fb.discordAvatarUrl || null,
              discordMessageId: msgId,
              discordChannelId: fb.discordChannelId,
              status:
                fb.status === 'approved' || fb.status === 'rejected'
                  ? fb.status
                  : 'pending',
              source: fb.source === 'web' ? 'web' : 'discord',
              discordSyncMode: 'none',
              submittedAt: fb.submittedAt || new Date().toISOString(),
            };
          }
        }

        if (!target) {
          res.status(404).json({ error: 'Pengajuan izin / dinas luar tidak ditemukan.' });
          return;
        }

        let discordSyncMode: 'reaction' | 'message_edit' | 'none' = 'none';
        let discordWarning: string | undefined;

        const botToken = (process.env['DISCORD_BOT_TOKEN'] || '').trim();
        if (
          botToken &&
          isValidDiscordSnowflake(target.discordChannelId) &&
          isValidDiscordSnowflake(target.discordMessageId)
        ) {
          const rxRes = await applyDiscordDecisionReaction({
            channelId: target.discordChannelId,
            messageId: target.discordMessageId,
            decision,
            previousStatus: target.status,
            botToken,
          });
          if (rxRes.ok) {
            discordSyncMode = 'reaction';
          } else {
            discordWarning = rxRes.error;
          }
        }

        // Fallback to editing webhook message ONLY for web-originated webhook messages
        if (
          discordSyncMode === 'none' &&
          target.source !== 'discord' &&
          isValidDiscordSnowflake(target.discordMessageId) &&
          target.startDate
        ) {
          const rawWebhook =
            target.type === 'izin'
              ? process.env['DISCORD_WEBHOOK_IZIN']
              : process.env['DISCORD_WEBHOOK_DINAS_LUAR'];
          const safeWebhook = validateDiscordWebhookUrl(rawWebhook);
          if (safeWebhook) {
            const editedContent = formatDiscordMessageCodeBlock(
              {
                type: target.type,
                employeeName: target.employeeName,
                jobTitle: target.jobTitle,
                startDate: target.startDate,
                endDate: target.endDate,
                reasonIc: target.reasonIc,
                reasonOoc: target.reasonOoc,
                location: target.location,
                notes: target.notes,
              },
              {
                decision,
                decisionBy,
                decisionNote: decisionNote || null,
              }
            );
            const editRes = await editDiscordWebhookMessage({
              webhookUrl: safeWebhook,
              messageId: target.discordMessageId,
              content: editedContent,
            });
            if (editRes.ok) {
              discordSyncMode = 'message_edit';
            } else if (!discordWarning) {
              discordWarning = editRes.error;
            }
          }
        }

        const decisionAt = new Date().toISOString();
        let updated: LeaveRequestRecord;
        if (isNewFromDiscord) {
          updated = {
            ...target,
            status: decision,
            decisionBy,
            decisionAt,
            decisionNote: decisionNote || null,
            discordSyncMode,
          };
          await saveLeaveRequestRecord(updated, headerUrl).catch((err) => {
            console.error('Failed to store synced Discord decision:', err);
          });
        } else {
          updated = await updateLeaveRequestDecisionRecord(
            requestId,
            {
              status: decision,
              decisionBy,
              decisionAt,
              decisionNote: decisionNote || null,
              discordSyncMode,
            },
            headerUrl
          );
        }

        broadcastChange('all');
        res.json({
          ok: true,
          leaveRequest: updated,
          discordSyncMode,
          discordWarning,
        });
      } catch (error) {
        handleRouteError(res, error, 'Gagal memperbarui status pengajuan izin.');
      }
    }
  );

  app.get('/api/health', async (req, res) => {
    const headerUrl = extractSheetScriptUrlHeader(req.headers);
    const status = await getConnectorStatus(headerUrl).catch(() => ({
      connected: false,
      source: 'none' as const,
    }));
    res.json({
      ok: true,
      database: 'google_sheets_apps_script',
      sheetConnected: status.connected,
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

  // Google Sheet Apps Script Connector Status & Link Management
  app.get('/api/sheet-connector/status', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const status = await getConnectorStatus(headerUrl);
      res.json(status);
    } catch (error) {
      handleRouteError(res, error, 'Gagal memeriksa koneksi Google Sheet.');
    }
  });

  app.post('/api/sheet-connector/connect', requireAdmin, async (req, res) => {
    try {
      const body = req.body as { scriptUrl?: string };
      const result = await connectSheetScriptUrl(body?.scriptUrl || '');
      broadcastChange('all');
      res.json({
        ok: true,
        connected: true,
        scriptUrl: result.scriptUrl,
        source: result.source,
        workspaceConfig: {
          id: 'primary_workspace',
          spreadsheetId: result.snapshot.spreadsheetId,
          spreadsheetTitle: result.snapshot.spreadsheetTitle,
          spreadsheetUrl: result.snapshot.spreadsheetUrl,
          scriptUrl: result.scriptUrl,
          source: result.source,
          autoPullEnabled: result.snapshot.settings?.auto_pull_enabled !== 'false',
          lastSyncedAt: result.snapshot.fetchedAt,
          ownerUid: 'admin_primary',
        },
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menghubungkan link Web App Google Sheet.');
    }
  });

  app.post('/api/sheet-connector/disconnect', requireAdmin, async (_req, res) => {
    try {
      await disconnectSheetScriptUrl();
      broadcastChange('sheet_disconnected');
      res.json({ ok: true, connected: false });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memutuskan koneksi Google Sheet.');
    }
  });

  // Auth status backed by Google Sheet Akun_HR + ADMIN_PASSCODE
  app.get('/api/auth/status', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const hasEnvAdminPasscode = Boolean((process.env.ADMIN_PASSCODE || '').trim());
      const connector = await getConnectorStatus(headerUrl);
      let accounts: HrAccountCredential[] = [];
      if (connector.connected) {
        accounts = await listHrAccounts(headerUrl).catch(() => []);
      }
      const adminClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      const hrAccountCount = accounts.filter((a) => a.active && a.role === 'hr').length;
      res.json({
        adminClaimed,
        hasEnvAdminPasscode,
        hrAccountCount,
        sheetConnected: connector.connected,
        sheetSource: connector.source,
        scriptUrl: connector.scriptUrl,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memeriksa status autentikasi.');
    }
  });

  app.get('/api/auth/session', requireAuth, async (req: AuthRequest, res) => {
    try {
      const session = req.session!;
      const headerUrl = req.sheetScriptUrlHeader;
      if (session.role === 'hr') {
        const dbAcc = await findHrAccountByUsername(session.username, headerUrl);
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
          ...(session.approverTitle ? { approverTitle: session.approverTitle } : {}),
        },
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memverifikasi sesi.');
    }
  });

  app.post('/api/auth/claim-admin', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const body = req.body as {
        password?: string;
        displayName?: string;
        scriptUrl?: string;
      };
      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();

      if (body?.scriptUrl && body.scriptUrl.trim()) {
        await connectSheetScriptUrl(body.scriptUrl.trim());
      }

      const effectiveHeaderUrl = body?.scriptUrl?.trim() || headerUrl;
      const accounts = await listHrAccounts(effectiveHeaderUrl);
      const hasClaimed = accounts.some(
        (a) => a.active && a.role === 'admin' && a.passwordHash.startsWith('scrypt$')
      );
      if (envPasscode || hasClaimed) {
        res.status(409).json({
          error: 'Password Admin sudah dikonfigurasi. Silakan masuk menggunakan password Admin.',
        });
        return;
      }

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
      await upsertHrAccountRecord(
        {
          id: 'admin_primary',
          username: 'admin',
          displayName,
          role: 'admin',
          passwordHash: adminHash,
          active: true,
          ownerUid: 'admin_primary',
        },
        effectiveHeaderUrl
      );

      const ver = await getSessionEpoch(effectiveHeaderUrl);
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
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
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

      const ver = await getSessionEpoch(headerUrl);

      if (loginType === 'admin') {
        const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
        let authenticated = false;
        let displayName = 'Administrator Utama';
        let accountId = 'admin_primary';

        if (envPasscode && verifyEnvPasscode(password, envPasscode)) {
          authenticated = true;
        }

        if (!authenticated) {
          const lookup = await findHrAccountByUsername(username || 'admin', headerUrl);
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
      const matchedHr = await findHrAccountByUsername(username, headerUrl);
      const hrPasswordValid =
        matchedHr &&
        (verifyScryptHash(password, matchedHr.passwordHash) ||
          (matchedHr.id.startsWith('hr_emp_') &&
            verifyScryptHash(password.trim().toUpperCase(), matchedHr.passwordHash)));
      if (
        !matchedHr ||
        matchedHr.role !== 'hr' ||
        !matchedHr.active ||
        !hrPasswordValid
      ) {
        res.status(401).json({
          error: 'Username/NIP atau password HR tidak valid atau akun nonaktif.',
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
      res.json({ token, user });
    } catch (error) {
      handleRouteError(res, error, 'Gagal login ke portal.');
    }
  });

  // Verify Admin credentials before allowing logout on a locked HR terminal/session
  app.post('/api/auth/admin-logout-override', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const body = req.body as { username?: string; password?: string };
      const username =
        typeof body?.username === 'string' && body.username.trim()
          ? body.username.trim()
          : 'admin';
      const password = typeof body?.password === 'string' ? body.password : '';
      if (!password) {
        res.status(400).json({ error: 'Password Admin wajib diisi untuk logout.' });
        return;
      }

      const envPasscode = (process.env.ADMIN_PASSCODE || '').trim();
      let authorized = false;
      if (envPasscode && verifyEnvPasscode(password, envPasscode)) {
        authorized = true;
      }
      if (!authorized) {
        const lookup = await findHrAccountByUsername(username, headerUrl);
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

  app.post('/api/admin/change-password', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const headerUrl = req.sheetScriptUrlHeader;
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

      const currentAdmin = await findHrAccountByUsername('admin', headerUrl);
      if (currentAdmin && !verifyScryptHash(currentPassword, currentAdmin.passwordHash)) {
        res.status(401).json({ error: 'Password Admin saat ini tidak sesuai.' });
        return;
      }

      const adminHash = hashPassword(newPassword);
      await upsertHrAccountRecord(
        {
          id: currentAdmin?.id || 'admin_primary',
          username: 'admin',
          displayName: currentAdmin?.displayName || 'Administrator Utama',
          role: 'admin',
          passwordHash: adminHash,
          active: true,
          ownerUid: 'admin_primary',
        },
        headerUrl
      );
      broadcastChange('admin');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memperbarui password Admin.');
    }
  });

  // Admin-only: HR Accounts & Google Sheet Connector Config
  app.get('/api/admin/bootstrap', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const headerUrl = req.sheetScriptUrlHeader;
      const connector = await getConnectorStatus(headerUrl);
      const accounts = connector.connected ? await listHrAccounts(headerUrl) : [];
      res.json({
        hrAccounts: accounts,
        workspaceConfig: connector.workspaceConfig,
        connector,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat konfigurasi Admin.');
    }
  });

  app.post('/api/admin/hr-accounts', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const headerUrl = req.sheetScriptUrlHeader;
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

      const created = await upsertHrAccountRecord(
        {
          id,
          username: cleanUsername,
          displayName,
          role,
          passwordHash: hashPassword(password),
          active: true,
          ownerUid: req.session?.sub || 'admin_primary',
        },
        headerUrl
      );
      broadcastChange('admin');
      res.json({ account: created });
    } catch (error) {
      handleRouteError(res, error, 'Gagal membuat akun HR.');
    }
  });

  app.post('/api/admin/hr-from-employee', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        employeeId?: string;
        enabled?: boolean;
        customPassword?: string;
      };
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
      }
      const customPassword =
        typeof body?.customPassword === 'string' ? body.customPassword.trim() : '';
      if (customPassword && (customPassword.length < 4 || customPassword.length > 128)) {
        res.status(400).json({ error: 'Password HR minimal 4 karakter.' });
        return;
      }
      const result = await toggleEmployeeHrAccess(
        {
          employeeId,
          enabled: Boolean(body?.enabled),
          customPassword: customPassword || undefined,
          ownerUid: req.session?.sub || 'admin_primary',
          hashPassword,
        },
        req.sheetScriptUrlHeader
      );
      broadcastChange('admin');
      res.json({ ok: true, ...result });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memperbarui akses HR dari data pegawai.');
    }
  });

  app.patch('/api/admin/hr-accounts/:id/toggle', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { active?: boolean };
      const updated = await setHrAccountActiveStatus(
        req.params.id,
        Boolean(body?.active),
        req.sheetScriptUrlHeader
      );
      broadcastChange('admin');
      res.json({ account: updated });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengubah status akun HR.');
    }
  });

  app.delete('/api/admin/hr-accounts/:id', requireAdmin, async (req: AuthRequest, res) => {
    try {
      await deleteHrAccountRecord(req.params.id, req.sheetScriptUrlHeader);
      broadcastChange('admin');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menghapus akun HR.');
    }
  });

  app.patch(
    '/api/admin/workspace-config/auto-pull',
    requireAdmin,
    async (req: AuthRequest, res) => {
      try {
        const body = req.body as { autoPullEnabled?: boolean };
        const updated = await updateWorkspaceAutoPull(
          Boolean(body?.autoPullEnabled),
          req.sheetScriptUrlHeader
        );
        res.json({ workspaceConfig: updated });
      } catch (error) {
        handleRouteError(res, error, 'Gagal mengubah pengaturan sinkron otomatis.');
      }
    }
  );

  app.post('/api/admin/reset-all-sessions', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const nextEpoch = await rotateSessionEpoch(req.sheetScriptUrlHeader);
      broadcastChange('session_reset');
      res.json({ ok: true, sessionEpoch: nextEpoch });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mereset seluruh sesi aktif.');
    }
  });

  app.post('/api/admin/replace-all-sheet', requireAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        employees?: EmployeeRecord[];
        attendanceLogs?: AttendanceRecord[];
        assessments?: SavedAssessmentSession[];
        hrAccounts?: HrAccountCredential[];
        leaveRequests?: LeaveRequestRecord[];
      };
      const existingLeave = await listLeaveRequests(req.sheetScriptUrlHeader, true).catch(() => []);
      const clientLeave = Array.isArray(body?.leaveRequests) ? body.leaveRequests : [];
      const mergedLeaveMap = new Map<string, LeaveRequestRecord>();
      for (const r of existingLeave) mergedLeaveMap.set(r.id, r);
      for (const r of clientLeave) {
        if (r && typeof r.id === 'string') mergedLeaveMap.set(r.id, r);
      }
      const mergedLeave = Array.from(mergedLeaveMap.values());

      const snap = await replaceAllSheetData(
        {
          employees: Array.isArray(body?.employees) ? body.employees : [],
          attendanceLogs: Array.isArray(body?.attendanceLogs) ? body.attendanceLogs : [],
          assessments: Array.isArray(body?.assessments) ? body.assessments : [],
          hrAccounts: Array.isArray(body?.hrAccounts) ? body.hrAccounts : [],
          leaveRequests: mergedLeave,
        },
        req.sheetScriptUrlHeader
      );
      broadcastChange('all');
      res.json({
        ok: true,
        supportsSplitLeaveTabs: snap.supportsSplitLeaveTabs,
        warning: snap.supportsSplitLeaveTabs
          ? undefined
          : 'Pegawai, Absensi, Asesmen, dan Akun HR berhasil disinkronkan. Namun tab "Surat_Izin" dan "Dinas_Luar" belum terbuat karena Apps Script di Google Sheet Anda masih versi lama. Salin Script Code.gs terbaru → tempel di Ekstensi → Apps Script → Simpan → Terapkan → Kelola deployment → Edit (ikon pensil) → pilih "Versi baru" → Terapkan.',
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyinkronkan ulang seluruh data ke Google Sheet.');
    }
  });

  // Public non-sensitive Tap ID terminal endpoints (Google Sheet)
  app.get('/api/public/terminal-data', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const snap = await getPublicTerminalSnapshot(headerUrl);
      res.json(snap);
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat terminal absensi dari Google Sheet.');
    }
  });

  app.post('/api/public/clock-in', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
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

      const clockResult = await clockInTransactional(
        {
          logId,
          employeeId,
          tapMethod,
          rawTapSummary,
          dateStr,
          clockInIso: nowIso,
        },
        headerUrl
      );

      let hrAutoLogin: {
        token: string;
        user: {
          id: string;
          username: string;
          displayName: string;
          role: 'hr' | 'approver';
          approverTitle?: string;
        };
      } | null = null;
      try {
        const matchedAccess = await resolvePortalAutoLoginFromClockAction(
          employeeId,
          clockResult.snapshot,
          headerUrl
        );
        if (matchedAccess) {
          const user = {
            id: matchedAccess.accountId,
            username: matchedAccess.username,
            displayName: matchedAccess.displayName,
            role: matchedAccess.role,
            ...(matchedAccess.approverTitle
              ? { approverTitle: matchedAccess.approverTitle }
              : {}),
          };
          const token = signSessionToken({
            sub: user.id,
            username: user.username,
            displayName: user.displayName,
            role: user.role,
            ...(matchedAccess.approverTitle
              ? { approverTitle: matchedAccess.approverTitle }
              : {}),
            ver: matchedAccess.sessionEpoch,
          });
          hrAutoLogin = { token, user };
        }
      } catch {
        // Never block attendance confirmation if HR/approver lookup fails
      }

      broadcastChange('attendance');
      res.json({ ok: true, log: clockResult.log, hrAutoLogin });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Masuk.');
    }
  });

  app.post('/api/public/clock-out', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const body = req.body as { employeeId?: string; logId?: string };
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      if (!employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
      }
      const result = await clockOutTransactional(
        {
          employeeId,
          logId: typeof body?.logId === 'string' ? body.logId : undefined,
          clockOutIso: new Date().toISOString(),
        },
        headerUrl
      );

      let hrAutoLogin: {
        token: string;
        user: {
          id: string;
          username: string;
          displayName: string;
          role: 'hr' | 'approver';
          approverTitle?: string;
        };
      } | null = null;
      try {
        const matchedAccess = await resolvePortalAutoLoginFromClockAction(
          employeeId,
          result.snapshot,
          headerUrl
        );
        if (matchedAccess) {
          const user = {
            id: matchedAccess.accountId,
            username: matchedAccess.username,
            displayName: matchedAccess.displayName,
            role: matchedAccess.role,
            ...(matchedAccess.approverTitle
              ? { approverTitle: matchedAccess.approverTitle }
              : {}),
          };
          const token = signSessionToken({
            sub: user.id,
            username: user.username,
            displayName: user.displayName,
            role: user.role,
            ...(matchedAccess.approverTitle
              ? { approverTitle: matchedAccess.approverTitle }
              : {}),
            ver: matchedAccess.sessionEpoch,
          });
          hrAutoLogin = { token, user };
        }
      } catch {
        // Never block attendance confirmation if HR/approver lookup fails
      }

      broadcastChange('attendance');
      res.json({
        ok: true,
        log: result.log,
        weeklyDutyHours: result.weeklyDutyHours,
        hrAutoLogin,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Pulang.');
    }
  });

  app.get('/api/public/assessment-bank', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const questionBank = await getAssessmentQuestionBank(headerUrl);
      res.json({ ok: true, questionBank });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat bank soal asesmen.');
    }
  });

  app.post('/api/public/self-assessment', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const body = req.body as {
        employeeId?: string;
        nip?: string;
        assessmentId?: string;
        discResult?: DISCProfileResult;
        competencyScores?: CompetencyScores;
        recommendedDepartmentId?: DepartmentId | null;
      };
      if (
        !body?.employeeId ||
        !body?.nip ||
        !body?.discResult ||
        !body?.competencyScores
      ) {
        res.status(400).json({ error: 'Data asesmen mandiri tidak lengkap.' });
        return;
      }
      const assessmentId =
        typeof body.assessmentId === 'string' && body.assessmentId.trim()
          ? body.assessmentId.trim()
          : `asmt_self_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      const result = await submitSelfAssessmentTransactional(
        {
          employeeId: body.employeeId.trim(),
          nip: body.nip.trim(),
          assessmentId,
          discResult: body.discResult,
          competencyScores: body.competencyScores,
          recommendedDepartmentId: body.recommendedDepartmentId ?? null,
        },
        headerUrl
      );
      broadcastChange('all');
      res.json({ ok: true, ...result });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan hasil asesmen mandiri.');
    }
  });

  app.post('/api/public/employee-hr-auto-login', async (req, res) => {
    try {
      const headerUrl = extractSheetScriptUrlHeader(req.headers);
      const body = req.body as { employeeId?: string; nip?: string };
      const employeeId = typeof body?.employeeId === 'string' ? body.employeeId.trim() : '';
      const nip = typeof body?.nip === 'string' ? body.nip.trim() : '';
      if (!employeeId || !nip || employeeId.length > 120 || nip.length > 64) {
        res.status(400).json({ error: 'ID pegawai dan NIP wajib disertakan.' });
        return;
      }

      const matched = await findPortalAccessForEmployee(employeeId, nip, headerUrl);
      if (!matched) {
        res.json({ ok: true, isHr: false });
        return;
      }

      const user = {
        id: matched.accountId,
        username: matched.username,
        displayName: matched.displayName,
        role: matched.role,
        ...(matched.approverTitle ? { approverTitle: matched.approverTitle } : {}),
      };
      const token = signSessionToken({
        sub: user.id,
        username: user.username,
        displayName: user.displayName,
        role: user.role,
        ...(matched.approverTitle ? { approverTitle: matched.approverTitle } : {}),
        ver: matched.sessionEpoch,
      });
      res.json({ ok: true, isHr: true, token, user });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memeriksa akses HR pegawai.');
    }
  });

  // Authenticated HR & Admin Operational Data Endpoints (Google Sheet)
  app.get('/api/hr/workspace-data', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const forceRefresh = req.query.refresh === '1' || req.query.refresh === 'true';
      if (forceRefresh) {
        clearSnapshotCache();
      }
      const snap = await getWorkspaceSnapshot(req.sheetScriptUrlHeader, forceRefresh);
      res.json(snap);
    } catch (error) {
      handleRouteError(res, error, 'Gagal memuat data workspace SDM dari Google Sheet.');
    }
  });

  app.post('/api/hr/employee', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { mode?: 'create' | 'update'; employee?: EmployeeRecord };
      const emp = body?.employee;
      if (!emp || typeof emp.id !== 'string' || typeof emp.nip !== 'string') {
        res.status(400).json({ error: 'Data pegawai tidak valid.' });
        return;
      }
      const ownerUid = emp.ownerUid || req.session?.sub || 'admin_primary';
      const saved =
        body.mode === 'update'
          ? await updateEmployeeRecord({ ...emp, ownerUid }, req.sheetScriptUrlHeader)
          : await createEmployeeRecord({ ...emp, ownerUid }, req.sheetScriptUrlHeader);
      broadcastChange('employees');
      res.json({ ok: true, employee: saved });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan data pegawai ke Google Sheet.');
    }
  });

  app.delete('/api/hr/employee/:id', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      await deleteEmployeeRecord(req.params.id, req.sheetScriptUrlHeader);
      broadcastChange('employees');
      res.json({ ok: true });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menghapus pegawai dari Google Sheet.');
    }
  });

  app.post('/api/hr/employees/import', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { employees?: EmployeeRecord[] };
      if (!Array.isArray(body?.employees)) {
        res.status(400).json({ error: 'Data impor pegawai tidak valid.' });
        return;
      }
      const count = await batchImportEmployees(body.employees, req.sheetScriptUrlHeader);
      broadcastChange('employees');
      res.json({ ok: true, importedCount: count });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengimpor data pegawai ke Google Sheet.');
    }
  });

  app.post('/api/hr/employees/fetch-sheet-url', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { url?: string };
      const rawUrl = typeof body?.url === 'string' ? body.url.trim() : '';
      if (!rawUrl) {
        res.status(400).json({ error: 'Link Google Sheet / Excel wajib diisi.' });
        return;
      }

      let parsed: URL;
      try {
        parsed = new URL(rawUrl);
      } catch {
        res.status(400).json({ error: 'Format URL tidak valid. Pastikan diawali https://...' });
        return;
      }

      if (parsed.protocol !== 'https:') {
        res.status(400).json({ error: 'Link harus menggunakan HTTPS.' });
        return;
      }

      const host = parsed.hostname.toLowerCase();
      // Only allow trusted spreadsheet hosts to prevent SSRF
      let targetUrl = parsed.toString();
      const gsMatch = parsed.pathname.match(/\/spreadsheets\/d\/([a-zA-Z0-9_-]+)/);
      if (host === 'docs.google.com' && gsMatch) {
        const sheetId = gsMatch[1];
        const gidFromQuery = parsed.searchParams.get('gid');
        const gidFromHash = parsed.hash.match(/gid=(\d+)/)?.[1];
        const gid = gidFromQuery || gidFromHash || '';
        const exportUrl = new URL(`https://docs.google.com/spreadsheets/d/${sheetId}/export`);
        exportUrl.searchParams.set('format', 'csv');
        if (gid && /^\d+$/.test(gid)) {
          exportUrl.searchParams.set('gid', gid);
        }
        targetUrl = exportUrl.toString();
      } else if (host === 'docs.google.com' && parsed.pathname.includes('/spreadsheets/')) {
        // Published CSV links (e.g. /d/e/.../pub?output=csv)
        if (!parsed.searchParams.has('output')) {
          parsed.searchParams.set('output', 'csv');
          targetUrl = parsed.toString();
        }
      } else if (host === 'raw.githubusercontent.com' || host === 'drive.google.com') {
        if (host === 'drive.google.com') {
          const driveMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]+)/);
          const idParam = parsed.searchParams.get('id');
          const fileId = driveMatch?.[1] || idParam;
          if (!fileId) {
            res.status(400).json({ error: 'Format link Google Drive tidak dikenali.' });
            return;
          }
          targetUrl = `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileId)}`;
        }
      } else {
        res.status(400).json({
          error:
            'Gunakan link Google Sheets (docs.google.com/spreadsheets/...), Google Drive file Excel, atau raw GitHub CSV. Atau upload file Excel (.xlsx/.csv) langsung dari komputer.',
        });
        return;
      }

      const fetchRes = await fetch(targetUrl, {
        method: 'GET',
        redirect: 'follow',
        signal: AbortSignal.timeout(15000),
      });

      if (!fetchRes.ok) {
        res.status(400).json({
          error: `Gagal mengunduh file dari link (HTTP ${fetchRes.status}). Pastikan akses Google Sheet disetel ke "Siapa saja yang memiliki link dapat melihat (Viewer)".`,
        });
        return;
      }

      const arrayBuf = await fetchRes.arrayBuffer();
      if (arrayBuf.byteLength > 2 * 1024 * 1024) {
        res.status(400).json({ error: 'Ukuran file terlalu besar (maksimal 2 MB).' });
        return;
      }

      const contentType = (fetchRes.headers.get('content-type') || '').toLowerCase();
      const headText = Buffer.from(arrayBuf.slice(0, 300)).toString('utf8').trim();
      if (
        contentType.includes('text/html') ||
        headText.startsWith('<!DOCTYPE') ||
        headText.startsWith('<html')
      ) {
        res.status(400).json({
          error:
            'Link mengembalikan halaman login Google. Pastikan akses berbagi Google Sheet diubah ke: "Siapa saja yang memiliki link (Anyone with the link) → Pengakses lihat-saja (Viewer)".',
        });
        return;
      }

      const base64 = Buffer.from(arrayBuf).toString('base64');
      const isBinaryExcel =
        contentType.includes('spreadsheetml') ||
        contentType.includes('ms-excel') ||
        arrayBuf.byteLength >= 2 &&
          new Uint8Array(arrayBuf)[0] === 0x50 &&
          new Uint8Array(arrayBuf)[1] === 0x4b;

      res.json({
        ok: true,
        fileName: isBinaryExcel ? 'sheet_import.xlsx' : 'sheet_import.csv',
        contentType,
        isBinaryExcel,
        base64,
        resolvedUrl: targetUrl,
      });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mengambil file Excel/CSV dari link yang diberikan.');
    }
  });

  app.post('/api/hr/assessment', requireHrOrAdmin, async (req: AuthRequest, res) => {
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
      const ownerUid = req.session?.sub || 'admin_primary';
      const assessment = await saveAssessmentTransactional(
        {
          ...body,
          ownerUid,
        },
        req.sheetScriptUrlHeader
      );
      broadcastChange('assessments');
      res.json({ ok: true, assessment });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan hasil asesmen ke Google Sheet.');
    }
  });

  app.post('/api/hr/assessment-bank', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as {
        competencyQuestions?: unknown;
        discBlocks?: unknown;
        resetToDefault?: boolean;
      };
      const questionBank = await saveAssessmentQuestionBank(
        {
          competencyQuestions: body?.competencyQuestions,
          discBlocks: body?.discBlocks,
          resetToDefault: Boolean(body?.resetToDefault),
        },
        req.sheetScriptUrlHeader
      );
      broadcastChange('all');
      res.json({ ok: true, questionBank });
    } catch (error) {
      handleRouteError(res, error, 'Gagal menyimpan perubahan bank soal asesmen.');
    }
  });

  app.patch('/api/hr/employee/:id/assessment-retake', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { allowed?: boolean };
      const updated = await setEmployeeAssessmentRetakePermission(
        req.params.id,
        Boolean(body?.allowed),
        req.sheetScriptUrlHeader
      );
      broadcastChange('all');
      res.json({ ok: true, employee: updated });
    } catch (error) {
      handleRouteError(res, error, 'Gagal memperbarui izin asesmen ulang pegawai.');
    }
  });

  app.post('/api/hr/clock-in', requireHrOrAdmin, async (req: AuthRequest, res) => {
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
      const clockResult = await clockInTransactional(
        {
          logId: body.logId || `att_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          employeeId: body.employeeId,
          tapMethod: body.tapMethod || 'manual_hr',
          rawTapSummary: body.rawTapSummary || 'Absen Masuk HR',
          dateStr,
          clockInIso: nowIso,
        },
        req.sheetScriptUrlHeader
      );
      broadcastChange('attendance');
      res.json({ ok: true, log: clockResult.log });
    } catch (error) {
      handleRouteError(res, error, 'Gagal mencatat Absen Masuk.');
    }
  });

  app.post('/api/hr/clock-out', requireHrOrAdmin, async (req: AuthRequest, res) => {
    try {
      const body = req.body as { employeeId?: string; logId?: string };
      if (!body?.employeeId) {
        res.status(400).json({ error: 'ID pegawai wajib disertakan.' });
        return;
      }
      const result = await clockOutTransactional(
        {
          employeeId: body.employeeId,
          logId: body.logId,
          clockOutIso: new Date().toISOString(),
        },
        req.sheetScriptUrlHeader
      );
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

      const ai = getGeminiClient();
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
    const { createServer: createViteServer } = await import('vite');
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
    console.log(`Server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
