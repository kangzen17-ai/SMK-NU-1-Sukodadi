import React, { useState } from 'react';
import { Globe, Lock, ShieldCheck, X } from 'lucide-react';
import { explainFirebaseAuthError } from '../firebase';

interface AdminLoginModalProps {
  isOpen: boolean;
  onClose: () => void;
  onLogin: (username: string, password: string) => boolean;
  onGoogleSignIn: () => Promise<void>;
}

export function AdminLoginModal({
  isOpen,
  onClose,
  onLogin,
  onGoogleSignIn,
}: AdminLoginModalProps) {
  const [username, setUsername] = useState('admin');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);

  if (!isOpen) return null;

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const ok = onLogin(username.trim(), password);
    if (!ok) {
      setError('Username atau password admin tidak sesuai.');
    } else {
      setError('');
      setPassword('');
    }
  };

  const handleGoogleClick = async () => {
    setError('');
    setGoogleLoading(true);
    try {
      await onGoogleSignIn();
      onClose();
    } catch (err) {
      const issue = explainFirebaseAuthError(err);
      setError(`${issue.title}: ${issue.message}${issue.actionHint ? ` (${issue.actionHint})` : ''}`);
    } finally {
      setGoogleLoading(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-title"
    >
      <div className="card-3d w-full max-w-md rounded-2xl p-6 sm:p-8 bg-white space-y-5">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-600 text-white flex items-center justify-center shadow-[0_3px_0_0_#047857]">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 id="admin-login-title" className="text-lg font-bold text-slate-900">
                Login Administrator & Cloud Firebase
              </h2>
              <p className="text-xs text-slate-500">SMK NU 1 SUKODADI</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900 cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Google Sign-In for Firebase Cloud Sync */}
        <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3.5 space-y-2.5">
          <div className="text-xs font-bold text-emerald-950">
            Sinkronisasi Cloud Firestore Real-Time
          </div>
          <p className="text-[11px] text-emerald-800">
            Masuk menggunakan akun Google untuk menyimpan & menyinkronkan data murid, guru, dan presensi secara online ke Firebase.
          </p>
          <button
            type="button"
            disabled={googleLoading}
            onClick={() => void handleGoogleClick()}
            className="btn-3d-sapphire w-full py-2.5 rounded-xl text-xs font-bold flex items-center justify-center gap-2 cursor-pointer"
          >
            <Globe className="w-4 h-4" />
            <span>
              {googleLoading
                ? 'Menghubungkan ke Google...'
                : 'Masuk dengan Google (Firebase Cloud)'}
            </span>
          </button>
        </div>

        <div className="relative flex items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="px-3 text-[11px] font-semibold text-slate-400">
            atau Login Admin Lokal
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="admin-user" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Username Admin
            </label>
            <input
              id="admin-user"
              type="text"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              placeholder="admin"
              required
            />
          </div>

          <div>
            <label htmlFor="admin-pass" className="block text-xs font-semibold text-slate-700 mb-1.5">
              Password
            </label>
            <input
              id="admin-pass"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
              placeholder="Masukkan password admin"
              required
            />
          </div>

          {error && (
            <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-800">
              {error}
            </div>
          )}

          <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
            Kredensial default lokal: username <span className="font-mono-num font-bold">admin</span> · password{' '}
            <span className="font-mono-num font-bold">admin123</span>
          </div>

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="btn-3d-neutral px-4 py-2.5 rounded-xl text-sm font-semibold cursor-pointer"
            >
              Batal
            </button>
            <button
              type="submit"
              className="btn-3d-emerald px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer"
            >
              <Lock className="w-4 h-4" />
              <span>Masuk Panel Admin</span>
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
