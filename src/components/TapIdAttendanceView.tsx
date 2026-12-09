import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Camera,
  CheckCircle2,
  Clock,
  CreditCard,
  LogIn,
  LogOut,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Upload,
  UserCheck,
  VideoOff,
} from 'lucide-react';
import { DEPARTMENT_MAP, RANK_MAP } from '../data/handbookData';
import { AttendanceMethod, AttendanceRecord, EmployeeRecord } from '../types/hr';
import { cleanNipValue, extractGovIdData, extractNipFromRawText } from '../utils/govIdOcr';
import {
  formatDurationClock,
  formatIndonesiaDateFull,
  formatIndonesiaDateLabel,
  formatIndonesiaTimeShort,
  formatIndonesiaTimeWithSeconds,
} from '../utils/indonesiaTime';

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
  showLiveOnDutySummary?: boolean;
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

function normalizeConfusableNip(nip: string): string {
  return nip
    .toUpperCase()
    .replace(/[^A-Z0-9-]/g, '')
    .replace(/0/g, 'O')
    .replace(/[1L]/g, 'I')
    .replace(/5/g, 'S')
    .replace(/8/g, 'B')
    .replace(/2/g, 'Z');
}

export const TapIdAttendanceView: React.FC<TapIdAttendanceViewProps> = ({
  employees,
  attendanceLogs,
  stationAuthenticated,
  showLiveOnDutySummary = false,
  onClockIn,
  onClockOut,
  onSwitchToAdminLogin,
}) => {
  const [tapMethod, setTapMethod] = useState<AttendanceMethod>('upload');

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
      const data = await extractGovIdData(imageDataUrl, mimeType);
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
    e.target.value = '';
    if (!file) return;
    setOcrError(null);
    if (file.type && !file.type.startsWith('image/')) {
      setOcrError('File harus berupa gambar kartu ID (PNG, JPG, atau WEBP).');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const result = typeof reader.result === 'string' ? reader.result : '';
      if (!result) return;
      setUploadPreview(result);
      await runOcrRequest(result, file.type || 'image/png');
    };
    reader.readAsDataURL(file);
  };

  const activeQuery = useMemo(() => {
    if (ocrResult) {
      let cleanNip = cleanNipValue(ocrResult.nip || '');
      if (cleanNip.length < 3 && ocrResult.rawText) {
        cleanNip = extractNipFromRawText(ocrResult.rawText);
      }
      return {
        nip: cleanNip,
        name: (ocrResult.fullName || '').trim(),
        summary: `OCR (${ocrResult.confidence}): ${cleanNip || '-'} · ${ocrResult.fullName || '-'}`,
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

      const confusableQuery = normalizeConfusableNip(activeQuery.nip);
      if (confusableQuery.length >= 4) {
        const fuzzyNip = employees.find(
          (e) => normalizeConfusableNip(e.nip) === confusableQuery
        );
        if (fuzzyNip) return fuzzyNip;
      }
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

  // Active on_duty log map by employeeId (keeps latest active clock-in per person)
  const activeLogByEmployeeId = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    const sorted = [...attendanceLogs]
      .filter((log) => log.status === 'on_duty')
      .sort((a, b) => b.clockInIso.localeCompare(a.clockInIso));
    for (const log of sorted) {
      if (!map.has(log.employeeId)) {
        map.set(log.employeeId, log);
      }
    }
    return map;
  }, [attendanceLogs]);

  const activeOnDutyList = useMemo(() => {
    return Array.from(activeLogByEmployeeId.values()).sort((a, b) =>
      b.clockInIso.localeCompare(a.clockInIso)
    );
  }, [activeLogByEmployeeId]);

  // Filter attendance logs strictly for the verified Government ID employee only
  const matchedEmployeeLogs = useMemo(() => {
    if (!matchedEmployee) return [];
    return attendanceLogs.filter((log) => log.employeeId === matchedEmployee.id);
  }, [attendanceLogs, matchedEmployee]);

  const handleClearScannedId = () => {
    setOcrResult(null);
    setOcrError(null);
    setUploadPreview(null);
    setCapturedPreview(null);
    setStatusBanner(null);
    setCameraError(null);
  };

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

  const matchedActiveLog = matchedEmployee
    ? activeLogByEmployeeId.get(matchedEmployee.id)
    : undefined;

  return (
    <div className="space-y-5 sm:space-y-6">
      {/* Absensi Goverment ID Card Scanner */}
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000] p-4 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-start justify-between gap-3 border-b-2 border-[#111113] dark:border-[#3B4659] pb-4">
          <div className="flex items-start gap-3">
            <div className="w-10 h-10 bg-[#111113] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-[#F8F7F4] flex items-center justify-center shrink-0">
              <CreditCard className="w-5 h-5 text-[#ea6c1f]" />
            </div>
            <div>
              <h2 className="text-lg font-bold text-[#111113] dark:text-[#F3F1EC]">
                Absensi Goverment — Presensi Pegawai
              </h2>
              <p className="text-xs text-[#111113]/70 dark:text-[#F3F1EC]/70 mt-0.5">
                Unggah foto / screenshot Kartu ID San Andreas Government atau ambil foto langsung dengan kamera untuk menampilkan profil &amp; Absen Masuk / Pulang.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5 text-xs">
            <div
              className="px-3 py-1.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-[#111113] dark:text-[#F3F1EC] flex items-center gap-2 tabular-nums"
              title="Waktu Indonesia Barat (Asia/Jakarta)"
            >
              <Clock className="w-3.5 h-3.5 text-[#d35400] dark:text-[#fb923c] shrink-0" />
              <span className="hidden sm:inline text-[#111113]/70 dark:text-[#F3F1EC]/70">
                {formatIndonesiaDateFull(nowMs)} ·
              </span>
              <span className="font-bold">{formatIndonesiaTimeWithSeconds(nowMs)}</span>
            </div>

            {matchedEmployee ? (
              <div className="px-3 py-1.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-[#111113] dark:text-[#F3F1EC] font-bold">
                STATUS:{' '}
                <span className={matchedActiveLog ? 'text-[#15803d] dark:text-emerald-400' : 'text-[#d35400] dark:text-[#fb923c]'}>
                  {matchedActiveLog ? 'SEDANG BERTUGAS' : 'OFF DUTY'}
                </span>
              </div>
            ) : (
              <div className="px-3 py-1.5 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75 font-bold">
                MENUNGGU ID GOVERMENT
              </div>
            )}
          </div>
        </div>

        {/* 2 Tap Method Switcher (Upload & Camera) */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <button
            type="button"
            onClick={() => setTapMethod('upload')}
            className={`min-h-[46px] flex items-center justify-center gap-2 px-4 py-3 border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
              tapMethod === 'upload'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#252D3B]'
            }`}
          >
            <Upload className="w-4 h-4" />
            1. Upload Foto ID Government
          </button>
          <button
            type="button"
            onClick={() => setTapMethod('camera')}
            className={`min-h-[46px] flex items-center justify-center gap-2 px-4 py-3 border border-[#111113] dark:border-[#3B4659] font-display uppercase tracking-wider text-xs font-bold transition-colors cursor-pointer ${
              tapMethod === 'camera'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white shadow-[3px_3px_0px_#d35400] dark:shadow-[3px_3px_0px_#000000]'
                : 'bg-white dark:bg-[#1E2530] text-[#111113] dark:text-[#F3F1EC] hover:bg-[#F8F7F4] dark:hover:bg-[#252D3B]'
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
                <div className="aspect-video bg-[#111113] border-2 border-[#111113] dark:border-[#3B4659] relative overflow-hidden flex items-center justify-center">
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
                      className="w-full h-full object-contain bg-[#111113]"
                    />
                  ) : (
                    <div className="text-center p-6 space-y-2">
                      <VideoOff className="w-8 h-8 text-[#F8F7F4]/50 mx-auto" />
                      <p className="font-mono text-xs text-[#F8F7F4]/70">
                        Aktifkan kamera untuk memotret kartu ID Government San Andreas.
                      </p>
                    </div>
                  )}
                  {cameraActive && (
                    <div className="absolute inset-4 sm:inset-6 border-2 border-dashed border-[#d35400] pointer-events-none flex items-end justify-center pb-2">
                      <span className="bg-[#111113] text-[#F8F7F4] text-[10px] px-2 py-0.5 font-mono uppercase">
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
                      className="min-h-[44px] w-full sm:w-auto inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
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
                        className="min-h-[44px] flex-1 sm:flex-none inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] transition-colors cursor-pointer disabled:opacity-50"
                      >
                        <Sparkles className="w-3.5 h-3.5" />
                        {scanningOcr ? 'Memindai ID...' : 'Ambil Foto & Pindai ID'}
                      </button>
                      <button
                        type="button"
                        onClick={stopCamera}
                        className="min-h-[44px] px-3.5 py-2.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#1E2530] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] cursor-pointer"
                      >
                        Matikan Kamera
                      </button>
                    </>
                  )}
                </div>

                {cameraError && (
                  <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
                    {cameraError}
                  </div>
                )}
              </div>
            )}

            {tapMethod === 'upload' && (
              <div className="space-y-3">
                <label className="block border-2 border-dashed border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] hover:bg-white dark:hover:bg-[#252D3B] transition-colors p-6 text-center cursor-pointer">
                  <Upload className="w-6 h-6 text-[#d35400] dark:text-[#fb923c] mx-auto mb-2" />
                  <div className="font-display uppercase tracking-wider text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
                    Klik untuk Unggah Foto / Screenshot Kartu ID Government
                  </div>
                  <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                    FORMAT PNG, JPG, WEBP — NIP &amp; NAMA DIBACA OTOMATIS
                  </div>
                  <input
                    type="file"
                    accept="image/png,image/jpeg,image/webp"
                    onChange={handleFileUpload}
                    className="hidden"
                  />
                </label>

                {uploadPreview && (
                  <div className="border-2 border-[#111113] dark:border-[#3B4659] bg-[#111113] p-2">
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
              <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] font-mono text-xs text-[#111113] dark:text-[#F3F1EC] flex items-center gap-2">
                <Sparkles className="w-4 h-4 animate-pulse text-[#d35400] dark:text-[#fb923c]" />
                Membaca NIP &amp; identitas pada gambar Kartu ID...
              </div>
            )}

            {ocrError && (
              <div className="p-3 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
                {ocrError}
              </div>
            )}

            {ocrResult && (tapMethod === 'camera' || tapMethod === 'upload') && (
              <div className="p-3 bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] text-xs space-y-1">
                <div className="v1-label">
                  Hasil Pemindaian Kartu ID (Akurasi: {ocrResult.confidence})
                </div>
                <div className="font-mono text-[#111113] dark:text-[#F3F1EC]">
                  CITIZEN ID / NIP: <strong>{activeQuery.nip || 'Tidak terbaca'}</strong> · NAMA:{' '}
                  <strong>{activeQuery.name || 'Tidak terbaca'}</strong>
                </div>
                {(ocrResult.rankTitle || ocrResult.departmentName) && (
                  <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                    JABATAN/DIVISI TERTERA: {ocrResult.rankTitle || '—'} /{' '}
                    {ocrResult.departmentName || '—'}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Right Pane: Verified Tap ID Result & Instant Clock In/Out */}
          <div className="lg:col-span-6 flex flex-col justify-between border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-4 sm:p-5 space-y-4">
            {!stationAuthenticated ? (
              <div className="flex-1 flex flex-col justify-center items-start space-y-3 p-2">
                <div className="inline-flex items-center gap-2 font-mono text-xs font-bold text-[#d35400] dark:text-[#fb923c] bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] px-3 py-1.5">
                  <ShieldAlert className="w-4 h-4" />
                  TERMINAL MENUNGGU KONEKSI ADMIN &amp; HR
                </div>
                <p className="text-xs text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed">
                  Untuk mengambil daftar pegawai resmi serta menyimpan absensi masuk/pulang ke database &amp; spreadsheet Google Drive, Admin/HR harus masuk terlebih dahulu di tab <strong>Admin Login</strong> atau mengaktifkan <strong>Mode Absensi Goverment</strong>.
                </p>
                {onSwitchToAdminLogin && (
                  <button
                    type="button"
                    onClick={onSwitchToAdminLogin}
                    className="min-h-[44px] px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white cursor-pointer"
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
                    <div className="flex items-start justify-between gap-3 border-b-2 border-[#111113] dark:border-[#3B4659] pb-3">
                      <div className="min-w-0">
                        <div className="inline-flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider font-bold text-emerald-900 dark:text-emerald-300 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-emerald-700 px-2 py-0.5 mb-2">
                          <UserCheck className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-400" />
                          Identitas Terverifikasi
                        </div>
                        <h3 className="text-xl font-bold text-[#111113] dark:text-[#F3F1EC] leading-none truncate">
                          {matchedEmployee.fullName}
                        </h3>
                        <p className="text-xs font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-1">
                          {matchedEmployee.nip}
                        </p>
                      </div>
                      <div className="flex items-center gap-2 shrink-0 mt-1">
                        <span
                          className="w-5 h-5 border border-[#111113] dark:border-[#F3F1EC]/40"
                          style={{ backgroundColor: rank.tieSwatchHex }}
                          title={`Dasi ${rank.tieColor}`}
                        />
                        <button
                          type="button"
                          onClick={handleClearScannedId}
                          title="Bersihkan / Ganti ID Goverment"
                          className="min-h-[38px] inline-flex items-center gap-1 px-2.5 py-1 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#ea6c1f] cursor-pointer"
                        >
                          <RotateCcw className="w-3 h-3" />
                          Ganti ID
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 sm:gap-3 text-xs">
                      <div className="bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] p-3">
                        <div className="v1-label">Jabatan</div>
                        <div className="font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">{rank.title}</div>
                      </div>
                      <div className="bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] p-3">
                        <div className="v1-label">Divisi</div>
                        <div className="font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                          {dept ? dept.shortName : 'Belum Ditentukan'}
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] p-3">
                        <div className="v1-label">Jam Duty Mingguan</div>
                        <div className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC] mt-0.5">
                          {matchedEmployee.weeklyDutyHours.toFixed(2)} JAM
                        </div>
                      </div>
                      <div className="bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] p-3">
                        <div className="v1-label">Status Shift (WIB)</div>
                        <div
                          className={`font-mono font-bold mt-0.5 ${
                            activeLog ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#111113]/65 dark:text-[#F3F1EC]/65'
                          }`}
                        >
                          {activeLog
                            ? `BERTUGAS (${formatDurationClock(activeLog.clockInIso, nowMs)})`
                            : 'OFF DUTY'}
                        </div>
                        {activeLog && (
                          <div className="text-[10px] font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                            Masuk: {formatIndonesiaTimeShort(activeLog.clockInIso)}
                          </div>
                        )}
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
                            activeQuery.summary || 'Absensi Goverment Terverifikasi'
                          )
                        }
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#15803d] text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#111113] dark:hover:bg-emerald-600 transition-colors cursor-pointer disabled:opacity-40"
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
                        className="min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer disabled:opacity-40"
                      >
                        <LogOut className="w-4 h-4" />
                        Absen Pulang
                      </button>
                    </div>
                  </div>
                );
              })()
            ) : (
              <div className="flex-1 flex flex-col justify-center items-center text-center p-4 space-y-2.5">
                <CreditCard className="w-8 h-8 text-[#111113]/30 dark:text-[#F3F1EC]/30" />
                <div className="font-display uppercase text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
                  {activeQuery.nip || activeQuery.name
                    ? `Data "${activeQuery.nip || activeQuery.name}" tidak ditemukan di basis data.`
                    : 'Masukkan Kartu ID Goverment Terlebih Dahulu'}
                </div>
                <p className="text-xs text-[#111113]/65 dark:text-[#F3F1EC]/65 max-w-sm">
                  Unggah foto/screenshot kartu ID Goverment di sebelah kiri atau pindai dengan kamera untuk menampilkan data profil dan melakukan Absen Masuk / Pulang.
                </p>
                {(ocrResult || ocrError || uploadPreview || capturedPreview) && (
                  <button
                    type="button"
                    onClick={handleClearScannedId}
                    className="min-h-[44px] inline-flex items-center gap-1.5 px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[11px] font-bold uppercase text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] cursor-pointer"
                  >
                    <RotateCcw className="w-3 h-3" />
                    Bersihkan Pemindaian
                  </button>
                )}
              </div>
            )}
          </div>
        </div>

        {statusBanner && (
          <div
            className={`p-3.5 border-2 text-xs font-mono flex items-center justify-between gap-2 ${
              statusBanner.type === 'success'
                ? 'bg-emerald-50 dark:bg-emerald-950/50 border-[#15803d] dark:border-emerald-700 text-emerald-950 dark:text-emerald-300'
                : 'bg-red-50 dark:bg-red-950/50 border-[#b91c1c] dark:border-red-700 text-[#991b1b] dark:text-red-300'
            }`}
          >
            <span className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              {statusBanner.message}
            </span>
            <button
              type="button"
              onClick={() => setStatusBanner(null)}
              className="min-h-[36px] px-2 font-display uppercase tracking-wider font-bold underline cursor-pointer shrink-0"
            >
              Tutup
            </button>
          </div>
        )}
      </div>

      {/* Attendance Log History — displayed strictly for the verified ID Goverment employee */}
      {stationAuthenticated && matchedEmployee && matchedEmployeeLogs.length > 0 && (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-center justify-between">
            <h3 className="text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
              Riwayat Presensi — {matchedEmployee.fullName} ({matchedEmployeeLogs.length})
            </h3>
          </div>

          {/* Mobile Log Cards */}
          <div className="md:hidden divide-y divide-[#111113]/20 dark:divide-[#3B4659] max-h-80 overflow-y-auto">
            {matchedEmployeeLogs.slice(0, 30).map((log) => (
              <div key={log.id} className="p-3.5 space-y-1.5 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC]">
                    {formatIndonesiaDateLabel(log.date)}
                  </span>
                  <span
                    className={`font-mono text-[11px] font-bold ${
                      log.status === 'on_duty' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#111113]/65 dark:text-[#F3F1EC]/65'
                    }`}
                  >
                    {log.status === 'on_duty' ? 'BERTUGAS' : 'SELESAI'}
                  </span>
                </div>
                <div className="flex items-center justify-between font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                  <span>
                    {formatIndonesiaTimeShort(log.clockInIso)} → {formatIndonesiaTimeShort(log.clockOutIso)}
                  </span>
                  <span className="font-bold text-[#111113] dark:text-[#F3F1EC]">
                    {log.durationHours > 0 ? `${log.durationHours.toFixed(2)}j` : '—'}
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Desktop Log Table */}
          <div className="hidden md:block overflow-x-auto max-h-72 overflow-y-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] font-mono text-[10px] font-bold text-[#111113]/75 dark:text-[#F3F1EC]/75 uppercase tracking-[0.12em]">
                  <th className="py-2 px-4">Tanggal</th>
                  <th className="py-2 px-3">Pegawai</th>
                  <th className="py-2 px-3">Metode Absensi</th>
                  <th className="py-2 px-3">Masuk (WIB)</th>
                  <th className="py-2 px-3">Pulang (WIB)</th>
                  <th className="py-2 px-3 text-right">Durasi</th>
                  <th className="py-2 px-4 text-right">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#111113]/15 dark:divide-[#3B4659] text-xs">
                {matchedEmployeeLogs.slice(0, 30).map((log) => (
                  <tr key={log.id} className="hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]">
                    <td className="py-2 px-4 font-mono text-[#111113]/75 dark:text-[#F3F1EC]/75">
                      {formatIndonesiaDateLabel(log.date)}
                    </td>
                    <td className="py-2 px-3">
                      <span className="font-semibold text-[#111113] dark:text-[#F3F1EC]">{log.employeeName}</span>{' '}
                      <span className="font-mono text-[#111113]/55 dark:text-[#F3F1EC]/55">({log.nip})</span>
                    </td>
                    <td className="py-2 px-3 font-mono text-[11px] text-[#111113]/75 dark:text-[#F3F1EC]/75">
                      {log.tapMethod === 'camera'
                        ? 'FOTO KAMERA'
                        : log.tapMethod === 'upload'
                        ? 'UPLOAD ID'
                        : log.tapMethod === 'copy_paste'
                        ? 'INPUT ID'
                        : 'MANUAL HR'}
                    </td>
                    <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                      {formatIndonesiaTimeShort(log.clockInIso)}
                    </td>
                    <td className="py-2 px-3 font-mono text-[#111113] dark:text-[#F3F1EC]">
                      {formatIndonesiaTimeShort(log.clockOutIso)}
                    </td>
                    <td className="py-2 px-3 text-right font-mono tabular-nums font-bold text-[#111113] dark:text-[#F3F1EC]">
                      {log.durationHours > 0 ? `${log.durationHours.toFixed(2)}j` : '—'}
                    </td>
                    <td className="py-2 px-4 text-right">
                      <span
                        className={`font-mono text-[11px] font-bold ${
                          log.status === 'on_duty' ? 'text-emerald-700 dark:text-emerald-400' : 'text-[#111113]/65 dark:text-[#F3F1EC]/65'
                        }`}
                      >
                        {log.status === 'on_duty' ? 'BERTUGAS' : 'SELESAI'}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Real-time On Duty Monitor inside Admin/HR Portal Attendance tab */}
      {stationAuthenticated && showLiveOnDutySummary && (
        <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[6px_6px_0px_#111113] dark:shadow-[6px_6px_0px_#000000]">
          <div className="px-4 sm:px-5 py-3.5 border-b-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <span className="relative flex h-2.5 w-2.5">
                <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-500 opacity-75" />
                <span className="relative inline-flex rounded-full h-2.5 w-2.5 bg-emerald-600" />
              </span>
              <h3 className="text-sm font-bold text-[#111113] dark:text-[#F3F1EC]">
                Pegawai Sedang On Duty (Real-Time)
              </h3>
            </div>
            <span className="px-2.5 py-1 bg-emerald-50 dark:bg-emerald-950/60 border border-[#15803d] dark:border-emerald-700 font-mono text-xs font-bold text-emerald-800 dark:text-emerald-300 tabular-nums">
              {activeOnDutyList.length} ORANG ON DUTY
            </span>
          </div>

          {activeOnDutyList.length === 0 ? (
            <div className="p-5 text-xs font-mono text-[#111113]/65 dark:text-[#F3F1EC]/65 text-center">
              Belum ada pegawai yang sedang On Duty saat ini ({formatIndonesiaTimeWithSeconds(nowMs)}).
            </div>
          ) : (
            <div className="divide-y divide-[#111113]/15 dark:divide-[#3B4659]">
              {activeOnDutyList.map((log) => {
                const rank = RANK_MAP[log.rankId];
                const dept = log.departmentId ? DEPARTMENT_MAP[log.departmentId] : null;
                return (
                  <div
                    key={log.id}
                    className="px-4 sm:px-5 py-3 flex flex-wrap items-center justify-between gap-3 text-xs"
                  >
                    <div className="min-w-0">
                      <div className="font-semibold text-[#111113] dark:text-[#F3F1EC] flex items-center gap-2">
                        <span
                          className="w-2.5 h-2.5 border border-[#111113] dark:border-[#F3F1EC]/40 shrink-0"
                          style={{ backgroundColor: rank?.tieSwatchHex ?? '#111113' }}
                        />
                        <span className="truncate">{log.employeeName}</span>
                        <span className="font-mono text-[11px] text-[#111113]/55 dark:text-[#F3F1EC]/55">
                          ({log.nip})
                        </span>
                      </div>
                      <div className="font-mono text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65 mt-0.5">
                        {rank?.title ?? log.rankId} · {dept ? dept.shortName : 'Tanpa Divisi'}
                      </div>
                    </div>
                    <div className="text-right font-mono tabular-nums shrink-0">
                      <div className="font-bold text-emerald-700 dark:text-emerald-400">
                        {formatDurationClock(log.clockInIso, nowMs)}
                      </div>
                      <div className="text-[11px] text-[#111113]/65 dark:text-[#F3F1EC]/65">
                        Masuk {formatIndonesiaTimeShort(log.clockInIso)}
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
};
