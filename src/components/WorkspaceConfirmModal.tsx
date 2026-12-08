import React from 'react';
import { AlertTriangle, FileSpreadsheet, X } from 'lucide-react';

export interface WorkspaceConfirmRequest {
  title: string;
  description: string;
  targetFileName: string;
  affectedSummary: string[];
  confirmLabel?: string;
  danger?: boolean;
  onConfirm: () => Promise<void> | void;
}

interface WorkspaceConfirmModalProps {
  request: WorkspaceConfirmRequest | null;
  busy: boolean;
  onCancel: () => void;
}

export const WorkspaceConfirmModal: React.FC<WorkspaceConfirmModalProps> = ({
  request,
  busy,
  onCancel,
}) => {
  if (!request) return null;

  return (
    <div className="fixed inset-0 z-[70] bg-[#111113]/65 flex items-center justify-center p-4">
      <div className="bg-white border-2 border-[#111113] w-full max-w-lg shadow-[8px_8px_0px_#111113]">
        <div className="px-5 py-4 border-b-2 border-[#111113] flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 border border-[#111113] flex items-center justify-center shrink-0 ${
                request.danger
                  ? 'bg-[#d35400] text-white'
                  : 'bg-[#111113] text-[#F8F7F4]'
              }`}
            >
              {request.danger ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-[#111113] leading-tight">
                {request.title}
              </h3>
              <p className="v1-label mt-0.5">
                Konfirmasi Perubahan File Google Drive &amp; Sheets
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="text-[#111113]/60 hover:text-[#111113] cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-[#111113]/85 leading-relaxed">{request.description}</p>

          <div className="bg-[#F8F7F4] border border-[#111113] p-3.5 space-y-2.5">
            <div>
              <span className="v1-label block mb-1">
                File Target di Google Drive
              </span>
              <span className="font-mono font-bold text-[#111113]">
                {request.targetFileName}
              </span>
            </div>
            {request.affectedSummary.length > 0 && (
              <div className="border-t border-[#111113]/30 pt-2.5">
                <span className="v1-label block mb-1.5">
                  Rincian Data yang Akan Diubah
                </span>
                <ul className="space-y-1 text-[#111113]/85 font-mono text-[11px] list-disc pl-4">
                  {request.affectedSummary.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-[#F8F7F4] border-t-2 border-[#111113] flex items-center justify-end gap-2.5">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 border border-[#111113] bg-white font-display uppercase tracking-wider text-xs font-bold text-[#111113] hover:bg-[#111113] hover:text-[#F8F7F4] transition-colors cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={request.onConfirm}
            className={`px-4 py-2 font-display uppercase tracking-wider text-xs font-bold text-[#F8F7F4] cursor-pointer disabled:opacity-50 transition-colors ${
              request.danger
                ? 'bg-[#b91c1c] hover:bg-[#991b1b]'
                : 'bg-[#111113] hover:bg-[#d35400] hover:text-white'
            }`}
          >
            {busy ? 'Memproses...' : request.confirmLabel || 'Konfirmasi & Terapkan'}
          </button>
        </div>
      </div>
    </div>
  );
};
