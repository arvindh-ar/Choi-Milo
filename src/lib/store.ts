import fs from "fs";
import path from "path";
import {
  ChatMessage,
  DiscoveryProfile,
  LikeActionType,
  LikeRecord,
  MatchRecord,
  MatchView,
  MeetingInterest,
  QuestionExchange,
  RecommendationEvent,
  UserProfile,
  VoiceRecording,
} from "./types";

interface DatabaseState {
  users: UserProfile[];
  recordings: VoiceRecording[];
  likes: LikeRecord[];
  matches: MatchRecord[];
  questionExchanges: QuestionExchange[];
  messages: ChatMessage[];
  meetingInterests: MeetingInterest[];
  recommendationEvents: RecommendationEvent[];
}

function makePortraitSvg(name: string, bg1: string, bg2: string, accent: string): string {
  const initial = name.charAt(0).toUpperCase();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="480" viewBox="0 0 400 480">
    <defs>
      <linearGradient id="g" x1="0%" y1="0%" x2="100%" y2="100%">
        <stop offset="0%" stop-color="${bg1}"/>
        <stop offset="100%" stop-color="${bg2}"/>
      </linearGradient>
    </defs>
    <rect width="400" height="480" rx="28" fill="url(#g)"/>
    <circle cx="200" cy="175" r="76" fill="${accent}" opacity="0.28"/>
    <circle cx="200" cy="175" r="56" fill="#ffffff" opacity="0.9"/>
    <path d="M92 420 C92 315, 308 315, 308 420 Z" fill="#ffffff" opacity="0.88"/>
    <text x="200" y="196" font-family="system-ui, sans-serif" font-size="54" font-weight="700" fill="${bg1}" text-anchor="middle">${initial}</text>
    <rect x="28" y="408" width="344" height="44" rx="14" fill="#0b0a10" opacity="0.55"/>
    <text x="200" y="436" font-family="system-ui, sans-serif" font-size="16" font-weight="600" fill="#ffffff" text-anchor="middle">${name} • Photo Unlocked</text>
  </svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

function createSeedState(): DatabaseState {
  const now = new Date().toISOString();

  const users: UserProfile[] = [
    {
      id: "user_aarav",
      displayName: "Aarav",
      age: 26,
      gender: "man",
      preferredGenders: ["woman", "non-binary"],
      minAge: 22,
      maxAge: 31,
      languages: ["English", "Hindi", "Kannada"],
      location: "Bengaluru",
      bio: "Product designer who brews too much filter coffee and collects weird movie trivia.",
      avatarId: "aurora",
      interests: ["Filter Coffee", "Indie Cinema", "Stand-up", "Night Walks"],
      privatePhotoUrl: makePortraitSvg("Aarav", "#5b21b6", "#db2777", "#fde047"),
      aiConsent: true,
      createdAt: now,
    },
    {
      id: "user_meera",
      displayName: "Meera",
      age: 24,
      gender: "woman",
      preferredGenders: ["man"],
      minAge: 23,
      maxAge: 32,
      languages: ["English", "Marathi", "Hindi"],
      location: "Mumbai",
      bio: "Audio storyteller & late-night radio nerd. Tell me what you're obsessed with lately.",
      avatarId: "lotus",
      interests: ["Podcasts", "Monsoon Drives", "Poetry", "Street Food"],
      privatePhotoUrl: makePortraitSvg("Meera", "#be185d", "#ea580c", "#fbcfe8"),
      aiConsent: true,
      createdAt: now,
    },
    {
      id: "user_ananya",
      displayName: "Ananya",
      age: 25,
      gender: "woman",
      preferredGenders: ["man", "non-binary"],
      minAge: 23,
      maxAge: 32,
      languages: ["English", "Tamil", "Hindi"],
      location: "Chennai",
      bio: "Marine biologist by day, terrible bathroom singer by night.",
      avatarId: "ocean",
      interests: ["Ocean Conservation", "Jazz", "Board Games", "Baking"],
      privatePhotoUrl: makePortraitSvg("Ananya", "#0284c7", "#4f46e5", "#a5f3fc"),
      aiConsent: true,
      createdAt: now,
    },
    {
      id: "user_rohan",
      displayName: "Rohan",
      age: 27,
      gender: "man",
      preferredGenders: ["woman"],
      minAge: 22,
      maxAge: 30,
      languages: ["English", "Hindi", "Punjabi"],
      location: "Delhi",
      bio: "Architect who loves old bookstores, chaat debates, and spontaneous train trips.",
      avatarId: "sunset",
      interests: ["Architecture", "Old Bookstores", "Cricket", "Cooking"],
      privatePhotoUrl: makePortraitSvg("Rohan", "#d97706", "#9333ea", "#fde68a"),
      aiConsent: true,
      createdAt: now,
    },
    {
      id: "user_dev",
      displayName: "Dev",
      age: 26,
      gender: "non-binary",
      preferredGenders: ["woman", "man", "non-binary"],
      minAge: 22,
      maxAge: 33,
      languages: ["English", "Malayalam", "Kannada"],
      location: "Bengaluru",
      bio: "Synth musician & amateur astronomer. Always down for a 2am chai conversation.",
      avatarId: "vinyl",
      interests: ["Synthesizers", "Stargazing", "Chai", "Sci-Fi"],
      privatePhotoUrl: makePortraitSvg("Dev", "#334155", "#be123c", "#c4b5fd"),
      aiConsent: true,
      createdAt: now,
    },
  ];

  const recordings: VoiceRecording[] = [
    {
      id: "rec_aarav_1",
      userId: "user_aarav",
      promptId: "intro_30s",
      promptTitle: "Introduce yourself in 30 seconds",
      accompanyingText: "Recorded after my second cup of filter coffee.",
      audioDataUrl: null,
      sampleSpeechText:
        "Hey! I'm Aarav from Bengaluru. I'm a product designer who can probably turn any casual dinner into a passionate debate about why 90s sci-fi movies had the best soundtracks. What's a random topic you could talk about for hours?",
      durationSec: 24,
      transcript:
        "Hey! I'm Aarav from Bengaluru. I'm a product designer who can probably turn any casual dinner into a passionate debate about why 90s sci-fi movies had the best soundtracks.",
      detectedLanguage: "English",
      tags: [
        { name: "expressive", confidence: 0.92, category: "communication_style", enabled: true },
        { name: "humorous_delivery", confidence: 0.85, category: "delivery_style", enabled: true },
        { name: "conversational", confidence: 0.88, category: "conversational", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "moderate",
        pitchRange: "medium",
        pitchVariation: "high",
        vocalEnergy: "high",
      },
      feedback: [
        "Great expressive pitch variation that keeps listeners engaged.",
        "Ending with a question naturally invites a reply.",
      ],
      createdAt: now,
    },
    {
      id: "rec_meera_1",
      userId: "user_meera",
      promptId: "intro_30s",
      promptTitle: "Introduce yourself in 30 seconds",
      accompanyingText: "Mumbai rain in the background!",
      audioDataUrl: null,
      sampleSpeechText:
        "Hi, I'm Meera! I produce audio stories in Mumbai, which basically means I notice people's laughs before I notice anything else. My ideal Sunday involves monsoon rain, hot vada pav, and a story that makes me forget to check my phone.",
      durationSec: 28,
      transcript:
        "Hi, I'm Meera! I produce audio stories in Mumbai, which basically means I notice people's laughs before I notice anything else.",
      detectedLanguage: "English",
      tags: [
        { name: "storyteller", confidence: 0.94, category: "communication_style", enabled: true },
        { name: "warm_delivery", confidence: 0.89, category: "delivery_style", enabled: true },
        { name: "expressive", confidence: 0.87, category: "communication_style", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "moderate",
        pitchRange: "medium",
        pitchVariation: "high",
        vocalEnergy: "moderate",
      },
      feedback: [
        "Vivid storytelling imagery creates an immediate sense of warmth.",
        "Natural pauses between ideas make your voice easy to connect with.",
      ],
      createdAt: now,
    },
    {
      id: "rec_meera_2",
      userId: "user_meera",
      promptId: "laugh",
      promptTitle: "What is something that makes you laugh?",
      accompanyingText: "My dad's voice notes.",
      audioDataUrl: null,
      sampleSpeechText:
        "Honestly, my dad trying to use voice-to-text in Marathi and sending me messages that make zero sense—like asking if I want 'potato helicopters' for dinner. Every single time it cracks me up.",
      durationSec: 19,
      transcript:
        "Honestly, my dad trying to use voice-to-text in Marathi and sending me messages that make zero sense.",
      detectedLanguage: "English",
      tags: [
        { name: "humorous_delivery", confidence: 0.93, category: "delivery_style", enabled: true },
        { name: "animated", confidence: 0.84, category: "communication_style", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "moderate",
        pitchRange: "medium",
        pitchVariation: "high",
        vocalEnergy: "high",
      },
      feedback: ["Playful anecdote with great comedic timing."],
      createdAt: now,
    },
    {
      id: "rec_ananya_1",
      userId: "user_ananya",
      promptId: "hours",
      promptTitle: "Tell us about something you could talk about for hours",
      accompanyingText: "Bioluminescent beaches!",
      audioDataUrl: null,
      sampleSpeechText:
        "Okay, hear me out: bioluminescent plankton! The first time I saw waves glowing electric blue at midnight, I forgot how to form complete sentences. I could literally nerd out about ocean ecosystems until sunrise.",
      durationSec: 22,
      transcript:
        "Okay, hear me out: bioluminescent plankton! The first time I saw waves glowing electric blue at midnight, I forgot how to form complete sentences.",
      detectedLanguage: "English",
      tags: [
        { name: "speaks_passionately", confidence: 0.95, category: "delivery_style", enabled: true },
        { name: "expressive", confidence: 0.90, category: "communication_style", enabled: true },
        { name: "explanatory", confidence: 0.82, category: "communication_style", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "brisk",
        pitchRange: "medium",
        pitchVariation: "high",
        vocalEnergy: "high",
      },
      feedback: ["Genuine enthusiasm shines through immediately."],
      createdAt: now,
    },
    {
      id: "rec_rohan_1",
      userId: "user_rohan",
      promptId: "weekend",
      promptTitle: "Describe your ideal weekend",
      accompanyingText: "Old Delhi mornings.",
      audioDataUrl: null,
      sampleSpeechText:
        "Ideal weekend? Waking up early in Delhi before the traffic starts, grabbing garam jalebi with a friend, spending two hours lost in an old bookstore, and cooking something experimental at night.",
      durationSec: 21,
      transcript:
        "Ideal weekend? Waking up early in Delhi before the traffic starts, grabbing garam jalebi with a friend, and spending two hours lost in an old bookstore.",
      detectedLanguage: "English",
      tags: [
        { name: "calm", confidence: 0.88, category: "communication_style", enabled: true },
        { name: "thoughtful", confidence: 0.85, category: "communication_style", enabled: true },
        { name: "storyteller", confidence: 0.81, category: "conversational", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "slow",
        pitchRange: "low",
        pitchVariation: "moderate",
        vocalEnergy: "calm",
      },
      feedback: ["Calm, grounded pacing creates a relaxed listening experience."],
      createdAt: now,
    },
    {
      id: "rec_dev_1",
      userId: "user_dev",
      promptId: "passionate",
      promptTitle: "Tell us about something you are passionate about",
      accompanyingText: "Analog synths & night skies.",
      audioDataUrl: null,
      sampleSpeechText:
        "I love building ambient soundscapes on old analog synthesizers. There's something magical about turning a dial and hearing a sound evolve in real time—almost like stargazing with your ears.",
      durationSec: 25,
      transcript:
        "I love building ambient soundscapes on old analog synthesizers. There's something magical about turning a dial and hearing a sound evolve in real time.",
      detectedLanguage: "English",
      tags: [
        { name: "calm", confidence: 0.90, category: "communication_style", enabled: true },
        { name: "thoughtful", confidence: 0.89, category: "communication_style", enabled: true },
        { name: "speaks_passionately", confidence: 0.83, category: "delivery_style", enabled: true },
      ],
      speechMetrics: {
        speakingPace: "moderate",
        pitchRange: "medium",
        pitchVariation: "moderate",
        vocalEnergy: "calm",
      },
      feedback: ["Poetic metaphor makes your passion easy to visualize."],
      createdAt: now,
    },
  ];

  return {
    users,
    recordings,
    likes: [],
    matches: [],
    questionExchanges: [],
    messages: [],
    meetingInterests: [],
    recommendationEvents: [],
  };
}

const DATA_DIR = path.join(process.cwd(), ".data");
const DB_FILE = path.join(DATA_DIR, "db.json");

declare global {
  // eslint-disable-next-line no-var
  var __hearfirstDb: DatabaseState | undefined;
}

function loadState(): DatabaseState {
  if (global.__hearfirstDb) {
    return global.__hearfirstDb;
  }
  try {
    if (fs.existsSync(DB_FILE)) {
      const raw = fs.readFileSync(DB_FILE, "utf-8");
      const parsed = JSON.parse(raw) as DatabaseState;
      global.__hearfirstDb = parsed;
      return parsed;
    }
  } catch {
    // Fall back to fresh seed state
  }
  const fresh = createSeedState();
  saveState(fresh);
  return fresh;
}

function saveState(state: DatabaseState): void {
  global.__hearfirstDb = state;
  try {
    if (!fs.existsSync(DATA_DIR)) {
      fs.mkdirSync(DATA_DIR, { recursive: true });
    }
    fs.writeFileSync(DB_FILE, JSON.stringify(state, null, 2), "utf-8");
  } catch {
    // Ignore write errors in read-only environments
  }
}

export function resetDemoState(): DatabaseState {
  const fresh = createSeedState();
  saveState(fresh);
  return fresh;
}

export function getUsers(): UserProfile[] {
  return loadState().users;
}

export function getUserById(userId: string): UserProfile | undefined {
  return loadState().users.find((u) => u.id === userId);
}

export function updateUser(
  userId: string,
  updates: Partial<Omit<UserProfile, "id" | "createdAt">>
): UserProfile | null {
  const db = loadState();
  const idx = db.users.findIndex((u) => u.id === userId);
  if (idx === -1) return null;
  db.users[idx] = { ...db.users[idx], ...updates };
  saveState(db);
  return db.users[idx];
}

export function getUserRecordings(userId: string): VoiceRecording[] {
  return loadState().recordings.filter((r) => r.userId === userId);
}

export function addRecording(rec: VoiceRecording): VoiceRecording {
  const db = loadState();
  db.recordings.unshift(rec);
  saveState(db);
  return rec;
}

export function deleteRecording(recordingId: string, userId: string): boolean {
  const db = loadState();
  const before = db.recordings.length;
  db.recordings = db.recordings.filter(
    (r) => !(r.id === recordingId && r.userId === userId)
  );
  saveState(db);
  return db.recordings.length < before;
}

export function toggleRecordingTag(
  recordingId: string,
  userId: string,
  tagName: string,
  enabled: boolean
): VoiceRecording | null {
  const db = loadState();
  const rec = db.recordings.find((r) => r.id === recordingId && r.userId === userId);
  if (!rec) return null;
  rec.tags = rec.tags.map((t) => (t.name === tagName ? { ...t, enabled } : t));
  saveState(db);
  return rec;
}

export function getDiscoveryFeed(viewerId: string): DiscoveryProfile[] {
  const db = loadState();
  const viewer = db.users.find((u) => u.id === viewerId);
  if (!viewer) return [];

  // Build tag affinity map from viewer's positive/negative recommendation events
  const tagWeights: Record<string, number> = {};
  for (const ev of db.recommendationEvents) {
    if (ev.userId !== viewerId) continue;
    const delta =
      ev.eventType === "meet_interest"
        ? 5
        : ev.eventType === "like"
        ? 3
        : ev.eventType === "save"
        ? 2
        : ev.eventType === "full_listen" || ev.eventType === "replay"
        ? 1
        : ev.eventType === "pass"
        ? -2
        : 0;
    for (const tag of ev.tags) {
      tagWeights[tag] = (tagWeights[tag] || 0) + delta;
    }
  }

  const actedTargetIds = new Set(
    db.likes
      .filter((l) => l.senderId === viewerId && l.action !== "save")
      .map((l) => l.receiverId)
  );

  const eligible = db.users.filter((candidate) => {
    if (candidate.id === viewerId) return false;
    if (actedTargetIds.has(candidate.id)) return false;
    if (!viewer.preferredGenders.includes(candidate.gender)) return false;
    if (!candidate.preferredGenders.includes(viewer.gender)) return false;
    if (candidate.age < viewer.minAge || candidate.age > viewer.maxAge) return false;
    if (viewer.age < candidate.minAge || viewer.age > candidate.maxAge) return false;
    const sharedLang = candidate.languages.some((l) => viewer.languages.includes(l));
    if (!sharedLang) return false;
    return true;
  });

  const ranked: DiscoveryProfile[] = eligible.map((candidate) => {
    const recs = db.recordings.filter((r) => r.userId === candidate.id);
    const sharedLangs = candidate.languages.filter((l) =>
      viewer.languages.includes(l)
    );
    const candidateTags = Array.from(
      new Set(recs.flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.name)))
    );

    let score = 50 + sharedLangs.length * 10;
    const reasons: string[] = [];
    if (sharedLangs.length > 0) {
      reasons.push(`Speaks ${sharedLangs.join(", ")}`);
    }

    for (const tag of candidateTags) {
      const w = tagWeights[tag] || 0;
      if (w > 0) {
        score += w * 4;
        reasons.push(`Matches your interest in "${tag.replace(/_/g, " ")}"`);
      }
    }

    if (candidate.location === viewer.location) {
      score += 8;
      reasons.push(`In ${candidate.location}`);
    }

    // Explicitly strip privatePhotoUrl before returning
    return {
      id: candidate.id,
      displayName: candidate.displayName,
      age: candidate.age,
      gender: candidate.gender,
      languages: candidate.languages,
      location: candidate.location,
      bio: candidate.bio,
      avatarId: candidate.avatarId,
      interests: candidate.interests,
      recordings: recs,
      recommendationScore: score,
      matchReasons: reasons.slice(0, 3),
    };
  });

  return ranked.sort((a, b) => b.recommendationScore - a.recommendationScore);
}

export function recordLikeAction(
  senderId: string,
  receiverId: string,
  action: LikeActionType
): { like: LikeRecord; matched: boolean; match?: MatchRecord } {
  const db = loadState();
  const now = new Date().toISOString();

  // Upsert like action
  db.likes = db.likes.filter(
    (l) => !(l.senderId === senderId && l.receiverId === receiverId)
  );
  const like: LikeRecord = {
    id: `like_${Date.now()}`,
    senderId,
    receiverId,
    action,
    createdAt: now,
  };
  db.likes.push(like);

  // Record recommendation event
  const targetTags = db.recordings
    .filter((r) => r.userId === receiverId)
    .flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.name));

  db.recommendationEvents.push({
    id: `ev_${Date.now()}`,
    userId: senderId,
    targetUserId: receiverId,
    eventType: action,
    tags: Array.from(new Set(targetTags)),
    createdAt: now,
  });

  let matched = false;
  let match: MatchRecord | undefined;

  if (action === "like") {
    const reciprocal = db.likes.find(
      (l) => l.senderId === receiverId && l.receiverId === senderId && l.action === "like"
    );
    if (reciprocal) {
      const existing = db.matches.find(
        (m) =>
          (m.userOneId === senderId && m.userTwoId === receiverId) ||
          (m.userOneId === receiverId && m.userTwoId === senderId)
      );
      if (existing) {
        matched = true;
        match = existing;
      } else {
        match = {
          id: `match_${Date.now()}`,
          userOneId: senderId,
          userTwoId: receiverId,
          status: "awaiting_questions",
          createdAt: now,
        };
        db.matches.push(match);
        matched = true;
      }
    }
  }

  saveState(db);
  return { like, matched, match };
}

export function logRecommendationEvent(
  userId: string,
  targetUserId: string,
  eventType: RecommendationEvent["eventType"]
): void {
  const db = loadState();
  const targetTags = db.recordings
    .filter((r) => r.userId === targetUserId)
    .flatMap((r) => r.tags.filter((t) => t.enabled).map((t) => t.name));

  db.recommendationEvents.push({
    id: `ev_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    userId,
    targetUserId,
    eventType,
    tags: Array.from(new Set(targetTags)),
    createdAt: new Date().toISOString(),
  });
  saveState(db);
}

export function getMatchesForUser(viewerId: string): MatchView[] {
  const db = loadState();
  const userMatches = db.matches.filter(
    (m) => m.userOneId === viewerId || m.userTwoId === viewerId
  );

  return userMatches.map((m) => {
    const partnerId = m.userOneId === viewerId ? m.userTwoId : m.userOneId;
    const partner = db.users.find((u) => u.id === partnerId)!;
    const partnerRecordings = db.recordings.filter((r) => r.userId === partnerId);

    const myQuestionSent =
      db.questionExchanges.find(
        (q) => q.matchId === m.id && q.senderId === viewerId
      ) || null;
    const partnerQuestionReceived =
      db.questionExchanges.find(
        (q) => q.matchId === m.id && q.receiverId === viewerId
      ) || null;

    const myInterest =
      db.meetingInterests.find(
        (mi) => mi.matchId === m.id && mi.userId === viewerId
      )?.interested ?? false;
    const partnerInterest =
      db.meetingInterests.find(
        (mi) => mi.matchId === m.id && mi.userId === partnerId
      )?.interested ?? false;
    const mutualReveal = myInterest && partnerInterest;

    const messages =
      m.status === "unlocked"
        ? db.messages.filter((msg) => msg.matchId === m.id)
        : [];

    return {
      id: m.id,
      status: m.status,
      createdAt: m.createdAt,
      partner: {
        id: partner.id,
        displayName: partner.displayName,
        age: partner.age,
        gender: partner.gender,
        languages: partner.languages,
        location: partner.location,
        avatarId: partner.avatarId,
        recordings: partnerRecordings,
        // STRICT PRIVACY GATE: Photo URL is null unless mutual consent is true
        revealedPhotoUrl: mutualReveal ? partner.privatePhotoUrl : null,
      },
      myQuestionSent,
      partnerQuestionReceived,
      messages,
      meetingState: {
        myInterest,
        partnerInterest,
        mutualReveal,
      },
    };
  });
}

function recomputeMatchStatus(db: DatabaseState, matchId: string): void {
  const match = db.matches.find((m) => m.id === matchId);
  if (!match) return;
  const exchanges = db.questionExchanges.filter((q) => q.matchId === matchId);
  const q1 = exchanges.find((q) => q.senderId === match.userOneId);
  const q2 = exchanges.find((q) => q.senderId === match.userTwoId);

  if (!q1 || !q2) {
    match.status = "awaiting_questions";
  } else if (q1.status === "answered" && q2.status === "answered") {
    match.status = "unlocked";
  } else {
    match.status = "awaiting_answers";
  }
}

export function submitMatchQuestion(params: {
  matchId: string;
  senderId: string;
  questionText: string;
  questionAudioUrl?: string | null;
}): QuestionExchange | null {
  const db = loadState();
  const match = db.matches.find((m) => m.id === params.matchId);
  if (!match) return null;

  const receiverId =
    match.userOneId === params.senderId ? match.userTwoId : match.userOneId;

  // Replace if already sent
  db.questionExchanges = db.questionExchanges.filter(
    (q) => !(q.matchId === params.matchId && q.senderId === params.senderId)
  );

  const exchange: QuestionExchange = {
    id: `qe_${Date.now()}`,
    matchId: params.matchId,
    senderId: params.senderId,
    receiverId,
    questionText: params.questionText,
    questionAudioUrl: params.questionAudioUrl || null,
    status: "pending_answer",
    createdAt: new Date().toISOString(),
  };

  db.questionExchanges.push(exchange);
  recomputeMatchStatus(db, params.matchId);
  saveState(db);
  return exchange;
}

export function submitMatchAnswer(params: {
  matchId: string;
  responderId: string;
  answerText?: string;
  answerAudioUrl?: string | null;
}): QuestionExchange | null {
  const db = loadState();
  const exchange = db.questionExchanges.find(
    (q) => q.matchId === params.matchId && q.receiverId === params.responderId
  );
  if (!exchange) return null;

  exchange.answerText = params.answerText;
  exchange.answerAudioUrl = params.answerAudioUrl || null;
  exchange.status = "answered";

  recomputeMatchStatus(db, params.matchId);
  saveState(db);
  return exchange;
}

export function sendChatMessage(params: {
  matchId: string;
  senderId: string;
  messageType: "text" | "audio";
  textContent?: string;
  audioDataUrl?: string | null;
  durationSec?: number;
}): { ok: boolean; message?: ChatMessage; error?: string } {
  const db = loadState();
  const match = db.matches.find((m) => m.id === params.matchId);
  if (!match) return { ok: false, error: "Match not found" };
  if (match.status !== "unlocked") {
    return {
      ok: false,
      error: "Conversation is locked until both users answer their mutual questions.",
    };
  }

  const msg: ChatMessage = {
    id: `msg_${Date.now()}`,
    matchId: params.matchId,
    senderId: params.senderId,
    messageType: params.messageType,
    textContent: params.textContent,
    audioDataUrl: params.audioDataUrl || null,
    durationSec: params.durationSec,
    createdAt: new Date().toISOString(),
  };

  db.messages.push(msg);
  saveState(db);
  return { ok: true, message: msg };
}

export function toggleMeetingInterest(
  matchId: string,
  userId: string,
  interested: boolean
): { myInterest: boolean; partnerInterest: boolean; mutualReveal: boolean } | null {
  const db = loadState();
  const match = db.matches.find((m) => m.id === matchId);
  if (!match) return null;

  const partnerId = match.userOneId === userId ? match.userTwoId : match.userOneId;
  const existingIdx = db.meetingInterests.findIndex(
    (mi) => mi.matchId === matchId && mi.userId === userId
  );

  const record: MeetingInterest = {
    matchId,
    userId,
    interested,
    updatedAt: new Date().toISOString(),
  };

  if (existingIdx >= 0) {
    db.meetingInterests[existingIdx] = record;
  } else {
    db.meetingInterests.push(record);
  }

  if (interested) {
    logRecommendationEvent(userId, partnerId, "meet_interest");
  }

  saveState(db);

  const partnerInterest =
    db.meetingInterests.find(
      (mi) => mi.matchId === matchId && mi.userId === partnerId
    )?.interested ?? false;

  return {
    myInterest: interested,
    partnerInterest,
    mutualReveal: interested && partnerInterest,
  };
}
