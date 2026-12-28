import fs from 'node:fs';
import path from 'node:path';

export interface VerifiedFirebaseToken {
  uid: string;
  email?: string;
  emailVerified: boolean;
  phoneNumber?: string;
  name?: string;
  signInProvider?: string;
}

function getProjectId(): string | null {
  const envProjectId =
    process.env.FIREBASE_PROJECT_ID || process.env.VITE_FIREBASE_PROJECT_ID || '';
  if (envProjectId && envProjectId !== 'remixed-project-id') {
    return envProjectId;
  }
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) return null;
    const raw = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as { projectId?: string };
    if (!raw.projectId || raw.projectId === 'remixed-project-id') return null;
    return raw.projectId;
  } catch {
    return null;
  }
}

async function ensureAdminApp() {
  const { getApp, getApps, initializeApp } = await import('firebase-admin/app');
  const projectId = getProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing or incomplete.');
  }
  return getApps().length ? getApp() : initializeApp({ projectId });
}

/**
 * Verifies a Firebase client ID token without requiring IAM permissions
 * (compatible with Google-hosted Starter Tier projects per admin-sdk guidelines).
 * Does NOT call checkRevoked=true, getUser(), or Firestore Admin APIs.
 */
export async function verifyFirebaseIdToken(idToken: string): Promise<VerifiedFirebaseToken> {
  const app = await ensureAdminApp();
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
