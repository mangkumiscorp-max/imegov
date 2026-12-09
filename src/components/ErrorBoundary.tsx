import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, message: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error.message || 'Terjadi kesalahan pada aplikasi.',
    };
  }

  render() {
    if (this.state.hasError) {
      let friendlyMessage = this.state.message;
      try {
        const parsed = JSON.parse(this.state.message);
        if (parsed?.error) {
          friendlyMessage = `Akses data (${parsed.operationType} pada ${parsed.path ?? 'koleksi'}): ${parsed.error}`;
        }
      } catch {
        // Keep original message
      }

      return (
        <div className="min-h-screen bg-[#F8F7F4] dark:bg-[#0D1117] flex items-center justify-center p-4 sm:p-6">
          <div className="max-w-lg w-full bg-white dark:bg-[#161B22] border-2 border-[#111113] dark:border-[#3B4659] shadow-[8px_8px_0px_#111113] dark:shadow-[8px_8px_0px_#000000] p-6 sm:p-8">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-[#d35400] shrink-0 mt-1" />
              <div className="space-y-2">
                <div className="v1-label">Peringatan Sistem</div>
                <h2 className="text-xl font-bold text-[#111113] dark:text-[#F3F1EC]">
                  Gangguan Sistem Terdeteksi
                </h2>
                <p className="text-sm text-[#111113]/80 dark:text-[#F3F1EC]/80 leading-relaxed break-words">
                  {friendlyMessage}
                </p>
                <button
                  type="button"
                  onClick={() => window.location.reload()}
                  className="mt-4 min-h-[44px] inline-flex items-center gap-2 px-4 py-2.5 bg-[#111113] dark:bg-[#ea6c1f] text-[#F8F7F4] dark:text-white font-display uppercase tracking-wider text-xs font-bold hover:bg-[#d35400] hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  Muat Ulang Halaman
                </button>
              </div>
            </div>
          </div>
        </div>
      );
    }

    return this.props.children;
  }
}
