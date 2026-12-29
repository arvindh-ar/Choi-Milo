import { getFirebaseAdminApp, getFirebaseProjectId } from './firebaseAdmin.ts';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  name?: string;
  signInProvider?: string;
}

/** Decodes a JWT payload WITHOUT verification — only to diagnose project mismatches. */
function decodeUnverifiedJwtPayload(idToken: string): { aud?: unknown; iss?: unknown } | null {
  try {
    const segment = idToken.split('.')[1];
    if (!segment) return null;
    return JSON.parse(Buffer.from(segment, 'base64').toString('utf8')) as {
      aud?: unknown;
      iss?: unknown;
    };
  } catch {
    return null;
  }
}

/**
 * Verifies a Firebase client ID token without requiring IAM permissions
 * (compatible with Google-hosted Starter Tier projects per admin-sdk guidelines).
 * Does NOT call checkRevoked=true, getUser(), or Firestore Admin APIs.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const app = await getFirebaseAdminApp();
  const { getAuth } = await import('firebase-admin/auth');
  try {
    const decoded = await getAuth(app).verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: decoded.phone_number,
      name: typeof decoded.name === 'string' ? decoded.name : undefined,
      signInProvider: decoded.firebase?.sign_in_provider,
    };
  } catch (err) {
    // The most common cause after a project migration: the client signs in to
    // one Firebase project while the server verifies against another. Surface
    // that mismatch explicitly instead of a generic failure.
    const expectedProject = getFirebaseProjectId() ?? '(unset)';
    const claims = decodeUnverifiedJwtPayload(idToken);
    const tokenProject = typeof claims?.aud === 'string' ? claims.aud : '(unreadable)';
    if (tokenProject !== expectedProject) {
      throw new Error(
        `Firebase project mismatch: your sign-in token belongs to project "${tokenProject}", but the server verifies against "${expectedProject}". Align VITE_FIREBASE_PROJECT_ID (client) with the server project and redeploy.`
      );
    }
    throw err;
  }
}
