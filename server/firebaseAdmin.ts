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

export function getFirebaseStorageBucketName(): string | null {
  return (
    usableValue(process.env.FIREBASE_STORAGE_BUCKET) ||
    usableValue(process.env.VITE_FIREBASE_STORAGE_BUCKET) ||
    usableValue(readFirebaseFileConfig()?.storageBucket)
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
  const bucket = getFirebaseStorageBucketName();
  if (bucket) options.storageBucket = bucket;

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

export async function getAdminStorageBucket() {
  const app = await getFirebaseAdminApp();
  const bucketName = getFirebaseStorageBucketName();
  if (!bucketName) {
    throw new Error(
      'Firebase Storage bucket is not configured. Set FIREBASE_STORAGE_BUCKET (or VITE_FIREBASE_STORAGE_BUCKET) on the server.'
    );
  }
  const { getStorage } = await import('firebase-admin/storage');
  return getStorage(app).bucket(bucketName);
}
