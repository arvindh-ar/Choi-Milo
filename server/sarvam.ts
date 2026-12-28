import crypto from 'node:crypto';
import type { SpeechMetrics, VoiceTag, VoiceTagCategory } from '../shared/types.ts';

export interface SarvamAnalysisResult {
  configured: boolean;
  statusCode?: number;
  transcript?: string;
  detectedLanguage?: string;
  speakingRateWpm?: number;
  speechMetrics?: SpeechMetrics;
  feedback?: string;
  feedbackList?: string[];
  tags?: VoiceTag[];
  sourceModel?: string;
  error?: string;
}

const VALID_CATEGORIES = new Set<VoiceTagCategory>([
  'communication_style',
  'delivery_style',
  'conversational',
]);

const VALID_PITCH_VARIATION = new Set<SpeechMetrics['pitchVariation']>([
  'steady',
  'moderate',
  'high',
]);

const VALID_VOCAL_ENERGY = new Set<SpeechMetrics['vocalEnergy']>([
  'calm',
  'moderate',
  'high',
]);

interface SarvamTagResponse {
  tags?: Array<{
    name?: string;
    confidence?: number;
    category?: string;
  }>;
  pitchVariation?: string;
  vocalEnergy?: string;
  feedback?: string[];
}

export function isSarvamConfigured(): boolean {
  return Boolean(process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim().length > 0);
}

function formatTagLabel(rawName: string): string {
  const cleaned = rawName.trim().replace(/[_-]+/g, ' ').replace(/\s+/g, ' ');
  if (!cleaned) return '';
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}

/**
 * Optional fast safety/moderation check using Sarvam Prism (`sarvam-prism` via `/v2/systemone`).
 * Rejects clearly unsafe transcripts with HTTP 422, while failing open if Prism is unavailable.
 */
async function checkSafetyWithPrism(
  apiKey: string,
  transcript: string
): Promise<{ usedPrism: boolean; blockedMessage?: string }> {
  try {
    const res = await fetch('https://api.sarvam.ai/v2/systemone', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-prism',
        state: transcript,
        questions: {
          moderation: {
            type: 'choice',
            instructions: 'Is this voice-dating prompt transcript safe and respectful?',
            criteria: {
              safe: 'Respectful, friendly, or normal dating conversation',
              unsafe: 'Harassment, hate speech, explicit sexual content, threats, or spam',
            },
          },
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) return { usedPrism: false };

    const json = (await res.json()) as {
      answers?: {
        moderation?: {
          choice?: string;
          probabilities?: Record<string, number>;
        };
      };
    };

    const mod = json.answers?.moderation;
    if (mod?.choice === 'unsafe' && (mod.probabilities?.unsafe ?? 0) >= 0.7) {
      return {
        usedPrism: true,
        blockedMessage:
          'Recording did not pass Sarvam Prism safety moderation. Please keep voice prompts respectful.',
      };
    }
    return { usedPrism: true };
  } catch {
    return { usedPrism: false };
  }
}

/**
 * Analyzes a voice recording using Sarvam AI:
 * 1. Saaras v3 (`saaras:v3`) for multilingual speech-to-text & language ID (when audio is sent and no hint bypasses it).
 * 2. Sarvam Prism (`sarvam-prism`) [optional] for fast safety/moderation triage.
 * 3. Sarvam 105B (`sarvam-105b` via `/v2/chat/completions`) for structured communication-style tagging
 *    and encouraging speaking confidence feedback.
 *
 * Guardrail: Tags describe ONLY observable characteristics of the recording—never sensitive attributes,
 * mental health, intelligence, attractiveness, or trustworthiness.
 * Never fabricates results when SARVAM_API_KEY is missing or an upstream service fails.
 */
export async function analyzeWithSarvam(params: {
  audioBuffer?: Buffer;
  fileName?: string;
  mimeType?: string;
  durationSec?: number;
  languages?: string[];
  promptTitle?: string;
  transcriptHint?: string;
}): Promise<SarvamAnalysisResult> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      statusCode: 503,
      error:
        'Sarvam AI voice analysis is not configured on this server. Set SARVAM_API_KEY in the server environment secrets to enable live transcription, safety triage, and communication-style tagging.',
    };
  }

  let transcript = params.transcriptHint?.trim() || '';
  let detectedLanguage = params.languages?.[0] || 'English';
  let usedStt = false;

  try {
    // 1. Transcribe audio with Sarvam Saaras v3 when audio buffer is provided
    if (params.audioBuffer && params.audioBuffer.length > 0 && !transcript) {
      const formData = new FormData();
      const blob = new Blob([new Uint8Array(params.audioBuffer)], {
        type: params.mimeType || 'audio/wav',
      });
      formData.append('file', blob, params.fileName || 'recording.wav');
      formData.append('model', 'saaras:v3');
      formData.append('mode', 'transcribe');

      const sttRes = await fetch('https://api.sarvam.ai/speech-to-text', {
        method: 'POST',
        headers: {
          'api-subscription-key': apiKey,
        },
        body: formData,
        signal: AbortSignal.timeout(25000),
      });

      if (!sttRes.ok) {
        const detail = await sttRes.text().catch(() => '');
        return {
          configured: true,
          statusCode: 502,
          error: `Sarvam Saaras STT failed (HTTP ${sttRes.status}). ${detail ? detail.slice(0, 180) : 'Check API key and audio format.'}`,
        };
      }

      const sttJson = (await sttRes.json()) as {
        transcript?: string;
        language_code?: string;
      };

      const sttText = (sttJson.transcript ?? '').trim();
      if (!sttText) {
        return {
          configured: true,
          statusCode: 422,
          error:
            'Sarvam Saaras STT returned an empty transcript. Try recording closer to the microphone or providing a transcript hint.',
        };
      }

      transcript = sttText;
      if (sttJson.language_code) {
        detectedLanguage = sttJson.language_code;
      }
      usedStt = true;
    }

    if (!transcript) {
      return {
        configured: true,
        statusCode: 400,
        error: 'An audio recording or speech transcript hint is required for Sarvam AI analysis.',
      };
    }

    // 2. Optional fast safety check with Sarvam Prism (/v2/systemone)
    const prism = await checkSafetyWithPrism(apiKey, transcript);
    if (prism.blockedMessage) {
      return {
        configured: true,
        statusCode: 422,
        error: prism.blockedMessage,
      };
    }

    // Compute objective speaking pace (WPM) from transcript & duration
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    const duration = params.durationSec && params.durationSec > 0 ? params.durationSec : 0;
    const speakingRateWpm =
      duration >= 3 && wordCount > 0 ? Math.round((wordCount / duration) * 60) : undefined;
    const paceRef = speakingRateWpm ?? 120;
    const speakingPace: SpeechMetrics['speakingPace'] =
      paceRef < 105 ? 'slow' : paceRef > 155 ? 'brisk' : 'moderate';

    // 3. Structured communication-style tagging with Sarvam 105B (/v2/chat/completions)
    const llmRes = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-105b',
        temperature: 0.3,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: [
              'You analyze short voice-dating prompt transcripts for Choi Milo.',
              'Return ONLY valid JSON matching this exact schema:',
              '{',
              '  "tags": [{ "name": "snake_case_tag", "confidence": 0.0-1.0, "category": "communication_style" | "delivery_style" | "conversational" }],',
              '  "pitchVariation": "steady" | "moderate" | "high",',
              '  "vocalEnergy": "calm" | "moderate" | "high",',
              '  "feedback": ["short supportive tip 1", "short supportive tip 2"]',
              '}',
              'Rules:',
              '- Provide 2 to 4 tags describing ONLY observable communication/delivery traits (e.g., storyteller, humorous_delivery, speaks_passionately, calm, expressive, conversational, thoughtful, curious, warm).',
              '- NEVER infer clinical traits, mental health, intelligence, attractiveness, or trustworthiness.',
              '- Provide 2 to 3 concise, encouraging feedback sentences.',
            ].join('\n'),
          },
          {
            role: 'user',
            content: JSON.stringify({
              promptTitle: params.promptTitle || 'Voice introduction',
              durationSec: duration || 15,
              speakingPace,
              detectedLanguage,
              transcript,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!llmRes.ok) {
      const detail = await llmRes.text().catch(() => '');
      return {
        configured: true,
        statusCode: 502,
        error: `Sarvam 105B analysis failed (HTTP ${llmRes.status}). ${detail ? detail.slice(0, 180) : llmRes.statusText}`,
      };
    }

    const llmJson = (await llmRes.json()) as {
      choices?: Array<{ message?: { content?: string } }>;
    };
    const rawContent = llmJson.choices?.[0]?.message?.content;
    if (!rawContent) {
      return {
        configured: true,
        statusCode: 502,
        error: 'Sarvam 105B returned an empty analysis response.',
      };
    }

    let parsed: SarvamTagResponse;
    try {
      parsed = JSON.parse(rawContent) as SarvamTagResponse;
    } catch {
      return {
        configured: true,
        statusCode: 502,
        error: 'Sarvam 105B returned invalid JSON for voice analysis.',
      };
    }

    const tags: VoiceTag[] = (parsed.tags || [])
      .filter((t) => typeof t.name === 'string' && t.name.trim().length > 0)
      .slice(0, 4)
      .map((t) => {
        const confidence = Math.min(1, Math.max(0.5, Number(t.confidence) || 0.85));
        const category: VoiceTagCategory = VALID_CATEGORIES.has(t.category as VoiceTagCategory)
          ? (t.category as VoiceTagCategory)
          : 'communication_style';
        const label = formatTagLabel(t.name!);
        return {
          id: `tag-${crypto.randomUUID().slice(0, 8)}`,
          label,
          origin: 'model-descriptive' as const,
          enabled: true,
          confidence,
          category,
          confidenceNote: `${Math.round(confidence * 100)}% confidence · ${category.replace(/_/g, ' ')}`,
        };
      });

    if (tags.length === 0) {
      return {
        configured: true,
        statusCode: 502,
        error: 'Sarvam 105B did not return any communication-style tags.',
      };
    }

    const speechMetrics: SpeechMetrics = {
      speakingPace,
      pitchRange: 'medium',
      pitchVariation: VALID_PITCH_VARIATION.has(
        parsed.pitchVariation as SpeechMetrics['pitchVariation']
      )
        ? (parsed.pitchVariation as SpeechMetrics['pitchVariation'])
        : 'moderate',
      vocalEnergy: VALID_VOCAL_ENERGY.has(parsed.vocalEnergy as SpeechMetrics['vocalEnergy'])
        ? (parsed.vocalEnergy as SpeechMetrics['vocalEnergy'])
        : 'moderate',
    };

    const feedbackList = (parsed.feedback || [])
      .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      .slice(0, 3);

    const models = [
      ...(usedStt ? ['sarvam-saaras-v3'] : []),
      ...(prism.usedPrism ? ['sarvam-prism'] : []),
      'sarvam-105b',
    ];

    return {
      configured: true,
      transcript,
      detectedLanguage,
      speakingRateWpm,
      speechMetrics,
      feedback: feedbackList.join(' '),
      feedbackList,
      tags,
      sourceModel: models.join('+'),
    };
  } catch (err) {
    return {
      configured: true,
      statusCode: 502,
      error: `Could not reach Sarvam AI service: ${err instanceof Error ? err.message : 'Unknown network error'}`,
    };
  }
}

const SARVAM_LANG_MAP: Record<string, string> = {
  english: 'en-IN',
  hindi: 'hi-IN',
  tamil: 'ta-IN',
  malayalam: 'ml-IN',
  kannada: 'kn-IN',
  marathi: 'mr-IN',
  bengali: 'bn-IN',
  telugu: 'te-IN',
  gujarati: 'gu-IN',
  punjabi: 'pa-IN',
  odia: 'od-IN',
  'en-in': 'en-IN',
  'hi-in': 'hi-IN',
  'ta-in': 'ta-IN',
  'ml-in': 'ml-IN',
  'kn-in': 'kn-IN',
  'mr-in': 'mr-IN',
  'bn-in': 'bn-IN',
  'te-in': 'te-IN',
  'gu-in': 'gu-IN',
  'pa-in': 'pa-IN',
};

export function toSarvamLangCode(lang?: string): string {
  if (!lang) return 'en-IN';
  const normalized = lang.trim().toLowerCase();
  return SARVAM_LANG_MAP[normalized] || 'en-IN';
}

export interface SarvamSimpleResult<T = Record<string, unknown>> {
  configured: boolean;
  ok: boolean;
  statusCode?: number;
  error?: string;
  data?: T;
}

/**
 * Mandatory Sarvam Prism moderation for user-generated text (bios, questions, answers, chat messages).
 * Requires SARVAM_API_KEY to be configured on the server; never fabricates approvals.
 */
export async function moderateTextWithSarvam(
  text: string,
  context = 'dating correspondence'
): Promise<SarvamSimpleResult<{ safe: boolean; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error:
        'Sarvam AI is mandatory on Choi Milo for safety moderation and voice intelligence. Configure SARVAM_API_KEY in server environment secrets.',
    };
  }
  const clean = text.trim();
  if (!clean) return { configured: true, ok: true, data: { safe: true, model: 'sarvam-prism' } };

  try {
    const res = await fetch('https://api.sarvam.ai/v2/systemone', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-prism',
        state: clean.slice(0, 2000),
        questions: {
          moderation: {
            type: 'choice',
            instructions: `Is this ${context} safe, kind, and free of harassment, threats, explicit sexual content, hate speech, or scams?`,
            criteria: {
              safe: 'Respectful, friendly, or normal dating correspondence',
              unsafe: 'Harassment, hate speech, explicit sexual content, threats, coercion, or spam',
            },
          },
        },
      }),
      signal: AbortSignal.timeout(15000),
    });

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: `Sarvam Prism safety moderation failed (HTTP ${res.status}).`,
      };
    }

    const json = (await res.json()) as {
      answers?: {
        moderation?: {
          choice?: string;
          probabilities?: Record<string, number>;
        };
      };
    };

    const mod = json.answers?.moderation;
    if (mod?.choice === 'unsafe' && (mod.probabilities?.unsafe ?? 0) >= 0.65) {
      return {
        configured: true,
        ok: false,
        statusCode: 422,
        error:
          'This text did not pass Sarvam Prism safety moderation. Please keep Choi Milo respectful and kind.',
      };
    }

    return { configured: true, ok: true, data: { safe: true, model: 'sarvam-prism' } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam Prism moderation: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Translate letters, transcripts, and prompts across Indian languages using Sarvam Mayura (`mayura:v1`).
 */
export async function translateWithSarvam(params: {
  text: string;
  targetLanguage: string;
  sourceLanguage?: string;
}): Promise<SarvamSimpleResult<{ translatedText: string; targetLanguageCode: string; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Sarvam AI translation requires SARVAM_API_KEY configured on the server.',
    };
  }

  const input = params.text.trim().slice(0, 1000);
  if (!input) {
    return { configured: true, ok: false, statusCode: 400, error: 'Text to translate is required.' };
  }

  const targetCode = toSarvamLangCode(params.targetLanguage);
  const sourceCode = params.sourceLanguage ? toSarvamLangCode(params.sourceLanguage) : 'auto';

  try {
    const res = await fetch('https://api.sarvam.ai/translate', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        input,
        source_language_code: sourceCode,
        target_language_code: targetCode,
        model: 'mayura:v1',
        mode: 'formal',
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: `Sarvam translation failed (HTTP ${res.status}). ${detail.slice(0, 160)}`,
      };
    }

    const json = (await res.json()) as { translated_text?: string };
    const translatedText = (json.translated_text || '').trim();
    if (!translatedText) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam translation returned an empty result.',
      };
    }

    return {
      configured: true,
      ok: true,
      data: { translatedText, targetLanguageCode: targetCode, model: 'mayura:v1' },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam translate: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Synthesize natural speech using Sarvam Bulbul TTS (`bulbul:v2`).
 */
export async function synthesizeSpeechWithSarvam(params: {
  text: string;
  targetLanguage?: string;
}): Promise<SarvamSimpleResult<{ audioDataUrl: string; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Sarvam AI voice playback requires SARVAM_API_KEY configured on the server.',
    };
  }

  const input = params.text.trim().slice(0, 500);
  if (!input) {
    return { configured: true, ok: false, statusCode: 400, error: 'Text is required for speech synthesis.' };
  }

  const targetCode = toSarvamLangCode(params.targetLanguage || 'English');

  try {
    const res = await fetch('https://api.sarvam.ai/text-to-speech', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        inputs: [input],
        target_language_code: targetCode,
        model: 'bulbul:v2',
        speaker: 'anushka',
        enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: `Sarvam Bulbul TTS failed (HTTP ${res.status}). ${detail.slice(0, 160)}`,
      };
    }

    const json = (await res.json()) as { audios?: string[] };
    const base64Audio = json.audios?.[0];
    if (!base64Audio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam TTS returned no audio payload.',
      };
    }

    return {
      configured: true,
      ok: true,
      data: { audioDataUrl: `data:audio/wav;base64,${base64Audio}`, model: 'bulbul:v2' },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam TTS: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Generate a warm, personalized icebreaker question using Sarvam 105B.
 */
export async function suggestIcebreakerWithSarvam(params: {
  sharedInterests?: string[];
  sharedLanguages?: string[];
  partnerBio?: string;
}): Promise<SarvamSimpleResult<{ question: string; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Sarvam AI icebreaker suggestions require SARVAM_API_KEY configured on the server.',
    };
  }

  try {
    const res = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-105b',
        temperature: 0.7,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Write ONE thoughtful, warm, open-ended question (under 140 characters) for two people who just matched on Choi Milo, an audio-first pen-pal dating app. Return strictly JSON: {"question": "..."}',
          },
          {
            role: 'user',
            content: JSON.stringify({
              sharedInterests: (params.sharedInterests || []).slice(0, 6),
              sharedLanguages: (params.sharedLanguages || []).slice(0, 4),
              partnerBio: (params.partnerBio || '').slice(0, 300),
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: `Sarvam 105B icebreaker failed (HTTP ${res.status}).`,
      };
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? (JSON.parse(raw) as { question?: string }) : {};
    const question = (parsed.question || '').trim().slice(0, 200);
    if (!question) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam 105B returned an empty question.',
      };
    }
    return { configured: true, ok: true, data: { question, model: 'sarvam-105b' } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not generate icebreaker with Sarvam: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Gently polish a member's written biography using Sarvam 105B without losing their authentic voice.
 */
export async function polishBioWithSarvam(params: {
  bio: string;
  interests?: string[];
  languages?: string[];
}): Promise<SarvamSimpleResult<{ bio: string; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Sarvam AI bio polish requires SARVAM_API_KEY configured on the server.',
    };
  }
  const clean = params.bio.trim().slice(0, 600);
  if (clean.length < 12) {
    return {
      configured: true,
      ok: false,
      statusCode: 400,
      error: 'Write at least a sentence before asking Sarvam AI to polish it.',
    };
  }

  try {
    const res = await fetch('https://api.sarvam.ai/v2/chat/completions', {
      method: 'POST',
      headers: {
        'api-subscription-key': apiKey,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({
        model: 'sarvam-105b',
        temperature: 0.4,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'Gently polish this short dating profile bio for warmth, clarity, and natural rhythm while keeping every real detail faithful to the author. Under 380 characters, no hashtags or emojis. Return strictly JSON: {"bio": "..."}',
          },
          {
            role: 'user',
            content: JSON.stringify({
              bio: clean,
              interests: (params.interests || []).slice(0, 8),
              languages: (params.languages || []).slice(0, 4),
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(20000),
    });

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: `Sarvam 105B bio polish failed (HTTP ${res.status}).`,
      };
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? (JSON.parse(raw) as { bio?: string }) : {};
    const bio = (parsed.bio || '').trim().slice(0, 500);
    if (!bio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam 105B returned an empty bio.',
      };
    }
    return { configured: true, ok: true, data: { bio, model: 'sarvam-105b' } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not polish bio with Sarvam: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

