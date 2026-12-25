"use client";

import React, { useState } from "react";
import {
  Bookmark,
  Heart,
  Lock,
  MapPin,
  Sparkles,
  X,
} from "lucide-react";
import { AVATARS } from "@/lib/constants";
import { DiscoveryProfile, LikeActionType } from "@/lib/types";
import AudioPlayer from "./AudioPlayer";

interface DiscoveryViewProps {
  viewerId: string;
  profiles: DiscoveryProfile[];
  onActionComplete: (matchedPartnerName?: string) => void;
}

export default function DiscoveryView({
  viewerId,
  profiles,
  onActionComplete,
}: DiscoveryViewProps) {
  const [busyId, setBusyId] = useState<string | null>(null);

  const handleAction = async (
    target: DiscoveryProfile,
    action: LikeActionType
  ) => {
    setBusyId(target.id);
    try {
      const res = await fetch("/api/likes", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senderId: viewerId,
          receiverId: target.id,
          action,
        }),
      });
      const data = (await res.json()) as { matched?: boolean };
      onActionComplete(data.matched ? target.displayName : undefined);
    } finally {
      setBusyId(null);
    }
  };

  const logAudioEvent = (
    targetUserId: string,
    eventType: "full_listen" | "replay"
  ) => {
    fetch("/api/likes", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        senderId: viewerId,
        receiverId: targetUserId,
        eventType,
      }),
    }).catch(() => {});
  };

  if (profiles.length === 0) {
    return (
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-10 text-center">
        <Sparkles className="mx-auto mb-3 h-10 w-10 text-violet-400" />
        <h3 className="text-lg font-semibold text-white">
          You&apos;ve heard everyone matching your preferences!
        </h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-white/60">
          Switch personas in the top bar (e.g., to <strong>Meera</strong>) to
          see the other side of the match, or click <strong>Reset Demo</strong>{" "}
          to start fresh.
        </p>
      </div>
    );
  }

  const current = profiles[0];
  const avatar = AVATARS.find((a) => a.id === current.avatarId) || AVATARS[0];
  const allTags = Array.from(
    new Set(
      current.recordings.flatMap((r) =>
        r.tags.filter((t) => t.enabled).map((t) => t.name)
      )
    )
  );

  return (
    <div className="mx-auto max-w-2xl space-y-4">
      <div className="flex items-center justify-between text-xs text-white/50">
        <span>
          Showing {profiles.length} voice profile
          {profiles.length === 1 ? "" : "s"} ranked for you
        </span>
        <span className="inline-flex items-center gap-1 rounded-full border border-white/10 bg-white/5 px-2.5 py-1 text-white/70">
          <Lock className="h-3 w-3 text-violet-300" />
          Photos hidden until mutual meet consent
        </span>
      </div>

      {/* Main Audio-First Card */}
      <div className="overflow-hidden rounded-3xl border border-white/15 bg-gradient-to-b from-white/[0.07] to-white/[0.03] p-6 shadow-2xl backdrop-blur-xl">
        {/* Header with Avatar (No Photo) */}
        <div className="flex flex-wrap items-center gap-4">
          <div
            className={`flex h-20 w-20 items-center justify-center rounded-3xl bg-gradient-to-br ${avatar.gradient} text-4xl shadow-lg ring-4 ${avatar.ring}`}
          >
            {avatar.emoji}
          </div>
          <div className="flex-1">
            <div className="flex items-center gap-2.5">
              <h2 className="text-2xl font-bold text-white">
                {current.displayName}, {current.age}
              </h2>
              <span className="rounded-full bg-white/10 px-2.5 py-0.5 text-xs capitalize text-white/80">
                {current.gender}
              </span>
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-white/60">
              <span className="flex items-center gap-1">
                <MapPin className="h-3.5 w-3.5 text-violet-300" />
                {current.location}
              </span>
              <span>•</span>
              <span>Speaks {current.languages.join(", ")}</span>
            </div>
            {current.matchReasons.length > 0 && (
              <div className="mt-2 flex flex-wrap gap-1.5">
                {current.matchReasons.map((reason) => (
                  <span
                    key={reason}
                    className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-medium text-emerald-200"
                  >
                    <Sparkles className="h-3 w-3" />
                    {reason}
                  </span>
                ))}
              </div>
            )}
          </div>
        </div>

        {current.bio && (
          <p className="mt-4 rounded-2xl bg-black/25 px-4 py-3 text-sm text-white/80">
            &ldquo;{current.bio}&rdquo;
          </p>
        )}

        {/* AI Communication Style Tags */}
        {allTags.length > 0 && (
          <div className="mt-4">
            <p className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-white/45">
              AI-Observed Communication Style
            </p>
            <div className="flex flex-wrap gap-2">
              {allTags.map((tag) => (
                <span
                  key={tag}
                  className="rounded-full border border-violet-400/30 bg-violet-500/15 px-3 py-1 text-xs font-medium capitalize text-violet-100"
                >
                  {tag.replace(/_/g, " ")}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Voice Recordings */}
        <div className="mt-5 space-y-3">
          {current.recordings.map((rec) => (
            <div key={rec.id} className="space-y-1.5">
              <p className="text-xs font-semibold text-white/80">
                {rec.promptTitle}
              </p>
              <AudioPlayer
                audioDataUrl={rec.audioDataUrl}
                sampleSpeechText={rec.sampleSpeechText}
                durationSec={rec.durationSec}
                label={`${rec.detectedLanguage} • ${rec.speechMetrics.vocalEnergy} energy`}
                onComplete={() => logAudioEvent(current.id, "full_listen")}
                onReplay={() => logAudioEvent(current.id, "replay")}
              />
              {rec.accompanyingText && (
                <p className="pl-1 text-xs italic text-white/50">
                  Note: {rec.accompanyingText}
                </p>
              )}
            </div>
          ))}
        </div>

        {/* Interests */}
        {current.interests.length > 0 && (
          <div className="mt-5 flex flex-wrap gap-1.5">
            {current.interests.map((interest) => (
              <span
                key={interest}
                className="rounded-lg bg-white/5 px-2.5 py-1 text-xs text-white/60"
              >
                #{interest}
              </span>
            ))}
          </div>
        )}

        {/* Action Buttons */}
        <div className="mt-6 flex items-center justify-center gap-4 border-t border-white/10 pt-5">
          <button
            type="button"
            disabled={busyId === current.id}
            onClick={() => handleAction(current, "pass")}
            className="flex h-14 w-14 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/70 transition hover:border-rose-400/50 hover:bg-rose-500/15 hover:text-rose-300"
            title="Pass"
          >
            <X className="h-6 w-6" />
          </button>

          <button
            type="button"
            disabled={busyId === current.id}
            onClick={() => handleAction(current, "save")}
            className="flex h-12 w-12 items-center justify-center rounded-full border border-white/15 bg-white/5 text-white/70 transition hover:border-amber-400/50 hover:bg-amber-500/15 hover:text-amber-300"
            title="Save for later"
          >
            <Bookmark className="h-5 w-5" />
          </button>

          <button
            type="button"
            disabled={busyId === current.id}
            onClick={() => handleAction(current, "like")}
            className="flex h-14 items-center gap-2 rounded-full bg-gradient-to-r from-violet-500 to-fuchsia-500 px-8 font-semibold text-white shadow-lg shadow-fuchsia-500/25 transition hover:scale-105 active:scale-95"
          >
            <Heart className="h-5 w-5 fill-current" />
            Like Voice
          </button>
        </div>
      </div>
    </div>
  );
}
