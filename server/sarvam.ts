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
