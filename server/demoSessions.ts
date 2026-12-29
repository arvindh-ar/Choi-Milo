import crypto from 'node:crypto';
import path from 'node:path';
import type { StoreSchema } from '../shared/types.ts';
import { DomainError } from './domain.ts';
import {
  getAdminFirestore,
  getFirebaseTargetDiagnostics,
  hasFirebaseAdminDataCredentials,
} from './firebaseAdmin.ts';
import { createDemoSeedSnapshot } from './store.ts';

export const DEMO_SESSION_TOKEN_PREFIX = 'ds_';
export const DEFAULT_DEMO_SESSION_TTL_MS = 24 * 60 * 60 * 1000;
const DEMO_TOKEN_PATTERN = /^ds_[A-Za-z0-9_-]{32,64}$/;
const DEMO_SESSION_COLLECTION = 'demoSessions';
const DEMO_MEDIA_COLLECTION = 'demoMedia';

export interface DemoSessionRecord {
  sessionId: string;
  activePersonaId: string;
  state: StoreSchema;
  version: number;
  createdAt: number;
  updatedAt: number;
  expiresAt: number;
}

export interface DemoSessionBackend {
  create(record: DemoSessionRecord): Promise<void>;
  get(sessionId: string): Promise<DemoSessionRecord | null>;
  update(record: DemoSessionRecord, expectedVersion: number): Promise<void>;
  delete(sessionId: string): Promise<void>;
}

export interface DemoMediaAsset {
  buffer: Buffer;
  contentType: string;
}

export interface DemoMediaBackend {
  put(sessionId: string, fileName: string, buffer: Buffer, contentType: string): Promise<void>;
  get(sessionId: string, fileName: string): Promise<DemoMediaAsset | null>;
  delete(sessionId: string, fileName: string): Promise<void>;
  deleteAll(sessionId: string): Promise<void>;
}

export class DemoSessionConflictError extends Error {
  constructor(message = 'The demo session was updated in another tab. Please refresh and try again.') {
    super(message);
    this.name = 'DemoSessionConflictError';
  }
}

export class DemoSessionExpiredError extends Error {
  constructor(message = 'Your demo session expired. Choose a demo persona to start a fresh session.') {
    super(message);
    this.name = 'DemoSessionExpiredError';
  }
}

export class DemoSessionNotFoundError extends Error {
  constructor(message = 'Demo persona not found.') {
    super(message);
    this.name = 'DemoSessionNotFoundError';
  }
}

export class DemoSessionConfigurationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'DemoSessionConfigurationError';
  }
}

/**
 * Translate raw Firebase/Firestore/Storage failures into actionable configuration
 * errors so demo login shows "what to fix" instead of a generic 500.
 */
export function wrapFirebaseBackendError(operation: string, err: unknown): unknown {
  if (
    err instanceof DomainError ||
    err instanceof DemoSessionConflictError ||
    err instanceof DemoSessionExpiredError ||
    err instanceof DemoSessionNotFoundError ||
    err instanceof DemoSessionConfigurationError
  ) {
    return err;
  }
  const candidate = err as { code?: unknown; error?: { code?: unknown } };
  const codeKey =
    typeof candidate?.code === 'string'
      ? candidate.code
      : typeof candidate?.code === 'number'
        ? candidate.code
        : typeof candidate?.error?.code === 'number'
          ? candidate.error.code
          : '';
  // Surface the raw failure (code + message) in server logs — mapped errors are
  // returned to the client but never logged by handleError.
  console.error(
    `[firebase backend] failed to ${operation} (code=${codeKey || 'unknown'}):`,
    err instanceof Error ? err.message : err
  );
  switch (codeKey) {
    case 'permission-denied':
    case 7:
      return new DemoSessionConfigurationError(
        `Firebase denied access while trying to ${operation} (permission-denied). Grant the service account the "Cloud Datastore User" role and make sure the Cloud Firestore API is enabled in Google Cloud IAM.`
      );
    case 'not-found':
    case 5:
      return new DemoSessionConfigurationError(
        `Firestore could not ${operation}: the database was not found. The server is calling ${getFirebaseTargetDiagnostics()}. Make sure that exact project has a Native-mode Firestore database in the Firebase console, and clear FIREBASE_FIRESTORE_DATABASE_ID / VITE_FIREBASE_FIRESTORE_DATABASE_ID unless you deliberately created a named database.`
      );
    case 'failed-precondition':
    case 9:
      return new DemoSessionConfigurationError(
        `Firestore was not ready to ${operation} (failed-precondition). Make sure a Native-mode Firestore database is created and fully provisioned.`
      );
    case 'unauthenticated':
    case 'invalid-credential':
    case 'unauthenticated-error':
    case 16:
      return new DemoSessionConfigurationError(
        `Firebase rejected the Admin credentials while trying to ${operation}. Re-check FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) — it may be malformed or from another project.`
      );
    case 'already-exists':
    case 6:
      return new DemoSessionConfigurationError(
        `Firestore reported a duplicate document while trying to ${operation}. Retry the demo login; if it persists, the session token collided and should be regenerated.`
      );
    default: {
      const message = err instanceof Error ? err.message : String(err);
      return new DemoSessionConfigurationError(
        `Demo session storage failed to ${operation}: ${message}`
      );
    }
  }
}

export function isDemoSessionToken(token: string | null | undefined): token is string {
  return typeof token === 'string' && DEMO_TOKEN_PATTERN.test(token);
}

export function generateDemoSessionToken(): string {
  return `${DEMO_SESSION_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
}

export function contentTypeForFileName(fileName: string): string {
  switch (path.extname(fileName).toLowerCase()) {
    case '.wav':
      return 'audio/wav';
    case '.webm':
      return 'audio/webm';
    case '.ogg':
      return 'audio/ogg';
    case '.m4a':
      return 'audio/mp4';
    case '.mp3':
      return 'audio/mpeg';
    case '.svg':
      return 'image/svg+xml';
    case '.png':
      return 'image/png';
    case '.webp':
      return 'image/webp';
    case '.jpg':
    case '.jpeg':
      return 'image/jpeg';
    default:
      return 'application/octet-stream';
  }
}

function toMillis(value: unknown): number {
  if (typeof value === 'number') return value;
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === 'object') {
    const maybe = value as { toMillis?: () => number; seconds?: number };
    if (typeof maybe.toMillis === 'function') return maybe.toMillis();
    if (typeof maybe.seconds === 'number') return maybe.seconds * 1000;
  }
  if (typeof value === 'string') {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}

export function jsonSafe<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

function assertSafeSessionId(sessionId: string): void {
  if (!isDemoSessionToken(sessionId)) {
    throw new DemoSessionNotFoundError();
  }
}

function isSafeFileName(fileName: string): boolean {
  return Boolean(fileName) && fileName === path.basename(fileName) && !fileName.includes('..');
}

function assertSafeFileName(fileName: string): void {
  if (!isSafeFileName(fileName)) {
    throw new Error('Invalid demo media file name.');
  }
}

export function createMemoryDemoSessionBackend(): DemoSessionBackend {
  const records = new Map<string, DemoSessionRecord>();
  return {
    async create(record) {
      if (records.has(record.sessionId)) throw new DemoSessionConflictError();
      records.set(record.sessionId, structuredClone(record));
    },
    async get(sessionId) {
      const found = records.get(sessionId);
      return found ? structuredClone(found) : null;
    },
    async update(record, expectedVersion) {
      const existing = records.get(record.sessionId);
      if (!existing) throw new DemoSessionExpiredError();
      if (existing.version !== expectedVersion) throw new DemoSessionConflictError();
      records.set(record.sessionId, structuredClone(record));
    },
    async delete(sessionId) {
      records.delete(sessionId);
    },
  };
}

export function createMemoryDemoMediaBackend(): DemoMediaBackend {
  const objects = new Map<string, DemoMediaAsset>();
  const keyFor = (sessionId: string, fileName: string) => `${sessionId}/${fileName}`;
  return {
    async put(sessionId, fileName, buffer, contentType) {
      assertSafeSessionId(sessionId);
      assertSafeFileName(fileName);
      objects.set(keyFor(sessionId, fileName), {
        buffer: Buffer.from(buffer),
        contentType,
      });
    },
    async get(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId) || !isSafeFileName(fileName)) return null;
      const found = objects.get(keyFor(sessionId, fileName));
      return found ? { buffer: Buffer.from(found.buffer), contentType: found.contentType } : null;
    },
    async delete(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId)) return;
      assertSafeFileName(fileName);
      objects.delete(keyFor(sessionId, fileName));
    },
    async deleteAll(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      const prefix = `${sessionId}/`;
      for (const key of Array.from(objects.keys())) {
        if (key.startsWith(prefix)) objects.delete(key);
      }
    },
  };
}

export function createFirestoreDemoSessionBackend(deps?: {
  getDb?: () => Promise<any>;
}): DemoSessionBackend {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const docRef = async (sessionId: string) => {
    const db = await getDb();
    return db.collection(DEMO_SESSION_COLLECTION).doc(sessionId);
  };

  const toDoc = (record: DemoSessionRecord) => ({
    activePersonaId: record.activePersonaId,
    state: jsonSafe(record.state),
    version: record.version,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    expiresAt: new Date(record.expiresAt),
  });

  const fromDoc = (sessionId: string, data: Record<string, any> | undefined): DemoSessionRecord | null => {
    if (!data) return null;
    if (
      typeof data.activePersonaId !== 'string' ||
      typeof data.version !== 'number' ||
      !data.state ||
      typeof data.state !== 'object'
    ) {
      return null;
    }
    return {
      sessionId,
      activePersonaId: data.activePersonaId,
      state: data.state as StoreSchema,
      version: data.version,
      createdAt: toMillis(data.createdAt),
      updatedAt: toMillis(data.updatedAt),
      expiresAt: toMillis(data.expiresAt),
    };
  };

  return {
    async create(record) {
      assertSafeSessionId(record.sessionId);
      try {
        const ref = await docRef(record.sessionId);
        await ref.create(toDoc(record));
      } catch (err) {
        throw wrapFirebaseBackendError('create the demo session', err);
      }
    },
    async get(sessionId) {
      if (!isDemoSessionToken(sessionId)) return null;
      try {
        const ref = await docRef(sessionId);
        const snap = await ref.get();
        if (!snap.exists) return null;
        return fromDoc(sessionId, snap.data() as Record<string, any> | undefined);
      } catch (err) {
        throw wrapFirebaseBackendError('load the demo session', err);
      }
    },
    async update(record, expectedVersion) {
      assertSafeSessionId(record.sessionId);
      const now = Date.now();
      try {
        const db = await getDb();
        const ref = await docRef(record.sessionId);
        await db.runTransaction(async (tx: any) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new DemoSessionExpiredError();
          const data = snap.data() as Record<string, any>;
          if (toMillis(data.expiresAt) <= now) throw new DemoSessionExpiredError();
          if (data.version !== expectedVersion) throw new DemoSessionConflictError();
          tx.set(ref, toDoc(record));
        });
      } catch (err) {
        throw wrapFirebaseBackendError('save the demo session', err);
      }
    },
    async delete(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      try {
        const ref = await docRef(sessionId);
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError('delete the demo session', err);
      }
    },
  };
}

/**
 * Demo media (uploads made inside a sandbox) lives in Firestore, one document per
 * file, so no Cloud Storage bucket or billing account is required. Documents carry
 * the session TTL so a forgotten TTL policy still leaves them cleanable, and
 * deleteAll removes every document belonging to a session.
 */
export function createFirestoreDemoMediaBackend(deps?: {
  getDb?: () => Promise<any>;
  ttlMs?: number;
}): DemoMediaBackend {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const ttlMs = deps?.ttlMs ?? parseTtlMs();

  const collectionRef = async () => (await getDb()).collection(DEMO_MEDIA_COLLECTION);
  const docId = (sessionId: string, fileName: string) => `${sessionId}__${fileName}`;

  const toDoc = (sessionId: string, fileName: string, buffer: Buffer, contentType: string) => ({
    sessionId,
    fileName,
    data: buffer.toString('base64'),
    contentType,
    createdAt: new Date(),
    expiresAt: new Date(Date.now() + ttlMs),
  });

  return {
    async put(sessionId, fileName, buffer, contentType) {
      assertSafeSessionId(sessionId);
      assertSafeFileName(fileName);
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        await ref.set(toDoc(sessionId, fileName, buffer, contentType));
      } catch (err) {
        throw wrapFirebaseBackendError('upload demo media', err);
      }
    },
    async get(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId) || !isSafeFileName(fileName)) return null;
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data() as { data?: unknown; contentType?: unknown } | undefined;
        if (typeof data?.data !== 'string') return null;
        return {
          buffer: Buffer.from(data.data, 'base64'),
          contentType:
            (typeof data.contentType === 'string' && data.contentType) ||
            contentTypeForFileName(fileName),
        };
      } catch (err) {
        throw wrapFirebaseBackendError('read demo media', err);
      }
    },
    async delete(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId)) return;
      assertSafeFileName(fileName);
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError('delete demo media', err);
      }
    },
    async deleteAll(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      try {
        const snap = await (await collectionRef())
          .where('sessionId', '==', sessionId)
          .get();
        const docs = snap.docs as Array<{ ref: { delete: () => Promise<unknown> } }>;
        await Promise.all(docs.map((doc) => doc.ref.delete()));
      } catch (err) {
        throw wrapFirebaseBackendError('clean up demo media', err);
      }
    },
  };
}

export interface DemoSessionServiceOptions {
  ttlMs?: number;
  now?: () => number;
  generateId?: () => string;
  seedFactory?: () => StoreSchema;
}

export class DemoSessionService {
  private readonly sessions: DemoSessionBackend;
  private readonly media: DemoMediaBackend;
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly generateId: () => string;
  private readonly seedFactory: () => StoreSchema;

  constructor(
    sessions: DemoSessionBackend,
    media: DemoMediaBackend,
    options: DemoSessionServiceOptions = {}
  ) {
    this.sessions = sessions;
    this.media = media;
    this.ttlMs = options.ttlMs ?? DEFAULT_DEMO_SESSION_TTL_MS;
    this.now = options.now ?? (() => Date.now());
    this.generateId = options.generateId ?? generateDemoSessionToken;
    this.seedFactory = options.seedFactory ?? createDemoSeedSnapshot;
  }

  async createSession(activePersonaId: string): Promise<DemoSessionRecord> {
    const state = this.seedFactory();
    const persona = state.users.find((u) => u.id === activePersonaId && u.isDemo);
    if (!persona) throw new DemoSessionNotFoundError();
    const timestamp = this.now();
    const record: DemoSessionRecord = {
      sessionId: this.generateId(),
      activePersonaId: persona.id,
      state,
      version: 1,
      createdAt: timestamp,
      updatedAt: timestamp,
      expiresAt: timestamp + this.ttlMs,
    };
    await this.sessions.create(record);
    return record;
  }

  async getSession(sessionId: string): Promise<DemoSessionRecord | null> {
    if (!isDemoSessionToken(sessionId)) return null;
    const record = await this.sessions.get(sessionId);
    if (!record) return null;
    if (record.expiresAt <= this.now()) {
      await this.deleteSession(sessionId).catch(() => undefined);
      return null;
    }
    const active = record.state.users.find(
      (u) => u.id === record.activePersonaId && u.isDemo
    );
    if (!active) return null;
    return record;
  }

  async saveSession(
    record: DemoSessionRecord,
    patch: { activePersonaId?: string; state?: StoreSchema } = {}
  ): Promise<DemoSessionRecord> {
    const timestamp = this.now();
    if (record.expiresAt <= timestamp) {
      throw new DemoSessionExpiredError();
    }
    const next: DemoSessionRecord = {
      ...record,
      activePersonaId: patch.activePersonaId ?? record.activePersonaId,
      state: patch.state ?? record.state,
      version: record.version + 1,
      updatedAt: timestamp,
      expiresAt: timestamp + this.ttlMs,
    };
    await this.sessions.update(next, record.version);
    return next;
  }

  async deleteSession(sessionId: string): Promise<void> {
    if (!isDemoSessionToken(sessionId)) return;
    const results = await Promise.allSettled([
      this.sessions.delete(sessionId),
      this.media.deleteAll(sessionId),
    ]);
    const rejected = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (rejected) throw rejected.reason;
  }

  async putMedia(
    sessionId: string,
    fileName: string,
    buffer: Buffer,
    contentType = contentTypeForFileName(fileName)
  ): Promise<void> {
    await this.media.put(sessionId, fileName, buffer, contentType);
  }

  async getMedia(sessionId: string, fileName: string): Promise<DemoMediaAsset | null> {
    return this.media.get(sessionId, fileName);
  }

  async deleteMedia(sessionId: string, fileName: string): Promise<void> {
    await this.media.delete(sessionId, fileName);
  }
}

function parseTtlMs(): number {
  const raw = Number(process.env.DEMO_SESSION_TTL_MS);
  if (Number.isFinite(raw) && raw >= 1000) return Math.floor(raw);
  return DEFAULT_DEMO_SESSION_TTL_MS;
}

let defaultServicePromise: Promise<DemoSessionService> | null = null;

/**
 * Vercel/serverless deployments use Firestore exclusively (sessions and media).
 * Local development uses in-memory per-browser-session sandboxes (no shared JSON writes).
 * Override with DEMO_SESSION_BACKEND=memory|firestore.
 */
export async function getDemoSessionService(): Promise<DemoSessionService> {
  if (defaultServicePromise) {
    try {
      return await defaultServicePromise;
    } catch {
      defaultServicePromise = null;
    }
  }
  defaultServicePromise = (async () => {
    const mode = (process.env.DEMO_SESSION_BACKEND || '').trim().toLowerCase();
    const serverless = Boolean(
      process.env.VERCEL ||
        process.env.VERCEL_ENV ||
        process.env.AWS_LAMBDA_FUNCTION_NAME ||
        process.env.LAMBDA_TASK_ROOT
    );
    const useFirestore = mode === 'firestore' || (mode !== 'memory' && serverless);
    const ttlMs = parseTtlMs();

    if (useFirestore) {
      if (!hasFirebaseAdminDataCredentials()) {
        throw new DemoSessionConfigurationError(
          'Demo sessions require Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in the server environment.'
        );
      }
      return new DemoSessionService(
        createFirestoreDemoSessionBackend(),
        createFirestoreDemoMediaBackend(),
        { ttlMs }
      );
    }

    return new DemoSessionService(
      createMemoryDemoSessionBackend(),
      createMemoryDemoMediaBackend(),
      { ttlMs }
    );
  })();

  return defaultServicePromise;
}

/** Test helper: clears the cached singleton between test cases. */
export function resetDemoSessionServiceForTests(): void {
  defaultServicePromise = null;
}
