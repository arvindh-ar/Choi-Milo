import { NextResponse } from "next/server";
import {
  addRecording,
  deleteRecording,
  getUserById,
  toggleRecordingTag,
} from "@/lib/store";
import { analyzeVoiceRecording } from "@/lib/voiceAnalysis";
import { VoiceRecording } from "@/lib/types";

export async function POST(req: Request) {
  const body = (await req.json()) as {
    userId: string;
    promptId: string;
    promptTitle: string;
    accompanyingText?: string;
    audioDataUrl?: string | null;
    durationSec: number;
    transcriptHint?: string;
  };

  const user = getUserById(body.userId);
  if (!user) {
    return NextResponse.json({ error: "User not found" }, { status: 404 });
  }

  const analysis = await analyzeVoiceRecording({
    transcriptHint: body.transcriptHint || body.accompanyingText,
    durationSec: body.durationSec || 15,
    languages: user.languages,
    promptTitle: body.promptTitle,
    audioBase64: body.audioDataUrl,
  });

  const rec: VoiceRecording = {
    id: `rec_${Date.now()}`,
    userId: body.userId,
    promptId: body.promptId,
    promptTitle: body.promptTitle,
    accompanyingText: body.accompanyingText,
    audioDataUrl: body.audioDataUrl || null,
    sampleSpeechText: analysis.transcript,
    durationSec: body.durationSec || 15,
    transcript: analysis.transcript,
    detectedLanguage: analysis.detectedLanguage,
    tags: analysis.tags,
    speechMetrics: analysis.speechMetrics,
    feedback: analysis.feedback,
    createdAt: new Date().toISOString(),
  };

  addRecording(rec);
  return NextResponse.json({ recording: rec, sourceModel: analysis.sourceModel });
}

export async function PATCH(req: Request) {
  const body = (await req.json()) as {
    recordingId: string;
    userId: string;
    tagName: string;
    enabled: boolean;
  };
  const updated = toggleRecordingTag(
    body.recordingId,
    body.userId,
    body.tagName,
    body.enabled
  );
  if (!updated) {
    return NextResponse.json({ error: "Recording not found" }, { status: 404 });
  }
  return NextResponse.json({ recording: updated });
}

export async function DELETE(req: Request) {
  const { searchParams } = new URL(req.url);
  const recordingId = searchParams.get("recordingId");
  const userId = searchParams.get("userId");
  if (!recordingId || !userId) {
    return NextResponse.json(
      { error: "recordingId and userId are required" },
      { status: 400 }
    );
  }
  const ok = deleteRecording(recordingId, userId);
  return NextResponse.json({ ok });
}
