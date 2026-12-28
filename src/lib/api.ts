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
  SwipeActionType,
  UserPreferences,
  VoiceMeasuredFeatures,
  VoiceRecording,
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
  demoPersonas: DemoPersonaSummary[];
  profileQuestions: ProfileQuestion[];
  myRecordings: VoiceRecording[];
  myAnswers: ProfileAnswer[];
  sarvamConfigured: boolean;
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

async function request<T>(url: string, options: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    'X-Requested-With': 'ChoiMilo',
    ...(options.headers as Record<string, string> | undefined),
  };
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

  loginDemo: (userId: string) =>
    request<{ user: SelfUser; isDemoMode: boolean }>('/api/auth/demo', {
      method: 'POST',
      body: JSON.stringify({ userId }),
    }),

  signup: (payload: Record<string, unknown>) =>
    request<{ user: SelfUser }>('/api/auth/signup', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  login: (email: string, password: string) =>
    request<{ user: SelfUser }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    }),

  loginFirebase: (payload: Record<string, unknown>) =>
    request<{ user: SelfUser; isNewUser: boolean }>('/api/auth/firebase', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),

  syncFirebaseVerification: (idToken: string) =>
    request<{ user: SelfUser }>('/api/me/verify-firebase', {
      method: 'POST',
      body: JSON.stringify({ idToken }),
    }),

  logout: () => request<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),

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

  synthesizeSpeech: (text: string, targetLanguage?: string) =>
    request<{ audioDataUrl: string; model: string }>('/api/sarvam/tts', {
      method: 'POST',
      body: JSON.stringify({ text, targetLanguage }),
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

