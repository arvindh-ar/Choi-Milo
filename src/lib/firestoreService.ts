import {
  Timestamp,
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  startAfter,
  updateDoc,
  where,
  writeBatch,
  type DocumentData,
  type QueryDocumentSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';
import type {
  AvatarId,
  CompatibilityBreakdown,
  ConnectionMilestone,
  DiscoveryRecommendation,
  DiscoverySource,
  Gender,
  Match,
  MatchSummaryView,
  Message,
  MilestoneType,
  ProfileAnswer,
  PublicProfile,
  QuestionExchange,
  QuestionExchangeAnswer,
  RelationshipIntention,
  ReportCategory,
  ReportStatus,
  SwipeActionType,
  VoiceRecording,
} from '../../shared/types.ts';
import type { SelfUser, UserReportItem } from './api.ts';
import { auth, db, handleFirestoreError, OperationType } from './firebase.ts';

/** Check whether the active session has a verified Firebase Auth identity for direct Firestore ops. */
export function isFirestoreActive(user: SelfUser | null | undefined): boolean {
  const fbUser = auth.currentUser;
  if (!user || user.isDemo || !fbUser) return false;
  return Boolean(fbUser.emailVerified || fbUser.phoneNumber);
}

export function getActiveUid(): string | null {
  return auth.currentUser?.uid ?? null;
}

export function buildPairKey(uid1: string, uid2: string): [string, string, string] {
  return uid1 < uid2 ? [uid1, uid2, `${uid1}__${uid2}`] : [uid2, uid1, `${uid2}__${uid1}`];
}

function stripUndefined<T extends Record<string, unknown>>(obj: T): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) out[k] = v;
  }
  return out;
}

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string') return val;
  if (typeof val === 'object' && val !== null && 'toDate' in val && typeof (val as { toDate: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function makeDocId(prefix: string): string {
  const rand =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? crypto.randomUUID().replace(/-/g, '').slice(0, 14)
      : Math.random().toString(36).slice(2, 16);
  return `${prefix}_${rand}`;
}

// ---------- Profile Conversion & Transparent Compatibility Scoring ----------

export interface FirestorePublicProfileDoc {
  uid: string;
  displayName: string;
  age: number;
  gender: Gender;
  locationCity?: string;
  showLocationInDiscovery: boolean;
  languages: string[];
  intentions: RelationshipIntention[];
  interests: string[];
  bio: string;
  avatarId: AvatarId;
  hasPrivatePhoto: boolean;
  communicationTags?: string[];
  questionsToAsk?: string[];
  genderPreferences?: Gender[];
  minAgePref?: number;
  maxAgePref?: number;
  profileCompletion: number;
  moderationStatus: string;
  isDemo: boolean;
  introClipUrl?: string;
  introClipPrompt?: string;
  introClipDurationSec?: number;
  introClipTranscript?: string;
  featuredAnswerQuestion?: string;
  featuredAnswerText?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

function toPublicProfileView(data: FirestorePublicProfileDoc): PublicProfile {
  const voiceRecordings: VoiceRecording[] = data.introClipUrl
    ? [
        {
          id: `intro_${data.uid}`,
          userId: data.uid,
          kind: 'intro',
          promptText: data.introClipPrompt || 'Voice introduction',
          audioUrl: data.introClipUrl,
          transcript: data.introClipTranscript || '',
          accompanyingText: '',
          analysisSource: 'none',
          measured:
            typeof data.introClipDurationSec === 'number'
              ? {
                  durationSec: data.introClipDurationSec,
                  rmsLevel: 0.4,
                  silenceRatio: 0.12,
                  waveformPeaks: [0.3, 0.55, 0.72, 0.45, 0.85, 0.6, 0.4, 0.75, 0.52, 0.35],
                  source: 'estimated-browser',
                }
              : undefined,
          tags: (data.communicationTags || []).slice(0, 5).map((label, idx) => ({
            id: `ctag_${idx}`,
            label,
            origin: 'model-descriptive',
            enabled: true,
          })),
          createdAt: toIsoString(data.updatedAt),
        },
      ]
    : [];

  const answers: ProfileAnswer[] =
    data.featuredAnswerQuestion && data.featuredAnswerText
      ? [
          {
            id: `feat_${data.uid}`,
            userId: data.uid,
            questionId: 'featured',
            questionText: data.featuredAnswerQuestion,
            writtenAnswer: data.featuredAnswerText,
            visibleInDiscovery: true,
            updatedAt: toIsoString(data.updatedAt),
          },
        ]
      : [];

  return {
    id: data.uid,
    isDemo: Boolean(data.isDemo),
    displayName: data.displayName,
    age: data.age,
    gender: data.gender,
    locationCity: data.showLocationInDiscovery ? data.locationCity : undefined,
    languages: data.languages || [],
    intentions: data.intentions || [],
    interests: data.interests || [],
    bio: data.bio || '',
    avatarId: data.avatarId || 'kitty',
    hasPrivatePhoto: Boolean(data.hasPrivatePhoto),
    communicationTags: data.communicationTags || [],
    voiceRecordings,
    answers,
    questionsToAsk: data.questionsToAsk || [],
    profileCompletion: data.profileCompletion || 0,
  };
}

function intersectCI(a: string[], b: string[]): string[] {
  const bSet = new Set(b.map((x) => x.trim().toLowerCase()));
  return a.filter((x) => bSet.has(x.trim().toLowerCase()));
}

export function scoreProfileCompatibility(
  viewer: SelfUser,
  candidate: PublicProfile
): CompatibilityBreakdown {
  const weights = {
    languages: 0.28,
    interests: 0.24,
    intentions: 0.22,
    communication: 0.16,
    engagement: 0.1,
  };
  const sharedLanguages = intersectCI(viewer.languages, candidate.languages);
  const sharedInterests = intersectCI(viewer.interests, candidate.interests);
  const sharedIntentions = intersectCI(viewer.intentions, candidate.intentions);
  const communicationOverlap = intersectCI(
    viewer.preferences.communicationPreferences || [],
    candidate.communicationTags || []
  );

  const langScore =
    viewer.languages.length === 0
      ? 50
      : Math.min(
          100,
          Math.round((sharedLanguages.length / Math.max(1, Math.min(2, viewer.languages.length))) * 100)
        );
  const interestDenom = Math.max(1, Math.min(viewer.interests.length, candidate.interests.length, 4));
  const interestScore = Math.min(100, Math.round((sharedInterests.length / interestDenom) * 100));
  const intentionScore =
    sharedIntentions.length > 0 ? Math.min(100, 75 + (sharedIntentions.length - 1) * 25) : 35;
  const commScore =
    communicationOverlap.length > 0 ? Math.min(100, 60 + communicationOverlap.length * 20) : 45;
  const engagementScore = candidate.voiceRecordings.length > 0 ? 70 : 40;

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

  return {
    score: Math.max(10, Math.min(99, total)),
    sharedLanguages,
    sharedInterests,
    sharedIntentions,
    communicationOverlap,
    explanation:
      parts.length > 0
        ? `You ${parts.join(', ')}.`
        : 'Suggested as a thoughtful counterpoint within your discovery preferences.',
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

// ---------- Profile, Voice Metadata & Answers Sync ----------

export async function syncPublicProfile(
  user: SelfUser,
  recordings: VoiceRecording[] = [],
  answers: ProfileAnswer[] = []
): Promise<void> {
  const uid = getActiveUid();
  if (!uid || !isFirestoreActive(user)) return;

  const profilePath = `profiles/${uid}`;
  const ref = doc(db, 'profiles', uid);
  const introRec = recordings.find((r) => r.kind === 'intro') || recordings[0];
  const featuredAns = answers.find((a) => a.visibleInDiscovery);
  const commTags = Array.from(
    new Set([
      ...(user.preferences.communicationPreferences || []),
      ...recordings.flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.label)),
    ])
  ).slice(0, 12);

  try {
    const snap = await getDoc(ref);
    const introUrl =
      introRec?.audioUrl &&
      (introRec.audioUrl.startsWith('https://') || introRec.audioUrl.startsWith('/api/'))
        ? introRec.audioUrl.slice(0, 300)
        : undefined;

    const base = stripUndefined({
      uid,
      displayName: (user.displayName || 'Member').trim().slice(0, 60),
      age: Math.max(18, Math.min(120, Math.floor(user.age || 21))),
      gender: user.gender || 'other',
      locationCity: user.locationCity ? user.locationCity.trim().slice(0, 80) : undefined,
      showLocationInDiscovery: Boolean(user.preferences.showLocationInDiscovery),
      languages: (user.languages || []).slice(0, 14),
      intentions: (user.intentions || []).slice(0, 4),
      interests: (user.interests || []).slice(0, 16),
      bio: (user.bio || '').slice(0, 600),
      avatarId: user.avatarId || 'kitty',
      hasPrivatePhoto: Boolean(user.hasPrivatePhoto),
      communicationTags: commTags,
      questionsToAsk: (user.questionsToAsk || []).slice(0, 5),
      genderPreferences: (user.preferences.genderPreferences || []).slice(0, 4),
      minAgePref: Math.max(18, Math.min(99, Math.floor(user.preferences.minAge || 18))),
      maxAgePref: Math.max(18, Math.min(99, Math.floor(user.preferences.maxAge || 99))),
      profileCompletion: Math.max(0, Math.min(100, Math.round(user.profileCompletion || 0))),
      moderationStatus: 'active',
      isDemo: false,
      introClipUrl: introUrl,
      introClipPrompt: introRec?.promptText?.slice(0, 180),
      introClipDurationSec:
        typeof introRec?.measured?.durationSec === 'number'
          ? Math.max(0, Math.min(120, introRec.measured.durationSec))
          : undefined,
      introClipTranscript: introRec?.transcript?.slice(0, 600) || undefined,
      featuredAnswerQuestion: featuredAns?.questionText?.slice(0, 200),
      featuredAnswerText: featuredAns?.writtenAnswer?.slice(0, 500),
      updatedAt: serverTimestamp(),
    });

    if (!snap.exists()) {
      await setDoc(ref, { ...base, createdAt: serverTimestamp() });
    } else {
      await updateDoc(ref, {
        ...base,
        createdAt: snap.data().createdAt || serverTimestamp(),
        moderationStatus: snap.data().moderationStatus || 'active',
        isDemo: snap.data().isDemo ?? false,
      });
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, profilePath);
  }
}

export async function syncVoiceClipMetadata(rec: VoiceRecording): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  const isValidAudioUrl = rec.audioUrl.startsWith('https://') || rec.audioUrl.startsWith('/api/');
  if (!isValidAudioUrl) return;
  const safeClipId = rec.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `profiles/${uid}/voiceClips/${safeClipId}`;
  const ref = doc(db, 'profiles', uid, 'voiceClips', safeClipId);
  try {
    const existing = await getDoc(ref);
    const payload = stripUndefined({
      id: safeClipId,
      userId: uid,
      kind: rec.kind,
      promptId: rec.promptId?.slice(0, 80),
      promptText: rec.promptText.slice(0, 200),
      audioUrl: rec.audioUrl.slice(0, 300),
      transcript: rec.transcript?.slice(0, 1500),
      accompanyingText: rec.accompanyingText?.slice(0, 500),
      detectedLanguage: rec.detectedLanguage?.slice(0, 40),
      speakingRateWpm:
        typeof rec.speakingRateWpm === 'number'
          ? Math.max(0, Math.min(400, rec.speakingRateWpm))
          : undefined,
      durationSec:
        typeof rec.measured?.durationSec === 'number'
          ? Math.max(0, Math.min(120, rec.measured.durationSec))
          : undefined,
      waveformPeaks: rec.measured?.waveformPeaks?.slice(0, 64),
      tags: rec.tags.slice(0, 16),
      analysisSource: rec.analysisSource,
      updatedAt: serverTimestamp(),
      createdAt: existing.exists() ? existing.data().createdAt : serverTimestamp(),
    });
    await setDoc(ref, payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeVoiceClipMetadata(clipId: string): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  const safeClipId = clipId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  try {
    await deleteDoc(doc(db, 'profiles', uid, 'voiceClips', safeClipId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profiles/${uid}/voiceClips/${safeClipId}`);
  }
}

export async function syncProfileAnswerMetadata(ans: ProfileAnswer): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  const safeId = ans.id.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  const path = `profiles/${uid}/answers/${safeId}`;
  try {
    await setDoc(
      doc(db, 'profiles', uid, 'answers', safeId),
      stripUndefined({
        id: safeId,
        userId: uid,
        questionId: ans.questionId.slice(0, 128),
        questionText: ans.questionText.slice(0, 240),
        writtenAnswer: ans.writtenAnswer.slice(0, 1000),
        voiceRecordingId: ans.voiceRecordingId?.slice(0, 128),
        visibleInDiscovery: Boolean(ans.visibleInDiscovery),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function removeProfileAnswerMetadata(answerId: string): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  const safeId = answerId.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 128);
  try {
    await deleteDoc(doc(db, 'profiles', uid, 'answers', safeId));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `profiles/${uid}/answers/${safeId}`);
  }
}

export async function fetchFullProfileDetails(targetUid: string): Promise<{
  voiceRecordings: VoiceRecording[];
  answers: ProfileAnswer[];
}> {
  try {
    const [clipsSnap, ansSnap] = await Promise.all([
      getDocs(query(collection(db, 'profiles', targetUid, 'voiceClips'), limit(10))),
      getDocs(
        query(
          collection(db, 'profiles', targetUid, 'answers'),
          where('visibleInDiscovery', '==', true),
          limit(10)
        )
      ),
    ]);
    const voiceRecordings: VoiceRecording[] = clipsSnap.docs.map((d) => {
      const x = d.data() as Record<string, unknown>;
      return {
        id: String(x.id || d.id),
        userId: targetUid,
        kind: (x.kind as VoiceRecording['kind']) || 'intro',
        promptId: x.promptId ? String(x.promptId) : undefined,
        promptText: String(x.promptText || 'Voice clip'),
        audioUrl: String(x.audioUrl || ''),
        transcript: String(x.transcript || ''),
        accompanyingText: String(x.accompanyingText || ''),
        detectedLanguage: x.detectedLanguage ? String(x.detectedLanguage) : undefined,
        speakingRateWpm: typeof x.speakingRateWpm === 'number' ? x.speakingRateWpm : undefined,
        analysisSource: (x.analysisSource as VoiceRecording['analysisSource']) || 'none',
        measured:
          typeof x.durationSec === 'number'
            ? {
                durationSec: x.durationSec,
                rmsLevel: 0.4,
                silenceRatio: 0.12,
                waveformPeaks: Array.isArray(x.waveformPeaks)
                  ? (x.waveformPeaks as number[])
                  : [0.3, 0.6, 0.8, 0.5, 0.7],
                source: 'estimated-browser',
              }
            : undefined,
        tags: Array.isArray(x.tags) ? (x.tags as VoiceRecording['tags']) : [],
        createdAt: toIsoString(x.createdAt),
      };
    });
    const answers: ProfileAnswer[] = ansSnap.docs.map((d) => {
      const x = d.data() as Record<string, unknown>;
      return {
        id: String(x.id || d.id),
        userId: targetUid,
        questionId: String(x.questionId || ''),
        questionText: String(x.questionText || ''),
        writtenAnswer: String(x.writtenAnswer || ''),
        voiceRecordingId: x.voiceRecordingId ? String(x.voiceRecordingId) : undefined,
        visibleInDiscovery: Boolean(x.visibleInDiscovery),
        updatedAt: toIsoString(x.updatedAt),
      };
    });
    return { voiceRecordings, answers };
  } catch {
    return { voiceRecordings: [], answers: [] };
  }
}

// ---------- Cursor-Paginated Scalable Discovery ----------

export interface DiscoveryPageResult {
  items: DiscoveryRecommendation[];
  cursor: QueryDocumentSnapshot<DocumentData> | null;
  hasMore: boolean;
}

export async function fetchDiscoveryPage(
  viewer: SelfUser,
  source: DiscoverySource,
  options: { pageSize?: number; cursor?: QueryDocumentSnapshot<DocumentData> | null } = {}
): Promise<DiscoveryPageResult> {
  const uid = getActiveUid();
  if (!uid) return { items: [], cursor: null, hasMore: false };

  const pageSize = Math.min(25, Math.max(5, options.pageSize ?? 15));
  const profileRef = collection(db, 'profiles');

  try {
    // Load viewer's bounded swipes & active matches once to filter out already-seen/matched users
    const [swipesSnap, blocksSnap, matchesSnap] = await Promise.all([
      getDocs(query(collection(db, 'swipes'), where('fromUserId', '==', uid), limit(250))),
      getDocs(query(collection(db, 'users', uid, 'blocks'), limit(200))),
      getDocs(query(collection(db, 'matches'), where('participantIds', 'array-contains', uid), limit(100))),
    ]);

    const savedSet = new Set<string>();
    const excludedSet = new Set<string>([uid]);
    swipesSnap.docs.forEach((d) => {
      const s = d.data();
      if (s.action === 'save') savedSet.add(String(s.toUserId));
      if (s.action === 'pass' || s.action === 'like') excludedSet.add(String(s.toUserId));
    });
    blocksSnap.docs.forEach((d) => excludedSet.add(d.id));
    matchesSnap.docs.forEach((d) => {
      const p = d.data().participantIds as string[] | undefined;
      p?.forEach((id) => {
        if (id !== uid) excludedSet.add(id);
      });
    });

    const constraints = [
      where('moderationStatus', '==', 'active'),
      ...(options.cursor ? [startAfter(options.cursor)] : []),
      limit(pageSize + 1),
    ];
    let snap;
    try {
      snap = await getDocs(query(profileRef, ...constraints));
    } catch {
      // Fallback without cursor if index/ordering differs
      snap = await getDocs(query(profileRef, where('moderationStatus', '==', 'active'), limit(pageSize + 1)));
    }
    const hasMore = snap.docs.length > pageSize;
    const pageDocs = snap.docs.slice(0, pageSize);
    const nextCursor = pageDocs.length > 0 ? pageDocs[pageDocs.length - 1] : null;

    const items: DiscoveryRecommendation[] = [];
    for (const d of pageDocs) {
      const data = d.data() as FirestorePublicProfileDoc;
      if (excludedSet.has(data.uid)) continue;

      // Mutual age & gender preferences check
      if (data.age < viewer.preferences.minAge || data.age > viewer.preferences.maxAge) continue;
      if (typeof data.minAgePref === 'number' && viewer.age < data.minAgePref) continue;
      if (typeof data.maxAgePref === 'number' && viewer.age > data.maxAgePref) continue;
      if (
        viewer.preferences.genderPreferences.length > 0 &&
        !viewer.preferences.genderPreferences.includes(data.gender)
      ) {
        continue;
      }
      if (
        Array.isArray(data.genderPreferences) &&
        data.genderPreferences.length > 0 &&
        !data.genderPreferences.includes(viewer.gender)
      ) {
        continue;
      }

      const publicProf = toPublicProfileView(data);
      const compatibility = scoreProfileCompatibility(viewer, publicProf);
      items.push({
        ...publicProf,
        compatibility,
        isSaved: savedSet.has(data.uid),
        source,
      });
    }

    if (source === 'letters') {
      items.sort((a, b) => b.compatibility.score - a.compatibility.score);
    } else {
      items.sort((a, b) => {
        if (a.isSaved !== b.isSaved) return a.isSaved ? -1 : 1;
        return b.profileCompletion - a.profileCompletion;
      });
    }

    return { items, cursor: nextCursor, hasMore };
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'profiles');
  }
}

export async function fetchSavedProfiles(): Promise<PublicProfile[]> {
  const uid = getActiveUid();
  if (!uid) return [];
  try {
    const snap = await getDocs(
      query(
        collection(db, 'swipes'),
        where('fromUserId', '==', uid),
        where('action', '==', 'save'),
        limit(30)
      )
    );
    const profiles = await Promise.all(
      snap.docs.map(async (d) => {
        const targetId = String(d.data().toUserId || '');
        if (!targetId) return null;
        try {
          const pSnap = await getDoc(doc(db, 'profiles', targetId));
          if (!pSnap.exists()) return null;
          return toPublicProfileView(pSnap.data() as FirestorePublicProfileDoc);
        } catch {
          return null;
        }
      })
    );
    return profiles.filter((p): p is PublicProfile => p !== null);
  } catch {
    return [];
  }
}

export async function resetFirestorePasses(): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  try {
    const snap = await getDocs(
      query(
        collection(db, 'swipes'),
        where('fromUserId', '==', uid),
        where('action', '==', 'pass'),
        limit(150)
      )
    );
    const batch = writeBatch(db);
    snap.docs.forEach((d) => batch.delete(d.ref));
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'swipes');
  }
}

// ---------- Atomic Duplicate-Proof Matching Transaction ----------

export async function recordSwipeAndMaybeMatch(
  targetUserId: string,
  action: SwipeActionType,
  source: DiscoverySource
): Promise<{ matchCreated: boolean; saved: boolean; match?: MatchSummaryView }> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Please sign in first.');

  const mySwipeId = `${uid}__${targetUserId}`;
  const theirSwipeId = `${targetUserId}__${uid}`;
  const [userAId, userBId, matchId] = buildPairKey(uid, targetUserId);
  const mySwipeRef = doc(db, 'swipes', mySwipeId);
  const theirSwipeRef = doc(db, 'swipes', theirSwipeId);
  const matchRef = doc(db, 'matches', matchId);

  try {
    const result = await runTransaction(db, async (tx) => {
      const existingMySwipe = await tx.get(mySwipeRef);
      if (action === 'save') {
        const alreadySaved =
          existingMySwipe.exists() && existingMySwipe.data().action === 'save';
        if (alreadySaved) {
          tx.delete(mySwipeRef);
          return { matchCreated: false, saved: false };
        }
        tx.set(mySwipeRef, {
          id: mySwipeId,
          fromUserId: uid,
          toUserId: targetUserId,
          action: 'save',
          source,
          createdAt: existingMySwipe.exists() ? existingMySwipe.data().createdAt : serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        return { matchCreated: false, saved: true };
      }

      // Always write/update my swipe first
      tx.set(mySwipeRef, {
        id: mySwipeId,
        fromUserId: uid,
        toUserId: targetUserId,
        action,
        source,
        createdAt: existingMySwipe.exists() ? existingMySwipe.data().createdAt : serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      if (action !== 'like') {
        return { matchCreated: false, saved: false };
      }

      // Check reciprocal like inside transaction (rules allow get ONLY if action == 'like')
      let theirLikeExists = false;
      let theirSource: DiscoverySource = source;
      try {
        const theirSwipeSnap = await tx.get(theirSwipeRef);
        if (theirSwipeSnap.exists() && theirSwipeSnap.data().action === 'like') {
          theirLikeExists = true;
          theirSource = (theirSwipeSnap.data().source as DiscoverySource) || source;
        }
      } catch {
        theirLikeExists = false;
      }

      if (!theirLikeExists) {
        return { matchCreated: false, saved: false };
      }

      const existingMatch = await tx.get(matchRef);
      if (existingMatch.exists()) {
        return { matchCreated: false, saved: false };
      }

      const originSources = Array.from(new Set([source, theirSource])).slice(0, 2);
      tx.set(matchRef, {
        id: matchId,
        userAId,
        userBId,
        participantIds: [userAId, userBId],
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
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'matches', matchId, 'milestones', 'm_matched'), {
        id: 'm_matched',
        matchId,
        type: 'matched' satisfies MilestoneType,
        title: 'Matched',
        note: `Connected through ${originSources.join(' & ')}`,
        createdAt: serverTimestamp(),
      });

      return { matchCreated: true, saved: false, matchId };
    });

    if (result.matchCreated && 'matchId' in result && result.matchId) {
      const partnerSnap = await getDoc(doc(db, 'profiles', targetUserId));
      const partner: PublicProfile = partnerSnap.exists()
        ? toPublicProfileView(partnerSnap.data() as FirestorePublicProfileDoc)
        : {
            id: targetUserId,
            isDemo: false,
            displayName: 'New match',
            age: 21,
            gender: 'other',
            languages: [],
            intentions: [],
            interests: [],
            bio: '',
            avatarId: 'kitty',
            hasPrivatePhoto: false,
            communicationTags: [],
            voiceRecordings: [],
            answers: [],
            questionsToAsk: [],
            profileCompletion: 0,
          };
      const myRole: 'A' | 'B' = uid === userAId ? 'A' : 'B';
      const nowIso = new Date().toISOString();
      const matchObj: Match = {
        id: result.matchId,
        pairKey: result.matchId,
        userAId,
        userBId,
        originSources: [source],
        questionExchange: { conversationUnlocked: false },
        meetingInterest: { userAConsent: false, userBConsent: false, photosRevealed: false },
        stage: 'intro',
        createdAt: nowIso,
      };
      return {
        matchCreated: true,
        saved: false,
        match: {
          match: matchObj,
          partner,
          myRole,
          exchangeStatus: 'waiting_your_question',
          myMeetConsent: false,
          theirMeetConsent: false,
          milestones: [
            {
              id: 'm_matched',
              matchId: result.matchId,
              type: 'matched',
              title: 'Matched',
              createdAt: nowIso,
            },
          ],
        },
      };
    }

    return { matchCreated: false, saved: result.saved };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `swipes/${mySwipeId}`);
  }
}

// ---------- Match Hydration & Real-time Subscriptions ----------

function mapMatchDocToSummary(
  data: Record<string, unknown>,
  uid: string,
  partner: PublicProfile,
  milestones: ConnectionMilestone[] = []
): MatchSummaryView {
  const userAId = String(data.userAId || '');
  const userBId = String(data.userBId || '');
  const myRole: 'A' | 'B' = uid === userAId ? 'A' : 'B';
  const qeRaw = (data.questionExchange || {}) as Record<string, unknown>;
  const qe: QuestionExchange = {
    questionFromA: qeRaw.questionFromA ? String(qeRaw.questionFromA) : undefined,
    questionFromB: qeRaw.questionFromB ? String(qeRaw.questionFromB) : undefined,
    answerByA: qeRaw.answerByA as QuestionExchangeAnswer | undefined,
    answerByB: qeRaw.answerByB as QuestionExchangeAnswer | undefined,
    conversationUnlocked: Boolean(qeRaw.conversationUnlocked),
    unlockedAt: qeRaw.unlockedAt ? toIsoString(qeRaw.unlockedAt) : undefined,
  };
  const miRaw = (data.meetingInterest || {}) as Record<string, unknown>;
  const meetingInterest = {
    userAConsent: Boolean(miRaw.userAConsent),
    userBConsent: Boolean(miRaw.userBConsent),
    photosRevealed: Boolean(miRaw.photosRevealed),
    revealedAt: miRaw.revealedAt ? toIsoString(miRaw.revealedAt) : undefined,
  };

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

  const lastMessage: Message | undefined =
    qe.conversationUnlocked && data.lastMessageText
      ? {
          id: 'last_preview',
          matchId: String(data.id || ''),
          senderId: String(data.lastMessageSenderId || ''),
          kind: 'text',
          text: String(data.lastMessageText),
          createdAt: toIsoString(data.lastMessageAt || data.updatedAt),
        }
      : undefined;

  return {
    match: {
      id: String(data.id || ''),
      pairKey: String(data.id || ''),
      userAId,
      userBId,
      originSources: Array.isArray(data.originSources)
        ? (data.originSources as DiscoverySource[])
        : ['letters'],
      questionExchange: qe,
      meetingInterest,
      stage: (data.stage as Match['stage']) || 'intro',
      closedAt: data.closedAt ? toIsoString(data.closedAt) : undefined,
      closedByUserId: data.closedByUserId ? String(data.closedByUserId) : undefined,
      createdAt: toIsoString(data.createdAt),
    },
    partner,
    myRole,
    myQuestion,
    theirQuestion,
    myAnswer,
    theirAnswer,
    exchangeStatus,
    myMeetConsent: myRole === 'A' ? meetingInterest.userAConsent : meetingInterest.userBConsent,
    theirMeetConsent: myRole === 'A' ? meetingInterest.userBConsent : meetingInterest.userAConsent,
    lastMessage,
    milestones,
  };
}

/** Real-time bounded listener on the current user's matches (caches partner profiles to prevent N+1 reads). */
export function subscribeToMatches(
  onUpdate: (matches: MatchSummaryView[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const uid = getActiveUid();
  if (!uid) return () => undefined;

  const partnerCache = new Map<string, PublicProfile>();
  const q = query(
    collection(db, 'matches'),
    where('participantIds', 'array-contains', uid),
    limit(40)
  );

  return onSnapshot(
    q,
    async (snap) => {
      try {
        const missingPartnerIds = new Set<string>();
        snap.docs.forEach((d) => {
          const data = d.data();
          const partnerId = data.userAId === uid ? String(data.userBId) : String(data.userAId);
          if (!partnerCache.has(partnerId)) missingPartnerIds.add(partnerId);
        });

        if (missingPartnerIds.size > 0) {
          await Promise.all(
            Array.from(missingPartnerIds).map(async (pid) => {
              try {
                const pSnap = await getDoc(doc(db, 'profiles', pid));
                if (pSnap.exists()) {
                  partnerCache.set(pid, toPublicProfileView(pSnap.data() as FirestorePublicProfileDoc));
                }
              } catch {
                // fallback handled below
              }
            })
          );
        }

        const list: MatchSummaryView[] = snap.docs.map((d) => {
          const data = d.data();
          const partnerId = data.userAId === uid ? String(data.userBId) : String(data.userAId);
          const partner: PublicProfile = partnerCache.get(partnerId) || {
            id: partnerId,
            isDemo: false,
            displayName: 'Member',
            age: 21,
            gender: 'other',
            languages: [],
            intentions: [],
            interests: [],
            bio: '',
            avatarId: 'kitty',
            hasPrivatePhoto: false,
            communicationTags: [],
            voiceRecordings: [],
            answers: [],
            questionsToAsk: [],
            profileCompletion: 0,
          };
          return mapMatchDocToSummary({ ...data, id: d.id }, uid, partner);
        });

        list.sort((a, b) => {
          const tA = new Date(a.lastMessage?.createdAt || a.match.createdAt).getTime();
          const tB = new Date(b.lastMessage?.createdAt || b.match.createdAt).getTime();
          return tB - tA;
        });

        onUpdate(list);
      } catch (err) {
        onError?.(err instanceof Error ? err : new Error(String(err)));
      }
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, 'matches');
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/** Real-time listener for messages inside a single match subcollection (bounded limit 100). */
export function subscribeToMatchMessages(
  matchId: string,
  onUpdate: (messages: Message[]) => void,
  onError?: (err: Error) => void
): Unsubscribe {
  const path = `matches/${matchId}/messages`;
  const q = query(
    collection(db, 'matches', matchId, 'messages'),
    orderBy('createdAt', 'asc'),
    limit(100)
  );
  return onSnapshot(
    q,
    (snap) => {
      const msgs: Message[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: String(x.id || d.id),
          matchId,
          senderId: String(x.senderId || ''),
          kind: (x.kind as 'text' | 'voice') || 'text',
          text: String(x.text || ''),
          voiceRecordingId: x.voiceRecordingId ? String(x.voiceRecordingId) : undefined,
          voiceAudioUrl: x.voiceAudioUrl ? String(x.voiceAudioUrl) : undefined,
          voiceDurationSec: typeof x.voiceDurationSec === 'number' ? x.voiceDurationSec : undefined,
          waveformPeaks: Array.isArray(x.waveformPeaks) ? (x.waveformPeaks as number[]) : undefined,
          createdAt: toIsoString(x.createdAt),
        };
      });
      onUpdate(msgs);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError?.(wrapped instanceof Error ? wrapped : new Error(String(wrapped)));
      }
    }
  );
}

/** Real-time listener for Connection Chronicle milestones (bounded limit 30). */
export function subscribeToMatchMilestones(
  matchId: string,
  onUpdate: (milestones: ConnectionMilestone[]) => void
): Unsubscribe {
  const q = query(
    collection(db, 'matches', matchId, 'milestones'),
    orderBy('createdAt', 'asc'),
    limit(30)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: ConnectionMilestone[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: String(x.id || d.id),
          matchId,
          type: (x.type as MilestoneType) || 'matched',
          title: String(x.title || ''),
          note: x.note ? String(x.note) : undefined,
          createdAt: toIsoString(x.createdAt),
        };
      });
      onUpdate(items);
    },
    () => undefined
  );
}

/** Atomic question submission inside match Q&A exchange. */
export async function submitMatchQuestionFs(matchId: string, text: string): Promise<void> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Not signed in.');
  const clean = text.trim().slice(0, 240);
  if (clean.length < 4) throw new Error('Please write a question of at least 4 characters.');
  const ref = doc(db, 'matches', matchId);
  try {
    await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Match not found.');
      const data = snap.data();
      const isA = data.userAId === uid;
      const qe = { ...(data.questionExchange || {}) };
      if (isA) qe.questionFromA = clean;
      else qe.questionFromB = clean;
      tx.update(ref, { questionExchange: qe, updatedAt: serverTimestamp() });
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

/** Atomic answer submission; automatically unlocks chat when BOTH answers exist. */
export async function submitMatchAnswerFs(
  matchId: string,
  payload: { text?: string; voiceRecordingId?: string }
): Promise<{ unlocked: boolean }> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Not signed in.');
  const cleanText = (payload.text || '').trim().slice(0, 1000);
  if (!cleanText && !payload.voiceRecordingId) {
    throw new Error('Please write an answer or attach a voice recording.');
  }
  const ref = doc(db, 'matches', matchId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Match not found.');
      const data = snap.data();
      const isA = data.userAId === uid;
      const qe = { ...(data.questionExchange || {}) } as Record<string, unknown>;
      const ansObj = stripUndefined({
        text: cleanText || 'Voice answer',
        voiceRecordingId: payload.voiceRecordingId,
        submittedAt: new Date().toISOString(),
      });
      if (isA) qe.answerByA = ansObj;
      else qe.answerByB = ansObj;

      const bothAnswered = Boolean(qe.answerByA) && Boolean(qe.answerByB);
      const justUnlocked = bothAnswered && !qe.conversationUnlocked;
      if (bothAnswered) {
        qe.conversationUnlocked = true;
        qe.unlockedAt = new Date().toISOString();
      }
      tx.update(ref, {
        questionExchange: qe,
        stage: bothAnswered && data.stage === 'intro' ? 'chat' : data.stage,
        updatedAt: serverTimestamp(),
      });
      if (justUnlocked) {
        tx.set(doc(db, 'matches', matchId, 'milestones', 'm_unlocked'), {
          id: 'm_unlocked',
          matchId,
          type: 'conversation_unlocked' satisfies MilestoneType,
          title: 'Chatting together',
          note: 'Unlocked after both shared answers',
          createdAt: serverTimestamp(),
        });
      }
      return { unlocked: bothAnswered };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

/** Batch-writes immutable message doc and updates parent match preview in one atomic commit. */
export async function sendRealtimeMessageFs(
  matchId: string,
  payload: {
    kind: 'text' | 'voice';
    text: string;
    voiceRecordingId?: string;
    voiceAudioUrl?: string;
    voiceDurationSec?: number;
    waveformPeaks?: number[];
  }
): Promise<void> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Not signed in.');
  const cleanText = payload.text.trim().slice(0, 2000);
  if (payload.kind === 'text' && !cleanText) throw new Error('Message cannot be empty.');
  const msgId = makeDocId('msg');
  const safeAudioUrl =
    payload.voiceAudioUrl &&
    (payload.voiceAudioUrl.startsWith('https://') || payload.voiceAudioUrl.startsWith('/api/'))
      ? payload.voiceAudioUrl.slice(0, 300)
      : undefined;

  const batch = writeBatch(db);
  batch.set(
    doc(db, 'matches', matchId, 'messages', msgId),
    stripUndefined({
      id: msgId,
      matchId,
      senderId: uid,
      kind: payload.kind,
      text: cleanText,
      voiceRecordingId: payload.voiceRecordingId?.slice(0, 128),
      voiceAudioUrl: safeAudioUrl,
      voiceDurationSec:
        typeof payload.voiceDurationSec === 'number'
          ? Math.max(0, Math.min(120, payload.voiceDurationSec))
          : undefined,
      waveformPeaks: payload.waveformPeaks?.slice(0, 64),
      createdAt: serverTimestamp(),
    })
  );
  batch.update(doc(db, 'matches', matchId), {
    lastMessageText: (payload.kind === 'voice' ? `Voice note: ${cleanText}` : cleanText).slice(0, 240),
    lastMessageSenderId: uid,
    lastMessageAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `matches/${matchId}/messages/${msgId}`);
  }
}

/** Atomic mutual photo-reveal consent update enforced server-side in Security Rules. */
export async function updateMutualRevealFs(
  matchId: string,
  consent: boolean
): Promise<{ photosRevealed: boolean }> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Not signed in.');
  const ref = doc(db, 'matches', matchId);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(ref);
      if (!snap.exists()) throw new Error('Match not found.');
      const data = snap.data();
      const isA = data.userAId === uid;
      const mi = { ...(data.meetingInterest || {}) } as Record<string, unknown>;
      if (mi.photosRevealed) return { photosRevealed: true };
      if (isA) mi.userAConsent = Boolean(consent);
      else mi.userBConsent = Boolean(consent);

      const both = Boolean(mi.userAConsent) && Boolean(mi.userBConsent);
      if (both) {
        mi.photosRevealed = true;
        mi.revealedAt = new Date().toISOString();
      }
      tx.update(ref, {
        meetingInterest: mi,
        stage: both ? 'reveal' : data.stage,
        updatedAt: serverTimestamp(),
      });
      if (both) {
        tx.set(doc(db, 'matches', matchId, 'milestones', 'm_revealed'), {
          id: 'm_revealed',
          matchId,
          type: 'photos_revealed' satisfies MilestoneType,
          title: 'You both chose to reveal photos',
          createdAt: serverTimestamp(),
        });
      }
      return { photosRevealed: both };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function updateChronicleStageFs(
  matchId: string,
  stage: 'continue' | 'date' | 'ended'
): Promise<void> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Not signed in.');
  const batch = writeBatch(db);
  const matchRef = doc(db, 'matches', matchId);
  const msId = makeDocId('ms');
  const meta: Record<'continue' | 'date' | 'ended', { type: MilestoneType; title: string }> = {
    continue: { type: 'chose_continue', title: 'Chose to continue' },
    date: { type: 'chose_date', title: 'Dating' },
    ended: { type: 'connection_ended', title: 'Connection ended' },
  };
  batch.update(
    matchRef,
    stripUndefined({
      stage,
      closedAt: stage === 'ended' ? serverTimestamp() : undefined,
      closedByUserId: stage === 'ended' ? uid : undefined,
      updatedAt: serverTimestamp(),
    })
  );
  batch.set(doc(db, 'matches', matchId, 'milestones', msId), {
    id: msId,
    matchId,
    type: meta[stage].type,
    title: meta[stage].title,
    createdAt: serverTimestamp(),
  });
  try {
    await batch.commit();
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `matches/${matchId}`);
  }
}

export async function blockUserFs(targetUserId: string): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  try {
    await setDoc(doc(db, 'users', uid, 'blocks', targetUserId), {
      blockedUserId: targetUserId,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `users/${uid}/blocks/${targetUserId}`);
  }
}

// ---------- Private Safety Reports ----------

export async function submitReportFs(payload: {
  reportedUserId: string;
  matchId?: string;
  category: ReportCategory;
  description: string;
  evidenceNote?: string;
  messageIds?: string[];
}): Promise<void> {
  const uid = getActiveUid();
  if (!uid) throw new Error('Please sign in first.');
  const reportId = makeDocId('rep');
  try {
    await setDoc(
      doc(db, 'reports', reportId),
      stripUndefined({
        id: reportId,
        reporterId: uid,
        reportedUserId: payload.reportedUserId,
        matchId: payload.matchId,
        category: payload.category,
        description: payload.description.trim().slice(0, 2000),
        evidenceNote: payload.evidenceNote?.trim().slice(0, 600) || undefined,
        messageIds: payload.messageIds?.slice(0, 20),
        status: 'submitted' satisfies ReportStatus,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      })
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `reports/${reportId}`);
  }
}

export function subscribeToMyReportsFs(
  onUpdate: (reports: UserReportItem[]) => void
): Unsubscribe {
  const uid = getActiveUid();
  if (!uid) return () => undefined;
  const q = query(
    collection(db, 'reports'),
    where('reporterId', '==', uid),
    limit(25)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items: UserReportItem[] = snap.docs.map((d) => {
        const x = d.data();
        return {
          id: String(x.id || d.id),
          reporterId: String(x.reporterId || uid),
          reportedUserId: String(x.reportedUserId || ''),
          reportedDisplayName: 'Member',
          isReporter: true,
          matchId: x.matchId ? String(x.matchId) : undefined,
          category: (x.category as ReportCategory) || 'other',
          description: String(x.description || ''),
          evidenceNote: x.evidenceNote ? String(x.evidenceNote) : undefined,
          messageIds: Array.isArray(x.messageIds) ? (x.messageIds as string[]) : [],
          hasAttachment: false,
          status: (x.status as ReportStatus) || 'submitted',
          appealText: x.appealText ? String(x.appealText) : undefined,
          createdAt: toIsoString(x.createdAt),
          updatedAt: toIsoString(x.updatedAt),
        };
      });
      items.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
      onUpdate(items);
    },
    () => undefined
  );
}

export async function appealReportFs(reportId: string, appealText: string): Promise<void> {
  try {
    await updateDoc(doc(db, 'reports', reportId), {
      status: 'appealed' satisfies ReportStatus,
      appealText: appealText.trim().slice(0, 1000),
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `reports/${reportId}`);
  }
}

// ---------- Lightweight Online Presence ----------

export async function setPresenceStatus(online: boolean): Promise<void> {
  const uid = getActiveUid();
  if (!uid) return;
  try {
    await setDoc(doc(db, 'presence', uid), {
      uid,
      online,
      lastActiveAt: serverTimestamp(),
    });
  } catch {
    // non-fatal presence update
  }
}

export function subscribeToPartnerPresence(
  partnerUid: string,
  onUpdate: (online: boolean) => void
): Unsubscribe {
  return onSnapshot(
    doc(db, 'presence', partnerUid),
    (snap) => {
      if (!snap.exists()) {
        onUpdate(false);
        return;
      }
      const d = snap.data();
      onUpdate(Boolean(d.online));
    },
    () => onUpdate(false)
  );
}
