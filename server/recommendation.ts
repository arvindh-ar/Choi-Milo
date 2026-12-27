import type {
  CompatibilityBreakdown,
  DiscoveryRecommendation,
  DiscoverySource,
  PublicProfile,
  StoreSchema,
  User,
} from '../shared/types.ts';
import { computeProfileCompletion, toPublicProfile } from './domain.ts';

function intersectCaseInsensitive(a: string[], b: string[]): string[] {
  const bSet = new Set(b.map((x) => x.trim().toLowerCase()));
  return a.filter((x) => bSet.has(x.trim().toLowerCase()));
}

function getUserCommunicationTags(store: StoreSchema, user: User): string[] {
  const fromPrefs = user.preferences.communicationPreferences ?? [];
  const fromVoice = store.voiceRecordings
    .filter((r) => r.userId === user.id)
    .flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label));
  return Array.from(new Set([...fromPrefs, ...fromVoice]));
}

/**
 * Hard eligibility filters applied BEFORE any compatibility scoring.
 * Never ranks voices by attractiveness and never infers identity from audio.
 */
export function isEligibleCandidate(
  store: StoreSchema,
  viewer: User,
  candidate: User,
  options: { excludeMatched?: boolean; excludePassed?: boolean } = {}
): boolean {
  if (candidate.id === viewer.id) return false;
  if (!candidate.ageConfirmed18Plus || candidate.age < 18) return false;
  if (candidate.role === 'moderator' && !candidate.onboardingCompleted) return false;
  if (candidate.moderationStatus === 'suspended_temp' || candidate.moderationStatus === 'suspended_perm') {
    return false;
  }

  // Respect blocks in either direction
  if (viewer.blockedUserIds.includes(candidate.id) || candidate.blockedUserIds.includes(viewer.id)) {
    return false;
  }

  // Mutual gender preference check (if explicit preferences are selected)
  if (
    viewer.preferences.genderPreferences.length > 0 &&
    !viewer.preferences.genderPreferences.includes(candidate.gender)
  ) {
    return false;
  }
  if (
    candidate.preferences.genderPreferences.length > 0 &&
    !candidate.preferences.genderPreferences.includes(viewer.gender)
  ) {
    return false;
  }

  // Mutual age preference check
  if (candidate.age < viewer.preferences.minAge || candidate.age > viewer.preferences.maxAge) {
    return false;
  }
  if (viewer.age < candidate.preferences.minAge || viewer.age > candidate.preferences.maxAge) {
    return false;
  }

  if (options.excludeMatched) {
    const alreadyMatched = store.matches.some(
      (m) =>
        (m.userAId === viewer.id && m.userBId === candidate.id) ||
        (m.userAId === candidate.id && m.userBId === viewer.id)
    );
    if (alreadyMatched) return false;
  }

  if (options.excludePassed) {
    const alreadyPassed = store.swipes.some(
      (s) => s.fromUserId === viewer.id && s.toUserId === candidate.id && s.action === 'pass'
    );
    if (alreadyPassed) return false;
  }

  return true;
}

/**
 * Transparent weighted compatibility scoring for the MVP.
 * Does NOT claim to be a trained ML model and avoids unsupported psychological claims.
 */
export function scoreCompatibility(
  store: StoreSchema,
  viewer: User,
  candidate: User
): CompatibilityBreakdown {
  const weights = {
    languages: 0.28,
    interests: 0.24,
    intentions: 0.22,
    communication: 0.16,
    engagement: 0.10,
  };

  const sharedLanguages = intersectCaseInsensitive(viewer.languages, candidate.languages);
  const sharedInterests = intersectCaseInsensitive(viewer.interests, candidate.interests);
  const sharedIntentions = intersectCaseInsensitive(viewer.intentions, candidate.intentions);

  const viewerComm = getUserCommunicationTags(store, viewer);
  const candidateComm = getUserCommunicationTags(store, candidate);
  const communicationOverlap = intersectCaseInsensitive(viewerComm, candidateComm);

  const langScore =
    viewer.languages.length === 0
      ? 50
      : Math.min(100, Math.round((sharedLanguages.length / Math.max(1, Math.min(2, viewer.languages.length))) * 100));

  const interestDenom = Math.max(1, Math.min(viewer.interests.length, candidate.interests.length, 4));
  const interestScore = Math.min(100, Math.round((sharedInterests.length / interestDenom) * 100));

  const intentionScore =
    sharedIntentions.length > 0 ? Math.min(100, 75 + (sharedIntentions.length - 1) * 25) : 35;

  const commScore =
    communicationOverlap.length > 0
      ? Math.min(100, 60 + communicationOverlap.length * 20)
      : 45;

  // Mutual interaction signal (e.g., candidate listened to viewer or viewer listened to candidate)
  const completedListens = store.events.filter(
    (e) =>
      e.type === 'completed_listen' &&
      ((e.userId === viewer.id && e.targetUserId === candidate.id) ||
        (e.userId === candidate.id && e.targetUserId === viewer.id))
  ).length;
  const candidateHasVoice = store.voiceRecordings.some((r) => r.userId === candidate.id);
  const engagementScore = Math.min(100, (candidateHasVoice ? 65 : 35) + completedListens * 20);

  const total = Math.round(
    langScore * weights.languages +
      interestScore * weights.interests +
      intentionScore * weights.intentions +
      commScore * weights.communication +
      engagementScore * weights.engagement
  );

  const parts: string[] = [];
  if (sharedLanguages.length > 0) {
    parts.push(
      `share ${sharedLanguages.length === 1 ? sharedLanguages[0] : `${sharedLanguages.length} languages (${sharedLanguages.slice(0, 2).join(', ')})`}`
    );
  }
  if (sharedInterests.length > 0) {
    parts.push(`both enjoy ${sharedInterests.slice(0, 2).join(' and ')}`);
  }
  if (sharedIntentions.length > 0) {
    parts.push(`aligned on ${sharedIntentions[0].replace(/-/g, ' ')}`);
  }
  if (communicationOverlap.length > 0) {
    parts.push(`prefer ${communicationOverlap[0].toLowerCase()}`);
  }

  const explanation =
    parts.length > 0
      ? `You ${parts.join(', ')}.`
      : 'Suggested as a thoughtful counterpoint within your discovery preferences.';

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
      engagement: engagementScore,
    },
  };
}

export function getDiscoveryFeed(
  store: StoreSchema,
  viewerId: string,
  source: DiscoverySource,
  options: { includeLiked?: boolean } = {}
): DiscoveryRecommendation[] {
  const viewer = store.users.find((u) => u.id === viewerId);
  if (!viewer) return [];

  const savedSet = new Set(
    store.swipes
      .filter((s) => s.fromUserId === viewer.id && s.action === 'save')
      .map((s) => s.toUserId)
  );
  const likedSet = new Set(
    store.swipes
      .filter((s) => s.fromUserId === viewer.id && s.action === 'like')
      .map((s) => s.toUserId)
  );

  const candidates = store.users
    .filter((candidate) =>
      isEligibleCandidate(store, viewer, candidate, {
        excludeMatched: true,
        excludePassed: true,
      })
    )
    .filter((candidate) => (options.includeLiked ? true : !likedSet.has(candidate.id)));

  const items: DiscoveryRecommendation[] = candidates.map((candidate) => {
    const profile: PublicProfile = toPublicProfile(store, candidate);
    const compatibility = scoreCompatibility(store, viewer, candidate);
    return {
      ...profile,
      compatibility,
      isSaved: savedSet.has(candidate.id),
      source,
    };
  });

  if (source === 'letters') {
    // AI-curated weighted ranking
    return items.sort((a, b) => b.compatibility.score - a.compatibility.score);
  }

  // Gallery: manual human-controlled order (saved/fresh profiles, deterministic gentle shuffle)
  return items.sort((a, b) => {
    if (a.isSaved !== b.isSaved) return a.isSaved ? -1 : 1;
    const compDiff = computeProfileCompletion(store, b.id) - computeProfileCompletion(store, a.id);
    if (compDiff !== 0) return compDiff;
    return a.displayName.localeCompare(b.displayName);
  });
}
