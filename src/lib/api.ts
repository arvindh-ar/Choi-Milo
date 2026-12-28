import type {
  AvatarId,
  DiscoveryRecommendation,
  DiscoverySource,
  Gender,
  MatchSummaryView,
  Message,
  ModerationAction,
  ModerationDecisionType,
  ProfileAnswer,
  ProfileQuestion,
  PublicProfile,
  RelationshipIntention,
  Report,
  ReportCategory,
  ReportStatus,
  SarvamDiagnostics,
  SwipeActionType,
  UserPreferences,
  VoiceCompatibilityInsight,
  VoiceMeasuredFeatures,
  VoiceRecording,
  VoiceSafetyInfo,
  VoiceTag,
} from '../../shared/types.ts';

export interface SelfUser {
  id: string;
  email: string;
  firebaseUid?: string;
  phoneNumber?: string;
  emailVerified?: boolean;
  phoneVerified?: boolean;
  authProviders?: string[];
  isDemo: boolean;
  role: 'user' | 'moderator';
  displayName: string;
  dateOfBirth: string;
  age: number;
  ageConfirmed18Plus: boolean;
  gender: Gender;
  locationCity: string;
  languages: string[];
  intentions: RelationshipIntention[];
  interests: string[];
  bio: string;
  avatarId: AvatarId;
  hasPrivatePhoto: boolean;
  privatePhotoUrl?: string;
  privatePhotoLabel?: string;
  aiVoiceConsent: boolean;
  preferences: UserPreferences;
  questionsToAsk: string[];
  onboardingCompleted: boolean;
  blockedUserIds: string[];
  moderationStatus: 'active' | 'warned' | 'restricted' | 'suspended_temp' | 'suspended_perm';
  postRevealExitCount: number;
  profileCompletion: number;
}

export interface DemoPersonaSummary {
  id: string;
  displayName: string;
  age: number;
  gender: Gender;
  locationCity: string;
  avatarId: AvatarId;
  role: 'user' | 'moderator';
  shortTag: string;
}

export interface BootstrapPayload {
  user: SelfUser | null;
  sessionToken?: string;
  demoPersonas: DemoPersonaSummary[];
  profileQuestions: ProfileQuestion[];
  myRecordings: VoiceRecording[];
  myAnswers: ProfileAnswer[];
  sarvamConfigured: boolean;
  sarvamDiagnostics?: SarvamDiagnostics;
}

export interface UserReportItem extends Omit<Report, 'evidenceAttachmentPath'> {
  reportedDisplayName: string;
  isReporter: boolean;
}

export interface ModeratorReportItem extends Omit<Report, 'evidenceAttachmentPath'> {
  reporterName: string;
  reportedName: string;
  reportedModerationStatus: string;
  reportedPostRevealExitCount: number;
  attachmentUrl?: string;
  actions: ModerationAction[];
}

export class ApiError extends Error {
  status: number;
  configured?: boolean;
  constructor(message: string, status: number, configured?: boolean) {
    super(message);
    this.status = status;
    this.configured = configured;
  }
}

// Held strictly in JS memory (never localStorage or sessionStorage) so Demo Mode & API auth
// stay authenticated reliably even when iframes or browsers drop partitioned cookies.
let memorySessionToken: string | null = null;
let unauthorizedHandler: (() => void) | null = null;
let lastUnauthorizedNoticeAt = 0;

export function setMemorySessionToken(token: string | null): void {
  memorySessionToken = token && token.trim() ? token.trim() : null;
}

/** Registers a global handler invoked when a protected API request returns 401. */
export function setUnauthorizedHandler(handler: (() => void) | null): void {
  unauthorizedHandler = handler;
}

function notifyUnauthorized(): void {
  // Collapse bursts of parallel 401s (e.g. matches + saved + discovery) into one notice.
  const now = Date.now();
  if (now - lastUnauthorizedNoticeAt < 1500) return;
  lastUnauthorizedNoticeAt = now;
  setMemorySessionToken(null);
  unauthorizedHandler?.();
}

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChoiMilo',
    ...(options.headers as Record<string, string> | undefined),
  };
  if (memorySessionToken && !headers['Authorization']) {
    headers['Authorization'] = `Bearer ${memorySessionToken}`;
  }
  if (options.body && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include',
  });

  const contentType = res.headers.get('content-type') || '';
  const data = contentType.includes('application/json') ? await res.json() : null;

  if (!res.ok) {
    const errMsg = data?.error || `Request failed (${res.status})`;
    if (
      res.status === 401 &&
      !url.startsWith('/api/auth/') &&
      url !== '/api/bootstrap'
    ) {
      notifyUnauthorized();
    }
    throw new ApiError(errMsg, res.status, data?.configured);
  }

  if (res.status !== 204 && !contentType.includes('application/json')) {
    throw new ApiError(
      'Backend API is not responding with JSON. Make sure the app is deployed with its Container/Dockerfile server (server.ts), not as a static Vite site.',
      502
    );
  }

  return data as T;
}

export const api = {
  bootstrap: () => request<BootstrapPayload>('/api/bootstrap'),

  loginDemo: async (userId: string) => {
    const res = await request<{ user: SelfUser; isDemoMode: boolean; sessionToken?: string }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    });
    if (res.sessionToken) setMemorySessionToken(res.sessionToken);
    return res;
  },

  sendEmailOtp: (email: string) =>
    request<{ sent: boolean; email: string; expiresInSec: number }>('/api/auth/email-otp/send', {
      method: 'POST',
      body: JSON.stringify({ email }),
    }),

  verifyEmailOtp: async (payload: Record<string, unknown>) => {
    const res = await request<{ user: SelfUser; isNewUser: boolean; sessionToken?: string }>(
      '/api/auth/email-otp/verify',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (res.sessionToken) setMemorySessionToken(res.sessionToken);
    return res;
  },

  signup: async (payload: Record<string, unknown>) => {
    const res = await request<{ user: SelfUser; sessionToken?: string }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
    if (res.sessionToken) setMemorySessionToken(res.sessionToken);
    return res;
  },

  login: async (email: string, password: string) => {
    const res = await request<{ user: SelfUser; sessionToken?: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
    if (res.sessionToken) setMemorySessionToken(res.sessionToken);
    return res;
  },

  loginFirebase: async (payload: Record<string, unknown>) => {
    const res = await request<{ user: SelfUser; isNewUser: boolean; sessionToken?: string }>(
      '/api/auth/firebase',
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    );
    if (res.sessionToken) setMemorySessionToken(res.sessionToken);
    return res;
  },

  syncFirebaseVerification: (idToken: string) =>
    request<{ user: SelfUser }>('/api/me/verify-firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),

  logout: async () => {
    try {
      return await request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' });
    } finally {
      setMemorySessionToken(null);
    }
  },

  updateProfile: (patch: Record<string, unknown>) =>
    request<{ user: SelfUser }>('/api/me', {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  uploadPrivatePhoto: (dataUrl: string, label?: string) =>
    request<{ user: SelfUser }>('/api/me/photo', {
      method: 'POST',
      body: JSON.stringify({ dataUrl, label }),
    }),

  listRecordings: () =>
    request<{ recordings: VoiceRecording[]; sarvamConfigured: boolean }>('/api/voice/recordings'),

  uploadRecording: (payload: {
    dataUrl: string;
    kind: 'intro' | 'question-answer' | 'prompt';
    promptId?: string;
    promptText: string;
    accompanyingText?: string;
    measured?: VoiceMeasuredFeatures;
  }) =>
    request<{ recording: VoiceRecording }>('/api/voice/recordings', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  analyzeRecording: (id: string, transcriptHint?: string) =>
    request<{ configured: boolean; sourceModel?: string; recording: VoiceRecording }>(
      `/api/voice/recordings/${id}/analyze`,
      {
        method: 'POST',
        body: JSON.stringify(transcriptHint?.trim() ? { transcriptHint: transcriptHint.trim() } : {}),
      }
    ),

  updateRecording: (id: string, patch: { accompanyingText?: string; transcript?: string; tags?: VoiceTag[] }) =>
    request<{ recording: VoiceRecording }>(`/api/voice/recordings/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    }),

  deleteRecording: (id: string) =>
    request<{ ok: boolean }>(`/api/voice/recordings/${id}`, { method: 'DELETE' }),

  createQuestion: (text: string) =>
    request<{ question: ProfileQuestion }>('/api/questions', {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  saveAnswer: (payload: {
    id?: string;
    questionId?: string;
    questionText: string;
    writtenAnswer: string;
    voiceRecordingId?: string;
    visibleInDiscovery?: boolean;
  }) =>
    request<{ answer: ProfileAnswer }>('/api/me/answers', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  deleteAnswer: (id: string) =>
    request<{ ok: boolean }>(`/api/me/answers/${id}`, { method: 'DELETE' }),

  getDiscovery: (source: DiscoverySource) =>
    request<{ items: DiscoveryRecommendation[]; source: DiscoverySource }>(
      `/api/discovery?source=${source}`
    ),

  getSaved: () => request<{ profiles: PublicProfile[] }>('/api/saved'),

  discoveryAction: (targetUserId: string, action: SwipeActionType, source: DiscoverySource) =>
    request<{ matchCreated: boolean; saved: boolean; match?: MatchSummaryView }>(
      '/api/discovery/action',
      {
        method: 'POST',
        body: JSON.stringify({ targetUserId, action, source }),
      }
    ),

  resetPasses: () => request<{ ok: boolean }>('/api/discovery/reset-passes', { method: 'POST' }),

  trackAudioEvent: (targetUserId: string | undefined, source: DiscoverySource | undefined, type: 'audio_play' | 'completed_listen') =>
    request<{ ok: boolean }>('/api/events', {
      method: 'POST',
      body: JSON.stringify({ targetUserId, source, type }),
    }).catch(() => undefined),

  getMatches: () => request<{ matches: MatchSummaryView[] }>('/api/matches'),

  getMessages: (matchId: string) =>
    request<{ match: MatchSummaryView; messages: Message[] }>(`/api/matches/${matchId}/messages`),

  submitQuestion: (matchId: string, text: string) =>
    request<{ match: MatchSummaryView }>(`/api/matches/${matchId}/question`, {
      method: 'POST',
      body: JSON.stringify({ text }),
    }),

  submitAnswer: (matchId: string, payload: { text?: string; voiceRecordingId?: string }) =>
    request<{ match: MatchSummaryView }>(`/api/matches/${matchId}/answer`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendMessage: (
    matchId: string,
    payload: { kind: 'text' | 'voice'; text?: string; voiceRecordingId?: string }
  ) =>
    request<{ message: Message }>(`/api/matches/${matchId}/messages`, {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  setMeetInterest: (matchId: string, consent: boolean) =>
    request<{ match: MatchSummaryView }>(`/api/matches/${matchId}/meet-interest`, {
      method: 'POST',
      body: JSON.stringify({ consent }),
    }),

  updateChronicle: (matchId: string, stage: 'continue' | 'date' | 'ended', note?: string) =>
    request<{ match: MatchSummaryView }>(`/api/matches/${matchId}/chronicle`, {
      method: 'POST',
      body: JSON.stringify({ stage, note }),
    }),

  blockUser: (targetUserId: string) =>
    request<{ ok: boolean }>(`/api/users/${targetUserId}/block`, { method: 'POST' }),

  submitReport: (payload: {
    reportedUserId: string;
    matchId?: string;
    category: ReportCategory;
    description: string;
    messageIds?: string[];
    evidenceNote?: string;
    evidenceDataUrl?: string;
  }) =>
    request<{ report: Omit<Report, 'evidenceAttachmentPath'> }>('/api/reports', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getMyReports: () => request<{ reports: UserReportItem[] }>('/api/reports/mine'),

  appealReport: (reportId: string, appealText: string) =>
    request<{ report: Omit<Report, 'evidenceAttachmentPath'> }>(`/api/reports/${reportId}/appeal`, {
      method: 'POST',
      body: JSON.stringify({ appealText }),
    }),

  getModerationReports: () =>
    request<{ reports: ModeratorReportItem[] }>('/api/moderation/reports'),

  submitModerationDecision: (
    reportId: string,
    payload: {
      status: ReportStatus;
      decision: ModerationDecisionType;
      rationale: string;
      evidenceReviewed: boolean;
    }
  ) =>
    request<{ report: Report; action: ModerationAction }>(
      `/api/moderation/reports/${reportId}/decision`,
      {
        method: 'POST',
        body: JSON.stringify(payload),
      }
    ),

  moderateText: (text: string, context?: string) =>
    request<{ safe: boolean; model: string }>('/api/sarvam/moderate', {
      method: 'POST',
      body: JSON.stringify({ text, context }),
    }),

  translateText: (text: string, targetLanguage: string, sourceLanguage?: string) =>
    request<{ translatedText: string; targetLanguageCode: string; model: string }>(
      '/api/sarvam/translate',
      {
        method: 'POST',
        body: JSON.stringify({ text, targetLanguage, sourceLanguage }),
      }
    ),

  synthesizeSpeech: (
    text: string,
    targetLanguage?: string,
    options?: { speaker?: string; pace?: number }
  ) =>
    request<{ audioDataUrl: string; model: string; speaker?: string }>('/api/sarvam/tts', {
      method: 'POST',
      body: JSON.stringify({
        text,
        targetLanguage,
        speaker: options?.speaker,
        pace: options?.pace,
      }),
    }),

  getSarvamDiagnostics: () => request<SarvamDiagnostics>('/api/sarvam/diagnostics'),

  getVoiceCompatibility: (payload: {
    targetUserId?: string;
    partnerName?: string;
    partnerTranscripts?: string[];
    partnerTags?: string[];
    sharedInterests?: string[];
  }) =>
    request<VoiceCompatibilityInsight>('/api/sarvam/voice-compatibility', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  getChemistryPrompt: (payload: {
    partnerName: string;
    partnerTranscript: string;
    roundNumber: number;
    previousPrompts?: string[];
  }) =>
    request<{ prompt: string; tip: string; model: string }>('/api/sarvam/chemistry-prompt', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  draftProfileFromVoice: (payload: {
    transcripts: Array<{ prompt: string; text: string }>;
    languages?: string[];
  }) =>
    request<{
      bio: string;
      interests: string[];
      communicationTags: string[];
      sampleQuestion: string;
      sampleAnswer: string;
      model: string;
    }>('/api/sarvam/draft-profile', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  sendVoiceLetter: (payload: {
    matchId?: string;
    dataUrl: string;
    targetLanguage?: string;
    chemistryPrompt?: string;
    isChemistryRound?: boolean;
    measured?: VoiceMeasuredFeatures;
  }) =>
    request<{
      recording: VoiceRecording;
      message: Message | null;
      transcript: string;
      detectedLanguage: string;
      translatedText?: string;
      translatedLanguage?: string;
      safety?: VoiceSafetyInfo;
    }>('/api/voice/letters', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  suggestIcebreaker: (payload: {
    sharedInterests?: string[];
    sharedLanguages?: string[];
    partnerBio?: string;
  }) =>
    request<{ question: string; model: string }>('/api/sarvam/icebreaker', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  polishBio: (payload: { bio: string; interests?: string[]; languages?: string[] }) =>
    request<{ bio: string; model: string }>('/api/sarvam/polish-bio', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
};

