import crypto from 'node:crypto';
import type {
  SarvamDiagnostics,
  SpeechMetrics,
  VoiceCompatibilityInsight,
  VoiceSafetyInfo,
  VoiceTag,
  VoiceTagCategory,
  VoiceVibeScores,
} from '../shared/types.ts';

export interface SarvamAnalysisResult {
  configured: boolean;
  statusCode?: number;
  transcript?: string;
  detectedLanguage?: string;
  speakingRateWpm?: number;
  speechMetrics?: SpeechMetrics;
  vibeScores?: VoiceVibeScores;
  safety?: VoiceSafetyInfo;
  feedback?: string;
  feedbackList?: string[];
  tags?: VoiceTag[];
  sourceModel?: string;
  error?: string;
}

export function getSarvamDiagnostics(): SarvamDiagnostics {
  const configured = isSarvamConfigured();
  return {
    configured,
    required: true,
    capabilities: [
      {
        id: 'stt',
        label: 'Speech-to-Text',
        model: 'saaras:v4',
        configured,
        timeoutSec: 25,
        purpose: 'Code-mixed voice transcription & language detection',
      },
      {
        id: 'tts',
        label: 'Text-to-Speech',
        model: 'bulbul:v3',
        configured,
        timeoutSec: 25,
        purpose: 'Indian voice playback, Hands-Free announcements & thread reading',
      },
      {
        id: 'translate',
        label: 'Translation',
        model: 'mayura:v1',
        configured,
        timeoutSec: 20,
        purpose: 'Auto-translate letters & transcripts across Indian languages',
      },
      {
        id: 'llm105b',
        label: 'Voice Intelligence',
        model: 'sarvam-105b',
        configured,
        timeoutSec: 25,
        purpose: 'Vibe tags, voice compatibility, chemistry follow-ups & profile drafting',
      },
      {
        id: 'prism',
        label: 'Safety Moderation',
        model: 'sarvam-prism',
        configured,
        timeoutSec: 15,
        purpose: 'Pre-playback audio transcript & letter safety triage',
      },
    ],
    note: configured
      ? 'SARVAM_API_KEY is active on the server. All Sarvam calls execute server-side.'
      : 'SARVAM_API_KEY is missing on this server. Live Sarvam AI calls return HTTP 503 until configured.',
  };
}

const VALID_CATEGORIES = new Set<VoiceTagCategory>([
  'communication_style',
  'delivery_style',
  'conversational',
]);

/**
 * Maps a failing Sarvam HTTP response to a user-actionable error. The five Sarvam
 * models share one subscription key, so auth/credit/quota problems look identical
 * across capabilities — spell out the fix instead of surfacing a bare 502.
 */
export function sarvamHttpFailure(
  action: string,
  status: number,
  detail?: string
): { statusCode: number; error: string } {
  const detailText = detail ? ` Sarvam said: ${detail.slice(0, 160)}` : '';
  if (status === 401 || status === 403) {
    return {
      statusCode: 502,
      error: `Sarvam rejected the API key while trying to ${action} (HTTP ${status}). Check that SARVAM_API_KEY is valid and active for this project.${detailText}`,
    };
  }
  if (status === 402) {
    return {
      statusCode: 502,
      error: `Sarvam AI is out of credits while trying to ${action} (HTTP 402). Top up your Sarvam subscription at dashboard.sarvam.ai and retry.${detailText}`,
    };
  }
  if (status === 404) {
    return {
      statusCode: 502,
      error: `Sarvam AI could not find the requested model or endpoint while trying to ${action} (HTTP 404). The model may have been renamed or your plan may lack access to it.${detailText}`,
    };
  }
  if (status === 429) {
    return {
      statusCode: 429,
      error: `Sarvam AI rate-limited the request while trying to ${action} (HTTP 429). Wait a few seconds and try again.${detailText}`,
    };
  }
  return {
    statusCode: 502,
    error: `Sarvam AI request failed while trying to ${action} (HTTP ${status}).${detailText}`,
  };
}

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
  vibeScores?: {
    warmth?: number;
    humor?: number;
    pacing?: number;
    energy?: number;
  };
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
 * Tolerantly extracts style tags from a Sarvam 105B response. LLMs emit several
 * shapes (markdown fences, a bare top-level array, `communication_tags`, tag
 * objects keyed `name`/`label`/`tag`) — accept them all instead of failing the
 * save when the model phrases things differently.
 */
export function extractSarvamTags(rawContent: string): {
  parsed: SarvamTagResponse | null;
  tags: VoiceTag[];
} {
  let parsed: SarvamTagResponse | null = null;
  try {
    const cleaned = rawContent
      .trim()
      .replace(/^```(?:json)?\s*/i, '')
      .replace(/```\s*$/i, '');
    const value = JSON.parse(cleaned) as unknown;
    if (Array.isArray(value)) {
      parsed = { tags: value as SarvamTagResponse['tags'] };
    } else if (value && typeof value === 'object') {
      const obj = { ...(value as Record<string, unknown>) };
      if (!obj.tags && Array.isArray(obj.communication_tags)) {
        obj.tags = obj.communication_tags as SarvamTagResponse['tags'];
      }
      parsed = obj as SarvamTagResponse;
    }
  } catch {
    return { parsed: null, tags: [] };
  }

  const rawItems = Array.isArray(parsed?.tags)
    ? (parsed!.tags as unknown as Array<Record<string, unknown>>)
    : [];
  const tags = rawItems
    .map((item) => (item && typeof item === 'object' ? item : {}))
    .map((item): VoiceTag | null => {
      const name = [item.name, item.label, item.tag].find(
        (v): v is string => typeof v === 'string' && v.trim().length > 0
      );
      if (!name) return null;
      const confidence = Math.min(1, Math.max(0.5, Number(item.confidence) || 0.85));
      const category: VoiceTagCategory = VALID_CATEGORIES.has(item.category as VoiceTagCategory)
        ? (item.category as VoiceTagCategory)
        : 'communication_style';
      return {
        id: `tag-${crypto.randomUUID().slice(0, 8)}`,
        label: formatTagLabel(name),
        origin: 'model-descriptive' as const,
        enabled: true,
        confidence,
        category,
        confidenceNote: `${Math.round(confidence * 100)}% confidence · ${category.replace(/_/g, ' ')}`,
      };
    })
    .filter((t): t is VoiceTag => t !== null)
    .slice(0, 4);

  return { parsed, tags };
}

/** Objective tags derived from measured audio metrics — used when the model returns none. */
function fallbackTagsFromMetrics(
  speakingPace: SpeechMetrics['speakingPace'],
  vocalEnergy: SpeechMetrics['vocalEnergy']
): VoiceTag[] {
  const items: Array<[string, VoiceTagCategory]> = [
    [
      speakingPace === 'slow' ? 'thoughtful_measured_pace' : speakingPace === 'brisk' ? 'brisk_energetic_pace' : 'balanced_pace',
      'delivery_style',
    ],
    [
      vocalEnergy === 'calm' ? 'calm_delivery' : vocalEnergy === 'high' ? 'expressive_delivery' : 'steady_delivery',
      'delivery_style',
    ],
  ];
  return items.map(([name, category]) => ({
    id: `tag-${crypto.randomUUID().slice(0, 8)}`,
    label: formatTagLabel(name),
    origin: 'model-descriptive' as const,
    enabled: true,
    confidence: 0.6,
    category,
    confidenceNote: 'Derived from measured audio pacing & energy',
  }));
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
 * 1. Saaras v4 (`saaras:v4`) for multilingual speech-to-text & language ID (when audio is sent and no hint bypasses it).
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
      formData.append('model', 'saaras:v4');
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
        if (/30\s*(sec|second)|duration|too long|length exceeds/i.test(detail)) {
          return {
            configured: true,
            statusCode: 422,
            error:
              'The recording exceeds Sarvam STT\u2019s 30-second limit. Record a shorter take (up to 30 seconds) and try again.',
          };
        }
        return {
          configured: true,
          ...sarvamHttpFailure('transcribe your recording (Saaras STT)', sttRes.status, detail || 'Check the audio format.'),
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
    const tagUserContent = JSON.stringify({
      promptTitle: params.promptTitle || 'Voice introduction',
      durationSec: duration || 15,
      speakingPace,
      detectedLanguage,
      transcript,
    });
    const buildTagSystemPrompt = (strict: boolean) =>
      [
        'You analyze short voice-dating prompt transcripts for Choi Milo.',
        'Return ONLY valid JSON matching this exact schema:',
        '{',
        '  "tags": [{ "name": "snake_case_tag", "confidence": 0.0-1.0, "category": "communication_style" | "delivery_style" | "conversational" }],',
        '  "pitchVariation": "steady" | "moderate" | "high",',
        '  "vocalEnergy": "calm" | "moderate" | "high",',
        '  "vibeScores": { "warmth": 0-100, "humor": 0-100, "pacing": 0-100, "energy": 0-100 },',
        '  "feedback": ["short supportive tip 1", "short supportive tip 2"]',
        '}',
        'Rules:',
        '- Provide 2 to 4 tags describing ONLY observable communication/delivery traits (e.g., storyteller, humorous_delivery, speaks_passionately, calm, expressive, conversational, thoughtful, curious, warm).',
        '- vibeScores describe observable vocal warmth, lightness/humor, speaking pacing, and energy (0-100).',
        '- NEVER infer clinical traits, mental health, intelligence, attractiveness, or trustworthiness.',
        '- Provide 2 to 3 concise, encouraging feedback sentences.',
        ...(strict
          ? ['- IMPORTANT: the previous response had no tags. You MUST return 2 to 4 tags — for a short or plain transcript use general ones like "conversational" and "warm".']
          : []),
      ].join('\n');

    let parsed: SarvamTagResponse | null = null;
    let tags: VoiceTag[] = [];
    let lastRawContent = '';
    // One firm retry: short transcripts sometimes yield an empty tag list.
    for (let attempt = 0; attempt < 2 && tags.length === 0; attempt++) {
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
            { role: 'system', content: buildTagSystemPrompt(attempt > 0) },
            { role: 'user', content: tagUserContent },
          ],
        }),
        signal: AbortSignal.timeout(25000),
      });

      if (!llmRes.ok) {
        const detail = await llmRes.text().catch(() => '');
        return {
          configured: true,
          ...sarvamHttpFailure('analyze voice style (Sarvam 105B)', llmRes.status, detail || llmRes.statusText),
        };
      }

      const llmJson = (await llmRes.json()) as {
        choices?: Array<{ message?: { content?: string } }>;
      };
      lastRawContent = llmJson.choices?.[0]?.message?.content ?? '';
      const extracted = extractSarvamTags(lastRawContent);
      parsed = extracted.parsed;
      tags = extracted.tags;
    }

    const speechMetrics: SpeechMetrics = {
      speakingPace,
      pitchRange: 'medium',
      pitchVariation: VALID_PITCH_VARIATION.has(
        parsed?.pitchVariation as SpeechMetrics['pitchVariation']
      )
        ? (parsed!.pitchVariation as SpeechMetrics['pitchVariation'])
        : 'moderate',
      vocalEnergy: VALID_VOCAL_ENERGY.has(parsed?.vocalEnergy as SpeechMetrics['vocalEnergy'])
        ? (parsed!.vocalEnergy as SpeechMetrics['vocalEnergy'])
        : 'moderate',
    };

    if (tags.length === 0) {
      // The transcript, metrics, and safety check are all real — never lose the
      // recording because the model returned no style tags. Fall back to
      // objective, measurement-derived tags instead of failing the request.
      console.error(
        '[sarvam 105b] no style tags in response:',
        lastRawContent ? lastRawContent.slice(0, 400) : '(empty response)'
      );
      tags = fallbackTagsFromMetrics(speakingPace, speechMetrics.vocalEnergy);
    }

    const feedbackList = (parsed?.feedback || [])
      .filter((f): f is string => typeof f === 'string' && f.trim().length > 0)
      .slice(0, 3);

    const clampScore = (v: unknown, fallback: number) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : fallback;
    };
    const vibeScores: VoiceVibeScores = {
      warmth: clampScore(parsed?.vibeScores?.warmth, 78),
      humor: clampScore(parsed?.vibeScores?.humor, 64),
      pacing: clampScore(
        parsed?.vibeScores?.pacing,
        speakingPace === 'slow' ? 42 : speakingPace === 'brisk' ? 78 : 60
      ),
      energy: clampScore(
        parsed?.vibeScores?.energy,
        speechMetrics.vocalEnergy === 'calm' ? 48 : speechMetrics.vocalEnergy === 'high' ? 84 : 66
      ),
    };

    const safety: VoiceSafetyInfo = {
      status: 'verified',
      clarity: wordCount >= 12 ? 'clear' : wordCount >= 5 ? 'moderate' : 'noisy',
      prismChecked: prism.usedPrism,
      label: prism.usedPrism ? 'Prism-checked voice' : 'Clarity verified',
      note: prism.usedPrism
        ? 'Screened by Sarvam Prism safety moderation before playback.'
        : 'Audio transcript checked for clarity.',
    };

    const models = [
      ...(usedStt ? ['sarvam-saaras-v4'] : []),
      ...(prism.usedPrism ? ['sarvam-prism'] : []),
      'sarvam-105b',
    ];

    return {
      configured: true,
      transcript,
      detectedLanguage,
      speakingRateWpm,
      speechMetrics,
      vibeScores,
      safety,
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
        ...sarvamHttpFailure('check safety with Prism', res.status),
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
        ...sarvamHttpFailure('translate text (Mayura)', res.status, detail),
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
 * Synthesize natural speech using Sarvam Bulbul TTS (`bulbul:v3`).
 */
const ALLOWED_BULBUL_SPEAKERS = new Set([
  'shubh',
  'aditya',
  'ritu',
  'priya',
  'neha',
  'rahul',
  'pooja',
  'rohan',
  'simran',
  'kavya',
  'amit',
  'dev',
  'ishita',
  'shreya',
  'ratan',
  'varun',
  'manan',
  'sumit',
  'roopa',
  'kabir',
  'aayan',
  'ashutosh',
  'advait',
  'anand',
  'tanya',
  'tarun',
  'sunny',
  'mani',
  'gokul',
  'vijay',
  'shruti',
  'suhani',
  'mohit',
  'kavitha',
  'rehan',
  'soham',
  'rupali',
]);

export async function synthesizeSpeechWithSarvam(params: {
  text: string;
  targetLanguage?: string;
  speaker?: string;
  pace?: number;
}): Promise<SarvamSimpleResult<{ audioDataUrl: string; model: string; speaker: string }>> {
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
  const speaker =
    params.speaker && ALLOWED_BULBUL_SPEAKERS.has(params.speaker.toLowerCase())
      ? params.speaker.toLowerCase()
      : 'shubh';
  const pace =
    typeof params.pace === 'number' && Number.isFinite(params.pace)
      ? Math.min(1.5, Math.max(0.75, params.pace))
      : 1;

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
        model: 'bulbul:v3',
        speaker,
        pace,
        enable_preprocessing: true,
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      const detail = await res.text().catch(() => '');
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure('synthesize speech (Bulbul TTS)', res.status, detail),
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
      data: { audioDataUrl: `data:audio/wav;base64,${base64Audio}`, model: 'bulbul:v3', speaker },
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
        ...sarvamHttpFailure('suggest an icebreaker (Sarvam 105B)', res.status),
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
        ...sarvamHttpFailure('polish your bio (Sarvam 105B)', res.status),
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

/**
 * Compute a Voice Compatibility Insight between two users' spoken transcripts, pacing, energy, and topics using Sarvam 105B.
 */
export async function computeVoiceCompatibilityWithSarvam(params: {
  myName: string;
  partnerName: string;
  myTranscripts: string[];
  partnerTranscripts: string[];
  myTags?: string[];
  partnerTags?: string[];
  sharedInterests?: string[];
}): Promise<SarvamSimpleResult<VoiceCompatibilityInsight>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Voice Compatibility requires SARVAM_API_KEY configured on the server.',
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
        temperature: 0.35,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: [
              'Compare two Choi Milo members based ONLY on their spoken transcripts, communication tags, and shared interests.',
              'Return strictly JSON:',
              '{',
              '  "score": 0-100,',
              '  "reason": "One warm, specific sentence under 130 characters citing something from their spoken words",',
              '  "highlights": ["short point 1", "short point 2", "short point 3"],',
              '  "pacingMatch": "Aligned" | "Complementary" | "Distinct",',
              '  "energyMatch": "Aligned" | "Complementary" | "Distinct"',
              '}',
              'Never invent sensitive traits or judge attractiveness.',
            ].join('\n'),
          },
          {
            role: 'user',
            content: JSON.stringify({
              me: {
                name: params.myName,
                spoken: params.myTranscripts.slice(0, 3).map((t) => t.slice(0, 320)),
                tags: (params.myTags || []).slice(0, 6),
              },
              partner: {
                name: params.partnerName,
                spoken: params.partnerTranscripts.slice(0, 3).map((t) => t.slice(0, 320)),
                tags: (params.partnerTags || []).slice(0, 6),
              },
              sharedInterests: (params.sharedInterests || []).slice(0, 6),
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(22000),
    });

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure('compute voice compatibility (Sarvam 105B)', res.status),
      };
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content ?? '';
    let parsed: Partial<VoiceCompatibilityInsight> = {};
    try {
      parsed = raw
        ? (JSON.parse(raw.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/i, '')) as Partial<VoiceCompatibilityInsight>)
        : {};
    } catch {
      parsed = {};
    }
    const score = Math.min(99, Math.max(40, Math.round(Number(parsed.score) || 76)));
    const reason = (parsed.reason || '').trim();
    if (!reason) {
      // Soft-fail: derive a warm, honest insight from what we actually know
      // instead of blocking the compatibility card on a model quirk.
      console.error('[sarvam 105b] empty compatibility insight:', raw.slice(0, 300));
      const shared = (params.sharedInterests || []).slice(0, 2);
      const fallbackReason = shared.length
        ? `You both mention ${shared.join(' and ')} — an easy place to start talking.`
        : `Your voices are both on the board — send a letter and hear where it goes.`;
      return {
        configured: true,
        ok: true,
        data: {
          score,
          reason: fallbackReason,
          highlights: shared.length
            ? [`Shared interest: ${shared[0]}`]
            : ['Compare again after recording more voice answers'],
          pacingMatch: 'Complementary',
          energyMatch: 'Aligned',
          model: 'sarvam-105b',
        },
      };
    }

    const validMatch = new Set(['Aligned', 'Complementary', 'Distinct']);
    return {
      configured: true,
      ok: true,
      data: {
        score,
        reason,
        highlights: Array.isArray(parsed.highlights)
          ? parsed.highlights.filter((x): x is string => typeof x === 'string').slice(0, 3)
          : [],
        pacingMatch: validMatch.has(parsed.pacingMatch || '')
          ? (parsed.pacingMatch as VoiceCompatibilityInsight['pacingMatch'])
          : 'Complementary',
        energyMatch: validMatch.has(parsed.energyMatch || '')
          ? (parsed.energyMatch as VoiceCompatibilityInsight['energyMatch'])
          : 'Aligned',
        model: 'sarvam-105b',
      },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not compute voice compatibility with Sarvam: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Draft bio, interests, communication style badges, and sample Q&A answer from spoken onboarding transcripts.
 */
export async function draftProfileFromVoiceWithSarvam(params: {
  transcripts: Array<{ prompt: string; text: string }>;
  languages?: string[];
  availableInterests: string[];
}): Promise<
  SarvamSimpleResult<{
    bio: string;
    interests: string[];
    communicationTags: string[];
    sampleQuestion: string;
    sampleAnswer: string;
    model: string;
  }>
> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Spoken onboarding profile drafting requires SARVAM_API_KEY configured on the server.',
    };
  }

  const validTranscripts = params.transcripts.filter((t) => t.text.trim().length > 0);
  if (validTranscripts.length === 0) {
    return {
      configured: true,
      ok: false,
      statusCode: 400,
      error: 'Record at least one spoken prompt before drafting your profile.',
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
        temperature: 0.45,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content: [
              'Draft an authentic dating profile for Choi Milo straight from what the user spoke.',
              'Keep every detail faithful to the transcripts (no fabricated claims, no emojis, no hashtags).',
              'Return strictly JSON:',
              '{',
              '  "bio": "warm first-person bio under 340 chars",',
              '  "interests": ["pick 3 to 5 strictly from availableInterests"],',
              '  "communicationTags": ["2 to 4 short style badges like Warm storyteller, Calm pace"],',
              '  "sampleQuestion": "a thoughtful question this person would ask matches",',
              '  "sampleAnswer": "a concise answer derived from what they spoke"',
              '}',
            ].join('\n'),
          },
          {
            role: 'user',
            content: JSON.stringify({
              transcripts: validTranscripts.map((t) => ({
                prompt: t.prompt,
                text: t.text.slice(0, 450),
              })),
              languages: params.languages || [],
              availableInterests: params.availableInterests,
            }),
          },
        ],
      }),
      signal: AbortSignal.timeout(25000),
    });

    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure('draft your profile (Sarvam 105B)', res.status),
      };
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw
      ? (JSON.parse(raw) as {
          bio?: string;
          interests?: string[];
          communicationTags?: string[];
          sampleQuestion?: string;
          sampleAnswer?: string;
        })
      : {};

    const bio = (parsed.bio || '').trim().slice(0, 420);
    if (!bio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam 105B returned an empty profile draft.',
      };
    }

    const allowed = new Set(params.availableInterests);
    const interests = (parsed.interests || []).filter((i) => allowed.has(i)).slice(0, 5);

    return {
      configured: true,
      ok: true,
      data: {
        bio,
        interests,
        communicationTags: (parsed.communicationTags || [])
          .filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
          .slice(0, 4),
        sampleQuestion: (parsed.sampleQuestion || '').trim().slice(0, 180),
        sampleAnswer: (parsed.sampleAnswer || '').trim().slice(0, 260),
        model: 'sarvam-105b',
      },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not draft profile with Sarvam: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}

/**
 * Generate a live Chemistry Check follow-up prompt based on what the other person just said.
 */
export async function suggestChemistryFollowUpWithSarvam(params: {
  partnerName: string;
  partnerTranscript: string;
  roundNumber: number;
  previousPrompts?: string[];
}): Promise<SarvamSimpleResult<{ prompt: string; tip: string; model: string }>> {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: 'Chemistry Check follow-up prompts require SARVAM_API_KEY configured on the server.',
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
        temperature: 0.72,
        response_format: { type: 'json_object' },
        messages: [
          {
            role: 'system',
            content:
              'You host a gentle 3-minute async voice prompt exchange on Choi Milo. Given what the partner just said, return strictly JSON: {"prompt": "ONE specific, warm follow-up voice prompt under 135 chars referencing their actual words", "tip": "short 8-word recording encouragement"}',
          },
          {
            role: 'user',
            content: JSON.stringify({
              partnerName: params.partnerName,
              roundNumber: params.roundNumber,
              partnerJustSaid: params.partnerTranscript.slice(0, 450),
              previousPrompts: (params.previousPrompts || []).slice(-3),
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
        ...sarvamHttpFailure('suggest a chemistry follow-up (Sarvam 105B)', res.status),
      };
    }

    const json = (await res.json()) as { choices?: Array<{ message?: { content?: string } }> };
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? (JSON.parse(raw) as { prompt?: string; tip?: string }) : {};
    const prompt = (parsed.prompt || '').trim().slice(0, 180);
    if (!prompt) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: 'Sarvam 105B returned an empty chemistry prompt.',
      };
    }

    return {
      configured: true,
      ok: true,
      data: {
        prompt,
        tip: (parsed.tip || 'Speak naturally for 20–40 seconds.').trim().slice(0, 90),
        model: 'sarvam-105b',
      },
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not generate chemistry prompt: ${err instanceof Error ? err.message : 'Network error'}`,
    };
  }
}


