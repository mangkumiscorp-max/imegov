import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  CheckCircle2,
  Copy,
  FileText,
  LogOut,
  Send,
  ShieldCheck,
  X,
} from 'lucide-react';
import { DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import { EmployeeRecord } from '../types/hr';
import { getIndonesiaDateString } from '../utils/indonesiaTime';

interface DiscordUserProfile {
  id: string;
  username: string;
  globalName: string | null;
  avatarUrl: string | null;
}

interface DiscordStatusResponse {
  connected: boolean;
  oauthConfigured: boolean;
  webhooksConfigured: {
    izin: boolean;
    dinasLuar: boolean;
  };
  user: DiscordUserProfile | null;
}

interface DiscordLeaveModalProps {
  open: boolean;
  onClose: () => void;
  employees: EmployeeRecord[];
  initialEmployee?: EmployeeRecord | null;
  initialTab?: 'izin' | 'dinas_luar';
}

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

function formatDateYmdId(ymd: string): string {
  const m = ymd.trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return ymd.trim() || '-';
  const monthName = INDONESIAN_MONTHS[Number(m[2]) - 1];
  if (!monthName) return ymd.trim();
  return `${Number(m[3])} ${monthName} ${Number(m[1])}`;
}

function formatDateRangeId(startYmd: string, endYmd?: string): string {
  const start = startYmd.trim();
  const end = (endYmd || '').trim();
  if (!start) return '-';
  if (!end || end === start) return formatDateYmdId(start);
  const s = start.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const e = end.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!s || !e) return `${formatDateYmdId(start)} - ${formatDateYmdId(end)}`;
  const sY = Number(s[1]);
  const sM = Number(s[2]) - 1;
  const sD = Number(s[3]);
  const eY = Number(e[1]);
  const eM = Number(e[2]) - 1;
  const eD = Number(e[3]);
  if (sY === eY && sM === eM) {
    return `${sD} - ${eD} ${INDONESIAN_MONTHS[sM]} ${sY}`;
  }
  if (sY === eY) {
    return `${sD} ${INDONESIAN_MONTHS[sM]} - ${eD} ${INDONESIAN_MONTHS[eM]} ${sY}`;
  }
  return `${sD} ${INDONESIAN_MONTHS[sM]} ${sY} - ${eD} ${INDONESIAN_MONTHS[eM]} ${eY}`;
}

function buildJobTitleFromEmployee(emp: EmployeeRecord): string {
  const rankTitle = RANK_MAP[emp.rankId]?.title ?? emp.rankId;
  const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
  return dept ? `${rankTitle} ${dept.name}` : rankTitle;
}

function isTrustedOAuthOrigin(origin: string): boolean {
  return origin === window.location.origin;
}

function sanitizePreviewLine(value: string): string {
  return value.replace(/```/g, "'''").replace(/\r?\n/g, ' ').trim();
}

export const DiscordLeaveModal: React.FC<DiscordLeaveModalProps> = ({
  open,
  onClose,
  employees,
  initialEmployee = null,
  initialTab = 'izin',
}) => {
  const todayYmd = useMemo(() => getIndonesiaDateString(Date.now()), []);

  const [formType, setFormType] = useState<'izin' | 'dinas_luar'>(initialTab);
  const [statusLoading, setStatusLoading] = useState(false);
  const [status, setStatus] = useState<DiscordStatusResponse>({
    connected: false,
    oauthConfigured: true,
    webhooksConfigured: { izin: true, dinasLuar: true },
    user: null,
  });

  const [connecting, setConnecting] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [copiedCallback, setCopiedCallback] = useState(false);
  const popupRef = useRef<Window | null>(null);
  const pollTimerRef = useRef<number | null>(null);
  const wasOpenRef = useRef(false);
  const autoFilledNameRef = useRef(false);
  const initialEmployeeRef = useRef<EmployeeRecord | null>(initialEmployee);

  useEffect(() => {
    initialEmployeeRef.current = initialEmployee;
  }, [initialEmployee]);

  // Form fields
  const [selectedEmpId, setSelectedEmpId] = useState<string>('');
  const [employeeName, setEmployeeName] = useState<string>('');
  const [jobTitle, setJobTitle] = useState<string>('');
  const [startDate, setStartDate] = useState<string>(todayYmd);
  const [endDate, setEndDate] = useState<string>('');
  const [reasonIc, setReasonIc] = useState<string>('');
  const [reasonOoc, setReasonOoc] = useState<string>('');
  const [location, setLocation] = useState<string>('');
  const [notes, setNotes] = useState<string>('');

  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const callbackUrl = useMemo(() => {
    if (typeof window === 'undefined') return '/auth/callback';
    return `${window.location.origin}/auth/callback`;
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      window.clearInterval(pollTimerRef.current);
      pollTimerRef.current = null;
    }
  }, []);

  const fetchDiscordStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const resp = await fetch('/api/discord/status', {
        credentials: 'include',
        cache: 'no-store',
      });
      if (!resp.ok) return;
      const data = (await resp.json()) as DiscordStatusResponse;
      setStatus(data);
    } catch {
      // Ignore transient network errors on status check
    } finally {
      setStatusLoading(false);
    }
  }, []);

  // Reset form defaults & fetch status STRICTLY ONCE when modal transitions closed -> open.
  // Never reset on background employee list refreshes while the user is typing!
  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      autoFilledNameRef.current = false;
      stopPolling();
      return;
    }
    if (wasOpenRef.current) {
      return;
    }
    wasOpenRef.current = true;
    autoFilledNameRef.current = false;

    setFormType(initialTab);
    setFeedback(null);
    setStartDate(getIndonesiaDateString(Date.now()));
    setEndDate('');
    setReasonIc('');
    setReasonOoc('');
    setLocation('');
    setNotes('');
    const emp = initialEmployeeRef.current;
    if (emp) {
      setSelectedEmpId(emp.id);
      setEmployeeName(emp.fullName);
      setJobTitle(buildJobTitleFromEmployee(emp));
      autoFilledNameRef.current = true;
    } else {
      setSelectedEmpId('');
      setEmployeeName('');
      setJobTitle('');
    }
    void fetchDiscordStatus();
  }, [open, initialTab, fetchDiscordStatus, stopPolling]);

  // Autofill name once if connected to Discord and user has not typed/cleared yet
  useEffect(() => {
    if (
      open &&
      status.connected &&
      status.user &&
      !autoFilledNameRef.current &&
      !employeeName.trim()
    ) {
      setEmployeeName(status.user.globalName || status.user.username);
      autoFilledNameRef.current = true;
    }
  }, [open, status.connected, status.user, employeeName]);

  // Listen strictly to exact same-origin postMessage from the Discord OAuth popup
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      if (!isTrustedOAuthOrigin(event.origin)) return;
      if (!popupRef.current || event.source !== popupRef.current) return;

      const data = event.data as { type?: string; error?: string } | null;
      if (data?.type === 'OAUTH_AUTH_SUCCESS') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setFeedback({
          type: 'success',
          message: 'Akun Discord berhasil terhubung. Silakan isi dan kirim formulir.',
        });
        void fetchDiscordStatus();
      } else if (data?.type === 'OAUTH_AUTH_ERROR') {
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        setFeedback({
          type: 'error',
          message: data.error || 'Gagal menghubungkan akun Discord.',
        });
      }
    };
    window.addEventListener('message', handleMessage);
    return () => {
      window.removeEventListener('message', handleMessage);
      stopPolling();
    };
  }, [fetchDiscordStatus, stopPolling]);

  const handleConnectDiscord = async () => {
    setFeedback(null);
    setConnecting(true);
    try {
      const resp = await fetch('/api/discord/url', { credentials: 'include' });
      const data = (await resp.json().catch(() => ({}))) as {
        url?: string;
        error?: string;
      };
      if (!resp.ok || !data.url) {
        throw new Error(
          data.error || 'Gagal menyiapkan link login Discord dari server.'
        );
      }

      // Open Discord provider URL directly (never a container route)
      const popup = window.open(data.url, 'oauth_popup', 'width=600,height=720');
      if (!popup) {
        setConnecting(false);
        setFeedback({
          type: 'error',
          message:
            'Browser memblokir jendela popup. Izinkan popup untuk situs ini lalu coba lagi.',
        });
        return;
      }

      popupRef.current = popup;
      stopPolling();
      pollTimerRef.current = window.setInterval(async () => {
        if (!popup.closed) return;
        stopPolling();
        popupRef.current = null;
        setConnecting(false);
        // Re-check session status in case COOP severed window.opener
        try {
          const stResp = await fetch('/api/discord/status', {
            credentials: 'include',
            cache: 'no-store',
          });
          if (stResp.ok) {
            const stData = (await stResp.json()) as DiscordStatusResponse;
            setStatus(stData);
          }
        } catch {
          // Ignore transient polling error
        }
      }, 500);
    } catch (err) {
      setConnecting(false);
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Tidak dapat memulai login Discord.',
      });
    }
  };

  const handleLogoutDiscord = async () => {
    setLoggingOut(true);
    setFeedback(null);
    try {
      const resp = await fetch('/api/discord/logout', {
        method: 'POST',
        credentials: 'include',
      });
      if (resp.ok) {
        setStatus((prev) => ({ ...prev, connected: false, user: null }));
        setFeedback({
          type: 'success',
          message: 'Koneksi akun Discord berhasil diputuskan.',
        });
      }
    } finally {
      setLoggingOut(false);
    }
  };

  const handleCopyCallbackUrl = async () => {
    try {
      await navigator.clipboard.writeText(callbackUrl);
      setCopiedCallback(true);
      window.setTimeout(() => setCopiedCallback(false), 2000);
    } catch {
      // Fallback ignored
    }
  };

  const handleSelectEmployee = (empId: string) => {
    setSelectedEmpId(empId);
    const emp = employees.find((e) => e.id === empId);
    if (!emp) return;
    if (formType === 'dinas_luar' && employeeName.trim()) {
      const existing = employeeName
        .split(',')
        .map((n) => n.trim())
        .filter(Boolean);
      const firstName = emp.fullName.trim();
      if (!existing.some((n) => n.toLowerCase() === firstName.toLowerCase())) {
        setEmployeeName([...existing, firstName].join(', '));
      }
      setSelectedEmpId('');
    } else {
      setEmployeeName(emp.fullName);
    }
    setJobTitle(buildJobTitleFromEmployee(emp));
  };

  const previewLines = useMemo(() => {
    const nama = sanitizePreviewLine(employeeName) || '-';
    const jabatan = sanitizePreviewLine(jobTitle) || '-';
    const tanggal = sanitizePreviewLine(formatDateRangeId(startDate, endDate)) || '-';

    if (formType === 'izin') {
      return [
        `Nama       : ${nama}`,
        `Jabatan    : ${jabatan}`,
        `Tanggal    : ${tanggal}`,
        `Alasan IC  : ${sanitizePreviewLine(reasonIc) || '-'}`,
        `Alasan OOC : ${sanitizePreviewLine(reasonOoc) || '-'}`,
      ].join('\n');
    }

    return [
      `Nama             : ${nama}`,
      `Tujuan Lokasi    : ${sanitizePreviewLine(location) || '-'}`,
      `Tujuan kunjungan : ${sanitizePreviewLine(reasonIc) || '-'}`,
    ].join('\n');
  }, [employeeName, jobTitle, startDate, endDate, formType, reasonIc, reasonOoc, location]);

  const activeWebhookReady =
    formType === 'izin'
      ? status.webhooksConfigured.izin
      : status.webhooksConfigured.dinasLuar;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setFeedback(null);

    if (!status.connected) {
      setFeedback({
        type: 'error',
        message: 'Silakan login dengan Discord terlebih dahulu.',
      });
      return;
    }

    if (!employeeName.trim() || !reasonIc.trim()) {
      setFeedback({
        type: 'error',
        message: 'Lengkapi seluruh kolom wajib terlebih dahulu.',
      });
      return;
    }
    if (formType === 'izin' && (!jobTitle.trim() || !startDate.trim())) {
      setFeedback({
        type: 'error',
        message: 'Jabatan dan tanggal mulai wajib diisi untuk Surat Izin.',
      });
      return;
    }
    if (formType === 'izin' && !reasonOoc.trim()) {
      setFeedback({
        type: 'error',
        message: 'Alasan OOC wajib diisi untuk Surat Izin.',
      });
      return;
    }
    if (formType === 'dinas_luar' && !location.trim()) {
      setFeedback({
        type: 'error',
        message: 'Tujuan Lokasi wajib diisi untuk Form Dinas Luar.',
      });
      return;
    }
    if (formType === 'izin' && endDate && endDate < startDate) {
      setFeedback({
        type: 'error',
        message: 'Tanggal selesai tidak boleh sebelum tanggal mulai.',
      });
      return;
    }

    setSubmitting(true);
    try {
      const resp = await fetch('/api/discord/submit-form', {
        method: 'POST',
        credentials: 'include',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          type: formType,
          employeeName: employeeName.trim(),
          jobTitle: formType === 'izin' ? jobTitle.trim() : jobTitle.trim() || 'Dinas Luar',
          startDate: startDate.trim() || getIndonesiaDateString(Date.now()),
          endDate: formType === 'izin' ? endDate.trim() || undefined : undefined,
          reasonIc: reasonIc.trim(),
          reasonOoc: formType === 'izin' ? reasonOoc.trim() : undefined,
          location: formType === 'dinas_luar' ? location.trim() : undefined,
          notes: formType === 'dinas_luar' ? notes.trim() || undefined : undefined,
        }),
      });
      const data = (await resp.json().catch(() => ({}))) as {
        ok?: boolean;
        error?: string;
        sentBy?: string;
      };
      if (!resp.ok || !data.ok) {
        if (resp.status === 401) {
          setStatus((prev) => ({ ...prev, connected: false, user: null }));
        }
        throw new Error(data.error || 'Gagal mengirim formulir ke Discord.');
      }

      setFeedback({
        type: 'success',
        message:
          formType === 'izin'
            ? `Surat Izin atas nama ${employeeName.trim()} berhasil dikirim otomatis ke channel #surat-izin!`
            : `Form Dinas Luar atas nama ${employeeName.trim()} berhasil dikirim otomatis ke channel #form-dinas-luar!`,
      });
      setReasonIc('');
      setReasonOoc('');
      setLocation('');
      setNotes('');
      setEndDate('');
    } catch (err) {
      setFeedback({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat mengirim ke Discord.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 bg-[#111113]/75 dark:bg-black/80 backdrop-blur-xs overflow-y-auto flex items-start sm:items-center justify-center p-3 sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="discord-leave-modal-title"
        className="w-full max-w-2xl my-auto bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000]"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0">
            <div className="w-10 h-10 bg-[#5865F2] border border-[#111113] dark:border-[#3B4659] text-white flex items-center justify-center shrink-0">
              <Send className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="v1-label">Integrasi Discord Pemerintah San Andreas</div>
              <h2
                id="discord-leave-modal-title"
                className="text-lg sm:text-xl font-bold text-[#111113] dark:text-[#F3F1EC] leading-tight"
              >
                Surat Izin &amp; Dinas Luar
              </h2>
              <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-0.5">
                Login akun Discord untuk mengirim formulir langsung ke channel{' '}
                <span className="font-mono font-bold">#surat-izin</span> atau{' '}
                <span className="font-mono font-bold">#form-dinas-luar</span>.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup modal"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5 max-h-[82vh] overflow-y-auto">
          {/* Discord Account Connection Box */}
          <div className="p-3.5 sm:p-4 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-3">
              {status.connected && status.user ? (
                <div className="flex items-center gap-3 min-w-0">
                  {status.user.avatarUrl && (
                    <img
                      src={status.user.avatarUrl}
                      alt={status.user.globalName || status.user.username}
                      className="w-10 h-10 rounded-full border-2 border-[#5865F2] shrink-0 object-cover"
                    />
                  )}
                  <div className="min-w-0">
                    <div className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase text-emerald-700 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5" />
                      Discord Terhubung
                    </div>
                    <div className="text-sm font-bold text-[#111113] dark:text-[#F3F1EC] truncate">
                      {status.user.globalName || status.user.username}
                    </div>
                    <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 truncate">
                      @{status.user.username}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-0.5 min-w-0">
                  <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-[#5865F2] dark:text-indigo-300">
                    Wajib Autentikasi Discord
                  </div>
                  <div className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80">
                    {statusLoading
                      ? 'Memeriksa sesi Discord...'
                      : 'Hubungkan akun Discord Anda sebelum mengisi & mengirim surat izin atau dinas luar.'}
                  </div>
                </div>
              )}

              {status.connected ? (
                <button
                  type="button"
                  disabled={loggingOut}
                  onClick={() => void handleLogoutDiscord()}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[11px] font-bold uppercase text-[#b91c1c] dark:text-red-400 hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
                >
                  <LogOut className="w-3.5 h-3.5" />
                  {loggingOut ? 'Memutuskan...' : 'Putuskan'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={connecting || !status.oauthConfigured}
                  onClick={() => void handleConnectDiscord()}
                  className="min-h-[42px] inline-flex items-center justify-center gap-2 px-4 py-2 bg-[#5865F2] text-white border border-[#111113] dark:border-indigo-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#4752C4] transition-colors cursor-pointer disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  {connecting ? 'Membuka Discord...' : 'Login dengan Discord'}
                </button>
              )}
            </div>

            {!status.oauthConfigured && (
              <div className="p-3 bg-[#fff7ed] dark:bg-amber-950/40 border border-[#d35400] dark:border-amber-700 text-[11px] space-y-2 text-[#111113] dark:text-amber-100">
                <div className="font-bold flex items-center gap-1.5 text-[#d35400] dark:text-[#fb923c]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  Discord OAuth Belum Diatur di Settings &gt; Secrets
                </div>
                <p className="leading-relaxed">
                  Admin perlu menambahkan <code className="font-mono font-bold">DISCORD_CLIENT_ID</code> dan{' '}
                  <code className="font-mono font-bold">DISCORD_CLIENT_SECRET</code> di{' '}
                  <strong>Settings &gt; Secrets</strong>, serta mendaftarkan Redirect URI berikut di Discord Developer Portal:
                </p>
                <div className="flex items-center gap-2">
                  <code className="flex-1 px-2 py-1.5 bg-white dark:bg-[#161B22] border border-[#111113]/40 dark:border-[#3B4659] font-mono text-[10px] truncate">
                    {callbackUrl}
                  </code>
                  <button
                    type="button"
                    onClick={() => void handleCopyCallbackUrl()}
                    className="min-h-[30px] px-2.5 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase inline-flex items-center gap-1 cursor-pointer hover:bg-[#111113] hover:text-white"
                  >
                    <Copy className="w-3 h-3" />
                    {copiedCallback ? 'Disalin' : 'Salin'}
                  </button>
                </div>
              </div>
            )}

            {status.oauthConfigured && !activeWebhookReady && (
              <div className="p-2.5 bg-[#fff7ed] dark:bg-amber-950/40 border border-[#d35400] dark:border-amber-700 font-mono text-[11px] text-[#111113] dark:text-amber-200 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0 mt-0.5" />
                <span>
                  Webhook channel{' '}
                  <strong>
                    {formType === 'izin' ? '#surat-izin' : '#form-dinas-luar'}
                  </strong>{' '}
                  belum diisi (
                  <code className="font-bold">
                    {formType === 'izin'
                      ? 'DISCORD_WEBHOOK_IZIN'
                      : 'DISCORD_WEBHOOK_DINAS_LUAR'}
                  </code>{' '}
                  di Settings &gt; Secrets).
                </span>
              </div>
            )}
          </div>

          {/* Form Type Switcher */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => {
                setFormType('izin');
                setFeedback(null);
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
                formType === 'izin'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#252D3B]'
              }`}
            >
              <FileText className="w-4 h-4" />
              1. Surat Izin
            </button>
            <button
              type="button"
              onClick={() => {
                setFormType('dinas_luar');
                setFeedback(null);
              }}
              className={`min-h-[44px] flex items-center justify-center gap-2 px-4 py-2.5 border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
                formType === 'dinas_luar'
                  ? 'bg-[#111113] dark:bg-[#ea6c1f] text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                  : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#252D3B]'
              }`}
            >
              <Briefcase className="w-4 h-4" />
              2. Dinas Luar
            </button>
          </div>

          {/* Form */}
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {employees.length > 0 && (
              <div>
                <label className="v1-label block mb-1" htmlFor="dc-emp-picker">
                  {formType === 'dinas_luar'
                    ? 'Tambah Nama Pegawai dari Daftar (Opsional — bisa pilih lebih dari 1)'
                    : 'Pilih Data Pegawai (Opsional — Isi Otomatis Nama & Jabatan)'}
                </label>
                <select
                  id="dc-emp-picker"
                  value={selectedEmpId}
                  onChange={(e) => handleSelectEmployee(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                >
                  <option value="">
                    {formType === 'dinas_luar'
                      ? '-- Pilih pegawai untuk ditambahkan ke daftar Nama --'
                      : '-- Pilih dari daftar pegawai atau ketik manual --'}
                  </option>
                  {employees.map((emp) => (
                    <option key={emp.id} value={emp.id}>
                      {emp.fullName} ({emp.nip}) — {RANK_MAP[emp.rankId]?.title ?? emp.rankId}
                    </option>
                  ))}
                </select>
              </div>
            )}

            {formType === 'izin' ? (
              <>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-nama">
                      Nama *
                    </label>
                    <input
                      id="dc-nama"
                      type="text"
                      required
                      maxLength={100}
                      value={employeeName}
                      onChange={(e) => setEmployeeName(e.target.value)}
                      placeholder="Contoh: Icor Dinata"
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-jabatan">
                      Jabatan *
                    </label>
                    <input
                      id="dc-jabatan"
                      type="text"
                      required
                      maxLength={140}
                      value={jobTitle}
                      onChange={(e) => setJobTitle(e.target.value)}
                      placeholder="Contoh: Senior Staff Division of Health Service"
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-start">
                      Tanggal Mulai *
                    </label>
                    <input
                      id="dc-start"
                      type="date"
                      required
                      value={startDate}
                      onChange={(e) => setStartDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-end">
                      Tanggal Selesai (Opsional)
                    </label>
                    <input
                      id="dc-end"
                      type="date"
                      min={startDate}
                      value={endDate}
                      onChange={(e) => setEndDate(e.target.value)}
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                </div>

                <div className="space-y-3">
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-reason-ic">
                      Alasan IC *
                    </label>
                    <input
                      id="dc-reason-ic"
                      type="text"
                      required
                      maxLength={400}
                      value={reasonIc}
                      onChange={(e) => setReasonIc(e.target.value)}
                      placeholder="Contoh: Liburan / demam tinggi"
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                  <div>
                    <label className="v1-label block mb-1" htmlFor="dc-reason-ooc">
                      Alasan OOC *
                    </label>
                    <input
                      id="dc-reason-ooc"
                      type="text"
                      required
                      maxLength={400}
                      value={reasonOoc}
                      onChange={(e) => setReasonOoc(e.target.value)}
                      placeholder="Contoh: Keluar kota / lembur kerja"
                      className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                    />
                  </div>
                </div>
              </>
            ) : (
              <div className="space-y-3">
                <div>
                  <label className="v1-label block mb-1" htmlFor="dc-nama">
                    Nama * (Pisahkan dengan koma jika lebih dari 1 orang)
                  </label>
                  <input
                    id="dc-nama"
                    type="text"
                    required
                    maxLength={200}
                    value={employeeName}
                    onChange={(e) => setEmployeeName(e.target.value)}
                    placeholder="Contoh: Aura, Genji, Luna"
                    className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>
                <div>
                  <label className="v1-label block mb-1" htmlFor="dc-location">
                    Tujuan Lokasi *
                  </label>
                  <input
                    id="dc-location"
                    type="text"
                    required
                    maxLength={200}
                    value={location}
                    onChange={(e) => setLocation(e.target.value)}
                    placeholder="Contoh: Kepolisian"
                    className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>
                <div>
                  <label className="v1-label block mb-1" htmlFor="dc-purpose">
                    Tujuan kunjungan *
                  </label>
                  <input
                    id="dc-purpose"
                    type="text"
                    required
                    maxLength={400}
                    value={reasonIc}
                    onChange={(e) => setReasonIc(e.target.value)}
                    placeholder="Contoh: Klarifikasi data warga"
                    className="w-full min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                  />
                </div>
              </div>
            )}

            {/* Live Discord Format Preview */}
            <div className="space-y-1.5">
              <div className="v1-label">
                Pratinjau Otomatis di Discord ({formType === 'izin' ? '#surat-izin' : '#form-dinas-luar'})
              </div>
              <div className="bg-[#313338] border border-[#1E1F22] p-3.5 rounded-sm space-y-2 text-left">
                <div className="flex items-center gap-2">
                  {status.user?.avatarUrl ? (
                    <img
                      src={status.user.avatarUrl}
                      alt="Avatar"
                      className="w-6 h-6 rounded-full object-cover"
                    />
                  ) : (
                    <span className="w-6 h-6 rounded-full bg-[#5865F2] inline-flex items-center justify-center text-white text-[10px] font-bold">
                      G
                    </span>
                  )}
                  <span className="text-xs font-bold text-[#F23F43]">
                    GOV -{' '}
                    {sanitizePreviewLine(employeeName.split(',')[0] || '') || 'Nama Pegawai'}
                  </span>
                </div>
                <pre className="bg-[#2B2D31] border border-[#1E1F22] text-[#DBDEE1] font-mono text-[11px] leading-relaxed p-3 overflow-x-auto whitespace-pre">
                  {previewLines}
                </pre>
                {formType === 'dinas_luar' && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/20 text-[#FA777C] font-sans text-[11px] font-semibold">
                      @Head of Ministry (Gov)
                    </span>
                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/20 text-[#FA777C] font-sans text-[11px] font-semibold">
                      @Head of Oversight (Gov)
                    </span>
                    <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/20 text-[#FA777C] font-sans text-[11px] font-semibold">
                      @Secretary (Gov)
                    </span>
                  </div>
                )}
              </div>
            </div>

            {feedback && (
              <div
                className={`p-3 border-2 text-xs font-mono flex items-start gap-2 ${
                  feedback.type === 'success'
                    ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
                    : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
                }`}
              >
                {feedback.type === 'success' ? (
                  <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span>{feedback.message}</span>
              </div>
            )}

            <div className="flex flex-col-reverse sm:flex-row sm:justify-end gap-2.5 pt-1">
              <button
                type="button"
                onClick={onClose}
                className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={submitting || !status.connected}
                className="min-h-[44px] inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#5865F2] text-white border border-[#111113] dark:border-indigo-400 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#4752C4] transition-colors cursor-pointer disabled:opacity-45"
              >
                <Send className="w-4 h-4" />
                {submitting
                  ? 'Mengirim ke Discord...'
                  : formType === 'izin'
                  ? 'Kirim ke #surat-izin'
                  : 'Kirim ke #form-dinas-luar'}
              </button>
            </div>
          </form>
        </div>
      </div>
    </div>
  );
};
