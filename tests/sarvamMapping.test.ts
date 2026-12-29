import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { extractSarvamTags, sarvamHttpFailure } from '../server/sarvam.ts';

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

describe('extractSarvamTags (tolerant 105B response parsing)', () => {
  it('parses the standard schema', () => {
    const raw = JSON.stringify({
      tags: [
        { name: 'storyteller', confidence: 0.9, category: 'communication_style' },
        { name: 'warm', confidence: 0.8, category: 'delivery_style' },
      ],
      pitchVariation: 'moderate',
      vibeScores: { warmth: 80 },
      feedback: ['Nice pacing.'],
    });
    const { parsed, tags } = extractSarvamTags(raw);
    assert.ok(parsed);
    assert.equal(tags.length, 2);
    assert.equal(tags[0].label, 'Storyteller');
    assert.equal(tags[1].category, 'delivery_style');
    assert.deepEqual(parsed!.feedback, ['Nice pacing.']);
  });

  it('accepts alternate tag keys (label / tag)', () => {
    const raw = JSON.stringify({
      tags: [{ label: 'calm' }, { tag: 'curious' }],
    });
    const { tags } = extractSarvamTags(raw);
    assert.equal(tags.length, 2);
    assert.equal(tags[0].label, 'Calm');
    assert.equal(tags[1].label, 'Curious');
  });

  it('accepts a bare top-level array and communication_tags alias', () => {
    const asArray = JSON.stringify([{ name: 'expressive' }]);
    assert.equal(extractSarvamTags(asArray).tags.length, 1);

    const asAlias = JSON.stringify({ communication_tags: [{ name: 'playful' }] });
    assert.equal(extractSarvamTags(asAlias).tags.length, 1);
  });

  it('strips markdown fences before parsing', () => {
    const raw = '```json\n{"tags":[{"name":"warm"}]}\n```';
    assert.equal(extractSarvamTags(raw).tags.length, 1);
  });

  it('caps tags at 4 and drops items without any name key', () => {
    const raw = JSON.stringify({
      tags: [
        { name: 'a' },
        { confidence: 0.9 },
        { name: 'b' },
        { name: 'c' },
        { name: 'd' },
        { name: 'e' },
      ],
    });
    const { tags } = extractSarvamTags(raw);
    assert.equal(tags.length, 4);
  });

  it('returns empty results instead of throwing on invalid JSON', () => {
    const { parsed, tags } = extractSarvamTags('not json at all');
    assert.equal(parsed, null);
    assert.equal(tags.length, 0);
  });

  it('returns empty tags for an empty tag list (soft-fail case)', () => {
    const { parsed, tags } = extractSarvamTags('{"tags": []}');
    assert.ok(parsed);
    assert.equal(tags.length, 0);
  });
});
