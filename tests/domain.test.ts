import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  advanceChronicleStage,
  applyModerationDecision,
  assertMessagingAllowed,
  buildMatchSummary,
  canAccessPrivatePhoto,
  DomainError,
  recordDiscoveryAction,
  sendMessage,
  submitExchangeAnswer,
  submitExchangeQuestion,
  submitReport,
  submitReportAppeal,
  toPublicProfile,
  updateMeetingInterest,
} from '../server/domain.ts';
import { getDiscoveryFeed } from '../server/recommendation.ts';
import type { StoreSchema } from '../shared/types.ts';

function makeFixtureStore(): StoreSchema {
  const ts = '2026-12-20T00:00:00.000Z';
  return {
    users: [
      {
        id: 'u-a',
        email: 'a@example.com',
        isDemo: true,
        role: 'user',
        displayName: 'Aanya',
        dateOfBirth: '2002-01-01',
        age: 24,
        ageConfirmed18Plus: true,
        gender: 'woman',
        locationCity: 'Bengaluru',
        languages: ['English', 'Hindi'],
        intentions: ['long-term'],
        interests: ['Bookstores', 'Night Skies'],
        bio: 'Collector of old paperbacks.',
        avatarId: 'kitty',
        privatePhotoPath: 'a-secret.svg',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['man', 'woman'],
          minAge: 21,
          maxAge: 34,
          maxDistanceKm: 500,
          showLocationInDiscovery: true,
          communicationPreferences: ['Warm & reflective'],
        },
        questionsToAsk: [],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: 'u-b',
        email: 'b@example.com',
        isDemo: true,
        role: 'user',
        displayName: 'Rohan',
        dateOfBirth: '2000-01-01',
        age: 26,
        ageConfirmed18Plus: true,
        gender: 'man',
        locationCity: 'Mumbai',
        languages: ['English', 'Hindi'],
        intentions: ['long-term'],
        interests: ['Night Skies', 'Architecture'],
        bio: 'Architect and stargazer.',
        avatarId: 'planet',
        privatePhotoPath: 'b-secret.svg',
        aiVoiceConsent: true,
        preferences: {
          genderPreferences: ['woman'],
          minAge: 21,
          maxAge: 34,
          maxDistanceKm: 500,
          showLocationInDiscovery: true,
          communicationPreferences: ['Warm & reflective'],
        },
        questionsToAsk: [],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: 'u-c',
        email: 'c@example.com',
        isDemo: true,
        role: 'user',
        displayName: 'Stranger',
        dateOfBirth: '1999-01-01',
        age: 27,
        ageConfirmed18Plus: true,
        gender: 'man',
        locationCity: 'Delhi',
        languages: ['English'],
        intentions: ['friendship-first'],
        interests: [],
        bio: 'Unrelated user.',
        avatarId: 'black-cat',
        aiVoiceConsent: false,
        preferences: {
          genderPreferences: ['woman'],
          minAge: 20,
          maxAge: 40,
          maxDistanceKm: 100,
          showLocationInDiscovery: false,
          communicationPreferences: [],
        },
        questionsToAsk: [],
        onboardingCompleted: true,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: ts,
        updatedAt: ts,
      },
      {
        id: 'u-mod',
        email: 'mod@example.com',
        isDemo: true,
        role: 'moderator',
        displayName: 'Moderator',
        dateOfBirth: '1994-01-01',
        age: 32,
        ageConfirmed18Plus: true,
        gender: 'other',
        locationCity: 'Desk',
        languages: ['English'],
        intentions: ['friendship-first'],
        interests: [],
        bio: 'Moderator.',
        avatarId: 'silhouette',
        aiVoiceConsent: false,
        preferences: {
          genderPreferences: [],
          minAge: 18,
          maxAge: 99,
          maxDistanceKm: 100,
          showLocationInDiscovery: false,
          communicationPreferences: [],
        },
        questionsToAsk: [],
        onboardingCompleted: false,
        blockedUserIds: [],
        moderationStatus: 'active',
        postRevealExitCount: 0,
        createdAt: ts,
        updatedAt: ts,
      },
    ],
    voiceRecordings: [],
    profileQuestions: [],
    profileAnswers: [],
    swipes: [],
    matches: [],
    messages: [],
    milestones: [],
    reports: [],
    moderationActions: [],
    events: [],
  };
}

describe('Choi Milo core business rules', () => {
  it('creates exactly one mutual match across Letters and Gallery and prevents duplicates', () => {
    const store = makeFixtureStore();

    const first = recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'letters');
    assert.equal(first.matchCreated, false);

    const reciprocal = recordDiscoveryAction(store, 'u-b', 'u-a', 'like', 'gallery');
    assert.equal(reciprocal.matchCreated, true);
    assert.equal(store.matches.length, 1);
    assert.deepEqual(reciprocal.match!.originSources.sort(), ['gallery', 'letters']);

    // Repeat likes from either discovery source must NOT create duplicates
    const dup1 = recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'gallery');
    assert.equal(dup1.matchCreated, false);
    assert.equal(store.matches.length, 1);
  });

  it('never leaks private photo paths or URLs in discovery projections', () => {
    const store = makeFixtureStore();
    const pub = toPublicProfile(store, store.users[1]);
    assert.equal('privatePhotoPath' in pub, false);
    assert.equal('email' in pub, false);

    const feed = getDiscoveryFeed(store, 'u-a', 'letters');
    assert.ok(feed.length > 0);
    assert.ok(feed[0].compatibility.score >= 10);
    assert.equal('privatePhotoPath' in feed[0], false);
  });

  it('blocks messaging until both questions AND both answers are submitted', () => {
    const store = makeFixtureStore();
    recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'letters');
    const { match } = recordDiscoveryAction(store, 'u-b', 'u-a', 'like', 'gallery');
    assert.ok(match);

    assert.throws(
      () => assertMessagingAllowed(store, match.id, 'u-a'),
      (err: unknown) => err instanceof DomainError && err.statusCode === 403
    );

    submitExchangeQuestion(store, match.id, 'u-a', 'What comforts you on rainy days?');
    submitExchangeQuestion(store, match.id, 'u-b', 'Which book stayed with you longest?');
    submitExchangeAnswer(store, match.id, 'u-a', { text: 'Old mysteries and hot tea.' });

    // Still locked with only 1 answer submitted
    assert.equal(match.questionExchange.conversationUnlocked, false);
    assert.throws(() => sendMessage(store, match.id, 'u-a', { kind: 'text', text: 'Sneaking in!' }));

    // Unlocks after second answer
    submitExchangeAnswer(store, match.id, 'u-b', { text: 'The sound of distant trains.' });
    assert.equal(match.questionExchange.conversationUnlocked, true);

    const msg = sendMessage(store, match.id, 'u-a', { kind: 'text', text: 'Hello properly!' });
    assert.equal(msg.text, 'Hello properly!');

    const unlockedSummary = buildMatchSummary(store, match, 'u-a');
    assert.equal(unlockedSummary.exchangeStatus, 'unlocked');
    assert.equal(unlockedSummary.lastMessage?.id, msg.id);

    // Non-participant is always rejected
    assert.throws(
      () => assertMessagingAllowed(store, match.id, 'u-c'),
      (err: unknown) => err instanceof DomainError && err.statusCode === 403
    );
  });

  it('never exposes previews or unlocked status while conversation is locked', () => {
    const store = makeFixtureStore();
    recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'letters');
    const { match } = recordDiscoveryAction(store, 'u-b', 'u-a', 'like', 'gallery');
    assert.ok(match);

    // Even if all Q&A fields and a stale message exist, the explicit lock flag wins.
    match.questionExchange = {
      questionFromA: 'Question from A?',
      questionFromB: 'Question from B?',
      answerByA: { text: 'Answer from A.', submittedAt: '2026-12-20T00:01:00.000Z' },
      answerByB: { text: 'Answer from B.', submittedAt: '2026-12-20T00:02:00.000Z' },
      conversationUnlocked: false,
    };
    store.messages.push({
      id: 'msg-locked',
      matchId: match.id,
      senderId: 'u-a',
      kind: 'text',
      text: 'This must not leak as a preview.',
      createdAt: '2026-12-20T00:03:00.000Z',
    });

    const lockedSummary = buildMatchSummary(store, match, 'u-b');
    assert.equal(lockedSummary.exchangeStatus, 'waiting_their_answer');
    assert.equal(lockedSummary.lastMessage, undefined);
  });

  it('enforces mutual photo reveal and allows withdrawing consent before reveal', () => {
    const store = makeFixtureStore();
    recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'letters');
    const { match } = recordDiscoveryAction(store, 'u-b', 'u-a', 'like', 'letters');
    assert.ok(match);
    submitExchangeQuestion(store, match.id, 'u-a', 'Question one for you?');
    submitExchangeQuestion(store, match.id, 'u-b', 'Question two for you?');
    submitExchangeAnswer(store, match.id, 'u-a', { text: 'Answer A' });
    submitExchangeAnswer(store, match.id, 'u-b', { text: 'Answer B' });

    // Single consent never reveals
    updateMeetingInterest(store, match.id, 'u-a', true);
    assert.equal(match.meetingInterest.photosRevealed, false);
    assert.equal(canAccessPrivatePhoto(store, match.id, 'u-a', 'u-b'), false);
    assert.equal(canAccessPrivatePhoto(store, match.id, 'u-b', 'u-a'), false);
    assert.equal(buildMatchSummary(store, match, 'u-a').partnerPhotoUrl, undefined);

    // Owner can still see own photo
    assert.equal(canAccessPrivatePhoto(store, match.id, 'u-a', 'u-a'), true);

    // Withdraw before mutual reveal
    updateMeetingInterest(store, match.id, 'u-a', false);
    assert.equal(match.meetingInterest.userAConsent, false);
    updateMeetingInterest(store, match.id, 'u-b', true);
    assert.equal(match.meetingInterest.photosRevealed, false);

    // Second independent consent completes reveal
    updateMeetingInterest(store, match.id, 'u-a', true);
    assert.equal(match.meetingInterest.photosRevealed, true);
    assert.equal(canAccessPrivatePhoto(store, match.id, 'u-a', 'u-b'), true);
    assert.ok(buildMatchSummary(store, match, 'u-a').partnerPhotoUrl);
  });

  it('never penalizes ending a connection and requires evidence review for moderation', () => {
    const store = makeFixtureStore();
    recordDiscoveryAction(store, 'u-a', 'u-b', 'like', 'letters');
    const { match } = recordDiscoveryAction(store, 'u-b', 'u-a', 'like', 'letters');
    assert.ok(match);

    advanceChronicleStage(store, match.id, 'u-a', 'ended');
    assert.equal(store.users[0].moderationStatus, 'active');
    assert.equal(match.stage, 'ended');

    const report = submitReport(store, {
      reporterId: 'u-a',
      reportedUserId: 'u-c',
      category: 'harassment',
      description: 'Repeated unwanted messages after I asked to stop.',
    });
    assert.equal(report.status, 'submitted');

    // Non-moderator rejected
    assert.throws(
      () =>
        applyModerationDecision(store, {
          reportId: report.id,
          moderatorId: 'u-a',
          status: 'action_taken',
          decision: 'private_warning',
          rationale: 'Not allowed.',
          evidenceReviewed: true,
        }),
      (err: unknown) => err instanceof DomainError && err.statusCode === 403
    );

    // Evidence review required before issuing consequence
    assert.throws(() =>
      applyModerationDecision(store, {
        reportId: report.id,
        moderatorId: 'u-mod',
        status: 'action_taken',
        decision: 'private_warning',
        rationale: 'Warning based on log review.',
        evidenceReviewed: false,
      })
    );

    const reviewed = applyModerationDecision(store, {
      reportId: report.id,
      moderatorId: 'u-mod',
      status: 'action_taken',
      decision: 'private_warning',
      rationale: 'Verified harassment message pattern in thread.',
      evidenceReviewed: true,
    });
    assert.equal(reviewed.report.status, 'action_taken');
    assert.equal(store.users.find((u) => u.id === 'u-c')?.moderationStatus, 'warned');

    const appealed = submitReportAppeal(store, report.id, 'u-c', 'Requesting second review with context.');
    assert.equal(appealed.status, 'appealed');
  });
});
