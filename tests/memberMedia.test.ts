import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createMemberMediaBackend,
  isSafeMediaFileName,
} from '../server/memberMedia.ts';
import { DemoSessionConfigurationError } from '../server/demoSessions.ts';
import { DomainError } from '../server/domain.ts';

function makeStubDb() {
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
      }),
    },
  };
}

describe('Firestore-backed member media backend', () => {
  it('round-trips uploads and reads with kind-scoped document ids', async () => {
    const { db, docs } = makeStubDb();
    const backend = createMemberMediaBackend({ getDb: async () => db });

    await backend.put('photo', 'photo-u1-ab12.png', Buffer.from('image-bytes'), 'image/png');
    assert.ok(docs.has('memberMedia/photo__photo-u1-ab12.png'));
    assert.equal(
      Buffer.from(docs.get('memberMedia/photo__photo-u1-ab12.png')!.data as string, 'base64').toString(),
      'image-bytes'
    );

    const asset = await backend.get('photo', 'photo-u1-ab12.png');
    assert.ok(asset);
    assert.equal(asset.buffer.toString(), 'image-bytes');
    assert.equal(asset.contentType, 'image/png');

    assert.equal(await backend.get('photo', 'photo-missing.png'), null);

    await backend.delete('photo', 'photo-u1-ab12.png');
    assert.equal(await backend.get('photo', 'photo-u1-ab12.png'), null);
    // Deleting again must stay silent.
    await backend.delete('photo', 'photo-u1-ab12.png');
  });

  it('keeps audio, photo and evidence kinds isolated', async () => {
    const { db, docs } = makeStubDb();
    const backend = createMemberMediaBackend({ getDb: async () => db });

    await backend.put('audio', 'rec-a.webm', Buffer.from('a'), 'audio/webm');
    await backend.put('photo', 'rec-a.webm', Buffer.from('p'), 'image/png');
    await backend.put('evidence', 'rec-a.webm', Buffer.from('e'), 'image/png');

    assert.ok(docs.has('memberMedia/audio__rec-a.webm'));
    assert.ok(docs.has('memberMedia/photo__rec-a.webm'));
    assert.ok(docs.has('memberMedia/evidence__rec-a.webm'));
    assert.equal((await backend.get('audio', 'rec-a.webm'))?.buffer.toString(), 'a');
  });

  it('rejects unsafe file names instead of building escape document ids', async () => {
    const { db, docs } = makeStubDb();
    const backend = createMemberMediaBackend({ getDb: async () => db });

    await assert.rejects(
      () => backend.put('photo', '../escape.png', Buffer.from('x'), 'image/png'),
      (err: unknown) => err instanceof DomainError
    );
    assert.equal(await backend.get('photo', 'nested/escape.png'), null);
    assert.equal(docs.size, 0);
  });

  it('maps Firebase permission failures to actionable configuration errors', async () => {
    const denied = Object.assign(new Error('Permission denied.'), { code: 7 });
    const backend = createMemberMediaBackend({
      getDb: async () => {
        throw denied;
      },
    });
    await assert.rejects(
      () => backend.put('photo', 'photo-x.png', Buffer.from('x'), 'image/png'),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /upload member media/.test(err.message) &&
        /Cloud Datastore User/.test(err.message) &&
        !/Storage/.test(err.message)
    );
  });

  it('validates file names without throwing', () => {
    assert.equal(isSafeMediaFileName('photo-u1-ab12.png'), true);
    assert.equal(isSafeMediaFileName('../escape.png'), false);
    assert.equal(isSafeMediaFileName('nested/escape.png'), false);
    assert.equal(isSafeMediaFileName(''), false);
  });
});
