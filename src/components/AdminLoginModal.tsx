import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  Database,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  PlusCircle,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  X,
} from 'lucide-react';
import { explainFirebaseAuthError } from '../firebase';
import { AuthStatusResponse, githubApi } from '../services/githubApi';
import { GitHubRepoSummary } from '../types';

interface AdminLoginModalProps {
  isOpen: boolean;
  authStatus: AuthStatusResponse | null;
  onClose: () => void;
  onRefreshAuthStatus: () => Promise<void>;
  onLogin: (username: string, password: string) => Promise<{ ok: boolean; message?: string }>;
  onBootstrapAdmin: (payload: {
    username: string;
    fullName: string;
    password: string;
  }) => Promise<{ ok: boolean; message?: string }>;
  onGoogleSignIn: () => Promise<void>;
}

export function AdminLoginModal({
  isOpen,
  authStatus,
  onClose,
  onRefreshAuthStatus,
  onLogin,
  onBootstrapAdmin,
  onGoogleSignIn,
}: AdminLoginModalProps) {
  const [username, setUsername] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [infoMsg, setInfoMsg] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [googleLoading, setGoogleLoading] = useState(false);

  // GitHub OAuth & Repo Setup state
  const [oauthBusy, setOauthBusy] = useState(false);
  const [setupMode, setSetupMode] = useState<'create' | 'existing'>('create');
  const [repoName, setRepoName] = useState('absensi-smknu1sukodadi-db');
  const [repoOwner, setRepoOwner] = useState('');
  const [repoBranch, setRepoBranch] = useState('main');
  const [isPrivateRepo, setIsPrivateRepo] = useState(true);
  const [repos, setRepos] = useState<GitHubRepoSummary[]>([]);
  const [loadingRepos, setLoadingRepos] = useState(false);
  const [initBusy, setInitBusy] = useState(false);

  const githubConfigured = Boolean(authStatus?.githubConfigured);
  const tokenConfigured = Boolean(authStatus?.tokenConfigured);
  const repoConfigured = Boolean(authStatus?.repoConfigured);
  const oauthConfigured = Boolean(authStatus?.oauthConfigured);
  const oauthConnected = Boolean(authStatus?.oauthConnected);
  const tablesReady = Boolean(authStatus?.tablesReady);
  const needsBootstrap = Boolean(authStatus?.needsBootstrap);

  useEffect(() => {
    if (!isOpen || !tokenConfigured || repoConfigured) return;
    let cancelled = false;
    setLoadingRepos(true);
    githubApi
      .listGitHubRepos()
      .then((res) => {
        if (!cancelled) {
          setRepos(res.data || []);
        }
      })
      .catch(() => {
        // Optional helper list; manual owner/repo still works
      })
      .finally(() => {
        if (!cancelled) setLoadingRepos(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tokenConfigured, repoConfigured]);

  if (!isOpen) return null;

  const handleConnectGitHubOAuth = async () => {
    setError('');
    setInfoMsg('');
    setOauthBusy(true);
    try {
      const { url } = await githubApi.getGitHubOAuthUrl();
      const popup = window.open(url, 'github_oauth_popup', 'width=640,height=720');
      if (!popup) {
        setError('Popup diblokir browser. Izinkan popup untuk menghubungkan GitHub OAuth.');
        setOauthBusy(false);
        return;
      }

      const cleanup = () => {
        window.removeEventListener('message', onMessage);
        window.clearInterval(pollTimer);
      };

      const onMessage = async (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const payload = event.data as { type?: string; error?: string } | null;
        if (payload?.type === 'OAUTH_AUTH_SUCCESS') {
          cleanup();
          setInfoMsg('Akun GitHub berhasil terhubung! Memeriksa repositori...');
          await onRefreshAuthStatus();
          setOauthBusy(false);
        } else if (payload?.type === 'OAUTH_AUTH_ERROR') {
          cleanup();
          setError(payload.error || 'Otorisasi GitHub OAuth gagal.');
          setOauthBusy(false);
        }
      };

      window.addEventListener('message', onMessage);
      const pollTimer = window.setInterval(() => {
        if (popup.closed) {
          cleanup();
          void onRefreshAuthStatus().finally(() => setOauthBusy(false));
        }
      }, 500);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal memulai GitHub OAuth.');
      setOauthBusy(false);
    }
  };

  const handleInitRepo = async () => {
    setError('');
    setInfoMsg('');
    setInitBusy(true);
    try {
      const res = await githubApi.initGitHubDatabase(
        setupMode === 'create'
          ? {
              mode: 'create',
              repoName: repoName.trim() || 'absensi-smknu1sukodadi-db',
              isPrivate: isPrivateRepo,
            }
          : {
              mode: 'existing',
              owner: repoOwner.trim(),
              repoName: repoName.trim(),
              branch: repoBranch.trim() || 'main',
            }
      );
      setInfoMsg(res.message);
      await onRefreshAuthStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat/menghubungkan repositori GitHub.');
    } finally {
      setInitBusy(false);
    }
  };

  const handleInitTablesOnly = async () => {
    setError('');
    setInfoMsg('');
    setInitBusy(true);
    try {
      const res = await githubApi.initGitHubDatabase({ mode: 'init_tables' });
      setInfoMsg(res.message);
      await onRefreshAuthStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal membuat 7 file JSON di GitHub.');
    } finally {
      setInitBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setInfoMsg('');
    setSubmitting(true);
    try {
      const result = needsBootstrap
        ? await onBootstrapAdmin({
            username: username.trim(),
            fullName: fullName.trim() || 'Administrator Sekolah',
            password,
          })
        : await onLogin(username.trim(), password);
      if (!result.ok) {
        setError(result.message || 'Username atau password tidak sesuai.');
      } else {
        setError('');
        setPassword('');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Gagal menghubungi server autentikasi.');
    } finally {
      setSubmitting(false);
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
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/50 backdrop-blur-xs p-4 overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-labelledby="admin-login-title"
    >
      <div className="card-3d w-full max-w-md rounded-2xl p-6 sm:p-8 bg-white space-y-5 my-auto">
        <div className="flex items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            <div className="w-11 h-11 rounded-xl bg-gradient-to-br from-emerald-500 to-sky-600 text-white flex items-center justify-center shadow-[0_3px_0_0_#047857]">
              {!githubConfigured ? (
                <FolderGit2 className="w-6 h-6" />
              ) : needsBootstrap ? (
                <UserPlus className="w-6 h-6" />
              ) : (
                <ShieldCheck className="w-6 h-6" />
              )}
            </div>
            <div>
              <h2 id="admin-login-title" className="text-lg font-bold text-slate-900">
                {!githubConfigured
                  ? 'Hubungkan Database GitHub'
                  : needsBootstrap
                    ? 'Buat Akun Admin Awal (GitHub DB)'
                    : 'Login Admin / Guru — GitHub DB'}
              </h2>
              <p className="text-xs text-slate-500">
                SMK NU 1 SUKODADI {authStatus?.repoFullName ? `· ${authStatus.repoFullName}` : ''}
              </p>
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

        {/* Step A: Token missing */}
        {!tokenConfigured && (
          <div className="rounded-xl bg-amber-50 border border-amber-200 px-4 py-3 text-xs text-amber-950 space-y-2.5">
            <div className="font-bold">Koneksi GitHub Belum Aktif</div>
            <p>
              Tambahkan secret <code className="font-mono font-bold">GITHUB_TOKEN</code>,{' '}
              <code className="font-mono font-bold">GITHUB_OWNER</code>, dan{' '}
              <code className="font-mono font-bold">GITHUB_REPO</code> di{' '}
              <strong>Settings → Secrets</strong>, atau hubungkan via GitHub OAuth jika{' '}
              <code className="font-mono font-bold">GITHUB_CLIENT_ID</code> sudah tersedia.
            </p>
            {oauthConfigured && (
              <button
                type="button"
                disabled={oauthBusy}
                onClick={() => void handleConnectGitHubOAuth()}
                className="btn-3d-emerald w-full py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {oauthBusy ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <FolderGit2 className="w-4 h-4" />
                )}
                <span>{oauthBusy ? 'Menghubungkan GitHub...' : 'Hubungkan Akun GitHub (OAuth)'}</span>
              </button>
            )}
          </div>
        )}

        {/* Step B: Token active, Repo not chosen/created yet */}
        {tokenConfigured && !repoConfigured && (
          <div className="rounded-xl bg-slate-50 border border-slate-200 p-4 space-y-3 text-xs">
            <div className="flex items-center justify-between gap-2">
              <div className="font-bold text-slate-900 flex items-center gap-1.5">
                <Database className="w-4 h-4 text-emerald-600" />
                <span>Setup Otomatis Repositori Database GitHub</span>
              </div>
              {oauthConnected && (
                <span className="px-2 py-0.5 rounded bg-emerald-100 text-emerald-800 font-bold text-[10px]">
                  OAuth Aktif
                </span>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setSetupMode('create');
                  setRepoName('absensi-smknu1sukodadi-db');
                }}
                className={`py-2 rounded-lg font-bold border cursor-pointer ${
                  setupMode === 'create'
                    ? 'bg-emerald-600 text-white border-emerald-700'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                Buat Repo Baru Otomatis
              </button>
              <button
                type="button"
                onClick={() => setSetupMode('existing')}
                className={`py-2 rounded-lg font-bold border cursor-pointer ${
                  setupMode === 'existing'
                    ? 'bg-sky-600 text-white border-sky-700'
                    : 'bg-white text-slate-700 border-slate-300'
                }`}
              >
                Pakai Repo yang Ada
              </button>
            </div>

            {setupMode === 'create' ? (
              <div className="space-y-2.5">
                <div>
                  <label className="block font-semibold text-slate-700 mb-1">
                    Nama Repositori Baru
                  </label>
                  <input
                    type="text"
                    value={repoName}
                    onChange={(e) => setRepoName(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white font-mono text-xs"
                    placeholder="absensi-smknu1sukodadi-db"
                  />
                </div>
                <label className="inline-flex items-center gap-2 font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isPrivateRepo}
                    onChange={(e) => setIsPrivateRepo(e.target.checked)}
                    className="accent-emerald-600"
                  />
                  <span>Repositori Private (Direkomendasikan)</span>
                </label>
              </div>
            ) : (
              <div className="space-y-2.5">
                {loadingRepos ? (
                  <div className="flex items-center gap-2 text-slate-500 py-1">
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    <span>Memuat daftar repositori GitHub...</span>
                  </div>
                ) : repos.length > 0 ? (
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">
                      Pilih Repositori
                    </label>
                    <select
                      value={`${repoOwner}/${repoName}`}
                      onChange={(e) => {
                        const found = repos.find((r) => r.fullName === e.target.value);
                        if (found) {
                          setRepoOwner(found.owner);
                          setRepoName(found.name);
                          setRepoBranch(found.defaultBranch || 'main');
                        }
                      }}
                      className="w-full px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs"
                    >
                      <option value="/">-- Pilih repositori --</option>
                      {repos.map((r) => (
                        <option key={r.fullName} value={r.fullName}>
                          {r.fullName} ({r.private ? 'Private' : 'Public'})
                        </option>
                      ))}
                    </select>
                  </div>
                ) : null}

                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Owner</label>
                    <input
                      type="text"
                      value={repoOwner}
                      onChange={(e) => setRepoOwner(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      placeholder="username-github"
                    />
                  </div>
                  <div>
                    <label className="block font-semibold text-slate-700 mb-1">Nama Repo</label>
                    <input
                      type="text"
                      value={repoName}
                      onChange={(e) => setRepoName(e.target.value)}
                      className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 bg-white text-xs"
                      placeholder="absensi-db"
                    />
                  </div>
                </div>
              </div>
            )}

            <button
              type="button"
              disabled={initBusy}
              onClick={() => void handleInitRepo()}
              className="btn-3d-emerald w-full py-2.5 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {initBusy ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <PlusCircle className="w-4 h-4" />
              )}
              <span>
                {initBusy
                  ? 'Membuat & Inisialisasi 7 Tabel...'
                  : setupMode === 'create'
                    ? 'Buat Repo & 7 Tabel JSON Otomatis'
                    : 'Hubungkan & Buat 7 Tabel JSON'}
              </span>
            </button>
          </div>
        )}

        {/* Step C: Repo configured, tables not initialized yet */}
        {githubConfigured && !tablesReady && !needsBootstrap && (
          <div className="rounded-xl bg-sky-50 border border-sky-200 p-3.5 text-xs text-sky-950 space-y-2">
            <div className="font-bold">7 File Tabel JSON Belum Lengkap di Repositori</div>
            <p>Klik tombol di bawah untuk membuat otomatis 7 tabel di folder <code className="font-mono">database/</code>.</p>
            <button
              type="button"
              disabled={initBusy}
              onClick={() => void handleInitTablesOnly()}
              className="btn-3d-sapphire w-full py-2 rounded-xl text-xs font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
            >
              {initBusy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <RefreshCw className="w-3.5 h-3.5" />}
              <span>{initBusy ? 'Menginisialisasi...' : 'Inisialisasi 7 Tabel JSON GitHub'}</span>
            </button>
          </div>
        )}

        {/* Step D: Bootstrap or Login Form */}
        {githubConfigured && (
          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
            {needsBootstrap && (
              <div className="rounded-xl bg-sky-50 border border-sky-200 px-3.5 py-2.5 text-xs text-sky-900">
                File <strong>database/users.json</strong> belum memiliki akun Administrator aktif.
                Buat akun Admin pertama Anda; 7 tabel JSON otomatis disiapkan di GitHub.
              </div>
            )}

            {needsBootstrap && (
              <div>
                <label htmlFor="admin-fullname" className="block text-xs font-semibold text-slate-700 mb-1.5">
                  Nama Lengkap Administrator
                </label>
                <input
                  id="admin-fullname"
                  type="text"
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                  placeholder="Contoh: Operator Utama SMK NU 1"
                  required
                />
              </div>
            )}

            <div>
              <label htmlFor="admin-user" className="block text-xs font-semibold text-slate-700 mb-1.5">
                Username
              </label>
              <input
                id="admin-user"
                type="text"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 text-sm focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100"
                placeholder="Username akun Admin atau Guru"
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
                placeholder={needsBootstrap ? 'Minimal 6 karakter' : 'Masukkan password'}
                required
              />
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
                disabled={submitting || !githubConfigured}
                className="btn-3d-emerald px-5 py-2.5 rounded-xl text-sm font-semibold flex items-center gap-2 cursor-pointer disabled:opacity-60"
              >
                {submitting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Lock className="w-4 h-4" />}
                <span>
                  {submitting
                    ? 'Memproses...'
                    : needsBootstrap
                      ? 'Simpan & Masuk Admin'
                      : 'Masuk ke Sistem'}
                </span>
              </button>
            </div>
          </form>
        )}

        {infoMsg && (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2.5 text-xs font-medium text-emerald-900 flex items-center gap-2">
            <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            <span>{infoMsg}</span>
          </div>
        )}

        {error && (
          <div className="rounded-xl bg-rose-50 border border-rose-200 px-3.5 py-2.5 text-xs font-medium text-rose-800">
            {error}
          </div>
        )}

        <div className="relative flex items-center">
          <div className="flex-grow border-t border-slate-200" />
          <span className="px-3 text-[11px] font-semibold text-slate-400">
            atau Firebase Cloud Opsional
          </span>
          <div className="flex-grow border-t border-slate-200" />
        </div>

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
              : 'Masuk dengan Google (Firebase Opsional)'}
          </span>
        </button>
      </div>
    </div>
  );
}
