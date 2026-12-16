import React, { useEffect, useRef, useState } from 'react';
import {
  Activity,
  AlertCircle,
  CheckCircle2,
  CloudUpload,
  Crosshair,
  Database,
  DatabaseBackup,
  Download,
  ExternalLink,
  Flame,
  FolderGit2,
  Globe,
  Loader2,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Power,
  RefreshCw,
  RotateCcw,
  Save,
  ShieldCheck,
  Upload,
  UserPlus,
  Users,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { getMajorName } from '../data/defaults';
import {
  ActivityLog,
  AppData,
  AuthUser,
  ClassHomeroom,
  GitHubDbStatus,
  SchoolConfig,
  SecurityCheckItem,
  UserRole,
  WaGatewayMode,
} from '../types';
import {
  explainFirebaseAuthError,
  FIREBASE_PROJECT_ID,
  isBootstrapAdminEmail,
} from '../firebase';
import { githubApi } from '../services/githubApi';
import { requestCurrentPosition } from '../utils/geolocation';
import { exportBackupJson } from '../utils/storage';
import { buildWaMessage } from '../utils/whatsapp';

interface AdminPanelViewProps {
  data: AppData;
  isAdmin: boolean;
  currentUser: AuthUser | null;
  securityVerified: boolean;
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onPushLocalToFirebase: () => Promise<number>;
  onRequireAdmin: () => void;
  onUpdateConfig: (cfg: SchoolConfig) => Promise<void> | void;
  onUpdateHomerooms: (homerooms: ClassHomeroom[]) => Promise<void> | void;
  onRefreshFromGitHub: () => Promise<void>;
  onRefreshAuthStatus?: () => Promise<void>;
  onSecurityVerified: () => void;
  onRestoreBackup: (restored: AppData) => void;
  onResetAll: () => void;
}

export function AdminPanelView({
  data,
  isAdmin,
  currentUser,
  securityVerified,
  firebaseUser,
  onGoogleSignIn,
  onGoogleSignOut,
  onPushLocalToFirebase,
  onRequireAdmin,
  onUpdateConfig,
  onUpdateHomerooms,
  onRefreshFromGitHub,
  onRefreshAuthStatus,
  onSecurityVerified,
  onRestoreBackup,
  onResetAll,
}: AdminPanelViewProps) {
  const [configDraft, setConfigDraft] = useState<SchoolConfig>(data.config);
  const [homeroomsDraft, setHomeroomsDraft] = useState<ClassHomeroom[]>(data.homerooms);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [savingAll, setSavingAll] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [verifyingSecurity, setVerifyingSecurity] = useState(false);
  const [securityChecks, setSecurityChecks] = useState<SecurityCheckItem[] | null>(null);
  const [ghStatus, setGhStatus] = useState<GitHubDbStatus | null>(null);
  const [loadingGhStatus, setLoadingGhStatus] = useState(false);
  const [ghActionBusy, setGhActionBusy] = useState(false);
  const [pushingFirebase, setPushingFirebase] = useState(false);
  const [locatingSchool, setLocatingSchool] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

  // USERS & LOG_AKTIVITAS states
  const [usersList, setUsersList] = useState<AuthUser[]>([]);
  const [logsList, setLogsList] = useState<ActivityLog[]>([]);
  const [loadingAudit, setLoadingAudit] = useState(false);
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserFullName, setNewUserFullName] = useState('');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [newUserRole, setNewUserRole] = useState<UserRole>('GURU');

  useEffect(() => {
    setConfigDraft(data.config);
  }, [data.config]);

  useEffect(() => {
    setHomeroomsDraft(data.homerooms);
  }, [data.homerooms]);

  const loadGitHubStatus = async () => {
    setLoadingGhStatus(true);
    try {
      const res = await githubApi.getGitHubStatus();
      setGhStatus(res.status);
    } catch {
      // Optional status inspection
    } finally {
      setLoadingGhStatus(false);
    }
  };

  const loadUsersAndLogs = async () => {
    if (!isAdmin || !currentUser) return;
    setLoadingAudit(true);
    try {
      const [uRes, lRes] = await Promise.all([
        githubApi.listUsers(),
        githubApi.listActivityLogs(),
      ]);
      setUsersList(uRes.data || []);
      setLogsList(lRes.data || []);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memuat USERS / LOG_AKTIVITAS.',
      });
    } finally {
      setLoadingAudit(false);
    }
  };

  useEffect(() => {
    if (isAdmin && currentUser) {
      void loadUsersAndLogs();
      void loadGitHubStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isAdmin, currentUser?.userId]);

  if (!isAdmin) {
    return (
      <div className="max-w-lg mx-auto py-12">
        <div className="card-3d rounded-2xl p-8 text-center space-y-4">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-amber-100 text-amber-700 flex items-center justify-center">
            <Lock className="w-7 h-7" />
          </div>
          <h1 className="text-xl font-extrabold text-slate-900">
            Panel Konfigurasi Administrator
          </h1>
          <p className="text-sm text-slate-600">
            Silakan login menggunakan akun Administrator (peran ADMIN) untuk mengatur identitas sekolah, wali kelas, akun pengguna, verifikasi Database GitHub 7 tabel JSON, serta Backup JSON.
          </p>
          <button
            type="button"
            onClick={onRequireAdmin}
            className="btn-3d-emerald px-6 py-3 rounded-xl text-sm font-bold inline-flex items-center gap-2 cursor-pointer"
          >
            <ShieldCheck className="w-4 h-4" />
            <span>Login Admin Sekarang</span>
          </button>
        </div>
      </div>
    );
  }

  const handleSaveAll = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAll(true);
    setNotice(null);
    try {
      await onUpdateConfig(configDraft);
      await onUpdateHomerooms(homeroomsDraft);
      setNotice({
        type: 'ok',
        text: 'Seluruh konfigurasi sekolah, Wali Kelas, dan pengaturan aplikasi berhasil disimpan ke Database GitHub.',
      });
      await loadUsersAndLogs();
      await loadGitHubStatus();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menyimpan pengaturan ke Database GitHub.',
      });
    } finally {
      setSavingAll(false);
    }
  };

  const handleRestoreFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result)) as AppData;
        if (!parsed.config || !Array.isArray(parsed.students) || !Array.isArray(parsed.teachers)) {
          throw new Error('Struktur JSON backup tidak valid.');
        }
        onRestoreBackup(parsed);
        setConfigDraft(parsed.config);
        setHomeroomsDraft(parsed.homerooms || data.homerooms);
        setNotice({ type: 'ok', text: 'Data berhasil dipulihkan dari file backup JSON.' });
      } catch (err) {
        setNotice({
          type: 'err',
          text: err instanceof Error ? err.message : 'Gagal memulihkan file JSON.',
        });
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleRefreshGitHub = async () => {
    setSyncing(true);
    setNotice(null);
    try {
      await onRefreshFromGitHub();
      await Promise.all([loadUsersAndLogs(), loadGitHubStatus()]);
      setNotice({
        type: 'ok',
        text: 'Data 7 tabel JSON dari Repositori GitHub berhasil dimuat ulang.',
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal membaca Repositori GitHub.',
      });
    } finally {
      setSyncing(false);
    }
  };

  const handleInitTables = async () => {
    setGhActionBusy(true);
    setNotice(null);
    try {
      const res = await githubApi.initGitHubDatabase({ mode: 'init_tables' });
      setNotice({ type: 'ok', text: res.message });
      await Promise.all([loadGitHubStatus(), onRefreshAuthStatus?.() ?? Promise.resolve()]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menginisialisasi 7 tabel JSON di GitHub.',
      });
    } finally {
      setGhActionBusy(false);
    }
  };

  const handleConnectOAuth = async () => {
    setGhActionBusy(true);
    setNotice(null);
    try {
      const { url } = await githubApi.getGitHubOAuthUrl();
      const popup = window.open(url, 'github_oauth_popup', 'width=640,height=720');
      if (!popup) {
        setNotice({ type: 'err', text: 'Popup diblokir browser. Izinkan popup untuk menghubungkan GitHub OAuth.' });
        setGhActionBusy(false);
        return;
      }
      const cleanup = () => {
        window.removeEventListener('message', onMsg);
        window.clearInterval(poll);
      };
      const onMsg = async (event: MessageEvent) => {
        if (event.origin !== window.location.origin) return;
        const payload = event.data as { type?: string; error?: string } | null;
        if (payload?.type === 'OAUTH_AUTH_SUCCESS') {
          cleanup();
          setNotice({ type: 'ok', text: 'Akun GitHub OAuth berhasil terhubung!' });
          await Promise.all([loadGitHubStatus(), onRefreshAuthStatus?.() ?? Promise.resolve()]);
          setGhActionBusy(false);
        } else if (payload?.type === 'OAUTH_AUTH_ERROR') {
          cleanup();
          setNotice({ type: 'err', text: payload.error || 'Gagal menghubungkan GitHub OAuth.' });
          setGhActionBusy(false);
        }
      };
      window.addEventListener('message', onMsg);
      const poll = window.setInterval(() => {
        if (popup.closed) {
          cleanup();
          void Promise.all([loadGitHubStatus(), onRefreshAuthStatus?.() ?? Promise.resolve()]).finally(() =>
            setGhActionBusy(false)
          );
        }
      }, 500);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memulai GitHub OAuth.',
      });
      setGhActionBusy(false);
    }
  };

  const handleDisconnectOAuth = async () => {
    setGhActionBusy(true);
    try {
      const res = await githubApi.disconnectGitHubOAuth();
      setNotice({ type: 'ok', text: res.message });
      await Promise.all([loadGitHubStatus(), onRefreshAuthStatus?.() ?? Promise.resolve()]);
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memutuskan sesi OAuth.',
      });
    } finally {
      setGhActionBusy(false);
    }
  };

  const handleRunSecurityTest = async () => {
    setVerifyingSecurity(true);
    setNotice(null);
    try {
      const res = await githubApi.verifySecurity();
      setSecurityChecks(res.checks);
      if (res.success) {
        onSecurityVerified();
        setNotice({
          type: 'ok',
          text: 'Verifikasi keamanan backend & kesiapan 7 file JSON Database GitHub LULUS.',
        });
        await Promise.all([loadUsersAndLogs(), loadGitHubStatus()]);
      } else {
        setNotice({
          type: 'err',
          text: res.message || 'Beberapa pemeriksaan keamanan atau tabel GitHub belum siap.',
        });
      }
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menguji keamanan backend.',
      });
    } finally {
      setVerifyingSecurity(false);
    }
  };

  const handleCreateUser = async () => {
    if (!newUserUsername.trim() || newUserPassword.length < 6) {
      setNotice({
        type: 'err',
        text: 'Username wajib diisi dan password minimal 6 karakter.',
      });
      return;
    }
    setLoadingAudit(true);
    try {
      const res = await githubApi.createUser({
        username: newUserUsername.trim(),
        fullName: newUserFullName.trim() || newUserUsername.trim(),
        password: newUserPassword,
        role: newUserRole,
      });
      setNewUserUsername('');
      setNewUserFullName('');
      setNewUserPassword('');
      setNotice({ type: 'ok', text: res.message });
      await loadUsersAndLogs();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menambah pengguna baru.',
      });
    } finally {
      setLoadingAudit(false);
    }
  };

  const handleDeactivateUser = async (userId: string) => {
    setLoadingAudit(true);
    try {
      const res = await githubApi.deactivateUser(userId);
      setNotice({ type: 'ok', text: res.message });
      await loadUsersAndLogs();
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal menonaktifkan pengguna.',
      });
    } finally {
      setLoadingAudit(false);
    }
  };

  const handleCaptureSchoolCoordinates = async () => {
    setLocatingSchool(true);
    try {
      const pos = await requestCurrentPosition();
      setConfigDraft((prev) => ({
        ...prev,
        locationConfig: {
          ...prev.locationConfig,
          schoolLat: pos.lat,
          schoolLng: pos.lng,
        },
      }));
      setNotice({
        type: 'ok',
        text: `Koordinat lokasi saat ini (${pos.lat}, ${pos.lng} · akurasi ±${pos.accuracy} m) berhasil diambil. Klik "Simpan Semua Pengaturan" untuk menerapkan.`,
      });
    } catch (err) {
      setNotice({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal mengambil koordinat GPS.',
      });
    } finally {
      setLocatingSchool(false);
    }
  };

  const previewSampleMessage =
    data.students[0] &&
    buildWaMessage(
      configDraft.waConfig.template,
      data.students[0],
      {
        id: 'preview',
        personId: data.students[0].id,
        personType: 'student',
        personName: data.students[0].name,
        identifier: data.students[0].nis,
        date: new Date().toISOString().slice(0, 10),
        time: '06:54:12',
        timestamp: Date.now(),
        scanType: 'Masuk',
        status: 'Tepat Waktu',
        confidence: 96,
        livenessPassed: true,
      },
      homeroomsDraft.find(
        (h) => h.classKey === `${data.students[0].major}-${data.students[0].grade}`
      )?.waliKelas || '-',
      configDraft.schoolName
    );

  return (
    <form onSubmit={(e) => void handleSaveAll(e)} className="space-y-5">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-100">
              {configDraft.schoolName} · Pengaturan Sistem ({currentUser?.username || 'Admin'})
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Panel Administrator
            </h1>
            <p className="text-xs sm:text-sm text-white/90">
              Pengaturan identitas sekolah, 12 Wali Kelas, Manajemen Akun, Verifikasi 7 Tabel JSON GitHub, Log Aktivitas, dan Backup JSON.
            </p>
          </div>

          <button
            type="submit"
            disabled={savingAll}
            className="btn-3d-amber px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer shrink-0 self-start sm:self-center disabled:opacity-60"
          >
            {savingAll ? <Loader2 className="w-4 h-4 animate-spin" /> : <Save className="w-4 h-4" />}
            <span>{savingAll ? 'Menyimpan...' : 'Simpan Semua Pengaturan'}</span>
          </button>
        </div>
      </div>

      {notice && (
        <div
          className={`rounded-2xl px-4 py-3 border text-sm font-semibold flex items-center gap-2 ${
            notice.type === 'ok'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
              : 'bg-rose-50 border-rose-200 text-rose-900'
          }`}
        >
          {notice.type === 'ok' ? (
            <CheckCircle2 className="w-5 h-5 shrink-0" />
          ) : (
            <AlertCircle className="w-5 h-5 shrink-0" />
          )}
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: School Identity, Biometric Threshold, GPS Geofencing & Wali Kelas */}
        <div className="lg:col-span-6 space-y-6">
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <h2 className="text-base font-bold text-slate-900">
              Identitas Resmi Sekolah & Pejabat
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Nama Sekolah
                </label>
                <input
                  type="text"
                  value={configDraft.schoolName}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, schoolName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Tahun Ajaran / Semester
                </label>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={configDraft.academicYear}
                    onChange={(e) =>
                      setConfigDraft({ ...configDraft, academicYear: e.target.value })
                    }
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                  />
                  <select
                    value={configDraft.semester}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        semester: e.target.value as 'Ganjil' | 'Genap',
                      })
                    }
                    className="px-2.5 py-2 rounded-xl border border-slate-300 text-xs bg-white"
                  >
                    <option value="Ganjil">Ganjil</option>
                    <option value="Genap">Genap</option>
                  </select>
                </div>
              </div>
            </div>

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Alamat Sekolah (Kop Laporan PDF)
              </label>
              <input
                type="text"
                value={configDraft.schoolAddress}
                onChange={(e) =>
                  setConfigDraft({ ...configDraft, schoolAddress: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Kepala Sekolah
                </label>
                <input
                  type="text"
                  value={configDraft.principalName}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, principalName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Pembuat / Pengelola
                </label>
                <input
                  type="text"
                  value={configDraft.developerName}
                  onChange={(e) =>
                    setConfigDraft({ ...configDraft, developerName: e.target.value })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-semibold"
                />
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100">
              <div className="max-w-xs">
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Ambang Cocok Wajah (%)
                </label>
                <input
                  type="number"
                  min={55}
                  max={95}
                  value={configDraft.faceMatchThreshold}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      faceMatchThreshold: Number(e.target.value) || 72,
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
              </div>
            </div>
          </div>

          {/* Pembatas Lokasi Sekolah (Geofencing GPS) */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <MapPin className="w-5 h-5 text-emerald-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Pembatas Lokasi Sekolah (Geofencing GPS)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Mencegah guru & murid melakukan presensi dari rumah atau luar lingkungan sekolah
                  </p>
                </div>
              </div>
              <a
                href={`https://www.google.com/maps?q=${configDraft.locationConfig.schoolLat},${configDraft.locationConfig.schoolLng}`}
                target="_blank"
                rel="noopener noreferrer"
                className="text-xs font-bold text-sky-700 inline-flex items-center gap-1 hover:underline"
              >
                <span>Cek di Peta</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>

            <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 flex flex-wrap items-center justify-between gap-3">
              <label className="inline-flex items-center gap-2 text-xs font-bold text-emerald-950 cursor-pointer">
                <input
                  type="checkbox"
                  checked={configDraft.locationConfig.enabled}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        enabled: e.target.checked,
                      },
                    })
                  }
                  className="accent-emerald-600 w-4 h-4"
                />
                <span>Aktifkan Kunci Lokasi Sekolah (Wajib di Area Sekolah)</span>
              </label>

              <button
                type="button"
                disabled={locatingSchool}
                onClick={handleCaptureSchoolCoordinates}
                className="btn-3d-sapphire px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Crosshair className="w-3.5 h-3.5" />
                <span>
                  {locatingSchool
                    ? 'Mengambil GPS...'
                    : 'Ambil Lokasi Saya Jadi Titik Sekolah'}
                </span>
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Latitude Pusat Sekolah
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={configDraft.locationConfig.schoolLat}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        schoolLat: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Longitude Pusat Sekolah
                </label>
                <input
                  type="number"
                  step="0.000001"
                  value={configDraft.locationConfig.schoolLng}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        schoolLng: Number(e.target.value),
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Radius Area Sekolah Diizinkan (meter)
                </label>
                <input
                  type="number"
                  min={20}
                  max={2000}
                  value={configDraft.locationConfig.radiusMeters}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        radiusMeters: Math.max(20, Number(e.target.value) || 100),
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  {[50, 100, 150, 250, 500].map((r) => (
                    <button
                      key={r}
                      type="button"
                      onClick={() =>
                        setConfigDraft({
                          ...configDraft,
                          locationConfig: { ...configDraft.locationConfig, radiusMeters: r },
                        })
                      }
                      className={`px-2 py-0.5 rounded-md text-[11px] font-bold border cursor-pointer ${
                        configDraft.locationConfig.radiusMeters === r
                          ? 'bg-emerald-600 text-white border-emerald-700'
                          : 'bg-slate-50 text-slate-600 border-slate-300 hover:bg-slate-100'
                      }`}
                    >
                      {r} m
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Batas Toleransi Akurasi GPS (meter)
                </label>
                <input
                  type="number"
                  min={25}
                  max={500}
                  value={configDraft.locationConfig.maxAccuracyMeters}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        maxAccuracyMeters: Math.max(25, Number(e.target.value) || 150),
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Menolak sinyal lokasi berbasis IP rumah yang terlalu kabur.
                </p>
              </div>
            </div>

            <div className="pt-2 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-2 gap-3 items-start">
              <div className="space-y-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={configDraft.locationConfig.requireSchoolPin}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        locationConfig: {
                          ...configDraft.locationConfig,
                          requireSchoolPin: e.target.checked,
                        },
                      })
                    }
                    className="accent-emerald-600 w-4 h-4"
                  />
                  <span>Wajib PIN Terminal Sekolah (Pengaman Lapis 2)</span>
                </label>

                {configDraft.locationConfig.requireSchoolPin && (
                  <input
                    type="text"
                    value={configDraft.locationConfig.schoolPin}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        locationConfig: {
                          ...configDraft.locationConfig,
                          schoolPin: e.target.value,
                        },
                      })
                    }
                    placeholder="Kode PIN Sekolah"
                    className="w-full px-3 py-1.5 rounded-xl border border-slate-300 text-xs font-mono-num"
                  />
                )}
              </div>

              <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer pt-0.5">
                <input
                  type="checkbox"
                  checked={configDraft.locationConfig.allowAdminBypass}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      locationConfig: {
                        ...configDraft.locationConfig,
                        allowAdminBypass: e.target.checked,
                      },
                    })
                  }
                  className="accent-sky-600 w-4 h-4"
                />
                <span>Izinkan Bypass saat Login Admin (Uji/Kalibrasi)</span>
              </label>
            </div>
          </div>

          {/* 12 Wali Kelas Editor (Terhubung ke sheet KELAS) */}
          <div className="card-3d rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Pengaturan Nama Wali Kelas — Tabel KELAS (AK, MP, TEI, TSM)
            </h2>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              {homeroomsDraft.map((hr, idx) => (
                <div
                  key={hr.classKey}
                  className="rounded-xl bg-slate-50 border border-slate-200 p-2.5"
                >
                  <label className="block text-[11px] font-bold text-slate-700 mb-1">
                    {hr.grade} {hr.major} ({getMajorName(hr.major)})
                  </label>
                  <input
                    type="text"
                    value={hr.waliKelas}
                    onChange={(e) => {
                      const next = [...homeroomsDraft];
                      next[idx] = { ...hr, waliKelas: e.target.value };
                      setHomeroomsDraft(next);
                    }}
                    className="w-full px-2.5 py-1.5 rounded-lg border border-slate-300 text-xs bg-white font-medium"
                  />
                </div>
              ))}
            </div>
          </div>
        </div>

        {/* Right Column: GitHub Repository Database Status & Security, USERS, LOG_AKTIVITAS, WA, Firebase, Backup */}
        <div className="lg:col-span-6 space-y-6">
          {/* GitHub Repository Backend Status & Security Self-Test */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <FolderGit2 className="w-5 h-5 text-emerald-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Database Repositori GitHub (7 Tabel JSON)
                  </h2>
                  <p className="text-[11px] text-slate-500">
                    Token GitHub aman di sisi server · Biometrik mentah diisolasi lokal
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                  securityVerified
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {securityVerified ? 'Keamanan Teruji' : 'Perlu Uji Keamanan'}
              </span>
            </div>

            <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] text-slate-500 font-medium">Repositori Target</div>
                  <div className="font-mono font-bold text-slate-900">
                    {ghStatus?.repoConfigured
                      ? `${ghStatus.owner}/${ghStatus.repo} (branch: ${ghStatus.branch})`
                      : 'Belum dikonfigurasi'}
                  </div>
                  {ghStatus?.githubLogin && (
                    <div className="text-[11px] text-emerald-700 font-semibold">
                      Akun GitHub: @{ghStatus.githubLogin}{' '}
                      {ghStatus.oauthConnected ? '(OAuth)' : '(Server Token)'}
                    </div>
                  )}
                </div>
                {ghStatus?.repoUrl && (
                  <a
                    href={ghStatus.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="btn-3d-neutral px-3 py-1.5 rounded-lg text-[11px] font-bold inline-flex items-center gap-1"
                  >
                    <span>Buka folder database/ di GitHub</span>
                    <ExternalLink className="w-3 h-3" />
                  </a>
                )}
              </div>

              {loadingGhStatus ? (
                <div className="flex items-center gap-2 text-slate-500 py-1">
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>Memeriksa status 7 file JSON di GitHub...</span>
                </div>
              ) : ghStatus && ghStatus.tables.length > 0 ? (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                  {ghStatus.tables.map((t) => (
                    <div
                      key={t.table}
                      className="flex items-center justify-between rounded-lg bg-white border border-slate-200 px-2.5 py-1.5"
                    >
                      <div className="min-w-0">
                        <div className="font-bold text-slate-800 text-[11px]">{t.table}</div>
                        <div className="text-[10px] font-mono text-slate-500 truncate">
                          {t.path}
                        </div>
                      </div>
                      <span
                        className={`text-[10px] font-mono font-bold px-1.5 py-0.5 rounded shrink-0 ${
                          t.exists
                            ? 'bg-emerald-100 text-emerald-800'
                            : 'bg-rose-100 text-rose-800'
                        }`}
                      >
                        {t.exists ? `${t.rowCount} baris` : 'Belum ada'}
                      </span>
                    </div>
                  ))}
                </div>
              ) : null}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={verifyingSecurity}
                onClick={() => void handleRunSecurityTest()}
                className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                {verifyingSecurity ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <ShieldCheck className="w-4 h-4" />
                )}
                <span>{verifyingSecurity ? 'Menguji...' : 'Uji Keamanan & 7 Tabel GitHub'}</span>
              </button>

              <button
                type="button"
                disabled={syncing}
                onClick={() => void handleRefreshGitHub()}
                className="btn-3d-sapphire px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-4 h-4 ${syncing ? 'animate-spin' : ''}`} />
                <span>{syncing ? 'Memuat...' : 'Muat Ulang Data GitHub'}</span>
              </button>

              <button
                type="button"
                disabled={ghActionBusy}
                onClick={() => void handleInitTables()}
                className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
              >
                <Database className="w-4 h-4" />
                <span>{ghActionBusy ? 'Memproses...' : 'Inisialisasi 7 Tabel JSON'}</span>
              </button>

              {ghStatus?.oauthConfigured &&
                (ghStatus.oauthConnected ? (
                  <button
                    type="button"
                    disabled={ghActionBusy}
                    onClick={() => void handleDisconnectOAuth()}
                    className="btn-3d-neutral px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer text-rose-700"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Putuskan OAuth</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={ghActionBusy}
                    onClick={() => void handleConnectOAuth()}
                    className="btn-3d-neutral px-3 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <FolderGit2 className="w-3.5 h-3.5" />
                    <span>Hubungkan GitHub OAuth</span>
                  </button>
                ))}
            </div>

            {securityChecks && (
              <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 space-y-2 text-xs">
                {securityChecks.map((chk) => (
                  <div key={chk.name} className="flex items-start gap-2">
                    {chk.ok ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 text-rose-600 shrink-0 mt-0.5" />
                    )}
                    <div>
                      <div className="font-bold text-slate-900">{chk.name}</div>
                      <div className="text-slate-600">{chk.detail}</div>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* USERS Management */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Users className="w-5 h-5 text-sky-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Manajemen Akun Pengguna (Tabel USERS)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => void loadUsersAndLogs()}
                className="text-xs font-bold text-sky-700 hover:underline cursor-pointer"
              >
                Segarkan
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <input
                type="text"
                value={newUserUsername}
                onChange={(e) => setNewUserUsername(e.target.value)}
                placeholder="Username baru"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="text"
                value={newUserFullName}
                onChange={(e) => setNewUserFullName(e.target.value)}
                placeholder="Nama lengkap"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <input
                type="password"
                value={newUserPassword}
                onChange={(e) => setNewUserPassword(e.target.value)}
                placeholder="Password (min. 6 karakter)"
                className="px-3 py-2 rounded-xl border border-slate-300 text-xs"
              />
              <div className="flex gap-2">
                <select
                  value={newUserRole}
                  onChange={(e) => setNewUserRole(e.target.value as UserRole)}
                  className="flex-1 px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
                >
                  <option value="GURU">Peran: GURU</option>
                  <option value="ADMIN">Peran: ADMIN</option>
                </select>
                <button
                  type="button"
                  disabled={loadingAudit}
                  onClick={() => void handleCreateUser()}
                  className="btn-3d-emerald px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>Tambah</span>
                </button>
              </div>
            </div>

            <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-48">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2 px-3 font-bold">Username</th>
                    <th className="py-2 px-3 font-bold">Nama</th>
                    <th className="py-2 px-3 font-bold">Peran</th>
                    <th className="py-2 px-3 font-bold">Status</th>
                    <th className="py-2 px-3 font-bold text-right">Aksi</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {usersList.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-4 text-center text-slate-500">
                        Belum ada data pengguna dimuat.
                      </td>
                    </tr>
                  ) : (
                    usersList.map((u) => (
                      <tr key={u.userId}>
                        <td className="py-2 px-3 font-mono-num font-bold">{u.username}</td>
                        <td className="py-2 px-3">{u.fullName}</td>
                        <td className="py-2 px-3 font-bold text-sky-700">{u.role}</td>
                        <td className="py-2 px-3">
                          <span
                            className={`font-bold ${
                              u.status === 'NONAKTIF' ? 'text-rose-600' : 'text-emerald-700'
                            }`}
                          >
                            {u.status || 'AKTIF'}
                          </span>
                        </td>
                        <td className="py-2 px-3 text-right">
                          {u.status !== 'NONAKTIF' && u.userId !== currentUser?.userId && (
                            <button
                              type="button"
                              onClick={() => void handleDeactivateUser(u.userId)}
                              className="p-1 rounded-lg text-rose-600 hover:bg-rose-50 cursor-pointer"
                              title="Nonaktifkan akun"
                            >
                              <Power className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* LOG_AKTIVITAS */}
          <div className="card-3d rounded-2xl p-5 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Activity className="w-5 h-5 text-amber-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Log Aktivitas Administrasi (LOG_AKTIVITAS)
                </h2>
              </div>
              <span className="text-xs font-mono-num text-slate-500">
                {logsList.length} entri
              </span>
            </div>
            <div className="overflow-x-auto rounded-xl border border-slate-200 max-h-56">
              <table className="w-full text-left border-collapse text-[11px]">
                <thead>
                  <tr className="bg-slate-100 text-slate-700 border-b border-slate-200">
                    <th className="py-2 px-2.5 font-bold">Waktu</th>
                    <th className="py-2 px-2.5 font-bold">Pengguna</th>
                    <th className="py-2 px-2.5 font-bold">Aksi</th>
                    <th className="py-2 px-2.5 font-bold">Ringkasan</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {logsList.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="py-4 text-center text-slate-500">
                        Belum ada catatan log aktivitas.
                      </td>
                    </tr>
                  ) : (
                    logsList.slice(0, 30).map((log) => (
                      <tr key={log.id}>
                        <td className="py-1.5 px-2.5 font-mono-num whitespace-nowrap">
                          {log.timestamp ? log.timestamp.slice(0, 19).replace('T', ' ') : '-'}
                        </td>
                        <td className="py-1.5 px-2.5 font-semibold">
                          {log.username} ({log.role})
                        </td>
                        <td className="py-1.5 px-2.5 font-bold text-slate-800">{log.action}</td>
                        <td className="py-1.5 px-2.5 text-slate-600">{log.summary}</td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* WhatsApp Gateway */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2.5">
              <MessageCircle className="w-5 h-5 text-emerald-600" />
              <h2 className="text-base font-bold text-slate-900">
                Integrasi WhatsApp Gateway & Template Pesan Wali Murid
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Mode Pengiriman WA
                </label>
                <select
                  value={configDraft.waConfig.mode}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      waConfig: {
                        ...configDraft.waConfig,
                        mode: e.target.value as WaGatewayMode,
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs bg-white font-semibold"
                >
                  <option value="direct_link">Direct WA Link (wa.me Siap Kirim)</option>
                  <option value="fonnte">Fonnte WhatsApp API (Token Server)</option>
                  <option value="wablas">Wablas WhatsApp API (Token Server)</option>
                  <option value="gas_webhook">Webhook REST API</option>
                </select>
              </div>
              <div className="flex items-end pb-2">
                <label className="inline-flex items-center gap-2 text-xs font-semibold text-slate-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={configDraft.waConfig.autoSend}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        waConfig: {
                          ...configDraft.waConfig,
                          autoSend: e.target.checked,
                        },
                      })
                    }
                    className="accent-emerald-600 w-4 h-4"
                  />
                  <span>Picu Otomatis Saat Scan Wajah</span>
                </label>
              </div>
            </div>

            {configDraft.waConfig.mode !== 'direct_link' && (
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-700">
                  API URL / Webhook Endpoint
                </label>
                <input
                  type="text"
                  value={configDraft.waConfig.apiUrl}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      waConfig: { ...configDraft.waConfig, apiUrl: e.target.value },
                    })
                  }
                  placeholder="https://api.fonnte.com/send"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
                <p className="text-[11px] text-slate-500">
                  Token gateway WA dikelola aman di server melalui variabel environment <code className="font-mono-num">WA_API_TOKEN</code>.
                </p>
              </div>
            )}

            <div>
              <label className="block text-xs font-semibold text-slate-700 mb-1">
                Template Pesan WA (Variabel: {'{nama}'}, {'{nis}'}, {'{kelas}'}, {'{komli}'},{' '}
                {'{wali_kelas}'}, {'{jenis}'}, {'{tanggal}'}, {'{waktu}'}, {'{status}'},{' '}
                {'{sekolah}'})
              </label>
              <textarea
                rows={4}
                value={configDraft.waConfig.template}
                onChange={(e) =>
                  setConfigDraft({
                    ...configDraft,
                    waConfig: { ...configDraft.waConfig, template: e.target.value },
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-sans"
              />
            </div>

            {previewSampleMessage && (
              <div className="rounded-xl bg-emerald-50 border border-emerald-200 p-3 text-xs text-emerald-950 whitespace-pre-line">
                <div className="font-bold text-emerald-800 mb-1">Pratinjau Pesan Dinamis:</div>
                {previewSampleMessage}
              </div>
            )}
          </div>

          {/* Firebase Cloud Database & Auth Card (Preserved for compatibility) */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Flame className="w-5 h-5 text-amber-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Firebase Cloud Firestore (Opsional / Pendamping)
                  </h2>
                  <p className="text-[11px] text-slate-500 font-mono-num">
                    Project ID: {FIREBASE_PROJECT_ID}
                  </p>
                </div>
              </div>
              <span
                className={`text-[11px] font-bold px-2.5 py-1 rounded-lg border ${
                  firebaseUser
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-slate-50 border-slate-200 text-slate-700'
                }`}
              >
                {firebaseUser ? 'Tersambung' : 'Opsional'}
              </span>
            </div>

            {firebaseUser ? (
              <div className="space-y-3">
                <div className="rounded-xl bg-slate-50 border border-slate-200 p-3 text-xs space-y-1">
                  <div className="font-bold text-slate-900">
                    Akun Terhubung: {firebaseUser.displayName || firebaseUser.email}
                  </div>
                  <div className="text-slate-600 font-mono-num">
                    {firebaseUser.email} · Peran:{' '}
                    {isBootstrapAdminEmail(firebaseUser.email) ? 'Admin Utama' : 'Operator'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    disabled={pushingFirebase}
                    onClick={async () => {
                      setPushingFirebase(true);
                      try {
                        const total = await onPushLocalToFirebase();
                        setNotice({
                          type: 'ok',
                          text: `Berhasil menyinkronkan ${total} entri data ke Firebase Firestore.`,
                        });
                      } catch (err) {
                        setNotice({
                          type: 'err',
                          text:
                            err instanceof Error
                              ? err.message
                              : 'Gagal mengunggah data ke Firestore.',
                        });
                      } finally {
                        setPushingFirebase(false);
                      }
                    }}
                    className="btn-3d-emerald px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <CloudUpload className="w-4 h-4" />
                    <span>
                      {pushingFirebase
                        ? 'Mengunggah ke Firestore...'
                        : 'Sinkron ke Firestore'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void onGoogleSignOut()}
                    className="btn-3d-neutral px-3.5 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer text-rose-700"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Keluar Google</span>
                  </button>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={async () => {
                  try {
                    await onGoogleSignIn();
                    setNotice({
                      type: 'ok',
                      text: 'Berhasil terhubung ke Firebase Cloud Firestore.',
                    });
                  } catch (err) {
                    const issue = explainFirebaseAuthError(err);
                    setNotice({
                      type: 'err',
                      text: `${issue.title}: ${issue.message}${issue.actionHint ? ` ${issue.actionHint}` : ''}`,
                    });
                  }
                }}
                className="btn-3d-sapphire px-4 py-2.5 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Globe className="w-4 h-4" />
                <span>Hubungkan Google (Firebase Opsional)</span>
              </button>
            )}
          </div>

          {/* Backup & Restore JSON */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">
                Backup & Restore Data (JSON)
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={() => exportBackupJson(data)}
                className="btn-3d-amber px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Download className="w-4 h-4" />
                <span>Unduh Backup JSON</span>
              </button>

              <button
                type="button"
                onClick={() => restoreInputRef.current?.click()}
                className="btn-3d-neutral px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <Upload className="w-4 h-4" />
                <span>Restore dari JSON</span>
              </button>
              <input
                ref={restoreInputRef}
                type="file"
                accept=".json"
                onChange={handleRestoreFile}
                className="hidden"
              />

              {!confirmReset ? (
                <button
                  type="button"
                  onClick={() => setConfirmReset(true)}
                  className="ml-auto px-3 py-2 rounded-xl text-xs font-bold text-rose-700 hover:bg-rose-50 inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset Tampilan</span>
                </button>
              ) : (
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs font-bold text-rose-700">Yakin reset?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAll();
                      setConfirmReset(false);
                      setNotice({ type: 'ok', text: 'State tampilan aplikasi dikembalikan ke awal.' });
                    }}
                    className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer"
                  >
                    Ya, Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmReset(false)}
                    className="px-3 py-1.5 rounded-lg bg-slate-200 text-slate-700 text-xs font-bold cursor-pointer"
                  >
                    Batal
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </form>
  );
}
