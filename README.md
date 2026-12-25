# Choi Milo — Audio-First Dating App (Sarvam AI Hackathon MVP)

> **Hear the person before you see the person.**

Choi Milo is an audio-first dating application where users connect through voice recordings, storytelling, humor, and communication style rather than profile photographs. Photos remain hidden until **both** matched users independently tap **"I'd like to meet you"**.

## Quickstart

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000) in your browser.

### Optional: Enable Sarvam AI Speech-to-Text
Create a `.env.local` file (see `.env.example`):

```env
SARVAM_API_KEY=your_sarvam_api_key_here
```

If `SARVAM_API_KEY` is not set, the app automatically uses a deterministic acoustic & transcript-heuristic fallback so the entire hackathon demo works offline.

## Hackathon Demo Flow (1-Screen Two-Sided Walkthrough)

Use the **Demo Persona** switcher in the top bar to demonstrate both sides of the experience live:

1. **Discover (as Aarav):** Listen to **Meera's** voice clips and AI-generated communication tags (`storyteller`, `humorous_delivery`), then click **Like Voice**.
2. **Mutual Match (switch to Meera):** Switch the persona dropdown to **Meera**, listen to **Aarav**, and click **Like Voice** → triggers a **Mutual Match**.
3. **Mutual Question Unlock:** In **Matches**, Meera picks a question for Aarav. Switch to **Aarav**, pick a question for Meera, and answer Meera's question. Switch back to **Meera** and answer Aarav's question → **Conversation Unlocked**.
4. **Chat & Progressive Photo Reveal:** Exchange messages, then have Aarav click **"I'd like to meet you"** (photo stays hidden!). Switch to **Meera** and click **"I'd like to meet you"** → **Photos unlock for both users!**
5. **Voice Studio:** Record a real microphone clip (or enter a transcript hint) to test live AI communication-style tagging and speech confidence feedback.

## Project Structure

- [PLAN.md](./PLAN.md) — Comprehensive Product & Engineering Planning Document
- `src/lib/types.ts` — Core domain types & privacy-safe DTOs
- `src/lib/store.ts` — JSON-persisted store (`.data/db.json`) with seeded personas
- `src/lib/voiceAnalysis.ts` — Sarvam AI `saarika:v2` integration + fallback tagger
- `src/app/api/*` — REST API endpoints for discovery, recordings, likes, matches, questions, messages, and meeting consent
- `src/components/*` — AudioPlayer, VoiceRecorder, DiscoveryView, MatchesView, ProfileView
