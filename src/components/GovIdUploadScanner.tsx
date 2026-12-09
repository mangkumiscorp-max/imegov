import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, CreditCard, Sparkles, Upload, VideoOff, X } from 'lucide-react';
import { RankId } from '../types/hr';
import { extractGovIdData, mapPositionToRankId } from '../utils/govIdOcr';

export { mapPositionToRankId };

export interface GovIdOcrPayload {
  nip: string;
  firstName?: string;
  lastName?: string;
  fullName: string;
  rankTitle: string;
  departmentName: string;
  dob?: string;
  sex?: string;
  rawText: string;
  confidence: string;
  mappedRankId: RankId;
}

interface GovIdUploadScannerProps {
  onExtracted: (data: GovIdOcrPayload) => void;
  compact?: boolean;
}

export const GovIdUploadScanner: React.FC<GovIdUploadScannerProps> = ({
  onExtracted,
  compact = false,
}) => {
  const [mode, setMode] = useState<'upload' | 'camera'>('upload');
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [scanning, setScanning] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<GovIdOcrPayload | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const [cameraActive, setCameraActive] = useState(false);

  const stopCamera = () => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    setCameraActive(false);
  };

  useEffect(() => {
    if (mode !== 'camera') {
      stopCamera();
    }
    return () => {
      stopCamera();
    };
  }, [mode]);

  const scanImage = async (dataUrl: string, mimeType: string) => {
    setScanning(true);
    setError(null);
    setResult(null);
    try {
      const ocr = await extractGovIdData(dataUrl, mimeType);
      const mappedRankId = mapPositionToRankId(ocr.rankTitle || '');
      const payload: GovIdOcrPayload = {
        ...ocr,
        mappedRankId,
      };
      setResult(payload);
      onExtracted(payload);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'Gagal membaca kartu ID Government.'
      );
    } finally {
      setScanning(false);
    }
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    if (file.type && !file.type.startsWith('image/')) {
      setError('Lampiran harus berupa gambar kartu ID (PNG, JPG, atau WEBP).');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setPreviewUrl(dataUrl);
      await scanImage(dataUrl, file.type || 'image/png');
    };
    reader.readAsDataURL(file);
  };

  const startCamera = async () => {
    setError(null);
    if (!navigator.mediaDevices?.getUserMedia) {
      setError('Browser tidak mendukung akses kamera.');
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
      setError(
        err instanceof Error
          ? `Kamera tidak dapat diakses: ${err.message}`
          : 'Kamera tidak tersedia.'
      );
    }
  };

  const captureFromCamera = async () => {
    const video = videoRef.current;
    if (!video || !video.videoWidth || !video.videoHeight) {
      setError('Kamera belum siap.');
      return;
    }
    const canvas = document.createElement('canvas');
    canvas.width = video.videoWidth;
    canvas.height = video.videoHeight;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
    setPreviewUrl(dataUrl);
    stopCamera();
    await scanImage(dataUrl, 'image/jpeg');
  };

  return (
    <div className="border-2 border-[#111113] dark:border-[#3B4659] bg-[#F8F7F4] dark:bg-[#1E2530] p-3.5 sm:p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 font-mono text-[11px] uppercase tracking-wider font-bold text-[#111113] dark:text-[#F3F1EC]">
          <CreditCard className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] shrink-0" />
          <span>Pindai Kartu ID Government (Otomatis Isi Nama, Citizen ID &amp; Jabatan)</span>
        </div>

        <div className="inline-flex border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-mono text-[10px] uppercase tracking-wider font-bold">
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`min-h-[36px] px-2.5 py-1 inline-flex items-center gap-1 cursor-pointer ${
              mode === 'upload'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                : 'text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
            }`}
          >
            <Upload className="w-3 h-3" />
            Upload ID
          </button>
          <button
            type="button"
            onClick={() => setMode('camera')}
            className={`min-h-[36px] px-2.5 py-1 inline-flex items-center gap-1 border-l border-[#111113] dark:border-[#3B4659] cursor-pointer ${
              mode === 'camera'
                ? 'bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white'
                : 'text-[#111113]/70 dark:text-[#F3F1EC]/70 hover:bg-[#F8F7F4] dark:hover:bg-[#1E2530]'
            }`}
          >
            <Camera className="w-3 h-3" />
            Kamera
          </button>
        </div>
      </div>

      {mode === 'upload' ? (
        <label
          className={`block border border-dashed border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] hover:bg-[#F8F7F4] dark:hover:bg-[#252D3B] transition-colors text-center cursor-pointer ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          <Upload className="w-4 h-4 text-[#d35400] dark:text-[#fb923c] mx-auto mb-1" />
          <div className="font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC]">
            Lampirkan Foto / Screenshot Kartu San Andreas Government ID
          </div>
          <div className="font-mono text-[10px] text-[#111113]/60 dark:text-[#F3F1EC]/65 mt-0.5">
            Otomatis membaca First/Last Name, Citizen ID, dan Position (PNG, JPG, WEBP)
          </div>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={handleFileChange}
            className="hidden"
          />
        </label>
      ) : (
        <div className="space-y-2">
          <div className="aspect-video max-h-44 w-full bg-[#111113] border border-[#111113] dark:border-[#3B4659] flex items-center justify-center overflow-hidden">
            {cameraActive ? (
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            ) : (
              <div className="text-center text-[#F8F7F4]/70 font-mono text-xs p-3">
                <VideoOff className="w-6 h-6 mx-auto mb-1 text-[#F8F7F4]/50" />
                Nyalakan kamera untuk memotret kartu ID Government.
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] cursor-pointer"
              >
                <Camera className="w-3.5 h-3.5" />
                Nyalakan Kamera
              </button>
            ) : (
              <>
                <button
                  type="button"
                  disabled={scanning}
                  onClick={captureFromCamera}
                  className="min-h-[40px] inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#d35400] text-white font-display uppercase tracking-wider text-xs font-bold cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ambil Foto &amp; Isi Data
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="min-h-[40px] px-3 py-1.5 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] cursor-pointer"
                >
                  Matikan
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="relative border border-[#111113] dark:border-[#3B4659] bg-[#111113] p-1.5 flex items-center justify-center">
          <img
            src={previewUrl}
            alt="Lampiran Kartu ID Government"
            className="max-h-36 object-contain"
          />
          <button
            type="button"
            onClick={() => {
              setPreviewUrl(null);
              setResult(null);
              setError(null);
            }}
            title="Hapus pratinjau"
            className="absolute top-1.5 right-1.5 min-w-[32px] min-h-[32px] inline-flex items-center justify-center p-1 bg-[#111113] border border-[#F8F7F4] text-[#F8F7F4] hover:bg-[#d35400] cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {scanning && (
        <div className="p-2.5 bg-white dark:bg-[#161B22] border border-[#111113] dark:border-[#3B4659] font-mono text-xs text-[#111113] dark:text-[#F3F1EC] flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 animate-pulse text-[#d35400] dark:text-[#fb923c]" />
          Membaca Citizen ID, Nama, dan Jabatan dari Kartu ID Government...
        </div>
      )}

      {error && (
        <div className="p-2.5 bg-red-50 dark:bg-red-950/50 border border-[#b91c1c] dark:border-red-700 font-mono text-xs text-[#991b1b] dark:text-red-300">
          {error}
        </div>
      )}

      {result && (
        <div className="p-2.5 bg-emerald-50 dark:bg-emerald-950/50 border border-[#15803d] dark:border-emerald-700 text-xs text-emerald-950 dark:text-emerald-300 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700 dark:text-emerald-400" />
          <div className="space-y-0.5">
            <div className="font-mono font-bold uppercase text-[11px]">
              Data ID Terbaca (Akurasi: {result.confidence})
            </div>
            <div className="font-mono text-[11px]">
              Citizen ID/NIP: <strong>{result.nip || '—'}</strong> · Nama:{' '}
              <strong>{result.fullName || '—'}</strong>
              {result.rankTitle ? ` · Position: ${result.rankTitle}` : ''}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
