import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  LogIn,
  LogOut,
  Search,
  ShieldAlert,
  Sparkles,
  Upload,
  UserCheck,
  VideoOff,
} from 'lucide-react';
import { DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import { AttendanceMethod, AttendanceRecord, EmployeeRecord } from '../types/hr';

interface OcrExtractedResult {
  nip: string;
  fullName: string;
  rankTitle: string;
  departmentName: string;
  rawText: string;
  confidence: string;
}

interface TapIdAttendanceViewProps {
  employees: EmployeeRecord[];
  attendanceLogs: AttendanceRecord[];
  stationAuthenticated: boolean;
  onClockIn: (
    employee: EmployeeRecord,
    method: AttendanceMethod,
    rawTapSummary: string
  ) => Promise<void>;
  onClockOut: (employee: EmployeeRecord, activeLog: AttendanceRecord) => Promise<void>;
  onSwitchToAdminLogin?: () => void;
}

function normalizeNameTokens(name: string): string[] {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((t) => t.length >= 2);
}

function formatDurationClock(clockInIso: string, nowMs: number): string {
  const start = new Date(clockInIso).getTime();
  if (Number.isNaN(start)) return '00:00:00';
  const diffSec = Math.max(0, Math.floor((nowMs - start) / 1000));
  const h = Math.floor(diffSec / 3600);
  const m = Math.floor((diffSec % 3600) / 60);
  const s = diffSec % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function formatTimeShort(iso: string | null): string {
  if (!iso) return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleTimeString('id-ID', { hour: '2-digit', minute: '2-digit' });
}

export const TapIdAttendanceView: React.FC<TapIdAttendanceViewProps> = ({
  employees,
  attendanceLogs,
  stationAuthenticated,
  onClockIn,
  onClockOut,
  onSwitchToAdminLogin,
}) => {
  const [tapMethod, setTapMethod] = useState<AttendanceMethod>('upload');
  const [rosterSearch, setRosterSearch] = useState('');

  // Camera state
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [capturedPreview, setCapturedPreview] = useState<string | null>(null);

  // Upload state
  const [uploadPreview, setUploadPreview] = useState<string | null>(null);

  // OCR / Recognition state
  const [scanningOcr, setScanningOcr] = useState(false);
  const [ocrError, setOcrError] = useState<string | null>(null);
  const [ocrResult, setOcrResult] = useState<OcrExtractedResult | null>(null);

  // Action feedback
  const [busyEmpId, setBusyEmpId] = useState<string | null>(null);
  const [statusBanner, setStatusBanner] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);

  const [nowMs, setNowMs] = useState<number>(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (tapMethod !== 'camera') {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [tapMethod]);

  const startCamera = async () => {
    setCameraError(null);
    setOcrError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError('Browser Anda tidak mendukung akses kamera langsung.');
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { facingMode: 'environment' },
        audio: false,
      });
      streamRef.current = stream;
      setCameraActive(true);
      window.setTimeout(() => {
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
        }
      }, 60);
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Akses kamera ditolak atau tidak tersedia: ${err.message}`
          : 'Tidak dapat mengakses kamera perangkat.'
      );
    }
  };

  const runOcrRequest = async (imageDataUrl: string, mimeType: string) => {
    setScanningOcr(true);
    setOcrError(null);
    setOcrResult(null);
    try {
      const res = await fetch('/api/ocr-gov-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: imageDataUrl, mimeType }),
      });
      const data = (await res.json()) as OcrExtractedResult & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || 'Gagal memindai kartu ID.');
      }
      setOcrResult(data);
    } catch (err) {
      setOcrError(
        err instanceof Error ? err.message : 'Gagal membaca kartu ID dari gambar.'
      );
    } finally {
      setScanningOcr(false);
    }
  };

  const handleCaptureCameraPhoto = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setCameraError('Kamera belum siap menampilkan gambar.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setCapturedPreview(dataUrl);
    stopCamera();
    await runOcrRequest(dataUrl, 'image/jpeg');
  };

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setOcrError(null);
    if (!file.type.startsWith('image/')) {
      setOcrError('File harus berupa gambar kartu ID (PNG, JPG, atau WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      setUploadPreview(result);
      await runOcrRequest(result, file.type);
    };
    reader.readAsDataURL(file);
  };

  const activeQuery = useMemo(() => {
    if (ocrResult) {
      return {
        nip: (ocrResult.nip || '').trim().toUpperCase(),
        name: (ocrResult.fullName || '').trim(),
        summary: `OCR (${ocrResult.confidence}): ${ocrResult.nip || '-'} · ${ocrResult.fullName || '-'}`,
      };
    }
    return { nip: '', name: '', summary: '' };
  }, [ocrResult]);

  const matchedEmployee = useMemo(() => {
    if (!activeQuery.nip && !activeQuery.name) return null;
    if (activeQuery.nip) {
      const exactNip = employees.find(
        (e) => e.nip.toUpperCase() === activeQuery.nip
      );
      if (exactNip) return exactNip;
      const partialNip = employees.find((e) =>
        e.nip.toUpperCase().includes(activeQuery.nip)
      );
      if (partialNip) return partialNip;
    }
    if (activeQuery.name && activeQuery.name.length >= 2) {
      const q = activeQuery.name.toLowerCase();
      const exactName = employees.find((e) => e.fullName.toLowerCase() === q);
      if (exactName) return exactName;
      const partialName = employees.find((e) =>
        e.fullName.toLowerCase().includes(q)
      );
      if (partialName) return partialName;

      // Token-set match handles FIRST NAME + LAST NAME vs LAST NAME + FIRST NAME
      const queryTokens = normalizeNameTokens(activeQuery.name);
      if (queryTokens.length >= 2) {
        const tokenMatched = employees.find((e) => {
          const empTokens = normalizeNameTokens(e.fullName);
          if (empTokens.length < 2) return false;
          return (
            queryTokens.every((t) => empTokens.includes(t)) ||
            empTokens.every((t) => queryTokens.includes(t))
          );
        });
        if (tokenMatched) return tokenMatched;
      }
    }
    return null;
  }, [employees, activeQuery]);

  // Active on_duty log map by employeeId
  const activeLogByEmployeeId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    for (const log of attendanceLogs) {
      if (log.status === 'on_duty') {
        map.set(log.employeeId, log);
      }
    }
    return map;
  }, [attendanceLogs]);

  const filteredRoster = useMemo(() => {
    const q = rosterSearch.trim().toLowerCase();
    if (!q) return employees;
    return employees.filter((e) => {
      const deptLabel = e.departmentId
        ? DEPARTMENT_MAP[e.departmentId]?.shortName.toLowerCase() ?? ''
        : 'belum ditentukan kosong';
      return (
        e.fullName.toLowerCase().includes(q) ||
        e.nip.toLowerCase().includes(q) ||
        deptLabel.includes(q)
      );
    });
  }, [employees, rosterSearch]);

  const handleTriggerClockIn = async (emp: EmployeeRecord, method: AttendanceMethod, summary: string) => {
    setStatusBanner(null);
    setBusyEmpId(emp.id);
    try {
      await onClockIn(emp, method, summary);
      setStatusBanner({
        type: 'success',
        message: `${emp.fullName} (${emp.nip}) berhasil Absen Masuk · Status Duty aktif.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mencatat Absen Masuk.',
      });
    } finally {
      setBusyEmpId(null);
    }
  };

  const handleTriggerClockOut = async (emp: EmployeeRecord, activeLog: AttendanceRecord) => {
    setStatusBanner(null);
    setBusyEmpId(emp.id);
    try {
      await onClockOut(emp, activeLog);
      setStatusBanner({
        type: 'success',
        message: `${emp.fullName} (${emp.nip}) berhasil Absen Pulang · Jam duty ditambahkan.`,
      });
    } catch (err) {
      setStatusBanner({
        type: 'error',
        message: err instanceof Error ? err.message : 'Gagal mencatat Absen Pulang.',
      });
    } finally {
      setBusyEmpId(null);
    }
  };

  const onDutyCount = activeLogByEmployeeId.size;

  return (
    <div className="space-y-5">
      {/* Tap ID Government Card Scanner */}
      <div className="bg-white border border-slate-200 p-5 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200 pb-4">
          <div className="flex items-start gap-3">
            <div className="w-9 h-9 bg-slate-900 text-white flex items-center justify-center shrink-0">
              <CreditCard className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-slate-900">
                Terminal Tap ID Government — Presensi Pegawai
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Unggah foto / screenshot Kartu ID San Andreas Government atau ambil foto langsung dengan kamera untuk Absen Masuk &amp; Pulang.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 text-xs">
            <div className="px-2.5 py-1 bg-slate-100 border border-slate-200 font-mono text-slate-800">
              On Duty: <strong>{onDutyCount}</strong> / {employees.length}
            </div>
          </div>
        </div>

        {/* 2 Tap Method Switcher (Upload & Camera) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => setTapMethod('upload')}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 border text-xs font-semibold transition-colors cursor-pointer ${
              tapMethod === 'upload'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Upload className="w-4 h-4" />
            1. Upload Foto ID Government
          </button>
          <button
            type="button"
            onClick={() => setTapMethod('camera')}
            className={`flex items-center justify-center gap-2 px-3 py-2.5 border text-xs font-semibold transition-colors cursor-pointer ${
              tapMethod === 'camera'
                ? 'bg-slate-900 text-white border-slate-900'
                : 'bg-white text-slate-700 border-slate-300 hover:bg-slate-50'
            }`}
          >
            <Camera className="w-4 h-4" />
            2. Foto ID (Kamera)
          </button>
        </div>

        {/* Input Zone + Matched Employee Card */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
          <div className="lg:col-span-6 space-y-3">

            {tapMethod === 'camera' && (
              <div className="space-y-3">
                <div className="aspect-video bg-slate-950 border border-slate-300 relative overflow-hidden flex items-center justify-center">
                  {cameraActive ? (
                    <video
                      ref={videoRef}
                      autoPlay
                      playsInline
                      muted
                      className="w-full h-full object-cover"
                    />
                  ) : capturedPreview ? (
                    <img
                      src={capturedPreview}
                      alt="Hasil Foto ID Government"
                      className="w-full h-full object-contain bg-slate-900"
                    />
                  ) : (
                    <div className="text-center p-6 space-y-2">
                      <VideoOff className="w-8 h-8 text-slate-500 mx-auto" />
                      <p className="text-xs text-slate-400">
                        Aktifkan kamera untuk memotret kartu ID Government San Andreas.
                      </p>
                    </div>
                  )}
                  {cameraActive && (
                    <div className="absolute inset-6 border-2 border-dashed border-white/60 pointer-events-none flex items-end justify-center pb-2">
                      <span className="bg-slate-900/80 text-white text-[10px] px-2 py-0.5 font-mono">
                        Posisikan Kartu ID di Dalam Bingkai
                      </span>
                    </div>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  {!cameraActive ? (
                    <button
                      type="button"
                      onClick={startCamera}
                      className="inline-flex items-center gap-2 px-4 py-2 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      {capturedPreview ? 'Foto Ulang dengan Kamera' : 'Nyalakan Kamera'}
                    </button>
                  ) : (
                    <>
                      <button
                        type="button"
                        disabled={scanningOcr}
                        onClick={handleCaptureCameraPhoto}
                        className="inline-flex items-center gap-2 px-4 py-2 bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {scanningOcr ? 'Memindai ID...' : 'Ambil Foto & Pindai ID'}
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="px-3 py-2 border border-slate-300 text-xs font-medium text-slate-700 cursor-pointer"
                      >
                        Matikan Kamera
                      </button>
                    </>
                  )}
                </div>

                {cameraError && (
                  <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
                    {cameraError}
                  </div>
                )}
              </div>
            )}

            {tapMethod === 'upload' && (
              <div className="space-y-3">
                <label className="block border-2 border-dashed border-slate-300 bg-slate-50 hover:bg-slate-100/80 transition-colors p-5 text-center cursor-pointer">
                  <Upload className="w-6 h-6 text-slate-500 mx-auto mb-2" />
                  <div className="text-xs font-semibold text-slate-800">
                    Klik untuk Unggah Foto / Screenshot Kartu ID Government
                  </div>
                  <div className="text-[11px] text-slate-500 mt-1">
                    Format PNG, JPG, atau WEBP — NIP &amp; Nama dibaca otomatis
                  </div>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                {uploadPreview && (
                  <div className="border border-slate-200 bg-slate-900 p-2">
                    <img
                      src={uploadPreview}
                      alt="Pratinjau Kartu ID"
                      className="max-h-48 mx-auto object-contain"
                    />
                  </div>
                )}
              </div>
            )}

            {scanningOcr && (
              <div className="p-3 bg-slate-50 border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
                <Sparkles className="w-4 h-4 animate-pulse text-slate-900" />
                Membaca NIP &amp; identitas pada gambar Kartu ID...
              </div>
            )}

            {ocrError && (
              <div className="p-3 bg-red-50 border border-red-200 text-xs text-red-800">
                {ocrError}
              </div>
            )}

            {ocrResult && (tapMethod === 'camera' || tapMethod === 'upload') && (
              <div className="p-3 bg-slate-50 border border-slate-200 text-xs space-y-1">
                <div className="font-semibold text-slate-900">
                  Hasil Pemindaian Kartu ID (Akurasi: {ocrResult.confidence})
                </div>
                <div className="font-mono text-slate-700">
                  NIP: <strong>{ocrResult.nip || 'Tidak terbaca'}</strong> · Nama:{' '}
                  <strong>{ocrResult.fullName || 'Tidak terbaca'}</strong>
                </div>
                {(ocrResult.rankTitle || ocrResult.departmentName) && (
                  <div className="text-[11px] text-slate-500">
                    Jabatan/Divisi tertera: {ocrResult.rankTitle || '—'} /{' '}
                    {ocrResult.departmentName || '—'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Pane: Verified Tap ID Result & Instant Clock In/Out */}
          <div className="lg:col-span-6 flex flex-col justify-between border border-slate-200 bg-slate-50/70 p-4 space-y-4">
            {!stationAuthenticated ? (
              <div className="flex-1 flex flex-col justify-center items-start space-y-3 p-2">
                <div className="inline-flex items-center gap-2 text-xs font-bold text-amber-800 bg-amber-50 border border-amber-200 px-3 py-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  Terminal Menunggu Koneksi Admin &amp; HR
                </div>
                <p className="text-xs text-slate-700 leading-relaxed">
                  Untuk mengambil daftar pegawai resmi serta menyimpan absensi masuk/pulang ke database &amp; spreadsheet Google Drive, Admin/HR harus masuk terlebih dahulu di tab <strong>Admin &amp; HR</strong> atau mengaktifkan <strong>Mode Terminal Tap ID</strong>.
                </p>
                {onSwitchToAdminLogin && (
                  <button
                    type="button"
                    onClick={onSwitchToAdminLogin}
                    className="px-4 py-2 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer"
                  >
                    Buka Tab Login Admin &amp; HR
                  </button>
                )}
              </div>
            ) : matchedEmployee ? (
              (() => {
                const rank = RANK_MAP[matchedEmployee.rankId];
                const dept = matchedEmployee.departmentId
                  ? DEPARTMENT_MAP[matchedEmployee.departmentId]
                  : null;
                const activeLog = activeLogByEmployeeId.get(matchedEmployee.id);
                const isBusy = busyEmpId === matchedEmployee.id;
                return (
                  <div className="space-y-4">
                    <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                      <div>
                        <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 mb-2">
                          <UserCheck className="w-3.5 h-3.5" />
                          Identitas Pegawai Terverifikasi
                        </div>
                        <h3 className="text-base font-bold text-slate-900">
                          {matchedEmployee.fullName}
                        </h3>
                        <p className="text-xs font-mono text-slate-500">
                          {matchedEmployee.nip}
                        </p>
                      </div>
                      <span
                        className="w-4 h-4 border border-slate-300 shrink-0 mt-1"
                        style={{ backgroundColor: rank.tieSwatchHex }}
                        title={`Dasi ${rank.tieColor}`}
                      />
                    </div>

                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div className="bg-white border border-slate-200 p-2.5">
                        <div className="text-[11px] text-slate-500">Jabatan</div>
                        <div className="font-semibold text-slate-900">{rank.title}</div>
                      </div>
                      <div className="bg-white border border-slate-200 p-2.5">
                        <div className="text-[11px] text-slate-500">Divisi</div>
                        <div className="font-semibold text-slate-900">
                          {dept ? dept.shortName : 'Belum Ditentukan'}
                        </div>
                      </div>
                      <div className="bg-white border border-slate-200 p-2.5">
                        <div className="text-[11px] text-slate-500">Jam Duty Mingguan</div>
                        <div className="font-mono font-bold text-slate-900">
                          {matchedEmployee.weeklyDutyHours.toFixed(2)} jam
                        </div>
                      </div>
                      <div className="bg-white border border-slate-200 p-2.5">
                        <div className="text-[11px] text-slate-500">Status Shift</div>
                        <div
                          className={`font-semibold ${
                            activeLog ? 'text-emerald-700' : 'text-slate-600'
                          }`}
                        >
                          {activeLog
                            ? `Bertugas (${formatDurationClock(activeLog.clockInIso, nowMs)})`
                            : 'Off Duty'}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <button
                        type="button"
                        disabled={Boolean(activeLog) || isBusy}
                        onClick={() =>
                          handleTriggerClockIn(
                            matchedEmployee,
                            tapMethod,
                            activeQuery.summary || 'Tap ID Terverifikasi'
                          )
                        }
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-emerald-700 text-white text-xs font-semibold hover:bg-emerald-800 cursor-pointer disabled:opacity-40"
                      >
                        <LogIn className="w-4 h-4" />
                        Absen Masuk
                      </button>
                      <button
                        type="button"
                        disabled={!activeLog || isBusy}
                        onClick={() =>
                          activeLog && handleTriggerClockOut(matchedEmployee, activeLog)
                        }
                        className="inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-slate-900 text-white text-xs font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-40"
                      >
                        <LogOut className="w-4 h-4" />
                        Absen Pulang
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="flex-1 flex flex-col justify-center items-center text-center p-4 space-y-2">
                <CreditCard className="w-8 h-8 text-slate-300" />
                <div className="text-xs font-semibold text-slate-700">
                  {activeQuery.nip || activeQuery.name
                    ? `Data pegawai untuk "${activeQuery.nip || activeQuery.name}" tidak ditemukan di basis data.`
                    : 'Menunggu Pemindaian Kartu ID Government'}
                </div>
                <p className="text-[11px] text-slate-500 max-w-sm">
                  Unggah foto/screenshot kartu ID di sebelah kiri, pindai dengan kamera, atau langsung tekan tombol Absen Masuk / Pulang pada daftar pegawai di bawah.
                </p>
              </div>
            )}
          </div>
        </div>

        {statusBanner && (
          <div
            className={`p-3 border text-xs flex items-center justify-between gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : 'bg-red-50 border-red-200 text-red-800'
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {statusBanner.message}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="font-semibold underline cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}
      </div>

      {/* Per-Employee Attendance Buttons Table */}
      {stationAuthenticated && (
        <div className="bg-white border border-slate-200">
          <div className="p-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
            <div>
              <h3 className="text-sm font-bold text-slate-900">
                Daftar Absensi Pegawai (Tombol Masuk &amp; Pulang per Pegawai)
              </h3>
              <p className="text-xs text-slate-500">
                Setiap pegawai memiliki tombol Absen Masuk dan Absen Pulang yang langsung mencatat jam duty mingguan.
              </p>
            </div>
            <div className="relative w-full sm:w-64">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={rosterSearch}
                onChange={(e) => setRosterSearch(e.target.value)}
                placeholder="Cari pegawai atau NIP..."
                className="w-full pl-9 pr-3 py-1.5 border border-slate-300 text-xs text-slate-900 focus:outline-none focus:border-slate-900"
              />
            </div>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500 uppercase tracking-wider">
                  <th className="py-2.5 px-4">Pegawai</th>
                  <th className="py-2.5 px-3">Jabatan &amp; Divisi</th>
                  <th className="py-2.5 px-3">Status Duty</th>
                  <th className="py-2.5 px-3 text-right">Jam Duty Minggu Ini</th>
                  <th className="py-2.5 px-4 text-right">Absen Masuk / Pulang</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 text-xs">
                {filteredRoster.length === 0 ? (
                  <tr>
                    <td colSpan={5} className="py-8 text-center text-slate-500">
                      Belum ada data pegawai terdaftar. Tambahkan pegawai di menu Pegawai &amp; Kode Etik atau Asesmen Baru.
                    </td>
                  </tr>
                ) : (
                  filteredRoster.map((emp) => {
                    const rank = RANK_MAP[emp.rankId];
                    const dept = emp.departmentId ? DEPARTMENT_MAP[emp.departmentId] : null;
                    const activeLog = activeLogByEmployeeId.get(emp.id);
                    const isBusy = busyEmpId === emp.id;

                    return (
                      <tr key={emp.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4">
                          <div className="font-semibold text-slate-900">{emp.fullName}</div>
                          <div className="font-mono text-slate-500">{emp.nip}</div>
                        </td>
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 flex items-center gap-1.5">
                            <span
                              className="w-2 h-2 shrink-0"
                              style={{ backgroundColor: rank.tieSwatchHex }}
                            />
                            {rank.title}
                          </div>
                          <div className="text-[11px] text-slate-500">
                            {dept ? dept.shortName : 'Belum Ditentukan'}
                          </div>
                        </td>
                        <td className="py-3 px-3">
                          {activeLog ? (
                            <div className="space-y-0.5">
                              <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-emerald-50 border border-emerald-200 text-emerald-800 font-semibold text-[11px]">
                                <Clock className="w-3 h-3" />
                                Sedang Bertugas · {formatDurationClock(activeLog.clockInIso, nowMs)}
                              </span>
                              <div className="text-[11px] text-slate-500 font-mono">
                                Masuk: {formatTimeShort(activeLog.clockInIso)}
                              </div>
                            </div>
                          ) : (
                            <span className="text-slate-500">Off Duty</span>
                          )}
                        </td>
                        <td className="py-3 px-3 text-right font-mono tabular-nums font-semibold text-slate-900">
                          {emp.weeklyDutyHours.toFixed(2)}j
                        </td>
                        <td className="py-3 px-4 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-2">
                            <button
                              type="button"
                              disabled={Boolean(activeLog) || isBusy}
                              onClick={() =>
                                handleTriggerClockIn(
                                  emp,
                                  tapMethod,
                                  activeQuery.summary || `Tap ID (${emp.nip})`
                                )
                              }
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-emerald-700 text-white text-[11px] font-semibold hover:bg-emerald-800 cursor-pointer disabled:opacity-35"
                            >
                              <LogIn className="w-3 h-3" />
                              Masuk
                            </button>
                            <button
                              type="button"
                              disabled={!activeLog || isBusy}
                              onClick={() => activeLog && handleTriggerClockOut(emp, activeLog)}
                              className="inline-flex items-center gap-1 px-3 py-1.5 bg-slate-900 text-white text-[11px] font-semibold hover:bg-slate-800 cursor-pointer disabled:opacity-35"
                            >
                              <LogOut className="w-3 h-3" />
                              Pulang
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Attendance Log History */}
      {stationAuthenticated && attendanceLogs.length > 0 && (
        <div className="bg-white border border-slate-200">
          <div className="px-4 py-3 border-b border-slate-200 flex items-center justify-between">
            <h3 className="text-xs font-bold text-slate-900 uppercase tracking-wider">
              Riwayat Presensi Terakhir ({attendanceLogs.length})
            </h3>
          </div>
          <div className="overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold text-slate-500">
                  <th className="py-2 px-4">Tanggal</th>
                  <th className="py-2 px-3">Pegawai</th>
                  <th className="py-2 px-3">Metode Tap ID</th>
                  <th className="py-2 px-3">Masuk</th>
                  <th className="py-2 px-3">Pulang</th>
                  <th className="py-2 px-3 text-right">Durasi</th>
                  <th className="py-2 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-xs">
                {attendanceLogs.slice(0, 30).map((log) => (
                  <tr key={log.id}>
                    <td className="py-2 px-4 font-mono text-slate-600">{log.date}</td>
                    <td className="py-2 px-3">
                      <span className="font-semibold text-slate-900">{log.employeeName}</span>{' '}
                      <span className="font-mono text-slate-400">({log.nip})</span>
                    </td>
                    <td className="py-2 px-3 text-slate-600">
                      {log.tapMethod === 'camera'
                        ? 'Foto Kamera'
                        : log.tapMethod === 'upload'
                        ? 'Upload ID'
                        : log.tapMethod === 'copy_paste'
                        ? 'Input ID'
                        : 'Manual HR'}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-800">
                      {formatTimeShort(log.clockInIso)}
                    </td>
                    <td className="py-2 px-3 font-mono text-slate-800">
                      {formatTimeShort(log.clockOutIso)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-900">
                      {log.durationHours > 0 ? `${log.durationHours.toFixed(2)}j` : '—'}
                    </td>
                    <td className="py-2 px-4 text-right">
                      <span
                        className={`text-[11px] font-semibold ${
                          log.status === 'on_duty' ? 'text-emerald-700' : 'text-slate-600'
                        }`}
                      >
                        {log.status === 'on_duty' ? 'Bertugas' : 'Selesai'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
