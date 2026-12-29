import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { sarvamHttpFailure } from '../server/sarvam.ts';

describe('Sarvam HTTP failure mapping', () => {
  it('explains auth failures as an API-key problem', () => {
    const r = sarvamHttpFailure('analyze voice style (Sarvam 105B)', 403, 'Forbidden');
    assert.equal(r.statusCode, 502);
    assert.match(r.error, /rejected the API key/);
    assert.match(r.error, /SARVAM_API_KEY/);
  });

  it('explains 402 as out of credits with a fix', () => {
    const r = sarvamHttpFailure('compute voice compatibility (Sarvam 105B)', 402);
    assert.equal(r.statusCode, 502);
    assert.match(r.error, /out of credits/);
    assert.match(r.error, /dashboard\.sarvam\.ai/);
  });

  it('explains 429 as rate limiting and stays retryable', () => {
    const r = sarvamHttpFailure('transcribe your recording (Saaras STT)', 429);
    assert.equal(r.statusCode, 429);
    assert.match(r.error, /rate-limited/);
  });

  it('explains 404 as a model/endpoint problem', () => {
    const r = sarvamHttpFailure('synthesize speech (Bulbul TTS)', 404);
    assert.match(r.error, /model or endpoint/);
  });

  it('keeps the upstream status and detail for other failures', () => {
    const r = sarvamHttpFailure('translate text (Mayura)', 500, 'internal error');
    assert.equal(r.statusCode, 502);
    assert.match(r.error, /HTTP 500/);
    assert.match(r.error, /internal error/);
  });
});
