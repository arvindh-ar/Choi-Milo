/**
 * Generates real Bulbul v3 voice recordings for the demo personas and embeds
 * them into server/demoVoiceAssets.generated.ts as base64 WAV.
 *
 * Usage:
 *   PowerShell:  $env:SARVAM_API_KEY="sk_..."; npm run generate:demo-voices
 *   bash:        SARVAM_API_KEY=sk_... npm run generate:demo-voices
 *
 * The texts below intentionally match the `transcript` fields seeded in
 * server/store.ts, so the audio and the displayed transcript stay in sync.
 * (Clean English scripts — Sarvam docs warn that romanized Indic input
 * degrades synthesis quality.)
 */
import fs from 'node:fs';
import path from 'node:path';

const GENERATED_FILE = path.resolve(process.cwd(), 'server/demoVoiceAssets.generated.ts');

interface DemoVoiceSpec {
  fileName: string;
  speaker: string;
  languageCode: string;
  text: string;
}

const SPECS: DemoVoiceSpec[] = [
  {
    fileName: 'demo-aanya.wav',
    speaker: 'priya',
    languageCode: 'en-IN',
    text: "Hi! I'm Aanya, from Bengaluru. Rainy Sundays, annotated paperbacks, spinning old vinyl records — and honestly, I still seal handwritten letters with wax. A little calm, a little daydreamer.",
  },
  {
    fileName: 'demo-aanya-qa.wav',
    speaker: 'priya',
    languageCode: 'en-IN',
    text: 'Remembering a tiny throwaway detail I mentioned two weeks ago — or lending me a book with your favourite line underlined.',
  },
  {
    fileName: 'demo-rohan.wav',
    speaker: 'aditya',
    languageCode: 'en-IN',
    text: "Hey! I'm Rohan, from Mumbai. Weekdays go into designing quiet courtyards, and weekends I chase clear night skies with filter coffee. Tell me — what is your favourite small Sunday ritual?",
  },
  {
    fileName: 'demo-rohan-qa.wav',
    speaker: 'aditya',
    languageCode: 'en-IN',
    text: 'How light moves through old timber verandahs at four thirty in the afternoon — and why winter constellations feel calmer than summer ones.',
  },
  {
    fileName: 'demo-meera.wav',
    speaker: 'kavitha',
    languageCode: 'en-IN',
    text: "I'm Meera, from Kochi. I press ferns between dictionary pages and blend spiced tulsi chai whenever monsoon clouds roll over the courtyard. Slow voice letters are my favourite.",
  },
  {
    fileName: 'demo-kabir.wav',
    speaker: 'mohit',
    languageCode: 'en-IN',
    text: 'Hey! Kabir here, from Pune. Sourdough slowly rises, playlists need serious curation, and honestly, the best jokes always happen while washing up after dinner.',
  },
  {
    fileName: 'demo-tara.wav',
    speaker: 'shreya',
    languageCode: 'en-IN',
    text: "Namaste! I'm Tara. Collecting vintage postcards, sketching rainy cafes in watercolours, and honestly, I can defend Studio Ghibli soundtracks for hours.",
  },
  {
    fileName: 'demo-dev.wav',
    speaker: 'mani',
    languageCode: 'en-IN',
    text: "Vanakkam, I'm Dev. Ocean currents, late night radio dramas, and thoughtful correspondence over filter kaapi. I love answering questions nobody usually asks.",
  },
];

async function synthesize(
  apiKey: string,
  spec: DemoVoiceSpec
): Promise<{ base64: string; bytes: number; durationSec: number }> {
  const res = await fetch('https://api.sarvam.ai/text-to-speech', {
    method: 'POST',
    headers: {
      'api-subscription-key': apiKey,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      text: spec.text,
      target_language_code: spec.languageCode,
      speaker: spec.speaker,
      model: 'bulbul:v3',
      speech_sample_rate: 16000,
    }),
    signal: AbortSignal.timeout(60_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => '');
    throw new Error(`Bulbul TTS failed for ${spec.fileName} (HTTP ${res.status}): ${detail.slice(0, 200)}`);
  }
  const json = (await res.json()) as { audios?: string[] };
  const base64 = json.audios?.[0];
  if (!base64) throw new Error(`Bulbul TTS returned no audio for ${spec.fileName}.`);
  const bytes = Buffer.from(base64, 'base64').length;
  // 16 kHz, 16-bit, mono PCM WAV → 32,000 bytes per second of audio.
  const durationSec = Math.round(((bytes - 44) / 32_000) * 10) / 10;
  return { base64, bytes, durationSec };
}

async function main() {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    console.error('Set SARVAM_API_KEY in the environment before running this script.');
    process.exit(1);
  }

  const entries: string[] = [];
  for (const spec of SPECS) {
    process.stdout.write(`Synthesizing ${spec.fileName} (${spec.speaker})… `);
    try {
      const { base64, bytes, durationSec } = await synthesize(apiKey, spec);
      entries.push(`  '${spec.fileName}':\n    '${base64}',`);
      console.log(`ok — ${(bytes / 1024).toFixed(0)} KB, ~${durationSec}s`);
    } catch (err) {
      console.error(`FAILED`);
      console.error(err instanceof Error ? err.message : err);
      process.exit(1);
    }
  }

  const header = `/**
 * GENERATED FILE — do not edit by hand.
 *
 * Regenerate with:  SARVAM_API_KEY=... npm run generate:demo-voices
 * Generated: ${new Date().toISOString()}
 *
 * Maps demo media file names (matching SEED_AUDIO_SPECS in server/store.ts) to
 * real Bulbul v3 speech, base64-encoded WAV (16 kHz mono). When an entry exists,
 * the demo seed uses the real voice; otherwise it falls back to the synthesized
 * harmonic placeholder.
 */
export const DEMO_VOICE_WAV_BASE64: Record<string, string> = {
`;
  const footer = '\n};\n';
  fs.writeFileSync(GENERATED_FILE, header + entries.join(',\n') + footer, 'utf8');
  console.log(`\nWrote ${SPECS.length} clips to ${GENERATED_FILE}`);
  console.log('Next: commit the generated file, rebuild (npm run build:api), and redeploy.');
}

main();
