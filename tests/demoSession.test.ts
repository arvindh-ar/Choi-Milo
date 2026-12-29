import assert from 'node:assert/strict';
import { after, before, describe, it } from 'node:test';
import type { AddressInfo } from 'node:net';
import app from '../server/app.ts';
import {
  createFirestoreDemoSessionBackend,
  createFirestoreDemoMediaBackend,
  createMemoryDemoMediaBackend,
  createMemoryDemoSessionBackend,
  DemoSessionConflictError,
  DemoSessionConfigurationError,
  DemoSessionNotFoundError,
  DemoSessionService,
  generateDemoSessionToken,
  isDemoSessionToken,
} from '../server/demoSessions.ts';
import { createDemoSeedSnapshot } from '../server/store.ts';

function makeUnitService(overrides: { now?: () => number; ttlMs?: number } = {}) {
  const sessions = createMemoryDemoSessionBackend();
  const media = createMemoryDemoMediaBackend();
  const service = new DemoSessionService(sessions, media, {
    ttlMs: overrides.ttlMs ?? 60_000,
    now: overrides.now,
  });
  return { sessions, media, service };
}

describe('Demo-session sandbox service', () => {
  it('issues opaque demo tokens that match the server-side token format', () => {
    const a = generateDemoSessionToken();
    const b = generateDemoSessionToken();
    assert.notEqual(a, b);
    assert.ok(isDemoSessionToken(a));
    assert.ok(isDemoSessionToken(b));
    assert.equal(isDemoSessionToken('ds_short'), false);
    assert.equal(isDemoSessionToken('eyJ1c2VySWQiOiJ1LTEifQ.sig'), false);
  });

  it('isolates two concurrent browser sessions from the same pristine seed', async () => {
    const { service } = makeUnitService();
    const originalBio = createDemoSeedSnapshot().users.find(
      (u) => u.id === 'demo-aanya'
    )!.bio;

    const browserA = await service.createSession('demo-aanya');
    const aanyaA = browserA.state.users.find((u) => u.id === 'demo-aanya')!;
    aanyaA.bio = 'Browser A private draft.';
    const savedA = await service.saveSession(browserA, { state: browserA.state });
    assert.equal(savedA.version, 2);

    const browserB = await service.createSession('demo-aanya');
    assert.notEqual(browserA.sessionId, browserB.sessionId);
    assert.equal(
      browserB.state.users.find((u) => u.id === 'demo-aanya')!.bio,
      originalBio
    );

    const reloadedA = await service.getSession(browserA.sessionId);
    assert.equal(
      reloadedA!.state.users.find((u) => u.id === 'demo-aanya')!.bio,
      'Browser A private draft.'
    );

    const reloadedB = await service.getSession(browserB.sessionId);
    assert.equal(
      reloadedB!.state.users.find((u) => u.id === 'demo-aanya')!.bio,
      originalBio
    );
  });

  it('rejects stale optimistic writes instead of overwriting another tab', async () => {
    const { service } = makeUnitService();
    const created = await service.createSession('demo-aanya');
    const staleCopy = structuredClone(created);

    const first = await service.saveSession(created, { state: created.state });
    assert.equal(first.version, 2);
    await assert.rejects(
      () => service.saveSession(staleCopy, { state: staleCopy.state }),
      (err: unknown) => err instanceof DemoSessionConflictError
    );
  });

  it('shares state across service instances (serverless instances / restart) via shared backend', async () => {
    const sessions = createMemoryDemoSessionBackend();
    const media = createMemoryDemoMediaBackend();
    const instanceOne = new DemoSessionService(sessions, media, {
      ttlMs: 60_000,
      now: () => 1_000,
    });
    const instanceTwo = new DemoSessionService(sessions, media, {
      ttlMs: 60_000,
      now: () => 1_000,
    });

    const created = await instanceOne.createSession('demo-aanya');
    await instanceOne.putMedia(created.sessionId, 'voice-test.wav', Buffer.from('abc'), 'audio/wav');
    const loaded = await instanceTwo.getSession(created.sessionId);
    assert.ok(loaded);
    assert.equal(loaded!.version, 1);
    assert.equal((await instanceTwo.getMedia(created.sessionId, 'voice-test.wav'))?.buffer.toString(), 'abc');

    await instanceTwo.deleteSession(created.sessionId);
    assert.equal(await instanceOne.getSession(created.sessionId), null);
    assert.equal(await instanceOne.getMedia(created.sessionId, 'voice-test.wav'), null);
  });

  it('expires sessions immediately on the server and removes their media', async () => {
    let now = 10_000;
    const { service, media } = makeUnitService({ now: () => now, ttlMs: 5_000 });
    const created = await service.createSession('demo-rohan');
    await service.putMedia(created.sessionId, 'upload.webm', Buffer.from('media'), 'audio/webm');

    now = 14_999;
    assert.ok(await service.getSession(created.sessionId));

    now = 15_000;
    assert.equal(await service.getSession(created.sessionId), null);
    assert.equal(await media.get(created.sessionId, 'upload.webm'), null);
  });

  it('isolates and cleans up uploaded media per session', async () => {
    const { service } = makeUnitService();
    const s1 = await service.createSession('demo-aanya');
    const s2 = await service.createSession('demo-aanya');

    await service.putMedia(s1.sessionId, 'photo-test.png', Buffer.from('one'), 'image/png');
    await service.putMedia(s2.sessionId, 'photo-test.png', Buffer.from('two'), 'image/png');

    assert.equal((await service.getMedia(s1.sessionId, 'photo-test.png'))?.buffer.toString(), 'one');
    assert.equal((await service.getMedia(s2.sessionId, 'photo-test.png'))?.buffer.toString(), 'two');

    await service.deleteSession(s1.sessionId);
    assert.equal(await service.getMedia(s1.sessionId, 'photo-test.png'), null);
    assert.equal((await service.getMedia(s2.sessionId, 'photo-test.png'))?.buffer.toString(), 'two');
  });

  it('maps raw Firebase backend failures to actionable configuration errors', async () => {
    const denied = Object.assign(new Error('Caller does not have permission.'), {
      code: 'permission-denied',
    });
    const notFound = Object.assign(new Error('Collection not found.'), { code: 5 });

    const backend = createFirestoreDemoSessionBackend({
      getDb: async () => {
        throw denied;
      },
    });
    await assert.rejects(
      () =>
        backend.create({
          sessionId: generateDemoSessionToken(),
          activePersonaId: 'demo-aanya',
          state: createDemoSeedSnapshot(),
          version: 1,
          createdAt: 1,
          updatedAt: 1,
          expiresAt: 2,
        }),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /Cloud Datastore User/.test(err.message)
    );

    const transactionless = createFirestoreDemoSessionBackend({
      getDb: async () => {
        throw notFound;
      },
    });
    await assert.rejects(
      () =>
        transactionless.get(generateDemoSessionToken()),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /database was not found/.test(err.message)
    );
  });
});

interface ApiResult<T = any> {
  status: number;
  json: T;
  setCookies: string[];
}

function sessionCookieFrom(setCookies: string[]): string {
  const raw = setCookies.find((c) => c.startsWith('choi_milo_session='));
  assert.ok(raw, 'expected choi_milo_session cookie');
  return raw.split(';')[0];
}

describe('Demo-session HTTP isolation on Vercel-style serverless API', () => {
  let server: import('node:http').Server;
  let baseUrl = '';

  before(async () => {
    server = await new Promise((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const address = server.address() as AddressInfo;
    baseUrl = `http://127.0.0.1:${address.port}`;
  });

  after(async () => {
    await new Promise<void>((resolve, reject) => {
      server.close((err) => (err ? reject(err) : resolve()));
    });
  });

  async function call<T = any>(
    path: string,
    options: { method?: string; body?: unknown; cookie?: string; bearer?: string } = {}
  ): Promise<ApiResult<T>> {
    const headers: Record<string, string> = { 'X-Requested-With': 'ChoiMilo' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (options.cookie) headers.Cookie = options.cookie;
    if (options.bearer) headers.Authorization = `Bearer ${options.bearer}`;
    const res = await fetch(`${baseUrl}${path}`, {
      method: options.method ?? 'GET',
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    const setCookies =
      typeof res.headers.getSetCookie === 'function'
        ? res.headers.getSetCookie()
        : res.headers.get('set-cookie')
          ? [res.headers.get('set-cookie') as string]
          : [];
    return { status: res.status, json, setCookies };
  }

  it('returns the proper 401 message for unknown credentials instead of a 500', async () => {
    const badLogin = await call('/api/auth/login', {
      method: 'POST',
      body: { email: `no-such-user-${Date.now()}@example.com`, password: 'wrongpassword' },
    });
    assert.equal(badLogin.status, 401);
    assert.equal(badLogin.json.error, 'Invalid email or password.');
  });

  it('gives each browser a pristine sandbox, shares persona switches in one browser, and resets on logout', async () => {
    const publicBoot = await call('/api/bootstrap');
    assert.equal(publicBoot.status, 200);
    assert.equal(publicBoot.json.user, null);
    assert.ok(
      publicBoot.json.demoPersonas.some((p: { id: string }) => p.id === 'demo-aanya')
    );

    // Browser A starts a fresh demo session.
    const loginA = await call('/api/auth/demo', {
      method: 'POST',
      body: { userId: 'demo-aanya' },
    });
    assert.equal(loginA.status, 200);
    assert.equal(loginA.json.user.id, 'demo-aanya');
    const tokenA: string = loginA.json.sessionToken;
    assert.ok(isDemoSessionToken(tokenA));
    const cookieA = sessionCookieFrom(loginA.setCookies);
    assert.equal(cookieA, `choi_milo_session=${tokenA}`);
    const rawSetCookieA = loginA.setCookies.join('\n');
    assert.equal(/max-age=/i.test(rawSetCookieA), false, 'demo cookie must end with browser session');
    assert.equal(/expires=/i.test(rawSetCookieA), false, 'demo cookie must end with browser session');

    // Reload within the same browser session (cookie only, no JS memory token yet) keeps the session.
    const reloadA = await call('/api/bootstrap', { cookie: cookieA });
    assert.equal(reloadA.status, 200);
    assert.equal(reloadA.json.user.id, 'demo-aanya');
    assert.equal(reloadA.json.sessionToken, tokenA);

    // The reported Discover symptom: logged-in demo Aanya must receive profiles, not 401.
    const discoverA = await call('/api/discovery?source=letters', { cookie: cookieA });
    assert.equal(discoverA.status, 200);
    assert.ok(Array.isArray(discoverA.json.items));
    assert.ok(discoverA.json.items.length > 0, 'Aanya should see Letters profiles');

    // Mutate browser A's sandbox and upload session-scoped media.
    const patchA = await call('/api/me', {
      method: 'PATCH',
      bearer: tokenA,
      body: { locationCity: 'Browser A Private City' },
    });
    assert.equal(patchA.status, 200);
    assert.equal(patchA.json.user.locationCity, 'Browser A Private City');

    const pngBase64 =
      'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAusB9Wl2nWQAAAAASUVORK5CYII=';
    const uploadA = await call('/api/me/photo', {
      method: 'POST',
      cookie: cookieA,
      body: { dataUrl: `data:image/png;base64,${pngBase64}`, label: 'Session A photo' },
    });
    assert.equal(uploadA.status, 200);
    assert.ok(uploadA.json.user.privatePhotoUrl);

    const photoA = await fetch(`${baseUrl}/api/me/photo`, {
      headers: { Cookie: cookieA },
    });
    assert.equal(photoA.status, 200);
    assert.match(photoA.headers.get('content-type') || '', /image\/png/);

    // Browser B is a separate browser session and must start from the canonical seed.
    const loginB = await call('/api/auth/demo', {
      method: 'POST',
      body: { userId: 'demo-aanya' },
    });
    assert.equal(loginB.status, 200);
    const tokenB: string = loginB.json.sessionToken;
    const cookieB = sessionCookieFrom(loginB.setCookies);
    assert.notEqual(tokenB, tokenA);
    assert.notEqual(cookieB, cookieA);

    const reloadB = await call('/api/bootstrap', { cookie: cookieB });
    assert.equal(reloadB.status, 200);
    assert.equal(reloadB.json.user.id, 'demo-aanya');
    assert.notEqual(reloadB.json.user.locationCity, 'Browser A Private City');
    assert.equal(reloadB.json.user.privatePhotoLabel, 'Demo portrait illustration (Aanya)');

    const photoB = await fetch(`${baseUrl}/api/me/photo`, {
      headers: { Cookie: cookieB },
    });
    assert.equal(photoB.status, 200);
    assert.match(photoB.headers.get('content-type') || '', /image\/svg\+xml/);

    // Switching personas in browser A reuses the same sandbox token and state.
    const switchToRohan = await call('/api/auth/demo', {
      method: 'POST',
      cookie: cookieA,
      bearer: tokenA,
      body: { userId: 'demo-rohan' },
    });
    assert.equal(switchToRohan.status, 200);
    assert.equal(switchToRohan.json.user.id, 'demo-rohan');
    assert.equal(switchToRohan.json.sessionToken, tokenA);

    const patchRohan = await call('/api/me', {
      method: 'PATCH',
      cookie: cookieA,
      body: { locationCity: 'Browser A Rohan City' },
    });
    assert.equal(patchRohan.status, 200);

    const switchBackAanya = await call('/api/auth/demo', {
      method: 'POST',
      cookie: cookieA,
      body: { userId: 'demo-aanya' },
    });
    assert.equal(switchBackAanya.status, 200);
    assert.equal(switchBackAanya.json.sessionToken, tokenA);
    assert.equal(switchBackAanya.json.user.locationCity, 'Browser A Private City');

    // Logout ends browser A's sandbox and deletes its session/media; browser B is untouched.
    const logoutA = await call('/api/auth/logout', {
      method: 'POST',
      cookie: cookieA,
      bearer: tokenA,
    });
    assert.equal(logoutA.status, 200);

    const oldTokenUse = await call('/api/matches', { bearer: tokenA });
    assert.equal(oldTokenUse.status, 401);

    // The stale cookie from browser A must not block a fresh demo login.
    const loginWithStaleCookie = await call('/api/auth/demo', {
      method: 'POST',
      cookie: cookieA,
      body: { userId: 'demo-tara' },
    });
    assert.equal(loginWithStaleCookie.status, 200);
    assert.equal(loginWithStaleCookie.json.user.id, 'demo-tara');
    assert.ok(isDemoSessionToken(loginWithStaleCookie.json.sessionToken));
    assert.notEqual(loginWithStaleCookie.json.sessionToken, tokenA);
    await call('/api/auth/logout', {
      method: 'POST',
      bearer: loginWithStaleCookie.json.sessionToken,
    });

    const afterLogoutBoot = await call('/api/bootstrap', { bearer: tokenA });
    assert.equal(afterLogoutBoot.status, 200);
    assert.equal(afterLogoutBoot.json.user, null);

    const browserBStillAlive = await call('/api/bootstrap', { cookie: cookieB });
    assert.equal(browserBStillAlive.status, 200);
    assert.equal(browserBStillAlive.json.user.id, 'demo-aanya');

    // Fresh demo entry after logout starts pristine again with a new token.
    const reloginA = await call('/api/auth/demo', {
      method: 'POST',
      body: { userId: 'demo-aanya' },
    });
    assert.equal(reloginA.status, 200);
    assert.ok(isDemoSessionToken(reloginA.json.sessionToken));
    assert.notEqual(reloginA.json.sessionToken, tokenA);
    assert.notEqual(reloginA.json.user.locationCity, 'Browser A Private City');
    assert.equal(reloginA.json.user.privatePhotoLabel, 'Demo portrait illustration (Aanya)');

    // Cleanup the extra sessions created by this test.
    await call('/api/auth/logout', {
      method: 'POST',
      bearer: loginB.json.sessionToken,
    });
    await call('/api/auth/logout', {
      method: 'POST',
      bearer: reloginA.json.sessionToken,
    });
  });
});

describe('Firestore-backed demo media backend', () => {
  function makeMediaStubDb() {
    const docs = new Map<string, Record<string, unknown>>();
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
              async set(data: Record<string, unknown>) {
                docs.set(key, data);
              },
              async delete() {
                docs.delete(key);
              },
            };
          },
          where(field: string, _op: string, value: unknown) {
            return {
              async get() {
                return {
                  docs: Array.from(docs.entries())
                    .filter(([key, data]) => key.startsWith(`${name}/`) && data[field] === value)
                    .map(([key]) => ({ ref: { async delete() { docs.delete(key); } } })),
                };
              },
            };
          },
        }),
      },
    };
  }

  it('stores, reads, and cleans up media per session in Firestore', async () => {
    const { db, docs } = makeMediaStubDb();
    const backend = createFirestoreDemoMediaBackend({ getDb: async () => db, ttlMs: 60_000 });
    const sessionId = generateDemoSessionToken();

    await backend.put(sessionId, 'photo-x.png', Buffer.from('hello'), 'image/png');
    assert.ok(docs.has(`demoMedia/${sessionId}__photo-x.png`));
    const stored = docs.get(`demoMedia/${sessionId}__photo-x.png`)!;
    assert.equal(stored.sessionId, sessionId);
    assert.equal(Buffer.from(stored.data as string, 'base64').toString(), 'hello');
    assert.equal(stored.contentType, 'image/png');
    assert.ok(stored.expiresAt instanceof Date, 'carries expiresAt for the optional TTL policy');

    const asset = await backend.get(sessionId, 'photo-x.png');
    assert.ok(asset);
    assert.equal(asset.buffer.toString(), 'hello');
    assert.equal(asset.contentType, 'image/png');
    assert.equal(await backend.get(sessionId, 'missing.png'), null);

    // Another session's media is untouched by deleteAll.
    const otherSession = generateDemoSessionToken();
    await backend.put(otherSession, 'photo-y.png', Buffer.from('other'), 'image/png');
    await backend.deleteAll(sessionId);
    assert.equal(await backend.get(sessionId, 'photo-x.png'), null);
    assert.equal((await backend.get(otherSession, 'photo-y.png'))!.buffer.toString(), 'other');
  });

  it('rejects unsafe file names and invalid session tokens', async () => {
    const { db, docs } = makeMediaStubDb();
    const backend = createFirestoreDemoMediaBackend({ getDb: async () => db, ttlMs: 60_000 });

    await assert.rejects(
      () => backend.put(generateDemoSessionToken(), '../escape.png', Buffer.from('x'), 'image/png'),
      (err: unknown) => err instanceof Error && /Invalid demo media file name|not found/.test(err.message)
    );
    await assert.rejects(
      () => backend.put('not-a-token', 'photo.png', Buffer.from('x'), 'image/png'),
      (err: unknown) => err instanceof DemoSessionNotFoundError
    );
    assert.equal(docs.size, 0);

    // Reads/deletes with invalid tokens are silently ignored instead of crashing.
    assert.equal(await backend.get('not-a-token', 'photo.png'), null);
    await backend.delete('not-a-token', 'photo.png');
    await backend.deleteAll('not-a-token');
    assert.equal(docs.size, 0);
  });

  it('maps Firestore failures to actionable configuration errors', async () => {
    const notFound = Object.assign(new Error('5 NOT_FOUND'), { code: 5 });
    const backend = createFirestoreDemoMediaBackend({
      getDb: async () => {
        throw notFound;
      },
      ttlMs: 60_000,
    });
    await assert.rejects(
      () => backend.put(generateDemoSessionToken(), 'photo.png', Buffer.from('x'), 'image/png'),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /upload demo media/.test(err.message) &&
        /database was not found/.test(err.message)
    );
  });
});
