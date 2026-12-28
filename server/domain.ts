import crypto from 'node:crypto';
import type {
  ConnectionMilestone,
  DiscoverySource,
  Match,
  MatchSummaryView,
  Message,
  ModerationAction,
  ModerationDecisionType,
  PublicProfile,
  Report,
  ReportCategory,
  ReportStatus,
  StoreSchema,
  SwipeActionType,
  User,
} from '../shared/types.ts';

export class DomainError extends Error {
  statusCode: number;
  constructor(message: string, statusCode = 400) {
    super(message);
    this.statusCode = statusCode;
  }
}

export function makePairKey(userId1: string, userId2: string): string {
  return [userId1, userId2].sort().join('::');
}

export function nowIso(): string {
  return new Date().toISOString();
}

export function computeAgeFromDob(dob: string): number {
  const parsed = new Date(dob);
  if (Number.isNaN(parsed.getTime())) return 0;
  const today = new Date();
  let age = today.getFullYear() - parsed.getFullYear();
  const m = today.getMonth() - parsed.getMonth();
  if (m < 0 || (m === 0 && today.getDate() < parsed.getDate())) {
    age--;
  }
  return age;
}

export function computeProfileCompletion(store: StoreSchema, userId: string): number {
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
    store.voiceRecordings.some((r) => r.userId === user.id && r.kind === 'intro'),
    store.profileAnswers.some((a) => a.userId === user.id),
  ];
  const done = checks.filter(Boolean).length;
  return Math.round((done / checks.length) * 100);
}

/**
 * Projects a User into a discovery-safe PublicProfile.
 * Guarantees privatePhotoPath, email, passwordHash, and moderation records never leak.
 */
export function toPublicProfile(store: StoreSchema, user: User): PublicProfile {
  const voiceRecordings = store.voiceRecordings
    .filter((r) => r.userId === user.id && (r.kind === 'intro' || r.kind === 'question-answer' || r.kind === 'prompt'))
    .sort((a, b) => (a.kind === 'intro' ? -1 : b.kind === 'intro' ? 1 : b.createdAt.localeCompare(a.createdAt)));

  const answers = store.profileAnswers
    .filter((a) => a.userId === user.id && a.visibleInDiscovery)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));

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
    locationCity: user.preferences.showLocationInDiscovery ? user.locationCity : undefined,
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
    profileCompletion: computeProfileCompletion(store, user.id),
  };
}

function addMilestone(
  store: StoreSchema,
  matchId: string,
  type: ConnectionMilestone['type'],
  title: string,
  note?: string
): ConnectionMilestone {
  const existing = store.milestones.find((m) => m.matchId === matchId && m.type === type);
  if (existing && type !== 'connection_ended') return existing;
  const milestone: ConnectionMilestone = {
    id: `ms-${crypto.randomUUID().slice(0, 10)}`,
    matchId,
    type,
    title,
    note,
    createdAt: nowIso(),
  };
  store.milestones.push(milestone);
  return milestone;
}

export function recordEvent(
  store: StoreSchema,
  params: {
    userId: string;
    targetUserId?: string;
    matchId?: string;
    source?: DiscoverySource;
    type: StoreSchema['events'][number]['type'];
    metadata?: Record<string, string | number | boolean>;
  }
): void {
  store.events.push({
    id: `ev-${crypto.randomUUID().slice(0, 10)}`,
    userId: params.userId,
    targetUserId: params.targetUserId,
    matchId: params.matchId,
    source: params.source,
    type: params.type,
    metadata: params.metadata,
    createdAt: nowIso(),
  });
}

/**
 * Shared like/pass/save handler used by BOTH Letters (AI-curated) and Gallery (Manual swipe).
 * Guarantees at most ONE match per user pair regardless of discovery source.
 */
export function recordDiscoveryAction(
  store: StoreSchema,
  fromUserId: string,
  toUserId: string,
  action: SwipeActionType,
  source: DiscoverySource
): { matchCreated: boolean; match?: Match; saved: boolean } {
  if (fromUserId === toUserId) {
    throw new DomainError('You cannot interact with your own profile.', 400);
  }
  const fromUser = store.users.find((u) => u.id === fromUserId);
  const toUser = store.users.find((u) => u.id === toUserId);
  if (!fromUser || !toUser) {
    throw new DomainError('Profile not found.', 404);
  }
  if (fromUser.blockedUserIds.includes(toUserId) || toUser.blockedUserIds.includes(fromUserId)) {
    throw new DomainError('This profile is unavailable.', 403);
  }

  // Handle save toggle cleanly
  if (action === 'save') {
    const existingSaveIdx = store.swipes.findIndex(
      (s) => s.fromUserId === fromUserId && s.toUserId === toUserId && s.action === 'save'
    );
    if (existingSaveIdx >= 0) {
      store.swipes.splice(existingSaveIdx, 1);
      return { matchCreated: false, saved: false };
    }
    store.swipes.push({
      id: `sw-${crypto.randomUUID().slice(0, 10)}`,
      fromUserId,
      toUserId,
      action: 'save',
      source,
      createdAt: nowIso(),
    });
    recordEvent(store, { userId: fromUserId, targetUserId: toUserId, source, type: 'save' });
    return { matchCreated: false, saved: true };
  }

  // Deduplicate like/pass per user pair while recording source analytics
  const existingLikeOrPass = store.swipes.find(
    (s) =>
      s.fromUserId === fromUserId &&
      s.toUserId === toUserId &&
      (s.action === 'like' || s.action === 'pass')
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
      createdAt: nowIso(),
    });
  }

  recordEvent(store, { userId: fromUserId, targetUserId: toUserId, source, type: action });

  if (action !== 'like') {
    return { matchCreated: false, saved: false };
  }

  // Check reciprocal like across ALL discovery sources
  const reciprocalLike = store.swipes.find(
    (s) => s.fromUserId === toUserId && s.toUserId === fromUserId && s.action === 'like'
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
  const originSources = Array.from(new Set<DiscoverySource>([reciprocalLike.source, source]));
  const match: Match = {
    id: `m-${crypto.randomUUID().slice(0, 10)}`,
    pairKey,
    userAId,
    userBId,
    originSources,
    questionExchange: {
      conversationUnlocked: false,
    },
    meetingInterest: {
      userAConsent: false,
      userBConsent: false,
      photosRevealed: false,
    },
    stage: 'intro',
    createdAt: nowIso(),
  };

  store.matches.push(match);
  addMilestone(store, match.id, 'introduced', 'Introduced', `Discovered via ${originSources.join(' & ')}`);
  addMilestone(store, match.id, 'matched', 'Matched', 'Two voices, one mutual connection.');
  recordEvent(store, {
    userId: fromUserId,
    targetUserId: toUserId,
    matchId: match.id,
    source,
    type: 'match',
  });

  return { matchCreated: true, match, saved: false };
}

export function getParticipantRole(match: Match, userId: string): 'A' | 'B' {
  if (match.userAId === userId) return 'A';
  if (match.userBId === userId) return 'B';
  throw new DomainError('You are not a participant in this match.', 403);
}

export function submitExchangeQuestion(
  store: StoreSchema,
  matchId: string,
  userId: string,
  questionText: string
): Match {
  const clean = questionText.trim();
  if (clean.length < 6 || clean.length > 240) {
    throw new DomainError('Please enter a question between 6 and 240 characters.', 400);
  }
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError('Match not found.', 404);
  if (match.closedAt) throw new DomainError('This connection has been closed.', 409);

  const role = getParticipantRole(match, userId);
  if (role === 'A') {
    match.questionExchange.questionFromA = clean;
  } else {
    match.questionExchange.questionFromB = clean;
  }
  return match;
}

export function submitExchangeAnswer(
  store: StoreSchema,
  matchId: string,
  userId: string,
  answer: { text?: string; voiceRecordingId?: string }
): Match {
  const text = (answer.text ?? '').trim();
  if (!text && !answer.voiceRecordingId) {
    throw new DomainError('Please provide a written answer, a voice answer, or both.', 400);
  }
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError('Match not found.', 404);
  if (match.closedAt) throw new DomainError('This connection has been closed.', 409);

  const role = getParticipantRole(match, userId);
  if (role === 'A' && !match.questionExchange.questionFromB) {
    throw new DomainError('Waiting for their question before you can answer.', 409);
  }
  if (role === 'B' && !match.questionExchange.questionFromA) {
    throw new DomainError('Waiting for their question before you can answer.', 409);
  }

  if (answer.voiceRecordingId) {
    const rec = store.voiceRecordings.find(
      (r) => r.id === answer.voiceRecordingId && r.userId === userId
    );
    if (!rec) {
      throw new DomainError('Referenced voice recording was not found.', 404);
    }
  }

  const submitted = {
    text,
    voiceRecordingId: answer.voiceRecordingId,
    submittedAt: nowIso(),
  };

  if (role === 'A') {
    match.questionExchange.answerByA = submitted;
  } else {
    match.questionExchange.answerByB = submitted;
  }

  // Unlock conversation ONLY when BOTH questions and BOTH answers exist
  const qe = match.questionExchange;
  if (
    qe.questionFromA &&
    qe.questionFromB &&
    qe.answerByA &&
    qe.answerByB &&
    !qe.conversationUnlocked
  ) {
    qe.conversationUnlocked = true;
    qe.unlockedAt = nowIso();
    match.stage = 'chat';
    addMilestone(store, match.id, 'questions_exchanged', 'Questions exchanged');
    addMilestone(
      store,
      match.id,
      'conversation_unlocked',
      'Conversation unlocked',
      'Both questions were thoughtfully answered.'
    );
    recordEvent(store, { userId, matchId: match.id, type: 'conversation_unlocked' });
  }

  return match;
}

export function assertMessagingAllowed(store: StoreSchema, matchId: string, userId: string): Match {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError('Match not found.', 404);
  getParticipantRole(match, userId);

  if (match.closedAt) {
    throw new DomainError('This connection has been closed.', 403);
  }

  const userA = store.users.find((u) => u.id === match.userAId);
  const userB = store.users.find((u) => u.id === match.userBId);
  if (
    userA?.blockedUserIds.includes(match.userBId) ||
    userB?.blockedUserIds.includes(match.userAId)
  ) {
    throw new DomainError('Messaging is unavailable for this connection.', 403);
  }

  if (!match.questionExchange.conversationUnlocked) {
    throw new DomainError(
      'Conversation is locked until both people ask and answer a question.',
      403
    );
  }

  return match;
}

export function sendMessage(
  store: StoreSchema,
  matchId: string,
  senderId: string,
  payload: { kind: 'text' | 'voice'; text?: string; voiceRecordingId?: string }
): Message {
  assertMessagingAllowed(store, matchId, senderId);

  let voiceAudioUrl: string | undefined;
  let voiceDurationSec: number | undefined;
  let waveformPeaks: number[] | undefined;

  if (payload.kind === 'voice') {
    if (!payload.voiceRecordingId) {
      throw new DomainError('A voice recording is required for voice notes.', 400);
    }
    const rec = store.voiceRecordings.find(
      (r) => r.id === payload.voiceRecordingId && r.userId === senderId
    );
    if (!rec) {
      throw new DomainError('Voice recording not found.', 404);
    }
    voiceAudioUrl = rec.audioUrl;
    voiceDurationSec = rec.measured?.durationSec;
    waveformPeaks = rec.measured?.waveformPeaks;
  } else {
    const clean = (payload.text ?? '').trim();
    if (!clean) {
      throw new DomainError('Message cannot be empty.', 400);
    }
    if (clean.length > 2000) {
      throw new DomainError('Message exceeds 2,000 character limit.', 400);
    }
  }

  const msg: Message = {
    id: `msg-${crypto.randomUUID().slice(0, 10)}`,
    matchId,
    senderId,
    kind: payload.kind,
    text: (payload.text ?? '').trim(),
    voiceRecordingId: payload.voiceRecordingId,
    voiceAudioUrl,
    voiceDurationSec,
    waveformPeaks,
    createdAt: nowIso(),
  };

  store.messages.push(msg);
  return msg;
}

/**
 * Independent mutual photo-reveal consent.
 * One person's consent NEVER reveals photos.
 * Users may withdraw interest before mutual reveal.
 */
export function updateMeetingInterest(
  store: StoreSchema,
  matchId: string,
  userId: string,
  consent: boolean
): Match {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError('Match not found.', 404);
  if (match.closedAt) throw new DomainError('This connection has been closed.', 409);

  const role = getParticipantRole(match, userId);

  if (match.meetingInterest.photosRevealed && !consent) {
    throw new DomainError('Photos have already been mutually revealed. You may still close the connection at any time.', 409);
  }

  if (consent && !match.questionExchange.conversationUnlocked) {
    throw new DomainError('Complete the mutual question exchange before expressing interest to meet.', 403);
  }

  if (role === 'A') {
    match.meetingInterest.userAConsent = consent;
    match.meetingInterest.userAConsentedAt = consent ? nowIso() : undefined;
  } else {
    match.meetingInterest.userBConsent = consent;
    match.meetingInterest.userBConsentedAt = consent ? nowIso() : undefined;
  }

  if (consent) {
    recordEvent(store, { userId, matchId: match.id, type: 'photo_reveal_interest' });
  }

  // Reveal ONLY when BOTH users independently consent
  if (
    match.meetingInterest.userAConsent &&
    match.meetingInterest.userBConsent &&
    !match.meetingInterest.photosRevealed
  ) {
    match.meetingInterest.photosRevealed = true;
    match.meetingInterest.revealedAt = nowIso();
    if (match.stage === 'intro' || match.stage === 'chat') {
      match.stage = 'reveal';
    }
    addMilestone(
      store,
      match.id,
      'photos_revealed',
      'Photos revealed',
      'Both of you independently chose to reveal photos.'
    );
    recordEvent(store, { userId, matchId: match.id, type: 'photos_revealed' });
  }

  return match;
}

/**
 * Server-side photo access gate.
 * Returns null unless requesting own photo OR match has mutually revealed photos.
 */
export function canAccessPrivatePhoto(
  store: StoreSchema,
  matchId: string,
  requesterId: string,
  targetUserId: string
): boolean {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) return false;
  if (match.userAId !== requesterId && match.userBId !== requesterId) return false;
  if (match.userAId !== targetUserId && match.userBId !== targetUserId) return false;
  if (requesterId === targetUserId) return true;
  return Boolean(match.meetingInterest.photosRevealed);
}

export function advanceChronicleStage(
  store: StoreSchema,
  matchId: string,
  userId: string,
  stage: 'continue' | 'date' | 'ended',
  note?: string
): Match {
  const match = store.matches.find((m) => m.id === matchId);
  if (!match) throw new DomainError('Match not found.', 404);
  getParticipantRole(match, userId);

  if (stage === 'ended') {
    if (!match.closedAt) {
      match.closedAt = nowIso();
      match.closedByUserId = userId;
      match.closeReason = (note ?? '').trim() || 'Ended privately without penalty.';
      match.stage = 'ended';
      addMilestone(
        store,
        match.id,
        'connection_ended',
        'Connection ended',
        'Leaving a connection carries no penalty on Choi Milo.'
      );

      // Track pattern signal ONLY for human review (never proves misconduct)
      if (match.meetingInterest.photosRevealed && match.meetingInterest.revealedAt) {
        const elapsedMs = Date.now() - new Date(match.meetingInterest.revealedAt).getTime();
        if (elapsedMs < 24 * 60 * 60 * 1000) {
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
    throw new DomainError('This connection has already been closed.', 409);
  }

  if (stage === 'continue') {
    match.stage = 'continue';
    addMilestone(store, match.id, 'chose_continue', 'Chose to continue', note?.trim());
  } else if (stage === 'date') {
    match.stage = 'date';
    addMilestone(store, match.id, 'chose_date', 'Chose to date', note?.trim());
  }

  return match;
}

export function blockUser(store: StoreSchema, userId: string, targetUserId: string): void {
  if (userId === targetUserId) throw new DomainError('Cannot block yourself.', 400);
  const user = store.users.find((u) => u.id === userId);
  if (!user) throw new DomainError('User not found.', 404);
  if (!user.blockedUserIds.includes(targetUserId)) {
    user.blockedUserIds.push(targetUserId);
  }
}

export function submitReport(
  store: StoreSchema,
  params: {
    reporterId: string;
    reportedUserId: string;
    matchId?: string;
    category: ReportCategory;
    description: string;
    messageIds?: string[];
    evidenceNote?: string;
    evidenceAttachmentPath?: string;
  }
): Report {
  if (params.reporterId === params.reportedUserId) {
    throw new DomainError('You cannot report your own account.', 400);
  }
  const reported = store.users.find((u) => u.id === params.reportedUserId);
  if (!reported) {
    throw new DomainError('Reported user not found.', 404);
  }
  const desc = params.description.trim();
  if (desc.length < 10) {
    throw new DomainError('Please provide at least 10 characters explaining what happened.', 400);
  }

  const patternFlagNote =
    reported.postRevealExitCount >= 3
      ? 'Pattern signal noted: multiple exits occurred shortly after photo reveal. This is NOT proof of misconduct and requires context and human review.'
      : undefined;

  const report: Report = {
    id: `rep-${crypto.randomUUID().slice(0, 10)}`,
    reporterId: params.reporterId,
    reportedUserId: params.reportedUserId,
    matchId: params.matchId,
    category: params.category,
    description: desc,
    messageIds: params.messageIds ?? [],
    evidenceNote: params.evidenceNote?.trim() || undefined,
    evidenceAttachmentPath: params.evidenceAttachmentPath,
    hasAttachment: Boolean(params.evidenceAttachmentPath),
    status: 'submitted',
    patternFlagNote,
    createdAt: nowIso(),
    updatedAt: nowIso(),
  };

  store.reports.push(report);
  return report;
}

export function applyModerationDecision(
  store: StoreSchema,
  params: {
    reportId: string;
    moderatorId: string;
    status: ReportStatus;
    decision: ModerationDecisionType;
    rationale: string;
    evidenceReviewed: boolean;
  }
): { report: Report; action: ModerationAction } {
  const moderator = store.users.find((u) => u.id === params.moderatorId);
  if (!moderator || moderator.role !== 'moderator') {
    throw new DomainError('Moderator permissions required.', 403);
  }
  const report = store.reports.find((r) => r.id === params.reportId);
  if (!report) throw new DomainError('Report not found.', 404);

  const rationale = params.rationale.trim();
  if (rationale.length < 8) {
    throw new DomainError('Please document a clear moderation rationale.', 400);
  }

  if (params.decision !== 'none' && !params.evidenceReviewed) {
    throw new DomainError(
      'Evidence and context must be reviewed before issuing a moderation consequence.',
      400
    );
  }

  report.status = params.status;
  report.updatedAt = nowIso();

  const target = store.users.find((u) => u.id === report.reportedUserId);
  if (target) {
    if (params.decision === 'private_warning') target.moderationStatus = 'warned';
    else if (params.decision === 'account_restriction') target.moderationStatus = 'restricted';
    else if (params.decision === 'temp_suspension') target.moderationStatus = 'suspended_temp';
    else if (params.decision === 'perm_suspension' || params.decision === 'red_card') {
      target.moderationStatus = 'suspended_perm';
    }
  }

  const action: ModerationAction = {
    id: `mod-${crypto.randomUUID().slice(0, 10)}`,
    reportId: report.id,
    targetUserId: report.reportedUserId,
    moderatorId: params.moderatorId,
    decision: params.decision,
    rationale,
    evidenceReviewed: params.evidenceReviewed,
    createdAt: nowIso(),
  };

  store.moderationActions.push(action);
  return { report, action };
}

export function submitReportAppeal(
  store: StoreSchema,
  reportId: string,
  userId: string,
  appealText: string
): Report {
  const report = store.reports.find((r) => r.id === reportId);
  if (!report) throw new DomainError('Report not found.', 404);
  if (report.reporterId !== userId && report.reportedUserId !== userId) {
    throw new DomainError('You do not have permission to appeal this report.', 403);
  }
  const clean = appealText.trim();
  if (clean.length < 10) {
    throw new DomainError('Please write at least 10 characters for your appeal.', 400);
  }
  report.appealText = clean;
  report.appealedAt = nowIso();
  report.status = 'appealed';
  report.updatedAt = nowIso();
  return report;
}

export function buildMatchSummary(
  store: StoreSchema,
  match: Match,
  viewerId: string
): MatchSummaryView {
  const myRole = getParticipantRole(match, viewerId);
  const partnerId = myRole === 'A' ? match.userBId : match.userAId;
  const partnerUser = store.users.find((u) => u.id === partnerId);
  const meUser = store.users.find((u) => u.id === viewerId);
  if (!partnerUser || !meUser) {
    throw new DomainError('Match participant missing.', 404);
  }

  const qe = match.questionExchange;
  const myQuestion = myRole === 'A' ? qe.questionFromA : qe.questionFromB;
  const theirQuestion = myRole === 'A' ? qe.questionFromB : qe.questionFromA;
  const myAnswer = myRole === 'A' ? qe.answerByA : qe.answerByB;
  const theirAnswer = myRole === 'A' ? qe.answerByB : qe.answerByA;

  let exchangeStatus: MatchSummaryView['exchangeStatus'] = 'unlocked';
  if (!qe.conversationUnlocked) {
    if (!myQuestion) exchangeStatus = 'waiting_your_question';
    else if (!theirQuestion) exchangeStatus = 'waiting_their_question';
    else if (!myAnswer) exchangeStatus = 'waiting_your_answer';
    else exchangeStatus = 'waiting_their_answer';
  }

  const conversationUnlocked = Boolean(qe.conversationUnlocked);
  const matchMessages = store.messages
    .filter((m) => m.matchId === match.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const milestones = store.milestones
    .filter((ms) => ms.matchId === match.id)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));

  const myMeetConsent = myRole === 'A' ? match.meetingInterest.userAConsent : match.meetingInterest.userBConsent;
  const theirMeetConsent = myRole === 'A' ? match.meetingInterest.userBConsent : match.meetingInterest.userAConsent;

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
    lastMessage: conversationUnlocked ? matchMessages[matchMessages.length - 1] : undefined,
    milestones,
    // Strictly server-gated: NEVER include partnerPhotoUrl unless mutually revealed
    partnerPhotoUrl:
      match.meetingInterest.photosRevealed && partnerUser.privatePhotoPath
        ? `/api/matches/${match.id}/photos/${partnerUser.id}`
        : undefined,
    myPhotoUrl: meUser.privatePhotoPath ? `/api/me/photo` : undefined,
  };
}
