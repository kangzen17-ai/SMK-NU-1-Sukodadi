import React, { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Cloud,
  Copy,
  Database,
  ExternalLink,
  HelpCircle,
  Loader2,
  Lock,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
} from 'lucide-react';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminPanelView } from './components/AdminPanelView';
import { DashboardView } from './components/DashboardView';
import { FaceScannerView } from './components/FaceScannerView';
import { FirebaseGuideModal } from './components/FirebaseGuideModal';
import { MasterImportView } from './components/MasterImportView';
import { ScheduleView } from './components/ScheduleView';
import { TopNav } from './components/TopNav';
import { DEFAULT_CONFIG, DEFAULT_HOMEROOMS } from './data/defaults';
import {
  auth,
  explainFirebaseAuthError,
  FriendlyAuthIssue,
  getFirebaseConsoleLinks,
  isBootstrapAdminEmail,
  signInWithGoogle,
  signOutFirebase,
} from './firebase';
import {
  deleteStudentFromFirestore,
  deleteTeacherFromFirestore,
  markWaLogSentInFirestore,
  saveAttendanceToFirestore,
  saveConfigToFirestore,
  saveHomeroomToFirestore,
  saveStudentToFirestore,
  saveTeacherToFirestore,
  saveWaLogToFirestore,
  subscribeFirestoreCollections,
  syncAllLocalToFirestore,
  upsertUserProfile,
} from './services/firestoreSync';
import { AuthStatusResponse, clearApiAuthToken, githubApi } from './services/githubApi';
import {
  AppData,
  AttendanceRecord,
  AuthUser,
  ClassHomeroom,
  NavTab,
  SchoolConfig,
  Student,
  Teacher,
  WhatsAppLog,
} from './types';
import { getLocalFaceSamples, saveLocalFaceSamples } from './utils/biometricVault';
import { loadAppData, resetAppData } from './utils/storage';

function mergeConfig(
  base: SchoolConfig,
  partial: Partial<SchoolConfig> | null | undefined
): SchoolConfig {
  if (!partial) return base;
  return {
    ...base,
    ...partial,
    locationConfig: partial.locationConfig
      ? { ...base.locationConfig, ...partial.locationConfig }
      : base.locationConfig,
    waConfig: partial.waConfig
      ? { ...base.waConfig, ...partial.waConfig, apiToken: '' }
      : base.waConfig,
    syncConfig: partial.syncConfig
      ? { ...base.syncConfig, ...partial.syncConfig, apiKey: '', gasUrl: '' }
      : base.syncConfig,
  };
}

function mergeHomerooms(remote: ClassHomeroom[] | undefined): ClassHomeroom[] {
  if (!remote || remote.length === 0) return DEFAULT_HOMEROOMS;
  const map = new Map<string, ClassHomeroom>();
  remote.forEach((h) => {
    if (h.classKey) map.set(h.classKey, h);
  });
  return DEFAULT_HOMEROOMS.map((d) => map.get(d.classKey) ?? d);
}

export default function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const [activeTab, setActiveTab] = useState<NavTab>('scanner');
  const [loginModalOpen, setLoginModalOpen] = useState<boolean>(false);

  // GitHub Repository Database Backend Auth & Status
  const [currentUser, setCurrentUser] = useState<AuthUser | null>(null);
  const [authStatus, setAuthStatus] = useState<AuthStatusResponse | null>(null);
  const [githubConfigured, setGithubConfigured] = useState<boolean>(false);
  const [needsBootstrap, setNeedsBootstrap] = useState<boolean>(false);
  const [securityVerified, setSecurityVerified] = useState<boolean>(false);
  const [statusLoading, setStatusLoading] = useState<boolean>(true);
  const [dataLoading, setDataLoading] = useState<boolean>(false);
  const [dbStatusBanner, setDbStatusBanner] = useState<{
    type: 'loading' | 'ok' | 'err';
    text: string;
  } | null>(null);

  // Optional Firebase Cloud Auth & Real-time Firestore state (compatibility)
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [googleConnecting, setGoogleConnecting] = useState<boolean>(false);
  const [authIssue, setAuthIssue] = useState<FriendlyAuthIssue | null>(null);
  const [guideModalOpen, setGuideModalOpen] = useState<boolean>(false);
  const [copiedAuthDomain, setCopiedAuthDomain] = useState<boolean>(false);

  const isAdmin = currentUser?.role === 'ADMIN';

  if (firestoreError) {
    throw firestoreError;
  }

  const refreshAuthStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const status = await githubApi.getAuthStatus();
      setAuthStatus(status);
      setGithubConfigured(status.githubConfigured);
      setNeedsBootstrap(status.needsBootstrap);
      setSecurityVerified(status.securityVerified);
      if (status.config) {
        setData((prev) => ({
          ...prev,
          config: mergeConfig(prev.config, status.config),
        }));
      }
      if (!status.githubConfigured && status.message) {
        setDbStatusBanner({ type: 'err', text: status.message });
      } else if (status.githubConfigured) {
        setDbStatusBanner((prev) => (prev?.type === 'err' ? null : prev));
      }
    } catch (err) {
      setDbStatusBanner({
        type: 'err',
        text: err instanceof Error ? err.message : 'Gagal memeriksa koneksi Database GitHub.',
      });
    } finally {
      setStatusLoading(false);
    }
  }, []);

  const loadFromGitHub = useCallback(async () => {
    setDataLoading(true);
    setDbStatusBanner({
      type: 'loading',
      text: 'Memuat data dari Database GitHub (siswa.json, guru.json, kelas.json, absensi.json, pengaturan.json)...',
    });
    try {
      const res = await githubApi.fetchBootstrapData();
      const studentsWithVault: Student[] = res.data.students.map((s) => {
        const localSamples = getLocalFaceSamples(s.id);
        return {
          ...s,
          faceSamples: localSamples,
          biometricEnrolled: Boolean(s.biometricEnrolled || localSamples.length > 0),
          biometricSampleCount: s.biometricSampleCount || localSamples.length,
        };
      });
      const teachersWithVault: Teacher[] = res.data.teachers.map((t) => {
        const localSamples = getLocalFaceSamples(t.id);
        return {
          ...t,
          faceSamples: localSamples,
          biometricEnrolled: Boolean(t.biometricEnrolled || localSamples.length > 0),
          biometricSampleCount: t.biometricSampleCount || localSamples.length,
        };
      });

      setSecurityVerified(Boolean(res.data.securityVerified));
      setData((prev) => ({
        ...prev,
        config: mergeConfig(DEFAULT_CONFIG, res.data.config || prev.config),
        homerooms: mergeHomerooms(res.data.homerooms),
        students: studentsWithVault,
        teachers: teachersWithVault,
        attendance: res.data.attendance,
      }));
      setDbStatusBanner({
        type: 'ok',
        text: `Sinkronisasi Database GitHub berhasil (${studentsWithVault.length} murid, ${teachersWithVault.length} guru, ${res.data.attendance.length} log absensi).`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal memuat data Database GitHub.';
      setDbStatusBanner({ type: 'err', text: msg });
      throw err;
    } finally {
      setDataLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshAuthStatus();
  }, [refreshAuthStatus]);

  // Optional Firebase auth listener (kept compatible)
  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user) {
        void upsertUserProfile(user).catch((err) => {
          setFirestoreError(err instanceof Error ? err : new Error(String(err)));
        });
      }
    });
    return () => unsubAuth();
  }, []);

  useEffect(() => {
    if (!authReady || !firebaseUser) return;
    const unsubFirestore = subscribeFirestoreCollections(firebaseUser, {
      onConfigMerged: (partial) => {
        setData((prev) => ({
          ...prev,
          config: {
            ...prev.config,
            ...partial,
            locationConfig: partial.locationConfig
              ? { ...prev.config.locationConfig, ...partial.locationConfig }
              : prev.config.locationConfig,
            waConfig: partial.waConfig
              ? { ...prev.config.waConfig, ...partial.waConfig }
              : prev.config.waConfig,
            syncConfig: partial.syncConfig
              ? { ...prev.config.syncConfig, ...partial.syncConfig }
              : prev.config.syncConfig,
          },
        }));
      },
      onHomeroomsSynced: (homerooms) => {
        setData((prev) => ({ ...prev, homerooms }));
      },
      onStudentsSynced: (students) => {
        setData((prev) => ({ ...prev, students }));
      },
      onTeachersSynced: (teachers) => {
        setData((prev) => ({ ...prev, teachers }));
      },
      onAttendanceSynced: (attendance) => {
        setData((prev) => ({ ...prev, attendance }));
      },
      onWaLogsSynced: (waLogs) => {
        setData((prev) => ({ ...prev, waLogs }));
      },
      onError: (err) => {
        setFirestoreError(err);
      },
    });

    return () => unsubFirestore();
  }, [authReady, firebaseUser]);

  const handleGoogleSignIn = async () => {
    setAuthIssue(null);
    setGoogleConnecting(true);
    try {
      await signInWithGoogle();
    } catch (err) {
      setAuthIssue(explainFirebaseAuthError(err));
      throw err;
    } finally {
      setGoogleConnecting(false);
    }
  };

  const handleGoogleSignInFromBanner = async () => {
    try {
      await handleGoogleSignIn();
    } catch {
      // Handled visually in authIssue banner
    }
  };

  const handleGoogleSignOut = async () => {
    await signOutFirebase();
    setAuthIssue(null);
  };

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab === 'admin' && !isAdmin) {
      setLoginModalOpen(true);
    }
  };

  const handleBackendLogin = async (
    username: string,
    password: string
  ): Promise<{ ok: boolean; message?: string }> => {
    try {
      const res = await githubApi.login(username, password);
      setCurrentUser(res.user);
      setNeedsBootstrap(false);
      setLoginModalOpen(false);
      await loadFromGitHub();
      return { ok: true, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Login gagal.',
      };
    }
  };

  const handleBootstrapAdmin = async (payload: {
    username: string;
    fullName: string;
    password: string;
  }): Promise<{ ok: boolean; message?: string }> => {
    try {
      const res = await githubApi.bootstrapAdmin(payload);
      setCurrentUser(res.user);
      setNeedsBootstrap(false);
      setLoginModalOpen(false);
      await loadFromGitHub();
      return { ok: true, message: res.message };
    } catch (err) {
      return {
        ok: false,
        message: err instanceof Error ? err.message : 'Gagal membuat akun Admin awal.',
      };
    }
  };

  const handleLogoutSystem = async () => {
    try {
      await githubApi.logout();
    } catch {
      clearApiAuthToken();
    }
    setCurrentUser(null);
    setData(resetAppData());
    setDbStatusBanner({ type: 'ok', text: 'Anda telah keluar dari sesi Database GitHub.' });
    await refreshAuthStatus();
  };

  const handleAddAttendance = async (record: AttendanceRecord, waLog?: WhatsAppLog) => {
    if (!currentUser) {
      setLoginModalOpen(true);
      throw new Error('Silakan login Admin atau Guru terlebih dahulu untuk menyimpan presensi ke Database GitHub.');
    }

    setDbStatusBanner({ type: 'loading', text: `Menyimpan presensi ${record.personName} ke GitHub...` });
    try {
      const res = await githubApi.recordAttendance(record);
      const savedRecord: AttendanceRecord = {
        ...record,
        id: res.id || record.id,
      };
      setData((prev) => ({
        ...prev,
        attendance: [savedRecord, ...prev.attendance],
        waLogs: waLog ? [waLog, ...prev.waLogs] : prev.waLogs,
      }));
      setDbStatusBanner({
        type: 'ok',
        text: `Presensi ${record.personName} (${record.status}) tersimpan ke Database GitHub.`,
      });
      if (firebaseUser) {
        void saveAttendanceToFirestore(savedRecord, firebaseUser).catch((err) =>
          setFirestoreError(err instanceof Error ? err : new Error(String(err)))
        );
        if (waLog) {
          void saveWaLogToFirestore(waLog, firebaseUser).catch((err) =>
            setFirestoreError(err instanceof Error ? err : new Error(String(err)))
          );
        }
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan presensi ke Database GitHub.';
      setDbStatusBanner({ type: 'err', text: msg });
      throw err;
    }
  };

  const handleSaveStudentFace = async (student: Student, isNew: boolean) => {
    if (!isAdmin) {
      setLoginModalOpen(true);
      throw new Error('Hanya Administrator yang dapat mendaftarkan/mengubah data biometrik murid.');
    }
    setDbStatusBanner({ type: 'loading', text: `Menyimpan profil ${student.name} ke Database GitHub...` });
    try {
      const { faceSamples, ...metadataOnly } = student;
      const payload = {
        ...metadataOnly,
        biometricEnrolled: faceSamples.length > 0,
        biometricSampleCount: faceSamples.length,
        status: student.status || 'AKTIF',
      };
      let finalId = student.id;
      if (isNew) {
        const res = await githubApi.createStudent(payload);
        finalId = res.id || student.id;
      } else {
        await githubApi.updateStudent(student.id, payload);
      }

      // Raw biometric vectors & cropped preview stored ONLY locally on this terminal
      saveLocalFaceSamples(finalId, faceSamples);
      const savedStudent: Student = {
        ...student,
        id: finalId,
        biometricEnrolled: faceSamples.length > 0,
        biometricSampleCount: faceSamples.length,
        status: student.status || 'AKTIF',
      };

      setData((prev) => ({
        ...prev,
        students: isNew
          ? [savedStudent, ...prev.students]
          : prev.students.map((s) => (s.id === savedStudent.id ? savedStudent : s)),
      }));
      setDbStatusBanner({
        type: 'ok',
        text: `Profil ${savedStudent.name} tersimpan ke GitHub (sampel wajah aman di perangkat lokal).`,
      });
      if (firebaseUser) {
        void saveStudentToFirestore(savedStudent, firebaseUser).catch((err) =>
          setFirestoreError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan profil murid.';
      setDbStatusBanner({ type: 'err', text: msg });
      throw err;
    }
  };

  const handleSaveTeacherFace = async (teacher: Teacher, isNew: boolean) => {
    if (!isAdmin) {
      setLoginModalOpen(true);
      throw new Error('Hanya Administrator yang dapat mendaftarkan/mengubah data biometrik guru.');
    }
    setDbStatusBanner({ type: 'loading', text: `Menyimpan profil Guru ${teacher.name} ke Database GitHub...` });
    try {
      const { faceSamples, ...metadataOnly } = teacher;
      const payload = {
        ...metadataOnly,
        biometricEnrolled: faceSamples.length > 0,
        biometricSampleCount: faceSamples.length,
        status: teacher.status || 'AKTIF',
      };
      let finalId = teacher.id;
      if (isNew) {
        const res = await githubApi.createTeacher(payload);
        finalId = res.id || teacher.id;
      } else {
        await githubApi.updateTeacher(teacher.id, payload);
      }

      saveLocalFaceSamples(finalId, faceSamples);
      const savedTeacher: Teacher = {
        ...teacher,
        id: finalId,
        biometricEnrolled: faceSamples.length > 0,
        biometricSampleCount: faceSamples.length,
        status: teacher.status || 'AKTIF',
      };

      setData((prev) => ({
        ...prev,
        teachers: isNew
          ? [savedTeacher, ...prev.teachers]
          : prev.teachers.map((t) => (t.id === savedTeacher.id ? savedTeacher : t)),
      }));
      setDbStatusBanner({
        type: 'ok',
        text: `Profil Guru ${savedTeacher.name} tersimpan ke GitHub (sampel wajah aman di perangkat lokal).`,
      });
      if (firebaseUser) {
        void saveTeacherToFirestore(savedTeacher, firebaseUser).catch((err) =>
          setFirestoreError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Gagal menyimpan profil guru.';
      setDbStatusBanner({ type: 'err', text: msg });
      throw err;
    }
  };

  // Student CRUD
  const handleAddStudent = async (s: Student) => {
    const { faceSamples: _ignored, ...safeStu } = s;
    const res = await githubApi.createStudent({
      ...safeStu,
      biometricEnrolled: false,
      biometricSampleCount: 0,
      status: 'AKTIF',
    });
    const saved: Student = { ...s, id: res.id || s.id, status: 'AKTIF' };
    setData((prev) => ({ ...prev, students: [saved, ...prev.students] }));
    if (firebaseUser) {
      void saveStudentToFirestore(saved, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleUpdateStudent = async (s: Student) => {
    const { faceSamples: _ignored, ...safeStu } = s;
    await githubApi.updateStudent(s.id, safeStu);
    setData((prev) => ({
      ...prev,
      students: prev.students.map((item) => (item.id === s.id ? s : item)),
    }));
    if (firebaseUser) {
      void saveStudentToFirestore(s, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleDeactivateStudent = async (id: string) => {
    await githubApi.deactivateStudent(id);
    setData((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === id ? { ...s, status: 'NONAKTIF' } : s)),
    }));
    if (firebaseUser) {
      void deleteStudentFromFirestore(id).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleReactivateStudent = async (id: string) => {
    await githubApi.updateStudent(id, { status: 'AKTIF' });
    setData((prev) => ({
      ...prev,
      students: prev.students.map((s) => (s.id === id ? { ...s, status: 'AKTIF' } : s)),
    }));
  };

  const handleBulkImportStudents = async (list: Student[]) => {
    const safeList = list.map(({ faceSamples: _f, ...rest }) => rest);
    await githubApi.bulkImportStudents(safeList);
    await loadFromGitHub();
  };

  // Teacher CRUD
  const handleAddTeacher = async (t: Teacher) => {
    const { faceSamples: _ignored, ...safeTch } = t;
    const res = await githubApi.createTeacher({
      ...safeTch,
      biometricEnrolled: false,
      biometricSampleCount: 0,
      status: 'AKTIF',
    });
    const saved: Teacher = { ...t, id: res.id || t.id, status: 'AKTIF' };
    setData((prev) => ({ ...prev, teachers: [saved, ...prev.teachers] }));
    if (firebaseUser) {
      void saveTeacherToFirestore(saved, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleUpdateTeacher = async (teacher: Teacher) => {
    const { faceSamples: _ignored, ...safeTch } = teacher;
    await githubApi.updateTeacher(teacher.id, safeTch);
    setData((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => (t.id === teacher.id ? teacher : t)),
    }));
    if (firebaseUser) {
      void saveTeacherToFirestore(teacher, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleDeactivateTeacher = async (id: string) => {
    await githubApi.deactivateTeacher(id);
    setData((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => (t.id === id ? { ...t, status: 'NONAKTIF' } : t)),
    }));
    if (firebaseUser) {
      void deleteTeacherFromFirestore(id).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleReactivateTeacher = async (id: string) => {
    await githubApi.updateTeacher(id, { status: 'AKTIF' });
    setData((prev) => ({
      ...prev,
      teachers: prev.teachers.map((t) => (t.id === id ? { ...t, status: 'AKTIF' } : t)),
    }));
  };

  const handleBulkImportTeachers = async (list: Teacher[]) => {
    const safeList = list.map(({ faceSamples: _f, ...rest }) => rest);
    await githubApi.bulkImportTeachers(safeList);
    await loadFromGitHub();
  };

  const handleUpdateWaliKelas = async (classKey: string, waliName: string) => {
    if (!isAdmin) {
      setLoginModalOpen(true);
      throw new Error('Hanya Administrator yang dapat mengubah data Wali Kelas.');
    }
    const nextHomerooms = data.homerooms.map((h) =>
      h.classKey === classKey ? { ...h, waliKelas: waliName } : h
    );
    await githubApi.saveClasses(nextHomerooms);
    setData((prev) => ({ ...prev, homerooms: nextHomerooms }));
    const updated = nextHomerooms.find((h) => h.classKey === classKey);
    if (firebaseUser && updated) {
      void saveHomeroomToFirestore(updated, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleUpdateHomerooms = async (homerooms: ClassHomeroom[]) => {
    await githubApi.saveClasses(homerooms);
    setData((prev) => ({ ...prev, homerooms }));
    if (firebaseUser) {
      homerooms.forEach((hr) => {
        void saveHomeroomToFirestore(hr, firebaseUser).catch((err) =>
          setFirestoreError(err instanceof Error ? err : new Error(String(err)))
        );
      });
    }
  };

  const handleMarkWaSent = (logId: string) => {
    setData((prev) => ({
      ...prev,
      waLogs: prev.waLogs.map((l) =>
        l.id === logId ? { ...l, status: 'Terkirim' } : l
      ),
    }));
    if (firebaseUser) {
      void markWaLogSentInFirestore(logId).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleUpdateConfig = async (cfg: SchoolConfig) => {
    if (!isAdmin) {
      setLoginModalOpen(true);
      throw new Error('Hanya Administrator yang dapat mengubah pengaturan sistem.');
    }
    await githubApi.saveSettings(cfg);
    setData((prev) => ({ ...prev, config: cfg }));
    if (firebaseUser) {
      void saveConfigToFirestore(cfg, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-[#f4f7fb] text-slate-900 pb-20 lg:pb-8">
      <TopNav
        activeTab={activeTab}
        onSelectTab={handleSelectTab}
        isAdmin={isAdmin}
        currentUser={currentUser}
        onOpenAdminLogin={() => setLoginModalOpen(true)}
        onLogoutAdmin={() => void handleLogoutSystem()}
        schoolName={data.config.schoolName}
      />

      {/* Bar Status Database GitHub & Autentikasi Backend */}
      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-3 space-y-2.5">
        {currentUser ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-950">
            <div className="flex flex-wrap items-center gap-2 font-semibold">
              <Database className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Database GitHub ({authStatus?.repoFullName || 'Terhubung'}) · Login:{' '}
                <strong>{currentUser.fullName || currentUser.username}</strong> ({currentUser.role})
              </span>
              {securityVerified ? (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-emerald-100 text-emerald-800 border border-emerald-300 text-[11px] font-bold">
                  <ShieldCheck className="w-3 h-3" />
                  <span>Keamanan Teruji</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => handleSelectTab('admin')}
                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-amber-100 text-amber-900 border border-amber-300 text-[11px] font-bold cursor-pointer"
                >
                  <ShieldAlert className="w-3 h-3" />
                  <span>Uji Keamanan 7 Tabel di Panel Admin</span>
                </button>
              )}
            </div>
            <div className="flex items-center gap-3">
              <button
                type="button"
                disabled={dataLoading}
                onClick={() => void loadFromGitHub().catch(() => {})}
                className="text-xs font-bold text-emerald-800 hover:underline inline-flex items-center gap-1 cursor-pointer disabled:opacity-60"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${dataLoading ? 'animate-spin' : ''}`} />
                <span>{dataLoading ? 'Memuat...' : 'Sinkronkan Ulang'}</span>
              </button>
              {firebaseUser ? (
                <span className="text-[11px] text-emerald-700 inline-flex items-center gap-1">
                  <Cloud className="w-3.5 h-3.5" />
                  <span>{firebaseUser.email}</span>
                </span>
              ) : (
                <button
                  type="button"
                  onClick={() => setGuideModalOpen(true)}
                  className="text-[11px] font-semibold text-slate-600 hover:text-slate-900 inline-flex items-center gap-1 cursor-pointer"
                >
                  <HelpCircle className="w-3.5 h-3.5" />
                  <span>Firebase Opsional</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 shadow-xs">
            <div className="flex items-center gap-2">
              <Lock className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                {statusLoading
                  ? 'Memeriksa status backend Database GitHub...'
                  : !authStatus?.tokenConfigured
                    ? 'Database GitHub belum terhubung — atur GITHUB_TOKEN (atau hubungkan GitHub OAuth) untuk memulai.'
                    : !authStatus?.repoConfigured
                      ? 'Token GitHub aktif — klik "Setup Database GitHub" untuk membuat repositori & 7 tabel JSON otomatis.'
                      : needsBootstrap
                        ? `Database GitHub terhubung (${authStatus.repoFullName}) · Buat akun Administrator awal.`
                        : `Database GitHub aktif (${authStatus.repoFullName}) · Silakan login akun Admin atau Guru untuk memuat & menyimpan data.`}
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setLoginModalOpen(true)}
                className="btn-3d-emerald px-3.5 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Lock className="w-3.5 h-3.5" />
                <span>
                  {!githubConfigured
                    ? 'Setup Database GitHub'
                    : needsBootstrap
                      ? 'Buat Admin Awal'
                      : 'Login Sistem'}
                </span>
              </button>
            </div>
          </div>
        )}

        {dbStatusBanner && (
          <div
            className={`rounded-xl px-3.5 py-2 border flex items-center justify-between gap-3 text-xs font-medium ${
              dbStatusBanner.type === 'ok'
                ? 'bg-emerald-50 border-emerald-200 text-emerald-900'
                : dbStatusBanner.type === 'loading'
                  ? 'bg-sky-50 border-sky-200 text-sky-900'
                  : 'bg-rose-50 border-rose-200 text-rose-900'
            }`}
          >
            <div className="flex items-center gap-2">
              {dbStatusBanner.type === 'loading' ? (
                <Loader2 className="w-4 h-4 animate-spin text-sky-600 shrink-0" />
              ) : dbStatusBanner.type === 'ok' ? (
                <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              ) : (
                <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
              )}
              <span>{dbStatusBanner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setDbStatusBanner(null)}
              className="text-xs font-bold underline shrink-0 cursor-pointer"
            >
              Tutup
            </button>
          </div>
        )}

        {authIssue && !firebaseUser && (
          <div className="rounded-xl bg-amber-50 border border-amber-300 px-4 py-3 text-xs text-amber-950 space-y-2">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
                <div className="space-y-1">
                  <div className="font-extrabold text-amber-950">
                    {authIssue.title} ({authIssue.code})
                  </div>
                  <p>{authIssue.message}</p>
                  {authIssue.actionHint && (
                    <p className="font-semibold text-amber-900">{authIssue.actionHint}</p>
                  )}
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAuthIssue(null)}
                className="text-xs font-bold underline shrink-0 cursor-pointer"
              >
                Tutup
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              {authIssue.domainToAuthorize && (
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      await navigator.clipboard.writeText(authIssue.domainToAuthorize || '');
                      setCopiedAuthDomain(true);
                      setTimeout(() => setCopiedAuthDomain(false), 2500);
                    } catch {
                      // ignore
                    }
                  }}
                  className="btn-3d-emerald px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedAuthDomain ? (
                    <Check className="w-3.5 h-3.5" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  <span>
                    {copiedAuthDomain
                      ? 'Domain Tersalin!'
                      : `Salin Domain (${authIssue.domainToAuthorize})`}
                  </span>
                </button>
              )}
              <a
                href={getFirebaseConsoleLinks().authDomains}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
              >
                <span>Buka Authorized Domains</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
              <a
                href={getFirebaseConsoleLinks().authProviders}
                target="_blank"
                rel="noopener noreferrer"
                className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5"
              >
                <span>Aktifkan Google Sign-In</span>
                <ExternalLink className="w-3.5 h-3.5" />
              </a>
            </div>
          </div>
        )}
      </div>

      <main className="flex-1 w-full max-w-[1440px] mx-auto px-4 sm:px-6 py-5">
        {activeTab === 'scanner' && (
          <FaceScannerView
            data={data}
            isAdmin={isAdmin}
            isAuthenticated={Boolean(currentUser)}
            securityVerified={securityVerified}
            onRequireLogin={() => setLoginModalOpen(true)}
            onAddAttendance={handleAddAttendance}
            onSaveStudentFace={handleSaveStudentFace}
            onSaveTeacherFace={handleSaveTeacherFace}
            onToggleAdminOverride={(val) =>
              void handleUpdateConfig({ ...data.config, adminOverrideSchedule: val }).catch((err) =>
                setDbStatusBanner({
                  type: 'err',
                  text: err instanceof Error ? err.message : 'Gagal memperbarui mode override.',
                })
              )
            }
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            data={data}
            isAdmin={isAdmin}
            isAuthenticated={Boolean(currentUser)}
            onUpdateWaliKelas={handleUpdateWaliKelas}
            onAddAttendance={handleAddAttendance}
            onQueryAttendance={async (filters) => {
              const res = await githubApi.listAttendance(filters);
              return res.data;
            }}
          />
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            data={data}
            isAdmin={isAdmin}
            onUpdateConfig={handleUpdateConfig}
            onUpdateTeacher={handleUpdateTeacher}
            onRequireAdmin={() => setLoginModalOpen(true)}
          />
        )}

        {activeTab === 'master' && (
          <MasterImportView
            data={data}
            isAdmin={isAdmin}
            onAddStudent={handleAddStudent}
            onUpdateStudent={handleUpdateStudent}
            onDeactivateStudent={handleDeactivateStudent}
            onReactivateStudent={handleReactivateStudent}
            onBulkImportStudents={handleBulkImportStudents}
            onAddTeacher={handleAddTeacher}
            onUpdateTeacher={handleUpdateTeacher}
            onDeactivateTeacher={handleDeactivateTeacher}
            onReactivateTeacher={handleReactivateTeacher}
            onBulkImportTeachers={handleBulkImportTeachers}
            onMarkWaSent={handleMarkWaSent}
            onRequireAdmin={() => setLoginModalOpen(true)}
          />
        )}

        {activeTab === 'admin' && (
          <AdminPanelView
            data={data}
            isAdmin={isAdmin}
            currentUser={currentUser}
            securityVerified={securityVerified}
            firebaseUser={firebaseUser}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onPushLocalToFirebase={async () => {
              if (!firebaseUser) {
                throw new Error('Silakan login akun Google terlebih dahulu.');
              }
              if (!isBootstrapAdminEmail(firebaseUser.email)) {
                throw new Error('Hanya email admin Firebase yang dapat menyinkronkan data sekolah.');
              }
              return syncAllLocalToFirestore(data, firebaseUser);
            }}
            onRequireAdmin={() => setLoginModalOpen(true)}
            onUpdateConfig={handleUpdateConfig}
            onUpdateHomerooms={handleUpdateHomerooms}
            onRefreshFromGitHub={loadFromGitHub}
            onRefreshAuthStatus={refreshAuthStatus}
            onSecurityVerified={() => setSecurityVerified(true)}
            onRestoreBackup={(restored) => {
              setData(restored);
              if (firebaseUser) {
                void syncAllLocalToFirestore(restored, firebaseUser).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onResetAll={() => setData(resetAppData())}
          />
        )}
      </main>

      <footer className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-4 pb-6 border-t border-slate-200 text-xs text-slate-500 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
        <div>
          <span className="font-bold text-slate-700">{data.config.schoolName}</span> · Kepala Sekolah:{' '}
          <span className="font-semibold text-slate-700">{data.config.principalName}</span>
        </div>
        <div>
          Pembuat / Pengelola:{' '}
          <span className="font-semibold text-slate-700">{data.config.developerName}</span>
        </div>
      </footer>

      <AdminLoginModal
        isOpen={loginModalOpen}
        authStatus={authStatus}
        onClose={() => setLoginModalOpen(false)}
        onRefreshAuthStatus={refreshAuthStatus}
        onLogin={handleBackendLogin}
        onBootstrapAdmin={handleBootstrapAdmin}
        onGoogleSignIn={handleGoogleSignIn}
      />

      <FirebaseGuideModal
        isOpen={guideModalOpen}
        onClose={() => setGuideModalOpen(false)}
        onRetryGoogleSignIn={handleGoogleSignInFromBanner}
      />
    </div>
  );
}
