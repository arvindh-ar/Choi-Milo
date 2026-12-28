import fs from 'node:fs';
import path from 'node:path';
import type { StoreSchema } from '../shared/types.ts';
import { CURATED_PROMPTS } from '../shared/types.ts';
import { synthesizeDemoWav } from './audioSynth.ts';

const IS_SERVERLESS = Boolean(
  process.env.VERCEL ||
    process.env.VERCEL_ENV ||
    process.env.AWS_LAMBDA_FUNCTION_NAME ||
    process.env.LAMBDA_TASK_ROOT
);

export const DATA_DIR = IS_SERVERLESS
  ? path.join('/tmp', 'choi-milo-data')
  : path.resolve(process.cwd(), 'data');
export const STORE_FILE = path.join(DATA_DIR, 'store.json');
export const AUDIO_DIR = path.join(DATA_DIR, 'audio');
export const PHOTOS_DIR = path.join(DATA_DIR, 'photos');
export const EVIDENCE_DIR = path.join(DATA_DIR, 'evidence');

function ensureDirs(): void {
  for (const dir of [DATA_DIR, AUDIO_DIR, PHOTOS_DIR, EVIDENCE_DIR]) {
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
  }
}

/** Generates charming illustrated demo portrait SVGs saved privately in data/photos/.
 *  They are ONLY served via the server-side mutual-consent photo gate. */
function makeDemoPortraitSvg(params: {
  name: string;
  bg1: string;
  bg2: string;
  accent: string;
  hairColor: string;
  motif: 'botanical' | 'stars' | 'music' | 'coffee' | 'books' | 'waves';
}): string {
  const { name, bg1, bg2, accent, hairColor, motif } = params;
  const decor =
    motif === 'stars'
      ? `<circle cx="70" cy="70" r="3" fill="#EEE8DA" opacity="0.8"/><circle cx="330" cy="95" r="2.5" fill="#EEE8DA" opacity="0.7"/><path d="M295 60 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="#EEE8DA" opacity="0.8"/>`
      : motif === 'botanical'
        ? `<path d="M55 340 Q85 280 120 265 M78 310 Q60 285 75 270 M92 292 Q115 275 110 255" stroke="${accent}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="75" cy="268" r="7" fill="${accent}" opacity="0.75"/>`
        : motif === 'music'
          ? `<path d="M310 95 v45 a10 10 0 1 1 -5 -8 v-30 l28 -8 v30 a10 10 0 1 1 -5 -8 v-24z" fill="#EEE8DA" opacity="0.65"/>`
          : motif === 'coffee'
            ? `<path d="M60 88 q6 -14 0 -24 M76 86 q6 -14 0 -24" stroke="#EEE8DA" stroke-width="2.5" fill="none" opacity="0.55"/>`
            : motif === 'books'
              ? `<rect x="52" y="340" width="90" height="16" rx="3" fill="${accent}" opacity="0.65"/><rect x="64" y="324" width="76" height="16" rx="3" fill="#EEE8DA" opacity="0.55"/>`
              : `<path d="M40 345 Q100 325 160 345 T280 345 T400 345" stroke="#EEE8DA" stroke-width="3" fill="none" opacity="0.4"/>`;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 480" width="400" height="480">
  <defs>
    <linearGradient id="bg" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0%" stop-color="${bg1}"/>
      <stop offset="100%" stop-color="${bg2}"/>
    </linearGradient>
  </defs>
  <rect width="400" height="480" fill="url(#bg)"/>
  <rect x="20" y="20" width="360" height="440" rx="22" fill="none" stroke="#EEE8DA" stroke-opacity="0.35" stroke-width="2"/>
  ${decor}
  <ellipse cx="200" cy="420" rx="115" ry="95" fill="${accent}" opacity="0.92"/>
  <rect x="172" y="280" width="56" height="68" rx="20" fill="#E3C4A8"/>
  <path d="M126 225 C126 140 274 140 274 225 L278 292 C278 308 122 308 122 292 Z" fill="${hairColor}"/>
  <ellipse cx="200" cy="230" rx="64" ry="74" fill="#ECD0B6"/>
  <path d="M138 205 Q172 150 264 198 Q266 148 200 144 Q134 148 138 205 Z" fill="${hairColor}"/>
  <circle cx="176" cy="228" r="4.5" fill="#49362D"/>
  <circle cx="224" cy="228" r="4.5" fill="#49362D"/>
  <ellipse cx="163" cy="245" rx="9" ry="5" fill="#A66F70" opacity="0.35"/>
  <ellipse cx="237" cy="245" rx="9" ry="5" fill="#A66F70" opacity="0.35"/>
  <path d="M182 260 Q200 275 218 260" stroke="#49362D" stroke-width="3.2" fill="none" stroke-linecap="round"/>
  <rect x="64" y="402" width="272" height="36" rx="18" fill="#30312E" fill-opacity="0.72"/>
  <text x="200" y="425" font-family="Georgia, serif" font-size="16" fill="#EEE8DA" text-anchor="middle">${name} · Private Demo Photo</text>
</svg>`;
}

function seedAudioAndPhoto(
  id: string,
  seed: number,
  durationSec: number,
  baseFreqHz: number,
  portrait: Parameters<typeof makeDemoPortraitSvg>[0]
) {
  const fileName = `demo-${id}.wav`;
  const audioPath = path.join(AUDIO_DIR, fileName);
  const wav = synthesizeDemoWav({ seed, durationSec, baseFreqHz });
  if (!fs.existsSync(audioPath)) {
    fs.writeFileSync(audioPath, wav.buffer);
  }

  const photoFile = `demo-${id}.svg`;
  const photoPath = path.join(PHOTOS_DIR, photoFile);
  if (!fs.existsSync(photoPath)) {
    fs.writeFileSync(photoPath, makeDemoPortraitSvg(portrait), 'utf8');
  }

  return {
    audioUrl: `/api/audio/${fileName}`,
    photoFile,
    measured: {
      durationSec: wav.durationSec,
      rmsLevel: wav.rmsLevel,
      silenceRatio: wav.silenceRatio,
      waveformPeaks: wav.waveformPeaks,
      source: 'measured-pcm' as const,
    },
  };
}

export function createSeededStore(): StoreSchema {
  ensureDirs();
  const createdBase = '2026-12-20T09:00:00.000Z';

  const aanyaMedia = seedAudioAndPhoto('aanya', 1, 18, 293.66, {
    name: 'Aanya',
    bg1: '#89917B',
    bg2: '#49362D',
    accent: '#A66F70',
    hairColor: '#30312E',
    motif: 'books',
  });
  const rohanMedia = seedAudioAndPhoto('rohan', 2, 22, 220.0, {
    name: 'Rohan',
    bg1: '#49362D',
    bg2: '#30312E',
    accent: '#89917B',
    hairColor: '#2B221E',
    motif: 'stars',
  });
  const meeraMedia = seedAudioAndPhoto('meera', 3, 19, 329.63, {
    name: 'Meera',
    bg1: '#A66F70',
    bg2: '#49362D',
    accent: '#89917B',
    hairColor: '#3B2B26',
    motif: 'botanical',
  });
  const kabirMedia = seedAudioAndPhoto('kabir', 4, 24, 196.0, {
    name: 'Kabir',
    bg1: '#806B58',
    bg2: '#30312E',
    accent: '#A66F70',
    hairColor: '#262321',
    motif: 'music',
  });
  const taraMedia = seedAudioAndPhoto('tara', 5, 16, 349.23, {
    name: 'Tara',
    bg1: '#89917B',
    bg2: '#806B58',
    accent: '#49362D',
    hairColor: '#302521',
    motif: 'coffee',
  });
  const devMedia = seedAudioAndPhoto('dev', 6, 20, 246.94, {
    name: 'Dev',
    bg1: '#30312E',
    bg2: '#49362D',
    accent: '#89917B',
    hairColor: '#1E1B1A',
    motif: 'waves',
  });

  // Secondary Q&A audio clips
  const aanyaQa = synthesizeDemoWav({ seed: 11, durationSec: 14, baseFreqHz: 311.13 });
  fs.writeFileSync(path.join(AUDIO_DIR, 'demo-aanya-qa.wav'), aanyaQa.buffer);
  const rohanQa = synthesizeDemoWav({ seed: 12, durationSec: 15, baseFreqHz: 233.08 });
  fs.writeFileSync(path.join(AUDIO_DIR, 'demo-rohan-qa.wav'), rohanQa.buffer);

  return {
    users: [
      {
        id: 'demo-aanya',
        email: 'aanya@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Aanya',
        dateOfBirth: '2002-04-12',
        age: 24,
        ageConfirmed18Plus: true,
        gender: 'woman',
        locationCity: 'Bengaluru',
        languages: ['English', 'Hindi', 'Kannada'],
        intentions: ['long-term', 'thoughtful-dating'],
        interests: ['Bookstores', 'Vinyl & Music', 'Rainy Cafés', 'Handwritten Letters', 'Night Skies'],
        bio: 'I collect second-hand paperbacks with margin notes left by strangers, keep a small terrace herb garden, and believe slow mornings make the best conversations.',
        avatarId: 'kitty',
        privatePhotoPath: aanyaMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Aanya)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['man', 'non-binary', 'woman'],
          minAge: 21,
          maxAge: 34,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Warm & reflective', 'Storytelling style', 'Long evening letters'],
        },
        questionsToAsk: [
          'What is a book or film that felt like it was written specifically for you?',
          'If we traded one Sunday afternoon, what quiet ritual would you show me?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-rohan',
        email: 'rohan@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Rohan',
        dateOfBirth: '2000-08-29',
        age: 26,
        ageConfirmed18Plus: true,
        gender: 'man',
        locationCity: 'Mumbai',
        languages: ['English', 'Hindi'],
        intentions: ['long-term', 'thoughtful-dating'],
        interests: ['Architecture', 'Night Skies', 'Film Photography', 'Rainy Cafés', 'Vinyl & Music'],
        bio: 'Architect by weekday, amateur astrophotographer whenever clouds behave. I keep an analog film journal and love people who notice quiet details in old buildings.',
        avatarId: 'planet',
        privatePhotoPath: rohanMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Rohan)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['woman', 'non-binary'],
          minAge: 21,
          maxAge: 33,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Warm & reflective', 'Calm & steady pace', 'Long evening letters'],
        },
        questionsToAsk: [
          'What is a small sound in your city that secretly comforts you?',
          'If you could keep one hour of a day on repeat, which hour would it be?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-meera',
        email: 'meera@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Meera',
        dateOfBirth: '2001-11-04',
        age: 25,
        ageConfirmed18Plus: true,
        gender: 'woman',
        locationCity: 'Kochi',
        languages: ['English', 'Malayalam', 'Tamil'],
        intentions: ['pen-pal-to-more', 'thoughtful-dating'],
        interests: ['Botany & Tea', 'Bookstores', 'Sketching', 'Museum Walks', 'Handwritten Letters'],
        bio: 'Botanical researcher who presses wildflowers between old encyclopaedias and blends loose-leaf tea based on the weather outside.',
        avatarId: 'bunny',
        privatePhotoPath: meeraMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Meera)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['woman', 'man', 'non-binary'],
          minAge: 22,
          maxAge: 35,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Calm & steady pace', 'Storytelling style'],
        },
        questionsToAsk: [
          'Which smell instantly takes you back to childhood?',
          'What hobby have you always admired from afar?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-kabir',
        email: 'kabir@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Kabir',
        dateOfBirth: '1999-02-17',
        age: 27,
        ageConfirmed18Plus: true,
        gender: 'man',
        locationCity: 'Pune',
        languages: ['English', 'Hindi', 'Marathi'],
        intentions: ['long-term', 'friendship-first'],
        interests: ['Vinyl & Music', 'Baking Bread', 'Cooking Together', 'Indie Games', 'Rainy Cafés'],
        bio: 'Late-night sourdough baker and fingerstyle guitarist. I make playlists for imaginary train rides and love sharing terrible puns over hot cardamom chai.',
        avatarId: 'black-cat',
        privatePhotoPath: kabirMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Kabir)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['woman', 'non-binary', 'man'],
          minAge: 22,
          maxAge: 35,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Playful & witty', 'Short voice notes'],
        },
        questionsToAsk: [
          'What dish reminds you of home even when made imperfectly?',
          'What song would play during the opening credits of your life?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-tara',
        email: 'tara@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Tara',
        dateOfBirth: '2003-06-15',
        age: 23,
        ageConfirmed18Plus: true,
        gender: 'woman',
        locationCity: 'Jaipur',
        languages: ['English', 'Hindi'],
        intentions: ['thoughtful-dating', 'pen-pal-to-more'],
        interests: ['Anime & Ghibli', 'Sketching', 'Travel Journals', 'Bookstores', 'Museum Walks'],
        bio: 'Children’s book illustrator who still carries wax seals in her pencil case and leaves tiny doodles on café receipts.',
        avatarId: 'bow',
        privatePhotoPath: taraMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Tara)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['man', 'woman', 'non-binary'],
          minAge: 21,
          maxAge: 31,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Playful & witty', 'Storytelling style'],
        },
        questionsToAsk: [
          'If you could live inside any animated film for a weekend, which one?',
          'What postcard from a stranger would brighten your entire week?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-dev',
        email: 'dev@demo.choimilo.local',
        isDemo: true,
        role: 'user',
        displayName: 'Dev',
        dateOfBirth: '1998-09-21',
        age: 28,
        ageConfirmed18Plus: true,
        gender: 'non-binary',
        locationCity: 'Chennai',
        languages: ['English', 'Tamil'],
        intentions: ['friendship-first', 'long-term'],
        interests: ['Radio Dramas', 'Night Skies', 'Travel Journals', 'Handwritten Letters', 'Botany & Tea'],
        bio: 'Marine conservationist hooked on vintage radio plays and long ferry journeys. I write slow letters and listen even slower.',
        avatarId: 'silhouette',
        privatePhotoPath: devMedia.photoFile,
        privatePhotoLabel: 'Demo portrait illustration (Dev)',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['woman', 'man', 'non-binary'],
          minAge: 22,
          maxAge: 36,
          maxDistanceKm: 1000,
          showLocationInDiscovery: true,
          communicationPreferences: ['Warm & reflective', 'Calm & steady pace'],
        },
        questionsToAsk: [
          'What is the most memorable conversation you have had with a stranger?',
          'Which season matches your energy best?',
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
      {
        id: 'demo-moderator',
        email: 'moderator@demo.choimilo.local',
        isDemo: true,
        role: 'moderator',
        displayName: 'Club Steward (Mod Demo)',
        dateOfBirth: '1995-01-01',
        age: 31,
        ageConfirmed18Plus: true,
        gender: 'other',
        locationCity: 'Editorial Desk',
        languages: ['English'],
        intentions: ['friendship-first'],
        interests: ['Handwritten Letters'],
        bio: 'Demo moderation account for inspecting reported issues and verifying evidence under the Choi Milo Red Card policy.',
        avatarId: 'silhouette',
        aiVoiceConsent: false,
        preferences: {
          genderPreferences: [],
          minAge: 18,
          maxAge: 99,
          maxDistanceKm: 100,
          showLocationInDiscovery: false,
          communicationPreferences: [],
        },
        questionsToAsk: [],
        onboardingCompleted: false,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase,
      },
    ],
    voiceRecordings: [
      {
        id: 'rec-aanya-intro',
        userId: 'demo-aanya',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: aanyaMedia.audioUrl,
        transcript:
          'Hi! This is a demo audio sample representing Aanya’s voice card. I spend rainy Sundays hunting for annotated paperbacks, spinning old records, and writing letters I actually seal with wax.',
        accompanyingText: 'Best listened to with tea or rain in the background.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 128,
        feedback: 'Demo sample audio — warm harmonic clip generated for prototype playback.',
        analysisSource: 'demo-sample',
        measured: aanyaMedia.measured,
        tags: [
          {
            id: 't-a1',
            label: 'Warm & reflective',
            origin: 'model-descriptive',
            enabled: true,
            confidenceNote: 'Seeded demo descriptor.',
          },
          {
            id: 't-a2',
            label: 'Steady conversational pace',
            origin: 'model-descriptive',
            enabled: true,
            confidenceNote: 'Seeded demo descriptor.',
          },
        ],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-aanya-qa1',
        userId: 'demo-aanya',
        kind: 'question-answer',
        promptId: 'p-1',
        promptText: CURATED_PROMPTS[0],
        audioUrl: '/api/audio/demo-aanya-qa.wav',
        transcript:
          'Remembering a tiny throwaway detail I mentioned two weeks ago—or lending me a book with your favourite line underlined.',
        accompanyingText: 'Thoughtful attention always wins over grand gestures.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 122,
        analysisSource: 'demo-sample',
        measured: {
          durationSec: aanyaQa.durationSec,
          rmsLevel: aanyaQa.rmsLevel,
          silenceRatio: aanyaQa.silenceRatio,
          waveformPeaks: aanyaQa.waveformPeaks,
          source: 'measured-pcm',
        },
        tags: [{ id: 't-a3', label: 'Storytelling style', origin: 'user-edited', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-rohan-intro',
        userId: 'demo-rohan',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: rohanMedia.audioUrl,
        transcript:
          'Hey, this is a demo sample for Rohan. I design quiet courtyards during the week and chase clear night skies on weekends. Tell me your favourite small ritual.',
        accompanyingText: 'Recorded as a warm harmonic demo placeholder.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 120,
        analysisSource: 'demo-sample',
        measured: rohanMedia.measured,
        tags: [
          { id: 't-r1', label: 'Calm & steady pace', origin: 'model-descriptive', enabled: true },
          { id: 't-r2', label: 'Warm & reflective', origin: 'model-descriptive', enabled: true },
        ],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-rohan-qa1',
        userId: 'demo-rohan',
        kind: 'question-answer',
        promptId: 'p-2',
        promptText: CURATED_PROMPTS[1],
        audioUrl: '/api/audio/demo-rohan-qa.wav',
        transcript:
          'How light moves through old timber verandahs at 4:30 in the afternoon—and why winter constellations feel calmer than summer ones.',
        accompanyingText: 'Happy to trade sky charts anytime.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 126,
        analysisSource: 'demo-sample',
        measured: {
          durationSec: rohanQa.durationSec,
          rmsLevel: rohanQa.rmsLevel,
          silenceRatio: rohanQa.silenceRatio,
          waveformPeaks: rohanQa.waveformPeaks,
          source: 'measured-pcm',
        },
        tags: [{ id: 't-r3', label: 'Invites dialogue', origin: 'model-descriptive', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-meera-intro',
        userId: 'demo-meera',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: meeraMedia.audioUrl,
        transcript:
          'Demo sample for Meera. I press ferns between dictionary pages and blend spiced tea whenever the monsoon arrives.',
        accompanyingText: 'Slow letters welcome.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 118,
        analysisSource: 'demo-sample',
        measured: meeraMedia.measured,
        tags: [{ id: 't-m1', label: 'Storytelling style', origin: 'model-descriptive', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-kabir-intro',
        userId: 'demo-kabir',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: kabirMedia.audioUrl,
        transcript:
          'Demo sample for Kabir. Bread rises slowly, playlists take care, and the best jokes happen while washing up.',
        accompanyingText: 'Always taking playlist recommendations.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 138,
        analysisSource: 'demo-sample',
        measured: kabirMedia.measured,
        tags: [{ id: 't-k1', label: 'Playful & witty', origin: 'model-descriptive', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-tara-intro',
        userId: 'demo-tara',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: taraMedia.audioUrl,
        transcript:
          'Demo sample for Tara. Collecting postcards, watercolours, and cozy Studio Ghibli trivia.',
        accompanyingText: 'Tell me your comfort animated movie.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 142,
        analysisSource: 'demo-sample',
        measured: taraMedia.measured,
        tags: [{ id: 't-t1', label: 'Playful & witty', origin: 'model-descriptive', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
      {
        id: 'rec-dev-intro',
        userId: 'demo-dev',
        kind: 'intro',
        promptText: 'Introduce yourself in your own cadence',
        audioUrl: devMedia.audioUrl,
        transcript:
          'Demo sample for Dev. Ocean currents, vintage radio dramas, and thoughtful late-evening correspondence.',
        accompanyingText: 'I love answering unexpected questions.',
        detectedLanguage: 'en-IN',
        speakingRateWpm: 112,
        analysisSource: 'demo-sample',
        measured: devMedia.measured,
        tags: [{ id: 't-d1', label: 'Unhurried pacing', origin: 'model-descriptive', enabled: true }],
        isDemoSample: true,
        createdAt: createdBase,
      },
    ],
    profileQuestions: CURATED_PROMPTS.map((text, idx) => ({
      id: `p-${idx + 1}`,
      text,
      isCustom: false,
    })),
    profileAnswers: [
      {
        id: 'ans-aanya-1',
        userId: 'demo-aanya',
        questionId: 'p-1',
        questionText: CURATED_PROMPTS[0],
        writtenAnswer: 'Remembering small details I mentioned in passing and lending me well-loved books.',
        voiceRecordingId: 'rec-aanya-qa1',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-aanya-2',
        userId: 'demo-aanya',
        questionId: 'p-2',
        questionText: CURATED_PROMPTS[1],
        writtenAnswer: 'The beauty of night skies, tiny independent bookshops, and why rainy cities smell softer.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-rohan-1',
        userId: 'demo-rohan',
        questionId: 'p-2',
        questionText: CURATED_PROMPTS[1],
        writtenAnswer: 'How afternoon light moves through old timber verandahs and quiet constellation maps.',
        voiceRecordingId: 'rec-rohan-qa1',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-rohan-2',
        userId: 'demo-rohan',
        questionId: 'p-3',
        questionText: CURATED_PROMPTS[2],
        writtenAnswer: 'Filter coffee on the balcony, sketching floor plans, and developing one roll of film.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-meera-1',
        userId: 'demo-meera',
        questionId: 'p-8',
        questionText: CURATED_PROMPTS[7],
        writtenAnswer: 'Freshly brewed tulsi tea when the first thunder rolls over the courtyard.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-kabir-1',
        userId: 'demo-kabir',
        questionId: 'p-5',
        questionText: CURATED_PROMPTS[4],
        writtenAnswer: 'Unintended plot twists in the kitchen and earnest oversharing about niche hobbies.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-tara-1',
        userId: 'demo-tara',
        questionId: 'p-7',
        questionText: CURATED_PROMPTS[6],
        writtenAnswer: 'Collecting vintage postal stamps from cities that no longer exist on modern maps.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
      {
        id: 'ans-dev-1',
        userId: 'demo-dev',
        questionId: 'p-6',
        questionText: CURATED_PROMPTS[5],
        writtenAnswer: 'Curiosity, steadiness, and knowing how to share silence comfortably.',
        visibleInDiscovery: true,
        updatedAt: createdBase,
      },
    ],
    // Rohan has ALREADY liked Aanya via Letters so switching personas or liking Rohan right away creates an instant demo match!
    swipes: [
      {
        id: 'sw-seed-1',
        fromUserId: 'demo-rohan',
        toUserId: 'demo-aanya',
        action: 'like',
        source: 'letters',
        createdAt: createdBase,
      },
    ],
    // Seed one unlocked-ready sample match between Aanya & Meera so Letters/Chronicle/Photo Reveal can be explored right away
    matches: [
      {
        id: 'm-seed-aanya-meera',
        pairKey: 'demo-aanya::demo-meera',
        userAId: 'demo-aanya',
        userBId: 'demo-meera',
        originSources: ['letters', 'gallery'],
        questionExchange: {
          questionFromA: 'What scent immediately makes you feel at home?',
          questionFromB: 'If you could live inside one quiet fictional room, which one?',
          answerByA: {
            text: 'Probably Howl’s sunlit garden corner—full of pressed notebooks and warm bread.',
            submittedAt: '2026-12-25T10:15:00.000Z',
          },
          answerByB: {
            text: 'Cardamom boiling on a brass stove while rain hits terracotta tiles.',
            submittedAt: '2026-12-25T10:42:00.000Z',
          },
          conversationUnlocked: true,
          unlockedAt: '2026-12-25T10:42:00.000Z',
        },
        meetingInterest: {
          userAConsent: false,
          userBConsent: true,
          userBConsentedAt: '2026-12-26T18:10:00.000Z',
          photosRevealed: false,
        },
        stage: 'chat',
        createdAt: '2026-12-24T19:00:00.000Z',
      },
    ],
    messages: [
      {
        id: 'msg-seed-1',
        matchId: 'm-seed-aanya-meera',
        senderId: 'demo-meera',
        kind: 'text',
        text: 'Your answer about Howl’s garden corner was so vivid! I actually press ferns between old atlases for the same feeling.',
        createdAt: '2026-12-25T11:12:00.000Z',
      },
      {
        id: 'msg-seed-2',
        matchId: 'm-seed-aanya-meera',
        senderId: 'demo-meera',
        kind: 'voice',
        text: 'A quick tea note from Kochi (demo audio sample).',
        voiceRecordingId: 'rec-meera-intro',
        voiceAudioUrl: meeraMedia.audioUrl,
        voiceDurationSec: meeraMedia.measured.durationSec,
        waveformPeaks: meeraMedia.measured.waveformPeaks,
        createdAt: '2026-12-25T11:15:00.000Z',
      },
      {
        id: 'msg-seed-3',
        matchId: 'm-seed-aanya-meera',
        senderId: 'demo-aanya',
        kind: 'text',
        text: 'Thank you! That sounds wonderfully peaceful. Whenever you want to trade photos, I’ll click the button too.',
        createdAt: '2026-12-25T11:20:00.000Z',
      },
    ],
    milestones: [
      {
        id: 'ms-seed-1',
        matchId: 'm-seed-aanya-meera',
        type: 'introduced',
        title: 'Introduced',
        note: 'Discovered via Letters & Gallery',
        createdAt: '2026-12-24T18:45:00.000Z',
      },
      {
        id: 'ms-seed-2',
        matchId: 'm-seed-aanya-meera',
        type: 'matched',
        title: 'Matched',
        note: 'Two voices, one mutual connection.',
        createdAt: '2026-12-24T19:00:00.000Z',
      },
      {
        id: 'ms-seed-3',
        matchId: 'm-seed-aanya-meera',
        type: 'questions_exchanged',
        title: 'Questions exchanged',
        createdAt: '2026-12-25T10:42:00.000Z',
      },
      {
        id: 'ms-seed-4',
        matchId: 'm-seed-aanya-meera',
        type: 'conversation_unlocked',
        title: 'Conversation unlocked',
        note: 'Both questions were thoughtfully answered.',
        createdAt: '2026-12-25T10:42:00.000Z',
      },
    ],
    reports: [],
    moderationActions: [],
    events: [],
  };
}

let cachedStore: StoreSchema | null = null;

export function loadStore(): StoreSchema {
  if (cachedStore) return cachedStore;
  ensureDirs();
  if (fs.existsSync(STORE_FILE)) {
    try {
      const raw = fs.readFileSync(STORE_FILE, 'utf8');
      cachedStore = JSON.parse(raw) as StoreSchema;
      return cachedStore;
    } catch {
      const backupPath = path.join(DATA_DIR, `store.corrupt-${Date.now()}.json`);
      fs.renameSync(STORE_FILE, backupPath);
    }
  }
  const seeded = createSeededStore();
  cachedStore = seeded;
  saveStore(seeded);
  return seeded;
}

export function saveStore(store: StoreSchema): void {
  ensureDirs();
  cachedStore = store;
  const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
  fs.writeFileSync(tmpFile, JSON.stringify(store, null, 2), 'utf8');
  fs.renameSync(tmpFile, STORE_FILE);
}
