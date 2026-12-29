# Choi Milo

*Hear the person. Know the soul. Reveal the face.*

Choi Milo is an audio-first, pen-pal-inspired dating prototype designed around the vintage correspondence club aesthetic (Warm Ivory `#EEE8DA`, Dark Chocolate `#49362D`, Muted Mocha `#806B58`, Sage Moss `#89917B`, Muted Rose `#A66F70`, and Deep Charcoal `#30312E`).

## Note on workspace audit
This workspace started from a fresh React 19 + Vite + Express starter template (without a pre-cloned copy of `https://github.com/arvindh-ar/Choi-Milo` or prior `README.md` / `PLAN.md`). The supplied visual reference image (`public/assets/aistudio/image_749c1be4.png`) was used directly as the design system specification to build the complete full-stack prototype.

## Implemented features
- **Light & dark correspondence themes**: Warm Ivory reading room (light) and Deep Charcoal (dark) with subtle SVG paper grain, `Fraunces` editorial serif, `DM Sans` body copy, and `IBM Plex Mono` tabular numerals.
- **Custom 2D SVG illustrations**: Six scalloped medallion avatars (`kitty`, `bunny`, `black-cat`, `planet`, `bow`, `silhouette`), wax-sealed envelopes, botanical dividers, and Red Card illustration—zero external image URLs.
- **Onboarding & accounts**: Welcome screen, real email/password signup & login (`scrypt` salted password hashing + signed `HttpOnly` session cookies), 18+ age gate, explicit preferences, private photo upload, AI voice-processing consent, and clearly labelled **Demo Mode**.
- **Two unified discovery experiences**:
  - **The Letters**: Explainable weighted compatibility recommendations with hard eligibility filters (18+, mutual age/gender preferences, blocks, suspensions) and transparent subscore breakdowns.
  - **The Gallery**: Touch/mouse drag-gesture swipe deck with always-accessible Pass, Save, Full Card, and Like controls.
  - Both share the exact same server-side like/matching engine and prevent duplicate matches while tracking `originSources`.
- **Voice Studio**: Real `MediaRecorder` microphone recording, live Web Audio `AnalyserNode` waveform visualization, pause/resume/stop, 10–60s guide, preview playback, genuine acoustic measurement (duration, RMS energy, silence ratio, waveform peaks), editable/toggleable descriptive tags, and modular server-side **Sarvam AI** speech analysis (returns a clear configuration error when `SARVAM_API_KEY` is missing—never fabricates results).
- **Profile Q&A**: Curated prompts, custom questions, written and/or voice answers, and per-answer discovery visibility toggles.
- **Mutual match & Question Exchange**: Illustrated match celebration modal and server-enforced messaging lock requiring both users to ask one question and submit both answers before chat unlocks.
- **Letters Messaging**: Text messages, voice notes with waveform scrubbing, timestamps, block, and report controls.
- **Mutual Photo Reveal (`"I'd like to meet you."`)**: Server-enforced privacy gate—neither photo URL is exposed in discovery or pre-consent responses; independent withdrawal allowed before mutual reveal.
- **Connection Chronicle**: Private milestone timeline (`Introduced`, `Matched`, `Questions exchanged`, `Conversation unlocked`, `Photos revealed`, `Chose to continue`, `Chose to date`, `Connection ended`) with non-punitive ending controls.
- **Trust, Reporting & Red Card Policy**: Private report submission with message references and screenshot attachments, status lifecycle (`submitted` → `under_review` → `action_taken` / `rejected` / `appealed`), appeal workflow, and moderator review queue clarifying that pattern signals are never proof of misconduct.

## Environment variables
Defined in `.env.example`:
- `SARVAM_API_KEY` *(optional)*: Server-side key for Sarvam AI speech-to-text & language detection. Never exposed to the browser.
- `SESSION_SECRET` *(required on Vercel/serverless)*: Stable secret for signing real-member session cookies. Locally it falls back to a random per-boot secret; on serverless deployments real-member sign-in returns a configuration error if it is unset (demo mode still works).
- `FIREBASE_SERVICE_ACCOUNT_JSON` **or** `FIREBASE_CLIENT_EMAIL` + `FIREBASE_PRIVATE_KEY` *(required on Vercel for demo sessions, member accounts, and media)*: Firebase Admin service-account credentials. Admin SDK uses Firestore exclusively (`demoSessions/{sessionToken}`, `demoMedia/*`, `memberMedia/*`, `choiGlobalStore/main`) — no Cloud Storage bucket or billing account needed. `FIREBASE_PROJECT_ID` and `FIREBASE_FIRESTORE_DATABASE_ID` default to the matching `VITE_FIREBASE_*` values when unset.
- `DEMO_SESSION_TTL_MS` *(optional)*: Demo session expiry, default `86400000` (24 hours), refreshed on each demo write. Expired sessions are rejected immediately server-side and cleaned up.
- `DEMO_SESSION_BACKEND` *(optional)*: `auto` (default: Firestore on Vercel, in-memory per-process locally), `memory`, or `firestore`.

## Demo mode instructions
1. On the welcome screen, click **Enter Demo Mode**.
2. Choose **Aanya** (`demo-aanya`). Seeded demo data includes:
   - **Rohan** has already liked Aanya via *The Letters*—liking Rohan creates an immediate mutual match.
   - An unlocked sample match with **Meera** demonstrates messaging, voice playback, Connection Chronicle, and single-sided photo reveal waiting on Aanya's consent.
3. Use the **Demo Persona Switcher** in the sidebar (or mobile header) to switch between Aanya, Rohan, Meera, Kabir, Tara, Dev, and **Club Steward (Mod Demo)**.
4. Demo audio clips are deterministic harmonic WAV placeholders clearly labelled *Demo audio sample* so every player works offline.

## Per-browser-session demo sandboxes (Vercel-compatible)
- Entering Demo Mode creates an opaque random demo token (`ds_<random>`) stored in an `HttpOnly`, `SameSite` browser-session cookie (no `Max-Age`/`Expires`, so it ends with the browser session) and returned as `sessionToken` for bearer/iframe-safe API calls.
- On Vercel, demo state lives in Firestore at `demoSessions/{sessionToken}` with an optimistic `version`, `activePersonaId`, cloned `state`, and `expiresAt`. Uploaded demo audio/photos/evidence live in the Firestore `demoMedia` collection (one document per file, carrying `expiresAt` for TTL cleanup).
- The same browser session and its tabs share one sandbox; switching personas reuses the token and sandbox. A new browser/private window starts from the pristine deterministic seed. Logout deletes the Firestore demo session and its media documents. Real-member accounts keep their existing persistent store and are never moved into demo sandboxes.
- **Real-member accounts are also shared on Vercel**: with Firebase Admin credentials present, member data persists in Firestore at `choiGlobalStore/main` (seeded once with the demo population) instead of an instance-local `/tmp` file, so signups, logins, matches, and messages survive across serverless instances. Locally, real members still use `data/store.json`. Set `GLOBAL_STORE_BACKEND=memory` to force the legacy per-instance behaviour. Concurrent writes across instances are last-write-wins (whole-store save), which is acceptable for prototype scale.
- **Real-member uploads are shared on Vercel too**: private photos, voice audio, and moderation evidence are stored in the Firestore `memberMedia` collection (one base64 document per file, proxied through the API with the same consent gates as before). Locally they stay in `data/photos/`, `data/audio/`, `data/evidence/`. Member media is **never auto-deleted** — only demo media carries `expiresAt` for TTL cleanup.
- **Upload limits** (Firestore documents cap at 1 MiB, media is base64-encoded): uploads must stay under `MAX_MEDIA_BYTES` (~680 KB, see `shared/types.ts`). The client auto-compresses photos to ≤1280px JPEG and records voice at a low bitrate (≤60s ≈ 200 KB), so normal uploads fit easily; the UI shows these limits next to every upload control.
- One-time Firebase setup (Firestore only — no Storage, no Blaze billing):
  1. Deploy `firestore.rules` (global default-deny already blocks all client access to `demoSessions/**`, `demoMedia/**`, `memberMedia/**`, and `choiGlobalStore/**`; the Admin SDK bypasses rules).
  2. Enable a Firestore TTL policy on collection group `demoSessions`, field `expiresAt` (optionally a second one on `demoMedia`, field `expiresAt`, as a cleanup safety net — the API already deletes demo media when a session is removed).
  3. Grant the service account the **Cloud Datastore User** role only.
  4. Set `SESSION_SECRET` and the Firebase Admin credentials in Vercel environment variables, then redeploy. Demo session creation fails clearly with HTTP 503 if Admin credentials are missing.
- Locally (`npm run dev`), demo sessions use an isolated in-memory backend by default so `data/store.json` is never touched by demo traffic; real-member local accounts still persist in `data/store.json`.

## Commands
```bash
npm run dev     # Start full-stack Express + Vite server on port 3000
npm run build   # Build frontend production bundle into dist/
npm run build:api # Bundle the Vercel serverless API into api/index.js
npm run generate:demo-voices # Regenerate real Bulbul voices for demo personas (needs SARVAM_API_KEY)
npm run start   # Run Express server
npm run lint    # TypeScript type check (tsc --noEmit)
npm test        # Run domain rule + demo-session isolation tests (node:test)
```

## Known prototype limitations
- Local/legacy real-member persistence uses an atomic server-side JSON store (`data/store.json`) and local filesystem directories (`data/audio/`, `data/photos/`, `data/evidence/`); on Vercel serverless demo sessions, real-member accounts, and all uploaded media persist in Firestore. The shared member store saves the whole store per write (last-write-wins) and must stay under the 1 MiB Firestore document limit — fine for prototype scale. Uploaded media lives in its own documents (`demoMedia/`, `memberMedia/`), so only the ~680 KB per-file cap applies (see `shared/types.ts`).
- Real-time message updates refresh on navigation/action rather than via WebSockets.
- Sarvam AI live transcription requires setting `SARVAM_API_KEY` in the server environment.
