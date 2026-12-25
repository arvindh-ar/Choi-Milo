export type Gender = "woman" | "man" | "non-binary";

export interface VoiceTag {
  name: string;
  confidence: number;
  category: "communication_style" | "delivery_style" | "conversational";
  enabled: boolean;
}

export interface SpeechMetrics {
  speakingPace: "slow" | "moderate" | "brisk";
  pitchRange: "low" | "medium" | "high";
  pitchVariation: "steady" | "moderate" | "high";
  vocalEnergy: "calm" | "moderate" | "high";
}

export interface VoiceRecording {
  id: string;
  userId: string;
  promptId: string;
  promptTitle: string;
  accompanyingText?: string;
  /** Base64 data URL or null (client falls back to Web Speech / Web Audio preview for seed profiles) */
  audioDataUrl?: string | null;
  /** Sample script for seed profiles so browser TTS/WebAudio can speak it aloud */
  sampleSpeechText?: string;
  durationSec: number;
  transcript: string;
  detectedLanguage: string;
  tags: VoiceTag[];
  speechMetrics: SpeechMetrics;
  feedback: string[];
  createdAt: string;
}

export interface UserProfile {
  id: string;
  displayName: string;
  age: number;
  gender: Gender;
  preferredGenders: Gender[];
  minAge: number;
  maxAge: number;
  languages: string[];
  location: string;
  bio?: string;
  avatarId: string;
  interests: string[];
  /** Private photo SVG/URL — NEVER returned in discovery or pre-mutual-consent APIs */
  privatePhotoUrl: string;
  aiConsent: boolean;
  createdAt: string;
}

/** Public-safe profile returned in Discovery (no privatePhotoUrl) */
export interface DiscoveryProfile {
  id: string;
  displayName: string;
  age: number;
  gender: Gender;
  languages: string[];
  location: string;
  bio?: string;
  avatarId: string;
  interests: string[];
  recordings: VoiceRecording[];
  recommendationScore: number;
  matchReasons: string[];
}

export type LikeActionType = "like" | "pass" | "save";

export interface LikeRecord {
  id: string;
  senderId: string;
  receiverId: string;
  action: LikeActionType;
  createdAt: string;
}

export type MatchStatus = "awaiting_questions" | "awaiting_answers" | "unlocked";

export interface MatchRecord {
  id: string;
  userOneId: string;
  userTwoId: string;
  status: MatchStatus;
  createdAt: string;
}

export interface QuestionExchange {
  id: string;
  matchId: string;
  senderId: string;
  receiverId: string;
  questionText: string;
  questionAudioUrl?: string | null;
  answerText?: string;
  answerAudioUrl?: string | null;
  status: "pending_answer" | "answered";
  createdAt: string;
}

export interface ChatMessage {
  id: string;
  matchId: string;
  senderId: string;
  messageType: "text" | "audio";
  textContent?: string;
  audioDataUrl?: string | null;
  durationSec?: number;
  createdAt: string;
}

export interface MeetingInterest {
  matchId: string;
  userId: string;
  interested: boolean;
  updatedAt: string;
}

export interface RecommendationEvent {
  id: string;
  userId: string;
  targetUserId: string;
  eventType:
    | "like"
    | "pass"
    | "save"
    | "replay"
    | "full_listen"
    | "match"
    | "meet_interest";
  tags: string[];
  createdAt: string;
}

export interface MatchView {
  id: string;
  status: MatchStatus;
  createdAt: string;
  partner: {
    id: string;
    displayName: string;
    age: number;
    gender: Gender;
    languages: string[];
    location: string;
    avatarId: string;
    recordings: VoiceRecording[];
    /** Only populated when BOTH users have interested = true */
    revealedPhotoUrl: string | null;
  };
  myQuestionSent: QuestionExchange | null;
  partnerQuestionReceived: QuestionExchange | null;
  messages: ChatMessage[];
  meetingState: {
    myInterest: boolean;
    partnerInterest: boolean;
    mutualReveal: boolean;
  };
}
