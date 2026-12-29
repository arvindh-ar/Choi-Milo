import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  createMemberMediaBackend,
  isSafeMediaFileName,
} from '../server/memberMedia.ts';
import { DemoSessionConfigurationError } from '../server/demoSessions.ts';
import { DomainError } from '../server/domain.ts';

function makeStubBucket() {
  const objects = new Map<string, { buffer: Buffer; contentType: string }>();
  return {
    objects,
    bucket: {
      file(objectPath: string) {
        return {
          async save(buffer: Buffer, options: { contentType: string }) {
            objects.set(objectPath, { buffer: Buffer.from(buffer), contentType: options.contentType });
          },
          async exists() {
            return [objects.has(objectPath)];
          },
          async download() {
            const found = objects.get(objectPath);
            if (!found) throw new Error('not found');
            return [found.buffer];
          },
          async delete(options?: { ignoreNotFound?: boolean }) {
            if (!objects.has(objectPath) && !options?.ignoreNotFound) {
              throw new Error('not found');
            }
            objects.delete(objectPath);
          },
        };
      },
    },
  };
}

describe('Cloud Storage member media backend', () => {
  it('round-trips uploads and reads with kind-scoped paths', async () => {
    const { bucket, objects } = makeStubBucket();
    const backend = createMemberMediaBackend({ getBucket: async () => bucket });

    await backend.put('photo', 'photo-u1-ab12.png', Buffer.from('image-bytes'), 'image/png');
    assert.ok(objects.has('member-media/photo/photo-u1-ab12.png'));

    const asset = await backend.get('photo', 'photo-u1-ab12.png');
    assert.ok(asset);
    assert.equal(asset.buffer.toString(), 'image-bytes');
    assert.equal(asset.contentType, 'image/png');

    assert.equal(await backend.get('photo', 'photo-missing.png'), null);

    await backend.delete('photo', 'photo-u1-ab12.png');
    assert.equal(await backend.get('photo', 'photo-u1-ab12.png'), null);
    // Deleting again must stay silent (ignoreNotFound).
    await backend.delete('photo', 'photo-u1-ab12.png');
  });

  it('keeps audio, photo and evidence kinds isolated', async () => {
    const { bucket, objects } = makeStubBucket();
    const backend = createMemberMediaBackend({ getBucket: async () => bucket });

    await backend.put('audio', 'rec-a.webm', Buffer.from('a'), 'audio/webm');
    await backend.put('photo', 'rec-a.webm', Buffer.from('p'), 'image/png');
    await backend.put('evidence', 'rec-a.webm', Buffer.from('e'), 'image/png');

    assert.ok(objects.has('member-media/audio/rec-a.webm'));
    assert.ok(objects.has('member-media/photo/rec-a.webm'));
    assert.ok(objects.has('member-media/evidence/rec-a.webm'));
    assert.equal((await backend.get('audio', 'rec-a.webm'))?.buffer.toString(), 'a');
  });

  it('rejects unsafe file names instead of building escape paths', async () => {
    const { bucket, objects } = makeStubBucket();
    const backend = createMemberMediaBackend({ getBucket: async () => bucket });

    await assert.rejects(
      () => backend.put('photo', '../escape.png', Buffer.from('x'), 'image/png'),
      (err: unknown) => err instanceof DomainError
    );
    assert.equal(await backend.get('photo', 'nested/escape.png'), null);
    assert.equal(objects.size, 0);
  });

  it('maps Firebase permission failures to actionable configuration errors', async () => {
    const denied = Object.assign(new Error('Permission denied.'), { code: 7 });
    const backend = createMemberMediaBackend({
      getBucket: async () => {
        throw denied;
      },
    });
    await assert.rejects(
      () => backend.put('photo', 'photo-x.png', Buffer.from('x'), 'image/png'),
      (err: unknown) =>
        err instanceof DemoSessionConfigurationError &&
        /upload member media/.test(err.message) &&
        /Storage Object Admin/.test(err.message)
    );
  });

  it('validates file names without throwing', () => {
    assert.equal(isSafeMediaFileName('photo-u1-ab12.png'), true);
    assert.equal(isSafeMediaFileName('../escape.png'), false);
    assert.equal(isSafeMediaFileName('nested/escape.png'), false);
    assert.equal(isSafeMediaFileName(''), false);
  });
});
