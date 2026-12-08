import React, { useEffect, useRef, useState } from 'react';
import { Camera, CheckCircle2, CreditCard, Sparkles, Upload, VideoOff, X } from 'lucide-react';
import { RankId } from '../types/hr';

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

export function mapPositionToRankId(positionText: string): RankId {
  const norm = positionText.trim().toLowerCase();
  if (!norm) return 'intern';
  if (norm.includes('inspector general') && norm.includes('deputy')) return 'deputy_inspector_general';
  if (norm.includes('inspector general')) return 'inspector_general';
  if (norm.includes('vice president')) return 'vice_president';
  if (norm.includes('president')) return 'president';
  if (norm.includes('executive secretary') && norm.includes('deputy')) return 'deputy_executive_secretary';
  if (norm.includes('executive secretary')) return 'executive_secretary';
  if (norm.includes('director') && norm.includes('hr')) return 'director_hr';
  if (norm.includes('deputy') && norm.includes('hr')) return 'deputy_hr';
  if (norm.includes('head of ministry') || norm === 'hom') return 'head_of_ministry';
  if (norm.includes('deputy of ministry')) return 'deputy_of_ministry';
  if (norm.includes('secretary')) return 'secretary_department';
  if (norm.includes('chief')) return 'chief_executive';
  if (norm.includes('senior')) return 'senior_staff';
  if (norm.includes('staff')) return 'staff_office';
  return 'intern';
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
      const res = await fetch('/api/ocr-gov-id', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ imageBase64: dataUrl, mimeType }),
      });
      const json = (await res.json()) as Omit<GovIdOcrPayload, 'mappedRankId'> & {
        error?: string;
      };
      if (!res.ok) {
        throw new Error(json.error || 'Gagal memindai kartu ID Government.');
      }

      const cleanNip = (json.nip || '').trim().toUpperCase().replace(/[^A-Z0-9-]/g, '');
      const cleanName = (json.fullName || '').trim();
      const mappedRankId = mapPositionToRankId(json.rankTitle || '');

      const payload: GovIdOcrPayload = {
        ...json,
        nip: cleanNip,
        fullName: cleanName,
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
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setError('Lampiran harus berupa gambar kartu ID (PNG, JPG, atau WEBP).');
      return;
    }
    setError(null);
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      setPreviewUrl(dataUrl);
      await scanImage(dataUrl, file.type);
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
    <div className="border border-slate-200 bg-slate-50/70 p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs font-semibold text-slate-900">
          <CreditCard className="w-4 h-4 text-slate-800 shrink-0" />
          <span>Pindai Kartu ID Government (Otomatis Isi Nama, Citizen ID / NIP &amp; Jabatan)</span>
        </div>

        <div className="inline-flex border border-slate-300 bg-white text-[11px] font-semibold">
          <button
            type="button"
            onClick={() => setMode('upload')}
            className={`px-2.5 py-1 inline-flex items-center gap-1 cursor-pointer ${
              mode === 'upload' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Upload className="w-3 h-3" />
            Upload ID
          </button>
          <button
            type="button"
            onClick={() => setMode('camera')}
            className={`px-2.5 py-1 inline-flex items-center gap-1 cursor-pointer ${
              mode === 'camera' ? 'bg-slate-900 text-white' : 'text-slate-600 hover:bg-slate-50'
            }`}
          >
            <Camera className="w-3 h-3" />
            Kamera
          </button>
        </div>
      </div>

      {mode === 'upload' ? (
        <label
          className={`block border border-dashed border-slate-300 bg-white hover:bg-slate-50 transition-colors text-center cursor-pointer ${
            compact ? 'p-3' : 'p-4'
          }`}
        >
          <Upload className="w-4 h-4 text-slate-500 mx-auto mb-1" />
          <div className="text-xs font-semibold text-slate-800">
            Lampirkan Foto / Screenshot Kartu San Andreas Government ID
          </div>
          <div className="text-[11px] text-slate-500 mt-0.5">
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
          <div className="aspect-video max-h-44 w-full bg-slate-950 border border-slate-300 flex items-center justify-center overflow-hidden">
            {cameraActive ? (
              <video ref={videoRef} autoPlay playsInline muted className="w-full h-full object-cover" />
            ) : (
              <div className="text-center text-slate-400 text-xs p-3">
                <VideoOff className="w-6 h-6 mx-auto mb-1 text-slate-500" />
                Nyalakan kamera untuk memotret kartu ID Government.
              </div>
            )}
          </div>
          <div className="flex flex-wrap gap-2">
            {!cameraActive ? (
              <button
                type="button"
                onClick={startCamera}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-slate-900 text-white text-xs font-semibold cursor-pointer"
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
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-emerald-700 text-white text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  Ambil Foto &amp; Isi Data
                </button>
                <button
                  type="button"
                  onClick={stopCamera}
                  className="px-3 py-1.5 border border-slate-300 bg-white text-xs text-slate-700 cursor-pointer"
                >
                  Matikan
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {previewUrl && (
        <div className="relative border border-slate-200 bg-slate-900 p-1.5 flex items-center justify-center">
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
            className="absolute top-1.5 right-1.5 p-1 bg-slate-900/80 text-white hover:bg-slate-900 cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {scanning && (
        <div className="p-2 bg-white border border-slate-200 text-xs text-slate-700 flex items-center gap-2">
          <Sparkles className="w-3.5 h-3.5 animate-pulse text-slate-900" />
          Membaca Citizen ID, Nama, dan Jabatan dari Kartu ID Government...
        </div>
      )}

      {error && (
        <div className="p-2 bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>
      )}

      {result && (
        <div className="p-2.5 bg-emerald-50 border border-emerald-200 text-xs text-emerald-900 flex items-start gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5 text-emerald-700" />
          <div className="space-y-0.5">
            <div className="font-semibold">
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
