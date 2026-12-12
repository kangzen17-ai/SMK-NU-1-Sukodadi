import React from 'react';
import { AlertTriangle, ExternalLink, LogOut, RotateCw } from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  getFirebaseConsoleLinks,
  signOutFirebase,
} from '../firebase';

interface ErrorBoundaryState {
  hasError: boolean;
  errorMessage: string;
}

export class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  ErrorBoundaryState
> {
  constructor(props: { children: React.ReactNode }) {
    super(props);
    this.state = { hasError: false, errorMessage: '' };
  }

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      errorMessage: error?.message || 'Terjadi kesalahan pada aplikasi.',
    };
  }

  componentDidCatch(error: Error): void {
    console.error('ErrorBoundary caught:', error);
  }

  render(): React.ReactNode {
    if (!this.state.hasError) {
      return this.props.children;
    }

    let friendlyDetail = this.state.errorMessage;
    let isPermissionOrRulesError = false;
    try {
      const parsed = JSON.parse(this.state.errorMessage) as {
        error?: string;
        operationType?: string;
        path?: string;
      };
      if (parsed?.error) {
        isPermissionOrRulesError =
          parsed.error.toLowerCase().includes('permission') ||
          parsed.error.toLowerCase().includes('insufficient');
        friendlyDetail = `Operasi Firestore (${parsed.operationType || 'akses'} pada "${parsed.path || '-'}") gagal: ${parsed.error}`;
      }
    } catch {
      isPermissionOrRulesError =
        this.state.errorMessage.toLowerCase().includes('permission') ||
        this.state.errorMessage.toLowerCase().includes('insufficient');
    }

    const consoleLinks = getFirebaseConsoleLinks();

    return (
      <div className="min-h-screen bg-[#f4f7fb] flex items-center justify-center p-4">
        <div className="card-3d max-w-xl w-full rounded-2xl p-6 space-y-4 bg-white border border-rose-200">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
              <AlertTriangle className="w-6 h-6" />
            </div>
            <div>
              <h1 className="text-lg font-extrabold text-slate-900">
                Terjadi Gangguan Koneksi / Izin Database
              </h1>
              <p className="text-xs text-slate-500">
                SMK NU 1 SUKODADI · Firebase Project: {FIREBASE_PROJECT_ID}
              </p>
            </div>
          </div>

          <div className="rounded-xl bg-rose-50 border border-rose-200 p-3 text-xs text-rose-900 break-words">
            {friendlyDetail}
          </div>

          {isPermissionOrRulesError && (
            <div className="rounded-xl bg-amber-50 border border-amber-200 p-3.5 text-xs text-amber-950 space-y-2">
              <div className="font-bold">Solusi Cepat Izin Firestore:</div>
              <p>
                Pastikan <strong>Firestore Database</strong> sudah dibuat pada proyek{' '}
                <code className="font-mono-num font-bold">{FIREBASE_PROJECT_ID}</code> dan isi file{' '}
                <code className="font-mono-num font-bold">firestore.rules</code> sudah ditempelkan serta di-<strong>Publish</strong> di Firebase Console.
              </p>
              <a
                href={consoleLinks.firestoreRules}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 font-bold text-sky-700 underline"
              >
                <span>Buka Tab Rules di Firebase Console</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => window.location.reload()}
              className="btn-3d-emerald px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <RotateCw className="w-4 h-4" />
              <span>Muat Ulang Aplikasi</span>
            </button>

            <button
              type="button"
              onClick={async () => {
                try {
                  await signOutFirebase();
                } catch {
                  // ignore
                }
                window.location.reload();
              }}
              className="btn-3d-neutral px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Keluar Google & Pakai Mode Lokal</span>
            </button>
          </div>
        </div>
      </div>
    );
  }
}
