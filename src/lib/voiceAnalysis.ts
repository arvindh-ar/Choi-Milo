import { SpeechMetrics, VoiceTag } from "./types";

export interface VoiceAnalysisResult {
  transcript: string;
  detectedLanguage: string;
  tags: VoiceTag[];
  speechMetrics: SpeechMetrics;
  feedback: string[];
  sourceModel: string;
}

/**
 * Analyzes an uploaded voice recording using Sarvam AI (when SARVAM_API_KEY is set)
 * with a deterministic acoustic + heuristic fallback for offline hackathon demos.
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
  const { transcriptHint, durationSec, languages, promptTitle, audioBase64 } = params;
  const apiKey = process.env.SARVAM_API_KEY;

  let transcript = transcriptHint?.trim() || "";
  let detectedLanguage = languages[0] || "English";
  let sourceModel = "hearfirst-acoustic-heuristic-v1";

  // Attempt Sarvam AI Speech-to-Text if API key & audio are provided
  if (apiKey && audioBase64 && audioBase64.includes(",")) {
    try {
      const base64Data = audioBase64.split(",")[1];
      const buffer = Buffer.from(base64Data, "base64");
      const formData = new FormData();
      const blob = new Blob([buffer], { type: "audio/webm" });
      formData.append("file", blob, "recording.webm");
      formData.append("model", "saarika:v2");

      const sttRes = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
        },
        body: formData,
      });

      if (sttRes.ok) {
        const sttJson = (await sttRes.json()) as {
          transcript?: string;
          language_code?: string;
        };
        if (sttJson.transcript) {
          transcript = sttJson.transcript;
          sourceModel = "sarvam-saarika-v2";
        }
        if (sttJson.language_code) {
          detectedLanguage = sttJson.language_code;
        }
      }
    } catch {
      // Gracefully fall back to heuristic analysis
    }
  }

  if (!transcript) {
    transcript = `Recorded response to "${promptTitle}" (${durationSec}s).`;
  }

  const lower = transcript.toLowerCase();
  const wordCount = transcript.split(/\s+/).filter(Boolean).length;
  const wpm = durationSec > 0 ? Math.round((wordCount / durationSec) * 60) : 120;

  const speakingPace: SpeechMetrics["speakingPace"] =
    wpm < 105 ? "slow" : wpm > 155 ? "brisk" : "moderate";

  const hasHumor =
    /laugh|funny|joke|hilarious|meme|comedy|awkward|oops|haha/.test(lower);
  const hasStory =
    /remember|when i|one day|story|trip|decided|happened|suddenly/.test(lower);
  const hasQuestion = /\?/.test(transcript);
  const hasPassion =
    /love|obsessed|passion|hours|favorite|favourite|amazing|fascinat/.test(lower);
  const isCalm = /quiet|peace|slow|morning|tea|coffee|calm|book|rain/.test(lower);

  const tags: VoiceTag[] = [];

  if (hasStory) {
    tags.push({
      name: "storyteller",
      confidence: 0.91,
      category: "communication_style",
      enabled: true,
    });
  }
  if (hasHumor) {
    tags.push({
      name: "humorous_delivery",
      confidence: 0.86,
      category: "delivery_style",
      enabled: true,
    });
  }
  if (hasPassion) {
    tags.push({
      name: "speaks_passionately",
      confidence: 0.89,
      category: "delivery_style",
      enabled: true,
    });
  }
  if (isCalm) {
    tags.push({
      name: "calm",
      confidence: 0.84,
      category: "communication_style",
      enabled: true,
    });
  } else {
    tags.push({
      name: "expressive",
      confidence: 0.88,
      category: "communication_style",
      enabled: true,
    });
  }
  if (hasQuestion) {
    tags.push({
      name: "conversational",
      confidence: 0.83,
      category: "conversational",
      enabled: true,
    });
  } else if (tags.length < 3) {
    tags.push({
      name: "thoughtful",
      confidence: 0.81,
      category: "communication_style",
      enabled: true,
    });
  }

  const speechMetrics: SpeechMetrics = {
    speakingPace,
    pitchRange: "medium",
    pitchVariation: hasPassion || hasHumor ? "high" : "moderate",
    vocalEnergy: isCalm ? "calm" : hasPassion ? "high" : "moderate",
  };

  const feedback: string[] = [];
  if (durationSec < 12) {
    feedback.push("A slightly longer clip (20–30s) gives listeners more of your natural rhythm.");
  } else {
    feedback.push("Great clip length—long enough to convey warmth and personality.");
  }

  if (speakingPace === "brisk") {
    feedback.push("Your speaking pace was brisk; adding brief pauses between ideas can boost clarity.");
  } else if (speakingPace === "moderate") {
    feedback.push("Balanced, conversational pacing makes your voice easy to follow.");
  } else {
    feedback.push("Thoughtful, unhurried pacing gives your recording a calm presence.");
  }

  if (hasStory || hasHumor) {
    feedback.push("Expressive storytelling cues help listeners feel like they're in a real conversation.");
  }

  return {
    transcript,
    detectedLanguage,
    tags: tags.slice(0, 4),
    speechMetrics,
    feedback,
    sourceModel,
  };
}
