import React, { useState } from 'react';
import { Check, Copy, ExternalLink, Flame, Globe, ShieldCheck, X } from 'lucide-react';
import {
  FIREBASE_PROJECT_ID,
  FIRESTORE_DATABASE_ID,
  getFirebaseConsoleLinks,
} from '../firebase';

interface FirebaseGuideModalProps {
  isOpen: boolean;
  onClose: () => void;
  onRetryGoogleSignIn: () => Promise<void>;
}

export function FirebaseGuideModal({
  isOpen,
  onClose,
  onRetryGoogleSignIn,
}: FirebaseGuideModalProps) {
  const [copiedDomain, setCopiedDomain] = useState(false);
  const [connecting, setConnecting] = useState(false);

  if (!isOpen) return null;

  const currentDomain =
    typeof window !== 'undefined' ? window.location.hostname : 'localhost';
  const links = getFirebaseConsoleLinks();

  const handleCopyDomain = async () => {
    try {
      await navigator.clipboard.writeText(currentDomain);
      setCopiedDomain(true);
      setTimeout(() => setCopiedDomain(false), 2500);
    } catch {
      // Fallback ignored
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/55 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="firebase-guide-title"
    >
      <div className="card-3d w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-2xl p-6 bg-white space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-amber-100 text-amber-700 flex items-center justify-center shrink-0">
              <Flame className="w-6 h-6" />
            </div>
            <div>
              <h2 id="firebase-guide-title" className="text-lg font-extrabold text-slate-900">
                Panduan Menghubungkan Google & Firebase Firestore
              </h2>
              <p className="text-xs text-slate-500 font-mono-num">
                Proyek: {FIREBASE_PROJECT_ID} · Database: {FIRESTORE_DATABASE_ID}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panduan"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="space-y-3 text-xs text-slate-700">
          {/* Step 1 */}
          <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 space-y-2">
            <div className="font-bold text-slate-900 text-sm">
              1. Aktifkan Login Google di Firebase Authentication
            </div>
            <p>
              Masuk ke Firebase Console proyek <strong className="font-mono-num">{FIREBASE_PROJECT_ID}</strong>, buka{' '}
              <strong>Authentication → Sign-in method</strong>, klik <strong>Add new provider → Google</strong>, aktifkan tombol <em>Enable</em>, pilih <em>Project support email</em>, lalu klik <strong>Save</strong>.
            </p>
            <a
              href={links.authProviders}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Buka Sign-in Method</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Step 2 */}
          <div className="rounded-xl border border-emerald-200 bg-emerald-50/70 p-4 space-y-2.5">
            <div className="font-bold text-emerald-950 text-sm">
              2. Tambahkan Domain Aplikasi ke Authorized Domains
            </div>
            <p className="text-emerald-900">
              Agar tombol <strong>Hubungkan Google</strong> tidak ditolak (<code className="font-mono-num">auth/unauthorized-domain</code>), tambahkan domain aplikasi saat ini di menu{' '}
              <strong>Authentication → Settings → Authorized domains</strong>:
            </p>
            <div className="flex flex-wrap items-center gap-2 bg-white border border-emerald-200 rounded-xl px-3 py-2">
              <code className="text-xs font-mono-num font-bold text-slate-900 flex-1 break-all">
                {currentDomain}
              </code>
              <button
                type="button"
                onClick={() => void handleCopyDomain()}
                className="btn-3d-emerald px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
              >
                {copiedDomain ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                <span>{copiedDomain ? 'Tersalin' : 'Salin Domain'}</span>
              </button>
            </div>
            <a
              href={links.authDomains}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Buka Authorized Domains</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>

          {/* Step 3 */}
          <div className="rounded-xl border border-sky-200 bg-sky-50/70 p-4 space-y-2">
            <div className="font-bold text-sky-950 text-sm flex items-center gap-1.5">
              <ShieldCheck className="w-4 h-4 text-sky-700" />
              <span>3. Buat Firestore Database & Terapkan Rules</span>
            </div>
            <p className="text-sky-900">
              Pastikan <strong>Cloud Firestore</strong> sudah dibuat dengan ID{' '}
              <code className="font-mono-num font-bold">{FIRESTORE_DATABASE_ID}</code>, lalu salin isi file{' '}
              <code className="font-mono-num font-bold">firestore.rules</code> dari proyek ini ke tab <strong>Firestore Database → Rules</strong> dan klik <strong>Publish</strong>.
            </p>
            <a
              href={links.firestoreRules}
              target="_blank"
              rel="noopener noreferrer"
              className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
            >
              <span>Buka Firestore Rules</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-200">
          <button
            type="button"
            onClick={onClose}
            className="btn-3d-neutral px-4 py-2 rounded-xl text-xs font-bold cursor-pointer"
          >
            Tutup
          </button>
          <button
            type="button"
            disabled={connecting}
            onClick={async () => {
              setConnecting(true);
              try {
                await onRetryGoogleSignIn();
                onClose();
              } finally {
                setConnecting(false);
              }
            }}
            className="btn-3d-sapphire px-5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span>{connecting ? 'Menghubungkan...' : 'Coba Hubungkan Google Sekarang'}</span>
          </button>
        </div>
      </div>
    </div>
  );
}
