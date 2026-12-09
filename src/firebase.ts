import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  User,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/spreadsheets',
] as const;

const resolvedFirebaseConfig = {
  ...firebaseConfig,
  apiKey: (import.meta.env.VITE_FIREBASE_API_KEY as string | undefined)?.trim() || firebaseConfig.apiKey,
  authDomain:
    (import.meta.env.VITE_FIREBASE_AUTH_DOMAIN as string | undefined)?.trim() ||
    firebaseConfig.authDomain,
  projectId:
    (import.meta.env.VITE_FIREBASE_PROJECT_ID as string | undefined)?.trim() ||
    firebaseConfig.projectId,
  storageBucket:
    (import.meta.env.VITE_FIREBASE_STORAGE_BUCKET as string | undefined)?.trim() ||
    firebaseConfig.storageBucket,
  messagingSenderId:
    (import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID as string | undefined)?.trim() ||
    firebaseConfig.messagingSenderId,
  appId: (import.meta.env.VITE_FIREBASE_APP_ID as string | undefined)?.trim() || firebaseConfig.appId,
};

export function getActiveFirebaseProjectInfo() {
  return {
    projectId: resolvedFirebaseConfig.projectId,
    authDomain: resolvedFirebaseConfig.authDomain,
    currentHostname:
      typeof window !== 'undefined' ? window.location.hostname : '',
  };
}

const app = initializeApp(resolvedFirebaseConfig);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
WORKSPACE_SCOPES.forEach((scope) => {
  googleProvider.addScope(scope);
});
googleProvider.setCustomParameters({
  include_granted_scopes: 'true',
  prompt: 'select_account',
});

// Strict in-memory cache for Firebase ID token & Workspace OAuth token (never localStorage / sessionStorage)
let isSigningIn = false;
let cachedAccessToken: string | null = null;
let cachedIdToken: string | null = null;

export const initAuth = (
  onAuthChange: (user: User | null, accessToken: string | null) => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      try {
        cachedIdToken = await user.getIdToken();
      } catch {
        cachedIdToken = null;
      }
      if (cachedAccessToken) {
        onAuthChange(user, cachedAccessToken);
      } else if (!isSigningIn) {
        cachedAccessToken = null;
        onAuthChange(user, null);
      }
    } else {
      cachedAccessToken = null;
      cachedIdToken = null;
      onAuthChange(null, null);
    }
  });
};

export const googleSignIn = async (): Promise<{
  user: User;
  accessToken: string | null;
  idToken: string | null;
}> => {
  try {
    isSigningIn = true;
    const result = await signInWithPopup(auth, googleProvider);
    const credential = GoogleAuthProvider.credentialFromResult(result);
    const token = credential?.accessToken ?? null;
    cachedAccessToken = token;
    const idToken = await result.user.getIdToken();
    cachedIdToken = idToken;
    return { user: result.user, accessToken: token, idToken };
  } catch (err: unknown) {
    const code = (err as { code?: string })?.code || '';
    const host =
      typeof window !== 'undefined' ? window.location.hostname : '(domain saat ini)';
    if (code === 'auth/unauthorized-domain') {
      throw new Error(
        `Domain "${host}" belum diizinkan pada Firebase Authentication (Project: ${resolvedFirebaseConfig.projectId}). Buka Firebase Console -> Authentication -> Settings -> Authorized domains lalu tambahkan "${host}", atau aktifkan integrasi Google Drive pada proyek applet ini.`
      );
    }
    if (code === 'auth/popup-blocked') {
      throw new Error(
        'Popup login Google diblokir oleh browser. Izinkan popup untuk situs ini lalu coba lagi.'
      );
    }
    if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
      throw new Error('Login Google Drive dibatalkan sebelum selesai.');
    }
    throw err;
  } finally {
    isSigningIn = false;
  }
};

export const getAccessToken = (): string | null => cachedAccessToken;
export const getFirebaseIdToken = (): string | null => cachedIdToken;

export const refreshFirebaseIdToken = async (): Promise<string | null> => {
  if (!auth.currentUser) {
    cachedIdToken = null;
    return null;
  }
  try {
    cachedIdToken = await auth.currentUser.getIdToken();
    return cachedIdToken;
  } catch {
    return cachedIdToken;
  }
};

export const clearAccessToken = (): void => {
  cachedAccessToken = null;
};

export const logout = async (): Promise<void> => {
  cachedAccessToken = null;
  cachedIdToken = null;
  await auth.signOut();
};
