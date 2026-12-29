export type AvatarId =
  | 'kitty'
  | 'bunny'
  | 'black-cat'
  | 'planet'
  | 'bow'
  | 'silhouette';

export type Gender = 'woman' | 'man' | 'non-binary' | 'other';
export type RelationshipIntention =
  | 'long-term'
  | 'thoughtful-dating'
  | 'friendship-first'
  | 'pen-pal-to-more';

export type DiscoverySource = 'letters' | 'gallery';
export type SwipeActionType = 'like' | 'pass' | 'save';

// ---- Upload limits ----
// Uploaded media is stored as base64 in its own Firestore document. Firestore caps
// documents at 1 MiB, and base64 inflates bytes by ~33%, so raw uploads must stay
// under ~680 KB. The client auto-compresses images and records low-bitrate audio
// so real uploads land far below this ceiling.
/** Raw byte cap for any single uploaded photo or audio clip. */
export const MAX_MEDIA_BYTES = 680 * 1024;
/** Longest edge of an uploaded photo after client-side downscaling. */
export const MAX_PHOTO_DIMENSION = 1280;
/**
 * Longest voice recording the UI allows. Sarvam Saaras STT accepts at most
 * 30 seconds per REST request, so recordings are capped there (at 24 kbps a
 * 30 s clip is ~90 KB — also far under MAX_MEDIA_BYTES).
 */
export const MAX_AUDIO_SECONDS = 30;

export interface VoiceMeasuredFeatures {
  durationSec: number;
  rmsLevel: number; // 0..1 normalized energy
  silenceRatio: number; // 0..1 proportion of quiet frames
  waveformPeaks: number[]; // normalized 0..1 bars for UI waveform
  source: 'measured-pcm' | 'estimated-browser';
}

export type VoiceTagCategory =
  | 'communication_style'
  | 'delivery_style'
  | 'conversational';

export interface SpeechMetrics {
  speakingPace: 'slow' | 'moderate' | 'brisk';
  pitchRange: 'low' | 'medium' | 'high';
  pitchVariation: 'steady' | 'moderate' | 'high';
  vocalEnergy: 'calm' | 'moderate' | 'high';
}

export interface VoiceTag {
  id: string;
  label: string;
  origin: 'model-descriptive' | 'user-edited';
  enabled: boolean;
  confidence?: number;
  category?: VoiceTagCategory;
  confidenceNote?: string;
}

export interface VoiceVibeScores {
  warmth: number; // 0..100
  humor: number; // 0..100
  pacing: number; // 0..100 (calm..brisk)
  energy: number; // 0..100
}

export interface VoiceSafetyInfo {
  status: 'verified' | 'flagged' | 'pending' | 'demo';
  clarity: 'clear' | 'moderate' | 'noisy';
  prismChecked: boolean;
  label: string;
  note?: string;
}

export interface VoiceCompatibilityInsight {
  score: number; // 0..100
  reason: string;
  highlights: string[];
  pacingMatch: 'Aligned' | 'Complementary' | 'Distinct';
  energyMatch: 'Aligned' | 'Complementary' | 'Distinct';
  model: string;
}

export interface SarvamCapabilityStatus {
  id: 'stt' | 'tts' | 'translate' | 'llm105b' | 'prism';
  label: string;
  model: string;
  configured: boolean;
  timeoutSec: number;
  purpose: string;
}

export interface SarvamDiagnostics {
  configured: boolean;
  required: boolean;
  capabilities: SarvamCapabilityStatus[];
  note: string;
}

export interface VoiceRecording {
  id: string;
  userId: string;
  kind: 'intro' | 'question-answer' | 'prompt';
  promptId?: string;
  promptText: string;
  audioUrl: string; // /api/audio/:fileName
  transcript: string;
  accompanyingText: string;
  sampleSpeechText?: string;
  detectedLanguage?: string;
  speakingRateWpm?: number;
  speechMetrics?: SpeechMetrics;
  vibeScores?: VoiceVibeScores;
  safety?: VoiceSafetyInfo;
  feedback?: string;
  feedbackList?: string[];
  sourceModel?: string;
  analysisSource: 'none' | 'sarvam' | 'demo-sample';
  measured?: VoiceMeasuredFeatures;
  tags: VoiceTag[];
  isDemoSample?: boolean;
  createdAt: string;
}

export interface ProfileQuestion {
  id: string;
  text: string;
  isCustom: boolean;
  createdByUserId?: string;
}

export interface ProfileAnswer {
  id: string;
  userId: string;
  questionId: string;
  questionText: string;
  writtenAnswer: string;
  voiceRecordingId?: string;
  visibleInDiscovery: boolean;
  updatedAt: string;
}

export interface UserPreferences {
  genderPreferences: Gender[];
  minAge: number;
  maxAge: number;
  maxDistanceKm: number;
  showLocationInDiscovery: boolean;
  communicationPreferences: string[];
}

export interface User {
  id: string;
  email: string;
  passwordHash?: string;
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
  privatePhotoPath?: string; // server-only file reference, never exposed directly
  privatePhotoLabel?: string;
  aiVoiceConsent: boolean;
  preferences: UserPreferences;
  questionsToAsk: string[]; // questions this user wants to ask matches
  onboardingCompleted: boolean;
  blockedUserIds: string[];
  moderationStatus: 'active' | 'warned' | 'restricted' | 'suspended_temp' | 'suspended_perm';
  postRevealExitCount: number; // pattern signal only — never proof of misconduct
  createdAt: string;
  updatedAt: string;
}

/** Public-facing projection stripped of credentials, email, and private photo paths. */
export interface PublicProfile {
  id: string;
  isDemo: boolean;
  displayName: string;
  age: number;
  gender: Gender;
  locationCity?: string;
  languages: string[];
  intentions: RelationshipIntention[];
  interests: string[];
  bio: string;
  avatarId: AvatarId;
  hasPrivatePhoto: boolean;
  communicationTags: string[];
  voiceRecordings: VoiceRecording[];
  answers: ProfileAnswer[];
  questionsToAsk: string[];
  profileCompletion: number;
}

export interface CompatibilityBreakdown {
  score: number; // 0..100 transparent weighted score
  sharedLanguages: string[];
  sharedInterests: string[];
  sharedIntentions: string[];
  communicationOverlap: string[];
  explanation: string;
  weights: {
    languages: number;
    interests: number;
    intentions: number;
    communication: number;
    engagement: number;
  };
  subscores: {
    languages: number;
    interests: number;
    intentions: number;
    communication: number;
    engagement: number;
  };
}

export interface DiscoveryRecommendation extends PublicProfile {
  compatibility: CompatibilityBreakdown;
  isSaved: boolean;
  source: DiscoverySource;
}

export interface SwipeAction {
  id: string;
  fromUserId: string;
  toUserId: string;
  action: SwipeActionType;
  source: DiscoverySource;
  createdAt: string;
}

export interface QuestionExchangeAnswer {
  text: string;
  voiceRecordingId?: string;
  submittedAt: string;
}

export interface QuestionExchange {
  questionFromA?: string; // asked by userAId to userBId
  questionFromB?: string; // asked by userBId to userAId
  answerByA?: QuestionExchangeAnswer; // userA's answer to questionFromB
  answerByB?: QuestionExchangeAnswer; // userB's answer to questionFromA
  conversationUnlocked: boolean;
  unlockedAt?: string;
}

export interface MeetingInterest {
  userAConsent: boolean;
  userBConsent: boolean;
  userAConsentedAt?: string;
  userBConsentedAt?: string;
  photosRevealed: boolean;
  revealedAt?: string;
}

export interface Match {
  id: string;
  pairKey: string; // sorted userAId::userBId to prevent duplicates
  userAId: string;
  userBId: string;
  originSources: DiscoverySource[];
  questionExchange: QuestionExchange;
  meetingInterest: MeetingInterest;
  stage: 'intro' | 'chat' | 'reveal' | 'continue' | 'date' | 'ended';
  closedAt?: string;
  closedByUserId?: string;
  closeReason?: string;
  createdAt: string;
}

export interface Message {
  id: string;
  matchId: string;
  senderId: string;
  kind: 'text' | 'voice';
  text: string;
  transcript?: string;
  detectedLanguage?: string;
  translatedText?: string;
  translatedLanguage?: string;
  safety?: VoiceSafetyInfo;
  isChemistryRound?: boolean;
  chemistryPrompt?: string;
  voiceRecordingId?: string;
  voiceAudioUrl?: string;
  voiceDurationSec?: number;
  waveformPeaks?: number[];
  createdAt: string;
}

export type MilestoneType =
  | 'introduced'
  | 'matched'
  | 'questions_exchanged'
  | 'conversation_unlocked'
  | 'photos_revealed'
  | 'chose_continue'
  | 'chose_date'
  | 'connection_ended';

export interface ConnectionMilestone {
  id: string;
  matchId: string;
  type: MilestoneType;
  title: string;
  note?: string;
  createdAt: string;
}

export type ReportCategory =
  | 'harassment'
  | 'threats'
  | 'impersonation'
  | 'deceptive_behaviour'
  | 'unwanted_contact'
  | 'repeated_misuse'
  | 'other';

export type ReportStatus =
  | 'submitted'
  | 'under_review'
  | 'action_taken'
  | 'rejected'
  | 'appealed';

export type ModerationDecisionType =
  | 'none'
  | 'private_warning'
  | 'account_restriction'
  | 'temp_suspension'
  | 'perm_suspension'
  | 'red_card';

export interface ModerationAction {
  id: string;
  reportId: string;
  targetUserId: string;
  moderatorId: string;
  decision: ModerationDecisionType;
  rationale: string;
  evidenceReviewed: boolean;
  createdAt: string;
}

export interface Report {
  id: string;
  reporterId: string;
  reportedUserId: string;
  matchId?: string;
  category: ReportCategory;
  description: string;
  messageIds: string[];
  evidenceNote?: string;
  evidenceAttachmentPath?: string; // server-only
  hasAttachment: boolean;
  status: ReportStatus;
  appealText?: string;
  appealedAt?: string;
  patternFlagNote?: string; // clarifies automated pattern != proof
  createdAt: string;
  updatedAt: string;
}

export type RecommendationEventType =
  | 'impression'
  | 'audio_play'
  | 'completed_listen'
  | 'like'
  | 'pass'
  | 'save'
  | 'match'
  | 'conversation_unlocked'
  | 'photo_reveal_interest'
  | 'photos_revealed';

export interface RecommendationEvent {
  id: string;
  userId: string;
  targetUserId?: string;
  matchId?: string;
  source?: DiscoverySource;
  type: RecommendationEventType;
  metadata?: Record<string, string | number | boolean>;
  createdAt: string;
}

export interface StoreSchema {
  users: User[];
  voiceRecordings: VoiceRecording[];
  profileQuestions: ProfileQuestion[];
  profileAnswers: ProfileAnswer[];
  swipes: SwipeAction[];
  matches: Match[];
  messages: Message[];
  milestones: ConnectionMilestone[];
  reports: Report[];
  moderationActions: ModerationAction[];
  events: RecommendationEvent[];
}

export interface MatchSummaryView {
  match: Match;
  partner: PublicProfile;
  myRole: 'A' | 'B';
  myQuestion?: string;
  theirQuestion?: string;
  myAnswer?: QuestionExchangeAnswer;
  theirAnswer?: QuestionExchangeAnswer;
  exchangeStatus:
    | 'waiting_your_question'
    | 'waiting_their_question'
    | 'waiting_your_answer'
    | 'waiting_their_answer'
    | 'unlocked';
  myMeetConsent: boolean;
  theirMeetConsent: boolean;
  lastMessage?: Message;
  milestones: ConnectionMilestone[];
  partnerPhotoUrl?: string; // ONLY populated when meetingInterest.photosRevealed === true
  myPhotoUrl?: string;
}

export interface RecordingPromptOption {
  id: string;
  title: string;
  hint: string;
}

export const RECORDING_PROMPTS: RecordingPromptOption[] = [
  {
    id: 'intro_30s',
    title: 'Introduce yourself in 30 seconds',
    hint: "Speak naturally—share your vibe, what you're into lately, or a fun fact.",
  },
  {
    id: 'passionate',
    title: 'Tell us about something you are passionate about',
    hint: 'Could be filter coffee, indie films, astrophysics, or street food.',
  },
  {
    id: 'laugh',
    title: 'What is something that makes you laugh?',
    hint: 'A memory, a weird habit, or a joke that always gets you.',
  },
  {
    id: 'weekend',
    title: 'Describe your ideal weekend',
    hint: 'Slow mornings, spontaneous road trips, or cozy playlists?',
  },
  {
    id: 'hours',
    title: 'Tell us about something you could talk about for hours',
    hint: 'Go ahead and nerd out—people love genuine enthusiasm.',
  },
];

export interface CuratedQuestionOption {
  id: string;
  category: string;
  text: string;
}

export const CURATED_QUESTIONS: CuratedQuestionOption[] = [
  {
    id: 'q_hours',
    category: 'Curiosity',
    text: 'What is something you could talk about for hours?',
  },
  {
    id: 'q_hill',
    category: 'Playful',
    text: 'What is a hill you are willing to die on?',
  },
  {
    id: 'q_unusual',
    category: 'Perspective',
    text: 'What is your most unusual opinion?',
  },
  {
    id: 'q_interesting',
    category: 'Connection',
    text: 'What makes someone instantly interesting to you?',
  },
  {
    id: 'q_understood',
    category: 'Depth',
    text: 'What is something you wish more people understood about you?',
  },
  {
    id: 'q_small_thing',
    category: 'Warmth',
    text: 'What is a small thing that makes your day better?',
  },
];

export const CURATED_PROMPTS: string[] = [
  'The way to my heart is...',
  'Something I could talk about forever...',
  'My ideal ordinary day looks like...',
  'Something people misunderstand about me...',
  'What makes me laugh?',
  'What I value most in a relationship...',
  'My most unusual interest...',
  'A little thing that makes me happy...',
];

export const INTEREST_OPTIONS: string[] = [
  'Vinyl & Music',
  'Bookstores',
  'Rainy Cafés',
  'Anime & Ghibli',
  'Botany & Tea',
  'Architecture',
  'Film Photography',
  'Night Skies',
  'Baking Bread',
  'Handwritten Letters',
  'Indie Games',
  'Museum Walks',
  'Radio Dramas',
  'Sketching',
  'Travel Journals',
  'Cooking Together',
];

export const LANGUAGE_OPTIONS: string[] = [
  'English',
  'Hindi',
  'Tamil',
  'Malayalam',
  'Kannada',
  'Marathi',
  'Bengali',
  'Telugu',
  'Gujarati',
  'Punjabi',
  'Korean',
  'Japanese',
  'French',
  'Spanish',
];

export const COMMUNICATION_PREFS: string[] = [
  'Warm & reflective',
  'Playful & witty',
  'Calm & steady pace',
  'Storytelling style',
  'Short voice notes',
  'Long evening letters',
];

export interface BulbulVoiceOption {
  id: string;
  label: string;
  tone: string;
}

export const BULBUL_VOICES: BulbulVoiceOption[] = [
  { id: 'anushka', label: 'Anushka', tone: 'Warm & clear' },
  { id: 'abhilash', label: 'Abhilash', tone: 'Calm & steady' },
  { id: 'manisha', label: 'Manisha', tone: 'Gentle & expressive' },
  { id: 'vidya', label: 'Vidya', tone: 'Poised & bright' },
  { id: 'arya', label: 'Arya', tone: 'Friendly & natural' },
  { id: 'karun', label: 'Karun', tone: 'Deep & thoughtful' },
];

export const SPOKEN_ONBOARDING_PROMPTS: RecordingPromptOption[] = [
  {
    id: 'onb_sunday',
    title: 'Walk me through your favorite slow Sunday',
    hint: 'Speak freely in English, Hinglish, Kanglish, Tanglish, or your home language.',
  },
  {
    id: 'onb_spark',
    title: 'What topic instantly lights you up?',
    hint: 'Mention books, music, cooking, places, or quirky hobbies you love.',
  },
  {
    id: 'onb_connection',
    title: 'What kind of connection feels like home?',
    hint: 'Share how you like to communicate and what makes you laugh.',
  },
];

