import React, { useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import { AlertTriangle, Check, Cloud, Copy, ExternalLink, Flame, Globe, HelpCircle } from 'lucide-react';
import { AdminLoginModal } from './components/AdminLoginModal';
import { AdminPanelView } from './components/AdminPanelView';
import { DashboardView } from './components/DashboardView';
import { FaceScannerView } from './components/FaceScannerView';
import { FirebaseGuideModal } from './components/FirebaseGuideModal';
import { MasterImportView } from './components/MasterImportView';
import { ScheduleView } from './components/ScheduleView';
import { TopNav } from './components/TopNav';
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
import {
  AppData,
  AttendanceRecord,
  ClassHomeroom,
  NavTab,
  SchoolConfig,
  Student,
  Teacher,
  WhatsAppLog,
} from './types';
import { loadAppData, resetAppData, saveAppData } from './utils/storage';

export default function App() {
  const [data, setData] = useState<AppData>(() => loadAppData());
  const [activeTab, setActiveTab] = useState<NavTab>('scanner');
  const [isAdmin, setIsAdmin] = useState<boolean>(false);
  const [loginModalOpen, setLoginModalOpen] = useState<boolean>(false);

  // Firebase Auth & Real-time Firestore state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState<boolean>(false);
  const [firestoreError, setFirestoreError] = useState<Error | null>(null);
  const [googleConnecting, setGoogleConnecting] = useState<boolean>(false);
  const [authIssue, setAuthIssue] = useState<FriendlyAuthIssue | null>(null);
  const [guideModalOpen, setGuideModalOpen] = useState<boolean>(false);
  const [copiedAuthDomain, setCopiedAuthDomain] = useState<boolean>(false);

  if (firestoreError) {
    throw firestoreError;
  }

  useEffect(() => {
    saveAppData(data);
  }, [data]);

  useEffect(() => {
    const unsubAuth = onAuthStateChanged(auth, (user) => {
      setFirebaseUser(user);
      setAuthReady(true);
      if (user && isBootstrapAdminEmail(user.email)) {
        setIsAdmin(true);
      }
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
      const user = await signInWithGoogle();
      if (isBootstrapAdminEmail(user.email)) {
        setIsAdmin(true);
      }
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
    setIsAdmin(false);
  };

  const handleSelectTab = (tab: NavTab) => {
    setActiveTab(tab);
    if (tab === 'admin' && !isAdmin) {
      setLoginModalOpen(true);
    }
  };

  const handleAdminLogin = (username: string, password: string): boolean => {
    if (
      username === data.config.adminCredentials.username &&
      password === data.config.adminCredentials.password
    ) {
      setIsAdmin(true);
      setLoginModalOpen(false);
      setActiveTab('admin');
      return true;
    }
    return false;
  };

  const handleAddAttendance = (record: AttendanceRecord, waLog?: WhatsAppLog) => {
    setData((prev) => ({
      ...prev,
      attendance: [record, ...prev.attendance],
      waLogs: waLog ? [waLog, ...prev.waLogs] : prev.waLogs,
    }));
    if (firebaseUser) {
      void saveAttendanceToFirestore(record, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
      if (waLog) {
        void saveWaLogToFirestore(waLog, firebaseUser).catch((err) =>
          setFirestoreError(err instanceof Error ? err : new Error(String(err)))
        );
      }
    }
  };

  const handleSaveStudentFace = (student: Student, isNew: boolean) => {
    setData((prev) => ({
      ...prev,
      students: isNew
        ? [student, ...prev.students]
        : prev.students.map((s) => (s.id === student.id ? student : s)),
    }));
    if (firebaseUser) {
      void saveStudentToFirestore(student, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleSaveTeacherFace = (teacher: Teacher, isNew: boolean) => {
    setData((prev) => ({
      ...prev,
      teachers: isNew
        ? [teacher, ...prev.teachers]
        : prev.teachers.map((t) => (t.id === teacher.id ? teacher : t)),
    }));
    if (firebaseUser) {
      void saveTeacherToFirestore(teacher, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
    }
  };

  const handleUpdateWaliKelas = (classKey: string, waliName: string) => {
    let updatedHomeroom: ClassHomeroom | undefined;
    setData((prev) => {
      const nextHomerooms = prev.homerooms.map((h) => {
        if (h.classKey === classKey) {
          updatedHomeroom = { ...h, waliKelas: waliName };
          return updatedHomeroom;
        }
        return h;
      });
      return { ...prev, homerooms: nextHomerooms };
    });
    if (firebaseUser && updatedHomeroom) {
      void saveHomeroomToFirestore(updatedHomeroom, firebaseUser).catch((err) =>
        setFirestoreError(err instanceof Error ? err : new Error(String(err)))
      );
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

  const handleUpdateConfig = (cfg: SchoolConfig) => {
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
        onOpenAdminLogin={() => setLoginModalOpen(true)}
        onLogoutAdmin={() => setIsAdmin(false)}
        schoolName={data.config.schoolName}
      />

      {/* Bar Status Koneksi Firebase Cloud (Ringkas & Bersih) */}
      <div className="max-w-[1440px] w-full mx-auto px-4 sm:px-6 pt-3 space-y-2.5">
        {firebaseUser ? (
          <div className="rounded-xl bg-emerald-50 border border-emerald-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-emerald-900">
            <div className="flex items-center gap-2 font-semibold">
              <Cloud className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>
                Firebase Firestore Terhubung ({firebaseUser.email})
              </span>
            </div>
            <button
              type="button"
              onClick={() => void handleGoogleSignOut()}
              className="text-xs font-bold text-emerald-800 hover:underline cursor-pointer"
            >
              Keluar Google
            </button>
          </div>
        ) : (
          <div className="rounded-xl bg-white border border-slate-200 px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 shadow-xs">
            <div className="flex items-center gap-2">
              <Flame className="w-4 h-4 text-amber-600 shrink-0" />
              <span>
                Mode Penyimpanan Lokal · Hubungkan akun Google untuk sinkronisasi real-time ke Firebase Firestore.
              </span>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setGuideModalOpen(true)}
                className="btn-3d-neutral px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <HelpCircle className="w-3.5 h-3.5 text-sky-600" />
                <span>Panduan Setup</span>
              </button>
              <button
                type="button"
                disabled={googleConnecting}
                onClick={() => void handleGoogleSignInFromBanner()}
                className="btn-3d-sapphire px-3 py-1.5 rounded-lg text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                <span>
                  {googleConnecting ? 'Menghubungkan...' : 'Hubungkan Google (Firebase)'}
                </span>
              </button>
            </div>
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
            onAddAttendance={handleAddAttendance}
            onSaveStudentFace={handleSaveStudentFace}
            onSaveTeacherFace={handleSaveTeacherFace}
            onToggleAdminOverride={(val) =>
              handleUpdateConfig({ ...data.config, adminOverrideSchedule: val })
            }
          />
        )}

        {activeTab === 'dashboard' && (
          <DashboardView
            data={data}
            isAdmin={isAdmin}
            onUpdateWaliKelas={handleUpdateWaliKelas}
            onAddAttendance={handleAddAttendance}
          />
        )}

        {activeTab === 'schedule' && (
          <ScheduleView
            data={data}
            isAdmin={isAdmin}
            onUpdateConfig={handleUpdateConfig}
            onUpdateTeacher={(teacher: Teacher) => {
              setData((prev) => ({
                ...prev,
                teachers: prev.teachers.map((t) => (t.id === teacher.id ? teacher : t)),
              }));
              if (firebaseUser) {
                void saveTeacherToFirestore(teacher, firebaseUser).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onRequireAdmin={() => setLoginModalOpen(true)}
          />
        )}

        {activeTab === 'master' && (
          <MasterImportView
            data={data}
            isAdmin={isAdmin}
            onAddStudent={(s) => {
              setData((prev) => ({ ...prev, students: [s, ...prev.students] }));
              if (firebaseUser) {
                void saveStudentToFirestore(s, firebaseUser).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onDeleteStudent={(id) => {
              setData((prev) => ({
                ...prev,
                students: prev.students.filter((s) => s.id !== id),
              }));
              if (firebaseUser) {
                void deleteStudentFromFirestore(id).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onBulkImportStudents={(list) => {
              setData((prev) => ({ ...prev, students: [...list, ...prev.students] }));
              if (firebaseUser) {
                list.forEach((s) => {
                  void saveStudentToFirestore(s, firebaseUser).catch((err) =>
                    setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                  );
                });
              }
            }}
            onAddTeacher={(t) => {
              setData((prev) => ({ ...prev, teachers: [t, ...prev.teachers] }));
              if (firebaseUser) {
                void saveTeacherToFirestore(t, firebaseUser).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onDeleteTeacher={(id) => {
              setData((prev) => ({
                ...prev,
                teachers: prev.teachers.filter((t) => t.id !== id),
              }));
              if (firebaseUser) {
                void deleteTeacherFromFirestore(id).catch((err) =>
                  setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                );
              }
            }}
            onBulkImportTeachers={(list) => {
              setData((prev) => ({ ...prev, teachers: [...list, ...prev.teachers] }));
              if (firebaseUser) {
                list.forEach((t) => {
                  void saveTeacherToFirestore(t, firebaseUser).catch((err) =>
                    setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                  );
                });
              }
            }}
            onMarkWaSent={handleMarkWaSent}
            onRequireAdmin={() => setLoginModalOpen(true)}
          />
        )}

        {activeTab === 'admin' && (
          <AdminPanelView
            data={data}
            isAdmin={isAdmin}
            firebaseUser={firebaseUser}
            onGoogleSignIn={handleGoogleSignIn}
            onGoogleSignOut={handleGoogleSignOut}
            onPushLocalToFirebase={async () => {
              if (!firebaseUser) {
                throw new Error('Silakan login akun Google terlebih dahulu.');
              }
              return syncAllLocalToFirestore(data, firebaseUser);
            }}
            onRequireAdmin={() => setLoginModalOpen(true)}
            onUpdateConfig={handleUpdateConfig}
            onUpdateHomerooms={(homerooms: ClassHomeroom[]) => {
              setData((prev) => ({ ...prev, homerooms }));
              if (firebaseUser) {
                homerooms.forEach((hr) => {
                  void saveHomeroomToFirestore(hr, firebaseUser).catch((err) =>
                    setFirestoreError(err instanceof Error ? err : new Error(String(err)))
                  );
                });
              }
            }}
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
        onClose={() => setLoginModalOpen(false)}
        onLogin={handleAdminLogin}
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
