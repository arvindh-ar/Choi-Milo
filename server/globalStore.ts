import type { StoreSchema } from '../shared/types.ts';
import { getAdminFirestore, hasFirebaseAdminDataCredentials } from './firebaseAdmin.ts';
import { backfillLegacyStoreFields, createDemoSeedSnapshot } from './store.ts';
import { jsonSafe, wrapFirebaseBackendError } from './demoSessions.ts';

const GLOBAL_STORE_COLLECTION = 'choiGlobalStore';
const GLOBAL_STORE_DOC_ID = 'main';

export interface GlobalStoreBackendDeps {
  getDb?: () => Promise<any>;
  seed?: () => StoreSchema;
}

export function isServerlessRuntime(): boolean {
  return Boolean(
    process.env.VERCEL ||
      process.env.VERCEL_ENV ||
      process.env.AWS_LAMBDA_FUNCTION_NAME ||
      process.env.LAMBDA_TASK_ROOT
  );
}

/**
 * Real-member accounts need shared state on serverless (each instance has an
 * ephemeral /tmp). When Firebase Admin credentials are present, member data is
 * persisted in Firestore instead of the per-instance JSON file.
 */
export function isGlobalStoreFirestoreActive(): boolean {
  const mode = (process.env.GLOBAL_STORE_BACKEND || '').trim().toLowerCase();
  if (mode === 'memory' || mode === 'json') return false;
  if (mode === 'firestore') return true;
  return isServerlessRuntime() && hasFirebaseAdminDataCredentials();
}

export function createGlobalStoreBackend(deps?: GlobalStoreBackendDeps) {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const seed = deps?.seed ?? createDemoSeedSnapshot;

  const docRef = async () => {
    const db = await getDb();
    return db.collection(GLOBAL_STORE_COLLECTION).doc(GLOBAL_STORE_DOC_ID);
  };

  const toDoc = (store: StoreSchema) => ({
    state: jsonSafe(store),
    schemaVersion: 1,
    updatedAt: new Date(),
  });

  return {
    async load(): Promise<StoreSchema | null> {
      try {
        const ref = await docRef();
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data() as { state?: StoreSchema } | undefined;
        if (!data?.state || typeof data.state !== 'object') return null;
        return backfillLegacyStoreFields(data.state as StoreSchema);
      } catch (err) {
        throw wrapFirebaseBackendError('load the member store', err);
      }
    },
    /** Seed-once semantics: races between cold instances resolve to a single doc. */
    async createIfMissing(store: StoreSchema): Promise<void> {
      try {
        const ref = await docRef();
        await ref.create(toDoc(store));
      } catch (err) {
        const code = (err as { code?: unknown })?.code;
        if (code !== 'already-exists' && code !== 6) {
          throw wrapFirebaseBackendError('create the member store', err);
        }
      }
    },
    async save(store: StoreSchema): Promise<void> {
      try {
        const ref = await docRef();
        await ref.set(toDoc(store));
      } catch (err) {
        throw wrapFirebaseBackendError('save the member store', err);
      }
    },
  };
}

const defaultBackend = createGlobalStoreBackend();

export async function loadGlobalStore(): Promise<StoreSchema> {
  const existing = await defaultBackend.load();
  if (existing) return existing;
  const seeded = createDemoSeedSnapshot();
  await defaultBackend.createIfMissing(seeded);
  return seeded;
}

export async function saveGlobalStore(store: StoreSchema): Promise<void> {
  await defaultBackend.save(store);
}
