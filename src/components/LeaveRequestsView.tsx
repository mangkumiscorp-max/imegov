import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Briefcase,
  Check,
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  FileText,
  RefreshCw,
  Search,
  Send,
  X,
  XCircle,
} from 'lucide-react';
import {
  LeaveRequestRecord,
  LeaveRequestStatus,
  LeaveRequestType,
} from '../types/hr';
import { formatIndonesiaDateFull, formatIndonesiaTimeShort } from '../utils/indonesiaTime';

interface LeaveRequestsViewProps {
  leaveRequests: LeaveRequestRecord[];
  botTokenConfigured: boolean;
  botUsername?: string;
  botInviteUrl?: string;
  discordSynced?: boolean;
  missingMessageContentCount?: number;
  discordSyncWarning?: string;
  loading: boolean;
  onRefresh: () => Promise<void>;
  onSyncToSheet: () => Promise<{
    ok: boolean;
    tabSynced?: boolean;
    count?: number;
    tabWarning?: string;
    error?: string;
  }>;
  onDecide: (
    id: string,
    decision: 'approved' | 'rejected',
    note: string,
    fallbackRecord?: LeaveRequestRecord
  ) => Promise<{
    ok: boolean;
    discordSyncMode?: 'reaction' | 'message_edit' | 'none';
    discordWarning?: string;
  }>;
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
  if (sY === eY && sM === eM) return `${sD} - ${eD} ${INDONESIAN_MONTHS[sM]} ${sY}`;
  if (sY === eY) return `${sD} ${INDONESIAN_MONTHS[sM]} - ${eD} ${INDONESIAN_MONTHS[eM]} ${sY}`;
  return `${sD} ${INDONESIAN_MONTHS[sM]} ${sY} - ${eD} ${INDONESIAN_MONTHS[eM]} ${eY}`;
}

export const LeaveRequestsView: React.FC<LeaveRequestsViewProps> = ({
  leaveRequests,
  botTokenConfigured,
  botUsername,
  botInviteUrl,
  discordSynced = false,
  missingMessageContentCount = 0,
  discordSyncWarning,
  loading,
  onRefresh,
  onSyncToSheet,
  onDecide,
}) => {
  const [statusFilter, setStatusFilter] = useState<'all' | LeaveRequestStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | LeaveRequestType>('all');
  const [search, setSearch] = useState('');
  const [noteDrafts, setNoteDrafts] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [syncingSheet, setSyncingSheet] = useState(false);
  const [banner, setBanner] = useState<{
    type: 'success' | 'warning' | 'error';
    message: string;
  } | null>(null);

  const counts = useMemo(() => {
    let pending = 0;
    let approved = 0;
    let rejected = 0;
    for (const r of leaveRequests) {
      if (r.status === 'pending') pending += 1;
      else if (r.status === 'approved') approved += 1;
      else if (r.status === 'rejected') rejected += 1;
    }
    return { pending, approved, rejected };
  }, [leaveRequests]);

  const filteredRequests = useMemo(() => {
    const q = search.trim().toLowerCase();
    return leaveRequests.filter((item) => {
      if (statusFilter !== 'all' && item.status !== statusFilter) return false;
      if (typeFilter !== 'all' && item.type !== typeFilter) return false;
      if (q) {
        const hay = `${item.employeeName} ${item.jobTitle} ${item.discordUsername} ${item.reasonIc} ${item.reasonOoc || ''} ${item.location || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [leaveRequests, statusFilter, typeFilter, search]);

  const handleDecision = async (
    req: LeaveRequestRecord,
    decision: 'approved' | 'rejected'
  ) => {
    setBanner(null);
    setBusyId(req.id);
    try {
      const note = (noteDrafts[req.id] || '').trim();
      const result = await onDecide(req.id, decision, note, req);
      if (result.ok) {
        const actionLabel = decision === 'approved' ? 'disetujui (✅)' : 'ditolak (❌)';
        const syncNote =
          result.discordSyncMode === 'reaction'
            ? ' Reaksi emoji di Discord berhasil dipasang otomatis.'
            : result.discordSyncMode === 'message_edit'
            ? ' Status pada pesan Discord berhasil diperbarui.'
            : '';
        setBanner({
          type: result.discordWarning ? 'warning' : 'success',
          message: `Pengajuan ${req.employeeName} ${actionLabel}.${syncNote}${
            result.discordWarning ? ` Catatan: ${result.discordWarning}` : ''
          }`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Gagal memproses keputusan izin / dinas luar.',
      });
    } finally {
      setBusyId(null);
    }
  };

  const handleSyncSheet = async () => {
    setBanner(null);
    setSyncingSheet(true);
    try {
      const res = await onSyncToSheet();
      if (!res.ok) {
        setBanner({
          type: 'error',
          message: res.error || 'Gagal menyinkronkan database izin & dinas luar ke Google Sheet.',
        });
      } else if (res.tabWarning) {
        setBanner({
          type: 'warning',
          message: `Tersinkron (${res.count ?? 0} data): ${res.tabWarning}`,
        });
      } else {
        setBanner({
          type: 'success',
          message: `Berhasil! Seluruh ${res.count ?? 0} data Surat Izin & Dinas Luar (Web & Discord) tersimpan ke tab "Izin_Dinas_Luar" di Google Sheet.`,
        });
      }
    } catch (err) {
      setBanner({
        type: 'error',
        message:
          err instanceof Error
            ? err.message
            : 'Terjadi kesalahan saat menyinkronkan ke Google Sheet.',
      });
    } finally {
      setSyncingSheet(false);
    }
  };

  return (
    <div className="space-y-5">
      {/* KPI Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3.5">
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
          <div className="v1-label flex items-center gap-1.5">
            <Clock className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c]" />
            Menunggu Persetujuan HR
          </div>
          <div className="font-display text-3xl font-bold text-[#d35400] dark:text-[#fb923c] tabular-nums mt-1">
            {counts.pending}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
          <div className="v1-label flex items-center gap-1.5">
            <CheckCircle2 className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
            Disetujui (✅)
          </div>
          <div className="font-display text-3xl font-bold text-[#15803d] dark:text-emerald-400 tabular-nums mt-1">
            {counts.approved}
          </div>
        </div>
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4">
          <div className="v1-label flex items-center gap-1.5">
            <XCircle className="w-3.5 h-3.5 text-[#b91c1c] dark:text-red-400" />
            Ditolak
          </div>
          <div className="font-display text-3xl font-bold text-[#b91c1c] dark:text-red-400 tabular-nums mt-1">
            {counts.rejected}
          </div>
        </div>
      </div>

      {/* Bot Reaction Notice */}
      {!botTokenConfigured && (
        <div className="p-4 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 text-xs space-y-1.5 text-[#111113] dark:text-amber-100">
          <div className="font-bold flex items-center gap-2 text-[#d35400] dark:text-[#fb923c]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Info Sinkronisasi &amp; Reaksi Ceklis (✅) Otomatis di Discord
          </div>
          <p className="leading-relaxed">
            Saat ini hanya pengajuan dari formulir web yang tampil, dan persetujuan HR memperbarui teks pesan menjadi{' '}
            <strong className="font-mono">✅ DISETUJUI HR</strong>. Tambahkan{' '}
            <code className="font-mono font-bold">DISCORD_BOT_TOKEN</code> di{' '}
            <strong>Settings &gt; Secrets</strong> (izin <em>Add Reactions</em> &amp;{' '}
            <em>Read Message History</em> + aktifkan <em>Message Content Intent</em>) agar{' '}
            <strong>semua isi #surat-izin &amp; #form-dinas-luar</strong> terbaca otomatis dan mendapat reaksi emoji{' '}
            <strong>✅</strong> asli.
          </p>
        </div>
      )}

      {botTokenConfigured && (discordSyncWarning || missingMessageContentCount > 0) && (
        <div className="p-3.5 bg-[#fff7ed] dark:bg-amber-950/40 border-2 border-[#d35400] dark:border-amber-700 text-xs space-y-2 text-[#111113] dark:text-amber-100">
          <div className="font-bold flex items-center gap-2 text-[#d35400] dark:text-[#fb923c]">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            Perlu Pengaturan Akses Bot Discord{botUsername ? ` (${botUsername})` : ''}
          </div>
          {discordSyncWarning && (
            <p className="font-mono text-[11px] leading-relaxed">{discordSyncWarning}</p>
          )}
          {discordSyncWarning &&
            (discordSyncWarning.includes('50001') ||
              discordSyncWarning.includes('50013') ||
              discordSyncWarning.toLowerCase().includes('missing access')) && (
              <div className="space-y-2 pt-0.5">
                <p className="text-[11px] leading-relaxed">
                  Klik tombol di bawah untuk mengundang Bot{botUsername ? ` (${botUsername})` : ''} langsung ke server Discord dengan izin <strong>View Channel</strong>, <strong>Read Message History</strong>, dan <strong>Add Reactions</strong> otomatis. Jika channel bersifat privat, buka <strong>Edit Channel → Permissions</strong> pada <strong>#surat-izin</strong> &amp; <strong>#form-dinas-luar</strong> lalu tambahkan Bot{botUsername ? ` ${botUsername}` : ''} dan centang 3 izin tersebut.
                </p>
                {botInviteUrl &&
                  botInviteUrl.startsWith('https://discord.com/oauth2/authorize?client_id=') && (
                    <a
                      href={botInviteUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#5865F2] hover:bg-[#4752C4] text-white border border-[#111113] dark:border-indigo-300 font-display uppercase tracking-wider text-[11px] font-bold transition-colors"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Undang Bot ke Server Discord
                    </a>
                  )}
              </div>
            )}
          {missingMessageContentCount > 0 && (
            <p className="leading-relaxed">
              Ada <strong>{missingMessageContentCount} pesan manual di Discord</strong> yang teksnya belum terbaca oleh Bot. Buka{' '}
              <strong>Discord Developer Portal → Bot → Privileged Gateway Intents</strong> lalu aktifkan{' '}
              <strong>Message Content Intent</strong> dan klik <strong>Save Changes</strong>, kemudian klik <strong>Segarkan</strong>.
            </p>
          )}
        </div>
      )}

      {botTokenConfigured && discordSynced && !discordSyncWarning && missingMessageContentCount === 0 && (
        <div className="px-3.5 py-2.5 bg-emerald-50 dark:bg-emerald-950/40 border border-[#15803d] dark:border-emerald-700 font-mono text-[11px] text-emerald-900 dark:text-emerald-300 flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            Sinkronisasi langsung aktif — menampilkan seluruh pengajuan dari <strong>#surat-izin</strong> &amp;{' '}
            <strong>#form-dinas-luar</strong> (Web &amp; Discord).
          </span>
        </div>
      )}

      {/* Filter & Actions Bar */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4 flex flex-col md:flex-row md:items-center gap-3">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-[#111113]/50 dark:text-[#F3F1EC]/50 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Cari nama pegawai, jabatan, alasan, atau lokasi..."
            className="w-full min-h-[42px] pl-9 pr-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
          />
        </div>

        <select
          value={statusFilter}
          onChange={(e) => setStatusFilter(e.target.value as 'all' | LeaveRequestStatus)}
          className="min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono font-bold text-[#111113] dark:text-[#F3F1EC]"
        >
          <option value="all">Semua Status</option>
          <option value="pending">Menunggu ({counts.pending})</option>
          <option value="approved">Disetujui ({counts.approved})</option>
          <option value="rejected">Ditolak ({counts.rejected})</option>
        </select>

        <select
          value={typeFilter}
          onChange={(e) => setTypeFilter(e.target.value as 'all' | LeaveRequestType)}
          className="min-h-[42px] px-3 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#0D1117] text-xs font-mono font-bold text-[#111113] dark:text-[#F3F1EC]"
        >
          <option value="all">Semua Jenis</option>
          <option value="izin">Surat Izin</option>
          <option value="dinas_luar">Dinas Luar</option>
        </select>

        <button
          type="button"
          disabled={syncingSheet}
          onClick={() => void handleSyncSheet()}
          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#15803d] dark:text-emerald-400 hover:bg-[#15803d] hover:text-white transition-colors cursor-pointer disabled:opacity-50"
        >
          <Database className={`w-3.5 h-3.5 ${syncingSheet ? 'animate-pulse' : ''}`} />
          {syncingSheet ? 'Menyimpan...' : 'Sinkron Sheet'}
        </button>

        <button
          type="button"
          disabled={loading}
          onClick={() => void onRefresh()}
          className="min-h-[42px] inline-flex items-center justify-center gap-1.5 px-4 py-2 border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-white dark:hover:bg-[#ea6c1f] transition-colors cursor-pointer disabled:opacity-50"
        >
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
          Segarkan
        </button>
      </div>

      {banner && (
        <div
          className={`p-3.5 border-2 text-xs font-mono flex items-start justify-between gap-3 ${
            banner.type === 'success'
              ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-900 dark:text-emerald-300'
              : banner.type === 'warning'
              ? 'bg-[#fff7ed] dark:bg-amber-950/50 border-[#d35400] dark:border-amber-700 text-[#111113] dark:text-amber-200'
              : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
          }`}
        >
          <div className="space-y-2">
            <span className="block leading-relaxed">{banner.message}</span>
            {botInviteUrl &&
              botInviteUrl.startsWith('https://discord.com/oauth2/authorize?client_id=') &&
              (banner.message.includes('50001') ||
                banner.message.includes('50013') ||
                banner.message.toLowerCase().includes('missing access')) && (
                <a
                  href={botInviteUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#5865F2] hover:bg-[#4752C4] text-white border border-[#111113] dark:border-indigo-300 font-display uppercase tracking-wider text-[11px] font-bold transition-colors"
                >
                  <ExternalLink className="w-3.5 h-3.5" />
                  Undang Bot ke Server Discord
                </a>
              )}
          </div>
          <button
            type="button"
            onClick={() => setBanner(null)}
            className="shrink-0 font-bold underline cursor-pointer"
          >
            Tutup
          </button>
        </div>
      )}

      {/* List */}
      {filteredRequests.length === 0 ? (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] p-10 text-center space-y-2">
          <Send className="w-8 h-8 text-[#111113]/30 dark:text-[#F3F1EC]/30 mx-auto" />
          <div className="font-display uppercase text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
            Belum Ada Pengajuan Izin / Dinas Luar
          </div>
          <p className="text-xs font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 max-w-md mx-auto">
            Setiap kali karyawan mengirim Surat Izin atau Form Dinas Luar melalui Discord di web, daftar pengajuannya otomatis muncul di sini untuk ditinjau dan disetujui HR.
          </p>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredRequests.map((req) => {
            const isBusy = busyId === req.id;
            const dateLabel = req.dateLabel?.trim() || formatDateRangeId(req.startDate, req.endDate);
            const codePreview =
              req.type === 'izin'
                ? [
                    `Nama       : ${req.employeeName}`,
                    `Jabatan    : ${req.jobTitle}`,
                    `Tanggal    : ${dateLabel}`,
                    `Alasan IC  : ${req.reasonIc}`,
                    `Alasan OOC : ${req.reasonOoc || '-'}`,
                  ].join('\n')
                : [
                    `Nama             : ${req.employeeName}`,
                    `Tujuan Lokasi    : ${req.location || '-'}`,
                    `Tujuan kunjungan : ${req.reasonIc}`,
                  ].join('\n');

            return (
              <div
                key={req.id}
                className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[4px_4px_0px_#111113] dark:shadow-[4px_4px_0px_#000000] p-4 sm:p-5 space-y-3.5"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    {req.discordAvatarUrl ? (
                      <img
                        src={req.discordAvatarUrl}
                        alt={req.employeeName}
                        className="w-10 h-10 rounded-full border-2 border-[#5865F2] object-cover shrink-0"
                      />
                    ) : (
                      <div className="w-10 h-10 rounded-full bg-[#5865F2] text-white flex items-center justify-center font-bold text-sm shrink-0">
                        {req.employeeName.charAt(0).toUpperCase()}
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-display text-base font-bold uppercase text-[#111113] dark:text-[#F3F1EC] truncate">
                          {req.employeeName}
                        </span>
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 border font-mono text-[10px] font-bold uppercase ${
                            req.type === 'izin'
                              ? 'border-[#5865F2] bg-[#5865F2]/10 text-[#5865F2] dark:text-indigo-300'
                              : 'border-[#d35400] bg-[#d35400]/10 text-[#d35400] dark:text-[#fb923c]'
                          }`}
                        >
                          {req.type === 'izin' ? (
                            <FileText className="w-3 h-3" />
                          ) : (
                            <Briefcase className="w-3 h-3" />
                          )}
                          {req.type === 'izin' ? 'Surat Izin' : 'Dinas Luar'}
                        </span>
                        <span className="px-1.5 py-0.5 border border-[#111113]/25 dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[9px] font-bold uppercase text-[#111113]/70 dark:text-[#F3F1EC]/70">
                          {req.source === 'discord' ? 'VIA DISCORD' : 'VIA WEB'}
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                        @{req.discordUsername} · Dikirim{' '}
                        {formatIndonesiaDateFull(new Date(req.submittedAt).getTime())}{' '}
                        {formatIndonesiaTimeShort(req.submittedAt)}
                      </div>
                    </div>
                  </div>

                  <div className="shrink-0">
                    {req.status === 'pending' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-[#fff7ed] dark:bg-amber-950/50 border border-[#d35400] dark:border-amber-600 font-mono text-[11px] font-bold uppercase text-[#d35400] dark:text-[#fb923c]">
                        <Clock className="w-3.5 h-3.5" />
                        Menunggu Persetujuan
                      </span>
                    )}
                    {req.status === 'approved' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-600 font-mono text-[11px] font-bold uppercase text-[#15803d] dark:text-emerald-300">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Disetujui ✅
                      </span>
                    )}
                    {req.status === 'rejected' && (
                      <span className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-600 font-mono text-[11px] font-bold uppercase text-[#b91c1c] dark:text-red-300">
                        <XCircle className="w-3.5 h-3.5" />
                        Ditolak
                      </span>
                    )}
                  </div>
                </div>

                {/* Codeblock summary matching Discord */}
                <div className="space-y-1.5">
                  <pre className="bg-[#2B2D31] border border-[#1E1F22] text-[#DBDEE1] font-mono text-xs leading-relaxed p-3.5 overflow-x-auto whitespace-pre">
                    {codePreview}
                  </pre>
                  {req.type === 'dinas_luar' && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/15 dark:bg-[#DA373C]/20 text-[#b91c1c] dark:text-[#FA777C] font-sans text-[11px] font-semibold">
                        @Head of Ministry (Gov)
                      </span>
                      <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/15 dark:bg-[#DA373C]/20 text-[#b91c1c] dark:text-[#FA777C] font-sans text-[11px] font-semibold">
                        @Head of Oversight (Gov)
                      </span>
                      <span className="px-1.5 py-0.5 rounded-[3px] bg-[#DA373C]/15 dark:bg-[#DA373C]/20 text-[#b91c1c] dark:text-[#FA777C] font-sans text-[11px] font-semibold">
                        @Secretary (Gov)
                      </span>
                    </div>
                  )}
                </div>

                {/* Decision meta if already decided */}
                {req.status !== 'pending' && req.decisionBy && (
                  <div className="p-2.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113]/30 dark:border-[#3B4659] font-mono text-[11px] text-[#111113]/80 dark:text-[#F3F1EC]/80 flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Diputuskan oleh <strong>{req.decisionBy}</strong>
                      {req.decisionAt
                        ? ` · ${formatIndonesiaTimeShort(req.decisionAt)}`
                        : ''}
                      {req.decisionNote ? ` · Catatan: "${req.decisionNote}"` : ''}
                    </span>
                    <span className="text-[10px] uppercase font-bold text-[#5865F2] dark:text-indigo-300">
                      {req.discordSyncMode === 'reaction'
                        ? 'Discord: Reaksi ✅ Terpasang'
                        : req.discordSyncMode === 'message_edit'
                        ? 'Discord: Pesan Diperbarui'
                        : 'Discord: Belum Tersinkron'}
                    </span>
                  </div>
                )}

                {/* HR Decision Controls */}
                <div className="flex flex-col sm:flex-row sm:items-center gap-2.5 pt-1">
                  <input
                    type="text"
                    value={noteDrafts[req.id] ?? ''}
                    onChange={(e) =>
                      setNoteDrafts((prev) => ({ ...prev, [req.id]: e.target.value }))
                    }
                    placeholder="Catatan HR opsional (mis. hati-hati di jalan / maksimal 7 hari)"
                    maxLength={200}
                    className="flex-1 min-h-[40px] px-3 py-2 border border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#0D1117] text-xs font-mono text-[#111113] dark:text-[#F3F1EC]"
                  />
                  <div className="flex gap-2 shrink-0">
                    <button
                      type="button"
                      disabled={isBusy || req.status === 'approved'}
                      onClick={() => void handleDecision(req, 'approved')}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#15803d] text-white border border-[#111113] dark:border-emerald-500 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <Check className="w-4 h-4" />
                      {isBusy ? 'Memproses...' : 'Setujui (✅)'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy || req.status === 'rejected'}
                      onClick={() => void handleDecision(req, 'rejected')}
                      className="min-h-[40px] inline-flex items-center justify-center gap-1.5 px-3.5 py-2 bg-white dark:bg-[#1E2530] text-[#b91c1c] dark:text-red-400 border border-[#b91c1c] dark:border-red-600 font-display uppercase tracking-wider text-xs font-bold hover:bg-[#b91c1c] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                    >
                      <X className="w-4 h-4" />
                      Tolak
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};
