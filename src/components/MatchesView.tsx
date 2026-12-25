"use client";

import React, { useState } from "react";
import {
  CheckCircle2,
  Eye,
  HeartHandshake,
  Lock,
  MessageCircle,
  Send,
  Sparkles,
} from "lucide-react";
import { AVATARS, CURATED_QUESTIONS } from "@/lib/constants";
import { MatchView } from "@/lib/types";
import AudioPlayer from "./AudioPlayer";

interface MatchesViewProps {
  viewerId: string;
  matches: MatchView[];
  onRefresh: () => void;
}

export default function MatchesView({
  viewerId,
  matches,
  onRefresh,
}: MatchesViewProps) {
  const [selectedMatchId, setSelectedMatchId] = useState<string | null>(
    matches[0]?.id || null
  );
  const [customQuestion, setCustomQuestion] = useState("");
  const [answerText, setAnswerText] = useState("");
  const [chatText, setChatText] = useState("");
  const [busy, setBusy] = useState(false);

  const activeMatch =
    matches.find((m) => m.id === selectedMatchId) || matches[0] || null;

  if (matches.length === 0) {
    return (
      <div className="rounded-3xl border border-white/10 bg-white/[0.04] p-10 text-center">
        <HeartHandshake className="mx-auto mb-3 h-10 w-10 text-fuchsia-400" />
        <h3 className="text-lg font-semibold text-white">No matches yet</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-white/60">
          Like someone in <strong>Discover</strong>, then switch to their
          persona in the top bar and like you back to trigger a mutual match!
        </p>
      </div>
    );
  }

  const handleSendQuestion = async (questionText: string) => {
    if (!activeMatch || !questionText.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/matches/${activeMatch.id}/questions`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senderId: viewerId,
          questionText: questionText.trim(),
        }),
      });
      setCustomQuestion("");
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSendAnswer = async () => {
    if (!activeMatch || !answerText.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/matches/${activeMatch.id}/questions`, {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          responderId: viewerId,
          answerText: answerText.trim(),
        }),
      });
      setAnswerText("");
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleSendMessage = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeMatch || !chatText.trim()) return;
    setBusy(true);
    try {
      await fetch(`/api/matches/${activeMatch.id}/messages`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          senderId: viewerId,
          messageType: "text",
          textContent: chatText.trim(),
        }),
      });
      setChatText("");
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const handleToggleMeet = async () => {
    if (!activeMatch) return;
    setBusy(true);
    try {
      await fetch(`/api/matches/${activeMatch.id}/meet`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          userId: viewerId,
          interested: !activeMatch.meetingState.myInterest,
        }),
      });
      onRefresh();
    } finally {
      setBusy(false);
    }
  };

  const avatar =
    AVATARS.find((a) => a.id === activeMatch.partner.avatarId) || AVATARS[0];

  const statusBadge =
    activeMatch.status === "unlocked"
      ? {
          label: "Conversation Unlocked",
          cls: "border-emerald-400/40 bg-emerald-500/15 text-emerald-200",
        }
      : activeMatch.status === "awaiting_answers"
      ? {
          label: "Awaiting Answers",
          cls: "border-amber-400/40 bg-amber-500/15 text-amber-200",
        }
      : {
          label: "Mutual Question Unlock",
          cls: "border-violet-400/40 bg-violet-500/15 text-violet-200",
        };

  return (
    <div className="grid gap-6 lg:grid-cols-[280px_1fr]">
      {/* Match List Sidebar */}
      <div className="space-y-2.5">
        <h3 className="px-1 text-xs font-semibold uppercase tracking-wider text-white/50">
          Your Matches ({matches.length})
        </h3>
        {matches.map((m) => {
          const av = AVATARS.find((a) => a.id === m.partner.avatarId) || AVATARS[0];
          const isSelected = activeMatch?.id === m.id;
          return (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMatchId(m.id)}
              className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${
                isSelected
                  ? "border-violet-400/50 bg-violet-500/15"
                  : "border-white/10 bg-white/[0.03] hover:bg-white/[0.06]"
              }`}
            >
              <div
                className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-gradient-to-br ${av.gradient} text-xl`}
              >
                {av.emoji}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-semibold text-white">
                  {m.partner.displayName}, {m.partner.age}
                </p>
                <p className="truncate text-xs text-white/55">
                  {m.meetingState.mutualReveal
                    ? "Photos unlocked!"
                    : m.status === "unlocked"
                    ? "Chat unlocked"
                    : "Mutual question step"}
                </p>
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Match Workspace */}
      {activeMatch && (
        <div className="space-y-5 rounded-3xl border border-white/15 bg-white/[0.04] p-6 backdrop-blur-md">
          {/* Partner Header */}
          <div className="flex flex-wrap items-center justify-between gap-4 border-b border-white/10 pb-4">
            <div className="flex items-center gap-3.5">
              {activeMatch.partner.revealedPhotoUrl ? (
                <img
                  src={activeMatch.partner.revealedPhotoUrl}
                  alt={activeMatch.partner.displayName}
                  className="h-16 w-16 rounded-2xl object-cover ring-2 ring-emerald-400/60"
                />
              ) : (
                <div
                  className={`flex h-16 w-16 items-center justify-center rounded-2xl bg-gradient-to-br ${avatar.gradient} text-3xl`}
                >
                  {avatar.emoji}
                </div>
              )}
              <div>
                <h2 className="text-xl font-bold text-white">
                  {activeMatch.partner.displayName}, {activeMatch.partner.age}
                </h2>
                <p className="text-xs text-white/60">
                  {activeMatch.partner.location} •{" "}
                  {activeMatch.partner.languages.join(", ")}
                </p>
              </div>
            </div>

            <span
              className={`rounded-full border px-3 py-1 text-xs font-medium ${statusBadge.cls}`}
            >
              {statusBadge.label}
            </span>
          </div>

          {/* Progressive Photo Reveal Banner */}
          <div className="rounded-2xl border border-white/10 bg-black/30 p-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="flex items-center gap-1.5 text-sm font-semibold text-white">
                  {activeMatch.meetingState.mutualReveal ? (
                    <>
                      <Eye className="h-4 w-4 text-emerald-400" />
                      Mutual Meeting Interest — Photos Unlocked!
                    </>
                  ) : (
                    <>
                      <Lock className="h-4 w-4 text-violet-300" />
                      Progressive Photo Reveal
                    </>
                  )}
                </p>
                <p className="mt-0.5 text-xs text-white/60">
                  {activeMatch.meetingState.mutualReveal
                    ? `You and ${activeMatch.partner.displayName} both expressed interest in meeting.`
                    : activeMatch.meetingState.myInterest
                    ? `Private interest sent. Waiting for ${activeMatch.partner.displayName} to also tap "I'd like to meet you".`
                    : `Tap "I'd like to meet you" privately. Photos unlock only if ${activeMatch.partner.displayName} selects it too.`}
                </p>
              </div>

              <button
                type="button"
                disabled={busy}
                onClick={handleToggleMeet}
                className={`rounded-xl px-4 py-2 text-xs font-semibold transition ${
                  activeMatch.meetingState.myInterest
                    ? "border border-emerald-400/50 bg-emerald-500/20 text-emerald-200"
                    : "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white shadow-md"
                }`}
              >
                {activeMatch.meetingState.myInterest
                  ? "✓ Interested in Meeting (Withdraw)"
                  : "I'd like to meet you"}
              </button>
            </div>

            {activeMatch.partner.revealedPhotoUrl && (
              <div className="mt-4 flex justify-center">
                <img
                  src={activeMatch.partner.revealedPhotoUrl}
                  alt={`${activeMatch.partner.displayName} unlocked photo`}
                  className="h-64 w-56 rounded-2xl object-cover shadow-2xl ring-2 ring-emerald-400/50"
                />
              </div>
            )}
          </div>

          {/* Step 1: Question Selection */}
          {!activeMatch.myQuestionSent ? (
            <div className="space-y-3 rounded-2xl border border-violet-400/25 bg-violet-500/10 p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
                <Sparkles className="h-4 w-4 text-violet-300" />
                Step 1: Pick a Question for {activeMatch.partner.displayName}
              </h3>
              <p className="text-xs text-white/65">
                Before messaging unlocks, both of you choose one question for
                each other and answer the one you receive.
              </p>

              <div className="grid gap-2 sm:grid-cols-2">
                {CURATED_QUESTIONS.map((q) => (
                  <button
                    key={q.id}
                    type="button"
                    disabled={busy}
                    onClick={() => handleSendQuestion(q.text)}
                    className="rounded-xl border border-white/10 bg-black/30 p-3 text-left text-xs text-white/85 transition hover:border-violet-400/50 hover:bg-violet-500/20"
                  >
                    <span className="mb-1 block text-[10px] font-semibold uppercase text-violet-300">
                      {q.category}
                    </span>
                    {q.text}
                  </button>
                ))}
              </div>

              <div className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="Or write your own custom question..."
                  className="flex-1 rounded-xl border border-white/15 bg-black/40 px-3.5 py-2 text-xs text-white outline-none focus:border-violet-400"
                />
                <button
                  type="button"
                  disabled={busy || !customQuestion.trim()}
                  onClick={() => handleSendQuestion(customQuestion)}
                  className="rounded-xl bg-white px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  Send
                </button>
              </div>
            </div>
          ) : (
            <div className="rounded-2xl border border-white/10 bg-black/25 p-4 text-xs">
              <p className="font-semibold text-violet-200">
                ✓ Question you asked {activeMatch.partner.displayName}:
              </p>
              <p className="mt-1 text-white/80">
                &ldquo;{activeMatch.myQuestionSent.questionText}&rdquo;
              </p>
              {activeMatch.myQuestionSent.status === "answered" ? (
                <p className="mt-2 rounded-lg bg-emerald-500/10 px-3 py-2 text-emerald-200">
                  <strong>{activeMatch.partner.displayName}&apos;s answer:</strong>{" "}
                  {activeMatch.myQuestionSent.answerText}
                </p>
              ) : (
                <p className="mt-1.5 text-white/45">
                  Waiting for {activeMatch.partner.displayName}&apos;s answer...
                </p>
              )}
            </div>
          )}

          {/* Step 2: Answer Received Question */}
          {activeMatch.partnerQuestionReceived ? (
            activeMatch.partnerQuestionReceived.status === "pending_answer" ? (
              <div className="space-y-3 rounded-2xl border border-amber-400/30 bg-amber-500/10 p-5">
                <h3 className="text-sm font-semibold text-amber-100">
                  Step 2: {activeMatch.partner.displayName} asked you:
                </h3>
                <p className="text-sm font-medium text-white">
                  &ldquo;{activeMatch.partnerQuestionReceived.questionText}&rdquo;
                </p>
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={answerText}
                    onChange={(e) => setAnswerText(e.target.value)}
                    placeholder="Type your answer to help unlock chat..."
                    className="flex-1 rounded-xl border border-white/15 bg-black/40 px-3.5 py-2.5 text-xs text-white outline-none focus:border-amber-400"
                  />
                  <button
                    type="button"
                    disabled={busy || !answerText.trim()}
                    onClick={handleSendAnswer}
                    className="rounded-xl bg-amber-400 px-4 py-2 text-xs font-semibold text-slate-950 disabled:opacity-40"
                  >
                    Submit Answer
                  </button>
                </div>
              </div>
            ) : (
              <div className="rounded-2xl border border-white/10 bg-black/25 p-4 text-xs">
                <p className="flex items-center gap-1.5 font-semibold text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  You answered {activeMatch.partner.displayName}&apos;s question:
                </p>
                <p className="mt-1 text-white/65">
                  Q: &ldquo;{activeMatch.partnerQuestionReceived.questionText}&rdquo;
                </p>
                <p className="mt-1 text-white/90">
                  A: {activeMatch.partnerQuestionReceived.answerText}
                </p>
              </div>
            )
          ) : (
            <div className="rounded-2xl border border-white/10 bg-black/20 p-4 text-xs text-white/55">
              Waiting for {activeMatch.partner.displayName} to pick a question for
              you... (Switch personas in the top bar to send theirs!)
            </div>
          )}

          {/* Step 3: Unlocked Messaging */}
          {activeMatch.status === "unlocked" && (
            <div className="space-y-3 rounded-2xl border border-emerald-400/25 bg-black/35 p-5">
              <h3 className="flex items-center gap-2 text-sm font-semibold text-emerald-200">
                <MessageCircle className="h-4 w-4" />
                Conversation Unlocked
              </h3>

              <div className="max-h-60 space-y-2.5 overflow-y-auto pr-1">
                {activeMatch.messages.length === 0 ? (
                  <p className="text-xs text-white/45">
                    Say hello! You&apos;ve both answered your mutual questions.
                  </p>
                ) : (
                  activeMatch.messages.map((msg) => {
                    const isMe = msg.senderId === viewerId;
                    return (
                      <div
                        key={msg.id}
                        className={`flex ${
                          isMe ? "justify-end" : "justify-start"
                        }`}
                      >
                        <div
                          className={`max-w-[78%] rounded-2xl px-4 py-2.5 text-xs ${
                            isMe
                              ? "bg-gradient-to-r from-violet-500 to-fuchsia-500 text-white"
                              : "bg-white/10 text-white/90"
                          }`}
                        >
                          {msg.messageType === "audio" && msg.audioDataUrl ? (
                            <AudioPlayer
                              audioDataUrl={msg.audioDataUrl}
                              durationSec={msg.durationSec || 10}
                            />
                          ) : (
                            msg.textContent
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>

              <form onSubmit={handleSendMessage} className="flex gap-2 pt-2">
                <input
                  type="text"
                  value={chatText}
                  onChange={(e) => setChatText(e.target.value)}
                  placeholder={`Message ${activeMatch.partner.displayName}...`}
                  className="flex-1 rounded-xl border border-white/15 bg-black/40 px-4 py-2.5 text-sm text-white outline-none focus:border-violet-400"
                />
                <button
                  type="submit"
                  disabled={busy || !chatText.trim()}
                  className="flex items-center gap-1.5 rounded-xl bg-white px-4 py-2.5 text-xs font-semibold text-slate-950 disabled:opacity-40"
                >
                  <Send className="h-3.5 w-3.5" />
                  Send
                </button>
              </form>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
