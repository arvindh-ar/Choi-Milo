# Choi Milo (Audio-First Dating App) — Product & Engineering Planning Document

> **Core Philosophy:** *Hear the person before you see the person.*

---

## 1. Executive Summary

**Choi Milo** is an audio-first dating application designed for the Sarvam AI Hackathon. Unlike conventional swipe-based dating apps where photographs dominate discovery, Choi Milo makes **voice, storytelling, humor, and communication style** the primary medium of identity and matching. Photographs remain completely hidden during discovery, matching, and initial messaging, and are only unlocked when **both** matched users independently express interest in meeting ("I'd like to meet you").

### Key Differentiators
1. **Voice-First Discovery:** Profiles feature predefined avatars, display name, age, languages, AI-generated communication-style tags, and multi-prompt voice recordings—no photos.
2. **Sarvam AI-Powered Multilingual Voice Pipeline:** Asynchronous speech transcription, language identification (supporting Indian & global languages), acoustic prosody metrics, and structured communication-style tagging—with strict guardrails against biometric/personality overreach.
3. **Mutual Question Unlock:** Matches cannot immediately message freely; each user selects a question for the other, and both must answer (audio or text) before unrestricted chat unlocks.
4. **Progressive Photo Reveal:** Private photos are stored securely and never exposed in public APIs until mutual meeting consent is recorded.

---

## 2. Product Vision & Differentiation

| Dimension | Conventional Apps (Hinge/Bumble) | Choi Milo |
| :--- | :--- | :--- |
| **Primary Signal** | Profile photographs | Voice recordings & communication style |
| **First Impression** | Visual attractiveness (< 2s swipe) | 30s–60s voice intro + prompt answers |
| **Post-Match Friction** | Immediate free-form text (often ghosted) | Mutual Question Unlock (reciprocal effort) |
| **Photo Visibility** | Public on discovery | Hidden behind mutual "I'd like to meet you" consent |
| **Language Support** | Basic text filter | Multi-language profiles + Sarvam AI speech-language ID |

---

## 3. Target Audience & User Personas

- **Primary Audience:** Adults 18+ who value conversational depth, humor, and personality over appearance-first swiping, including multilingual urban young adults in India and globally.
- **Persona 1 — Aarav (26, Bengaluru, Product Designer):** Speaks English, Hindi, and Kannada. Tired of superficial swiping; expressive storyteller who connects best through humor and voice notes.
- **Persona 2 — Meera (24, Mumbai, Podcaster/Writer):** Speaks English and Marathi. Prefers hearing someone's warmth and curiosity before sharing photos.
- **Persona 3 — Kabir (28, Delhi, Engineer):** Introverted at first, prefers thoughtful prompts and structured question exchanges over cold-open small talk.

---

## 4. Detailed User Journeys

### Stage 1: Onboarding (18+)
1. Welcome screen explaining "Choi Milo: Hear before you see."
2. Auth (Email/Phone/OAuth) + 18+ age verification.
3. Basic profile: Display name, DOB, gender, gender preferences, location/distance, **multiple languages**, optional short bio, and **predefined avatar selection**.
4. Consent screen for AI voice processing (clear explanation of what is analyzed and stored).

### Stage 2: Voice Profile Setup
1. Select from curated prompts (e.g., *"Introduce yourself in 30 seconds"*, *"What is something you could talk about for hours?"*, *"What makes you laugh?"*).
2. Record directly in-app (10s–60s limit), preview playback, delete/re-record, add optional written context.
3. Upload triggers async AI Voice Analysis → returns descriptive tags & speech metrics; user can inspect, edit, or hide tags.

### Stage 3: Voice-Based Discovery
1. Audio-first profile cards: Avatar, name, age, languages, AI tags, interactive waveform audio player.
2. Actions: **Play/Replay**, **Like**, **Pass**, **Save for Later**.
3. Recommendation engine logs engagement (play completion, replays, likes) to refine future discovery.

### Stage 4: Mutual Match & Question Unlock
1. Mutual Like → Match created → Notification sent.
2. **State Machine:**
   - `AWAITING_QUESTIONS` → User A & User B each pick a curated/custom/voice question for the other.
   - `AWAITING_ANSWERS` → Each user answers the question they received (audio, text, or both).
   - `UNLOCKED` → Both answered → Text & audio messaging enabled.

### Stage 5: Messaging & Progressive Photo Reveal
1. Exchange text and voice messages.
2. Either user can tap **"I'd like to meet you"** (private until mutual).
3. When **both** users select it → `MUTUAL_MEET_INTEREST` → Photos are unlocked via authorized signed URLs, and both users are notified. Users can also withdraw interest.

---

## 5. Resolutions to Key Product Questions

1. **One primary recording or multiple?**
   - **Decision:** Require **1 primary 30-second intro** + allow **up to 4 optional prompt recordings** (max 60s each). MVP ships with 1 intro + 1 prompt minimum.
2. **How long should recordings be?**
   - **Decision:** **10 seconds minimum, 60 seconds maximum** (30s recommended for intro). Prevents empty clips and keeps discovery brisk.
3. **Listen to entire profile before liking?**
   - **Decision:** Require at least **3 seconds of playback** (or explicit "Previewed") before enabling Like in production to discourage blind swiping; in MVP, show a gentle nudge if unplayed.
4. **One question from each person or one shared question?**
   - **Decision:** **One question from each person** (each picks a question for the other). Both must answer their received question to unlock chat. Maximizes reciprocal curiosity.
5. **Allow withdrawing meeting interest?**
   - **Decision:** **Yes.** Before mutual reveal, withdrawing silently resets state. After mutual reveal, withdrawing re-locks photo access going forward (though users should be reminded screenshots cannot be un-seen).
6. **Immediate photo reveal or additional confirmation?**
   - **Decision:** **Immediate reveal upon mutual consent**, with a clear confirmation modal when tapping *"I'd like to meet you"* explaining that if the other person also agrees, photos will be revealed.
7. **Distinguishing preferred communication style vs. one-off interaction?**
   - **Decision:** Weight signals hierarchically: `mutual_meet_interest` (+5) > `conversation_unlocked` (+4) > `like` (+3) > `save` (+2) > `full_listen` (+1) > `pass` (-2). Aggregate across ≥5 interactions with time decay.
8. **Multilingual preferences?**
   - **Decision:** Users select `spoken_languages[]`. Eligibility requires **at least 1 overlapping language** between User A and User B.
9. **Realistic voice-analysis capabilities?**
   - **Decision:** Use **Sarvam AI (Saarika / Bulbul / Sarvam-M)** for multilingual ASR + language ID + semantic communication-style tagging, combined with lightweight client/server acoustic feature extraction (duration, RMS energy, pause ratio, speaking rate WPM).
10. **Preventing misleading personality claims?**
    - **Decision:** Tags describe *observable recording traits* (e.g., `"storyteller"`, `"humorous_delivery"`, `"animated"`), never clinical, intelligence, or trustworthiness judgments. Users can toggle/delete any tag.
11. **Harassment, impersonation, and voice misuse?**
    - **Decision:** Private signed URLs with short TTL, `Cache-Control: no-store`, no download buttons, rate-limiting on likes/messages, in-app block/report, and automated text/transcript moderation.
12. **Ethical Premium filtering?**
    - **Decision:** Premium filters target *communication style* (`storyteller`, `humorous_delivery`, `calm`) and *pace/energy preferences*, never ranking pitch or accents as "better" or "more attractive."

---

## 6. Functional & Non-Functional Requirements

### Functional Requirements
- **FR-1 (Auth & Onboarding):** 18+ age gate, profile setup, multi-language selection, avatar picker.
- **FR-2 (Voice Studio):** In-browser/mobile audio recording, playback preview, re-record, optional caption, prompt selection.
- **FR-3 (AI Voice Pipeline):** Async transcription, language detection, acoustic metrics, structured JSON tags, user tag editing.
- **FR-4 (Audio-First Discovery):** Eligible profile feed (gender, age, language overlap, not yet acted upon), audio playback, Like/Pass/Save.
- **FR-5 (Matching & Question Unlock):** Mutual like detection, question selection, answer submission, state-gated messaging unlock.
- **FR-6 (Messaging):** Text and audio messages within unlocked matches.
- **FR-7 (Meeting & Photo Reveal):** Private meeting-interest toggle, mutual consent check, conditional photo visibility.
- **FR-8 (Recommendations):** Interaction event logging + rule-based (MVP) / weighted tag preference (V2) / pgvector embedding (V3) ranking.
- **FR-9 (Safety):** Block/report user, delete recordings, delete account.

### Non-Functional Requirements
- **Privacy & Security:** Photos must NEVER appear in discovery/match API responses prior to mutual meeting consent.
- **Performance:** Discovery feed loads in < 500ms; audio streaming starts in < 1s; AI tagging runs asynchronously.
- **Compliance (India DPDP Act 2023):** Explicit consent before AI voice processing, purpose limitation, right to erasure (recording/account deletion), data minimization.

---

## 7. Technical Architecture & Stack

### Recommended Stack (Hackathon MVP → Production)
- **Frontend & API:** **Next.js 15+ (App Router) + TypeScript + Tailwind CSS**
  - *Why:* Single-repo full-stack, zero CORS friction, native Web Audio / `MediaRecorder` support on `localhost`, rapid UI iteration.
  - *Production Path:* Add React Native (Expo) mobile client consuming the same REST/tRPC APIs.
- **Database & Auth:** **PostgreSQL + Supabase** (MVP: Local JSON/SQLite store with clean repository interface; Production: Supabase Postgres + Row-Level Security + `pgvector`).
- **Audio & Photo Storage:** **Private Object Storage** (MVP: Local `/uploads` served via gated API routes; Production: Supabase Storage / S3 with short-lived signed URLs).
- **AI Voice Pipeline:**
  1. **Transcription & Language ID:** Sarvam AI Speech-to-Text (`saarika:v2`)
  2. **Acoustic Metrics:** Web Audio / FFmpeg / Python librosa (speaking rate WPM, energy, pitch range, pitch variation)
  3. **Communication-Style Tagging:** Sarvam LLM (`sarvam-m`) or structured classifier returning JSON schema.

```
[Client Recorder] ──upload──▶ [POST /api/recordings] ──▶ [Private Storage]
                                       │
                                  (async job)
                                       ▼
                        [Audio Preprocessing & Metrics]
                                       │
                                       ▼
                     [Sarvam AI ASR + Tag Classification]
                                       │
                                       ▼
                  [DB: voice_tags + voice_metrics + insights]
```

---

## 8. Database Schema & Entity Relationships

Core tables:
- `users` (`id`, `display_name`, `date_of_birth`, `gender`, `avatar_id`, `location`, `bio`, `created_at`)
- `user_preferences` (`user_id`, `preferred_genders[]`, `min_age`, `max_age`, `preferred_languages[]`, `max_distance_km`)
- `user_languages` (`id`, `user_id`, `language`, `proficiency`)
- `voice_recordings` (`id`, `user_id`, `storage_path`, `prompt_id`, `accompanying_text`, `duration_sec`, `visibility_status`, `created_at`)
- `voice_tags` (`id`, `recording_id`, `tag_name`, `confidence`, `source_model`, `user_enabled`)
- `voice_metrics` (`recording_id`, `speaking_rate`, `perceived_pitch_range`, `pitch_variation`, `vocal_energy`)
- `likes` (`id`, `sender_id`, `receiver_id`, `action` [`like`|`pass`|`save`], `created_at`)
- `matches` (`id`, `user_one_id`, `user_two_id`, `status` [`awaiting_questions`|`awaiting_answers`|`unlocked`], `created_at`)
- `questions` (`id`, `question_text`, `category`, `is_curated`)
- `question_exchanges` (`id`, `match_id`, `sender_id`, `receiver_id`, `question_id`, `custom_question_text`, `question_audio_path`, `answer_text`, `answer_audio_path`, `status`)
- `messages` (`id`, `match_id`, `sender_id`, `message_type`, `text_content`, `audio_path`, `created_at`)
- `meeting_interests` (`id`, `match_id`, `user_id`, `interested`, `updated_at`)
- `user_photos` (`id`, `user_id`, `storage_path`, `visibility_status`)
- `recommendation_events` (`id`, `user_id`, `target_user_id`, `event_type`, `metadata`, `created_at`)

---

## 9. API Endpoint Specifications

| Method | Endpoint | Purpose |
| :--- | :--- | :--- |
| `GET` | `/api/users/me` | Get current active user profile & preferences |
| `PUT` | `/api/users/me` | Update profile, languages, avatar, preferences |
| `GET` | `/api/discovery` | Fetch eligible profiles (no photos!) ranked by recommendation score |
| `POST` | `/api/recordings` | Upload/save voice recording + trigger AI analysis |
| `PATCH` | `/api/recordings/:id/tags` | Toggle/correct AI-generated tags |
| `POST` | `/api/likes` | Record `like`, `pass`, or `save`; creates match on mutual `like` |
| `GET` | `/api/matches` | List matches with question-unlock & meeting-interest status |
| `POST` | `/api/matches/:id/questions` | Submit a question for the matched partner |
| `POST` | `/api/matches/:id/answers` | Submit an answer to the received question; unlocks chat when both done |
| `GET/POST` | `/api/matches/:id/messages` | List or send text/audio messages (403 if not `unlocked`) |
| `POST` | `/api/matches/:id/meet` | Toggle `"I'd like to meet you"`; returns revealed photos only if mutual |

---

## 10. Voice-Tag Taxonomy & Structured Output

```json
{
  "recording_id": "rec_001",
  "transcript": "Hey, I'm Aarav...",
  "detected_language": "en-IN",
  "tags": [
    { "name": "expressive", "confidence": 0.91, "category": "communication_style" },
    { "name": "humorous_delivery", "confidence": 0.82, "category": "delivery_style" },
    { "name": "storyteller", "confidence": 0.87, "category": "conversational" }
  ],
  "speech_metrics": {
    "speaking_pace": "moderate",
    "pitch_range": "medium",
    "pitch_variation": "high",
    "vocal_energy": "high"
  },
  "constructive_feedback": [
    "Great expressive pitch variation that keeps listeners engaged.",
    "Clear pacing with natural pauses between ideas."
  ]
}
```

---

## 11. Hackathon MVP Scope & Implementation Priorities

### Must Have (Built in First Codebase)
- **Demo Persona Switcher** (Switch between User A "Aarav" and User B "Meera" in 1 click to demo the full 2-sided flow live on stage!).
- **Onboarding & Profile Setup:** Name, age, gender, gender preferences, multi-language chips, avatar selector, and hidden photo upload/preview.
- **Voice Studio:** Real browser `MediaRecorder` + waveform visualizer + prompt selector + Sarvam AI (with deterministic fallback) tag & metric generation + speech feedback.
- **Audio-First Discovery:** Profile cards with avatar, tags, languages, playable voice clips (synthesized Web Audio / recorded), Like / Pass / Save.
- **Mutual Match & Question Unlock:** Curated + custom question picker, answer submission, live state machine (`Waiting for your question` → `Waiting for their answer` → `Conversation Unlocked`).
- **Messaging & Progressive Photo Reveal:** Text + voice note chat, private `"I'd like to meet you"` toggle, and instant photo reveal when both consent.

### Future (Post-Hackathon)
- Supabase Auth + PostgreSQL + `pgvector` audio embeddings.
- Native mobile app (React Native / Expo).
- Premium subscription & ethical communication-style filters.
- Automated audio moderation & DPDP data-export portal.
