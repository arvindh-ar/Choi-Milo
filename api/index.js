var __defProp = Object.defineProperty;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __esm = (fn, res) => function __init() {
  return fn && (res = (0, fn[__getOwnPropNames(fn)[0]])(fn = 0)), res;
};
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};

// shared/types.ts
var MAX_MEDIA_BYTES, CURATED_PROMPTS, INTEREST_OPTIONS;
var init_types = __esm({
  "shared/types.ts"() {
    MAX_MEDIA_BYTES = 680 * 1024;
    CURATED_PROMPTS = [
      "The way to my heart is...",
      "Something I could talk about forever...",
      "My ideal ordinary day looks like...",
      "Something people misunderstand about me...",
      "What makes me laugh?",
      "What I value most in a relationship...",
      "My most unusual interest...",
      "A little thing that makes me happy..."
    ];
    INTEREST_OPTIONS = [
      "Vinyl & Music",
      "Bookstores",
      "Rainy Caf\xE9s",
      "Anime & Ghibli",
      "Botany & Tea",
      "Architecture",
      "Film Photography",
      "Night Skies",
      "Baking Bread",
      "Handwritten Letters",
      "Indie Games",
      "Museum Walks",
      "Radio Dramas",
      "Sketching",
      "Travel Journals",
      "Cooking Together"
    ];
  }
});

// server/audioSynth.ts
function synthesizeDemoWav(options) {
  const sampleRate = 16e3;
  const totalSamples = Math.floor(sampleRate * options.durationSec);
  const dataSize = totalSamples * 2;
  const buffer = Buffer.alloc(44 + dataSize);
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(36 + dataSize, 4);
  buffer.write("WAVE", 8);
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16);
  buffer.writeUInt16LE(1, 20);
  buffer.writeUInt16LE(1, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(sampleRate * 2, 28);
  buffer.writeUInt16LE(2, 32);
  buffer.writeUInt16LE(16, 34);
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  const notes = [1, 1.125, 1.25, 1.333, 1.5, 1.25, 1.125, 1];
  let sumSq = 0;
  let quietCount = 0;
  let s = (options.seed * 9301 + 49297) % 233280;
  const nextRand = () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
  const phraseCount = 4 + options.seed % 3;
  const phraseLen = totalSamples / phraseCount;
  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const phraseIdx = Math.floor(i / phraseLen);
    const phrasePos = i % phraseLen / phraseLen;
    const isPause = phrasePos > 0.82 && phraseIdx < phraseCount - 1;
    const env = isPause ? 0.015 : Math.sin(Math.min(1, phrasePos / 0.82) * Math.PI) * (0.55 + 0.45 * Math.sin(2 * Math.PI * (2.6 + options.seed % 2 * 0.4) * t));
    const note = notes[(phraseIdx + options.seed) % notes.length];
    const vibrato = 1 + 8e-3 * Math.sin(2 * Math.PI * 5.2 * t);
    const freq = options.baseFreqHz * note * vibrato;
    const raw = 0.55 * Math.sin(2 * Math.PI * freq * t) + 0.22 * Math.sin(2 * Math.PI * freq * 2 * t) + 0.08 * Math.sin(2 * Math.PI * freq * 3 * t) + 0.02 * (nextRand() - 0.5);
    const sample = Math.max(-0.9, Math.min(0.9, raw * env * 0.35));
    const int16 = Math.round(sample * 32767);
    buffer.writeInt16LE(int16, 44 + i * 2);
    sumSq += sample * sample;
    if (Math.abs(sample) < 0.02) quietCount++;
  }
  const barCount = 36;
  const step = Math.floor(totalSamples / barCount);
  const waveformPeaks = [];
  for (let b = 0; b < barCount; b++) {
    let maxAmp = 0;
    const start = b * step;
    const end = Math.min(totalSamples, start + step);
    for (let j = start; j < end; j += 8) {
      const amp = Math.abs(buffer.readInt16LE(44 + j * 2)) / 32767;
      if (amp > maxAmp) maxAmp = amp;
    }
    waveformPeaks.push(Math.round(Math.min(1, maxAmp * 2.8) * 100) / 100);
  }
  const rmsLevel = Math.round(Math.sqrt(sumSq / totalSamples) * 1e3) / 1e3;
  const silenceRatio = Math.round(quietCount / totalSamples * 100) / 100;
  return {
    buffer,
    waveformPeaks,
    durationSec: options.durationSec,
    rmsLevel,
    silenceRatio
  };
}
function measureWavBuffer(buffer) {
  if (buffer.length < 44) return null;
  if (buffer.toString("ascii", 0, 4) !== "RIFF" || buffer.toString("ascii", 8, 12) !== "WAVE") {
    return null;
  }
  const channels = buffer.readUInt16LE(22) || 1;
  const sampleRate = buffer.readUInt32LE(24) || 16e3;
  const bitsPerSample = buffer.readUInt16LE(34) || 16;
  if (bitsPerSample !== 16) return null;
  const dataOffset = 44;
  const sampleCount = Math.floor((buffer.length - dataOffset) / (2 * channels));
  if (sampleCount <= 0) return null;
  let sumSq = 0;
  let quietCount = 0;
  const barCount = 36;
  const step = Math.max(1, Math.floor(sampleCount / barCount));
  const peaks = [];
  for (let b = 0; b < barCount; b++) {
    let maxAmp = 0;
    const start = b * step;
    const end = Math.min(sampleCount, start + step);
    for (let i = start; i < end; i++) {
      const bytePos = dataOffset + i * 2 * channels;
      if (bytePos + 1 >= buffer.length) break;
      const amp = Math.abs(buffer.readInt16LE(bytePos)) / 32768;
      if (amp > maxAmp) maxAmp = amp;
      sumSq += amp * amp;
      if (amp < 0.02) quietCount++;
    }
    peaks.push(Math.round(Math.min(1, maxAmp * 1.4) * 100) / 100);
  }
  return {
    durationSec: Math.round(sampleCount / sampleRate * 10) / 10,
    rmsLevel: Math.round(Math.sqrt(sumSq / sampleCount) * 1e3) / 1e3,
    silenceRatio: Math.round(quietCount / sampleCount * 100) / 100,
    waveformPeaks: peaks
  };
}
var init_audioSynth = __esm({
  "server/audioSynth.ts"() {
  }
});

// server/domain.ts
import crypto from "node:crypto";
function makePairKey(userId1, userId2) {
  return [userId1, userId2].sort().join("::");
}
function nowIso() {
  return (/* @__PURE__ */ new Date()).toISOString();
}
function computeAgeFromDob(dob) {
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return 0;
  const today = /* @__PURE__ */ new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || m === 0 && today.getDate() < parsed.getDate()) {
    age--;
  }
  return age;
}
function computeProfileCompletion(store, userId) {
  const user = store.users.find((u) => u.id === userId);
  if (!user) return 0;
  const checks = [
    Boolean(user.displayName.trim()),
    user.ageConfirmed18Plus && user.age >= 18,
    user.languages.length > 0,
    user.intentions.length > 0,
    user.interests.length >= 2,
    user.bio.trim().length >= 20,
    Boolean(user.avatarId),
    Boolean(user.privatePhotoPath),
    user.aiVoiceConsent,
    store.voiceRecordings.some((r) => r.userId === user.id && r.kind === "intro"),
    store.profileAnswers.some((a) => a.userId === user.id)
  ];
  const done = checks.filter(Boolean).length;
  return Math.round(done / checks.length * 100);
}
function toPublicProfile(store, user) {
  const voiceRecordings = store.voiceRecordings.filter((r) => r.userId === user.id && (r.kind === "intro" || r.kind === "question-answer" || r.kind === "prompt")).sort((a, b) => a.kind === "intro" ? -1 : b.kind === "intro" ? 1 : b.createdAt.localeCompare(a.createdAt));
  const answers = store.profileAnswers.filter((a) => a.userId === user.id && a.visibleInDiscovery).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  const communicationTags = Array.from(
    new Set(
      voiceRecordings.flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label))
    )
  );
  return {
    id: user.id,
    isDemo: user.isDemo,
    displayName: user.displayName,
    age: user.age,
    gender: user.gender,
    locationCity: user.preferences.showLocationInDiscovery ? user.locationCity : void 0,
    languages: [...user.languages],
    intentions: [...user.intentions],
    interests: [...user.interests],
    bio: user.bio,
    avatarId: user.avatarId,
    hasPrivatePhoto: Boolean(user.privatePhotoPath),
    communicationTags,
    voiceRecordings,
    answers,
    questionsToAsk: [...user.questionsToAsk],
    profileCompletion: computeProfileCompletion(store, user.id)
  };
}
function addMilestone(store, matchId, type, title, note) {
  const existing = store.milestones.find((m) => m.matchId === matchId && m.type === type);
  if (existing && type !== "connection_ended") return existing;
  const milestone = {
    id: `ms-${crypto.randomUUID().slice(0, 10)}`,
    matchId,
    type,
    title,
    note,
    createdAt: nowIso()
  };
  store.milestones.push(milestone);
  return milestone;
}
function recordEvent(store, params) {
  store.events.push({
    id: `ev-${crypto.randomUUID().slice(0, 10)}`,
    userId: params.userId,
    targetUserId: params.targetUserId,
    matchId: params.matchId,
    source: params.source,
    type: params.type,
    metadata: params.metadata,
    createdAt: nowIso()
  });
}
function recordDiscoveryAction(store, fromUserId, toUserId, action, source) {
  if (fromUserId === toUserId) {
    throw new DomainError("You cannot interact with your own profile.", 400);
  }
  const fromUser = store.users.find((u) => u.id === fromUserId);
  const toUser = store.users.find((u) => u.id === toUserId);
  if (!fromUser || !toUser) {
    throw new DomainError("Profile not found.", 404);
  }
  if (fromUser.blockedUserIds.includes(toUserId) || toUser.blockedUserIds.includes(fromUserId)) {
    throw new DomainError("This profile is unavailable.", 403);
  }
  if (action === "save") {
    const existingSaveIdx = store.swipes.findIndex(
      (s) => s.fromUserId === fromUserId && s.toUserId === toUserId && s.action === "save"
    );
    if (existingSaveIdx >= 0) {
      store.swipes.splice(existingSaveIdx, 1);
      return { matchCreated: false, saved: false };
    }
    store.swipes.push({
      id: `sw-${crypto.randomUUID().slice(0, 10)}`,
      fromUserId,
      toUserId,
      action: "save",
      source,
      createdAt: nowIso()
    });
    recordEvent(store, { userId: fromUserId, targetUserId: toUserId, source, type: "save" });
    return { matchCreated: false, saved: true };
  }
  const existingLikeOrPass = store.swipes.find(
    (s) => s.fromUserId === fromUserId && s.toUserId === toUserId && (s.action === "like" || s.action === "pass")
  );
  if (existingLikeOrPass) {
    existingLikeOrPass.action = action;
    existingLikeOrPass.source = source;
    existingLikeOrPass.createdAt = nowIso();
  } else {
    store.swipes.push({
      id: `sw-${crypto.randomUUID().slice(0, 10)}`,
      fromUserId,
      toUserId,
      action,
      source,
      createdAt: nowIso()
    });
  }
  recordEvent(store, { userId: fromUserId, targetUserId: toUserId, source, type: action });
  if (action !== "like") {
    return { matchCreated: false, saved: false };
  }
  const reciprocalLike = store.swipes.find(
    (s) => s.fromUserId === toUserId && s.toUserId === fromUserId && s.action === "like"
  );
  if (!reciprocalLike) {
    return { matchCreated: false, saved: false };
  }
  const pairKey = makePairKey(fromUserId, toUserId);
  const existingMatch = store.matches.find((m) => m.pairKey === pairKey);
  if (existingMatch) {
    if (!existingMatch.originSources.includes(source)) {
      existingMatch.originSources.push(source);
    }
    return { matchCreated: false, match: existingMatch, saved: false };
  }
  const [userAId, userBId] = [fromUserId, toUserId].sort();
  const originSources = Array.from(/* @__PURE__ */ new Set([reciprocalLike.source, source]));
  const match = {
    id: `m-${crypto.randomUUID().slice(0, 10)}`,
    pairKey,
    userAId,
    userBId,
    originSources,
    questionExchange: {
      conversationUnlocked: false
    },
    meetingInterest: {
      userAConsent: false,
      userBConsent: false,
      photosRevealed: false
    },
    stage: "intro",
    createdAt: nowIso()
  };
  store.matches.push(match);
  addMilestone(store, match.id, "introduced", "Introduced", `Discovered via ${originSources.join(" & ")}`);
  addMilestone(store, match.id, "matched", "Matched", "Two voices, one mutual connection.");
  recordEvent(store, {
    userId: fromUserId,
    targetUserId: toUserId,
    matchId: match.id,
    source,
    type: "match"
  });
  return { matchCreated: true, match, saved: false };
}
function getParticipantRole(match, userId) {
  if (match.userAId === userId) return "A";
  if (match.userBId === userId) return "B";
  throw new DomainError("You are not a participant in this match.", 403);
}
function submitExchangeQuestion(store, matchId, userId, questionText) {
  const clean = questionText.trim();
  if (clean.length < 6 || clean.length > 240) {
    throw new DomainError("Please enter a question between 6 and 240 characters.", 400);
  }
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError("Match not found.", 404);
  if (match.closedAt) throw new DomainError("This connection has been closed.", 409);
  const role = getParticipantRole(match, userId);
  if (role === "A") {
    match.questionExchange.questionFromA = clean;
  } else {
    match.questionExchange.questionFromB = clean;
  }
  return match;
}
function submitExchangeAnswer(store, matchId, userId, answer) {
  const text = (answer.text ?? "").trim();
  if (!text && !answer.voiceRecordingId) {
    throw new DomainError("Please provide a written answer, a voice answer, or both.", 400);
  }
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError("Match not found.", 404);
  if (match.closedAt) throw new DomainError("This connection has been closed.", 409);
  const role = getParticipantRole(match, userId);
  if (role === "A" && !match.questionExchange.questionFromB) {
    throw new DomainError("Waiting for their question before you can answer.", 409);
  }
  if (role === "B" && !match.questionExchange.questionFromA) {
    throw new DomainError("Waiting for their question before you can answer.", 409);
  }
  if (answer.voiceRecordingId) {
    const rec = store.voiceRecordings.find(
      (r) => r.id === answer.voiceRecordingId && r.userId === userId
    );
    if (!rec) {
      throw new DomainError("Referenced voice recording was not found.", 404);
    }
  }
  const submitted = {
    text,
    voiceRecordingId: answer.voiceRecordingId,
    submittedAt: nowIso()
  };
  if (role === "A") {
    match.questionExchange.answerByA = submitted;
  } else {
    match.questionExchange.answerByB = submitted;
  }
  const qe = match.questionExchange;
  if (qe.questionFromA && qe.questionFromB && qe.answerByA && qe.answerByB && !qe.conversationUnlocked) {
    qe.conversationUnlocked = true;
    qe.unlockedAt = nowIso();
    match.stage = "chat";
    addMilestone(store, match.id, "questions_exchanged", "Questions exchanged");
    addMilestone(
      store,
      match.id,
      "conversation_unlocked",
      "Conversation unlocked",
      "Both questions were thoughtfully answered."
    );
    recordEvent(store, { userId, matchId: match.id, type: "conversation_unlocked" });
  }
  return match;
}
function assertMessagingAllowed(store, matchId, userId) {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError("Match not found.", 404);
  getParticipantRole(match, userId);
  if (match.closedAt) {
    throw new DomainError("This connection has been closed.", 403);
  }
  const userA = store.users.find((u) => u.id === match.userAId);
  const userB = store.users.find((u) => u.id === match.userBId);
  if (userA?.blockedUserIds.includes(match.userBId) || userB?.blockedUserIds.includes(match.userAId)) {
    throw new DomainError("Messaging is unavailable for this connection.", 403);
  }
  if (!match.questionExchange.conversationUnlocked) {
    throw new DomainError(
      "Conversation is locked until both people ask and answer a question.",
      403
    );
  }
  return match;
}
function sendMessage(store, matchId, senderId, payload) {
  assertMessagingAllowed(store, matchId, senderId);
  let voiceAudioUrl;
  let voiceDurationSec;
  let waveformPeaks;
  if (payload.kind === "voice") {
    if (!payload.voiceRecordingId) {
      throw new DomainError("A voice recording is required for voice notes.", 400);
    }
    const rec = store.voiceRecordings.find(
      (r) => r.id === payload.voiceRecordingId && r.userId === senderId
    );
    if (!rec) {
      throw new DomainError("Voice recording not found.", 404);
    }
    voiceAudioUrl = rec.audioUrl;
    voiceDurationSec = rec.measured?.durationSec;
    waveformPeaks = rec.measured?.waveformPeaks;
  } else {
    const clean = (payload.text ?? "").trim();
    if (!clean) {
      throw new DomainError("Message cannot be empty.", 400);
    }
    if (clean.length > 2e3) {
      throw new DomainError("Message exceeds 2,000 character limit.", 400);
    }
  }
  const msg = {
    id: `msg-${crypto.randomUUID().slice(0, 10)}`,
    matchId,
    senderId,
    kind: payload.kind,
    text: (payload.text ?? "").trim(),
    voiceRecordingId: payload.voiceRecordingId,
    voiceAudioUrl,
    voiceDurationSec,
    waveformPeaks,
    createdAt: nowIso()
  };
  store.messages.push(msg);
  return msg;
}
function updateMeetingInterest(store, matchId, userId, consent) {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError("Match not found.", 404);
  if (match.closedAt) throw new DomainError("This connection has been closed.", 409);
  const role = getParticipantRole(match, userId);
  if (match.meetingInterest.photosRevealed && !consent) {
    throw new DomainError("Photos have already been mutually revealed. You may still close the connection at any time.", 409);
  }
  if (consent && !match.questionExchange.conversationUnlocked) {
    throw new DomainError("Complete the mutual question exchange before expressing interest to meet.", 403);
  }
  if (role === "A") {
    match.meetingInterest.userAConsent = consent;
    match.meetingInterest.userAConsentedAt = consent ? nowIso() : void 0;
  } else {
    match.meetingInterest.userBConsent = consent;
    match.meetingInterest.userBConsentedAt = consent ? nowIso() : void 0;
  }
  if (consent) {
    recordEvent(store, { userId, matchId: match.id, type: "photo_reveal_interest" });
  }
  if (match.meetingInterest.userAConsent && match.meetingInterest.userBConsent && !match.meetingInterest.photosRevealed) {
    match.meetingInterest.photosRevealed = true;
    match.meetingInterest.revealedAt = nowIso();
    if (match.stage === "intro" || match.stage === "chat") {
      match.stage = "reveal";
    }
    addMilestone(
      store,
      match.id,
      "photos_revealed",
      "Photos revealed",
      "Both of you independently chose to reveal photos."
    );
    recordEvent(store, { userId, matchId: match.id, type: "photos_revealed" });
  }
  return match;
}
function canAccessPrivatePhoto(store, matchId, requesterId, targetUserId) {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) return false;
  if (match.userAId !== requesterId && match.userBId !== requesterId) return false;
  if (match.userAId !== targetUserId && match.userBId !== targetUserId) return false;
  if (requesterId === targetUserId) return true;
  return Boolean(match.meetingInterest.photosRevealed);
}
function advanceChronicleStage(store, matchId, userId, stage, note) {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError("Match not found.", 404);
  getParticipantRole(match, userId);
  if (stage === "ended") {
    if (!match.closedAt) {
      match.closedAt = nowIso();
      match.closedByUserId = userId;
      match.closeReason = (note ?? "").trim() || "Ended privately without penalty.";
      match.stage = "ended";
      addMilestone(
        store,
        match.id,
        "connection_ended",
        "Connection ended",
        "Leaving a connection carries no penalty on Choi Milo."
      );
      if (match.meetingInterest.photosRevealed && match.meetingInterest.revealedAt) {
        const elapsedMs = Date.now() - new Date(match.meetingInterest.revealedAt).getTime();
        if (elapsedMs < 24 * 60 * 60 * 1e3) {
          const user = store.users.find((u) => u.id === userId);
          if (user) {
            user.postRevealExitCount = (user.postRevealExitCount ?? 0) + 1;
          }
        }
      }
    }
    return match;
  }
  if (match.closedAt) {
    throw new DomainError("This connection has already been closed.", 409);
  }
  if (stage === "continue") {
    match.stage = "continue";
    addMilestone(store, match.id, "chose_continue", "Chose to continue", note?.trim());
  } else if (stage === "date") {
    match.stage = "date";
    addMilestone(store, match.id, "chose_date", "Chose to date", note?.trim());
  }
  return match;
}
function blockUser(store, userId, targetUserId) {
  if (userId === targetUserId) throw new DomainError("Cannot block yourself.", 400);
  const user = store.users.find((u) => u.id === userId);
  if (!user) throw new DomainError("User not found.", 404);
  if (!user.blockedUserIds.includes(targetUserId)) {
    user.blockedUserIds.push(targetUserId);
  }
}
function submitReport(store, params) {
  if (params.reporterId === params.reportedUserId) {
    throw new DomainError("You cannot report your own account.", 400);
  }
  const reported = store.users.find((u) => u.id === params.reportedUserId);
  if (!reported) {
    throw new DomainError("Reported user not found.", 404);
  }
  const desc = params.description.trim();
  if (desc.length < 10) {
    throw new DomainError("Please provide at least 10 characters explaining what happened.", 400);
  }
  const patternFlagNote = reported.postRevealExitCount >= 3 ? "Pattern signal noted: multiple exits occurred shortly after photo reveal. This is NOT proof of misconduct and requires context and human review." : void 0;
  const report = {
    id: `rep-${crypto.randomUUID().slice(0, 10)}`,
    reporterId: params.reporterId,
    reportedUserId: params.reportedUserId,
    matchId: params.matchId,
    category: params.category,
    description: desc,
    messageIds: params.messageIds ?? [],
    evidenceNote: params.evidenceNote?.trim() || void 0,
    evidenceAttachmentPath: params.evidenceAttachmentPath,
    hasAttachment: Boolean(params.evidenceAttachmentPath),
    status: "submitted",
    patternFlagNote,
    createdAt: nowIso(),
    updatedAt: nowIso()
  };
  store.reports.push(report);
  return report;
}
function applyModerationDecision(store, params) {
  const moderator = store.users.find((u) => u.id === params.moderatorId);
  if (!moderator || moderator.role !== "moderator") {
    throw new DomainError("Moderator permissions required.", 403);
  }
  const report = store.reports.find((r) => r.id === params.reportId);
  if (!report) throw new DomainError("Report not found.", 404);
  const rationale = params.rationale.trim();
  if (rationale.length < 8) {
    throw new DomainError("Please document a clear moderation rationale.", 400);
  }
  if (params.decision !== "none" && !params.evidenceReviewed) {
    throw new DomainError(
      "Evidence and context must be reviewed before issuing a moderation consequence.",
      400
    );
  }
  report.status = params.status;
  report.updatedAt = nowIso();
  const target = store.users.find((u) => u.id === report.reportedUserId);
  if (target) {
    if (params.decision === "private_warning") target.moderationStatus = "warned";
    else if (params.decision === "account_restriction") target.moderationStatus = "restricted";
    else if (params.decision === "temp_suspension") target.moderationStatus = "suspended_temp";
    else if (params.decision === "perm_suspension" || params.decision === "red_card") {
      target.moderationStatus = "suspended_perm";
    }
  }
  const action = {
    id: `mod-${crypto.randomUUID().slice(0, 10)}`,
    reportId: report.id,
    targetUserId: report.reportedUserId,
    moderatorId: params.moderatorId,
    decision: params.decision,
    rationale,
    evidenceReviewed: params.evidenceReviewed,
    createdAt: nowIso()
  };
  store.moderationActions.push(action);
  return { report, action };
}
function submitReportAppeal(store, reportId, userId, appealText) {
  const report = store.reports.find((r) => r.id === reportId);
  if (!report) throw new DomainError("Report not found.", 404);
  if (report.reporterId !== userId && report.reportedUserId !== userId) {
    throw new DomainError("You do not have permission to appeal this report.", 403);
  }
  const clean = appealText.trim();
  if (clean.length < 10) {
    throw new DomainError("Please write at least 10 characters for your appeal.", 400);
  }
  report.appealText = clean;
  report.appealedAt = nowIso();
  report.status = "appealed";
  report.updatedAt = nowIso();
  return report;
}
function buildMatchSummary(store, match, viewerId) {
  const myRole = getParticipantRole(match, viewerId);
  const partnerId = myRole === "A" ? match.userBId : match.userAId;
  const partnerUser = store.users.find((u) => u.id === partnerId);
  const meUser = store.users.find((u) => u.id === viewerId);
  if (!partnerUser || !meUser) {
    throw new DomainError("Match participant missing.", 404);
  }
  const qe = match.questionExchange;
  const myQuestion = myRole === "A" ? qe.questionFromA : qe.questionFromB;
  const theirQuestion = myRole === "A" ? qe.questionFromB : qe.questionFromA;
  const myAnswer = myRole === "A" ? qe.answerByA : qe.answerByB;
  const theirAnswer = myRole === "A" ? qe.answerByB : qe.answerByA;
  let exchangeStatus = "unlocked";
  if (!qe.conversationUnlocked) {
    if (!myQuestion) exchangeStatus = "waiting_your_question";
    else if (!theirQuestion) exchangeStatus = "waiting_their_question";
    else if (!myAnswer) exchangeStatus = "waiting_your_answer";
    else exchangeStatus = "waiting_their_answer";
  }
  const conversationUnlocked = Boolean(qe.conversationUnlocked);
  const matchMessages = store.messages.filter((m) => m.matchId === match.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const milestones = store.milestones.filter((ms) => ms.matchId === match.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt));
  const myMeetConsent = myRole === "A" ? match.meetingInterest.userAConsent : match.meetingInterest.userBConsent;
  const theirMeetConsent = myRole === "A" ? match.meetingInterest.userBConsent : match.meetingInterest.userAConsent;
  return {
    match,
    partner: toPublicProfile(store, partnerUser),
    myRole,
    myQuestion,
    theirQuestion,
    myAnswer,
    theirAnswer,
    exchangeStatus,
    myMeetConsent,
    theirMeetConsent,
    // Previews must obey the same unlock gate as the message thread.
    lastMessage: conversationUnlocked ? matchMessages[matchMessages.length - 1] : void 0,
    milestones,
    // Strictly server-gated: NEVER include partnerPhotoUrl unless mutually revealed
    partnerPhotoUrl: match.meetingInterest.photosRevealed && partnerUser.privatePhotoPath ? `/api/matches/${match.id}/photos/${partnerUser.id}` : void 0,
    myPhotoUrl: meUser.privatePhotoPath ? `/api/me/photo` : void 0
  };
}
var DomainError;
var init_domain = __esm({
  "server/domain.ts"() {
    DomainError = class extends Error {
      constructor(message, statusCode = 400) {
        super(message);
        this.statusCode = statusCode;
      }
    };
  }
});

// server/mediaDataUrl.ts
function parseDataUrl(dataUrl, allowedMimes, maxBytes) {
  const match = /^data:([^;,]+(?:;[^;,]+)*);base64,([\s\S]+)$/.exec(dataUrl);
  if (!match) {
    throw new DomainError("Invalid media payload format.", 400);
  }
  const mime = match[1].split(";")[0].trim().toLowerCase();
  if (!allowedMimes.includes(mime)) {
    throw new DomainError(`Unsupported file type (${mime}).`, 400);
  }
  const buffer = Buffer.from(match[2], "base64");
  if (buffer.length === 0 || buffer.length > maxBytes) {
    const limitKb = Math.round(maxBytes / 1024);
    throw new DomainError(
      `File is too large (${Math.round(buffer.length / 1024)} KB). Uploads must stay under ${limitKb} KB \u2014 images are auto-compressed on upload, so try a shorter recording or a different photo.`,
      400
    );
  }
  return { buffer, mime };
}
var init_mediaDataUrl = __esm({
  "server/mediaDataUrl.ts"() {
    init_domain();
  }
});

// server/firebaseAdmin.ts
import fs from "node:fs";
import path from "node:path";
function readFirebaseFileConfig() {
  if (cachedFileConfig !== void 0) return cachedFileConfig;
  try {
    const cfgPath = path.resolve(process.cwd(), "firebase-applet-config.json");
    if (!fs.existsSync(cfgPath)) {
      cachedFileConfig = null;
      return null;
    }
    cachedFileConfig = JSON.parse(fs.readFileSync(cfgPath, "utf8"));
    return cachedFileConfig;
  } catch {
    cachedFileConfig = null;
    return null;
  }
}
function usableValue(value) {
  const trimmed = value?.trim() || "";
  if (!trimmed || trimmed === "remixed-project-id" || trimmed === "MY_FIREBASE_PROJECT_ID") {
    return null;
  }
  return trimmed;
}
function getFirebaseProjectId() {
  return usableValue(process.env.FIREBASE_PROJECT_ID) || usableValue(process.env.VITE_FIREBASE_PROJECT_ID) || usableValue(readFirebaseFileConfig()?.projectId);
}
function getFirestoreDatabaseId() {
  return usableValue(process.env.FIREBASE_FIRESTORE_DATABASE_ID) || usableValue(process.env.VITE_FIREBASE_FIRESTORE_DATABASE_ID) || usableValue(readFirebaseFileConfig()?.firestoreDatabaseId) || "(default)";
}
function getFirebaseTargetDiagnostics() {
  const projectId = getFirebaseProjectId() ?? "(unset)";
  let credentialProject = null;
  let credentialSubject = null;
  try {
    const serviceAccount = loadFirebaseServiceAccount();
    if (serviceAccount) {
      if (typeof serviceAccount.project_id === "string") {
        credentialProject = serviceAccount.project_id;
      }
      if (typeof serviceAccount.client_email === "string") {
        credentialSubject = serviceAccount.client_email.split("@").pop() ?? null;
      }
    }
  } catch {
    credentialSubject = "malformed";
  }
  return `project="${projectId}", database="${getFirestoreDatabaseId()}"` + (credentialProject && credentialProject !== projectId ? `, service-account-project="${credentialProject}"` : "") + (credentialSubject ? `, service-account="${credentialSubject}"` : ", service-account=unset");
}
function loadFirebaseServiceAccount() {
  const rawJson = usableValue(process.env.FIREBASE_SERVICE_ACCOUNT_JSON) || usableValue(process.env.FIREBASE_SERVICE_ACCOUNT_KEY);
  if (rawJson) {
    const normalized = rawJson.replace(/^'|'$/g, "");
    let parsed;
    try {
      parsed = JSON.parse(normalized);
    } catch (err) {
      throw new Error(
        `FIREBASE_SERVICE_ACCOUNT_JSON is not valid JSON (${err instanceof Error ? err.message : "parse error"}). Paste the raw service-account JSON as one line without surrounding double quotes.`
      );
    }
    if (typeof parsed.private_key === "string") {
      parsed.private_key = parsed.private_key.replace(/\\n/g, "\n");
    }
    return parsed;
  }
  const clientEmail = usableValue(process.env.FIREBASE_CLIENT_EMAIL);
  const privateKey = usableValue(process.env.FIREBASE_PRIVATE_KEY);
  if (clientEmail && privateKey) {
    const serviceAccount = {
      client_email: clientEmail,
      private_key: privateKey.replace(/\\n/g, "\n")
    };
    const projectId = getFirebaseProjectId();
    if (projectId) serviceAccount.project_id = projectId;
    return serviceAccount;
  }
  return null;
}
function hasFirebaseAdminDataCredentials() {
  try {
    if (loadFirebaseServiceAccount()) return true;
  } catch {
    return true;
  }
  return Boolean(usableValue(process.env.GOOGLE_APPLICATION_CREDENTIALS));
}
async function getFirebaseAdminApp() {
  const { getApp: getApp2, getApps, initializeApp, cert } = await import("firebase-admin/app");
  if (getApps().length) return getApp2();
  const projectId = getFirebaseProjectId();
  if (!projectId) {
    throw new Error("Firebase project configuration is missing or incomplete.");
  }
  const options = { projectId };
  const serviceAccount = loadFirebaseServiceAccount();
  if (serviceAccount) {
    options.credential = cert(serviceAccount);
  }
  return initializeApp(options);
}
async function getAdminFirestore() {
  const app2 = await getFirebaseAdminApp();
  const { getFirestore } = await import("firebase-admin/firestore");
  const databaseId = getFirestoreDatabaseId();
  return databaseId && databaseId !== "(default)" ? getFirestore(app2, databaseId) : getFirestore(app2);
}
var cachedFileConfig;
var init_firebaseAdmin = __esm({
  "server/firebaseAdmin.ts"() {
  }
});

// server/recommendation.ts
function intersectCaseInsensitive(a, b) {
  const bSet = new Set(b.map((x) => x.trim().toLowerCase()));
  return a.filter((x) => bSet.has(x.trim().toLowerCase()));
}
function getUserCommunicationTags(store, user) {
  const fromPrefs = user.preferences.communicationPreferences ?? [];
  const fromVoice = store.voiceRecordings.filter((r) => r.userId === user.id).flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label));
  return Array.from(/* @__PURE__ */ new Set([...fromPrefs, ...fromVoice]));
}
function isEligibleCandidate(store, viewer, candidate, options = {}) {
  if (candidate.id === viewer.id) return false;
  if (!candidate.ageConfirmed18Plus || candidate.age < 18) return false;
  if (candidate.role === "moderator" && !candidate.onboardingCompleted) return false;
  if (candidate.moderationStatus === "suspended_temp" || candidate.moderationStatus === "suspended_perm") {
    return false;
  }
  if (viewer.blockedUserIds.includes(candidate.id) || candidate.blockedUserIds.includes(viewer.id)) {
    return false;
  }
  if (viewer.preferences.genderPreferences.length > 0 && !viewer.preferences.genderPreferences.includes(candidate.gender)) {
    return false;
  }
  if (candidate.preferences.genderPreferences.length > 0 && !candidate.preferences.genderPreferences.includes(viewer.gender)) {
    return false;
  }
  if (candidate.age < viewer.preferences.minAge || candidate.age > viewer.preferences.maxAge) {
    return false;
  }
  if (viewer.age < candidate.preferences.minAge || viewer.age > candidate.preferences.maxAge) {
    return false;
  }
  if (options.excludeMatched) {
    const alreadyMatched = store.matches.some(
      (m) => m.userAId === viewer.id && m.userBId === candidate.id || m.userAId === candidate.id && m.userBId === viewer.id
    );
    if (alreadyMatched) return false;
  }
  if (options.excludePassed) {
    const alreadyPassed = store.swipes.some(
      (s) => s.fromUserId === viewer.id && s.toUserId === candidate.id && s.action === "pass"
    );
    if (alreadyPassed) return false;
  }
  return true;
}
function scoreCompatibility(store, viewer, candidate) {
  const weights = {
    languages: 0.28,
    interests: 0.24,
    intentions: 0.22,
    communication: 0.16,
    engagement: 0.1
  };
  const sharedLanguages = intersectCaseInsensitive(viewer.languages, candidate.languages);
  const sharedInterests = intersectCaseInsensitive(viewer.interests, candidate.interests);
  const sharedIntentions = intersectCaseInsensitive(viewer.intentions, candidate.intentions);
  const viewerComm = getUserCommunicationTags(store, viewer);
  const candidateComm = getUserCommunicationTags(store, candidate);
  const communicationOverlap = intersectCaseInsensitive(viewerComm, candidateComm);
  const langScore = viewer.languages.length === 0 ? 50 : Math.min(100, Math.round(sharedLanguages.length / Math.max(1, Math.min(2, viewer.languages.length)) * 100));
  const interestDenom = Math.max(1, Math.min(viewer.interests.length, candidate.interests.length, 4));
  const interestScore = Math.min(100, Math.round(sharedInterests.length / interestDenom * 100));
  const intentionScore = sharedIntentions.length > 0 ? Math.min(100, 75 + (sharedIntentions.length - 1) * 25) : 35;
  const commScore = communicationOverlap.length > 0 ? Math.min(100, 60 + communicationOverlap.length * 20) : 45;
  const completedListens = store.events.filter(
    (e) => e.type === "completed_listen" && (e.userId === viewer.id && e.targetUserId === candidate.id || e.userId === candidate.id && e.targetUserId === viewer.id)
  ).length;
  const candidateHasVoice = store.voiceRecordings.some((r) => r.userId === candidate.id);
  const engagementScore = Math.min(100, (candidateHasVoice ? 65 : 35) + completedListens * 20);
  const total = Math.round(
    langScore * weights.languages + interestScore * weights.interests + intentionScore * weights.intentions + commScore * weights.communication + engagementScore * weights.engagement
  );
  const parts = [];
  if (sharedLanguages.length > 0) {
    parts.push(
      `share ${sharedLanguages.length === 1 ? sharedLanguages[0] : `${sharedLanguages.length} languages (${sharedLanguages.slice(0, 2).join(", ")})`}`
    );
  }
  if (sharedInterests.length > 0) {
    parts.push(`both enjoy ${sharedInterests.slice(0, 2).join(" and ")}`);
  }
  if (sharedIntentions.length > 0) {
    parts.push(`aligned on ${sharedIntentions[0].replace(/-/g, " ")}`);
  }
  if (communicationOverlap.length > 0) {
    parts.push(`prefer ${communicationOverlap[0].toLowerCase()}`);
  }
  const explanation = parts.length > 0 ? `You ${parts.join(", ")}.` : "Suggested as a thoughtful counterpoint within your discovery preferences.";
  return {
    score: Math.max(10, Math.min(99, total)),
    sharedLanguages,
    sharedInterests,
    sharedIntentions,
    communicationOverlap,
    explanation,
    weights,
    subscores: {
      languages: langScore,
      interests: interestScore,
      intentions: intentionScore,
      communication: commScore,
      engagement: engagementScore
    }
  };
}
function getDiscoveryFeed(store, viewerId, source, options = {}) {
  const viewer = store.users.find((u) => u.id === viewerId);
  if (!viewer) return [];
  const savedSet = new Set(
    store.swipes.filter((s) => s.fromUserId === viewer.id && s.action === "save").map((s) => s.toUserId)
  );
  const likedSet = new Set(
    store.swipes.filter((s) => s.fromUserId === viewer.id && s.action === "like").map((s) => s.toUserId)
  );
  const candidates = store.users.filter(
    (candidate) => isEligibleCandidate(store, viewer, candidate, {
      excludeMatched: true,
      excludePassed: true
    })
  ).filter((candidate) => options.includeLiked ? true : !likedSet.has(candidate.id));
  const items = candidates.map((candidate) => {
    const profile = toPublicProfile(store, candidate);
    const compatibility = scoreCompatibility(store, viewer, candidate);
    return {
      ...profile,
      compatibility,
      isSaved: savedSet.has(candidate.id),
      source
    };
  });
  if (source === "letters") {
    return items.sort((a, b) => b.compatibility.score - a.compatibility.score);
  }
  return items.sort((a, b) => {
    if (a.isSaved !== b.isSaved) return a.isSaved ? -1 : 1;
    const compDiff = computeProfileCompletion(store, b.id) - computeProfileCompletion(store, a.id);
    if (compDiff !== 0) return compDiff;
    return a.displayName.localeCompare(b.displayName);
  });
}
var init_recommendation = __esm({
  "server/recommendation.ts"() {
    init_domain();
  }
});

// server/firebaseAuth.ts
function decodeUnverifiedJwtPayload(idToken) {
  try {
    const segment = idToken.split(".")[1];
    if (!segment) return null;
    return JSON.parse(Buffer.from(segment, "base64").toString("utf8"));
  } catch {
    return null;
  }
}
async function verifyFirebaseIdToken(idToken) {
  const app2 = await getFirebaseAdminApp();
  const { getAuth } = await import("firebase-admin/auth");
  try {
    const decoded = await getAuth(app2).verifyIdToken(idToken);
    return {
      uid: decoded.uid,
      email: decoded.email,
      emailVerified: Boolean(decoded.email_verified),
      phoneNumber: decoded.phone_number,
      name: typeof decoded.name === "string" ? decoded.name : void 0,
      signInProvider: decoded.firebase?.sign_in_provider
    };
  } catch (err) {
    const expectedProject = getFirebaseProjectId() ?? "(unset)";
    const claims = decodeUnverifiedJwtPayload(idToken);
    const tokenProject = typeof claims?.aud === "string" ? claims.aud : "(unreadable)";
    if (tokenProject !== expectedProject) {
      throw new Error(
        `Firebase project mismatch: your sign-in token belongs to project "${tokenProject}", but the server verifies against "${expectedProject}". Align VITE_FIREBASE_PROJECT_ID (client) with the server project and redeploy.`
      );
    }
    throw err;
  }
}
var init_firebaseAuth = __esm({
  "server/firebaseAuth.ts"() {
    init_firebaseAdmin();
  }
});

// server/sarvam.ts
import crypto2 from "node:crypto";
function getSarvamDiagnostics() {
  const configured = isSarvamConfigured();
  return {
    configured,
    required: true,
    capabilities: [
      {
        id: "stt",
        label: "Speech-to-Text",
        model: "saaras:v4",
        configured,
        timeoutSec: 25,
        purpose: "Code-mixed voice transcription & language detection"
      },
      {
        id: "tts",
        label: "Text-to-Speech",
        model: "bulbul:v3",
        configured,
        timeoutSec: 25,
        purpose: "Indian voice playback, Hands-Free announcements & thread reading"
      },
      {
        id: "translate",
        label: "Translation",
        model: "mayura:v1",
        configured,
        timeoutSec: 20,
        purpose: "Auto-translate letters & transcripts across Indian languages"
      },
      {
        id: "llm105b",
        label: "Voice Intelligence",
        model: "sarvam-105b",
        configured,
        timeoutSec: 25,
        purpose: "Vibe tags, voice compatibility, chemistry follow-ups & profile drafting"
      },
      {
        id: "prism",
        label: "Safety Moderation",
        model: "sarvam-prism",
        configured,
        timeoutSec: 15,
        purpose: "Pre-playback audio transcript & letter safety triage"
      }
    ],
    note: configured ? "SARVAM_API_KEY is active on the server. All Sarvam calls execute server-side." : "SARVAM_API_KEY is missing on this server. Live Sarvam AI calls return HTTP 503 until configured."
  };
}
function sarvamHttpFailure(action, status, detail) {
  const detailText = detail ? ` Sarvam said: ${detail.slice(0, 160)}` : "";
  if (status === 401 || status === 403) {
    return {
      statusCode: 502,
      error: `Sarvam rejected the API key while trying to ${action} (HTTP ${status}). Check that SARVAM_API_KEY is valid and active for this project.${detailText}`
    };
  }
  if (status === 402) {
    return {
      statusCode: 502,
      error: `Sarvam AI is out of credits while trying to ${action} (HTTP 402). Top up your Sarvam subscription at dashboard.sarvam.ai and retry.${detailText}`
    };
  }
  if (status === 404) {
    return {
      statusCode: 502,
      error: `Sarvam AI could not find the requested model or endpoint while trying to ${action} (HTTP 404). The model may have been renamed or your plan may lack access to it.${detailText}`
    };
  }
  if (status === 429) {
    return {
      statusCode: 429,
      error: `Sarvam AI rate-limited the request while trying to ${action} (HTTP 429). Wait a few seconds and try again.${detailText}`
    };
  }
  return {
    statusCode: 502,
    error: `Sarvam AI request failed while trying to ${action} (HTTP ${status}).${detailText}`
  };
}
function isSarvamConfigured() {
  return Boolean(process.env.SARVAM_API_KEY && process.env.SARVAM_API_KEY.trim().length > 0);
}
function formatTagLabel(rawName) {
  const cleaned = rawName.trim().replace(/[_-]+/g, " ").replace(/\s+/g, " ");
  if (!cleaned) return "";
  return cleaned.charAt(0).toUpperCase() + cleaned.slice(1).toLowerCase();
}
function extractSarvamTags(rawContent) {
  let parsed = null;
  try {
    const cleaned = rawContent.trim().replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "");
    const value = JSON.parse(cleaned);
    if (Array.isArray(value)) {
      parsed = { tags: value };
    } else if (value && typeof value === "object") {
      const obj = { ...value };
      if (!obj.tags && Array.isArray(obj.communication_tags)) {
        obj.tags = obj.communication_tags;
      }
      parsed = obj;
    }
  } catch {
    return { parsed: null, tags: [] };
  }
  const rawItems = Array.isArray(parsed?.tags) ? parsed.tags : [];
  const tags = rawItems.map((item) => item && typeof item === "object" ? item : {}).map((item) => {
    const name = [item.name, item.label, item.tag].find(
      (v) => typeof v === "string" && v.trim().length > 0
    );
    if (!name) return null;
    const confidence = Math.min(1, Math.max(0.5, Number(item.confidence) || 0.85));
    const category = VALID_CATEGORIES.has(item.category) ? item.category : "communication_style";
    return {
      id: `tag-${crypto2.randomUUID().slice(0, 8)}`,
      label: formatTagLabel(name),
      origin: "model-descriptive",
      enabled: true,
      confidence,
      category,
      confidenceNote: `${Math.round(confidence * 100)}% confidence \xB7 ${category.replace(/_/g, " ")}`
    };
  }).filter((t) => t !== null).slice(0, 4);
  return { parsed, tags };
}
function fallbackTagsFromMetrics(speakingPace, vocalEnergy) {
  const items = [
    [
      speakingPace === "slow" ? "thoughtful_measured_pace" : speakingPace === "brisk" ? "brisk_energetic_pace" : "balanced_pace",
      "delivery_style"
    ],
    [
      vocalEnergy === "calm" ? "calm_delivery" : vocalEnergy === "high" ? "expressive_delivery" : "steady_delivery",
      "delivery_style"
    ]
  ];
  return items.map(([name, category]) => ({
    id: `tag-${crypto2.randomUUID().slice(0, 8)}`,
    label: formatTagLabel(name),
    origin: "model-descriptive",
    enabled: true,
    confidence: 0.6,
    category,
    confidenceNote: "Derived from measured audio pacing & energy"
  }));
}
async function checkSafetyWithPrism(apiKey, transcript) {
  try {
    const res = await fetch("https://api.sarvam.ai/v2/systemone", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-prism",
        state: transcript,
        questions: {
          moderation: {
            type: "choice",
            instructions: "Is this voice-dating prompt transcript safe and respectful?",
            criteria: {
              safe: "Respectful, friendly, or normal dating conversation",
              unsafe: "Harassment, hate speech, explicit sexual content, threats, or spam"
            }
          }
        }
      }),
      signal: AbortSignal.timeout(15e3)
    });
    if (!res.ok) return { usedPrism: false };
    const json = await res.json();
    const mod = json.answers?.moderation;
    if (mod?.choice === "unsafe" && (mod.probabilities?.unsafe ?? 0) >= 0.7) {
      return {
        usedPrism: true,
        blockedMessage: "Recording did not pass Sarvam Prism safety moderation. Please keep voice prompts respectful."
      };
    }
    return { usedPrism: true };
  } catch {
    return { usedPrism: false };
  }
}
async function analyzeWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      statusCode: 503,
      error: "Sarvam AI voice analysis is not configured on this server. Set SARVAM_API_KEY in the server environment secrets to enable live transcription, safety triage, and communication-style tagging."
    };
  }
  let transcript = params.transcriptHint?.trim() || "";
  let detectedLanguage = params.languages?.[0] || "English";
  let usedStt = false;
  try {
    if (params.audioBuffer && params.audioBuffer.length > 0 && !transcript) {
      const formData = new FormData();
      const blob = new Blob([new Uint8Array(params.audioBuffer)], {
        type: params.mimeType || "audio/wav"
      });
      formData.append("file", blob, params.fileName || "recording.wav");
      formData.append("model", "saaras:v4");
      formData.append("mode", "transcribe");
      const sttRes = await fetch("https://api.sarvam.ai/speech-to-text", {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey
        },
        body: formData,
        signal: AbortSignal.timeout(25e3)
      });
      if (!sttRes.ok) {
        const detail = await sttRes.text().catch(() => "");
        if (/30\s*(sec|second)|duration|too long|length exceeds/i.test(detail)) {
          return {
            configured: true,
            statusCode: 422,
            error: "The recording exceeds Sarvam STT\u2019s 30-second limit. Record a shorter take (up to 30 seconds) and try again."
          };
        }
        return {
          configured: true,
          ...sarvamHttpFailure("transcribe your recording (Saaras STT)", sttRes.status, detail || "Check the audio format.")
        };
      }
      const sttJson = await sttRes.json();
      const sttText = (sttJson.transcript ?? "").trim();
      if (!sttText) {
        return {
          configured: true,
          statusCode: 422,
          error: "Sarvam Saaras STT returned an empty transcript. Try recording closer to the microphone or providing a transcript hint."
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
        error: "An audio recording or speech transcript hint is required for Sarvam AI analysis."
      };
    }
    const prism = await checkSafetyWithPrism(apiKey, transcript);
    if (prism.blockedMessage) {
      return {
        configured: true,
        statusCode: 422,
        error: prism.blockedMessage
      };
    }
    const wordCount = transcript.split(/\s+/).filter(Boolean).length;
    const duration = params.durationSec && params.durationSec > 0 ? params.durationSec : 0;
    const speakingRateWpm = duration >= 3 && wordCount > 0 ? Math.round(wordCount / duration * 60) : void 0;
    const paceRef = speakingRateWpm ?? 120;
    const speakingPace = paceRef < 105 ? "slow" : paceRef > 155 ? "brisk" : "moderate";
    const tagUserContent = JSON.stringify({
      promptTitle: params.promptTitle || "Voice introduction",
      durationSec: duration || 15,
      speakingPace,
      detectedLanguage,
      transcript
    });
    const buildTagSystemPrompt = (strict) => [
      "You analyze short voice-dating prompt transcripts for Choi Milo.",
      "Return ONLY valid JSON matching this exact schema:",
      "{",
      '  "tags": [{ "name": "snake_case_tag", "confidence": 0.0-1.0, "category": "communication_style" | "delivery_style" | "conversational" }],',
      '  "pitchVariation": "steady" | "moderate" | "high",',
      '  "vocalEnergy": "calm" | "moderate" | "high",',
      '  "vibeScores": { "warmth": 0-100, "humor": 0-100, "pacing": 0-100, "energy": 0-100 },',
      '  "feedback": ["short supportive tip 1", "short supportive tip 2"]',
      "}",
      "Rules:",
      "- Provide 2 to 4 tags describing ONLY observable communication/delivery traits (e.g., storyteller, humorous_delivery, speaks_passionately, calm, expressive, conversational, thoughtful, curious, warm).",
      "- vibeScores describe observable vocal warmth, lightness/humor, speaking pacing, and energy (0-100).",
      "- NEVER infer clinical traits, mental health, intelligence, attractiveness, or trustworthiness.",
      "- Provide 2 to 3 concise, encouraging feedback sentences.",
      ...strict ? ['- IMPORTANT: the previous response had no tags. You MUST return 2 to 4 tags \u2014 for a short or plain transcript use general ones like "conversational" and "warm".'] : []
    ].join("\n");
    let parsed = null;
    let tags = [];
    let lastRawContent = "";
    for (let attempt = 0; attempt < 2 && tags.length === 0; attempt++) {
      const llmRes = await fetch("https://api.sarvam.ai/v2/chat/completions", {
        method: "POST",
        headers: {
          "api-subscription-key": apiKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          model: "sarvam-105b",
          temperature: 0.3,
          response_format: { type: "json_object" },
          messages: [
            { role: "system", content: buildTagSystemPrompt(attempt > 0) },
            { role: "user", content: tagUserContent }
          ]
        }),
        signal: AbortSignal.timeout(25e3)
      });
      if (!llmRes.ok) {
        const detail = await llmRes.text().catch(() => "");
        return {
          configured: true,
          ...sarvamHttpFailure("analyze voice style (Sarvam 105B)", llmRes.status, detail || llmRes.statusText)
        };
      }
      const llmJson = await llmRes.json();
      lastRawContent = llmJson.choices?.[0]?.message?.content ?? "";
      const extracted = extractSarvamTags(lastRawContent);
      parsed = extracted.parsed;
      tags = extracted.tags;
    }
    const speechMetrics = {
      speakingPace,
      pitchRange: "medium",
      pitchVariation: VALID_PITCH_VARIATION.has(
        parsed?.pitchVariation
      ) ? parsed.pitchVariation : "moderate",
      vocalEnergy: VALID_VOCAL_ENERGY.has(parsed?.vocalEnergy) ? parsed.vocalEnergy : "moderate"
    };
    if (tags.length === 0) {
      console.error(
        "[sarvam 105b] no style tags in response:",
        lastRawContent ? lastRawContent.slice(0, 400) : "(empty response)"
      );
      tags = fallbackTagsFromMetrics(speakingPace, speechMetrics.vocalEnergy);
    }
    const feedbackList = (parsed?.feedback || []).filter((f) => typeof f === "string" && f.trim().length > 0).slice(0, 3);
    const clampScore = (v, fallback) => {
      const n = Number(v);
      return Number.isFinite(n) ? Math.min(100, Math.max(0, Math.round(n))) : fallback;
    };
    const vibeScores = {
      warmth: clampScore(parsed?.vibeScores?.warmth, 78),
      humor: clampScore(parsed?.vibeScores?.humor, 64),
      pacing: clampScore(
        parsed?.vibeScores?.pacing,
        speakingPace === "slow" ? 42 : speakingPace === "brisk" ? 78 : 60
      ),
      energy: clampScore(
        parsed?.vibeScores?.energy,
        speechMetrics.vocalEnergy === "calm" ? 48 : speechMetrics.vocalEnergy === "high" ? 84 : 66
      )
    };
    const safety = {
      status: "verified",
      clarity: wordCount >= 12 ? "clear" : wordCount >= 5 ? "moderate" : "noisy",
      prismChecked: prism.usedPrism,
      label: prism.usedPrism ? "Prism-checked voice" : "Clarity verified",
      note: prism.usedPrism ? "Screened by Sarvam Prism safety moderation before playback." : "Audio transcript checked for clarity."
    };
    const models = [
      ...usedStt ? ["sarvam-saaras-v4"] : [],
      ...prism.usedPrism ? ["sarvam-prism"] : [],
      "sarvam-105b"
    ];
    return {
      configured: true,
      transcript,
      detectedLanguage,
      speakingRateWpm,
      speechMetrics,
      vibeScores,
      safety,
      feedback: feedbackList.join(" "),
      feedbackList,
      tags,
      sourceModel: models.join("+")
    };
  } catch (err) {
    return {
      configured: true,
      statusCode: 502,
      error: `Could not reach Sarvam AI service: ${err instanceof Error ? err.message : "Unknown network error"}`
    };
  }
}
function toSarvamLangCode(lang) {
  if (!lang) return "en-IN";
  const normalized = lang.trim().toLowerCase();
  return SARVAM_LANG_MAP[normalized] || "en-IN";
}
async function moderateTextWithSarvam(text, context = "dating correspondence") {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Sarvam AI is mandatory on Choi Milo for safety moderation and voice intelligence. Configure SARVAM_API_KEY in server environment secrets."
    };
  }
  const clean = text.trim();
  if (!clean) return { configured: true, ok: true, data: { safe: true, model: "sarvam-prism" } };
  try {
    const res = await fetch("https://api.sarvam.ai/v2/systemone", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-prism",
        state: clean.slice(0, 2e3),
        questions: {
          moderation: {
            type: "choice",
            instructions: `Is this ${context} safe, kind, and free of harassment, threats, explicit sexual content, hate speech, or scams?`,
            criteria: {
              safe: "Respectful, friendly, or normal dating correspondence",
              unsafe: "Harassment, hate speech, explicit sexual content, threats, coercion, or spam"
            }
          }
        }
      }),
      signal: AbortSignal.timeout(15e3)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("check safety with Prism", res.status)
      };
    }
    const json = await res.json();
    const mod = json.answers?.moderation;
    if (mod?.choice === "unsafe" && (mod.probabilities?.unsafe ?? 0) >= 0.65) {
      return {
        configured: true,
        ok: false,
        statusCode: 422,
        error: "This text did not pass Sarvam Prism safety moderation. Please keep Choi Milo respectful and kind."
      };
    }
    return { configured: true, ok: true, data: { safe: true, model: "sarvam-prism" } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam Prism moderation: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function translateWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Sarvam AI translation requires SARVAM_API_KEY configured on the server."
    };
  }
  const input = params.text.trim().slice(0, 1e3);
  if (!input) {
    return { configured: true, ok: false, statusCode: 400, error: "Text to translate is required." };
  }
  const targetCode = toSarvamLangCode(params.targetLanguage);
  const sourceCode = params.sourceLanguage ? toSarvamLangCode(params.sourceLanguage) : "auto";
  try {
    const res = await fetch("https://api.sarvam.ai/translate", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        input,
        source_language_code: sourceCode,
        target_language_code: targetCode,
        model: "mayura:v1",
        mode: "formal"
      }),
      signal: AbortSignal.timeout(2e4)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("translate text (Mayura)", res.status, detail)
      };
    }
    const json = await res.json();
    const translatedText = (json.translated_text || "").trim();
    if (!translatedText) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam translation returned an empty result."
      };
    }
    return {
      configured: true,
      ok: true,
      data: { translatedText, targetLanguageCode: targetCode, model: "mayura:v1" }
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam translate: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function synthesizeSpeechWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Sarvam AI voice playback requires SARVAM_API_KEY configured on the server."
    };
  }
  const input = params.text.trim().slice(0, 500);
  if (!input) {
    return { configured: true, ok: false, statusCode: 400, error: "Text is required for speech synthesis." };
  }
  const targetCode = toSarvamLangCode(params.targetLanguage || "English");
  const speaker = params.speaker && ALLOWED_BULBUL_SPEAKERS.has(params.speaker.toLowerCase()) ? params.speaker.toLowerCase() : "shubh";
  const pace = typeof params.pace === "number" && Number.isFinite(params.pace) ? Math.min(1.5, Math.max(0.75, params.pace)) : 1;
  try {
    const res = await fetch("https://api.sarvam.ai/text-to-speech", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        inputs: [input],
        target_language_code: targetCode,
        model: "bulbul:v3",
        speaker,
        pace,
        enable_preprocessing: true
      }),
      signal: AbortSignal.timeout(25e3)
    });
    if (!res.ok) {
      const detail = await res.text().catch(() => "");
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("synthesize speech (Bulbul TTS)", res.status, detail)
      };
    }
    const json = await res.json();
    const base64Audio = json.audios?.[0];
    if (!base64Audio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam TTS returned no audio payload."
      };
    }
    return {
      configured: true,
      ok: true,
      data: { audioDataUrl: `data:audio/wav;base64,${base64Audio}`, model: "bulbul:v3", speaker }
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not reach Sarvam TTS: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function suggestIcebreakerWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Sarvam AI icebreaker suggestions require SARVAM_API_KEY configured on the server."
    };
  }
  try {
    const res = await fetch("https://api.sarvam.ai/v2/chat/completions", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        temperature: 0.7,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: 'Write ONE thoughtful, warm, open-ended question (under 140 characters) for two people who just matched on Choi Milo, an audio-first pen-pal dating app. Return strictly JSON: {"question": "..."}'
          },
          {
            role: "user",
            content: JSON.stringify({
              sharedInterests: (params.sharedInterests || []).slice(0, 6),
              sharedLanguages: (params.sharedLanguages || []).slice(0, 4),
              partnerBio: (params.partnerBio || "").slice(0, 300)
            })
          }
        ]
      }),
      signal: AbortSignal.timeout(2e4)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("suggest an icebreaker (Sarvam 105B)", res.status)
      };
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? JSON.parse(raw) : {};
    const question = (parsed.question || "").trim().slice(0, 200);
    if (!question) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam 105B returned an empty question."
      };
    }
    return { configured: true, ok: true, data: { question, model: "sarvam-105b" } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not generate icebreaker with Sarvam: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function polishBioWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Sarvam AI bio polish requires SARVAM_API_KEY configured on the server."
    };
  }
  const clean = params.bio.trim().slice(0, 600);
  if (clean.length < 12) {
    return {
      configured: true,
      ok: false,
      statusCode: 400,
      error: "Write at least a sentence before asking Sarvam AI to polish it."
    };
  }
  try {
    const res = await fetch("https://api.sarvam.ai/v2/chat/completions", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        temperature: 0.4,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: 'Gently polish this short dating profile bio for warmth, clarity, and natural rhythm while keeping every real detail faithful to the author. Under 380 characters, no hashtags or emojis. Return strictly JSON: {"bio": "..."}'
          },
          {
            role: "user",
            content: JSON.stringify({
              bio: clean,
              interests: (params.interests || []).slice(0, 8),
              languages: (params.languages || []).slice(0, 4)
            })
          }
        ]
      }),
      signal: AbortSignal.timeout(2e4)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("polish your bio (Sarvam 105B)", res.status)
      };
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? JSON.parse(raw) : {};
    const bio = (parsed.bio || "").trim().slice(0, 500);
    if (!bio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam 105B returned an empty bio."
      };
    }
    return { configured: true, ok: true, data: { bio, model: "sarvam-105b" } };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not polish bio with Sarvam: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function computeVoiceCompatibilityWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Voice Compatibility requires SARVAM_API_KEY configured on the server."
    };
  }
  try {
    const res = await fetch("https://api.sarvam.ai/v2/chat/completions", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        temperature: 0.35,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              "Compare two Choi Milo members based ONLY on their spoken transcripts, communication tags, and shared interests.",
              "Return strictly JSON:",
              "{",
              '  "score": 0-100,',
              '  "reason": "One warm, specific sentence under 130 characters citing something from their spoken words",',
              '  "highlights": ["short point 1", "short point 2", "short point 3"],',
              '  "pacingMatch": "Aligned" | "Complementary" | "Distinct",',
              '  "energyMatch": "Aligned" | "Complementary" | "Distinct"',
              "}",
              "Never invent sensitive traits or judge attractiveness."
            ].join("\n")
          },
          {
            role: "user",
            content: JSON.stringify({
              me: {
                name: params.myName,
                spoken: params.myTranscripts.slice(0, 3).map((t) => t.slice(0, 320)),
                tags: (params.myTags || []).slice(0, 6)
              },
              partner: {
                name: params.partnerName,
                spoken: params.partnerTranscripts.slice(0, 3).map((t) => t.slice(0, 320)),
                tags: (params.partnerTags || []).slice(0, 6)
              },
              sharedInterests: (params.sharedInterests || []).slice(0, 6)
            })
          }
        ]
      }),
      signal: AbortSignal.timeout(22e3)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("compute voice compatibility (Sarvam 105B)", res.status)
      };
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content ?? "";
    let parsed = {};
    try {
      parsed = raw ? JSON.parse(raw.replace(/^```(?:json)?\s*/i, "").replace(/```\s*$/i, "")) : {};
    } catch {
      parsed = {};
    }
    const score = Math.min(99, Math.max(40, Math.round(Number(parsed.score) || 76)));
    const reason = (parsed.reason || "").trim();
    if (!reason) {
      console.error("[sarvam 105b] empty compatibility insight:", raw.slice(0, 300));
      const shared = (params.sharedInterests || []).slice(0, 2);
      const fallbackReason = shared.length ? `You both mention ${shared.join(" and ")} \u2014 an easy place to start talking.` : `Your voices are both on the board \u2014 send a letter and hear where it goes.`;
      return {
        configured: true,
        ok: true,
        data: {
          score,
          reason: fallbackReason,
          highlights: shared.length ? [`Shared interest: ${shared[0]}`] : ["Compare again after recording more voice answers"],
          pacingMatch: "Complementary",
          energyMatch: "Aligned",
          model: "sarvam-105b"
        }
      };
    }
    const validMatch = /* @__PURE__ */ new Set(["Aligned", "Complementary", "Distinct"]);
    return {
      configured: true,
      ok: true,
      data: {
        score,
        reason,
        highlights: Array.isArray(parsed.highlights) ? parsed.highlights.filter((x) => typeof x === "string").slice(0, 3) : [],
        pacingMatch: validMatch.has(parsed.pacingMatch || "") ? parsed.pacingMatch : "Complementary",
        energyMatch: validMatch.has(parsed.energyMatch || "") ? parsed.energyMatch : "Aligned",
        model: "sarvam-105b"
      }
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not compute voice compatibility with Sarvam: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function draftProfileFromVoiceWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Spoken onboarding profile drafting requires SARVAM_API_KEY configured on the server."
    };
  }
  const validTranscripts = params.transcripts.filter((t) => t.text.trim().length > 0);
  if (validTranscripts.length === 0) {
    return {
      configured: true,
      ok: false,
      statusCode: 400,
      error: "Record at least one spoken prompt before drafting your profile."
    };
  }
  try {
    const res = await fetch("https://api.sarvam.ai/v2/chat/completions", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        temperature: 0.45,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: [
              "Draft an authentic dating profile for Choi Milo straight from what the user spoke.",
              "Keep every detail faithful to the transcripts (no fabricated claims, no emojis, no hashtags).",
              "Return strictly JSON:",
              "{",
              '  "bio": "warm first-person bio under 340 chars",',
              '  "interests": ["pick 3 to 5 strictly from availableInterests"],',
              '  "communicationTags": ["2 to 4 short style badges like Warm storyteller, Calm pace"],',
              '  "sampleQuestion": "a thoughtful question this person would ask matches",',
              '  "sampleAnswer": "a concise answer derived from what they spoke"',
              "}"
            ].join("\n")
          },
          {
            role: "user",
            content: JSON.stringify({
              transcripts: validTranscripts.map((t) => ({
                prompt: t.prompt,
                text: t.text.slice(0, 450)
              })),
              languages: params.languages || [],
              availableInterests: params.availableInterests
            })
          }
        ]
      }),
      signal: AbortSignal.timeout(25e3)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("draft your profile (Sarvam 105B)", res.status)
      };
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? JSON.parse(raw) : {};
    const bio = (parsed.bio || "").trim().slice(0, 420);
    if (!bio) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam 105B returned an empty profile draft."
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
        communicationTags: (parsed.communicationTags || []).filter((t) => typeof t === "string" && t.trim().length > 0).slice(0, 4),
        sampleQuestion: (parsed.sampleQuestion || "").trim().slice(0, 180),
        sampleAnswer: (parsed.sampleAnswer || "").trim().slice(0, 260),
        model: "sarvam-105b"
      }
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not draft profile with Sarvam: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
async function suggestChemistryFollowUpWithSarvam(params) {
  const apiKey = process.env.SARVAM_API_KEY?.trim();
  if (!apiKey) {
    return {
      configured: false,
      ok: false,
      statusCode: 503,
      error: "Chemistry Check follow-up prompts require SARVAM_API_KEY configured on the server."
    };
  }
  try {
    const res = await fetch("https://api.sarvam.ai/v2/chat/completions", {
      method: "POST",
      headers: {
        "api-subscription-key": apiKey,
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        model: "sarvam-105b",
        temperature: 0.72,
        response_format: { type: "json_object" },
        messages: [
          {
            role: "system",
            content: 'You host a gentle 3-minute async voice prompt exchange on Choi Milo. Given what the partner just said, return strictly JSON: {"prompt": "ONE specific, warm follow-up voice prompt under 135 chars referencing their actual words", "tip": "short 8-word recording encouragement"}'
          },
          {
            role: "user",
            content: JSON.stringify({
              partnerName: params.partnerName,
              roundNumber: params.roundNumber,
              partnerJustSaid: params.partnerTranscript.slice(0, 450),
              previousPrompts: (params.previousPrompts || []).slice(-3)
            })
          }
        ]
      }),
      signal: AbortSignal.timeout(2e4)
    });
    if (!res.ok) {
      return {
        configured: true,
        ok: false,
        ...sarvamHttpFailure("suggest a chemistry follow-up (Sarvam 105B)", res.status)
      };
    }
    const json = await res.json();
    const raw = json.choices?.[0]?.message?.content;
    const parsed = raw ? JSON.parse(raw) : {};
    const prompt = (parsed.prompt || "").trim().slice(0, 180);
    if (!prompt) {
      return {
        configured: true,
        ok: false,
        statusCode: 502,
        error: "Sarvam 105B returned an empty chemistry prompt."
      };
    }
    return {
      configured: true,
      ok: true,
      data: {
        prompt,
        tip: (parsed.tip || "Speak naturally for 20\u201340 seconds.").trim().slice(0, 90),
        model: "sarvam-105b"
      }
    };
  } catch (err) {
    return {
      configured: true,
      ok: false,
      statusCode: 502,
      error: `Could not generate chemistry prompt: ${err instanceof Error ? err.message : "Network error"}`
    };
  }
}
var VALID_CATEGORIES, VALID_PITCH_VARIATION, VALID_VOCAL_ENERGY, SARVAM_LANG_MAP, ALLOWED_BULBUL_SPEAKERS;
var init_sarvam = __esm({
  "server/sarvam.ts"() {
    VALID_CATEGORIES = /* @__PURE__ */ new Set([
      "communication_style",
      "delivery_style",
      "conversational"
    ]);
    VALID_PITCH_VARIATION = /* @__PURE__ */ new Set([
      "steady",
      "moderate",
      "high"
    ]);
    VALID_VOCAL_ENERGY = /* @__PURE__ */ new Set([
      "calm",
      "moderate",
      "high"
    ]);
    SARVAM_LANG_MAP = {
      english: "en-IN",
      hindi: "hi-IN",
      tamil: "ta-IN",
      malayalam: "ml-IN",
      kannada: "kn-IN",
      marathi: "mr-IN",
      bengali: "bn-IN",
      telugu: "te-IN",
      gujarati: "gu-IN",
      punjabi: "pa-IN",
      odia: "od-IN",
      "en-in": "en-IN",
      "hi-in": "hi-IN",
      "ta-in": "ta-IN",
      "ml-in": "ml-IN",
      "kn-in": "kn-IN",
      "mr-in": "mr-IN",
      "bn-in": "bn-IN",
      "te-in": "te-IN",
      "gu-in": "gu-IN",
      "pa-in": "pa-IN"
    };
    ALLOWED_BULBUL_SPEAKERS = /* @__PURE__ */ new Set([
      "shubh",
      "aditya",
      "ritu",
      "priya",
      "neha",
      "rahul",
      "pooja",
      "rohan",
      "simran",
      "kavya",
      "amit",
      "dev",
      "ishita",
      "shreya",
      "ratan",
      "varun",
      "manan",
      "sumit",
      "roopa",
      "kabir",
      "aayan",
      "ashutosh",
      "advait",
      "anand",
      "tanya",
      "tarun",
      "sunny",
      "mani",
      "gokul",
      "vijay",
      "shruti",
      "suhani",
      "mohit",
      "kavitha",
      "rehan",
      "soham",
      "rupali"
    ]);
  }
});

// server/demoVoiceAssets.generated.ts
var DEMO_VOICE_WAV_BASE64;
var init_demoVoiceAssets_generated = __esm({
  "server/demoVoiceAssets.generated.ts"() {
    DEMO_VOICE_WAV_BASE64 = {};
  }
});

// server/store.ts
import fs2 from "node:fs";
import path2 from "node:path";
function ensureDirs() {
  for (const dir of [DATA_DIR, AUDIO_DIR, PHOTOS_DIR, EVIDENCE_DIR]) {
    if (!fs2.existsSync(dir)) {
      fs2.mkdirSync(dir, { recursive: true });
    }
  }
}
function makeDemoPortraitSvg(params) {
  const { name, bg1, bg2, accent, hairColor, motif } = params;
  const decor = motif === "stars" ? `<circle cx="70" cy="70" r="3" fill="#EEE8DA" opacity="0.8"/><circle cx="330" cy="95" r="2.5" fill="#EEE8DA" opacity="0.7"/><path d="M295 60 l3 8 8 3 -8 3 -3 8 -3 -8 -8 -3 8 -3z" fill="#EEE8DA" opacity="0.8"/>` : motif === "botanical" ? `<path d="M55 340 Q85 280 120 265 M78 310 Q60 285 75 270 M92 292 Q115 275 110 255" stroke="${accent}" stroke-width="3" fill="none" stroke-linecap="round"/><circle cx="75" cy="268" r="7" fill="${accent}" opacity="0.75"/>` : motif === "music" ? `<path d="M310 95 v45 a10 10 0 1 1 -5 -8 v-30 l28 -8 v30 a10 10 0 1 1 -5 -8 v-24z" fill="#EEE8DA" opacity="0.65"/>` : motif === "coffee" ? `<path d="M60 88 q6 -14 0 -24 M76 86 q6 -14 0 -24" stroke="#EEE8DA" stroke-width="2.5" fill="none" opacity="0.55"/>` : motif === "books" ? `<rect x="52" y="340" width="90" height="16" rx="3" fill="${accent}" opacity="0.65"/><rect x="64" y="324" width="76" height="16" rx="3" fill="#EEE8DA" opacity="0.55"/>` : `<path d="M40 345 Q100 325 160 345 T280 345 T400 345" stroke="#EEE8DA" stroke-width="3" fill="none" opacity="0.4"/>`;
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
  <text x="200" y="425" font-family="Georgia, serif" font-size="16" fill="#EEE8DA" text-anchor="middle">${name} \xB7 Private Demo Photo</text>
</svg>`;
}
function getSeedMediaCache() {
  if (seedMediaCache) return seedMediaCache;
  const audio = /* @__PURE__ */ new Map();
  for (const [fileName, spec] of Object.entries(SEED_AUDIO_SPECS)) {
    const generatedBase64 = DEMO_VOICE_WAV_BASE64[fileName];
    const generatedWav = generatedBase64 ? Buffer.from(generatedBase64, "base64") : null;
    const measured = generatedWav ? measureWavBuffer(generatedWav) : null;
    if (generatedWav && measured) {
      audio.set(fileName, {
        buffer: generatedWav,
        durationSec: measured.durationSec,
        rmsLevel: measured.rmsLevel,
        silenceRatio: measured.silenceRatio,
        waveformPeaks: measured.waveformPeaks
      });
      continue;
    }
    const wav = synthesizeDemoWav(spec);
    audio.set(fileName, {
      buffer: wav.buffer,
      durationSec: wav.durationSec,
      rmsLevel: wav.rmsLevel,
      silenceRatio: wav.silenceRatio,
      waveformPeaks: wav.waveformPeaks
    });
  }
  const photos = /* @__PURE__ */ new Map();
  for (const [fileName, params] of Object.entries(SEED_PORTRAIT_SPECS)) {
    photos.set(fileName, Buffer.from(makeDemoPortraitSvg(params), "utf8"));
  }
  seedMediaCache = { audio, photos };
  return seedMediaCache;
}
function getSeedMediaFile(fileName) {
  if (!fileName || fileName !== path2.basename(fileName)) return null;
  const cache = getSeedMediaCache();
  const audio = cache.audio.get(fileName);
  if (audio) return { buffer: audio.buffer, contentType: "audio/wav" };
  const photo = cache.photos.get(fileName);
  if (photo) return { buffer: photo, contentType: "image/svg+xml" };
  return null;
}
function isSeedMediaFile(fileName) {
  if (!fileName || fileName !== path2.basename(fileName)) return false;
  return fileName in SEED_AUDIO_SPECS || fileName in SEED_PORTRAIT_SPECS;
}
function persistSeedMediaFiles() {
  const cache = getSeedMediaCache();
  for (const [fileName, asset] of cache.audio) {
    fs2.writeFileSync(path2.join(AUDIO_DIR, fileName), asset.buffer);
  }
  for (const [fileName, buffer] of cache.photos) {
    fs2.writeFileSync(path2.join(PHOTOS_DIR, fileName), buffer);
  }
}
function seedAudioAndPhoto(id) {
  const fileName = `demo-${id}.wav`;
  const photoFile = `demo-${id}.svg`;
  const wav = getSeedMediaCache().audio.get(fileName);
  if (!wav) throw new Error(`Missing seed audio asset: ${fileName}`);
  return {
    audioUrl: `/api/audio/${fileName}`,
    photoFile,
    measured: {
      durationSec: wav.durationSec,
      rmsLevel: wav.rmsLevel,
      silenceRatio: wav.silenceRatio,
      waveformPeaks: wav.waveformPeaks,
      source: "measured-pcm"
    }
  };
}
function createDemoSeedSnapshot() {
  if (!baseDemoSeedStore) baseDemoSeedStore = buildDemoSeedStore();
  return structuredClone(baseDemoSeedStore);
}
function createSeededStore() {
  ensureDirs();
  persistSeedMediaFiles();
  return createDemoSeedSnapshot();
}
function buildDemoSeedStore() {
  const createdBase = "2026-12-20T09:00:00.000Z";
  const aanyaMedia = seedAudioAndPhoto("aanya");
  const rohanMedia = seedAudioAndPhoto("rohan");
  const meeraMedia = seedAudioAndPhoto("meera");
  const kabirMedia = seedAudioAndPhoto("kabir");
  const taraMedia = seedAudioAndPhoto("tara");
  const devMedia = seedAudioAndPhoto("dev");
  const seedAudio = getSeedMediaCache().audio;
  const aanyaQa = seedAudio.get("demo-aanya-qa.wav");
  const rohanQa = seedAudio.get("demo-rohan-qa.wav");
  return {
    users: [
      {
        id: "demo-aanya",
        email: "aanya@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Aanya",
        dateOfBirth: "2002-04-12",
        age: 24,
        ageConfirmed18Plus: true,
        gender: "woman",
        locationCity: "Bengaluru",
        languages: ["English", "Hindi", "Kannada"],
        intentions: ["long-term", "thoughtful-dating"],
        interests: ["Bookstores", "Vinyl & Music", "Rainy Caf\xE9s", "Handwritten Letters", "Night Skies"],
        bio: "I collect second-hand paperbacks with margin notes left by strangers, keep a small terrace herb garden, and believe slow mornings make the best conversations.",
        avatarId: "kitty",
        privatePhotoPath: aanyaMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Aanya)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["man", "non-binary", "woman"],
          minAge: 21,
          maxAge: 34,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Warm & reflective", "Storytelling style", "Long evening letters"]
        },
        questionsToAsk: [
          "What is a book or film that felt like it was written specifically for you?",
          "If we traded one Sunday afternoon, what quiet ritual would you show me?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-rohan",
        email: "rohan@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Rohan",
        dateOfBirth: "2000-08-29",
        age: 26,
        ageConfirmed18Plus: true,
        gender: "man",
        locationCity: "Mumbai",
        languages: ["English", "Hindi"],
        intentions: ["long-term", "thoughtful-dating"],
        interests: ["Architecture", "Night Skies", "Film Photography", "Rainy Caf\xE9s", "Vinyl & Music"],
        bio: "Architect by weekday, amateur astrophotographer whenever clouds behave. I keep an analog film journal and love people who notice quiet details in old buildings.",
        avatarId: "planet",
        privatePhotoPath: rohanMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Rohan)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["woman", "non-binary"],
          minAge: 21,
          maxAge: 33,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Warm & reflective", "Calm & steady pace", "Long evening letters"]
        },
        questionsToAsk: [
          "What is a small sound in your city that secretly comforts you?",
          "If you could keep one hour of a day on repeat, which hour would it be?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-meera",
        email: "meera@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Meera",
        dateOfBirth: "2001-11-04",
        age: 25,
        ageConfirmed18Plus: true,
        gender: "woman",
        locationCity: "Kochi",
        languages: ["English", "Malayalam", "Tamil"],
        intentions: ["pen-pal-to-more", "thoughtful-dating"],
        interests: ["Botany & Tea", "Bookstores", "Sketching", "Museum Walks", "Handwritten Letters"],
        bio: "Botanical researcher who presses wildflowers between old encyclopaedias and blends loose-leaf tea based on the weather outside.",
        avatarId: "bunny",
        privatePhotoPath: meeraMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Meera)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["woman", "man", "non-binary"],
          minAge: 22,
          maxAge: 35,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Calm & steady pace", "Storytelling style"]
        },
        questionsToAsk: [
          "Which smell instantly takes you back to childhood?",
          "What hobby have you always admired from afar?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-kabir",
        email: "kabir@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Kabir",
        dateOfBirth: "1999-02-17",
        age: 27,
        ageConfirmed18Plus: true,
        gender: "man",
        locationCity: "Pune",
        languages: ["English", "Hindi", "Marathi"],
        intentions: ["long-term", "friendship-first"],
        interests: ["Vinyl & Music", "Baking Bread", "Cooking Together", "Indie Games", "Rainy Caf\xE9s"],
        bio: "Late-night sourdough baker and fingerstyle guitarist. I make playlists for imaginary train rides and love sharing terrible puns over hot cardamom chai.",
        avatarId: "black-cat",
        privatePhotoPath: kabirMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Kabir)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["woman", "non-binary", "man"],
          minAge: 22,
          maxAge: 35,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Playful & witty", "Short voice notes"]
        },
        questionsToAsk: [
          "What dish reminds you of home even when made imperfectly?",
          "What song would play during the opening credits of your life?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-tara",
        email: "tara@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Tara",
        dateOfBirth: "2003-06-15",
        age: 23,
        ageConfirmed18Plus: true,
        gender: "woman",
        locationCity: "Jaipur",
        languages: ["English", "Hindi"],
        intentions: ["thoughtful-dating", "pen-pal-to-more"],
        interests: ["Anime & Ghibli", "Sketching", "Travel Journals", "Bookstores", "Museum Walks"],
        bio: "Children\u2019s book illustrator who still carries wax seals in her pencil case and leaves tiny doodles on caf\xE9 receipts.",
        avatarId: "bow",
        privatePhotoPath: taraMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Tara)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["man", "woman", "non-binary"],
          minAge: 21,
          maxAge: 31,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Playful & witty", "Storytelling style"]
        },
        questionsToAsk: [
          "If you could live inside any animated film for a weekend, which one?",
          "What postcard from a stranger would brighten your entire week?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-dev",
        email: "dev@demo.choimilo.local",
        isDemo: true,
        role: "user",
        displayName: "Dev",
        dateOfBirth: "1998-09-21",
        age: 28,
        ageConfirmed18Plus: true,
        gender: "non-binary",
        locationCity: "Chennai",
        languages: ["English", "Tamil"],
        intentions: ["friendship-first", "long-term"],
        interests: ["Radio Dramas", "Night Skies", "Travel Journals", "Handwritten Letters", "Botany & Tea"],
        bio: "Marine conservationist hooked on vintage radio plays and long ferry journeys. I write slow letters and listen even slower.",
        avatarId: "silhouette",
        privatePhotoPath: devMedia.photoFile,
        privatePhotoLabel: "Demo portrait illustration (Dev)",
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ["woman", "man", "non-binary"],
          minAge: 22,
          maxAge: 36,
          maxDistanceKm: 1e3,
          showLocationInDiscovery: true,
          communicationPreferences: ["Warm & reflective", "Calm & steady pace"]
        },
        questionsToAsk: [
          "What is the most memorable conversation you have had with a stranger?",
          "Which season matches your energy best?"
        ],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      },
      {
        id: "demo-moderator",
        email: "moderator@demo.choimilo.local",
        isDemo: true,
        role: "moderator",
        displayName: "Club Steward (Mod Demo)",
        dateOfBirth: "1995-01-01",
        age: 31,
        ageConfirmed18Plus: true,
        gender: "other",
        locationCity: "Editorial Desk",
        languages: ["English"],
        intentions: ["friendship-first"],
        interests: ["Handwritten Letters"],
        bio: "Demo moderation account for inspecting reported issues and verifying evidence under the Choi Milo Red Card policy.",
        avatarId: "silhouette",
        aiVoiceConsent: false,
        preferences: {
          genderPreferences: [],
          minAge: 18,
          maxAge: 99,
          maxDistanceKm: 100,
          showLocationInDiscovery: false,
          communicationPreferences: []
        },
        questionsToAsk: [],
        onboardingCompleted: false,
        blockedUserIds: [],
        moderationStatus: "active",
        postRevealExitCount: 0,
        createdAt: createdBase,
        updatedAt: createdBase
      }
    ],
    voiceRecordings: [
      {
        id: "rec-aanya-intro",
        userId: "demo-aanya",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: aanyaMedia.audioUrl,
        transcript: "Hi! I'm Aanya, from Bengaluru. Rainy Sundays, annotated paperbacks, spinning old vinyl records \u2014 and honestly, I still seal handwritten letters with wax. A little calm, a little daydreamer.",
        accompanyingText: "Best listened to with tea or rain in the background.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 128,
        vibeScores: { warmth: 92, humor: 68, pacing: 54, energy: 62 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear",
          note: "Recorded with Sarvam Bulbul TTS; metadata pre-populated for the demo."
        },
        feedback: "Demo sample audio \u2014 real Bulbul v3 speech generated for prototype playback.",
        analysisSource: "demo-sample",
        measured: aanyaMedia.measured,
        tags: [
          {
            id: "t-a1",
            label: "Warm & reflective",
            origin: "model-descriptive",
            enabled: true,
            confidenceNote: "Seeded demo descriptor."
          },
          {
            id: "t-a2",
            label: "Steady conversational pace",
            origin: "model-descriptive",
            enabled: true,
            confidenceNote: "Seeded demo descriptor."
          }
        ],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-aanya-qa1",
        userId: "demo-aanya",
        kind: "question-answer",
        promptId: "p-1",
        promptText: CURATED_PROMPTS[0],
        audioUrl: "/api/audio/demo-aanya-qa.wav",
        transcript: "Remembering a tiny throwaway detail I mentioned two weeks ago \u2014 or lending me a book with your favourite line underlined.",
        accompanyingText: "Thoughtful attention always wins over grand gestures.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 122,
        vibeScores: { warmth: 90, humor: 58, pacing: 48, energy: 55 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: {
          durationSec: aanyaQa.durationSec,
          rmsLevel: aanyaQa.rmsLevel,
          silenceRatio: aanyaQa.silenceRatio,
          waveformPeaks: aanyaQa.waveformPeaks,
          source: "measured-pcm"
        },
        tags: [{ id: "t-a3", label: "Storytelling style", origin: "user-edited", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-rohan-intro",
        userId: "demo-rohan",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: rohanMedia.audioUrl,
        transcript: "Hey! I'm Rohan, from Mumbai. Weekdays go into designing quiet courtyards, and weekends I chase clear night skies with filter coffee. Tell me \u2014 what is your favourite small Sunday ritual?",
        accompanyingText: "Recorded with Sarvam Bulbul TTS for the demo.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 120,
        vibeScores: { warmth: 88, humor: 74, pacing: 50, energy: 64 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: rohanMedia.measured,
        tags: [
          { id: "t-r1", label: "Calm & steady pace", origin: "model-descriptive", enabled: true },
          { id: "t-r2", label: "Warm & reflective", origin: "model-descriptive", enabled: true }
        ],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-rohan-qa1",
        userId: "demo-rohan",
        kind: "question-answer",
        promptId: "p-2",
        promptText: CURATED_PROMPTS[1],
        audioUrl: "/api/audio/demo-rohan-qa.wav",
        transcript: "How light moves through old timber verandahs at four thirty in the afternoon \u2014 and why winter constellations feel calmer than summer ones.",
        accompanyingText: "Happy to trade sky charts anytime.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 126,
        vibeScores: { warmth: 84, humor: 62, pacing: 54, energy: 60 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: {
          durationSec: rohanQa.durationSec,
          rmsLevel: rohanQa.rmsLevel,
          silenceRatio: rohanQa.silenceRatio,
          waveformPeaks: rohanQa.waveformPeaks,
          source: "measured-pcm"
        },
        tags: [{ id: "t-r3", label: "Invites dialogue", origin: "model-descriptive", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-meera-intro",
        userId: "demo-meera",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: meeraMedia.audioUrl,
        transcript: "I'm Meera, from Kochi. I press ferns between dictionary pages and blend spiced tulsi chai whenever monsoon clouds roll over the courtyard. Slow voice letters are my favourite.",
        accompanyingText: "Slow letters welcome.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 118,
        vibeScores: { warmth: 94, humor: 66, pacing: 44, energy: 56 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: meeraMedia.measured,
        tags: [{ id: "t-m1", label: "Storytelling style", origin: "model-descriptive", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-kabir-intro",
        userId: "demo-kabir",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: kabirMedia.audioUrl,
        transcript: "Hey! Kabir here, from Pune. Sourdough slowly rises, playlists need serious curation, and honestly, the best jokes always happen while washing up after dinner.",
        accompanyingText: "Always taking playlist recommendations.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 138,
        vibeScores: { warmth: 80, humor: 91, pacing: 72, energy: 82 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: kabirMedia.measured,
        tags: [{ id: "t-k1", label: "Playful & witty", origin: "model-descriptive", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-tara-intro",
        userId: "demo-tara",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: taraMedia.audioUrl,
        transcript: "Namaste! I'm Tara. Collecting vintage postcards, sketching rainy cafes in watercolours, and honestly, I can defend Studio Ghibli soundtracks for hours.",
        accompanyingText: "Tell me your comfort animated movie.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 142,
        vibeScores: { warmth: 86, humor: 88, pacing: 74, energy: 85 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: taraMedia.measured,
        tags: [{ id: "t-t1", label: "Playful & witty", origin: "model-descriptive", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      },
      {
        id: "rec-dev-intro",
        userId: "demo-dev",
        kind: "intro",
        promptText: "Introduce yourself in your own cadence",
        audioUrl: devMedia.audioUrl,
        transcript: "Vanakkam, I'm Dev. Ocean currents, late night radio dramas, and thoughtful correspondence over filter kaapi. I love answering questions nobody usually asks.",
        accompanyingText: "I love answering unexpected questions.",
        detectedLanguage: "en-IN",
        speakingRateWpm: 112,
        vibeScores: { warmth: 82, humor: 60, pacing: 38, energy: 48 },
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        analysisSource: "demo-sample",
        measured: devMedia.measured,
        tags: [{ id: "t-d1", label: "Unhurried pacing", origin: "model-descriptive", enabled: true }],
        isDemoSample: true,
        createdAt: createdBase
      }
    ],
    profileQuestions: CURATED_PROMPTS.map((text, idx) => ({
      id: `p-${idx + 1}`,
      text,
      isCustom: false
    })),
    profileAnswers: [
      {
        id: "ans-aanya-1",
        userId: "demo-aanya",
        questionId: "p-1",
        questionText: CURATED_PROMPTS[0],
        writtenAnswer: "Remembering small details I mentioned in passing and lending me well-loved books.",
        voiceRecordingId: "rec-aanya-qa1",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-aanya-2",
        userId: "demo-aanya",
        questionId: "p-2",
        questionText: CURATED_PROMPTS[1],
        writtenAnswer: "The beauty of night skies, tiny independent bookshops, and why rainy cities smell softer.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-rohan-1",
        userId: "demo-rohan",
        questionId: "p-2",
        questionText: CURATED_PROMPTS[1],
        writtenAnswer: "How afternoon light moves through old timber verandahs and quiet constellation maps.",
        voiceRecordingId: "rec-rohan-qa1",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-rohan-2",
        userId: "demo-rohan",
        questionId: "p-3",
        questionText: CURATED_PROMPTS[2],
        writtenAnswer: "Filter coffee on the balcony, sketching floor plans, and developing one roll of film.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-meera-1",
        userId: "demo-meera",
        questionId: "p-8",
        questionText: CURATED_PROMPTS[7],
        writtenAnswer: "Freshly brewed tulsi tea when the first thunder rolls over the courtyard.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-kabir-1",
        userId: "demo-kabir",
        questionId: "p-5",
        questionText: CURATED_PROMPTS[4],
        writtenAnswer: "Unintended plot twists in the kitchen and earnest oversharing about niche hobbies.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-tara-1",
        userId: "demo-tara",
        questionId: "p-7",
        questionText: CURATED_PROMPTS[6],
        writtenAnswer: "Collecting vintage postal stamps from cities that no longer exist on modern maps.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      },
      {
        id: "ans-dev-1",
        userId: "demo-dev",
        questionId: "p-6",
        questionText: CURATED_PROMPTS[5],
        writtenAnswer: "Curiosity, steadiness, and knowing how to share silence comfortably.",
        visibleInDiscovery: true,
        updatedAt: createdBase
      }
    ],
    // Rohan has ALREADY liked Aanya via Letters so switching personas or liking Rohan right away creates an instant demo match!
    swipes: [
      {
        id: "sw-seed-1",
        fromUserId: "demo-rohan",
        toUserId: "demo-aanya",
        action: "like",
        source: "letters",
        createdAt: createdBase
      }
    ],
    // Seed one unlocked-ready sample match between Aanya & Meera so Letters/Chronicle/Photo Reveal can be explored right away
    matches: [
      {
        id: "m-seed-aanya-meera",
        pairKey: "demo-aanya::demo-meera",
        userAId: "demo-aanya",
        userBId: "demo-meera",
        originSources: ["letters", "gallery"],
        questionExchange: {
          questionFromA: "What scent immediately makes you feel at home?",
          questionFromB: "If you could live inside one quiet fictional room, which one?",
          answerByA: {
            text: "Probably Howl\u2019s sunlit garden corner\u2014full of pressed notebooks and warm bread.",
            submittedAt: "2026-12-25T10:15:00.000Z"
          },
          answerByB: {
            text: "Cardamom boiling on a brass stove while rain hits terracotta tiles.",
            submittedAt: "2026-12-25T10:42:00.000Z"
          },
          conversationUnlocked: true,
          unlockedAt: "2026-12-25T10:42:00.000Z"
        },
        meetingInterest: {
          userAConsent: false,
          userBConsent: true,
          userBConsentedAt: "2026-12-26T18:10:00.000Z",
          photosRevealed: false
        },
        stage: "chat",
        createdAt: "2026-12-24T19:00:00.000Z"
      },
      {
        id: "m-seed-aanya-kabir",
        pairKey: "demo-aanya::demo-kabir",
        userAId: "demo-aanya",
        userBId: "demo-kabir",
        originSources: ["gallery"],
        questionExchange: {
          questionFromB: "What album feels like a Sunday morning window with warm toast?",
          conversationUnlocked: false
        },
        meetingInterest: {
          userAConsent: false,
          userBConsent: false,
          photosRevealed: false
        },
        stage: "intro",
        createdAt: "2026-12-27T08:30:00.000Z"
      }
    ],
    messages: [
      {
        id: "msg-seed-1",
        matchId: "m-seed-aanya-meera",
        senderId: "demo-meera",
        kind: "text",
        text: "Your answer about Howl\u2019s garden corner was so vivid! I actually press ferns between old atlases for the same feeling.",
        detectedLanguage: "en-IN",
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Safe"
        },
        createdAt: "2026-12-25T11:12:00.000Z"
      },
      {
        id: "msg-seed-2",
        matchId: "m-seed-aanya-meera",
        senderId: "demo-meera",
        kind: "voice",
        text: "Mazha varumbol njan eppozhum chaya undakkum \u2014 rainy evenings in Kochi feel incomplete without cardamom tea and an old book!",
        transcript: "Mazha varumbol njan eppozhum chaya undakkum \u2014 rainy evenings in Kochi feel incomplete without cardamom tea and an old book!",
        detectedLanguage: "en-IN",
        translatedText: "Whenever it rains I always make tea \u2014 rainy evenings in Kochi feel incomplete without cardamom tea and an old book!",
        translatedLanguage: "English",
        isChemistryRound: true,
        chemistryPrompt: "Round 1 \xB7 Tell me the soundtrack of your favorite rainy evening.",
        safety: {
          status: "demo",
          clarity: "clear",
          prismChecked: true,
          label: "Demo \xB7 Verified clear"
        },
        voiceRecordingId: "rec-meera-intro",
        voiceAudioUrl: meeraMedia.audioUrl,
        voiceDurationSec: meeraMedia.measured.durationSec,
        waveformPeaks: meeraMedia.measured.waveformPeaks,
        createdAt: "2026-12-25T11:15:00.000Z"
      },
      {
        id: "msg-seed-3",
        matchId: "m-seed-aanya-meera",
        senderId: "demo-aanya",
        kind: "text",
        text: "Thank you! That sounds wonderfully peaceful. Whenever you want to trade photos, I\u2019ll click the button too.",
        detectedLanguage: "en-IN",
        createdAt: "2026-12-25T11:20:00.000Z"
      }
    ],
    milestones: [
      {
        id: "ms-seed-1",
        matchId: "m-seed-aanya-meera",
        type: "introduced",
        title: "Introduced",
        note: "Discovered via Letters & Gallery",
        createdAt: "2026-12-24T18:45:00.000Z"
      },
      {
        id: "ms-seed-2",
        matchId: "m-seed-aanya-meera",
        type: "matched",
        title: "Matched",
        note: "Two voices, one mutual connection.",
        createdAt: "2026-12-24T19:00:00.000Z"
      },
      {
        id: "ms-seed-3",
        matchId: "m-seed-aanya-meera",
        type: "questions_exchanged",
        title: "Questions exchanged",
        createdAt: "2026-12-25T10:42:00.000Z"
      },
      {
        id: "ms-seed-4",
        matchId: "m-seed-aanya-meera",
        type: "conversation_unlocked",
        title: "Conversation unlocked",
        note: "Both questions were thoughtfully answered.",
        createdAt: "2026-12-25T10:42:00.000Z"
      },
      {
        id: "ms-seed-kabir-1",
        matchId: "m-seed-aanya-kabir",
        type: "matched",
        title: "Matched",
        note: "Matched via The Gallery \u2014 Question Exchange pending.",
        createdAt: "2026-12-27T08:30:00.000Z"
      }
    ],
    reports: [
      {
        id: "rep-seed-1",
        reporterId: "demo-tara",
        reportedUserId: "demo-dev",
        category: "other",
        description: "Demo review item: testing the Club Steward evidence workflow. No misconduct occurred \u2014 automated patterns alone are never proof.",
        messageIds: [],
        evidenceNote: "Seeded example report so moderators can preview status & Red Card actions.",
        hasAttachment: false,
        status: "submitted",
        patternFlagNote: "Demo record only \xB7 requires human evidence review.",
        createdAt: "2026-12-26T15:00:00.000Z",
        updatedAt: "2026-12-26T15:00:00.000Z"
      }
    ],
    moderationActions: [],
    events: []
  };
}
function backfillLegacyStoreFields(loaded) {
  const defaultsById = /* @__PURE__ */ new Map([
    ["rec-aanya-intro", { vibeScores: { warmth: 92, humor: 68, pacing: 54, energy: 62 }, safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-aanya-qa1", { vibeScores: { warmth: 90, humor: 58, pacing: 48, energy: 55 }, safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-rohan-intro", { vibeScores: { warmth: 88, humor: 74, pacing: 50, energy: 64 }, detectedLanguage: "en-IN", safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-rohan-qa1", { vibeScores: { warmth: 84, humor: 62, pacing: 54, energy: 60 }, safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-meera-intro", { vibeScores: { warmth: 94, humor: 66, pacing: 44, energy: 56 }, detectedLanguage: "en-IN", safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-kabir-intro", { vibeScores: { warmth: 80, humor: 91, pacing: 72, energy: 82 }, detectedLanguage: "en-IN", safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-tara-intro", { vibeScores: { warmth: 86, humor: 88, pacing: 74, energy: 85 }, detectedLanguage: "en-IN", safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }],
    ["rec-dev-intro", { vibeScores: { warmth: 82, humor: 60, pacing: 38, energy: 48 }, detectedLanguage: "en-IN", safety: { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" } }]
  ]);
  for (const r of loaded.voiceRecordings) {
    const d = defaultsById.get(r.id);
    if (d) {
      if (!r.vibeScores && d.vibeScores) r.vibeScores = d.vibeScores;
      if (!r.safety && d.safety) r.safety = d.safety;
      if (d.detectedLanguage && r.detectedLanguage === "en-IN") r.detectedLanguage = d.detectedLanguage;
    }
  }
  const meeraMsg = loaded.messages.find((m) => m.id === "msg-seed-2");
  if (meeraMsg && !meeraMsg.translatedText) {
    meeraMsg.transcript = "Mazha varumbol njan eppozhum chaya undakkum \u2014 rainy evenings in Kochi feel incomplete without cardamom tea and an old book!";
    meeraMsg.detectedLanguage = "ml-IN";
    meeraMsg.translatedText = "Whenever it rains I always make tea \u2014 rainy evenings in Kochi feel incomplete without cardamom tea and an old book!";
    meeraMsg.translatedLanguage = "English";
    meeraMsg.isChemistryRound = true;
    meeraMsg.chemistryPrompt = "Round 1 \xB7 Tell me the soundtrack of your favorite rainy evening.";
    meeraMsg.safety = { status: "demo", clarity: "clear", prismChecked: true, label: "Demo \xB7 Verified clear" };
  }
  if (!loaded.matches.some((m) => m.id === "m-seed-aanya-kabir")) {
    loaded.matches.push({
      id: "m-seed-aanya-kabir",
      pairKey: "demo-aanya::demo-kabir",
      userAId: "demo-aanya",
      userBId: "demo-kabir",
      originSources: ["gallery"],
      questionExchange: {
        questionFromB: "What album feels like a Sunday morning window with warm toast?",
        conversationUnlocked: false
      },
      meetingInterest: { userAConsent: false, userBConsent: false, photosRevealed: false },
      stage: "intro",
      createdAt: "2026-12-27T08:30:00.000Z"
    });
  }
  if (!loaded.reports.length) {
    loaded.reports.push({
      id: "rep-seed-1",
      reporterId: "demo-tara",
      reportedUserId: "demo-dev",
      category: "other",
      description: "Demo review item: testing the Club Steward evidence workflow. No misconduct occurred \u2014 automated patterns alone are never proof.",
      messageIds: [],
      evidenceNote: "Seeded example report so moderators can preview status & Red Card actions.",
      hasAttachment: false,
      status: "submitted",
      patternFlagNote: "Demo record only \xB7 requires human evidence review.",
      createdAt: "2026-12-26T15:00:00.000Z",
      updatedAt: "2026-12-26T15:00:00.000Z"
    });
  }
  return loaded;
}
function loadStore() {
  if (cachedStore) return cachedStore;
  ensureDirs();
  if (fs2.existsSync(STORE_FILE)) {
    try {
      const raw = fs2.readFileSync(STORE_FILE, "utf8");
      const loaded = JSON.parse(raw);
      backfillLegacyStoreFields(loaded);
      cachedStore = loaded;
      return cachedStore;
    } catch {
      const backupPath = path2.join(DATA_DIR, `store.corrupt-${Date.now()}.json`);
      fs2.renameSync(STORE_FILE, backupPath);
    }
  }
  const seeded = createSeededStore();
  cachedStore = seeded;
  saveStore(seeded);
  return seeded;
}
function saveStore(store) {
  ensureDirs();
  cachedStore = store;
  const tmpFile = `${STORE_FILE}.${process.pid}.tmp`;
  fs2.writeFileSync(tmpFile, JSON.stringify(store, null, 2), "utf8");
  fs2.renameSync(tmpFile, STORE_FILE);
}
var IS_SERVERLESS, DATA_DIR, STORE_FILE, AUDIO_DIR, PHOTOS_DIR, EVIDENCE_DIR, SEED_AUDIO_SPECS, SEED_PORTRAIT_SPECS, seedMediaCache, baseDemoSeedStore, cachedStore;
var init_store = __esm({
  "server/store.ts"() {
    init_types();
    init_audioSynth();
    init_audioSynth();
    init_demoVoiceAssets_generated();
    IS_SERVERLESS = Boolean(
      process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
    );
    DATA_DIR = IS_SERVERLESS ? path2.join("/tmp", "choi-milo-data") : path2.resolve(process.cwd(), "data");
    STORE_FILE = path2.join(DATA_DIR, "store.json");
    AUDIO_DIR = path2.join(DATA_DIR, "audio");
    PHOTOS_DIR = path2.join(DATA_DIR, "photos");
    EVIDENCE_DIR = path2.join(DATA_DIR, "evidence");
    SEED_AUDIO_SPECS = {
      "demo-aanya.wav": { seed: 1, durationSec: 18, baseFreqHz: 293.66 },
      "demo-rohan.wav": { seed: 2, durationSec: 22, baseFreqHz: 220 },
      "demo-meera.wav": { seed: 3, durationSec: 19, baseFreqHz: 329.63 },
      "demo-kabir.wav": { seed: 4, durationSec: 24, baseFreqHz: 196 },
      "demo-tara.wav": { seed: 5, durationSec: 16, baseFreqHz: 349.23 },
      "demo-dev.wav": { seed: 6, durationSec: 20, baseFreqHz: 246.94 },
      "demo-aanya-qa.wav": { seed: 11, durationSec: 14, baseFreqHz: 311.13 },
      "demo-rohan-qa.wav": { seed: 12, durationSec: 15, baseFreqHz: 233.08 }
    };
    SEED_PORTRAIT_SPECS = {
      "demo-aanya.svg": {
        name: "Aanya",
        bg1: "#89917B",
        bg2: "#49362D",
        accent: "#A66F70",
        hairColor: "#30312E",
        motif: "books"
      },
      "demo-rohan.svg": {
        name: "Rohan",
        bg1: "#49362D",
        bg2: "#30312E",
        accent: "#89917B",
        hairColor: "#2B221E",
        motif: "stars"
      },
      "demo-meera.svg": {
        name: "Meera",
        bg1: "#A66F70",
        bg2: "#49362D",
        accent: "#89917B",
        hairColor: "#3B2B26",
        motif: "botanical"
      },
      "demo-kabir.svg": {
        name: "Kabir",
        bg1: "#806B58",
        bg2: "#30312E",
        accent: "#A66F70",
        hairColor: "#262321",
        motif: "music"
      },
      "demo-tara.svg": {
        name: "Tara",
        bg1: "#89917B",
        bg2: "#806B58",
        accent: "#49362D",
        hairColor: "#302521",
        motif: "coffee"
      },
      "demo-dev.svg": {
        name: "Dev",
        bg1: "#30312E",
        bg2: "#49362D",
        accent: "#89917B",
        hairColor: "#1E1B1A",
        motif: "waves"
      }
    };
    seedMediaCache = null;
    baseDemoSeedStore = null;
    cachedStore = null;
  }
});

// server/demoSessions.ts
import crypto3 from "node:crypto";
import path3 from "node:path";
function wrapFirebaseBackendError(operation, err) {
  if (err instanceof DomainError || err instanceof DemoSessionConflictError || err instanceof DemoSessionExpiredError || err instanceof DemoSessionNotFoundError || err instanceof DemoSessionConfigurationError) {
    return err;
  }
  const candidate = err;
  const codeKey = typeof candidate?.code === "string" ? candidate.code : typeof candidate?.code === "number" ? candidate.code : typeof candidate?.error?.code === "number" ? candidate.error.code : "";
  console.error(
    `[firebase backend] failed to ${operation} (code=${codeKey || "unknown"}):`,
    err instanceof Error ? err.message : err
  );
  switch (codeKey) {
    case "permission-denied":
    case 7:
      return new DemoSessionConfigurationError(
        `Firebase denied access while trying to ${operation} (permission-denied). Grant the service account the "Cloud Datastore User" role and make sure the Cloud Firestore API is enabled in Google Cloud IAM.`
      );
    case "not-found":
    case 5:
      return new DemoSessionConfigurationError(
        `Firestore could not ${operation}: the database was not found. The server is calling ${getFirebaseTargetDiagnostics()}. Make sure that exact project has a Native-mode Firestore database in the Firebase console, and clear FIREBASE_FIRESTORE_DATABASE_ID / VITE_FIREBASE_FIRESTORE_DATABASE_ID unless you deliberately created a named database.`
      );
    case "failed-precondition":
    case 9:
      return new DemoSessionConfigurationError(
        `Firestore was not ready to ${operation} (failed-precondition). Make sure a Native-mode Firestore database is created and fully provisioned.`
      );
    case "unauthenticated":
    case "invalid-credential":
    case "unauthenticated-error":
    case 16:
      return new DemoSessionConfigurationError(
        `Firebase rejected the Admin credentials while trying to ${operation}. Re-check FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) \u2014 it may be malformed or from another project.`
      );
    case "already-exists":
    case 6:
      return new DemoSessionConfigurationError(
        `Firestore reported a duplicate document while trying to ${operation}. Retry the demo login; if it persists, the session token collided and should be regenerated.`
      );
    default: {
      const message = err instanceof Error ? err.message : String(err);
      return new DemoSessionConfigurationError(
        `Demo session storage failed to ${operation}: ${message}`
      );
    }
  }
}
function isDemoSessionToken(token) {
  return typeof token === "string" && DEMO_TOKEN_PATTERN.test(token);
}
function generateDemoSessionToken() {
  return `${DEMO_SESSION_TOKEN_PREFIX}${crypto3.randomBytes(32).toString("base64url")}`;
}
function contentTypeForFileName(fileName) {
  switch (path3.extname(fileName).toLowerCase()) {
    case ".wav":
      return "audio/wav";
    case ".webm":
      return "audio/webm";
    case ".ogg":
      return "audio/ogg";
    case ".m4a":
      return "audio/mp4";
    case ".mp3":
      return "audio/mpeg";
    case ".svg":
      return "image/svg+xml";
    case ".png":
      return "image/png";
    case ".webp":
      return "image/webp";
    case ".jpg":
    case ".jpeg":
      return "image/jpeg";
    default:
      return "application/octet-stream";
  }
}
function toMillis(value) {
  if (typeof value === "number") return value;
  if (value instanceof Date) return value.getTime();
  if (value && typeof value === "object") {
    const maybe = value;
    if (typeof maybe.toMillis === "function") return maybe.toMillis();
    if (typeof maybe.seconds === "number") return maybe.seconds * 1e3;
  }
  if (typeof value === "string") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? 0 : parsed;
  }
  return 0;
}
function jsonSafe(value) {
  return JSON.parse(JSON.stringify(value));
}
function assertSafeSessionId(sessionId) {
  if (!isDemoSessionToken(sessionId)) {
    throw new DemoSessionNotFoundError();
  }
}
function isSafeFileName(fileName) {
  return Boolean(fileName) && fileName === path3.basename(fileName) && !fileName.includes("..");
}
function assertSafeFileName(fileName) {
  if (!isSafeFileName(fileName)) {
    throw new Error("Invalid demo media file name.");
  }
}
function createMemoryDemoSessionBackend() {
  const records = /* @__PURE__ */ new Map();
  return {
    async create(record) {
      if (records.has(record.sessionId)) throw new DemoSessionConflictError();
      records.set(record.sessionId, structuredClone(record));
    },
    async get(sessionId) {
      const found = records.get(sessionId);
      return found ? structuredClone(found) : null;
    },
    async update(record, expectedVersion) {
      const existing = records.get(record.sessionId);
      if (!existing) throw new DemoSessionExpiredError();
      if (existing.version !== expectedVersion) throw new DemoSessionConflictError();
      records.set(record.sessionId, structuredClone(record));
    },
    async delete(sessionId) {
      records.delete(sessionId);
    }
  };
}
function createMemoryDemoMediaBackend() {
  const objects = /* @__PURE__ */ new Map();
  const keyFor = (sessionId, fileName) => `${sessionId}/${fileName}`;
  return {
    async put(sessionId, fileName, buffer, contentType) {
      assertSafeSessionId(sessionId);
      assertSafeFileName(fileName);
      objects.set(keyFor(sessionId, fileName), {
        buffer: Buffer.from(buffer),
        contentType
      });
    },
    async get(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId) || !isSafeFileName(fileName)) return null;
      const found = objects.get(keyFor(sessionId, fileName));
      return found ? { buffer: Buffer.from(found.buffer), contentType: found.contentType } : null;
    },
    async delete(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId)) return;
      assertSafeFileName(fileName);
      objects.delete(keyFor(sessionId, fileName));
    },
    async deleteAll(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      const prefix = `${sessionId}/`;
      for (const key of Array.from(objects.keys())) {
        if (key.startsWith(prefix)) objects.delete(key);
      }
    }
  };
}
function createFirestoreDemoSessionBackend(deps) {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const docRef = async (sessionId) => {
    const db = await getDb();
    return db.collection(DEMO_SESSION_COLLECTION).doc(sessionId);
  };
  const toDoc = (record) => ({
    activePersonaId: record.activePersonaId,
    state: jsonSafe(record.state),
    version: record.version,
    createdAt: new Date(record.createdAt),
    updatedAt: new Date(record.updatedAt),
    expiresAt: new Date(record.expiresAt)
  });
  const fromDoc = (sessionId, data) => {
    if (!data) return null;
    if (typeof data.activePersonaId !== "string" || typeof data.version !== "number" || !data.state || typeof data.state !== "object") {
      return null;
    }
    return {
      sessionId,
      activePersonaId: data.activePersonaId,
      state: data.state,
      version: data.version,
      createdAt: toMillis(data.createdAt),
      updatedAt: toMillis(data.updatedAt),
      expiresAt: toMillis(data.expiresAt)
    };
  };
  return {
    async create(record) {
      assertSafeSessionId(record.sessionId);
      try {
        const ref = await docRef(record.sessionId);
        await ref.create(toDoc(record));
      } catch (err) {
        throw wrapFirebaseBackendError("create the demo session", err);
      }
    },
    async get(sessionId) {
      if (!isDemoSessionToken(sessionId)) return null;
      try {
        const ref = await docRef(sessionId);
        const snap = await ref.get();
        if (!snap.exists) return null;
        return fromDoc(sessionId, snap.data());
      } catch (err) {
        throw wrapFirebaseBackendError("load the demo session", err);
      }
    },
    async update(record, expectedVersion) {
      assertSafeSessionId(record.sessionId);
      const now = Date.now();
      try {
        const db = await getDb();
        const ref = await docRef(record.sessionId);
        await db.runTransaction(async (tx) => {
          const snap = await tx.get(ref);
          if (!snap.exists) throw new DemoSessionExpiredError();
          const data = snap.data();
          if (toMillis(data.expiresAt) <= now) throw new DemoSessionExpiredError();
          if (data.version !== expectedVersion) throw new DemoSessionConflictError();
          tx.set(ref, toDoc(record));
        });
      } catch (err) {
        throw wrapFirebaseBackendError("save the demo session", err);
      }
    },
    async delete(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      try {
        const ref = await docRef(sessionId);
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError("delete the demo session", err);
      }
    }
  };
}
function createFirestoreDemoMediaBackend(deps) {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const ttlMs = deps?.ttlMs ?? parseTtlMs();
  const collectionRef = async () => (await getDb()).collection(DEMO_MEDIA_COLLECTION);
  const docId = (sessionId, fileName) => `${sessionId}__${fileName}`;
  const toDoc = (sessionId, fileName, buffer, contentType) => ({
    sessionId,
    fileName,
    data: buffer.toString("base64"),
    contentType,
    createdAt: /* @__PURE__ */ new Date(),
    expiresAt: new Date(Date.now() + ttlMs)
  });
  return {
    async put(sessionId, fileName, buffer, contentType) {
      assertSafeSessionId(sessionId);
      assertSafeFileName(fileName);
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        await ref.set(toDoc(sessionId, fileName, buffer, contentType));
      } catch (err) {
        throw wrapFirebaseBackendError("upload demo media", err);
      }
    },
    async get(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId) || !isSafeFileName(fileName)) return null;
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data();
        if (typeof data?.data !== "string") return null;
        return {
          buffer: Buffer.from(data.data, "base64"),
          contentType: typeof data.contentType === "string" && data.contentType || contentTypeForFileName(fileName)
        };
      } catch (err) {
        throw wrapFirebaseBackendError("read demo media", err);
      }
    },
    async delete(sessionId, fileName) {
      if (!isDemoSessionToken(sessionId)) return;
      assertSafeFileName(fileName);
      try {
        const ref = (await collectionRef()).doc(docId(sessionId, fileName));
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError("delete demo media", err);
      }
    },
    async deleteAll(sessionId) {
      if (!isDemoSessionToken(sessionId)) return;
      try {
        const snap = await (await collectionRef()).where("sessionId", "==", sessionId).get();
        const docs = snap.docs;
        await Promise.all(docs.map((doc) => doc.ref.delete()));
      } catch (err) {
        throw wrapFirebaseBackendError("clean up demo media", err);
      }
    }
  };
}
function parseTtlMs() {
  const raw = Number(process.env.DEMO_SESSION_TTL_MS);
  if (Number.isFinite(raw) && raw >= 1e3) return Math.floor(raw);
  return DEFAULT_DEMO_SESSION_TTL_MS;
}
async function getDemoSessionService() {
  if (defaultServicePromise) {
    try {
      return await defaultServicePromise;
    } catch {
      defaultServicePromise = null;
    }
  }
  defaultServicePromise = (async () => {
    const mode = (process.env.DEMO_SESSION_BACKEND || "").trim().toLowerCase();
    const serverless = Boolean(
      process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
    );
    const useFirestore = mode === "firestore" || mode !== "memory" && serverless;
    const ttlMs = parseTtlMs();
    if (useFirestore) {
      if (!hasFirebaseAdminDataCredentials()) {
        throw new DemoSessionConfigurationError(
          "Demo sessions require Firebase Admin credentials. Set FIREBASE_SERVICE_ACCOUNT_JSON (or FIREBASE_CLIENT_EMAIL + FIREBASE_PRIVATE_KEY) in the server environment."
        );
      }
      return new DemoSessionService(
        createFirestoreDemoSessionBackend(),
        createFirestoreDemoMediaBackend(),
        { ttlMs }
      );
    }
    return new DemoSessionService(
      createMemoryDemoSessionBackend(),
      createMemoryDemoMediaBackend(),
      { ttlMs }
    );
  })();
  return defaultServicePromise;
}
var DEMO_SESSION_TOKEN_PREFIX, DEFAULT_DEMO_SESSION_TTL_MS, DEMO_TOKEN_PATTERN, DEMO_SESSION_COLLECTION, DEMO_MEDIA_COLLECTION, DemoSessionConflictError, DemoSessionExpiredError, DemoSessionNotFoundError, DemoSessionConfigurationError, DemoSessionService, defaultServicePromise;
var init_demoSessions = __esm({
  "server/demoSessions.ts"() {
    init_domain();
    init_firebaseAdmin();
    init_store();
    DEMO_SESSION_TOKEN_PREFIX = "ds_";
    DEFAULT_DEMO_SESSION_TTL_MS = 24 * 60 * 60 * 1e3;
    DEMO_TOKEN_PATTERN = /^ds_[A-Za-z0-9_-]{32,64}$/;
    DEMO_SESSION_COLLECTION = "demoSessions";
    DEMO_MEDIA_COLLECTION = "demoMedia";
    DemoSessionConflictError = class extends Error {
      constructor(message = "The demo session was updated in another tab. Please refresh and try again.") {
        super(message);
        this.name = "DemoSessionConflictError";
      }
    };
    DemoSessionExpiredError = class extends Error {
      constructor(message = "Your demo session expired. Choose a demo persona to start a fresh session.") {
        super(message);
        this.name = "DemoSessionExpiredError";
      }
    };
    DemoSessionNotFoundError = class extends Error {
      constructor(message = "Demo persona not found.") {
        super(message);
        this.name = "DemoSessionNotFoundError";
      }
    };
    DemoSessionConfigurationError = class extends Error {
      constructor(message) {
        super(message);
        this.name = "DemoSessionConfigurationError";
      }
    };
    DemoSessionService = class {
      constructor(sessions, media, options = {}) {
        this.sessions = sessions;
        this.media = media;
        this.ttlMs = options.ttlMs ?? DEFAULT_DEMO_SESSION_TTL_MS;
        this.now = options.now ?? (() => Date.now());
        this.generateId = options.generateId ?? generateDemoSessionToken;
        this.seedFactory = options.seedFactory ?? createDemoSeedSnapshot;
      }
      async createSession(activePersonaId) {
        const state = this.seedFactory();
        const persona = state.users.find((u) => u.id === activePersonaId && u.isDemo);
        if (!persona) throw new DemoSessionNotFoundError();
        const timestamp = this.now();
        const record = {
          sessionId: this.generateId(),
          activePersonaId: persona.id,
          state,
          version: 1,
          createdAt: timestamp,
          updatedAt: timestamp,
          expiresAt: timestamp + this.ttlMs
        };
        await this.sessions.create(record);
        return record;
      }
      async getSession(sessionId) {
        if (!isDemoSessionToken(sessionId)) return null;
        const record = await this.sessions.get(sessionId);
        if (!record) return null;
        if (record.expiresAt <= this.now()) {
          await this.deleteSession(sessionId).catch(() => void 0);
          return null;
        }
        const active = record.state.users.find(
          (u) => u.id === record.activePersonaId && u.isDemo
        );
        if (!active) return null;
        return record;
      }
      async saveSession(record, patch = {}) {
        const timestamp = this.now();
        if (record.expiresAt <= timestamp) {
          throw new DemoSessionExpiredError();
        }
        const next = {
          ...record,
          activePersonaId: patch.activePersonaId ?? record.activePersonaId,
          state: patch.state ?? record.state,
          version: record.version + 1,
          updatedAt: timestamp,
          expiresAt: timestamp + this.ttlMs
        };
        await this.sessions.update(next, record.version);
        return next;
      }
      async deleteSession(sessionId) {
        if (!isDemoSessionToken(sessionId)) return;
        const results = await Promise.allSettled([
          this.sessions.delete(sessionId),
          this.media.deleteAll(sessionId)
        ]);
        const rejected = results.find((r) => r.status === "rejected");
        if (rejected) throw rejected.reason;
      }
      async putMedia(sessionId, fileName, buffer, contentType = contentTypeForFileName(fileName)) {
        await this.media.put(sessionId, fileName, buffer, contentType);
      }
      async getMedia(sessionId, fileName) {
        return this.media.get(sessionId, fileName);
      }
      async deleteMedia(sessionId, fileName) {
        await this.media.delete(sessionId, fileName);
      }
    };
    defaultServicePromise = null;
  }
});

// server/globalStore.ts
function isServerlessRuntime() {
  return Boolean(
    process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
  );
}
function isGlobalStoreFirestoreActive() {
  const mode = (process.env.GLOBAL_STORE_BACKEND || "").trim().toLowerCase();
  if (mode === "memory" || mode === "json") return false;
  if (mode === "firestore") return true;
  return isServerlessRuntime() && hasFirebaseAdminDataCredentials();
}
function createGlobalStoreBackend(deps) {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const seed = deps?.seed ?? createDemoSeedSnapshot;
  const docRef = async () => {
    const db = await getDb();
    return db.collection(GLOBAL_STORE_COLLECTION).doc(GLOBAL_STORE_DOC_ID);
  };
  const toDoc = (store) => ({
    state: jsonSafe(store),
    schemaVersion: 1,
    updatedAt: /* @__PURE__ */ new Date()
  });
  return {
    async load() {
      try {
        const ref = await docRef();
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data();
        if (!data?.state || typeof data.state !== "object") return null;
        return backfillLegacyStoreFields(data.state);
      } catch (err) {
        throw wrapFirebaseBackendError("load the member store", err);
      }
    },
    /** Seed-once semantics: races between cold instances resolve to a single doc. */
    async createIfMissing(store) {
      try {
        const ref = await docRef();
        await ref.create(toDoc(store));
      } catch (err) {
        const code = err?.code;
        if (code !== "already-exists" && code !== 6) {
          throw wrapFirebaseBackendError("create the member store", err);
        }
      }
    },
    async save(store) {
      try {
        const ref = await docRef();
        await ref.set(toDoc(store));
      } catch (err) {
        throw wrapFirebaseBackendError("save the member store", err);
      }
    }
  };
}
async function loadGlobalStore() {
  const existing = await defaultBackend.load();
  if (existing) return existing;
  const seeded = createDemoSeedSnapshot();
  await defaultBackend.createIfMissing(seeded);
  return seeded;
}
async function saveGlobalStore(store) {
  await defaultBackend.save(store);
}
var GLOBAL_STORE_COLLECTION, GLOBAL_STORE_DOC_ID, defaultBackend;
var init_globalStore = __esm({
  "server/globalStore.ts"() {
    init_firebaseAdmin();
    init_store();
    init_demoSessions();
    GLOBAL_STORE_COLLECTION = "choiGlobalStore";
    GLOBAL_STORE_DOC_ID = "main";
    defaultBackend = createGlobalStoreBackend();
  }
});

// server/memberMedia.ts
function isSafeMediaFileName(fileName) {
  return Boolean(fileName) && fileName === fileName.split("/").pop() && fileName === fileName.split("\\").pop() && !fileName.includes("..") && !fileName.includes("\0");
}
function isMemberMediaRemoteActive() {
  const mode = (process.env.MEMBER_MEDIA_BACKEND || "").trim().toLowerCase();
  if (mode === "local" || mode === "memory") return false;
  if (mode === "firestore") return true;
  return isServerlessRuntime() && hasFirebaseAdminDataCredentials();
}
function createMemberMediaBackend(deps) {
  const getDb = deps?.getDb ?? getAdminFirestore;
  const collectionRef = async () => (await getDb()).collection(MEMBER_MEDIA_COLLECTION);
  const docId = (kind, fileName) => {
    if (!isSafeMediaFileName(fileName)) {
      throw new DomainError("Invalid media file name.", 400);
    }
    return `${kind}__${fileName}`;
  };
  return {
    async put(kind, fileName, buffer, contentType) {
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        await ref.set({
          kind,
          fileName,
          data: buffer.toString("base64"),
          contentType,
          createdAt: /* @__PURE__ */ new Date()
        });
      } catch (err) {
        throw wrapFirebaseBackendError("upload member media", err);
      }
    },
    async get(kind, fileName) {
      if (!isSafeMediaFileName(fileName)) return null;
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        const snap = await ref.get();
        if (!snap.exists) return null;
        const data = snap.data();
        if (typeof data?.data !== "string") return null;
        return {
          buffer: Buffer.from(data.data, "base64"),
          contentType: typeof data.contentType === "string" && data.contentType || contentTypeForFileName(fileName)
        };
      } catch (err) {
        throw wrapFirebaseBackendError("read member media", err);
      }
    },
    async delete(kind, fileName) {
      if (!isSafeMediaFileName(fileName)) return;
      try {
        const ref = (await collectionRef()).doc(docId(kind, fileName));
        await ref.delete();
      } catch (err) {
        throw wrapFirebaseBackendError("delete member media", err);
      }
    }
  };
}
async function putMemberMedia(kind, fileName, buffer, contentType) {
  await defaultBackend2.put(kind, fileName, buffer, contentType);
}
async function getMemberMedia(kind, fileName) {
  return defaultBackend2.get(kind, fileName);
}
async function deleteMemberMedia(kind, fileName) {
  await defaultBackend2.delete(kind, fileName);
}
var MEMBER_MEDIA_COLLECTION, defaultBackend2;
var init_memberMedia = __esm({
  "server/memberMedia.ts"() {
    init_firebaseAdmin();
    init_globalStore();
    init_demoSessions();
    init_domain();
    MEMBER_MEDIA_COLLECTION = "memberMedia";
    defaultBackend2 = createMemberMediaBackend();
  }
});

// server/app.ts
var app_exports = {};
__export(app_exports, {
  app: () => app,
  default: () => app_default
});
import crypto4 from "node:crypto";
import fs3 from "node:fs";
import path4 from "node:path";
import express from "express";
function getSessionSecret() {
  return CONFIGURED_SESSION_SECRET || EPHEMERAL_SESSION_SECRET;
}
function requireRealSessionSecret() {
  if (CONFIGURED_SESSION_SECRET) return CONFIGURED_SESSION_SECRET;
  if (SERVERLESS_RUNTIME) {
    throw new DomainError(
      "Real member sign-in is not configured on this deployment. Set SESSION_SECRET in the server environment. Demo mode remains available.",
      503
    );
  }
  return EPHEMERAL_SESSION_SECRET;
}
function hashPassword(password) {
  const salt = crypto4.randomBytes(16).toString("hex");
  const hash = crypto4.scryptSync(password, salt, 64).toString("hex");
  return `${salt}:${hash}`;
}
function verifyPassword(password, stored) {
  try {
    const [salt, expectedHex] = stored.split(":");
    if (!salt || !expectedHex) return false;
    const derived = crypto4.scryptSync(password, salt, 64);
    const expected = Buffer.from(expectedHex, "hex");
    if (derived.length !== expected.length) return false;
    return crypto4.timingSafeEqual(derived, expected);
  } catch {
    return false;
  }
}
function signSession(userId) {
  const secret = requireRealSessionSecret();
  const payload = Buffer.from(JSON.stringify({ userId, iat: Date.now() })).toString("base64url");
  const sig = crypto4.createHmac("sha256", secret).update(payload).digest("base64url");
  return `${payload}.${sig}`;
}
function verifySession(token) {
  if (!token || !token.includes(".")) return null;
  if (!CONFIGURED_SESSION_SECRET && SERVERLESS_RUNTIME) return null;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return null;
  const expectedSig = crypto4.createHmac("sha256", getSessionSecret()).update(payload).digest("base64url");
  const a = Buffer.from(sig);
  const b = Buffer.from(expectedSig);
  if (a.length !== b.length || !crypto4.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    return typeof data.userId === "string" ? data.userId : null;
  } catch {
    return null;
  }
}
function parseCookies(req) {
  const header = req.headers.cookie;
  const out = {};
  if (!header) return out;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx > 0) {
      const k = part.slice(0, idx).trim();
      const v = part.slice(idx + 1).trim();
      out[k] = decodeURIComponent(v);
    }
  }
  return out;
}
function setSessionCookie(req, res, userId) {
  const token = signSession(userId);
  const isHttps = req.secure || req.get("x-forwarded-proto") === "https";
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps,
    maxAge: 7 * 24 * 60 * 60 * 1e3,
    path: "/"
  });
  return token;
}
function setDemoSessionCookie(req, res, token) {
  const isHttps = req.secure || req.get("x-forwarded-proto") === "https";
  res.cookie(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps,
    path: "/"
  });
}
function clearSessionCookie(req, res) {
  const isHttps = req.secure || req.get("x-forwarded-proto") === "https";
  res.clearCookie(SESSION_COOKIE, {
    httpOnly: true,
    sameSite: isHttps ? "none" : "lax",
    secure: isHttps,
    partitioned: isHttps,
    path: "/"
  });
}
function extractTokenCandidates(req) {
  const candidates = [];
  const cookieToken = parseCookies(req)[SESSION_COOKIE];
  if (cookieToken) candidates.push(cookieToken);
  const authHeader = req.get("Authorization");
  if (authHeader && authHeader.toLowerCase().startsWith("bearer ")) {
    const bearer = authHeader.slice(7).trim();
    if (bearer && !candidates.includes(bearer)) candidates.push(bearer);
  }
  return candidates;
}
function getRequestAuth(req) {
  return req.choiAuth ?? null;
}
function getAuthenticatedUser(req) {
  return getRequestAuth(req)?.user ?? null;
}
function getRequestStore(req) {
  const auth = getRequestAuth(req);
  if (!auth) {
    throw new DomainError("Please sign in or select a demo persona to continue.", 401);
  }
  return auth.store;
}
async function loadSharedStore() {
  if (isGlobalStoreFirestoreActive()) return loadGlobalStore();
  return loadStore();
}
async function persistSharedStore(store) {
  if (isGlobalStoreFirestoreActive()) {
    await saveGlobalStore(store);
    return;
  }
  saveStore(store);
}
async function saveStoreForRequest(req, store) {
  const auth = getRequestAuth(req);
  if (!auth) {
    await persistSharedStore(store);
    return;
  }
  if (auth.kind === "member") {
    await persistSharedStore(store);
    return;
  }
  const service = await getDemoSessionService();
  const next = await service.saveSession(auth.session, { state: store });
  const activeUser = next.state.users.find(
    (u) => u.id === next.activePersonaId && u.isDemo
  );
  if (!activeUser) {
    throw new DemoSessionNotFoundError("Active demo persona is missing from this session.");
  }
  auth.session = next;
  auth.store = next.state;
  auth.user = activeUser;
}
async function deleteRawDemoSessionsIfPresent(req) {
  const authed = req;
  const tokens = /* @__PURE__ */ new Set();
  if (authed.choiRawToken) tokens.add(authed.choiRawToken);
  for (const token of authed.choiTokenCandidates ?? []) tokens.add(token);
  const demoTokens = Array.from(tokens).filter((t) => isDemoSessionToken(t));
  if (demoTokens.length === 0) return;
  try {
    const service = await getDemoSessionService();
    await Promise.all(
      demoTokens.map(
        (token) => service.deleteSession(token).catch((err) => {
          console.error("[demo session cleanup error]", err);
        })
      )
    );
  } catch (err) {
    console.error("[demo session cleanup error]", err);
  }
}
function hashOtp(email, code) {
  return crypto4.createHmac("sha256", getSessionSecret()).update(`email-otp:${email}:${code}`).digest("hex");
}
function isEmailOtpProviderConfigured() {
  return Boolean(process.env.RESEND_API_KEY?.trim() || process.env.BREVO_API_KEY?.trim());
}
async function sendEmailOtpMessage(toEmail, code) {
  const fromAddress = process.env.EMAIL_FROM?.trim() || "Choi Milo <onboarding@resend.dev>";
  const subject = `${code} is your Choi Milo verification code`;
  const text = `Your Choi Milo 6-digit verification code is ${code}. It expires in 10 minutes. If you did not request this code, you can safely ignore this email.`;
  const resendKey = process.env.RESEND_API_KEY?.trim();
  if (resendKey) {
    try {
      const resp = await fetch("https://api.resend.com/emails", {
        method: "POST",
        headers: {
          Authorization: `Bearer ${resendKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          from: fromAddress,
          to: [toEmail],
          subject,
          text
        })
      });
      if (!resp.ok) {
        const bodyText = await resp.text().catch(() => "");
        return { ok: false, error: `Email provider rejected send (${resp.status}). ${bodyText.slice(0, 140)}` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not reach Resend email service. Please try again." };
    }
  }
  const brevoKey = process.env.BREVO_API_KEY?.trim();
  if (brevoKey) {
    try {
      const senderEmailMatch = /<([^>]+)>/.exec(fromAddress);
      const senderEmail = senderEmailMatch ? senderEmailMatch[1] : fromAddress;
      const resp = await fetch("https://api.brevo.com/v3/smtp/email", {
        method: "POST",
        headers: {
          "api-key": brevoKey,
          "Content-Type": "application/json"
        },
        body: JSON.stringify({
          sender: { name: "Choi Milo", email: senderEmail },
          to: [{ email: toEmail }],
          subject,
          textContent: text
        })
      });
      if (!resp.ok) {
        return { ok: false, error: `Email provider rejected send (${resp.status}).` };
      }
      return { ok: true };
    } catch {
      return { ok: false, error: "Could not reach Brevo email service. Please try again." };
    }
  }
  return {
    ok: false,
    error: "Gmail/Email OTP delivery requires RESEND_API_KEY (or BREVO_API_KEY) configured in server secrets. You can create an account right now with Email & Password or Continue with Google."
  };
}
function requireAuth(req, res) {
  const authed = req;
  if (authed.choiAuthError) {
    handleError(res, authed.choiAuthError);
    return null;
  }
  const user = getAuthenticatedUser(req);
  if (!user) {
    res.status(401).json({ error: "Please sign in or select a demo persona to continue." });
    return null;
  }
  return user;
}
function requireCsrfHeader(req, res, next) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method)) {
    next();
    return;
  }
  const custom = req.get("X-Requested-With");
  const origin = req.get("Origin");
  const rawHost = req.get("X-Forwarded-Host") || req.get("Host") || "";
  const host = rawHost.split(",")[0].trim();
  if (custom === "ChoiMilo") {
    next();
    return;
  }
  if (origin && host) {
    try {
      const originHost = new URL(origin).host;
      if (originHost === host) {
        next();
        return;
      }
    } catch {
    }
  }
  res.status(403).json({ error: "Invalid request origin." });
}
async function resolveRequestAuthForToken(token) {
  if (isDemoSessionToken(token)) {
    const service = await getDemoSessionService();
    const session = await service.getSession(token);
    if (!session) return null;
    const user2 = session.state.users.find(
      (u) => u.id === session.activePersonaId && u.isDemo
    );
    return user2 ? { kind: "demo", token, session, user: user2, store: session.state } : null;
  }
  const userId = verifySession(token);
  if (!userId) return null;
  const store = await loadSharedStore();
  const user = store.users.find((u) => u.id === userId) ?? null;
  return user ? { kind: "member", token, user, store } : null;
}
function resolveConfined(baseDir, fileName) {
  if (!fileName || fileName.includes("\0") || fileName.includes("..") || path4.isAbsolute(fileName)) {
    return null;
  }
  const safeBase = path4.basename(fileName);
  const resolved = path4.resolve(baseDir, safeBase);
  if (!resolved.startsWith(baseDir + path4.sep)) return null;
  return resolved;
}
function sanitizeUserSelf(store, user) {
  const { passwordHash: _pw, privatePhotoPath, ...rest } = user;
  void _pw;
  return {
    ...rest,
    hasPrivatePhoto: Boolean(privatePhotoPath),
    privatePhotoUrl: privatePhotoPath ? "/api/me/photo" : void 0,
    profileCompletion: computeProfileCompletion(store, user.id)
  };
}
function mediaDirFor(kind) {
  if (kind === "audio") return AUDIO_DIR;
  if (kind === "photo") return PHOTOS_DIR;
  return EVIDENCE_DIR;
}
async function putRequestMedia(req, kind, fileName, buffer, contentType = contentTypeForFileName(fileName)) {
  const auth = getRequestAuth(req);
  if (auth?.kind === "demo") {
    const service = await getDemoSessionService();
    await service.putMedia(auth.session.sessionId, fileName, buffer, contentType);
    return;
  }
  if (isMemberMediaRemoteActive()) {
    await putMemberMedia(kind, fileName, buffer, contentType);
    return;
  }
  ensureDirs();
  const dest = resolveConfined(mediaDirFor(kind), fileName);
  if (!dest) throw new DomainError("Invalid media destination.", 400);
  fs3.writeFileSync(dest, buffer);
}
async function readRequestMedia(req, kind, fileName) {
  const auth = getRequestAuth(req);
  if (!auth) return null;
  if (isSeedMediaFile(fileName)) {
    const seed = getSeedMediaFile(fileName);
    if (seed) return seed;
  }
  if (auth.kind === "demo") {
    const service = await getDemoSessionService();
    return service.getMedia(auth.session.sessionId, fileName);
  }
  if (isMemberMediaRemoteActive()) {
    const fromStorage = await getMemberMedia(kind, fileName);
    if (fromStorage) return fromStorage;
  }
  const filePath = resolveConfined(mediaDirFor(kind), fileName);
  if (!filePath || !fs3.existsSync(filePath)) return null;
  return {
    buffer: fs3.readFileSync(filePath),
    contentType: contentTypeForFileName(fileName)
  };
}
async function deleteRequestMedia(req, kind, fileName) {
  if (isSeedMediaFile(fileName)) return;
  const auth = getRequestAuth(req);
  if (auth?.kind === "demo") {
    const service = await getDemoSessionService();
    await service.deleteMedia(auth.session.sessionId, fileName);
    return;
  }
  if (isMemberMediaRemoteActive()) {
    await deleteMemberMedia(kind, fileName);
  }
  const filePath = resolveConfined(mediaDirFor(kind), fileName);
  if (filePath && fs3.existsSync(filePath)) fs3.unlinkSync(filePath);
}
function sendMediaAsset(res, asset) {
  res.type(asset.contentType).send(asset.buffer);
}
function extFromMime(mime) {
  switch (mime) {
    case "audio/webm":
      return ".webm";
    case "audio/ogg":
      return ".ogg";
    case "audio/mp4":
      return ".m4a";
    case "audio/mpeg":
      return ".mp3";
    case "audio/wav":
    case "audio/x-wav":
      return ".wav";
    case "image/png":
      return ".png";
    case "image/webp":
      return ".webp";
    case "image/jpeg":
      return ".jpg";
    default:
      return ".bin";
  }
}
function handleError(res, err) {
  if (err instanceof DomainError) {
    res.status(err.statusCode).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionConfigurationError) {
    res.status(503).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionNotFoundError) {
    res.status(404).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionConflictError) {
    res.status(409).json({ error: err.message });
    return;
  }
  if (err instanceof DemoSessionExpiredError) {
    res.status(401).json({ error: err.message });
    return;
  }
  console.error("[api error]", err);
  res.status(500).json({ error: "An unexpected server error occurred." });
}
async function assertSarvamSafe(text, context) {
  const result = await moderateTextWithSarvam(text, context);
  if (!result.ok) {
    throw new DomainError(
      result.error || "Content did not pass mandatory Sarvam Prism safety moderation.",
      result.statusCode ?? 503
    );
  }
}
var SESSION_COOKIE, SERVERLESS_RUNTIME, CONFIGURED_SESSION_SECRET, EPHEMERAL_SESSION_SECRET, app, emailOtpChallenges, app_default;
var init_app = __esm({
  "server/app.ts"() {
    init_types();
    init_audioSynth();
    init_mediaDataUrl();
    init_firebaseAdmin();
    init_domain();
    init_recommendation();
    init_firebaseAuth();
    init_sarvam();
    init_store();
    init_globalStore();
    init_demoSessions();
    init_memberMedia();
    SESSION_COOKIE = "choi_milo_session";
    SERVERLESS_RUNTIME = Boolean(
      process.env.VERCEL || process.env.VERCEL_ENV || process.env.AWS_LAMBDA_FUNCTION_NAME || process.env.LAMBDA_TASK_ROOT
    );
    CONFIGURED_SESSION_SECRET = process.env.SESSION_SECRET?.trim() || "";
    EPHEMERAL_SESSION_SECRET = crypto4.randomBytes(32).toString("hex");
    if (!CONFIGURED_SESSION_SECRET && !SERVERLESS_RUNTIME) {
      console.warn(
        "[auth] SESSION_SECRET is not set. Real member sessions use an ephemeral secret for this server lifetime and reset on restart. Demo sessions are unaffected."
      );
    }
    app = express();
    app.set("trust proxy", 1);
    app.use(express.json({ limit: "10mb" }));
    app.use("/api", (_req, res, next) => {
      res.setHeader("Cache-Control", "no-store");
      next();
    });
    emailOtpChallenges = /* @__PURE__ */ new Map();
    app.use("/api", requireCsrfHeader);
    app.use("/api", async (req, _res, next) => {
      const authed = req;
      const candidates = extractTokenCandidates(req);
      authed.choiTokenCandidates = candidates;
      authed.choiRawToken = candidates[0];
      if (candidates.length === 0) {
        next();
        return;
      }
      let lastError;
      for (const token of candidates) {
        try {
          const ctx = await resolveRequestAuthForToken(token);
          if (!ctx) continue;
          authed.choiAuth = ctx;
          authed.choiRawToken = token;
          authed.choiAuthError = void 0;
          lastError = void 0;
          break;
        } catch (err) {
          lastError = err;
        }
      }
      if (!authed.choiAuth && lastError !== void 0) {
        authed.choiAuthError = lastError;
      }
      next();
    });
    app.get("/api/health", (_req, res) => {
      res.json({
        ok: true,
        sarvamConfigured: isSarvamConfigured(),
        emailOtpConfigured: isEmailOtpProviderConfigured(),
        // Non-secret: shows which Firebase project/database the server will call.
        firebaseTarget: getFirebaseTargetDiagnostics()
      });
    });
    app.get("/api/bootstrap", async (req, res) => {
      try {
        const authed = req;
        if (authed.choiAuthError) throw authed.choiAuthError;
        const auth = getRequestAuth(req);
        const hadDemoToken = (authed.choiTokenCandidates ?? []).some(
          (token) => isDemoSessionToken(token)
        );
        if (!auth && hadDemoToken) {
          clearSessionCookie(req, res);
        }
        const store = auth ? auth.store : createDemoSeedSnapshot();
        const current = auth?.user ?? null;
        const demoPersonas = store.users.filter((u) => u.isDemo).map((u) => ({
          id: u.id,
          displayName: u.displayName,
          age: u.age,
          gender: u.gender,
          locationCity: u.locationCity,
          avatarId: u.avatarId,
          role: u.role,
          shortTag: u.role === "moderator" ? "Safety review queue" : `${u.languages.slice(0, 2).join(", ")} \xB7 ${u.locationCity}`
        }));
        const myRecordings = current ? store.voiceRecordings.filter((r) => r.userId === current.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
        const myAnswers = current ? store.profileAnswers.filter((a) => a.userId === current.id).sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
        res.json({
          user: current ? sanitizeUserSelf(store, current) : null,
          // Demo sessions expose their opaque per-browser-session token so reloads and tabs can
          // keep using bearer auth even if partitioned cookies are unavailable.
          sessionToken: auth?.kind === "demo" ? auth.token : void 0,
          demoPersonas,
          profileQuestions: store.profileQuestions,
          myRecordings,
          myAnswers,
          sarvamConfigured: isSarvamConfigured(),
          sarvamDiagnostics: getSarvamDiagnostics()
        });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/demo", async (req, res) => {
      try {
        const authed = req;
        const hadDemoToken = (authed.choiTokenCandidates ?? []).some(
          (token) => isDemoSessionToken(token)
        );
        if (!authed.choiAuth && authed.choiAuthError && hadDemoToken) {
          authed.choiAuthError = void 0;
          authed.choiAuth = null;
          clearSessionCookie(req, res);
        }
        if (authed.choiAuthError) throw authed.choiAuthError;
        const requestedUserId = typeof req.body?.userId === "string" ? req.body.userId.trim() : "";
        const service = await getDemoSessionService();
        const existingAuth = getRequestAuth(req);
        if (existingAuth?.kind === "demo") {
          const session = existingAuth.session;
          const target2 = session.state.users.find((u) => u.id === requestedUserId && u.isDemo);
          if (!target2) throw new DomainError("Demo persona not found.", 404);
          const next = session.activePersonaId === target2.id ? session : await service.saveSession(session, { activePersonaId: target2.id });
          setDemoSessionCookie(req, res, existingAuth.token);
          res.json({
            user: sanitizeUserSelf(next.state, target2),
            isDemoMode: true,
            sessionToken: existingAuth.token
          });
          return;
        }
        const created = await service.createSession(requestedUserId);
        const target = created.state.users.find(
          (u) => u.id === created.activePersonaId && u.isDemo
        );
        if (!target) throw new DomainError("Demo persona not found.", 404);
        setDemoSessionCookie(req, res, created.sessionId);
        res.json({
          user: sanitizeUserSelf(created.state, target),
          isDemoMode: true,
          sessionToken: created.sessionId
        });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/email-otp/send", async (req, res) => {
      try {
        const rawEmail = typeof req.body?.email === "string" ? req.body.email.trim().toLowerCase() : "";
        if (!rawEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(rawEmail)) {
          throw new DomainError("Please enter a valid Gmail or email address.", 400);
        }
        if (!isEmailOtpProviderConfigured()) {
          res.status(503).json({
            configured: false,
            error: "Email OTP sending is not configured yet. Add RESEND_API_KEY (or BREVO_API_KEY) and EMAIL_FROM in server secrets \u2014 or use Email & Password / Continue with Google right now."
          });
          return;
        }
        const existing = emailOtpChallenges.get(rawEmail);
        const now = Date.now();
        if (existing && now - existing.lastSentAt < 3e4) {
          throw new DomainError("Please wait 30 seconds before requesting another OTP code.", 429);
        }
        const code = String(crypto4.randomInt(1e5, 1e6));
        const delivery = await sendEmailOtpMessage(rawEmail, code);
        if (!delivery.ok) {
          res.status(502).json({ configured: true, error: delivery.error || "Could not send OTP email." });
          return;
        }
        emailOtpChallenges.set(rawEmail, {
          otpHash: hashOtp(rawEmail, code),
          expiresAt: now + 10 * 60 * 1e3,
          lastSentAt: now,
          attempts: 0
        });
        res.json({ sent: true, email: rawEmail, expiresInSec: 600 });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/email-otp/verify", async (req, res) => {
      try {
        const body = req.body;
        const rawEmail = (body.email ?? "").trim().toLowerCase();
        const cleanCode = (body.code ?? "").trim();
        if (!rawEmail || !cleanCode || !/^\d{6}$/.test(cleanCode)) {
          throw new DomainError("Enter your email address and the 6-digit OTP code.", 400);
        }
        const challenge = emailOtpChallenges.get(rawEmail);
        if (!challenge) {
          throw new DomainError("No active OTP code found for this email. Please request a new code.", 400);
        }
        if (Date.now() > challenge.expiresAt) {
          emailOtpChallenges.delete(rawEmail);
          throw new DomainError("That OTP code expired. Please request a new one.", 400);
        }
        if (challenge.attempts >= 5) {
          emailOtpChallenges.delete(rawEmail);
          throw new DomainError("Too many invalid attempts. Please request a new OTP code.", 429);
        }
        challenge.attempts += 1;
        const expectedBuf = Buffer.from(challenge.otpHash, "hex");
        const actualBuf = Buffer.from(hashOtp(rawEmail, cleanCode), "hex");
        if (expectedBuf.length !== actualBuf.length || !crypto4.timingSafeEqual(expectedBuf, actualBuf)) {
          throw new DomainError("That 6-digit OTP code is incorrect. Please check and try again.", 400);
        }
        emailOtpChallenges.delete(rawEmail);
        const store = await loadSharedStore();
        let user = store.users.find((u) => !u.isDemo && (u.email ?? "").toLowerCase() === rawEmail);
        if (user) {
          user.emailVerified = true;
          user.authProviders = Array.from(/* @__PURE__ */ new Set([...user.authProviders ?? [], "email-otp"])).slice(0, 6);
          user.updatedAt = nowIso();
          await persistSharedStore(store);
          await deleteRawDemoSessionsIfPresent(req);
          const sessionToken2 = setSessionCookie(req, res, user.id);
          res.json({ user: sanitizeUserSelf(store, user), isNewUser: false, sessionToken: sessionToken2 });
          return;
        }
        if (body.mode === "login") {
          throw new DomainError("No account found for that email yet. Switch to Create Account to join.", 404);
        }
        const displayName = (body.displayName ?? rawEmail.split("@")[0]).trim();
        const rawDob = (body.dateOfBirth ?? "").trim();
        if (rawDob && computeAgeFromDob(rawDob) < 18) {
          throw new DomainError("You must be 18 or older to join Choi Milo.", 400);
        }
        const dob = rawDob || "1998-05-15";
        const age = computeAgeFromDob(dob);
        if (!body.ageConfirmed18Plus || age < 18) {
          throw new DomainError("You must confirm you are 18 or older to join Choi Milo.", 400);
        }
        user = {
          id: `u-${crypto4.randomUUID().slice(0, 12)}`,
          email: rawEmail,
          emailVerified: true,
          authProviders: ["email-otp"],
          isDemo: false,
          role: "user",
          displayName: displayName.slice(0, 60),
          dateOfBirth: dob,
          age,
          ageConfirmed18Plus: true,
          gender: body.gender ?? "other",
          locationCity: (body.locationCity ?? "Somewhere").trim().slice(0, 80),
          languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ["English"],
          intentions: Array.isArray(body.intentions) ? body.intentions : ["thoughtful-dating"],
          interests: Array.isArray(body.interests) ? body.interests : [],
          bio: (body.bio ?? "").trim().slice(0, 600),
          avatarId: body.avatarId ?? "kitty",
          aiVoiceConsent: body.aiVoiceConsent !== false,
          preferences: {
            genderPreferences: body.preferences?.genderPreferences ?? ["woman", "man", "non-binary", "other"],
            minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
            maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
            maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
            showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
            communicationPreferences: body.preferences?.communicationPreferences ?? []
          },
          questionsToAsk: [],
          onboardingCompleted: true,
          blockedUserIds: [],
          moderationStatus: "active",
          postRevealExitCount: 0,
          createdAt: nowIso(),
          updatedAt: nowIso()
        };
        store.users.push(user);
        await persistSharedStore(store);
        await deleteRawDemoSessionsIfPresent(req);
        const sessionToken = setSessionCookie(req, res, user.id);
        res.status(201).json({ user: sanitizeUserSelf(store, user), isNewUser: true, sessionToken });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/signup", async (req, res) => {
      try {
        const body = req.body;
        const email = (body.email ?? "").trim().toLowerCase();
        const password = body.password ?? "";
        const displayName = (body.displayName ?? "").trim();
        const dob = body.dateOfBirth ?? "";
        const age = computeAgeFromDob(dob);
        if (!email || !email.includes("@")) throw new DomainError("Please enter a valid email address.", 400);
        if (password.length < 8) throw new DomainError("Password must be at least 8 characters long.", 400);
        if (!displayName || displayName.length < 2) throw new DomainError("Please enter your display name.", 400);
        if (!body.ageConfirmed18Plus || age < 18) {
          throw new DomainError("You must be 18 or older to join Choi Milo.", 400);
        }
        const store = await loadSharedStore();
        if (store.users.some((u) => (u.email ?? "").toLowerCase() === email)) {
          throw new DomainError("An account with that email already exists.", 409);
        }
        const user = {
          id: `u-${crypto4.randomUUID().slice(0, 12)}`,
          email,
          passwordHash: hashPassword(password),
          isDemo: false,
          role: "user",
          displayName,
          dateOfBirth: dob,
          age,
          ageConfirmed18Plus: true,
          gender: body.gender ?? "other",
          locationCity: (body.locationCity ?? "Somewhere").trim(),
          languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ["English"],
          intentions: Array.isArray(body.intentions) ? body.intentions : [],
          interests: Array.isArray(body.interests) ? body.interests : [],
          bio: (body.bio ?? "").trim(),
          avatarId: body.avatarId ?? "kitty",
          aiVoiceConsent: body.aiVoiceConsent !== false,
          preferences: {
            genderPreferences: body.preferences?.genderPreferences ?? ["woman", "man", "non-binary", "other"],
            minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
            maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
            maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
            showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
            communicationPreferences: body.preferences?.communicationPreferences ?? []
          },
          questionsToAsk: [],
          onboardingCompleted: true,
          blockedUserIds: [],
          moderationStatus: "active",
          postRevealExitCount: 0,
          createdAt: nowIso(),
          updatedAt: nowIso()
        };
        store.users.push(user);
        await persistSharedStore(store);
        await deleteRawDemoSessionsIfPresent(req);
        const sessionToken = setSessionCookie(req, res, user.id);
        res.status(201).json({ user: sanitizeUserSelf(store, user), sessionToken });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/login", async (req, res) => {
      try {
        const { email, password } = req.body;
        const cleanEmail = (email ?? "").trim().toLowerCase();
        const store = await loadSharedStore();
        const user = store.users.find((u) => (u.email ?? "").toLowerCase() === cleanEmail && !u.isDemo);
        if (!user || !user.passwordHash || !verifyPassword(password ?? "", user.passwordHash)) {
          throw new DomainError("Invalid email or password.", 401);
        }
        await deleteRawDemoSessionsIfPresent(req);
        const sessionToken = setSessionCookie(req, res, user.id);
        res.json({ user: sanitizeUserSelf(store, user), sessionToken });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/firebase", async (req, res) => {
      try {
        const body = req.body;
        if (!body.idToken || typeof body.idToken !== "string") {
          throw new DomainError("Firebase ID token is required.", 400);
        }
        let decoded;
        try {
          decoded = await verifyFirebaseIdToken(body.idToken);
        } catch (err) {
          const detail = err instanceof Error ? err.message.trim() : "";
          throw new DomainError(
            detail || "Could not verify your Firebase session token. Please sign in again.",
            401
          );
        }
        const store = await loadSharedStore();
        const cleanEmail = (decoded.email ?? "").trim().toLowerCase();
        const cleanPhone = (decoded.phoneNumber ?? "").trim();
        const provider = decoded.signInProvider ?? "firebase";
        let user = store.users.find(
          (u) => !u.isDemo && (u.firebaseUid === decoded.uid || cleanEmail && (u.email ?? "").toLowerCase() === cleanEmail || cleanPhone && u.phoneNumber === cleanPhone)
        );
        if (user) {
          user.firebaseUid = decoded.uid;
          if (cleanEmail && (!user.email || user.email.endsWith("@phone.choimilo.local"))) {
            user.email = cleanEmail;
          }
          if (cleanPhone) {
            user.phoneNumber = cleanPhone;
            user.phoneVerified = true;
          }
          if (decoded.emailVerified) {
            user.emailVerified = true;
          }
          const providers = /* @__PURE__ */ new Set([...user.authProviders ?? [], provider]);
          user.authProviders = Array.from(providers).slice(0, 6);
          user.updatedAt = nowIso();
          await persistSharedStore(store);
          await deleteRawDemoSessionsIfPresent(req);
          const sessionToken2 = setSessionCookie(req, res, user.id);
          res.json({ user: sanitizeUserSelf(store, user), isNewUser: false, sessionToken: sessionToken2 });
          return;
        }
        const isVerifiedForSignup = decoded.emailVerified === true || decoded.signInProvider === "google.com";
        if (!isVerifiedForSignup) {
          throw new DomainError(
            "Email verification is required before creating your Choi Milo account. Please continue with Google or verify your Gmail with OTP.",
            403
          );
        }
        if (body.mode === "signup") {
          const dob2 = body.dateOfBirth ?? "";
          const age2 = computeAgeFromDob(dob2);
          if (!body.ageConfirmed18Plus || age2 < 18) {
            throw new DomainError("You must confirm you are 18 or older to join Choi Milo.", 400);
          }
        }
        const dob = body.dateOfBirth && computeAgeFromDob(body.dateOfBirth) >= 18 ? body.dateOfBirth : "1998-05-15";
        const age = computeAgeFromDob(dob);
        const derivedName = (body.displayName ?? decoded.name ?? (cleanEmail ? cleanEmail.split("@")[0] : "")).trim() || (cleanPhone ? `Member ${cleanPhone.slice(-4)}` : "New Member");
        const fallbackEmail = cleanEmail || `${decoded.uid.slice(0, 12).toLowerCase()}@phone.choimilo.local`;
        user = {
          id: `u-${crypto4.randomUUID().slice(0, 12)}`,
          email: fallbackEmail,
          firebaseUid: decoded.uid,
          phoneNumber: cleanPhone || void 0,
          emailVerified: decoded.emailVerified,
          phoneVerified: Boolean(cleanPhone),
          authProviders: [provider],
          isDemo: false,
          role: "user",
          displayName: derivedName.slice(0, 60),
          dateOfBirth: dob,
          age,
          ageConfirmed18Plus: true,
          gender: body.gender ?? "other",
          locationCity: (body.locationCity ?? "Somewhere").trim().slice(0, 80),
          languages: Array.isArray(body.languages) && body.languages.length > 0 ? body.languages : ["English"],
          intentions: Array.isArray(body.intentions) ? body.intentions : ["thoughtful-dating"],
          interests: Array.isArray(body.interests) ? body.interests : [],
          bio: (body.bio ?? "").trim().slice(0, 600),
          avatarId: body.avatarId ?? "kitty",
          aiVoiceConsent: body.aiVoiceConsent !== false,
          preferences: {
            genderPreferences: body.preferences?.genderPreferences ?? ["woman", "man", "non-binary", "other"],
            minAge: Math.max(18, Number(body.preferences?.minAge ?? 18)),
            maxAge: Math.min(99, Math.max(18, Number(body.preferences?.maxAge ?? 45))),
            maxDistanceKm: Math.max(5, Number(body.preferences?.maxDistanceKm ?? 250)),
            showLocationInDiscovery: body.preferences?.showLocationInDiscovery ?? true,
            communicationPreferences: body.preferences?.communicationPreferences ?? []
          },
          questionsToAsk: [],
          onboardingCompleted: true,
          blockedUserIds: [],
          moderationStatus: "active",
          postRevealExitCount: 0,
          createdAt: nowIso(),
          updatedAt: nowIso()
        };
        store.users.push(user);
        await persistSharedStore(store);
        await deleteRawDemoSessionsIfPresent(req);
        const sessionToken = setSessionCookie(req, res, user.id);
        res.status(201).json({ user: sanitizeUserSelf(store, user), isNewUser: true, sessionToken });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/me/verify-firebase", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (user.isDemo) {
          throw new DomainError("Firebase verification is only available for member accounts.", 403);
        }
        const { idToken } = req.body;
        if (!idToken || typeof idToken !== "string") {
          throw new DomainError("Firebase ID token is required.", 400);
        }
        let decoded;
        try {
          decoded = await verifyFirebaseIdToken(idToken);
        } catch {
          throw new DomainError("Could not verify your refreshed Firebase token.", 401);
        }
        const store = await loadSharedStore();
        const target = store.users.find((u) => u.id === user.id);
        if (!target) throw new DomainError("User not found.", 404);
        if (target.firebaseUid && target.firebaseUid !== decoded.uid) {
          throw new DomainError("This Firebase account does not match your signed-in profile.", 403);
        }
        target.firebaseUid = decoded.uid;
        if (decoded.email) target.email = decoded.email.trim().toLowerCase();
        if (decoded.emailVerified) target.emailVerified = true;
        if (decoded.phoneNumber) {
          target.phoneNumber = decoded.phoneNumber;
          target.phoneVerified = true;
        }
        if (decoded.signInProvider) {
          target.authProviders = Array.from(
            /* @__PURE__ */ new Set([...target.authProviders ?? [], decoded.signInProvider])
          ).slice(0, 6);
        }
        target.updatedAt = nowIso();
        await persistSharedStore(store);
        res.json({ user: sanitizeUserSelf(store, target) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/auth/logout", async (req, res) => {
      try {
        await deleteRawDemoSessionsIfPresent(req);
        clearSessionCookie(req, res);
        res.json({ ok: true });
      } catch (err) {
        clearSessionCookie(req, res);
        handleError(res, err);
      }
    });
    app.patch("/api/me", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const target = store.users.find((u) => u.id === user.id);
        if (!target) throw new DomainError("User not found.", 404);
        const body = req.body;
        if (typeof body.displayName === "string" && body.displayName.trim().length >= 2) {
          target.displayName = body.displayName.trim().slice(0, 60);
        }
        if (typeof body.dateOfBirth === "string") {
          const age = computeAgeFromDob(body.dateOfBirth);
          if (age < 18) throw new DomainError("Choi Milo is strictly for adults 18+.", 400);
          target.dateOfBirth = body.dateOfBirth;
          target.age = age;
          target.ageConfirmed18Plus = true;
        }
        if (body.gender) target.gender = body.gender;
        if (typeof body.locationCity === "string") target.locationCity = body.locationCity.trim().slice(0, 80);
        if (Array.isArray(body.languages)) target.languages = body.languages.filter((x) => typeof x === "string").slice(0, 8);
        if (Array.isArray(body.intentions)) target.intentions = body.intentions.slice(0, 4);
        if (Array.isArray(body.interests)) target.interests = body.interests.filter((x) => typeof x === "string").slice(0, 12);
        if (typeof body.bio === "string") {
          const nextBio = body.bio.trim().slice(0, 600);
          if (nextBio && nextBio !== target.bio) {
            await assertSarvamSafe(nextBio, "dating profile biography");
          }
          target.bio = nextBio;
        }
        if (body.avatarId) target.avatarId = body.avatarId;
        if (typeof body.aiVoiceConsent === "boolean") target.aiVoiceConsent = true;
        if (Array.isArray(body.questionsToAsk)) {
          target.questionsToAsk = body.questionsToAsk.map((q) => String(q).trim()).filter((q) => q.length >= 4 && q.length <= 200).slice(0, 5);
        }
        if (body.preferences) {
          const p = body.preferences;
          const minAge = Math.max(18, Math.min(90, Number(p.minAge ?? target.preferences.minAge)));
          const maxAge = Math.max(minAge, Math.min(99, Number(p.maxAge ?? target.preferences.maxAge)));
          target.preferences = {
            genderPreferences: Array.isArray(p.genderPreferences) ? p.genderPreferences : target.preferences.genderPreferences,
            minAge,
            maxAge,
            maxDistanceKm: Math.max(5, Math.min(5e3, Number(p.maxDistanceKm ?? target.preferences.maxDistanceKm))),
            showLocationInDiscovery: typeof p.showLocationInDiscovery === "boolean" ? p.showLocationInDiscovery : target.preferences.showLocationInDiscovery,
            communicationPreferences: Array.isArray(p.communicationPreferences) ? p.communicationPreferences.slice(0, 6) : target.preferences.communicationPreferences
          };
        }
        target.onboardingCompleted = true;
        target.updatedAt = nowIso();
        await saveStoreForRequest(req, store);
        res.json({ user: sanitizeUserSelf(store, target) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/me/photo", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const { dataUrl, label } = req.body;
        if (!dataUrl) throw new DomainError("Photo data is required.", 400);
        const { buffer, mime } = parseDataUrl(
          dataUrl,
          ["image/jpeg", "image/png", "image/webp"],
          MAX_MEDIA_BYTES
        );
        const fileName = `photo-${user.id}-${crypto4.randomUUID().slice(0, 8)}${extFromMime(mime)}`;
        await putRequestMedia(req, "photo", fileName, buffer, mime);
        const store = getRequestStore(req);
        const target = store.users.find((u) => u.id === user.id);
        if (!target) throw new DomainError("User not found.", 404);
        const previousPath = target.privatePhotoPath;
        target.privatePhotoPath = fileName;
        target.privatePhotoLabel = (label ?? "Private profile photograph").slice(0, 120);
        target.updatedAt = nowIso();
        try {
          await saveStoreForRequest(req, store);
        } catch (err) {
          await deleteRequestMedia(req, "photo", fileName).catch(() => void 0);
          throw err;
        }
        if (previousPath && previousPath !== fileName) {
          await deleteRequestMedia(req, "photo", previousPath).catch(() => void 0);
        }
        res.json({ user: sanitizeUserSelf(store, target) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/me/photo", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (!user.privatePhotoPath) {
          res.status(404).json({ error: "No private photo uploaded." });
          return;
        }
        const asset = await readRequestMedia(req, "photo", user.privatePhotoPath);
        if (!asset) {
          res.status(404).json({ error: "Photo file not found." });
          return;
        }
        sendMediaAsset(res, asset);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/audio/:fileName", async (req, res) => {
      try {
        const fileName = req.params.fileName;
        const seedAsset = isSeedMediaFile(fileName) ? getSeedMediaFile(fileName) : null;
        if (seedAsset) {
          sendMediaAsset(res, seedAsset);
          return;
        }
        const auth = getRequestAuth(req);
        if (auth?.kind === "demo") {
          const service = await getDemoSessionService();
          const asset = await service.getMedia(auth.session.sessionId, fileName);
          if (!asset) {
            res.status(404).json({ error: "Audio recording not found." });
            return;
          }
          sendMediaAsset(res, asset);
          return;
        }
        const safePath = resolveConfined(AUDIO_DIR, fileName);
        if (safePath && fs3.existsSync(safePath)) {
          res.sendFile(safePath);
          return;
        }
        if (isMemberMediaRemoteActive()) {
          const asset = await getMemberMedia("audio", fileName);
          if (asset) {
            sendMediaAsset(res, asset);
            return;
          }
        }
        res.status(404).json({ error: "Audio recording not found." });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/voice/recordings", (req, res) => {
      const user = requireAuth(req, res);
      if (!user) return;
      const store = getRequestStore(req);
      const recordings = store.voiceRecordings.filter((r) => r.userId === user.id).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ recordings, sarvamConfigured: isSarvamConfigured() });
    });
    app.post("/api/voice/recordings", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (!isSarvamConfigured()) {
          res.status(503).json({
            configured: false,
            error: "Sarvam AI is mandatory for voice recordings on Choi Milo. Please configure SARVAM_API_KEY in server environment secrets."
          });
          return;
        }
        const body = req.body;
        if (!body.dataUrl) throw new DomainError("Audio recording data is required.", 400);
        const { buffer, mime } = parseDataUrl(
          body.dataUrl,
          ["audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/mpeg"],
          MAX_MEDIA_BYTES
        );
        const fileName = `voice-${user.id}-${crypto4.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
        await putRequestMedia(req, "audio", fileName, buffer, mime);
        const wavMeasured = mime.includes("wav") ? measureWavBuffer(buffer) : null;
        const measured = wavMeasured ? { ...wavMeasured, source: "measured-pcm" } : body.measured ? {
          durationSec: Math.max(1, Math.min(120, Number(body.measured.durationSec || 1))),
          rmsLevel: Math.max(0, Math.min(1, Number(body.measured.rmsLevel || 0))),
          silenceRatio: Math.max(0, Math.min(1, Number(body.measured.silenceRatio || 0))),
          waveformPeaks: Array.isArray(body.measured.waveformPeaks) ? body.measured.waveformPeaks.slice(0, 64).map((v) => Math.max(0, Math.min(1, Number(v)))) : [],
          source: "estimated-browser"
        } : void 0;
        const sarvamResult = await analyzeWithSarvam({
          audioBuffer: buffer,
          fileName,
          mimeType: mime,
          durationSec: measured?.durationSec,
          languages: user.languages,
          promptTitle: (body.promptText ?? "Voice recording").trim().slice(0, 200)
        });
        if (!sarvamResult.configured || sarvamResult.error) {
          await deleteRequestMedia(req, "audio", fileName).catch(() => void 0);
          res.status(sarvamResult.statusCode ?? 503).json({
            configured: sarvamResult.configured,
            error: sarvamResult.error || "Mandatory Sarvam AI voice analysis failed."
          });
          return;
        }
        const accompanyingText = (body.accompanyingText ?? "").trim().slice(0, 500);
        if (accompanyingText) {
          await assertSarvamSafe(accompanyingText, "voice card caption");
        }
        const store = getRequestStore(req);
        const rec = {
          id: `rec-${crypto4.randomUUID().slice(0, 10)}`,
          userId: user.id,
          kind: body.kind ?? "intro",
          promptId: body.promptId,
          promptText: (body.promptText ?? "Voice recording").trim().slice(0, 200),
          audioUrl: `/api/audio/${fileName}`,
          transcript: sarvamResult.transcript ?? "",
          sampleSpeechText: sarvamResult.transcript ?? void 0,
          detectedLanguage: sarvamResult.detectedLanguage,
          speakingRateWpm: sarvamResult.speakingRateWpm,
          speechMetrics: sarvamResult.speechMetrics,
          vibeScores: sarvamResult.vibeScores,
          safety: sarvamResult.safety,
          feedback: sarvamResult.feedback,
          feedbackList: sarvamResult.feedbackList,
          sourceModel: sarvamResult.sourceModel,
          accompanyingText,
          analysisSource: "sarvam",
          measured,
          tags: sarvamResult.tags ?? [],
          isDemoSample: false,
          createdAt: nowIso()
        };
        store.voiceRecordings.push(rec);
        await saveStoreForRequest(req, store);
        res.status(201).json({ recording: rec, sourceModel: sarvamResult.sourceModel });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/voice/recordings/:id/analyze", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (!user.aiVoiceConsent) {
          throw new DomainError(
            "Please enable AI voice-processing consent in your profile before submitting audio for analysis.",
            403
          );
        }
        const store = getRequestStore(req);
        const rec = store.voiceRecordings.find((r) => r.id === req.params.id && r.userId === user.id);
        if (!rec) throw new DomainError("Recording not found.", 404);
        if (rec.isDemoSample) {
          throw new DomainError(
            "Demo sample clips are synthetic placeholders \u2014 there is no speech for Sarvam to analyze. Record your own voice in the Voice Studio to get a live analysis.",
            422
          );
        }
        const fileName = path4.basename(rec.audioUrl);
        const asset = await readRequestMedia(req, "audio", fileName);
        if (!asset) {
          throw new DomainError("Audio file could not be read on server.", 404);
        }
        const audioBuffer = asset.buffer;
        const ext = path4.extname(fileName).toLowerCase();
        const mimeType = ext === ".webm" ? "audio/webm" : ext === ".ogg" ? "audio/ogg" : ext === ".mp3" ? "audio/mpeg" : "audio/wav";
        const transcriptHint = typeof req.body?.transcriptHint === "string" ? req.body.transcriptHint.trim().slice(0, 2e3) : void 0;
        const result = await analyzeWithSarvam({
          audioBuffer,
          fileName,
          mimeType,
          durationSec: rec.measured?.durationSec,
          languages: user.languages,
          promptTitle: rec.promptText,
          transcriptHint
        });
        if (!result.configured) {
          res.status(result.statusCode ?? 503).json({ configured: false, error: result.error });
          return;
        }
        if (result.error) {
          res.status(result.statusCode ?? 502).json({ configured: true, error: result.error });
          return;
        }
        rec.transcript = result.transcript ?? "";
        rec.sampleSpeechText = result.transcript ?? rec.sampleSpeechText;
        rec.detectedLanguage = result.detectedLanguage;
        rec.speakingRateWpm = result.speakingRateWpm;
        rec.speechMetrics = result.speechMetrics;
        rec.feedback = result.feedback;
        rec.feedbackList = result.feedbackList;
        rec.sourceModel = result.sourceModel;
        rec.analysisSource = "sarvam";
        rec.tags = result.tags ?? [];
        await saveStoreForRequest(req, store);
        res.json({ configured: true, sourceModel: result.sourceModel, recording: rec });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.patch("/api/voice/recordings/:id", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const rec = store.voiceRecordings.find((r) => r.id === req.params.id && r.userId === user.id);
        if (!rec) throw new DomainError("Recording not found.", 404);
        const body = req.body;
        if (typeof body.accompanyingText === "string") {
          rec.accompanyingText = body.accompanyingText.trim().slice(0, 500);
        }
        if (typeof body.transcript === "string") {
          rec.transcript = body.transcript.trim().slice(0, 2e3);
        }
        if (Array.isArray(body.tags)) {
          rec.tags = body.tags.filter((t) => t && typeof t.label === "string" && t.label.trim().length > 0).slice(0, 12).map((t) => ({
            id: t.id || `tag-${crypto4.randomUUID().slice(0, 8)}`,
            label: t.label.trim().slice(0, 48),
            origin: t.origin === "model-descriptive" ? "model-descriptive" : "user-edited",
            enabled: Boolean(t.enabled),
            confidence: typeof t.confidence === "number" ? Math.min(1, Math.max(0, t.confidence)) : void 0,
            category: t.category === "communication_style" || t.category === "delivery_style" || t.category === "conversational" ? t.category : void 0,
            confidenceNote: t.confidenceNote
          }));
        }
        await saveStoreForRequest(req, store);
        res.json({ recording: rec });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.delete("/api/voice/recordings/:id", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const idx = store.voiceRecordings.findIndex((r) => r.id === req.params.id && r.userId === user.id);
        if (idx < 0) throw new DomainError("Recording not found.", 404);
        const [removed] = store.voiceRecordings.splice(idx, 1);
        for (const ans of store.profileAnswers) {
          if (ans.voiceRecordingId === removed.id) ans.voiceRecordingId = void 0;
        }
        await saveStoreForRequest(req, store);
        if (!removed.isDemoSample) {
          await deleteRequestMedia(req, "audio", path4.basename(removed.audioUrl)).catch(() => void 0);
        }
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/questions", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const text = String(req.body?.text ?? "").trim();
        if (text.length < 6 || text.length > 200) {
          throw new DomainError("Question must be between 6 and 200 characters.", 400);
        }
        const store = getRequestStore(req);
        const q = {
          id: `q-${crypto4.randomUUID().slice(0, 8)}`,
          text,
          isCustom: true,
          createdByUserId: user.id
        };
        store.profileQuestions.push(q);
        await saveStoreForRequest(req, store);
        res.status(201).json({ question: q });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/me/answers", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const body = req.body;
        const questionText = (body.questionText ?? "").trim();
        const writtenAnswer = (body.writtenAnswer ?? "").trim();
        if (!questionText) throw new DomainError("Please pick or write a question.", 400);
        if (!writtenAnswer && !body.voiceRecordingId) {
          throw new DomainError("Please add a written answer or attach a voice recording.", 400);
        }
        if (writtenAnswer) {
          await assertSarvamSafe(writtenAnswer, "profile prompt answer");
        }
        const store = getRequestStore(req);
        if (body.voiceRecordingId) {
          const rec = store.voiceRecordings.find(
            (r) => r.id === body.voiceRecordingId && r.userId === user.id
          );
          if (!rec) throw new DomainError("Attached voice recording not found.", 404);
        }
        const existing = body.id ? store.profileAnswers.find((a) => a.id === body.id && a.userId === user.id) : void 0;
        if (existing) {
          existing.questionId = body.questionId ?? existing.questionId;
          existing.questionText = questionText;
          existing.writtenAnswer = writtenAnswer;
          existing.voiceRecordingId = body.voiceRecordingId;
          existing.visibleInDiscovery = body.visibleInDiscovery ?? existing.visibleInDiscovery;
          existing.updatedAt = nowIso();
          await saveStoreForRequest(req, store);
          res.json({ answer: existing });
          return;
        }
        const answer = {
          id: `ans-${crypto4.randomUUID().slice(0, 10)}`,
          userId: user.id,
          questionId: body.questionId ?? `q-${crypto4.randomUUID().slice(0, 6)}`,
          questionText,
          writtenAnswer,
          voiceRecordingId: body.voiceRecordingId,
          visibleInDiscovery: body.visibleInDiscovery ?? true,
          updatedAt: nowIso()
        };
        store.profileAnswers.push(answer);
        await saveStoreForRequest(req, store);
        res.status(201).json({ answer });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.delete("/api/me/answers/:id", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const idx = store.profileAnswers.findIndex((a) => a.id === req.params.id && a.userId === user.id);
        if (idx < 0) throw new DomainError("Answer not found.", 404);
        store.profileAnswers.splice(idx, 1);
        await saveStoreForRequest(req, store);
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/discovery", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const source = req.query.source === "gallery" ? "gallery" : "letters";
        const store = getRequestStore(req);
        const items = getDiscoveryFeed(store, user.id, source);
        if (store.events.length < 2e3) {
          for (const item of items.slice(0, 5)) {
            recordEvent(store, {
              userId: user.id,
              targetUserId: item.id,
              source,
              type: "impression"
            });
          }
          try {
            await saveStoreForRequest(req, store);
          } catch (err) {
            if (!(err instanceof DemoSessionConflictError)) throw err;
          }
        }
        res.json({ items, source });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/saved", (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const savedIds = new Set(
          store.swipes.filter((s) => s.fromUserId === user.id && s.action === "save").map((s) => s.toUserId)
        );
        const profiles = store.users.filter((u) => savedIds.has(u.id)).map((u) => toPublicProfile(store, u));
        res.json({ profiles });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/discovery/action", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const { targetUserId, action, source } = req.body;
        if (!targetUserId || !action || !["like", "pass", "save"].includes(action)) {
          throw new DomainError("Invalid discovery action.", 400);
        }
        const cleanSource = source === "gallery" ? "gallery" : "letters";
        const store = getRequestStore(req);
        const result = recordDiscoveryAction(store, user.id, targetUserId, action, cleanSource);
        await saveStoreForRequest(req, store);
        const matchSummary = result.match ? buildMatchSummary(store, result.match, user.id) : void 0;
        res.json({
          matchCreated: result.matchCreated,
          saved: result.saved,
          match: matchSummary
        });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/discovery/reset-passes", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        store.swipes = store.swipes.filter(
          (s) => !(s.fromUserId === user.id && s.action === "pass")
        );
        await saveStoreForRequest(req, store);
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/events", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const { targetUserId, source, type } = req.body;
        if (type !== "audio_play" && type !== "completed_listen") {
          throw new DomainError("Unsupported event type.", 400);
        }
        const store = getRequestStore(req);
        if (store.events.length < 3e3) {
          recordEvent(store, { userId: user.id, targetUserId, source, type });
          try {
            await saveStoreForRequest(req, store);
          } catch (err) {
            if (!(err instanceof DemoSessionConflictError)) throw err;
          }
        }
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/matches", (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const summaries = store.matches.filter((m) => m.userAId === user.id || m.userBId === user.id).map((m) => buildMatchSummary(store, m, user.id)).sort((a, b) => {
          const aTime = a.lastMessage?.createdAt || a.match.createdAt;
          const bTime = b.lastMessage?.createdAt || b.match.createdAt;
          return bTime.localeCompare(aTime);
        });
        res.json({ matches: summaries });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/matches/:matchId/messages", (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const match = store.matches.find((m) => m.id === req.params.matchId);
        if (!match) throw new DomainError("Match not found.", 404);
        if (match.userAId !== user.id && match.userBId !== user.id) {
          throw new DomainError("You are not a participant in this conversation.", 403);
        }
        const summary = buildMatchSummary(store, match, user.id);
        const messages = match.questionExchange.conversationUnlocked ? store.messages.filter((m) => m.matchId === match.id).sort((a, b) => a.createdAt.localeCompare(b.createdAt)) : [];
        res.json({ match: summary, messages });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/matches/:matchId/question", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const text = String(req.body?.text ?? "");
        await assertSarvamSafe(text, "match question");
        const store = getRequestStore(req);
        const match = submitExchangeQuestion(store, req.params.matchId, user.id, text);
        await saveStoreForRequest(req, store);
        res.json({ match: buildMatchSummary(store, match, user.id) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/matches/:matchId/answer", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const text = typeof req.body?.text === "string" ? req.body.text : void 0;
        if (text?.trim()) {
          await assertSarvamSafe(text, "match answer");
        }
        const store = getRequestStore(req);
        const match = submitExchangeAnswer(store, req.params.matchId, user.id, {
          text,
          voiceRecordingId: typeof req.body?.voiceRecordingId === "string" ? req.body.voiceRecordingId : void 0
        });
        await saveStoreForRequest(req, store);
        res.json({ match: buildMatchSummary(store, match, user.id) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/matches/:matchId/messages", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const kind = req.body?.kind === "voice" ? "voice" : "text";
        const text = typeof req.body?.text === "string" ? req.body.text : "";
        if (kind === "text" && text.trim()) {
          await assertSarvamSafe(text, "chat message");
        }
        const store = getRequestStore(req);
        assertMessagingAllowed(store, req.params.matchId, user.id);
        const message = sendMessage(store, req.params.matchId, user.id, {
          kind,
          text,
          voiceRecordingId: typeof req.body?.voiceRecordingId === "string" ? req.body.voiceRecordingId : void 0
        });
        await saveStoreForRequest(req, store);
        res.status(201).json({ message });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/moderate", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const text = typeof req.body?.text === "string" ? req.body.text : "";
        const context = typeof req.body?.context === "string" ? req.body.context.slice(0, 60) : "dating correspondence";
        const result = await moderateTextWithSarvam(text, context);
        if (!result.ok) {
          res.status(result.statusCode ?? 503).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/translate", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const result = await translateWithSarvam({
          text: typeof req.body?.text === "string" ? req.body.text : "",
          targetLanguage: typeof req.body?.targetLanguage === "string" ? req.body.targetLanguage : user.languages[0] || "English",
          sourceLanguage: typeof req.body?.sourceLanguage === "string" ? req.body.sourceLanguage : void 0
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/tts", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const result = await synthesizeSpeechWithSarvam({
          text: typeof req.body?.text === "string" ? req.body.text : "",
          targetLanguage: typeof req.body?.targetLanguage === "string" ? req.body.targetLanguage : user.languages[0] || "English",
          speaker: typeof req.body?.speaker === "string" ? req.body.speaker : void 0,
          pace: typeof req.body?.pace === "number" ? req.body.pace : void 0
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/sarvam/diagnostics", (_req, res) => {
      res.json(getSarvamDiagnostics());
    });
    app.post("/api/sarvam/voice-compatibility", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const targetUserId = typeof req.body?.targetUserId === "string" ? req.body.targetUserId : "";
        const store = getRequestStore(req);
        const partner = targetUserId ? store.users.find((u) => u.id === targetUserId) : void 0;
        const myTranscripts = store.voiceRecordings.filter((r) => r.userId === user.id && r.transcript).map((r) => r.transcript);
        const partnerTranscripts = partner ? store.voiceRecordings.filter((r) => r.userId === partner.id && r.transcript).map((r) => r.transcript) : Array.isArray(req.body?.partnerTranscripts) ? req.body.partnerTranscripts.filter((s) => typeof s === "string") : [];
        const myTags = store.voiceRecordings.filter((r) => r.userId === user.id).flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label));
        const partnerTags = partner ? store.voiceRecordings.filter((r) => r.userId === partner.id).flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label)) : Array.isArray(req.body?.partnerTags) ? req.body.partnerTags : [];
        const sharedInterests = partner ? user.interests.filter((i) => partner.interests.some((p) => p.toLowerCase() === i.toLowerCase())) : Array.isArray(req.body?.sharedInterests) ? req.body.sharedInterests : [];
        const result = await computeVoiceCompatibilityWithSarvam({
          myName: user.displayName,
          partnerName: partner?.displayName || (typeof req.body?.partnerName === "string" ? req.body.partnerName : "Match"),
          myTranscripts,
          partnerTranscripts,
          myTags,
          partnerTags,
          sharedInterests
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/chemistry-prompt", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const result = await suggestChemistryFollowUpWithSarvam({
          partnerName: typeof req.body?.partnerName === "string" ? req.body.partnerName : "your match",
          partnerTranscript: typeof req.body?.partnerTranscript === "string" ? req.body.partnerTranscript : "",
          roundNumber: Math.max(1, Math.min(20, Number(req.body?.roundNumber) || 1)),
          previousPrompts: Array.isArray(req.body?.previousPrompts) ? req.body.previousPrompts : []
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/draft-profile", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const transcripts = Array.isArray(req.body?.transcripts) ? req.body.transcripts.filter((t) => typeof t?.text === "string" && t.text.trim().length > 0).map((t) => ({ prompt: String(t.prompt || "Voice prompt"), text: t.text.trim() })) : [];
        const result = await draftProfileFromVoiceWithSarvam({
          transcripts,
          languages: Array.isArray(req.body?.languages) ? req.body.languages : user.languages,
          availableInterests: INTEREST_OPTIONS
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/voice/letters", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (!isSarvamConfigured()) {
          res.status(503).json({
            configured: false,
            error: "Voice-to-Voice letters require SARVAM_API_KEY configured on the server for STT, Prism safety moderation, and Mayura translation."
          });
          return;
        }
        const body = req.body;
        if (!body.dataUrl) throw new DomainError("Audio recording data is required.", 400);
        const { buffer, mime } = parseDataUrl(
          body.dataUrl,
          ["audio/webm", "audio/ogg", "audio/wav", "audio/x-wav", "audio/mp4", "audio/mpeg"],
          MAX_MEDIA_BYTES
        );
        const fileName = `letter-${user.id}-${crypto4.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
        await putRequestMedia(req, "audio", fileName, buffer, mime);
        const wavMeasured = mime.includes("wav") ? measureWavBuffer(buffer) : null;
        const measured = wavMeasured ? { ...wavMeasured, source: "measured-pcm" } : body.measured ? {
          durationSec: Math.max(1, Math.min(180, Number(body.measured.durationSec || 1))),
          rmsLevel: Math.max(0, Math.min(1, Number(body.measured.rmsLevel || 0))),
          silenceRatio: Math.max(0, Math.min(1, Number(body.measured.silenceRatio || 0))),
          waveformPeaks: Array.isArray(body.measured.waveformPeaks) ? body.measured.waveformPeaks.slice(0, 64).map((v) => Math.max(0, Math.min(1, Number(v)))) : [],
          source: "estimated-browser"
        } : void 0;
        const sarvamResult = await analyzeWithSarvam({
          audioBuffer: buffer,
          fileName,
          mimeType: mime,
          durationSec: measured?.durationSec,
          languages: user.languages,
          promptTitle: body.chemistryPrompt || "Voice letter"
        });
        if (!sarvamResult.configured || sarvamResult.error) {
          await deleteRequestMedia(req, "audio", fileName).catch(() => void 0);
          res.status(sarvamResult.statusCode ?? 503).json({
            configured: sarvamResult.configured,
            error: sarvamResult.error || "Sarvam AI voice letter analysis failed."
          });
          return;
        }
        const transcript = (sarvamResult.transcript || "").trim();
        const detectedLanguage = sarvamResult.detectedLanguage || user.languages[0] || "English";
        let translatedText;
        let translatedLanguage;
        const store = getRequestStore(req);
        let partnerLang = body.targetLanguage;
        if (body.matchId) {
          const m = store.matches.find((x) => x.id === body.matchId);
          if (m) {
            const partnerId = m.userAId === user.id ? m.userBId : m.userAId;
            const partner = store.users.find((u) => u.id === partnerId);
            if (!partnerLang && partner?.languages[0]) {
              partnerLang = partner.languages[0];
            }
          }
        }
        if (partnerLang && transcript) {
          const tr = await translateWithSarvam({ text: transcript, targetLanguage: partnerLang });
          if (tr.ok && tr.data?.translatedText) {
            translatedText = tr.data.translatedText;
            translatedLanguage = partnerLang;
          }
        }
        const rec = {
          id: `rec-${crypto4.randomUUID().slice(0, 10)}`,
          userId: user.id,
          kind: "prompt",
          promptText: body.chemistryPrompt || "Voice letter",
          audioUrl: `/api/audio/${fileName}`,
          transcript,
          accompanyingText: transcript.slice(0, 220),
          sampleSpeechText: transcript,
          detectedLanguage,
          speakingRateWpm: sarvamResult.speakingRateWpm,
          speechMetrics: sarvamResult.speechMetrics,
          vibeScores: sarvamResult.vibeScores,
          safety: sarvamResult.safety,
          feedback: sarvamResult.feedback,
          feedbackList: sarvamResult.feedbackList,
          sourceModel: sarvamResult.sourceModel,
          analysisSource: "sarvam",
          measured,
          tags: sarvamResult.tags ?? [],
          isDemoSample: false,
          createdAt: nowIso()
        };
        store.voiceRecordings.push(rec);
        let savedMessage = null;
        if (body.matchId && store.matches.some((x) => x.id === body.matchId)) {
          const msg = sendMessage(store, body.matchId, user.id, {
            kind: "voice",
            text: transcript,
            voiceRecordingId: rec.id
          });
          msg.transcript = transcript;
          msg.detectedLanguage = detectedLanguage;
          msg.translatedText = translatedText;
          msg.translatedLanguage = translatedLanguage;
          msg.safety = sarvamResult.safety;
          if (body.isChemistryRound) {
            msg.isChemistryRound = true;
            msg.chemistryPrompt = body.chemistryPrompt;
          }
          savedMessage = msg;
        }
        await saveStoreForRequest(req, store);
        res.status(201).json({
          recording: rec,
          message: savedMessage,
          transcript,
          detectedLanguage,
          translatedText,
          translatedLanguage,
          safety: sarvamResult.safety
        });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/icebreaker", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const result = await suggestIcebreakerWithSarvam({
          sharedInterests: Array.isArray(req.body?.sharedInterests) ? req.body.sharedInterests : user.interests,
          sharedLanguages: Array.isArray(req.body?.sharedLanguages) ? req.body.sharedLanguages : user.languages,
          partnerBio: typeof req.body?.partnerBio === "string" ? req.body.partnerBio : ""
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/sarvam/polish-bio", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const result = await polishBioWithSarvam({
          bio: typeof req.body?.bio === "string" ? req.body.bio : "",
          interests: Array.isArray(req.body?.interests) ? req.body.interests : user.interests,
          languages: Array.isArray(req.body?.languages) ? req.body.languages : user.languages
        });
        if (!result.ok) {
          res.status(result.statusCode ?? 502).json({ configured: result.configured, error: result.error });
          return;
        }
        res.json(result.data);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/matches/:matchId/meet-interest", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const consent = Boolean(req.body?.consent);
        const store = getRequestStore(req);
        const match = updateMeetingInterest(store, req.params.matchId, user.id, consent);
        await saveStoreForRequest(req, store);
        res.json({ match: buildMatchSummary(store, match, user.id) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/matches/:matchId/photos/:targetUserId", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        if (!canAccessPrivatePhoto(store, req.params.matchId, user.id, req.params.targetUserId)) {
          res.status(403).json({
            error: "Photos remain sealed until both people independently choose to reveal them."
          });
          return;
        }
        const target = store.users.find((u) => u.id === req.params.targetUserId);
        if (!target?.privatePhotoPath) {
          res.status(404).json({ error: "Private photograph not found." });
          return;
        }
        const asset = await readRequestMedia(req, "photo", target.privatePhotoPath);
        if (!asset) {
          res.status(404).json({ error: "Private photograph file missing." });
          return;
        }
        sendMediaAsset(res, asset);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/matches/:matchId/chronicle", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const stage = req.body?.stage;
        if (!["continue", "date", "ended"].includes(stage)) {
          throw new DomainError("Invalid chronicle stage.", 400);
        }
        const store = getRequestStore(req);
        const match = advanceChronicleStage(
          store,
          req.params.matchId,
          user.id,
          stage,
          typeof req.body?.note === "string" ? req.body.note : void 0
        );
        await saveStoreForRequest(req, store);
        res.json({ match: buildMatchSummary(store, match, user.id) });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/users/:targetUserId/block", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        blockUser(store, user.id, req.params.targetUserId);
        await saveStoreForRequest(req, store);
        res.json({ ok: true });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/reports", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const body = req.body;
        const allowedCategories = [
          "harassment",
          "threats",
          "impersonation",
          "deceptive_behaviour",
          "unwanted_contact",
          "repeated_misuse",
          "other"
        ];
        if (!body.reportedUserId || !body.category || !allowedCategories.includes(body.category)) {
          throw new DomainError("Please choose a valid user and report category.", 400);
        }
        let evidenceAttachmentPath;
        if (body.evidenceDataUrl) {
          const { buffer, mime } = parseDataUrl(
            body.evidenceDataUrl,
            ["image/png", "image/jpeg", "image/webp"],
            MAX_MEDIA_BYTES
          );
          const fileName = `ev-${crypto4.randomUUID().slice(0, 10)}${extFromMime(mime)}`;
          await putRequestMedia(req, "evidence", fileName, buffer, mime);
          evidenceAttachmentPath = fileName;
        }
        const store = getRequestStore(req);
        const report = submitReport(store, {
          reporterId: user.id,
          reportedUserId: body.reportedUserId,
          matchId: body.matchId,
          category: body.category,
          description: body.description ?? "",
          messageIds: Array.isArray(body.messageIds) ? body.messageIds.slice(0, 20) : [],
          evidenceNote: body.evidenceNote,
          evidenceAttachmentPath
        });
        await saveStoreForRequest(req, store);
        const { evidenceAttachmentPath: _ev, ...safeReport } = report;
        void _ev;
        res.status(201).json({ report: safeReport });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/reports/mine", (req, res) => {
      const user = requireAuth(req, res);
      if (!user) return;
      const store = getRequestStore(req);
      const mine = store.reports.filter((r) => r.reporterId === user.id || r.reportedUserId === user.id).map((r) => {
        const reportedUser = store.users.find((u) => u.id === r.reportedUserId);
        const { evidenceAttachmentPath: _ev, ...safe } = r;
        void _ev;
        return {
          ...safe,
          reportedDisplayName: reportedUser?.displayName ?? "Member",
          isReporter: r.reporterId === user.id
        };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ reports: mine });
    });
    app.post("/api/reports/:reportId/appeal", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const store = getRequestStore(req);
        const report = submitReportAppeal(
          store,
          req.params.reportId,
          user.id,
          String(req.body?.appealText ?? "")
        );
        await saveStoreForRequest(req, store);
        const { evidenceAttachmentPath: _ev, ...safe } = report;
        void _ev;
        res.json({ report: safe });
      } catch (err) {
        handleError(res, err);
      }
    });
    app.get("/api/moderation/reports", (req, res) => {
      const user = requireAuth(req, res);
      if (!user) return;
      if (user.role !== "moderator") {
        res.status(403).json({
          error: "Moderator permissions required. Switch to the Club Steward (Mod Demo) persona to review the queue."
        });
        return;
      }
      const store = getRequestStore(req);
      const reports = store.reports.map((r) => {
        const reporter = store.users.find((u) => u.id === r.reporterId);
        const reported = store.users.find((u) => u.id === r.reportedUserId);
        const actions = store.moderationActions.filter((a) => a.reportId === r.id);
        const { evidenceAttachmentPath: _ev, ...safe } = r;
        void _ev;
        return {
          ...safe,
          reporterName: reporter?.displayName ?? "Member",
          reportedName: reported?.displayName ?? "Member",
          reportedModerationStatus: reported?.moderationStatus ?? "active",
          reportedPostRevealExitCount: reported?.postRevealExitCount ?? 0,
          attachmentUrl: r.hasAttachment ? `/api/moderation/reports/${r.id}/attachment` : void 0,
          actions
        };
      }).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      res.json({ reports });
    });
    app.get("/api/moderation/reports/:reportId/attachment", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        if (user.role !== "moderator") {
          res.status(403).json({ error: "Moderator permissions required." });
          return;
        }
        const store = getRequestStore(req);
        const report = store.reports.find((r) => r.id === req.params.reportId);
        if (!report?.evidenceAttachmentPath) {
          res.status(404).json({ error: "Attachment not found." });
          return;
        }
        const asset = await readRequestMedia(req, "evidence", report.evidenceAttachmentPath);
        if (!asset) {
          res.status(404).json({ error: "Attachment file missing." });
          return;
        }
        sendMediaAsset(res, asset);
      } catch (err) {
        handleError(res, err);
      }
    });
    app.post("/api/moderation/reports/:reportId/decision", async (req, res) => {
      try {
        const user = requireAuth(req, res);
        if (!user) return;
        const body = req.body;
        const store = getRequestStore(req);
        const result = applyModerationDecision(store, {
          reportId: req.params.reportId,
          moderatorId: user.id,
          status: body.status ?? "under_review",
          decision: body.decision ?? "none",
          rationale: body.rationale ?? "",
          evidenceReviewed: Boolean(body.evidenceReviewed)
        });
        await saveStoreForRequest(req, store);
        res.json(result);
      } catch (err) {
        handleError(res, err);
      }
    });
    app_default = app;
  }
});

// server/vercel.ts
var cachedApp = null;
async function getApp() {
  if (cachedApp) return cachedApp;
  const mod = await Promise.resolve().then(() => (init_app(), app_exports));
  cachedApp = mod.default;
  return cachedApp;
}
async function handler(req, res) {
  try {
    const rawUrl = req.url || "/";
    const [pathname, search] = rawUrl.split("?");
    if ((pathname === "/api/index" || pathname === "/api/index.js") && search) {
      const params = new URLSearchParams(search);
      const subPath = params.get("__path");
      if (subPath !== null) {
        params.delete("__path");
        const rest = params.toString();
        req.url = `/api/${subPath}${rest ? `?${rest}` : ""}`;
      }
    }
    const app2 = await getApp();
    await new Promise((resolve, reject) => {
      const cleanup = () => {
        res.off("finish", onDone);
        res.off("close", onDone);
        res.off("error", onErr);
      };
      const onDone = () => {
        cleanup();
        resolve();
      };
      const onErr = (err) => {
        cleanup();
        reject(err);
      };
      res.once("finish", onDone);
      res.once("close", onDone);
      res.once("error", onErr);
      app2(req, res);
    });
  } catch (err) {
    console.error("[Vercel API handler error]", err);
    if (!res.headersSent) {
      const message = err instanceof Error ? err.message : "Unexpected server error";
      res.statusCode = 500;
      res.setHeader("Content-Type", "application/json; charset=utf-8");
      res.setHeader("Cache-Control", "no-store");
      res.end(JSON.stringify({ error: message }));
    }
  }
}
export {
  handler as default
};
