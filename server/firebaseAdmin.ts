import fs from 'node:fs';
import path from 'node:path';

interface FirebasePublicConfig {
  projectId?: string;
  storageBucket?: string;
  firestoreDatabaseId?: string;
}

let cachedFileConfig: FirebasePublicConfig | null | undefined;

function readFirebaseFileConfig(): FirebasePublicConfig | null {
  if (cachedFileConfig !== undefined) return cachedFileConfig;
  try {
    const cfgPath = path.resolve(process.cwd(), 'firebase-applet-config.json');
    if (!fs.existsSync(cfgPath)) {
      cachedFileConfig = null;
      return null;
    }
    cachedFileConfig = JSON.parse(fs.readFileSync(cfgPath, 'utf8')) as FirebasePublicConfig;
    return cachedFileConfig;
  } catch {
    cachedFileConfig = null;
    return null;
  }
}

function usableValue(value: string | undefined): string | null {
  const trimmed = value?.trim() || '';
  if (!trimmed || trimmed === 'remixed-project-id' || trimmed === 'MY_FIREBASE_PROJECT_ID') {
    return null;
  }
  return trimmed;
}

export function getFirebaseProjectId(): string | null {
  return (
    usableValue(process.env.FIREBASE_PROJECT_ID) ||
    usableValue(process.env.VITE_FIREBASE_PROJECT_ID) ||
    usableValue(readFirebaseFileConfig()?.projectId)
  );
}

export function getFirestoreDatabaseId(): string {
  return (
    usableValue(process.env.FIREBASE_FIRESTORE_DATABASE_ID) ||
    usableValue(process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) ||
    usableValue(readFirebaseFileConfig()?.firestoreDatabaseId) ||
    '(default)'
  );
}

/**
 * Non-secret description of the Firebase target the server is configured to call.
 * Included in configuration errors so a project/database mismatch is visible
 * immediately instead of requiring env-var archaeology.
 */
export function getFirebaseTargetDiagnostics(): string {
  const projectId = getFirebaseProjectId() ?? '(unset)';
  let credentialProject: string | null = null;
  let credentialSubject: string | null = null;
  try {
    const serviceAccount = loadFirebaseServiceAccount();
    if (serviceAccount) {
      if (typeof serviceAccount.project_id === 'string') {
        credentialProject = serviceAccount.project_id;
      }
      if (typeof serviceAccount.client_email === 'string') {
        credentialSubject = serviceAccount.client_email.split('@').pop() ?? null;
      }
    }
  } catch {
    credentialSubject = 'malformed';
  }
  return (
    `project="${projectId}", database="${getFirestoreDatabaseId()}"` +
    (credentialProject && credentialProject !== projectId
      ? `, service-account-project="${credentialProject}"`
      : '') +
    (credentialSubject ? `, service-account="${credentialSubject}"` : ', service-account=unset')
  );
}

export function loadFirebaseServiceAccount(): Record<string, unknown> | null {
  const rawJson =
    usableValue(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) ||
    usableValue(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  if (rawJson) {
    const normalized = rawJson.replace(/^'|'$/g, '');
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(normalized) as Record<string, unknown>;
    } catch (err) {
      throw new Error(
        `FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON (${
          err instanceof Error ? err.message : 'parse error'
        }). Paste the raw service-account JSON as one line without surrounding double quotes.`
      );
    }
    if (typeof parsed.private_key === 'string') {
      parsed.private_key = parsed.private_key.replace(/\\n/g, '\n');
    }
    return parsed;
  }

  const clientEmail = usableValue(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = usableValue(process.env.FIREBASE_PRIVATE_KEY);
  if (clientEmail && privateKey) {
    const serviceAccount: Record<string, unknown> = {
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, '\n'),
    };
    const projectId = getFirebaseProjectId();
    if (projectId) serviceAccount.project_id = projectId;
    return serviceAccount;
  }
  return null;
}

/** True when the server has credentials that can access Firestore/Storage (not just verify ID tokens). */
export function hasFirebaseAdminDataCredentials(): boolean {
  try {
    if (loadFirebaseServiceAccount()) return true;
  } catch {
    // Malformed JSON is surfaced when admin initialization is attempted.
    return true;
  }
  return Boolean(usableValue(process.env.GOOGLE_APPLICATION_CREDENTIALS));
}

/**
 * Returns a shared Firebase Admin app. If service-account credentials are present they are used;
 * otherwise Firebase falls back to Application Default Credentials (or projectId-only mode for
 * ID-token verification, matching the previous behaviour).
 */
export async function getFirebaseAdminApp() {
  const { getApp, getApps, initializeApp, cert } = await import('firebase-admin/app');
  if (getApps().length) return getApp();

  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error('Firebase project configuration is missing or incomplete.');
  }

  const options: Record<string, unknown> = { projectId };

  const serviceAccount = loadFirebaseServiceAccount();
  if (serviceAccount) {
    options.credential = cert(serviceAccount as Parameters<typeof cert>[0]);
  }

  return initializeApp(options);
}

export async function getAdminFirestore() {
  const app = await getFirebaseAdminApp();
  const { getFirestore } = await import('firebase-admin/firestore');
  const databaseId = getFirestoreDatabaseId();
  return databaseId && databaseId !== '(default)'
    ? getFirestore(app, databaseId)
    : getFirestore(app);
}
