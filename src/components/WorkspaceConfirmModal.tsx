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
    <div className="fixed inset-0 z-[70] bg-slate-900/50 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-300 w-full max-w-lg shadow-lg">
        <div className="px-5 py-4 border-b border-slate-200 flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <div
              className={`w-8 h-8 flex items-center justify-center shrink-0 ${
                request.danger
                  ? 'bg-red-100 text-red-700'
                  : 'bg-slate-900 text-white'
              }`}
            >
              {request.danger ? (
                <AlertTriangle className="w-4 h-4" />
              ) : (
                <FileSpreadsheet className="w-4 h-4" />
              )}
            </div>
            <div>
              <h3 className="text-sm font-bold text-slate-900">{request.title}</h3>
              <p className="text-[11px] text-slate-500">
                Konfirmasi Perubahan File Google Drive &amp; Sheets
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="text-slate-400 hover:text-slate-700 cursor-pointer disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 space-y-4 text-xs">
          <p className="text-slate-700 leading-relaxed">{request.description}</p>

          <div className="bg-slate-50 border border-slate-200 p-3 space-y-2">
            <div>
              <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block">
                File Target di Google Drive
              </span>
              <span className="font-semibold text-slate-900">{request.targetFileName}</span>
            </div>
            {request.affectedSummary.length > 0 && (
              <div className="border-t border-slate-200 pt-2">
                <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 block mb-1">
                  Rincian Data yang Akan Diubah
                </span>
                <ul className="space-y-1 text-slate-700 list-disc pl-4">
                  {request.affectedSummary.map((line, idx) => (
                    <li key={idx}>{line}</li>
                  ))}
                </ul>
              </div>
            )}
          </div>
        </div>

        <div className="px-5 py-3.5 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={onCancel}
            className="px-4 py-2 border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-100 cursor-pointer disabled:opacity-50"
          >
            Batal
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={request.onConfirm}
            className={`px-4 py-2 text-xs font-semibold text-white cursor-pointer disabled:opacity-50 ${
              request.danger
                ? 'bg-red-700 hover:bg-red-800'
                : 'bg-slate-900 hover:bg-slate-800'
            }`}
          >
            {busy ? 'Memproses...' : request.confirmLabel || 'Konfirmasi & Terapkan'}
          </button>
        </div>
      </div>
    </div>
  );
};
