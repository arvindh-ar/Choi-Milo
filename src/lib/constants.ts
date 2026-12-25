export interface AvatarOption {
  id: string;
  label: string;
  emoji: string;
  gradient: string;
  ring: string;
}

export const AVATARS: AvatarOption[] = [
  {
    id: "aurora",
    label: "Aurora Wave",
    emoji: "🎙️",
    gradient: "from-violet-600 via-fuchsia-500 to-amber-400",
    ring: "ring-violet-400/50",
  },
  {
    id: "sunset",
    label: "Golden Dusk",
    emoji: "🌅",
    gradient: "from-amber-500 via-rose-500 to-purple-600",
    ring: "ring-amber-400/50",
  },
  {
    id: "ocean",
    label: "Deep Echo",
    emoji: "🌊",
    gradient: "from-cyan-500 via-blue-500 to-indigo-600",
    ring: "ring-cyan-400/50",
  },
  {
    id: "forest",
    label: "Sage Resonance",
    emoji: "🌿",
    gradient: "from-emerald-500 via-teal-500 to-cyan-600",
    ring: "ring-emerald-400/50",
  },
  {
    id: "vinyl",
    label: "Midnight Vinyl",
    emoji: "🎧",
    gradient: "from-slate-700 via-purple-700 to-rose-500",
    ring: "ring-rose-400/50",
  },
  {
    id: "lotus",
    label: "Warm Lotus",
    emoji: "🪷",
    gradient: "from-pink-500 via-rose-400 to-orange-400",
    ring: "ring-pink-400/50",
  },
];

export const LANGUAGES = [
  "English",
  "Hindi",
  "Kannada",
  "Tamil",
  "Telugu",
  "Marathi",
  "Bengali",
  "Malayalam",
  "Gujarati",
  "Punjabi",
];

export const RECORDING_PROMPTS = [
  {
    id: "intro_30s",
    title: "Introduce yourself in 30 seconds",
    hint: "Speak naturally—share your vibe, what you're into lately, or a fun fact.",
  },
  {
    id: "passionate",
    title: "Tell us about something you are passionate about",
    hint: "Could be filter coffee, indie films, astrophysics, or street food.",
  },
  {
    id: "laugh",
    title: "What is something that makes you laugh?",
    hint: "A memory, a weird habit, or a joke that always gets you.",
  },
  {
    id: "weekend",
    title: "Describe your ideal weekend",
    hint: "Slow mornings, spontaneous road trips, or cozy playlists?",
  },
  {
    id: "hours",
    title: "Tell us about something you could talk about for hours",
    hint: "Go ahead and nerd out—people love genuine enthusiasm.",
  },
];

export const CURATED_QUESTIONS = [
  {
    id: "q_hours",
    category: "Curiosity",
    text: "What is something you could talk about for hours?",
  },
  {
    id: "q_hill",
    category: "Playful",
    text: "What is a hill you are willing to die on?",
  },
  {
    id: "q_unusual",
    category: "Perspective",
    text: "What is your most unusual opinion?",
  },
  {
    id: "q_interesting",
    category: "Connection",
    text: "What makes someone instantly interesting to you?",
  },
  {
    id: "q_understood",
    category: "Depth",
    text: "What is something you wish more people understood about you?",
  },
  {
    id: "q_small_thing",
    category: "Warmth",
    text: "What is a small thing that makes your day better?",
  },
];
