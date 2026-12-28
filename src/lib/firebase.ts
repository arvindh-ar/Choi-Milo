import { initializeApp, getApp, getApps } from 'firebase/app';
import {
  GoogleAuthProvider,
  PhoneAuthProvider,
  RecaptchaVerifier,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  getAuth,
  linkWithPhoneNumber,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type ConfirmationResult,
  type User as FirebaseUser,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
declare const __FB_FALLBACK_CONFIG__: {
  projectId: string;
  appId: string;
  apiKey: string;
  authDomain: string;
  firestoreDatabaseId: string;
  storageBucket: string;
  messagingSenderId: string;
};

const fallbackConfig =
  typeof __FB_FALLBACK_CONFIG__ !== 'undefined'
    ? __FB_FALLBACK_CONFIG__
    : {
        projectId: '',
        appId: '',
        apiKey: '',
        authDomain: '',
        firestoreDatabaseId: '(default)',
        storageBucket: '',
        messagingSenderId: '',
      };

const firebaseConfig = {
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || fallbackConfig.projectId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || fallbackConfig.appId,
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || fallbackConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || fallbackConfig.authDomain,
  firestoreDatabaseId:
    import.meta.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID ||
    fallbackConfig.firestoreDatabaseId ||
    '(default)',
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || fallbackConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || fallbackConfig.messagingSenderId,
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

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

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

export async function syncUserAuthRecord(fbUser: FirebaseUser, displayNameOverride?: string): Promise<void> {
  if (!fbUser.uid) return;
  const isVerified = fbUser.emailVerified || Boolean(fbUser.phoneNumber);
  if (!isVerified) return;

  const userPath = `users/${fbUser.uid}`;
  const ref = doc(db, 'users', fbUser.uid);
  const safeDisplayName = (displayNameOverride || fbUser.displayName || fbUser.email?.split('@')[0] || 'Member')
    .trim()
    .slice(0, 60) || 'Member';
  const authProviders = fbUser.providerData
    .map((p) => p.providerId)
    .filter((id): id is string => typeof id === 'string' && id.length > 0)
    .slice(0, 6);

  const optionalEmail = fbUser.email ? fbUser.email.trim().slice(0, 254) : undefined;
  const optionalPhone = fbUser.phoneNumber ? fbUser.phoneNumber.trim().slice(0, 24) : undefined;

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      const createPayload: Record<string, unknown> = {
        uid: fbUser.uid,
        displayName: safeDisplayName,
        emailVerified: Boolean(fbUser.emailVerified),
        phoneVerified: Boolean(fbUser.phoneNumber),
        role: 'user',
        authProviders,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      if (optionalEmail) createPayload.email = optionalEmail;
      if (optionalPhone) createPayload.phoneNumber = optionalPhone;
      await setDoc(ref, createPayload);
    } else {
      const updatePayload: Record<string, unknown> = {
        displayName: safeDisplayName,
        emailVerified: Boolean(fbUser.emailVerified),
        phoneVerified: Boolean(fbUser.phoneNumber),
        authProviders,
        updatedAt: serverTimestamp(),
      };
      if (optionalEmail) updatePayload.email = optionalEmail;
      if (optionalPhone) updatePayload.phoneNumber = optionalPhone;
      await updateDoc(ref, updatePayload);
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, userPath);
  }
}

export function createRecaptchaVerifier(containerId: string): RecaptchaVerifier {
  return new RecaptchaVerifier(auth, containerId, {
    size: 'invisible',
  });
}

export function formatFirebaseAuthError(error: unknown): string {
  const code =
    typeof error === 'object' && error && 'code' in error
      ? String((error as { code?: unknown }).code || '')
      : '';

  switch (code) {
    case 'auth/invalid-credential':
    case 'auth/wrong-password':
    case 'auth/user-not-found':
      return 'Email or password did not match an account. You can also sign in with an OTP code or reset your password.';
    case 'auth/email-already-in-use':
      return 'An account already exists with this email. Please sign in or use Forgot Password.';
    case 'auth/weak-password':
      return 'Please choose a stronger password with at least 6 characters (8+ recommended).';
    case 'auth/invalid-email':
      return 'Please enter a valid email address.';
    case 'auth/invalid-phone-number':
      return 'Please enter your phone number with country code, for example +919876543210.';
    case 'auth/invalid-verification-code':
      return 'That 6-digit OTP code is incorrect. Please check and try again.';
    case 'auth/code-expired':
      return 'That OTP code expired. Please request a fresh code.';
    case 'auth/too-many-requests':
      return 'Too many attempts right now. Please wait a moment before trying again.';
    case 'auth/popup-closed-by-user':
      return 'Google sign-in popup was closed before finishing.';
    case 'auth/popup-blocked':
      return 'Your browser blocked the Google sign-in popup. Please allow popups and try again.';
    case 'auth/operation-not-allowed':
      return 'This sign-in method is not enabled in Firebase Console yet. Enable Google Sign-In under Authentication → Sign-in method, or use Email & Password / Gmail OTP.';
    case 'auth/unauthorized-domain':
      return 'This domain is not yet authorized for Google Sign-In in Firebase Console (Authentication → Settings → Authorized domains). Use Email & Password, Gmail OTP, or Demo Mode.';
    case 'auth/cancelled-popup-request':
      return 'Another sign-in popup was already open. Please try again once.';
    case 'auth/network-request-failed':
      return 'Network request failed while contacting Google/Firebase. Check your connection or ad-blocker and try again.';
    case 'auth/internal-error':
      return 'Google Sign-In hit an internal Firebase configuration error. Verify Authorized Domains and Google provider setup in Firebase Console, or sign in with Email & Password / Gmail OTP.';
    case 'auth/invalid-api-key':
      return 'Firebase API key configuration is invalid. Please check your environment variables.';
    case 'auth/credential-already-in-use':
    case 'auth/account-exists-with-different-credential':
      return 'This email is already linked to another sign-in method. Please sign in with that method first.';
    case 'auth/captcha-check-failed':
      return 'Security verification failed. Make sure this domain is listed under Authorized domains in Firebase Console.';
    case 'auth/expired-action-code':
    case 'auth/invalid-action-code':
      return 'This password reset link has expired or was already used. Please request a new reset email.';
    case 'auth/requires-recent-login':
      return 'For your security, please sign in again before updating this credential.';
    default: {
      const cleaned = error instanceof Error
        ? error.message.replace(/^Firebase:\s*/i, '').replace(/\(auth\/[^)]+\)\.?/g, '').trim()
        : '';
      if (cleaned && cleaned.toLowerCase() !== 'error') {
        return cleaned;
      }
      if (code) {
        return `Sign-in failed (${code}). Check Firebase Console → Authentication → Authorized domains, or use Email & Password / Demo Mode.`;
      }
      return 'Authentication failed. Please try again.';
    }
  }
}

export {
  PhoneAuthProvider,
  confirmPasswordReset,
  createUserWithEmailAndPassword,
  linkWithPhoneNumber,
  sendEmailVerification,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signInWithPhoneNumber,
  signInWithPopup,
  signOut,
  updateProfile,
  verifyPasswordResetCode,
  type ConfirmationResult,
  type FirebaseUser,
};
