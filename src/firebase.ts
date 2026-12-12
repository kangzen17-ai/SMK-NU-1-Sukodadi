import { FirebaseError, initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signOut,
  User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

export const BOOTSTRAP_ADMIN_EMAIL = 'kangzen17@gmail.com';
export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId || '(default)';

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, FIRESTORE_DATABASE_ID);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function getFirebaseConsoleLinks() {
  const base = `https://console.firebase.google.com/project/${FIREBASE_PROJECT_ID}`;
  return {
    authProviders: `${base}/authentication/providers`,
    authDomains: `${base}/authentication/settings`,
    firestoreRules: `${base}/firestore/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/rules`,
    firestoreData: `${base}/firestore/databases/${encodeURIComponent(FIRESTORE_DATABASE_ID)}/data`,
  };
}

export interface FriendlyAuthIssue {
  code: string;
  title: string;
  message: string;
  actionHint?: string;
  domainToAuthorize?: string;
}

export function explainFirebaseAuthError(err: unknown): FriendlyAuthIssue {
  const code =
    err instanceof FirebaseError
      ? err.code
      : typeof err === 'object' && err !== null && 'code' in err
        ? String((err as { code?: unknown }).code)
        : '';
  const hostname = typeof window !== 'undefined' ? window.location.hostname : '';

  if (code === 'auth/unauthorized-domain') {
    return {
      code,
      title: 'Domain Belum Diizinkan di Firebase Authentication',
      message: `Domain aplikasi (${hostname || 'domain ini'}) belum terdaftar pada Authorized domains di proyek Firebase "${FIREBASE_PROJECT_ID}".`,
      actionHint:
        'Buka Firebase Console → Authentication → Settings → Authorized domains, lalu tambahkan domain di atas.',
      domainToAuthorize: hostname,
    };
  }

  if (code === 'auth/operation-not-allowed') {
    return {
      code,
      title: 'Login Google Belum Diaktifkan di Firebase',
      message: `Provider "Google" belum diaktifkan pada proyek Firebase "${FIREBASE_PROJECT_ID}".`,
      actionHint:
        'Buka Firebase Console → Authentication → Sign-in method → Aktifkan Google dan isi email dukungan proyek.',
    };
  }

  if (code === 'auth/popup-blocked') {
    return {
      code,
      title: 'Pop-up Login Google Diblokir Browser',
      message:
        'Browser memblokir jendela pop-up login Google. Izinkan pop-up untuk situs ini atau buka aplikasi di tab baru.',
      actionHint:
        'Klik ikon pop-up terblokir di bilah alamat browser, pilih "Selalu izinkan pop-up", lalu coba klik lagi.',
    };
  }

  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return {
      code,
      title: 'Login Google Dibatalkan',
      message: 'Jendela login Google ditutup sebelum proses masuk selesai.',
      actionHint: 'Klik kembali tombol "Hubungkan Google (Firebase)" dan pilih akun Google Anda.',
    };
  }

  if (code === 'auth/invalid-api-key' || code === 'auth/configuration-not-found') {
    return {
      code,
      title: 'Konfigurasi Firebase Auth Tidak Sesuai',
      message: `API Key atau layanan Authentication pada proyek "${FIREBASE_PROJECT_ID}" belum aktif.`,
      actionHint:
        'Pastikan Authentication sudah diaktifkan ("Get Started") di Firebase Console dan nilai firebase-applet-config.json sudah benar.',
    };
  }

  return {
    code: code || 'unknown',
    title: 'Gagal Menghubungkan Google Firebase',
    message: err instanceof Error ? err.message : 'Terjadi kendala saat menghubungkan akun Google.',
    actionHint:
      'Periksa koneksi internet, aktifkan Google Sign-in di Authentication, dan pastikan domain aplikasi ada di Authorized domains.',
    domainToAuthorize: hostname,
  };
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<boolean> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
    return true;
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
      return false;
    }
    return true;
  }
}

void testConnection();

export function isBootstrapAdminEmail(email?: string | null): boolean {
  return Boolean(email && email.toLowerCase() === BOOTSTRAP_ADMIN_EMAIL.toLowerCase());
}

export async function signInWithGoogle(): Promise<User> {
  const result = await signInWithPopup(auth, googleProvider);
  return result.user;
}

export async function signOutFirebase(): Promise<void> {
  await signOut(auth);
}
