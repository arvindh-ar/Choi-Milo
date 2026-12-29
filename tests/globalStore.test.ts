import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createGlobalStoreBackend,
  isGlobalStoreFirestoreActive,
  isServerlessRuntime,
} from '../server/globalStore.ts';
import { createDemoSeedSnapshot } from '../server/store.ts';
import { DemoSessionConfigurationError } from '../server/demoSessions.ts';

function makeStubDb() {
  const docs = new Map<string, Record<string, unknown>>();
  const alreadyExists = () => {
    const err = new Error('already exists');
    (err as { code?: unknown }).code = 6;
    return err;
  };
  return {
    docs,
    db: {
      collection: (name: string) => ({
        doc: (id: string) => {
          const key = `${name}/${id}`;
          return {
            async get() {
              return { exists: docs.has(key), data: () => docs.get(key) };
            },
            async create(data: Record<string, unknown>) {
              if (docs.has(key)) throw alreadyExists();
              docs.set(key, data);
            },
            async set(data: Record<string, unknown>) {
              docs.set(key, data);
            },
          };
        },
      }),
    },
  };
}

describe('Firestore-backed global member store', () => {
  it('is inactive locally and on serverless without Admin credentials', () => {
    const prevBackend = process.env.GLOBAL_STORE_BACKEND;
    delete process.env.GLOBAL_STORE_BACKEND;
    try {
      assert.equal(isServerlessRuntime(), false);
      // No VERCEL env in tests → memory/JSON path.
      assert.equal(isGlobalStoreFirestoreActive(), false);
    } finally {
      if (prevBackend !== undefined) process.env.GLOBAL_STORE_BACKEND = prevBackend;
    }
  });

  it('seeds once, persists writes, and reloads shared state across backend instances', async () => {
    const { db } = makeStubDb();
    const make = () =>
      createGlobalStoreBackend({
        getDb: async () => db,
        seed: () => createDemoSeedSnapshot(),
      });

    const instanceOne = make();
    assert.equal(await instanceOne.load(), null);

    const seeded = createDemoSeedSnapshot();
    await instanceOne.createIfMissing(seeded);
    // Concurrent cold instance racing createIfMissing must not throw.
    await make().createIfMissing(seeded);

    // A second "serverless instance" sees the same shared state.
    const instanceTwo = make();
    const loaded = await instanceTwo.load();
    assert.ok(loaded);
    assert.equal(loaded.users.length, seeded.users.length);

    // Writes from instance one are visible to instance two.
    const member = {
      ...structuredClone(seeded.users[0]),
      id: 'member-1',
      email: 'member@example.com',
      isDemo: false,
    };
    const next = { ...structuredClone(loaded), users: [...loaded.users, member] };
    await instanceOne.save(next);

    const reloaded = await instanceTwo.load();
    assert.ok(reloaded);
    assert.equal(reloaded.users.length, seeded.users.length + 1);
    assert.ok(reloaded.users.some((u) => u.id === 'member-1' && !u.isDemo));
  });

  it('ignores malformed documents and returns null instead of crashing', async () => {
    const { db, docs } = makeStubDb();
    docs.set('choiGlobalStore/main', { state: 'not-an-object' });
    const backend = createGlobalStoreBackend({ getDb: async () => db });
    assert.equal(await backend.load(), null);
  });

  it('maps Firestore NOT_FOUND to an actionable configuration error', async () => {
    const notFound = Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
    const { db } = makeStubDb();
    const backend = createGlobalStoreBackend({
      getDb: async () => ({
        collection: () => ({
          doc: () => ({
            async get() {
              throw notFound;
            },
          }),
        }),
      }),
    });
    await assert.rejects(
      () => backend.load(),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /load the member store/.test(err.message) &&
        /database was not found/.test(err.message)
    );
  });
});
