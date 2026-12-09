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
    <div className="fixed inset-0 z-[70] bg-[#111113]/65 dark:bg-black/75 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4">
      <div className="bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] w-full max-w-lg shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] max-h-[90dvh] flex flex-col overflow-hidden">
        <div className="px-4 sm:px-5 py-4 border-b-2 border-[#111113] dark:border-[#3B4659] flex items-start justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3">
            <div
              className={`w-9 h-9 border border-[#111113] dark:border-[#3B4659] flex items-center justify-center shrink-0 ${
                request.danger
                  ? 'bg-[#d35400] text-white'
                  : 'bg-[#111113] dark:bg-[#1E2530] text-[#F8F7F4]'
              }`}
            >
              {request.danger ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-base font-bold text-[#111113] dark:text-[#F3F1EC] leading-tight">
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
            className="min-w-[40px] min-h-[40px] inline-flex items-center justify-center text-[#111113]/60 dark:text-[#F3F1EC]/65 hover:text-[#111113] dark:hover:text-[#F3F1EC] cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-4 sm:p-5 space-y-4 text-xs overflow-y-auto">
          <p className="text-[#111113]/85 dark:text-[#F3F1EC]/85 leading-relaxed">{request.description}</p>

          <div className="bg-[#F8F7F4] dark:bg-[#1E2530] border border-[#111113] dark:border-[#3B4659] p-3.5 space-y-2.5">
            <div>
              <span className="v1-label block mb-1">
                File Target di Google Drive
              </span>
              <span className="font-mono font-bold text-[#111113] dark:text-[#F3F1EC] break-all">
                {request.targetFileName}
              </span>
            </div>
            {request.affectedSummary.length > 0 && (
              <div className="border-t border-[#111113]/30 dark:border-[#3B4659] pt-2.5">
                <span className="v1-label block mb-1.5">
                  Rincian Data yang Akan Diubah
                </span>
                <ul className="space-y-1 text-[#111113]/85 dark:text-[#F3F1EC]/85 font-mono text-[11px] list-disc pl-4">
                  {request.affectedSummary.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="px-4 sm:px-5 py-3.5 bg-[#F8F7F4] dark:bg-[#0D1117] border-t-2 border-[#111113] dark:border-[#3B4659] flex flex-wrap items-center justify-end gap-2.5 shrink-0">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="min-h-[44px] px-4 py-2 border border-[#111113] dark:border-[#3B4659] bg-white dark:bg-[#161B22] font-display uppercase tracking-wider text-xs font-bold text-[#111113] dark:text-[#F3F1EC] hover:bg-[#111113] hover:text-[#F8F7F4] dark:hover:bg-[#1E2530] transition-colors cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={request.onConfirm}
            className={`min-h-[44px] px-4 py-2 font-display uppercase tracking-wider text-xs font-bold text-[#F8F7F4] cursor-pointer disabled:opacity-50 transition-colors ${
              request.danger
                ? 'bg-[#b91c1c] hover:bg-[#991b1b]'
                : 'bg-[#111113] dark:bg-[#ea6c1f] hover:bg-[#d35400] hover:text-white'
            }`}
          >
            {busy ? 'Memproses...' : request.confirmLabel || 'Konfirmasi & Terapkan'}
          </button>
        </div>
      </div>
    </div>
  );
};
