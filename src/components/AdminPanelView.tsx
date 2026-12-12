import React, { useRef, useState } from 'react';
import {
  CheckCircle2,
  CloudUpload,
  Copy,
  Crosshair,
  DatabaseBackup,
  Download,
  ExternalLink,
  Flame,
  Globe,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  RotateCcw,
  Save,
  ShieldCheck,
  Upload,
} from 'lucide-react';
import { User } from 'firebase/auth';
import { getMajorName } from '../data/defaults';
import { AppData, ClassHomeroom, SchoolConfig, WaGatewayMode } from '../types';
import {
  explainFirebaseAuthError,
  FIREBASE_PROJECT_ID,
  isBootstrapAdminEmail,
} from '../firebase';
import { requestCurrentPosition } from '../utils/geolocation';
import {
  exportBackupJson,
  GOOGLE_APPS_SCRIPT_TEMPLATE,
  syncToGoogleAppsScript,
} from '../utils/storage';
import { buildWaMessage } from '../utils/whatsapp';

interface AdminPanelViewProps {
  data: AppData;
  isAdmin: boolean;
  firebaseUser: User | null;
  onGoogleSignIn: () => Promise<void>;
  onGoogleSignOut: () => Promise<void>;
  onPushLocalToFirebase: () => Promise<number>;
  onRequireAdmin: () => void;
  onUpdateConfig: (cfg: SchoolConfig) => void;
  onUpdateHomerooms: (homerooms: ClassHomeroom[]) => void;
  onRestoreBackup: (restored: AppData) => void;
  onResetAll: () => void;
}

export function AdminPanelView({
  data,
  isAdmin,
  firebaseUser,
  onGoogleSignIn,
  onGoogleSignOut,
  onPushLocalToFirebase,
  onRequireAdmin,
  onUpdateConfig,
  onUpdateHomerooms,
  onRestoreBackup,
  onResetAll,
}: AdminPanelViewProps) {
  const [configDraft, setConfigDraft] = useState<SchoolConfig>(data.config);
  const [homeroomsDraft, setHomeroomsDraft] = useState<ClassHomeroom[]>(data.homerooms);
  const [notice, setNotice] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [pushingFirebase, setPushingFirebase] = useState(false);
  const [locatingSchool, setLocatingSchool] = useState(false);
  const [showGasScript, setShowGasScript] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const restoreInputRef = useRef<HTMLInputElement | null>(null);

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
            Silakan login menggunakan akun Administrator untuk mengatur identitas sekolah, wali kelas per rombel, WhatsApp Gateway, Google Apps Script Sync, serta Backup & Restore JSON.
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

  const handleSaveAll = (e: React.FormEvent) => {
    e.preventDefault();
    onUpdateConfig(configDraft);
    onUpdateHomerooms(homeroomsDraft);
    setNotice({
      type: 'ok',
      text: 'Seluruh konfigurasi sekolah, Wali Kelas, WhatsApp Gateway, dan API berhasil disimpan.',
    });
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

  const handleSyncGas = async () => {
    setSyncing(true);
    const merged: AppData = { ...data, config: configDraft, homerooms: homeroomsDraft };
    const result = await syncToGoogleAppsScript(merged);
    setSyncing(false);
    if (result.ok) {
      const updatedCfg: SchoolConfig = {
        ...configDraft,
        syncConfig: {
          ...configDraft.syncConfig,
          lastSyncedAt: new Date().toLocaleString('id-ID'),
        },
      };
      setConfigDraft(updatedCfg);
      onUpdateConfig(updatedCfg);
      setNotice({ type: 'ok', text: result.message });
    } else {
      setNotice({ type: 'err', text: result.message });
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
    <form onSubmit={handleSaveAll} className="space-y-5">
      <div className="card-3d rounded-2xl p-5 bg-gradient-to-r from-emerald-700 via-teal-700 to-sky-700 text-white border-emerald-800">
        <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="space-y-1">
            <div className="text-xs font-semibold text-emerald-100">
              {configDraft.schoolName} · Pengaturan Sistem
            </div>
            <h1 className="text-xl sm:text-2xl font-extrabold tracking-tight text-white">
              Panel Administrator
            </h1>
            <p className="text-xs sm:text-sm text-white/90">
              Pengaturan identitas sekolah, 12 Wali Kelas, WhatsApp Gateway, Google Apps Script Sync, dan Backup JSON.
            </p>
          </div>

          <button
            type="submit"
            className="btn-3d-amber px-5 py-2.5 rounded-xl text-xs sm:text-sm font-bold inline-flex items-center gap-2 cursor-pointer shrink-0 self-start sm:self-center"
          >
            <Save className="w-4 h-4" />
            <span>Simpan Semua Pengaturan</span>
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
          <CheckCircle2 className="w-5 h-5 shrink-0" />
          <span>{notice.text}</span>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Column: School Identity, Biometric Threshold, Admin Password & Wali Kelas */}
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

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-100">
              <div>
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
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Username Admin
                </label>
                <input
                  type="text"
                  value={configDraft.adminCredentials.username}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      adminCredentials: {
                        ...configDraft.adminCredentials,
                        username: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Password Admin
                </label>
                <input
                  type="text"
                  value={configDraft.adminCredentials.password}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      adminCredentials: {
                        ...configDraft.adminCredentials,
                        password: e.target.value,
                      },
                    })
                  }
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>
          </div>

          {/* Pembatas Lokasi Sekolah (Geofencing GPS & Keamanan Anti-Absen di Rumah) */}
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
                    placeholder="Kode PIN Sekolah (mis. 1945)"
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

          {/* 12 Wali Kelas Editor */}
          <div className="card-3d rounded-2xl p-5 space-y-3">
            <h2 className="text-base font-bold text-slate-900">
              Pengaturan Nama Wali Kelas (AK, MP, TEI, TSM · Kelas X, XI, XII)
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

        {/* Right Column: Firebase Cloud, WhatsApp Gateway, GAS/REST Sync & Backup/Restore */}
        <div className="lg:col-span-6 space-y-6">
          {/* Firebase Cloud Database & Auth Card */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2.5">
                <Flame className="w-5 h-5 text-amber-600" />
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    Firebase Cloud Firestore & Autentikasi Google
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
                    : 'bg-amber-50 border-amber-200 text-amber-800'
                }`}
              >
                {firebaseUser ? 'Tersambung Real-Time' : 'Belum Login Google'}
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
                          text: `Berhasil menyinkronkan ${total} entri data lokal ke Firebase Firestore.`,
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
                        : 'Unggah Data Lokal ke Firestore'}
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
              <div className="space-y-3">
                <p className="text-xs text-slate-600">
                  Masuk menggunakan akun Google untuk mengaktifkan database cloud Firestore lintas perangkat secara otomatis.
                </p>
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
                  <span>Hubungkan Google & Aktifkan Firebase</span>
                </button>
              </div>
            )}
          </div>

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
                  <option value="fonnte">Fonnte WhatsApp API</option>
                  <option value="wablas">Wablas WhatsApp API</option>
                  <option value="gas_webhook">Google Apps Script / Webhook REST API</option>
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
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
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
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    API Token / Secret Key
                  </label>
                  <input
                    type="password"
                    value={configDraft.waConfig.apiToken}
                    onChange={(e) =>
                      setConfigDraft({
                        ...configDraft,
                        waConfig: { ...configDraft.waConfig, apiToken: e.target.value },
                      })
                    }
                    placeholder="Token Gateway"
                    className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                  />
                </div>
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

          {/* Google Apps Script / REST API Sync */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <CloudUpload className="w-5 h-5 text-sky-600" />
                <h2 className="text-base font-bold text-slate-900">
                  Koneksi Google Apps Script / REST API Database
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowGasScript((v) => !v)}
                className="text-xs font-bold text-sky-700 underline cursor-pointer"
              >
                {showGasScript ? 'Sembunyikan Kode GAS' : 'Lihat Kode Google Apps Script'}
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  URL Web App Google Apps Script / REST API
                </label>
                <input
                  type="url"
                  value={configDraft.syncConfig.gasUrl}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      syncConfig: { ...configDraft.syncConfig, gasUrl: e.target.value },
                    })
                  }
                  placeholder="https://script.google.com/macros/s/.../exec"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs font-mono-num"
                />
              </div>
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  API Key / Bearer Token (Opsional)
                </label>
                <input
                  type="password"
                  value={configDraft.syncConfig.apiKey}
                  onChange={(e) =>
                    setConfigDraft({
                      ...configDraft,
                      syncConfig: { ...configDraft.syncConfig, apiKey: e.target.value },
                    })
                  }
                  placeholder="Opsional"
                  className="w-full px-3 py-2 rounded-xl border border-slate-300 text-xs"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3">
              <span className="text-xs text-slate-500">
                Sinkronisasi terakhir:{' '}
                <span className="font-mono-num font-semibold">
                  {configDraft.syncConfig.lastSyncedAt || 'Belum pernah'}
                </span>
              </span>
              <button
                type="button"
                disabled={syncing}
                onClick={handleSyncGas}
                className="btn-3d-sapphire px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-2 cursor-pointer"
              >
                <CloudUpload className="w-4 h-4" />
                <span>{syncing ? 'Menyinkronkan...' : 'Sinkronkan Database Sekarang'}</span>
              </button>
            </div>

            {showGasScript && (
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-slate-700">
                    Tempel di Google Apps Script (Extensions &gt; Apps Script):
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard?.writeText(GOOGLE_APPS_SCRIPT_TEMPLATE);
                      setNotice({ type: 'ok', text: 'Kode Google Apps Script disalin ke clipboard.' });
                    }}
                    className="btn-3d-neutral px-2.5 py-1 rounded-lg text-[11px] font-bold inline-flex items-center gap-1 cursor-pointer"
                  >
                    <Copy className="w-3 h-3" />
                    <span>Salin Kode</span>
                  </button>
                </div>
                <pre className="bg-slate-900 text-emerald-300 p-3 rounded-xl text-[11px] font-mono-num overflow-x-auto max-h-56">
                  {GOOGLE_APPS_SCRIPT_TEMPLATE}
                </pre>
              </div>
            )}
          </div>

          {/* Backup & Restore JSON */}
          <div className="card-3d rounded-2xl p-5 space-y-4">
            <div className="flex items-center gap-2">
              <DatabaseBackup className="w-5 h-5 text-amber-600" />
              <h2 className="text-base font-bold text-slate-900">
                Backup & Restore Data Lokal (JSON)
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
                  <span>Reset Data Awal</span>
                </button>
              ) : (
                <div className="ml-auto flex items-center gap-2">
                  <span className="text-xs font-bold text-rose-700">Yakin reset?</span>
                  <button
                    type="button"
                    onClick={() => {
                      onResetAll();
                      setConfirmReset(false);
                      setNotice({ type: 'ok', text: 'Data aplikasi dikembalikan ke pengaturan awal.' });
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
