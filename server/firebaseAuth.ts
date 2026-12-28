import { getFirebaseAdminApp } from './firebaseAdmin.ts';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  name?: string;
  signInProvider?: string;
}

/**
 * Verifies a Firebase client ID token without requiring IAM permissions
 * (compatible with Google-hosted Starter Tier projects per admin-sdk guidelines).
 * Does NOT call checkRevoked=true, getUser(), or Firestore Admin APIs.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const app = await getFirebaseAdminApp();
  const { getAuth } = await import('firebase-admin/auth');
  const decoded = await getAuth(app).verifyIdToken(idToken);
  return {
    uid: decoded.uid,
    email: decoded.email,
    emailVerified: Boolean(decoded.email_verified),
    phoneNumber: decoded.phone_number,
    name: typeof decoded.name === 'string' ? decoded.name : undefined,
    signInProvider: decoded.firebase?.sign_in_provider,
  };
}
