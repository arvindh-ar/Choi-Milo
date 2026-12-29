import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { parseDataUrl } from '../server/mediaDataUrl.ts';
import { DomainError } from '../server/domain.ts';

const AUDIO_MIMES = ['audio/webm', 'audio/ogg', 'audio/wav', 'audio/x-wav', 'audio/mp4', 'audio/mpeg'];
const PHOTO_MIMES = ['image/jpeg', 'image/png', 'image/webp'];

describe('parseDataUrl', () => {
  it('accepts codec-parameterized audio data URLs (Chrome MediaRecorder)', () => {
    const payload = Buffer.from('fake-webm-bytes');
    const { buffer, mime } = parseDataUrl(
      `data:audio/webm;codecs=opus;base64,${payload.toString('base64')}`,
      AUDIO_MIMES,
      680 * 1024
    );
    assert.equal(mime, 'audio/webm');
    assert.equal(buffer.toString(), 'fake-webm-bytes');
  });

  it('accepts plain data URLs without parameters', () => {
    const { mime } = parseDataUrl(
      `data:audio/mp4;base64,${Buffer.from('x').toString('base64')}`,
      AUDIO_MIMES,
      680 * 1024
    );
    assert.equal(mime, 'audio/mp4');
  });

  it('still accepts photo data URLs', () => {
    const { mime } = parseDataUrl(
      `data:image/jpeg;base64,${Buffer.from('jpg').toString('base64')}`,
      PHOTO_MIMES,
      680 * 1024
    );
    assert.equal(mime, 'image/jpeg');
  });

  it('rejects payloads without a base64 marker', () => {
    assert.throws(
      () => parseDataUrl('data:audio/webm,raw-not-base64', AUDIO_MIMES, 680 * 1024),
      (err: unknown) => err instanceof DomainError && /Invalid media payload format/.test(err.message)
    );
  });

  it('rejects unsupported mime types', () => {
    assert.throws(
      () => parseDataUrl(`data:video/mp4;base64,${Buffer.from('x').toString('base64')}`, AUDIO_MIMES, 680 * 1024),
      (err: unknown) => err instanceof DomainError && /Unsupported file type/.test(err.message)
    );
  });

  it('rejects oversized payloads with the size limit in the message', () => {
    const big = Buffer.alloc(700 * 1024, 1).toString('base64');
    assert.throws(
      () => parseDataUrl(`data:audio/webm;base64,${big}`, AUDIO_MIMES, 680 * 1024),
      (err: unknown) => err instanceof DomainError && /File is too large \(700 KB\)/.test(err.message)
    );
  });

  it('rejects empty payloads', () => {
    assert.throws(
      () => parseDataUrl('data:audio/webm;base64,', AUDIO_MIMES, 680 * 1024),
      (err: unknown) => err instanceof DomainError && /Invalid media payload format/.test(err.message)
    );
    // Padding-only base64 decodes to a zero-byte buffer.
    assert.throws(
      () => parseDataUrl('data:audio/webm;base64,==', AUDIO_MIMES, 680 * 1024),
      (err: unknown) => err instanceof DomainError && /File is too large/.test(err.message)
    );
  });
});
