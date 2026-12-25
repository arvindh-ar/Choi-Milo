"use client";

import React, { useRef, useState } from "react";
import { Mic, Square, Sparkles, Trash2, Upload, CheckCircle2 } from "lucide-react";
import { RECORDING_PROMPTS } from "@/lib/constants";
import { VoiceRecording } from "@/lib/types";
import AudioPlayer from "./AudioPlayer";

interface VoiceRecorderProps {
  userId: string;
  recordings: VoiceRecording[];
  onRecordingAdded: () => void;
}

export default function VoiceRecorder({
  userId,
  recordings,
  onRecordingAdded,
}: VoiceRecorderProps) {
  const [selectedPromptId, setSelectedPromptId] = useState(
    RECORDING_PROMPTS[0].id
  );
  const [accompanyingText, setAccompanyingText] = useState("");
  const [transcriptHint, setTranscriptHint] = useState("");
  const [isRecording, setIsRecording] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [recordedDataUrl, setRecordedDataUrl] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lastResult, setLastResult] = useState<{
    recording: VoiceRecording;
    sourceModel: string;
  } | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const chunksRef = useRef<BlobPart[]>([]);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const activePrompt =
    RECORDING_PROMPTS.find((p) => p.id === selectedPromptId) ||
    RECORDING_PROMPTS[0];

  const startRecording = async () => {
    setError(null);
    setRecordedDataUrl(null);
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      chunksRef.current = [];
      recorder.ondataavailable = (e) => {
        if (e.data.size > 0) chunksRef.current.push(e.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(chunksRef.current, { type: "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = () => {
          setRecordedDataUrl(reader.result as string);
        };
        reader.readAsDataURL(blob);
        stream.getTracks().forEach((t) => t.stop());
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
      setSeconds(0);
      timerRef.current = setInterval(() => {
        setSeconds((s) => {
          if (s >= 59) {
            stopRecording();
            return 60;
          }
          return s + 1;
        });
      }, 1000);
    } catch {
      setError(
        "Microphone access unavailable—you can still type a sample speech script below to test AI voice tagging!"
      );
    }
  };

  const stopRecording = () => {
    if (mediaRecorderRef.current && isRecording) {
      mediaRecorderRef.current.stop();
    }
    setIsRecording(false);
    if (timerRef.current) {
      clearInterval(timerRef.current);
      timerRef.current = null;
    }
  };

  const handleUpload = async () => {
    if (!recordedDataUrl && !transcriptHint.trim()) {
      setError("Record an audio clip or enter a sample speech script first.");
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const res = await fetch("/api/recordings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId,
          promptId: activePrompt.id,
          promptTitle: activePrompt.title,
          accompanyingText: accompanyingText.trim() || undefined,
          audioDataUrl: recordedDataUrl,
          durationSec: Math.max(seconds, 12),
          transcriptHint: transcriptHint.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Upload failed");
      setLastResult(data);
      setRecordedDataUrl(null);
      setAccompanyingText("");
      setTranscriptHint("");
      setSeconds(0);
      onRecordingAdded();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to save recording");
    } finally {
      setSubmitting(false);
    }
  };

  const handleToggleTag = async (
    recordingId: string,
    tagName: string,
    enabled: boolean
  ) => {
    await fetch("/api/recordings", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ recordingId, userId, tagName, enabled }),
    });
    onRecordingAdded();
  };

  const handleDelete = async (recordingId: string) => {
    await fetch(
      `/api/recordings?recordingId=${encodeURIComponent(recordingId)}&userId=${encodeURIComponent(userId)}`,
      { method: "DELETE" }
    );
    onRecordingAdded();
  };

  return (
    <div className="space-y-6">
      {/* Studio Card */}
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-6 backdrop-blur-md">
        <div className="mb-4 flex items-center justify-between">
          <div>
            <h2 className="text-lg font-semibold text-white">Voice Studio</h2>
            <p className="text-sm text-white/60">
              Speak naturally—Sarvam AI analyzes observable communication style,
              never judgmental traits.
            </p>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-xs font-medium text-violet-200">
            <Sparkles className="h-3.5 w-3.5" />
            AI Tagging Ready
          </span>
        </div>

        {/* Prompt selector */}
        <label className="mb-2 block text-xs font-medium uppercase tracking-wider text-white/50">
          Choose a Prompt
        </label>
        <select
          value={selectedPromptId}
          onChange={(e) => setSelectedPromptId(e.target.value)}
          className="mb-2 w-full rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white outline-none focus:border-violet-400"
        >
          {RECORDING_PROMPTS.map((p) => (
            <option key={p.id} value={p.id} className="bg-slate-900">
              {p.title}
            </option>
          ))}
        </select>
        <p className="mb-5 text-xs text-white/50">{activePrompt.hint}</p>

        {/* Recorder controls */}
        <div className="mb-5 flex flex-col items-center justify-center rounded-2xl border border-dashed border-white/15 bg-black/30 p-6">
          <div className="mb-3 text-2xl font-bold tabular-nums text-white">
            00:{seconds.toString().padStart(2, "0")}
            <span className="ml-2 text-xs font-normal text-white/40">
              / 01:00 max
            </span>
          </div>

          {!isRecording ? (
            <button
              type="button"
              onClick={startRecording}
              className="flex items-center gap-2 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-violet-500/25 transition hover:scale-105"
            >
              <Mic className="h-4 w-4" />
              {recordedDataUrl ? "Re-record Clip" : "Start Recording"}
            </button>
          ) : (
            <button
              type="button"
              onClick={stopRecording}
              className="flex animate-pulse items-center gap-2 rounded-full bg-rose-500 px-6 py-3 text-sm font-semibold text-white shadow-lg shadow-rose-500/30"
            >
              <Square className="h-4 w-4 fill-current" />
              Stop Recording
            </button>
          )}

          {recordedDataUrl && (
            <div className="mt-4 w-full max-w-md">
              <AudioPlayer
                audioDataUrl={recordedDataUrl}
                durationSec={Math.max(seconds, 5)}
                label="Preview your recording"
              />
            </div>
          )}
        </div>

        <div className="grid gap-4 sm:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-white/60">
              Optional Written Context
            </label>
            <input
              type="text"
              value={accompanyingText}
              onChange={(e) => setAccompanyingText(e.target.value)}
              placeholder="e.g. Recorded during a late-night walk"
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white placeholder:text-white/30 outline-none focus:border-violet-400"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-white/60">
              Speech Script / Transcript Hint (optional for no-mic demo)
            </label>
            <input
              type="text"
              value={transcriptHint}
              onChange={(e) => setTranscriptHint(e.target.value)}
              placeholder="e.g. I love telling funny stories about road trips..."
              className="w-full rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-sm text-white placeholder:text-white/30 outline-none focus:border-violet-400"
            />
          </div>
        </div>

        {error && (
          <p className="mt-3 rounded-xl border border-amber-400/30 bg-amber-500/10 px-3.5 py-2 text-xs text-amber-200">
            {error}
          </p>
        )}

        <div className="mt-5 flex justify-end">
          <button
            type="button"
            disabled={submitting}
            onClick={handleUpload}
            className="flex items-center gap-2 rounded-xl bg-white px-5 py-2.5 text-sm font-semibold text-slate-950 transition hover:bg-violet-100 disabled:opacity-50"
          >
            <Upload className="h-4 w-4" />
            {submitting ? "Analyzing Voice..." : "Upload & Generate AI Tags"}
          </button>
        </div>

        {lastResult && (
          <div className="mt-4 rounded-2xl border border-emerald-400/30 bg-emerald-500/10 p-4 text-xs text-emerald-100">
            <div className="mb-1 flex items-center gap-1.5 font-semibold">
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              Analysis Complete ({lastResult.sourceModel})
            </div>
            <p className="text-emerald-100/80">
              Detected tags:{" "}
              {lastResult.recording.tags
                .map((t) => `${t.name} (${Math.round(t.confidence * 100)}%)`)
                .join(", ")}
            </p>
          </div>
        )}
      </div>

      {/* Existing Recordings & Speech Insights */}
      <div className="space-y-4">
        <h3 className="text-sm font-semibold uppercase tracking-wider text-white/60">
          Your Voice Clips & AI Insights ({recordings.length})
        </h3>
        {recordings.map((rec) => (
          <div
            key={rec.id}
            className="rounded-2xl border border-white/10 bg-white/[0.03] p-5"
          >
            <div className="mb-3 flex items-start justify-between gap-3">
              <div>
                <h4 className="font-medium text-white">{rec.promptTitle}</h4>
                {rec.accompanyingText && (
                  <p className="text-xs text-white/55">{rec.accompanyingText}</p>
                )}
              </div>
              <button
                type="button"
                onClick={() => handleDelete(rec.id)}
                className="rounded-lg p-1.5 text-white/40 transition hover:bg-rose-500/15 hover:text-rose-300"
                title="Delete recording"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>

            <AudioPlayer
              audioDataUrl={rec.audioDataUrl}
              sampleSpeechText={rec.sampleSpeechText}
              durationSec={rec.durationSec}
              label={`${rec.detectedLanguage} • ${rec.speechMetrics.speakingPace} pace`}
            />

            {/* Editable AI Tags */}
            <div className="mt-4">
              <p className="mb-2 text-[11px] font-medium uppercase tracking-wider text-white/45">
                AI Communication Tags (click to toggle visibility on your profile)
              </p>
              <div className="flex flex-wrap gap-2">
                {rec.tags.map((tag) => (
                  <button
                    key={tag.name}
                    type="button"
                    onClick={() =>
                      handleToggleTag(rec.id, tag.name, !tag.enabled)
                    }
                    className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                      tag.enabled
                        ? "border-violet-400/40 bg-violet-500/20 text-violet-100"
                        : "border-white/10 bg-white/5 text-white/40 line-through"
                    }`}
                  >
                    {tag.name.replace(/_/g, " ")} •{" "}
                    {Math.round(tag.confidence * 100)}%
                  </button>
                ))}
              </div>
            </div>

            {/* Constructive Speech Feedback */}
            {rec.feedback.length > 0 && (
              <div className="mt-3 rounded-xl bg-black/30 p-3 text-xs text-white/70">
                <span className="font-semibold text-violet-300">
                  Speech Confidence Notes:{" "}
                </span>
                {rec.feedback.join(" ")}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
