import { SpeechMetrics, VoiceTag } from "./types";

export interface VoiceAnalysisResult {
  transcript: string;
  detectedLanguage: string;
  tags: VoiceTag[];
  speechMetrics: SpeechMetrics;
  feedback: string[];
  sourceModel: string;
}

export class SarvamApiError extends Error {
  status: number;

  constructor(message: string, status = 502) {
    super(message);
    this.name = "SarvamApiError";
    this.status = status;
  }
}

const VALID_CATEGORIES = new Set<VoiceTag["category"]>([
  "communication_style",
  "delivery_style",
  "conversational",
]);
const VALID_PITCH_VARIATION = new Set<SpeechMetrics["pitchVariation"]>([
  "steady",
  "moderate",
  "high",
]);
const VALID_VOCAL_ENERGY = new Set<SpeechMetrics["vocalEnergy"]>([
  "calm",
  "moderate",
  "high",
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

/**
 * Optional fast safety/moderation check using Sarvam Prism (`sarvam-prism` via `/v2/systemone`).
 * Blocks clearly unsafe transcripts (422), while failing open if Prism is unavailable
 * since Prism is optional.
 */
async function checkSafetyWithPrism(
  apiKey: string,
  transcript: string
): Promise<boolean> {
  try {
    const res = await fetch("https://api.sarvam.ai/v2/systemone", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: "sarvam-prism",
        state: transcript,
        questions: {
          moderation: {
            type: "choice",
            instructions:
              "Is this voice-dating prompt transcript safe and respectful?",
            criteria: {
              safe: "Respectful, friendly, or normal dating conversation",
              unsafe:
                "Harassment, hate speech, explicit sexual content, threats, or spam",
            },
          },
        },
      }),
    });

    if (!res.ok) return false;

    const json = (await res.json()) as {
      answers?: {
        moderation?: {
          choice?: string;
          probabilities?: Record<string, number>;
        };
      };
    };

    const mod = json.answers?.moderation;
    if (
      mod?.choice === "unsafe" &&
      (mod.probabilities?.unsafe ?? 0) >= 0.7
    ) {
      throw new SarvamApiError(
        "Recording did not pass Sarvam Prism safety moderation. Please keep voice prompts respectful.",
        422
      );
    }
    return true;
  } catch (err) {
    if (err instanceof SarvamApiError) throw err;
    return false;
  }
}

/**
 * Analyzes an uploaded voice recording using Sarvam AI:
 * 1. Saaras v3 (`saaras:v3`) [compulsory for audio] for multilingual STT & language ID.
 * 2. Sarvam Prism (`sarvam-prism`) [optional] for fast safety/moderation triage.
 * 3. Sarvam 105B (`sarvam-105b` via `/v2/chat/completions`) [compulsory] for structured
 *    communication-style tagging and speaking feedback.
 *
 * Guardrail: Tags describe observable characteristics of the recording only—never
 * sensitive attributes, mental health, intelligence, or trustworthiness.
 */
export async function analyzeVoiceRecording(params: {
  transcriptHint?: string;
  durationSec: number;
  languages: string[];
  promptTitle: string;
  audioBase64?: string | null;
}): Promise<VoiceAnalysisResult> {
  const { transcriptHint, durationSec, languages, promptTitle, audioBase64 } =
    params;

  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    throw new SarvamApiError(
      "SARVAM_API_KEY is required. Please set it in .env.local to analyze voice recordings.",
      500
    );
  }

  let transcript = transcriptHint?.trim() || "";
  let detectedLanguage = languages[0] || "English";
  let usedStt = false;

  // 1. Transcribe audio with Sarvam Saaras v3 when audio is provided
  if (audioBase64 && audioBase64.includes(",")) {
    const [header, base64Data] = audioBase64.split(",");
    const mimeMatch = header.match(/data:([^;]+);/);
    const mimeType = mimeMatch ? mimeMatch[1] : "audio/webm";
    const ext = mimeType.includes("wav")
      ? "wav"
      : mimeType.includes("mp3") || mimeType.includes("mpeg")
        ? "mp3"
        : "webm";

    const buffer = Buffer.from(base64Data, "base64");
    const formData = new FormData();
    const blob = new Blob([buffer], { type: mimeType });
    formData.append("file", blob, `recording.${ext}`);
    formData.append("model", "saaras:v3");
    formData.append("mode", "transcribe");

    const sttRes = await fetch("https://api.sarvam.ai/speech-to-text", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
      },
      body: formData,
    });

    if (!sttRes.ok) {
      const errText = await sttRes.text().catch(() => "");
      throw new SarvamApiError(
        `Sarvam Saaras STT failed (${sttRes.status}): ${errText || sttRes.statusText}`,
        502
      );
    }

    const sttJson = (await sttRes.json()) as {
      transcript?: string;
      language_code?: string;
    };

    if (!sttJson.transcript?.trim()) {
      throw new SarvamApiError(
        "Sarvam Saaras STT returned an empty transcript. Please try recording again clearly.",
        422
      );
    }

    transcript = sttJson.transcript.trim();
    if (sttJson.language_code) {
      detectedLanguage = sttJson.language_code;
    }
    usedStt = true;
  }

  if (!transcript) {
    throw new SarvamApiError(
      "An audio recording or speech transcript is required for Sarvam AI analysis.",
      400
    );
  }

  // 2. Optional fast safety check with Sarvam Prism (/v2/systemone)
  const usedPrism = await checkSafetyWithPrism(apiKey, transcript);

  // Compute objective speaking pace (WPM) from duration & transcript
  const wordCount = transcript.split(/\s+/).filter(Boolean).length;
  const wpm = durationSec > 0 ? Math.round((wordCount / durationSec) * 60) : 120;
  const speakingPace: SpeechMetrics["speakingPace"] =
    wpm < 105 ? "slow" : wpm > 155 ? "brisk" : "moderate";

  // 2. Analyze communication style with Sarvam 105B (/v2/chat/completions)
  const llmRes = await fetch("https://api.sarvam.ai/v2/chat/completions", {
    method: "POST",
    headers: {
      "api-subscription-key": apiKey,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: "sarvam-105b",
      temperature: 0.3,
      response_format: { type: "json_object" },
      messages: [
        {
          role: "system",
          content: [
            "You analyze short voice-dating prompt transcripts for Choi Milo.",
            "Return ONLY valid JSON matching this exact schema:",
            "{",
            '  "tags": [{ "name": "snake_case_tag", "confidence": 0.0-1.0, "category": "communication_style" | "delivery_style" | "conversational" }],',
            '  "pitchVariation": "steady" | "moderate" | "high",',
            '  "vocalEnergy": "calm" | "moderate" | "high",',
            '  "feedback": ["short supportive tip 1", "short supportive tip 2"]',
            "}",
            "Rules:",
            "- Provide 2 to 4 tags describing ONLY observable communication/delivery traits (e.g., storyteller, humorous_delivery, speaks_passionately, calm, expressive, conversational, thoughtful, curious, warm).",
            "- NEVER infer clinical traits, mental health, intelligence, attractiveness, or trustworthiness.",
            "- Provide 2 to 3 concise, encouraging feedback sentences.",
          ].join("\n"),
        },
        {
          role: "user",
          content: JSON.stringify({
            promptTitle,
            durationSec,
            speakingPace,
            detectedLanguage,
            transcript,
          }),
        },
      ],
    }),
  });

  if (!llmRes.ok) {
    const errText = await llmRes.text().catch(() => "");
    throw new SarvamApiError(
      `Sarvam 105B analysis failed (${llmRes.status}): ${errText || llmRes.statusText}`,
      502
    );
  }

  const llmJson = (await llmRes.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const rawContent = llmJson.choices?.[0]?.message?.content;
  if (!rawContent) {
    throw new SarvamApiError(
      "Sarvam 105B returned an empty analysis response.",
      502
    );
  }

  let parsed: SarvamTagResponse;
  try {
    parsed = JSON.parse(rawContent) as SarvamTagResponse;
  } catch {
    throw new SarvamApiError(
      "Sarvam 105B returned invalid JSON for voice analysis.",
      502
    );
  }

  const tags: VoiceTag[] = (parsed.tags || [])
    .filter((t) => typeof t.name === "string" && t.name.trim().length > 0)
    .slice(0, 4)
    .map((t) => ({
      name: t.name!.trim().toLowerCase().replace(/\s+/g, "_"),
      confidence: Math.min(1, Math.max(0.5, Number(t.confidence) || 0.85)),
      category: VALID_CATEGORIES.has(t.category as VoiceTag["category"])
        ? (t.category as VoiceTag["category"])
        : "communication_style",
      enabled: true,
    }));

  if (tags.length === 0) {
    throw new SarvamApiError(
      "Sarvam 105B did not return any communication-style tags.",
      502
    );
  }

  const speechMetrics: SpeechMetrics = {
    speakingPace,
    pitchRange: "medium",
    pitchVariation: VALID_PITCH_VARIATION.has(
      parsed.pitchVariation as SpeechMetrics["pitchVariation"]
    )
      ? (parsed.pitchVariation as SpeechMetrics["pitchVariation"])
      : "moderate",
    vocalEnergy: VALID_VOCAL_ENERGY.has(
      parsed.vocalEnergy as SpeechMetrics["vocalEnergy"]
    )
      ? (parsed.vocalEnergy as SpeechMetrics["vocalEnergy"])
      : "moderate",
  };

  const feedback = (parsed.feedback || [])
    .filter((f): f is string => typeof f === "string" && f.trim().length > 0)
    .slice(0, 3);

  const models = [
    ...(usedStt ? ["sarvam-saaras-v3"] : []),
    ...(usedPrism ? ["sarvam-prism"] : []),
    "sarvam-105b",
  ];

  return {
    transcript,
    detectedLanguage,
    tags,
    speechMetrics,
    feedback,
    sourceModel: models.join("+"),
  };
}
